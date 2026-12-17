package org.locationtech.jts.algorithm;

import java.util.Arrays;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.geom.impl.CoordinateArraySequence;

/** Private Wasm implementation. Accumulate the exact shoelace products of
 * binary64 inputs and round only the final measurement to nearest, ties even. */
public final class ExactArea {
  public static boolean enabled;

  // A finite double is an integer multiple of 2^-1074. In these units a
  // product needs at most 4196 bits. Allow 124 more bits for sums and sign.
  private static final long MASK = 0xffffffffL;
  private static final int WORDS = 135;
  private final long[] ring = new long[WORDS];
  private final long[] sum = new long[WORDS];
  private int rings;

  // Accumulate signed base-2^32 digits without allocating per edge. Carry
  // periodically so no digit gets anywhere near the signed long limit.
  private static void product(long[] out, double a, double b, int sign) {
    if (a == 0 || b == 0) return;
    long x = Double.doubleToRawLongBits(a), y = Double.doubleToRawLongBits(b);
    if ((x ^ y) < 0) sign = -sign;
    int ex = (int)(x >>> 52) & 2047, ey = (int)(y >>> 52) & 2047;
    int shift = Math.max(1,ex) + Math.max(1,ey) - 2;
    long hidden = 1L << 52;
    x = (x & (hidden-1)) | (ex == 0 ? 0 : hidden);
    y = (y & (hidden-1)) | (ey == 0 ? 0 : hidden);

    // 53 x 53 bits. The low product wraps modulo 2^64. Recover the
    // upper 42 bits from the partial products and the carry.
    long lo = x*y;
    long cross = (x >>> 32)*(y & MASK) + (y >>> 32)*(x & MASK)
        + (((x & MASK)*(y & MASK)) >>> 32);
    long hi = (x >>> 32)*(y >>> 32) + (cross >>> 32);
    int i = shift >>> 5, s = shift & 31;
    out[i]   += sign * ((lo << s) & MASK);
    out[i+1] += sign * ((lo >>> (32-s)) & MASK);
    out[i+2] += sign * ((((lo >>> 32) >>> (32-s)) | (hi << s)) & MASK);
    out[i+3] += sign * ((hi >>> (32-s)) & MASK);
    out[i+4] += sign * ((hi >>> 32) >>> (32-s));
  }

  private static void carry(long[] a) {
    for (int i=0; i<WORDS-1; i++) {
      a[i+1] += a[i] >> 32;
      a[i] &= MASK;
    }
  }

  // For JTS, clockwise is positive. Leave unclosed and nonfinite rings
  // to the original methods, which also cover malformed input.
  private static boolean accumulate(CoordinateSequence points, long[] out) {
    int n = points.size();
    if (n < 3) return true;
    double x = points.getX(0), y = points.getY(0);
    if (x != points.getX(n-1) || y != points.getY(n-1)) return false;
    for (int i=1; i<n; i++) {
      double u = points.getX(i), v = points.getY(i);
      if (!Double.isFinite(u) || !Double.isFinite(v)) return false;
      product(out,u,y,1);
      product(out,x,v,-1);
      x=u; y=v;
      if ((i & 0xfffff) == 0) carry(out);
    }
    return true;
  }

  private boolean addRing(LineString line, int sign) {
    Arrays.fill(ring,0);
    if (!accumulate(line.getCoordinateSequence(), ring)) return false;
    carry(ring);
    if (ring[WORDS-1] < 0) sign = -sign;
    for (int i=0; i<WORDS; i++) sum[i] += sign * ring[i];
    if ((++rings & 0xfffff) == 0) carry(sum);
    return true;
  }

  private boolean add(Geometry g) {
    if (g instanceof Polygon) {
      Polygon p = (Polygon)g;
      if (!addRing(p.getExteriorRing(),1)) return false;
      for (int i=0; i<p.getNumInteriorRing(); i++)
        if (!addRing(p.getInteriorRingN(i),-1)) return false;
    } else if (g instanceof GeometryCollection) {
      for (int i=0; i<g.getNumGeometries(); i++)
        if (!add(g.getGeometryN(i))) return false;
    }
    return true;
  }

  private static long word(long[] a, int bit) {
    int i = bit >>> 5, s = bit & 31;
    return ((a[i] >>> s) | (a[i+1] << (32-s))) & MASK;
  }

  private static double rounded(long[] a) {
    carry(a);
    boolean negative = a[WORDS-1] < 0;
    if (negative) {
      for (int i=0; i<WORDS; i++) a[i] = -a[i];
      carry(a);
    }
    int i = WORDS-1;
    while (i >= 0 && a[i] == 0) i--;
    if (i < 0) return 0;
    // Divide the shoelace sum by two: one accumulator bit is 2^-2149.
    // Retain 53 bits, or fewer if the result is subnormal.
    int top = 32*i + 31 - Integer.numberOfLeadingZeros((int)a[i]);
    int drop = Math.max(1075, top-52);
    if (drop > 3120) return negative ? Double.NEGATIVE_INFINITY : Double.POSITIVE_INFINITY;
    long mantissa = word(a,drop) | (word(a,drop+32) << 32);
    int guard = drop-1;
    if ((a[guard >>> 5] & (1L << (guard & 31))) != 0) {
      long sticky = a[guard >>> 5] & ((1L << (guard & 31))-1);
      for (int k=0; k<(guard >>> 5); k++) sticky |= a[k];
      if (sticky != 0 || (mantissa & 1) != 0) mantissa++;
    }
    // The implicit bit supplies one exponent unit for normal numbers.
    // Addition handles rounding across a binade or to infinity.
    double result = Double.longBitsToDouble(((long)(drop-1075) << 52) + mantissa);
    return negative ? -result : result;
  }

  public static double signed(Coordinate[] points) {
    return signed(new CoordinateArraySequence(points,2));
  }

  public static double signed(CoordinateSequence points) {
    long[] a = new long[WORDS];
    return accumulate(points,a) ? rounded(a) : Double.NaN;
  }

  public static double measure(Geometry geometry) {
    ExactArea a = new ExactArea();
    return a.add(geometry) ? rounded(a.sum) : Double.NaN;
  }
}
