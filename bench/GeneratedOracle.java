import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.geom.prep.*;

// Independently resolve the overload in JVM JTS from the original signature
// inventory. Receive serialized JS outputs, never invoke the generated Java bridge.
class GeneratedOracle {
    static final String PREFIX = "org.locationtech.jts.";
    static Class<?> type(String name) throws Exception {
        return switch (name) {
            case "int" -> int.class;
            case "boolean" -> boolean.class;
            case "double" -> double.class;
            case "java.lang.String" -> String.class;
            case "geom.Geometry[]" -> Geometry[].class;
            case "geom.Coordinate[]" -> Coordinate[].class;
            default -> Class.forName(PREFIX + name);
        };
    }

    static Object argument(String name, String text) throws Exception {
        return switch (name) {
            case "geom.Geometry", "geom.Polygon", "geom.Point", "geom.MultiPolygon", "geom.MultiPoint",
                 "geom.MultiLineString", "geom.GeometryCollection", "geom.LinearRing", "geom.LineString" -> Oracle.reader.read(text);
            case "geom.Coordinate" -> Oracle.reader.read(text).getCoordinate();
            case "geom.Coordinate[]" -> Oracle.reader.read(text).getCoordinates();
            case "geom.Envelope" -> Oracle.reader.read(text).getEnvelopeInternal();
            case "geom.CoordinateSequence" -> {
                Geometry g = Oracle.reader.read(text);
                yield g instanceof Point p ? p.getCoordinateSequence() : ((LineString) g).getCoordinateSequence();
            }
            case "geom.GeometryFactory" -> new GeometryFactory();
            case "geom.PrecisionModel" -> new PrecisionModel(100);
            case "geom.LineSegment" -> {
                Coordinate[] pts = Oracle.reader.read(text).getCoordinates();
                yield new LineSegment(pts[0], pts[1]);
            }
            case "geom.prep.PreparedGeometry" -> PreparedGeometryFactory.prepare(Oracle.reader.read(text));
            case "geom.Geometry[]" -> {
                String[] parts = text.split("[|]");
                Geometry[] gs = new Geometry[parts.length];
                for (int i = 0; i < gs.length; i++) gs[i] = Oracle.reader.read(parts[i]);
                yield gs;
            }
            case "int" -> Integer.valueOf(text);
            case "double" -> Double.valueOf(text);
            case "boolean" -> Boolean.valueOf(text);
            case "java.lang.String" -> text;
            default -> throw new IllegalArgumentException(name);
        };
    }

    static String compare(String line) throws Exception {
        String[] f = line.split("\t", -1);
        String[] names = f[2].isEmpty() ? new String[0] : f[2].split(",");
        Class<?>[] types = new Class<?>[names.length];
        Object[] args = new Object[names.length];
        for (int i = 0; i < names.length; i++) {
            types[i] = type(names[i]);
            args[i] = argument(names[i], f[5+i]);
        }
        Object ref;
        if (f[1].equals("newInstance")) {
            Object value = type(f[0]).getConstructor(types).newInstance(args);
            ref = type(f[0]).getMethod(f[3]).invoke(value);
        } else {
            Method m = type(f[0]).getDeclaredMethod(f[1], types);
            Object target = Modifier.isStatic(m.getModifiers()) ? null : argument(f[0], f[3]);
            ref = m.invoke(target, args);
        }
        if (ref instanceof PreparedGeometry p) ref = p.getGeometry();
        if (ref instanceof Coordinate c) ref = new GeometryFactory().createPoint(c);
        if (ref instanceof Coordinate[] cs) {
            var factory = new GeometryFactory();
            ref = java.util.Arrays.stream(cs).map(factory::createPoint).toArray(Geometry[]::new);
        }
        String actual = new String(Base64.getDecoder().decode(f[4]), StandardCharsets.UTF_8);
        if (ref instanceof Double x && !Double.isFinite(x)) {
            return x.toString().equals(actual) ? "pass" : "expected " + x;
        }
        if (Oracle.matches(ref, actual)) return "pass";
        return Oracle.difference(ref, actual);
    }

    public static void main(String[] args) throws IOException {
        var reader = new BufferedReader(new InputStreamReader(System.in));
        String line;
        while ((line = reader.readLine()) != null) {
            String result;
            try {
                result = compare(line);
            } catch (Exception e) {
                result = "oracle error " + (e.getCause() == null ? e : e.getCause());
            }
            System.out.println(result.replaceAll("[\\r\\n]+", " "));
        }
    }
}
