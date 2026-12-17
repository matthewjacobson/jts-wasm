  // Earlier simplifications constrain later ones. Reproduce OpenJDK 21's
  // default HashMap bucket traversal from the insertion-ordered unique lines.
  // Equal-bucket lines keep insertion order. Tree bins can have a different
  // order on the JVM and are intentionally not modelled.
  private java.util.Collection<TaggedLineString> traversalOrder() {
    java.util.Collection<TaggedLineString> lines = linestringMap.values();
    int n = lines.size();
    if (n < 2) return lines;
    // At 25 entries the normal load threshold already implies >=64
    // buckets. Below that size a ninth collision can also trigger growth.
    int capacity = n < 25 ? 16 : 64;
    while (capacity < (1 << 30) && n > capacity - capacity / 4) capacity *= 2;
    int[] offsets;
    int rehashed = 0;
    resize: for (;;) {
      offsets = new int[capacity];
      int i = 0;
      for (TaggedLineString line : lines) {
        int count = ++offsets[bucket(line, capacity)];
        i++;
        if (capacity < 64 && i > rehashed && (count > 8 || i > capacity * 3 / 4)) {
          rehashed = i;
          capacity *= 2;
          continue resize;
        }
      }
      break;
    }
    int start = 0;
    for (int i = 0; i < capacity; i++) {
      int count = offsets[i];
      offsets[i] = start;
      start += count;
    }
    TaggedLineString[] ordered = new TaggedLineString[n];
    for (TaggedLineString line : lines)
      ordered[offsets[bucket(line, capacity)]++] = line;
    return java.util.Arrays.asList(ordered);
  }

  private static int bucket(TaggedLineString line, int capacity) {
    int hash = line.getParent().hashCode();
    return (hash ^ (hash >>> 16)) & (capacity - 1);
  }

