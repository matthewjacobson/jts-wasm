import java.io.*;
import java.math.*;
import java.util.*;
import org.locationtech.jts.algorithm.Orientation;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.*;
import org.locationtech.jts.operation.overlayng.OverlayNG;

public class NumericOracle {
  static final WKTReader text = new WKTReader();
  static final WKBReader binary = new WKBReader();
  static final WKBWriter writer = new WKBWriter();
  static String encode(Geometry g) { return Base64.getEncoder().encodeToString(writer.write(g)); }
  static Geometry decode(String s) throws Exception { return binary.read(Base64.getDecoder().decode(s)); }

  // BigDecimal(double) represents the actual binary input exactly. No decimal
  // conversion or finite precision context is used in the determinant.
  static int exactSign(Coordinate[] p) {
    BigDecimal x = new BigDecimal(p[0].x), y = new BigDecimal(p[0].y);
    BigDecimal dx = new BigDecimal(p[1].x).subtract(x), dy = new BigDecimal(p[1].y).subtract(y);
    return dx.multiply(new BigDecimal(p[2].y).subtract(y))
      .subtract(dy.multiply(new BigDecimal(p[2].x).subtract(x))).signum();
  }

  static String result(String op, Geometry a, Geometry b, double scale) {
    try {
      return switch(op) {
        case "read" -> "G"+encode(a);
        case "orientation" -> {
          Coordinate[] p = a.getCoordinates();
          yield "N"+Orientation.index(p[0],p[1],p[2]);
        }
        case "distance" -> "N"+a.getCoordinate().distance(b.getCoordinate());
        case "round" -> "N"+new PrecisionModel(scale).makePrecise(a.getCoordinate().x);
        case "intersection" -> "G"+encode(a.intersection(b));
        case "fixed" -> "G"+encode(OverlayNG.overlay(a,b,OverlayNG.INTERSECTION,new PrecisionModel(scale)));
        default -> throw new IllegalArgumentException(op);
      };
    } catch (RuntimeException e) { return "E"+String.valueOf(e.getMessage()).replaceAll("\\s+"," "); }
  }

  static String compare(String op,String ref,String actual) throws Exception {
    if (ref.equals(actual)) return ref.startsWith("E") ? "sharedError" : "exact";
    if (ref.startsWith("N") && actual.startsWith("N")) {
      double x = Double.parseDouble(ref.substring(1)), y = Double.parseDouble(actual.substring(1));
      if (x==y) return "exact";
      if (op.equals("distance") && Double.isFinite(x) && Double.isFinite(y) && x>0 && y>0
          && Math.abs(x-y)<=Math.ulp(x)) return "oneUlp";
      return "number";
    }
    if (ref.startsWith("G") && actual.startsWith("G")) {
      Geometry x=decode(ref.substring(1)),y=decode(actual.substring(1));
      if (x.equalsExact(y)) return "exact";
      if (x.equalsNorm(y)) return "order";
      if (x.isEmpty()!=y.isEmpty() || x.getDimension()!=y.getDimension()) return "dimension";
      return "coordinates";
    }
    return "error";
  }

  static String check(String op, Geometry a, Geometry b, double scale, String ref, String expected) throws Exception {
    if (ref.startsWith("E")) return "exception";
    if (op.equals("orientation")) {
      if (!ref.equals(expected)) return "jvmSign";
    }
    if (op.equals("round")) {
      // Compare Java's binary intermediate with a single exact grid rounding
      // of the same binary64 operands. Java rounds half-ties towards +infinity.
      double x = a.getCoordinate().x;
      BigDecimal product = new BigDecimal(x).multiply(new BigDecimal(scale>0?scale:1));
      BigDecimal unit = new BigDecimal(scale>0?1:-scale);
      BigInteger ideal = product.add(unit.divide(BigDecimal.valueOf(2)))
        .divide(unit,0,RoundingMode.FLOOR).toBigIntegerExact();
      if (ideal.bitLength()>63) return "longLimit";
      if (ideal.longValue()!=Math.round(scale>0?x*scale:x/-scale)) return "intermediate";
    }
    if (op.equals("distance")) {
      double d = Double.parseDouble(ref.substring(1));
      if (!Double.isFinite(d) || d<=0) return "range";
    }
    if (op.equals("intersection") || op.equals("fixed")) {
      Geometry g = decode(ref.substring(1));
      if (!g.isValid()) return "invalid";
      for (Coordinate c : g.getCoordinates())
        if (!Double.isFinite(c.x) || !Double.isFinite(c.y)) return "range";
      if (op.equals("intersection")) {
        if (a instanceof Polygon) {
          Envelope e = a.getEnvelopeInternal().intersection(b.getEnvelopeInternal());
          if (!e.equals(g.getEnvelopeInternal()) || (!e.isNull() && g.getDimension()!=(e.getWidth()==0?1:2)))
            return "extent";
        } else if (g.isEmpty() || g.getDimension()!=0) return "crossing";
      }
    }
    return "ok";
  }

  public static void main(String[] args) throws Exception {
    var in = new BufferedReader(new InputStreamReader(System.in));
    for (String row; (row=in.readLine())!=null;) {
      String[] f = row.split("\\t",-1);
      if (f.length!=13) throw new IOException("Incomplete sample");
      String op=f[1];
      Geometry a=text.read(f[3]), b=f[4].isEmpty()?null:text.read(f[4]);
      if (!encode(a).equals(f[5]) || (b!=null && !encode(b).equals(f[6])))
        throw new AssertionError("Source WKB disagrees with JVM WKT at "+f[0]);
      String ref=result(op,a,b,Double.parseDouble(f[2]));
      String wkt=compare(op,ref,f[9]), wkb=compare(op,ref,f[10]);
      String expected=op.equals("orientation") ? "N"+exactSign(a.getCoordinates()) : ref;
      String rt=compare(op,expected,f[11]), rb=compare(op,expected,f[12]);
      String check=check(op,a,b,Double.parseDouble(f[2]),ref,expected);
      boolean changed=!f[5].equals(f[7]) || !f[6].equals(f[8]);
      System.out.println(String.join("\t",f[0],changed?"changed":"same",wkt,wkb,rt,rb,check,
        !changed && ref.startsWith("G") && wkt.equals("exact") && wkb.equals("exact") && rt.equals("exact") && rb.equals("exact") && check.equals("ok") ? "-" : ref));
    }
  }
}
