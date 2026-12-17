import java.io.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.*;
import org.locationtech.jts.dissolve.LineDissolver;
import org.locationtech.jts.operation.overlayng.OverlayNG;
import org.locationtech.jts.operation.polygonize.Polygonizer;
import org.locationtech.jts.simplify.TopologyPreservingSimplifier;
import org.locationtech.jts.triangulate.DelaunayTriangulationBuilder;

public class RandomOracle {
  private static final WKTReader reader = new WKTReader();
  private static final WKBReader binary = new WKBReader();

  static Geometry run(String op, Geometry a, String b, double tol) throws Exception {
    return switch (op) {
      case "twoPointHull", "cloudHull" -> a.convexHull();
      case "pointUnion" -> OverlayNG.overlay(a,reader.read(b),OverlayNG.UNION);
      case "pointIntersection" -> OverlayNG.overlay(a,reader.read(b),OverlayNG.INTERSECTION);
      case "dissolve" -> LineDissolver.dissolve(a);
      case "polygonize" -> {
        var p = new Polygonizer();
        p.add(a);
        yield p.getGeometry();
      }
      case "triangles" -> {
        var d = new DelaunayTriangulationBuilder();
        d.setSites(a);
        yield d.getTriangles(a.getFactory());
      }
      case "polygonUnion" -> a.union();
      case "simplifyCrowded", "simplifyTies", "simplifyFan", "simplifyTracks", "simplifyRings" ->
        TopologyPreservingSimplifier.simplify(a,tol);
      default -> throw new IllegalArgumentException(op);
    };
  }

  // Compare in a single engine. Never use WKT rounding as a tolerance.
  static String compare(Geometry a, Geometry b) {
    if (a.equalsExact(b)) return "exact";
    if (a.equalsNorm(b)) return "order";
    if (a.equalsTopo(b)) return "equivalent";
    return "shape";
  }

  static String check(Geometry input, Geometry out) {
    if (!out.isValid()) return "invalid";
    if (!out.isSimple()) return "notSimple";
    if (!out.getGeometryType().equals(input.getGeometryType()) ||
        out.getNumGeometries()!=input.getNumGeometries()) return "components";
    for (int k=0;k<input.getNumGeometries();k++) {
      Geometry a = input.getGeometryN(k), b = out.getGeometryN(k);
      if (a instanceof Polygon p && p.getNumInteriorRing()!=((Polygon)b).getNumInteriorRing())
        return "holes";
      if (a instanceof LineString line) {
        LineString other = (LineString)b;
        if (!line.getStartPoint().equalsExact(other.getStartPoint()) ||
            !line.getEndPoint().equalsExact(other.getEndPoint())) return "endpoints";
      }
    }
    return "ok";
  }

  public static void main(String[] args) throws Exception {
    var in = new BufferedReader(new InputStreamReader(System.in));
    for (String row; (row=in.readLine())!=null;) {
      // family, seed, tolerance, then two groups of (A, B, Wasm, repeat).
      var fields = row.split("\t",-1);
      if (fields.length!=11) throw new IOException("Incomplete sample");
      String op = fields[0];
      double tolerance = Double.parseDouble(fields[2]);
      Geometry prevJVM = null, prevWasm = null;
      for (int i=3;i<=7;i+=4) {
        try {
          Geometry input = reader.read(fields[i]);
          Geometry jvm = run(op,input,fields[i+1],tolerance);
          Geometry jvmAgain = run(op,reader.read(fields[i]),fields[i+1],tolerance);
          Geometry wasm = binary.read(Base64.getDecoder().decode(fields[i+2]));
          Geometry wasmAgain = fields[i+3].isEmpty() ? wasm : binary.read(Base64.getDecoder().decode(fields[i+3]));
          String diff = compare(jvm,wasm);
          String jvmCheck = "ok", wasmCheck = "ok";
          if (op.startsWith("simplify")) {
            if (!input.isValid() || !input.isSimple()) throw new IllegalArgumentException("Invalid sample");
            jvmCheck = check(input,jvm);
            wasmCheck = check(input,wasm);
          } else {
            if (!jvm.isValid()) jvmCheck = "invalid";
            if (!wasm.isValid()) wasmCheck = "invalid";
          }
          String repeat = compare(jvm,jvmAgain);
          String stable = compare(wasm,wasmAgain);
          boolean detail = !diff.equals("exact") || !stable.equals("exact")
              || !jvmCheck.equals("ok") || !wasmCheck.equals("ok");
          System.out.println(String.join("\t", fields[1], i==3 ? "original" : "permuted",
            diff,repeat,stable,jvmCheck,wasmCheck,
            i==3 ? "-" : compare(prevJVM,jvm), i==3 ? "-" : compare(prevWasm,wasm),
            detail ? jvm.toText() : "-", detail ? wasm.toText() : "-"));
          prevJVM = jvm;
          prevWasm = wasm;
        } catch (Exception failure) {
          throw new IllegalStateException(op+" seed "+fields[1]+" variant "+i,failure);
        }
      }
    }
  }
}
