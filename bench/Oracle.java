import java.io.*;
import java.util.Arrays;
import org.locationtech.jts.algorithm.hull.ConcaveHull;
import org.locationtech.jts.coverage.*;
import org.locationtech.jts.geom.prep.*;
import org.locationtech.jts.index.strtree.STRtree;
import org.locationtech.jts.operation.overlayng.*;
import org.locationtech.jts.operation.relateng.RelateNG;
import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.geom.util.GeometryFixer;
import org.locationtech.jts.io.WKTReader;

// Run outside TeaVM. Compare the actual serialized geometry on the JVM, so that
// different ring orientations, start vertices, and component orders are harmless.
class Oracle {
    static final WKTReader reader = new WKTReader();

    static Object reference(String op, Geometry a, String b) throws Exception {
        return switch (op) {
            case "roundtrip" -> a;
            case "area" -> a.getArea();
            case "isValid" -> a.isValid();
            case "intersects" -> a.intersects(reader.read(b));
            case "intersection.area" -> a.intersection(reader.read(b)).getArea();
            case "union.area" -> a.union(reader.read(b)).getArea();
            case "difference.area" -> a.difference(reader.read(b)).getArea();
            case "symDifference.area" -> a.symDifference(reader.read(b)).getArea();
            case "intersection" -> a.intersection(reader.read(b));
            case "union" -> a.union(reader.read(b));
            case "buffer" -> a.buffer(Double.parseDouble(b));
            case "fix" -> GeometryFixer.fix(a);
            default -> expanded(op, a, b.split("[|]", -1));
        };
    }

    static Object expanded(String op, Geometry a, String[] args) throws Exception {
        if (op.startsWith("prepared.")) {
            return PreparedGeometry.class.getMethod(op.substring(9), Geometry.class)
                .invoke(PreparedGeometryFactory.prepare(a), reader.read(args[0]));
        }
        if ((op.endsWith("NG") && !op.equals("relateNG")) || op.endsWith("Robust")) {
            int code = switch (op.replaceFirst("(NG|Robust)$", "")) {
                case "intersection" -> OverlayNG.INTERSECTION;
                case "union" -> OverlayNG.UNION;
                case "difference" -> OverlayNG.DIFFERENCE;
                case "symDifference" -> OverlayNG.SYMDIFFERENCE;
                default -> throw new IllegalArgumentException(op);
            };
            Geometry other = reader.read(args[0]);
            return op.endsWith("NG") ? OverlayNG.overlay(a, other, code)
                : OverlayNGRobust.overlay(a, other, code);
        }
        if (op.equals("query")) {
            STRtree index = new STRtree();
            for (int i = 0; i < args.length; i++)
                index.insert(reader.read(args[i]).getEnvelopeInternal(), i);
            var hits = index.query(a.getEnvelopeInternal()).toArray();
            Arrays.sort(hits);
            return Arrays.toString(hits);
        }
        if (op.equals("fixWithOptions")) {
            GeometryFixer fixer = new GeometryFixer(a);
            fixer.setKeepCollapsed(Boolean.parseBoolean(args[0]));
            fixer.setKeepMulti(Boolean.parseBoolean(args[1]));
            return fixer.getResult();
        }
        if (op.equals("concaveHull")) return ConcaveHull.concaveHullByLengthRatio(
            a, Double.parseDouble(args[0]), Boolean.parseBoolean(args[1]));
        if (op.equals("relateNG")) return RelateNG.relate(a, reader.read(args[0]), args[1]);
        Geometry[] pair = { a, reader.read(args[0]) };
        double tolerance = args.length == 2 ? Double.parseDouble(args[1]) : 0;
        return switch (op) {
            case "isValidCoverage" -> CoverageValidator.isValid(pair);
            case "validateCoverage" -> CoverageValidator.validate(pair);
            case "validateCoverageGaps" -> CoverageValidator.validate(pair, tolerance);
            case "simplifyCoverage" -> CoverageSimplifier.simplify(pair, tolerance);
            case "simplifyCoverageInner" -> CoverageSimplifier.simplifyInner(pair, tolerance);
            case "simplifyCoverageOuter" -> CoverageSimplifier.simplifyOuter(pair, tolerance);
            default -> throw new IllegalArgumentException(op);
        };
    }

    static boolean matches(Object expected, String actual) throws Exception {
        if (expected == null) return actual.equals("null");
        if (expected instanceof Geometry[] parts) {
            String[] values = actual.split("[|]", -1);
            if (values.length != parts.length) return false;
            for (int i = 0; i < parts.length; i++) if (!matches(parts[i], values[i])) return false;
            return true;
        }
        if (expected instanceof Geometry ref) {
            Geometry result = reader.read(actual);
            if (!ref.getGeometryType().equals(result.getGeometryType())
                    || ref.isValid() != result.isValid()) return false;
            return ref.norm().equalsExact(result.norm(), 1e-10)
                || (ref.isValid() && ref.equalsTopo(result));
        }
        if (expected instanceof Double d) {
            return Math.abs(d - Double.parseDouble(actual)) <= 1e-10 * Math.max(1, Math.abs(d));
        }
        return expected.toString().equals(actual);
    }

    static String difference(Object expected, String actual) throws Exception {
        if (expected instanceof Geometry ref) {
            Geometry result = reader.read(actual);
            return "expected " + ref.getGeometryType() + " area " + ref.getArea()
                + ", received " + result.getGeometryType() + " area " + result.getArea()
                + ", symmetric difference area " + ref.symDifference(result).getArea();
        }
        return "expected " + (expected instanceof Geometry[] gs ? Arrays.toString(gs) : expected);
    }

    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
        String line;
        while ((line = in.readLine()) != null) {
            String[] fields = line.split("\t", -1);
            Object ref = reference(fields[0], reader.read(fields[1]), fields[2]);
            for (int i = 3; i < fields.length; i++) {
                try {
                    System.out.println(matches(ref, fields[i]) ? "pass" : difference(ref, fields[i]));
                } catch (Exception e) {
                    System.out.println("comparison error " + e);
                }
            }
        }
    }
}
