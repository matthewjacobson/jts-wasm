import java.io.*;
import java.math.*;
import org.locationtech.jts.algorithm.Intersection;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.LineSegment;

// Independent of the Wasm homogeneous determinant implementation. Solve
// A+t(B-A) = C+u(D-C) using unrounded decimal vectors of exact doubles.
public class IntersectionOracle {
  record V(BigDecimal x, BigDecimal y) {
    V(Coordinate p) { this(new BigDecimal(p.x), new BigDecimal(p.y)); }
    V minus(V p) { return new V(x.subtract(p.x), y.subtract(p.y)); }
    BigDecimal cross(V p) { return x.multiply(p.y).subtract(y.multiply(p.x)); }
  }
  static final BigDecimal LIMIT = new BigDecimal(BigInteger.ONE.shiftLeft(1024));

  static double nearest(BigDecimal numerator, BigDecimal denominator) {
    // DECIMAL128 supplies a candidate only. Compare exact distances to the
    // two adjacent binary64 values, including the overflow boundary.
    BigDecimal n=numerator.abs(), d=denominator.abs();
    double v=n.divide(d,MathContext.DECIMAL128).doubleValue();
    if (!Double.isFinite(v)) v=Double.MAX_VALUE;
    BigDecimal residual=n.subtract(d.multiply(new BigDecimal(v)));
    if (residual.signum()!=0) {
      double other=residual.signum()>0 ? Math.nextUp(v) : Math.nextDown(v);
      BigDecimal neighbor=Double.isFinite(other) ? new BigDecimal(other) : LIMIT;
      int cmp=residual.abs().compareTo(n.subtract(neighbor.multiply(d)).abs());
      if (cmp>0 || (cmp==0 && (Double.doubleToLongBits(v)&1)!=0)) v=other;
    }
    return numerator.signum()*denominator.signum()<0 ? -v : v;
  }
  static boolean within(BigDecimal value, BigDecimal w) {
    return value.signum()==0 || value.signum()==w.signum() && value.abs().compareTo(w.abs())<=0;
  }
  static String xy(Coordinate c) { return c==null ? "-" : c.x+","+c.y; }
  static String exact(Coordinate[] p) {
    V a=new V(p[0]), b=new V(p[1]), c=new V(p[2]), d=new V(p[3]);
    V r=b.minus(a), s=d.minus(c), q=c.minus(a);
    BigDecimal w=r.cross(s), t=q.cross(s), u=q.cross(r);
    if (w.signum()==0) {
      if (q.cross(r).signum()==0) throw new AssertionError("Collinear input outside generator contract");
      return "-\t-";
    }
    double x=nearest(a.x.multiply(w).add(r.x.multiply(t)),w);
    double y=nearest(a.y.multiply(w).add(r.y.multiply(t)),w);
    String line=Double.isFinite(x)&&Double.isFinite(y) ? x+","+y : "-";
    return line+"\t"+(within(t,w)&&within(u,w)?line:"-");
  }
  public static void main(String[] args) throws Exception {
    var in=new BufferedReader(new InputStreamReader(System.in));
    for (String row; (row=in.readLine())!=null;) {
      String[] f=row.split(",");
      Coordinate[] p=new Coordinate[4];
      for (int i=0;i<4;i++) p[i]=new Coordinate(Double.parseDouble(f[2*i]),Double.parseDouble(f[2*i+1]));
      Coordinate line=Intersection.intersection(p[0],p[1],p[2],p[3]);
      Coordinate seg=new LineSegment(p[0],p[1]).intersection(new LineSegment(p[2],p[3]));
      System.out.println(exact(p)+"\t"+xy(line)+"\t"+xy(seg));
    }
  }
}
