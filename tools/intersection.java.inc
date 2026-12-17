  public static boolean robustIntersection;

  // Use the same per-axis integer units as exactIndex. The homogeneous
  // line equations yield two rational coordinates with a shared divisor.
  private static Coordinate exactIntersection(Coordinate a, Coordinate b, Coordinate c, Coordinate d) {
    return exactIntersection(a,b,c,d,null);
  }

  public static Coordinate exactIntersection(Coordinate a, Coordinate b, Coordinate c, Coordinate d, ExactGrid grid) {
    if (!Double.isFinite(a.x) || !Double.isFinite(a.y) || !Double.isFinite(b.x) || !Double.isFinite(b.y)
        || !Double.isFinite(c.x) || !Double.isFinite(c.y) || !Double.isFinite(d.x) || !Double.isFinite(d.y))
      return stockIntersection(a,b,c,d);

    // Axis-aligned lines need no arithmetic. Exclude zero-length lines.
    if (a.x == b.x && a.y != b.y && c.y == d.y && c.x != d.x) return grid == null ? new Coordinate(a.x,c.y) : new Coordinate(grid.snap(a.x),grid.snap(c.y));
    if (a.y == b.y && a.x != b.x && c.x == d.x && c.y != d.y) return grid == null ? new Coordinate(c.x,a.y) : new Coordinate(grid.snap(c.x),grid.snap(a.y));

    int ex = Math.min(Math.min(biasedExponent(a.x),biasedExponent(b.x)),
                      Math.min(biasedExponent(c.x),biasedExponent(d.x)));
    int ey = Math.min(Math.min(biasedExponent(a.y),biasedExponent(b.y)),
                      Math.min(biasedExponent(c.y),biasedExponent(d.y)));
    BigInteger ax = integer(a.x,ex), ay = integer(a.y,ey), bx = integer(b.x,ex), by = integer(b.y,ey);
    BigInteger cx = integer(c.x,ex), cy = integer(c.y,ey), dx = integer(d.x,ex), dy = integer(d.y,ey);
    BigInteger px = ay.subtract(by), py = bx.subtract(ax);
    BigInteger qx = cy.subtract(dy), qy = dx.subtract(cx);
    BigInteger w = px.multiply(qy).subtract(qx.multiply(py));
    if (w.signum() == 0) return null;
    BigInteger pw = ax.multiply(by).subtract(bx.multiply(ay));
    BigInteger qw = cx.multiply(dy).subtract(dx.multiply(cy));
    BigInteger nx = py.multiply(qw).subtract(qy.multiply(pw));
    BigInteger ny = qx.multiply(pw).subtract(px.multiply(qw));
    double x = grid == null ? roundedRatio(nx,w,ex-1075) : grid.snapRatio(nx,w,ex-1075);
    double y = grid == null ? roundedRatio(ny,w,ey-1075) : grid.snapRatio(ny,w,ey-1075);
    return Double.isFinite(x) && Double.isFinite(y) ? new Coordinate(x,y) : null;
  }

  // Round (n / d) * 2^scale once, including halfway and subnormal results.
  static double roundedRatio(BigInteger n, BigInteger d, int scale) {
    if (n.signum() == 0) return 0;
    boolean negative = n.signum() != d.signum();
    n = n.abs();
    d = d.abs();
    int k = n.bitLength() - d.bitLength();
    if ((k >= 0 ? n.compareTo(d.shiftLeft(k)) : n.shiftLeft(-k).compareTo(d)) < 0) k--;
    int exponent = k + scale;
    if (exponent > 1023) return negative ? Double.NEGATIVE_INFINITY : Double.POSITIVE_INFINITY;
    // Align to the least significant bit of the result. Subnormal values
    // have fixed spacing 2^-1074, including the transition to normal.
    int unit = Math.max(exponent-52,-1074);
    int shift = scale-unit;
    if (shift >= 0) n = n.shiftLeft(shift);
    else d = d.shiftLeft(-shift);
    BigInteger[] qr = n.divideAndRemainder(d);
    long bits = qr[0].longValue();
    int half = qr[1].shiftLeft(1).compareTo(d);
    if (half > 0 || (half == 0 && (bits & 1) != 0)) bits++;
    // Include the implicit high bit in the addition so carry can advance
    // the exponent, even when rounding up to infinity.
    bits += (long)(unit+1074) << 52;
    return Double.longBitsToDouble(negative ? bits | Long.MIN_VALUE : bits);
  }

