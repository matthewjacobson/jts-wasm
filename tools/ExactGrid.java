package org.locationtech.jts.algorithm;

import java.math.BigInteger;
import org.locationtech.jts.geom.Coordinate;

import static org.locationtech.jts.algorithm.CGAlgorithmsDD.*;

/** Private fixed-grid arithmetic for the Wasm build. */
public final class ExactGrid {
  public static boolean enabled;
  private final double scale, spacing;
  // Grid units per coordinate = (num / den) * 2^power. An explicit
  // spacing is a divisor, never its rounded binary64 reciprocal.
  private final BigInteger num, den;
  private final int power;
  private final boolean binary;

  public static ExactGrid create(double scale, double spacing) {
    double factor = spacing > 0 ? spacing : scale;
    if (!enabled || !(factor > 0) || !Double.isFinite(factor)) return null;
    return new ExactGrid(scale,spacing);
  }

  private ExactGrid(double scale, double spacing) {
    this.scale=scale;
    this.spacing=spacing;
    double factor=spacing > 0 ? spacing : scale;
    int e=biasedExponent(factor);
    BigInteger m=integer(factor,e);
    int zeros=m.getLowestSetBit();
    m=m.shiftRight(zeros);
    binary=m.equals(BigInteger.ONE);
    power=(e-1075+zeros)*(spacing > 0 ? -1 : 1);
    num=spacing > 0 ? BigInteger.ONE : m;
    den=spacing > 0 ? m : BigInteger.ONE;
  }

  // Round to nearest integer, with halfway values going toward +infinity.
  private BigInteger index(BigInteger n, BigInteger d, int exponent) {
    boolean neg=n.signum()!=d.signum();
    n=n.abs().multiply(num);
    d=d.abs().multiply(den);
    int shift=power+exponent;
    if (shift>=0) n=n.shiftLeft(shift);
    else d=d.shiftLeft(-shift);
    BigInteger[] qr=n.divideAndRemainder(d);
    int cmp=qr[1].shiftLeft(1).compareTo(d);
    if (cmp>0 || (cmp==0 && !neg)) qr[0]=qr[0].add(BigInteger.ONE);
    return neg ? qr[0].negate() : qr[0];
  }

  private BigInteger index(double v) {
    if (v==0) return BigInteger.ZERO;
    int e=biasedExponent(v);
    return index(integer(v,e),BigInteger.ONE,e-1075);
  }

  private double value(BigInteger k) {
    return roundedRatio(k.multiply(den),num,-power);
  }

  double snapRatio(BigInteger n, BigInteger d, int exponent) {
    return value(index(n,d,exponent));
  }

  public double snap(double v) {
    if (!Double.isFinite(v)) return v;
    double u=spacing > 0 ? v/spacing : v*scale;
    // At this magnitude even half a cell is less than half the distance
    // to the nearest distinct double. Do not saturate a long index.
    if (Math.abs(u)>=0x1p54) return v;
    if (Math.abs(u)<0x1p52) {
      long k=Math.round(u);
      // Every half integer here is representable. Only a result exactly
      // on a boundary can conceal which side the exact input was on.
      if (binary || Math.abs(u-k)!=0.5)
        return spacing > 0 ? k*spacing : k/scale;
    }
    return value(index(v));
  }

  public boolean contains(Coordinate center, Coordinate p) {
    return snap(p.x)==center.x && snap(p.y)==center.y;
  }

  // [left,right) x [bottom,top). First reject disjoint projections
  // using monotone grid rounding. Axis-parallel segments need no more.
  public boolean intersects(Coordinate center, Coordinate a, Coordinate b) {
    double x0=snap(a.x), y0=snap(a.y), x1=snap(b.x), y1=snap(b.y);
    if (center.x<Math.min(x0,x1) || center.x>Math.max(x0,x1)
        || center.y<Math.min(y0,y1) || center.y>Math.max(y0,y1)) return false;
    if ((x0==center.x && y0==center.y) || (x1==center.x && y1==center.y)
        || a.x==b.x || a.y==b.y) return true;

    // The remaining separating axis is the line normal. Express both
    // endpoints in exact half-cell units relative to the pixel center.
    int e=Math.min(Math.min(biasedExponent(a.x),biasedExponent(a.y)),
                   Math.min(biasedExponent(b.x),biasedExponent(b.y)));
    int shift=power+e-1075+1;
    BigInteger unit=den.shiftLeft(Math.max(-shift,0));
    BigInteger factor=num.shiftLeft(Math.max(shift,0));
    BigInteger cx=index(center.x).multiply(unit).shiftLeft(1);
    BigInteger cy=index(center.y).multiply(unit).shiftLeft(1);
    BigInteger ax=integer(a.x,e).multiply(factor).subtract(cx);
    BigInteger ay=integer(a.y,e).multiply(factor).subtract(cy);
    BigInteger bx=integer(b.x,e).multiply(factor).subtract(cx);
    BigInteger by=integer(b.y,e).multiply(factor).subtract(cy);
    BigInteger nx=ay.subtract(by), ny=bx.subtract(ax);
    BigInteger c=ax.multiply(by).subtract(bx.multiply(ay));
    int cmp=c.abs().compareTo(nx.abs().add(ny.abs()).multiply(unit));
    if (cmp!=0) return cmp<0;
    // A tangent can only touch the included lower-left corner.
    return nx.signum()==c.signum() && ny.signum()==c.signum();
  }
}
