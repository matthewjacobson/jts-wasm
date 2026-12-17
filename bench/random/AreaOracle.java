import java.io.*;
import java.math.BigDecimal;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.WKTReader;

// Stock JTS measures the same input. Independently triangulate each ring
// relative to its first vertex with unlimited precision on actual doubles.
public class AreaOracle {
  static BigDecimal signed(LineString line) {
    Coordinate[] p=line.getCoordinates();
    BigDecimal sum=BigDecimal.ZERO;
    if (p.length==0) return sum;
    BigDecimal x=new BigDecimal(p[0].x), y=new BigDecimal(p[0].y);
    BigDecimal dx=BigDecimal.ZERO, dy=BigDecimal.ZERO;
    for (int i=1;i<p.length-1;i++) {
      BigDecimal u=new BigDecimal(p[i].x).subtract(x), v=new BigDecimal(p[i].y).subtract(y);
      sum=sum.add(u.multiply(dy)).subtract(v.multiply(dx));
      dx=u; dy=v;
    }
    return sum.divide(BigDecimal.valueOf(2));
  }

  static BigDecimal measure(Geometry g) {
    BigDecimal sum=BigDecimal.ZERO;
    if (g instanceof Polygon p) {
      sum=signed(p.getExteriorRing()).abs();
      for (int i=0;i<p.getNumInteriorRing();i++)
        sum=sum.subtract(signed(p.getInteriorRingN(i)).abs());
    } else if (g instanceof GeometryCollection) {
      for (int i=0;i<g.getNumGeometries();i++) sum=sum.add(measure(g.getGeometryN(i)));
    }
    return sum;
  }

  public static void main(String[] args) throws Exception {
    var in = new BufferedReader(new InputStreamReader(System.in));
    var reader=new WKTReader();
    for (String text; (text=in.readLine())!=null;) {
      Geometry g=reader.read(text);
      BigDecimal area=measure(g);
      String shell=g instanceof Polygon p ? Double.toString(signed(p.getExteriorRing()).doubleValue()) : "-";
      System.out.println(g.getArea()+"\t"+area.doubleValue()+"\t"+shell+"\t"+area.signum());
    }
  }
}
