import java.io.*;
import java.math.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.noding.snapround.HotPixel;

// Treat the supplied doubles as exact values, including negative (spacing)
// scales. Compute the ideal index without performing a floating operation.
public class GridOracle {
  final BigDecimal scale, spacing;
  final PrecisionModel pm;
  GridOracle(double s) {
    pm=new PrecisionModel(s);
    scale=new BigDecimal(s>0?s:1);
    spacing=new BigDecimal(s>0?1:-s);
  }
  BigDecimal index(BigDecimal x) {
    return x.multiply(scale).add(spacing.divide(BigDecimal.valueOf(2)))
        .divide(spacing,0,RoundingMode.FLOOR);
  }
  double snapped(BigDecimal x) {
    return IntersectionOracle.nearest(index(x).multiply(spacing),scale);
  }

  // Clip the segment parameter interval [0,1] to the half-open box,
  // comparing rational bounds by cross multiplication.
  record Bound(BigDecimal n, BigDecimal d, boolean open) {
    int compare(Bound b) { return n.multiply(b.d).compareTo(b.n.multiply(d)); }
  }
  Bound low=new Bound(BigDecimal.ZERO,BigDecimal.ONE,false);
  Bound high=new Bound(BigDecimal.ONE,BigDecimal.ONE,false);
  boolean clip(BigDecimal x,BigDecimal y,BigDecimal center) {
    BigDecimal start=x.multiply(scale).subtract(index(center).multiply(spacing));
    BigDecimal delta=y.subtract(x).multiply(scale);
    BigDecimal half=spacing.divide(BigDecimal.valueOf(2));
    if (delta.signum()==0) return start.compareTo(half.negate())>=0 && start.compareTo(half)<0;
    boolean reverse=delta.signum()<0;
    if (reverse) start=start.negate();
    Bound min=new Bound(half.negate().subtract(start),delta.abs(),reverse);
    Bound max=new Bound(half.subtract(start),delta.abs(),!reverse);
    if (min.compare(low)>0 || min.compare(low)==0 && min.open) low=min;
    if (max.compare(high)<0 || max.compare(high)==0 && max.open) high=max;
    return low.compare(high)<0 || low.compare(high)==0 && !low.open && !high.open;
  }
  static BigDecimal dec(double x) { return new BigDecimal(x); }

  public static void main(String[] args) throws Exception {
    var in=new BufferedReader(new InputStreamReader(System.in));
    for (String row; (row=in.readLine())!=null;) {
      String[] f=row.split(",");
      double s=Double.parseDouble(f[0]);
      GridOracle g=new GridOracle(s);
      double x=Double.parseDouble(f[1]), y=Double.parseDouble(f[2]);
      String result=g.pm.makePrecise(x)+","+g.snapped(dec(x))+","+g.snapped(dec(y))+","+
        g.snapped(dec(x).add(dec(y)).divide(BigDecimal.valueOf(2)));
      // At y=0 the oblique segment from (x,-h) to (y,2h)
      // crosses at (2*x+y)/3. Round the rational before conversion.
      BigDecimal numerator=dec(x).add(dec(x)).add(dec(y)).multiply(g.scale);
      BigDecimal divisor=g.spacing.multiply(BigDecimal.valueOf(3));
      BigDecimal k=numerator.add(divisor.divide(BigDecimal.valueOf(2))).divide(divisor,0,RoundingMode.FLOOR);
      result+=","+IntersectionOracle.nearest(k.multiply(g.spacing),g.scale);
      if (f.length==7) {
        Coordinate c=new Coordinate(g.snapped(dec(x)),0);
        Coordinate a=new Coordinate(Double.parseDouble(f[3]),Double.parseDouble(f[4]));
        Coordinate b=new Coordinate(Double.parseDouble(f[5]),Double.parseDouble(f[6]));
        boolean hit=g.clip(dec(a.x),dec(b.x),dec(c.x))&&g.clip(dec(a.y),dec(b.y),dec(c.y));
        HotPixel hp=new HotPixel(c,s);
        result+=","+(hit?1:0)+","+(hp.intersects(a,b)?1:0);
      }
      System.out.println(result);
    }
  }
}
