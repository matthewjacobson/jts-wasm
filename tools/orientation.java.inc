  // Each Wasm instance has its own Java statics. The default uses upstream DD.
  public static boolean robustOrientation;

  private static boolean safeOrdinate(double x) {
    double a = Math.abs(x);
    return a == 0 || (a >= 0x1p-400 && a <= 0x1p400);
  }

  private static boolean safeRange(double ax, double ay, double bx, double by, double cx, double cy) {
    return safeOrdinate(ax) && safeOrdinate(ay) && safeOrdinate(bx)
        && safeOrdinate(by) && safeOrdinate(cx) && safeOrdinate(cy);
  }

  private static int adaptiveIndex(double ax, double ay, double bx, double by, double cx, double cy) {
    // Keep differences, products and the filter's error bound in normal range.
    // Every nonzero value in this window is a multiple of 2^-452.
    if (!safeRange(ax,ay,bx,by,cx,cy)) {
      double max = Math.max(Math.max(Math.abs(ax), Math.abs(ay)),
          Math.max(Math.max(Math.abs(bx), Math.abs(by)), Math.max(Math.abs(cx), Math.abs(cy))));
      if (!Double.isFinite(max)) return stockIndex(ax,ay,bx,by,cx,cy);
      int exponent = (int)(Double.doubleToRawLongBits(max) >>> 52);
      // Clamp the shift for subnormals and the top binade. Scaling is exact
      // only if even the smallest nonzero input survives in the safe window.
      double s = Double.longBitsToDouble((long)Math.max(1, 2046 - exponent) << 52);
      if (!safeRange(ax*s,ay*s,bx*s,by*s,cx*s,cy*s)
          || (ax*s)/s!=ax || (ay*s)/s!=ay || (bx*s)/s!=bx
          || (by*s)/s!=by || (cx*s)/s!=cx || (cy*s)/s!=cy)
        return exactIndex(ax,ay,bx,by,cx,cy);
      ax*=s; ay*=s; bx*=s; by*=s; cx*=s; cy*=s;
    }
    int sign = orientationIndexFilter(ax,ay,bx,by,cx,cy);
    if (sign <= 1) return sign;
    return exactIndex(ax,ay,bx,by,cx,cy);
  }

  // Express each binary64 as a signed integer in a common power-of-two unit.
  static int biasedExponent(double x) {
    return x == 0 ? 2047 : Math.max(1, (int)(Double.doubleToRawLongBits(Math.abs(x)) >>> 52));
  }

  static BigInteger integer(double x, int base) {
    if (x == 0) return BigInteger.ZERO;
    long bits = Double.doubleToRawLongBits(x);
    long mantissa = bits & ((1L << 52) - 1);
    if ((bits & (2047L << 52)) != 0) mantissa |= 1L << 52;
    return BigInteger.valueOf(x < 0 ? -mantissa : mantissa).shiftLeft(biasedExponent(x) - base);
  }

  private static int exactIndex(double ax, double ay, double bx, double by, double cx, double cy) {
    int x = Math.min(biasedExponent(ax), Math.min(biasedExponent(bx), biasedExponent(cx)));
    int y = Math.min(biasedExponent(ay), Math.min(biasedExponent(by), biasedExponent(cy)));
    BigInteger u = integer(ax,x), v = integer(ay,y);
    BigInteger left = integer(bx,x).subtract(u).multiply(integer(cy,y).subtract(v));
    BigInteger right = integer(by,y).subtract(v).multiply(integer(cx,x).subtract(u));
    return left.compareTo(right);
  }

