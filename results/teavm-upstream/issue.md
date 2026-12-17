# ArrayList.clone() loses the subclass type on JavaScript, WasmGC and C

Cloning a subclass of `java.util.ArrayList` returns a plain list. A subclass that casts `super.clone()` back to its own type gets a `ClassCastException`. This affects [JTS 1.20.0 CoordinateList.clone()](https://github.com/locationtech/jts/blob/1.20.0/modules/core/src/main/java/org/locationtech/jts/geom/CoordinateList.java#L240-L246), but the following test reproduces the problem without JTS.

## Reproduction

Tested [TeaVM master at 630bd7c](https://github.com/konsoletyper/teavm/commit/630bd7c60a09084fe62d6dc27bc9ba491632e481) (0.18.0-SNAPSHOT) with JDK 25 on macOS arm64. Add this method to the existing [ArrayListTest](https://github.com/konsoletyper/teavm/blob/630bd7c60a09084fe62d6dc27bc9ba491632e481/tests/src/test/java/org/teavm/classlib/java/util/ArrayListTest.java). It uses the imports and TeaVM test annotation already in that file.

```java
    @Test
    public void clonePreservesSubclass() {
        class TaggedList extends ArrayList<Object> {
            final Object tag = new Object();
        }

        var original = new TaggedList();
        var element = new Object();
        original.add(element);
        var copy = original.clone();
        assertTrue(copy instanceof TaggedList);
        var cloned = (TaggedList) copy;
        assertSame(original.tag, cloned.tag);
        assertSame(element, cloned.get(0));
        cloned.set(0, null);
        assertSame(element, original.get(0));
    }
```

Run the test with the JVM and WasmGC enabled.

```sh
./gradlew :tests:test \
  --tests org.teavm.classlib.java.util.ArrayListTest.clonePreservesSubclass \
  -Pteavm.tests.jvm=true -Pteavm.tests.wasm-gc=true \
  -Pteavm.tests.js=false -Pteavm.tests.c=false \
  -Pteavm.tests.optimized=false -Pteavm.tests.minified=false
```

## Expected and observed behavior

On the JVM the clone preserves the subclass and its field, shares the element reference, and has independent list storage. This matches the [Object.clone() convention](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Object.html#clone()) and [ArrayList's shallow-copy semantics](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/ArrayList.html#clone()).

On JavaScript, WasmGC and C, run separately, the first assertion fails because `copy instanceof TaggedList` is false. A plain `ArrayList` clone works on all three. With unmodified JTS, WasmGC reports `ClassCastException` at `CoordinateList.java:241`.

[TArrayList.clone0()](https://github.com/konsoletyper/teavm/blob/630bd7c60a09084fe62d6dc27bc9ba491632e481/classlib/src/main/java/org/teavm/classlib/java/util/TArrayList.java#L88-L91) invokes the base class's collection constructor, so the returned instance loses the original runtime type.
