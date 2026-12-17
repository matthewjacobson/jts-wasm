import java.io.IOException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.jar.JarFile;
import java.util.stream.Collectors;

import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.geom.prep.*;
import org.locationtech.jts.geom.util.GeometryFixer;
import org.locationtech.jts.operation.overlayng.*;

/** Build-time only. No reflection or classpath scanning in the Wasm image. */
public class Generate {
    enum Scope { Engine, Geometry, PreparedGeometry, SpatialIndex }
    record Type(String java, String ts) {}
    record Arg(Class<?> type, String name, String expression) {}
    record Binding(Scope scope, String name, Type result, List<Arg> args, String body) {}

    static final Type GEOM = new Type("Bridge", "Geometry");
    static final Type PREP = new Type("Prepared", "PreparedGeometry");
    static final Type INDEX = new Type("SpatialIndex", "SpatialIndex");
    static final Map<Class<?>, Type> TYPES = Map.of(
        Geometry.class, GEOM, Geometry[].class, new Type("Bridge[]", "Geometry[]"),
        PreparedGeometry.class, PREP, int[].class, new Type("int[]", "Int32Array"),
        String.class, new Type("String", "string"), double.class, new Type("double", "number"),
        boolean.class, new Type("boolean", "boolean"), int.class, new Type("int", "number")
    );
    static final Arg SELF = new Arg(Geometry.class, null, "geom");
    static final Arg OTHER = arg(Geometry.class, "other");
    static final Arg COVERAGE = arg(Geometry[].class, "coverage");
    static final Arg TOLERANCE = arg(double.class, "tolerance");
    final List<Binding> methods = new ArrayList<>();

    static Type type(Class<?> c) {
        return Objects.requireNonNull(TYPES.get(c), "No binding for " + c);
    }

    static Arg arg(Class<?> c, String name) {
        String expr = c == Geometry.class ? name + ".geom" :
            c == Geometry[].class ? "unwrap(" + name + ")" : name;
        return new Arg(c, name, expr);
    }

    void add(Scope scope, String name, Type result, String body, Arg... args) {
        if (methods.stream().anyMatch(m -> m.scope == scope && m.name.equals(name)))
            throw new IllegalArgumentException("Duplicate " + scope + "." + name);
        methods.add(new Binding(scope, name, result,
            Arrays.stream(args).filter(a -> a.name != null).toList(), body));
    }

    // Resolve the exact overload. Parameters with a fixed expression are hidden in JS.
    void bind(Scope scope, String name, Class<?> owner, String method, Arg... args)
            throws ReflectiveOperationException {
        Method m = owner.getMethod(method, Arrays.stream(args).map(Arg::type).toArray(Class[]::new));
        String receiver;
        if (Modifier.isStatic(m.getModifiers())) receiver = owner.getCanonicalName();
        else if (owner == Geometry.class && scope == Scope.Geometry) receiver = "geom";
        else if (owner == PreparedGeometry.class && scope == Scope.PreparedGeometry) receiver = "prepared";
        else throw new IllegalArgumentException("Unsupported receiver " + m);
        String call = receiver + "." + method + "("
            + Arrays.stream(args).map(Arg::expression).collect(Collectors.joining(", ")) + ")";
        Class<?> result = m.getReturnType();
        Type output = type(result);
        if (result == Geometry.class) call = "new Bridge(" + call + ")";
        if (result == PreparedGeometry.class) call = "new Prepared(" + call + ")";
        if (result == Geometry[].class) {
            call = "wrap(" + call + ")";
            if (owner.getName().equals("org.locationtech.jts.coverage.CoverageValidator")) output = new Type("Bridge[]", "(Geometry | null)[]");
        }
        add(scope, name, output, "return " + call + ";", args);
    }

    void baseline() throws ReflectiveOperationException {
        add(Scope.Engine, "read", GEOM, "return new Bridge(reader.read(wkt));", arg(String.class, "wkt"));
        add(Scope.Geometry, "write", type(String.class), "return writer.write(geom);");
        bind(Scope.Geometry, "area", Geometry.class, "getArea");
        bind(Scope.Geometry, "isValid", Geometry.class, "isValid");
        bind(Scope.Geometry, "intersects", Geometry.class, "intersects", OTHER);
        bind(Scope.Geometry, "buffer", Geometry.class, "buffer", arg(double.class, "distance"));
        bind(Scope.Geometry, "intersection", Geometry.class, "intersection", OTHER);
        bind(Scope.Geometry, "union", Geometry.class, "union", OTHER);
        bind(Scope.Geometry, "fix", GeometryFixer.class, "fix", SELF);
    }

    // Curate public names and overloads here. One entry emits both Java and TypeScript.
    enum Feature {
        OverlayNG, OverlayNGRobust, GeometryFixer, CoverageSimplifier, CoverageValidator,
        STRtree, PreparedGeometry, ConcaveHull, RelateNG
    }

    void enable(Feature feature) throws ReflectiveOperationException {
        switch (feature) {
            case OverlayNG, OverlayNGRobust -> {
                boolean robust = feature == Feature.OverlayNGRobust;
                for (String op : List.of("intersection", "union", "difference", "symDifference")) {
                    String constant = op.toUpperCase(Locale.ROOT);
                    OverlayNG.class.getField(constant);
                    bind(Scope.Geometry, op + (robust ? "Robust" : "NG"),
                        robust ? OverlayNGRobust.class : OverlayNG.class, "overlay", SELF, OTHER,
                        new Arg(int.class, null, OverlayNG.class.getName() + "." + constant));
                }
            }
            case GeometryFixer -> add(Scope.Geometry, "fixWithOptions", GEOM, """
                GeometryFixer fixer = new GeometryFixer(geom);
                fixer.setKeepCollapsed(keepCollapsed);
                fixer.setKeepMulti(keepMulti);
                return new Bridge(fixer.getResult());""",
                arg(boolean.class, "keepCollapsed"), arg(boolean.class, "keepMulti"));
            case CoverageSimplifier -> {
                for (String suffix : List.of("", "Inner", "Outer"))
                    bind(Scope.Engine, "simplifyCoverage" + suffix, Class.forName("org.locationtech.jts.coverage.CoverageSimplifier"),
                        "simplify" + suffix, COVERAGE, TOLERANCE);
            }
            case CoverageValidator -> {
                bind(Scope.Engine, "isValidCoverage", Class.forName("org.locationtech.jts.coverage.CoverageValidator"), "isValid", COVERAGE);
                bind(Scope.Engine, "validateCoverage", Class.forName("org.locationtech.jts.coverage.CoverageValidator"), "validate", COVERAGE);
                bind(Scope.Engine, "validateCoverageGaps", Class.forName("org.locationtech.jts.coverage.CoverageValidator"), "validate",
                    COVERAGE, arg(double.class, "gapWidth"));
            }
            case STRtree -> {
                add(Scope.Engine, "createSTRtree", INDEX, "return new SpatialIndex(items);",
                    arg(Geometry[].class, "items"));
                add(Scope.SpatialIndex, "query", type(int[].class), """
                    var hits = tree.query(search.geom.getEnvelopeInternal());
                    int[] ids = new int[hits.size()];
                    for (int i = 0; i < ids.length; i++) ids[i] = (Integer) hits.get(i);
                    return ids;""", arg(Geometry.class, "search"));
            }
            case PreparedGeometry -> {
                bind(Scope.Geometry, "prepare", PreparedGeometryFactory.class, "prepare", SELF);
                // Discover public predicates from the pinned interface. Preserve the
                // stable lexical order used by the generated Java and TS bridges.
                var predicates = Arrays.stream(PreparedGeometry.class.getMethods())
                    .filter(m -> !Modifier.isStatic(m.getModifiers()) && !m.isSynthetic()
                        && m.getReturnType() == boolean.class
                        && Arrays.equals(m.getParameterTypes(), new Class<?>[]{Geometry.class}))
                    .map(Method::getName).distinct().sorted().toList();
                for (String method : predicates)
                    bind(Scope.PreparedGeometry, method, PreparedGeometry.class, method, OTHER);
            }
            case ConcaveHull -> bind(Scope.Geometry, "concaveHull", Class.forName("org.locationtech.jts.algorithm.hull.ConcaveHull"),
                "concaveHullByLengthRatio", SELF, arg(double.class, "lengthRatio"), arg(boolean.class, "holesAllowed"));
            case RelateNG -> bind(Scope.Geometry, "relateNG", Class.forName("org.locationtech.jts.operation.relateng.RelateNG"), "relate",
                SELF, OTHER, arg(String.class, "pattern"));
        }
    }

    String javaMethods(Scope scope) {
        var out = new StringBuilder();
        for (Binding b : methods) {
            if (b.scope != scope) continue;
            String params = b.args.stream().map(a -> type(a.type).java + " " + a.name)
                .collect(Collectors.joining(", "));
            out.append("@JSExport public ").append(scope == Scope.Engine ? "static " : "")
                .append(b.result.java).append(" ").append(b.name).append("(").append(params).append(")")
                .append(b.name.equals("read") ? " throws ParseException" : "")
                .append(" {\n").append(b.body.indent(4)).append("}\n");
        }
        return out.toString();
    }

    // The explicit Object[] -> Bridge casts in unwrap and SpatialIndex are intentional.
    // TeaVM 0.17.1 can emit an invalid Wasm struct.get for inlined Bridge[] element field reads.
    String javaSource() {
        var out = new StringBuilder("""
            // Generated by tools/Generate.java. Run npm run generate to update.
            package poc;

            import org.locationtech.jts.geom.Geometry;
            import org.locationtech.jts.geom.util.GeometryFixer;
            import org.locationtech.jts.io.ParseException;
            import org.locationtech.jts.io.WKTReader;
            import org.locationtech.jts.io.WKTWriter;
            import org.teavm.jso.JSExport;

            public final class Bridge {
                private static final WKTReader reader = new WKTReader();
                private static final WKTWriter writer = new WKTWriter();
                private final Geometry geom;

                private Bridge(Geometry geom) { this.geom = geom; }

                public static void main(String[] args) {}

            """);
        out.append(javaMethods(Scope.Engine).indent(4)).append(javaMethods(Scope.Geometry).indent(4));
        if (methods.stream().anyMatch(m -> m.args.contains(COVERAGE))) out.append("""

                private static Geometry[] unwrap(Object[] input) {
                    Geometry[] result = new Geometry[input.length];
                    for (int i = 0; i < input.length; i++) result[i] = ((Bridge) input[i]).geom;
                    return result;
                }

                private static Bridge[] wrap(Geometry[] input) {
                    Bridge[] result = new Bridge[input.length];
                    for (int i = 0; i < input.length; i++)
                        if (input[i] != null) result[i] = new Bridge(input[i]);
                    return result;
                }
            """);
        if (!javaMethods(Scope.PreparedGeometry).isEmpty()) out.append("""

                public static final class Prepared {
                    private final org.locationtech.jts.geom.prep.PreparedGeometry prepared;

                    private Prepared(org.locationtech.jts.geom.prep.PreparedGeometry prepared) {
                        this.prepared = prepared;
                    }

            """).append(javaMethods(Scope.PreparedGeometry).indent(8)).append("    }\n");
        if (!javaMethods(Scope.SpatialIndex).isEmpty()) out.append("""

                public static final class SpatialIndex {
                    private final org.locationtech.jts.index.strtree.STRtree tree =
                        new org.locationtech.jts.index.strtree.STRtree();

                    private SpatialIndex(Object[] items) {
                        for (int i = 0; i < items.length; i++)
                            tree.insert(((Bridge) items[i]).geom.getEnvelopeInternal(), i);
                        tree.build();
                    }

            """).append(javaMethods(Scope.SpatialIndex).indent(8)).append("    }\n");
        return out.append("}\n").toString();
    }

    String declarations() {
        var out = new StringBuilder("// Generated by tools/Generate.java. Run npm run generate to update.\n");
        for (Scope scope : Scope.values()) {
            if (methods.stream().noneMatch(m -> m.scope == scope)) continue;
            out.append("export interface ").append(scope).append(" {\n");
            for (Binding b : methods) {
                if (b.scope != scope) continue;
                String params = b.args.stream().map(a -> a.name + ": " + type(a.type).ts)
                    .collect(Collectors.joining(", "));
                out.append("  ").append(b.name).append("(").append(params).append("): ")
                    .append(b.result.ts).append("\n");
            }
            out.append("}\n\n");
        }
        return out.append("export function init(url?: URL): Promise<Engine>\n").toString();
    }

    void write(Path root) throws IOException {
        Path source = root.resolve("src/main/java/poc");
        Files.createDirectories(source);
        Files.writeString(source.resolve("Bridge.java"), javaSource());
        Files.writeString(root.resolve("index.d.ts"), declarations());
        String exports = methods.stream().filter(m -> m.scope == Scope.Engine)
            .map(m -> m.name + ": exports." + m.name).collect(Collectors.joining(", "));
        Files.writeString(root.resolve("index.js"),
            Files.readString(Path.of("tools/index.template")).replace("ENGINE_EXPORTS", exports));
    }

    // Inventory only. A representable signature cannot tell us about nullability,
    // mutation, semantics of integer flags or availability of a method in Wasm.
    static void discover() throws Exception {
        var location = Geometry.class.getProtectionDomain().getCodeSource().getLocation();
        var signatures = new TreeSet<String>();
        try (var jar = new JarFile(Path.of(location.toURI()).toFile())) {
            for (var entry : Collections.list(jar.entries())) {
                String path = entry.getName();
                if (!path.startsWith("org/locationtech/jts/") || !path.endsWith(".class")
                        || path.contains("$")) continue;
                String name = path.substring(0, path.length() - 6).replace('/', '.');
                Class<?> owner = Class.forName(name, false, Geometry.class.getClassLoader());
                if (!Modifier.isPublic(owner.getModifiers())) continue;
                for (var m : owner.getDeclaredMethods()) {
                    if (!Modifier.isPublic(m.getModifiers()) || m.isSynthetic()
                            || m.isAnnotationPresent(Deprecated.class) || !TYPES.containsKey(m.getReturnType()))
                        continue;
                    var params = Arrays.asList(m.getParameterTypes());
                    if (!TYPES.keySet().containsAll(params)) continue;
                    if (Modifier.isStatic(m.getModifiers())) {
                        if (!params.contains(Geometry.class) && !params.contains(Geometry[].class)) continue;
                    } else if (owner != Geometry.class && owner != PreparedGeometry.class) continue;
                    signatures.add(m.toString().replace("org.locationtech.jts.", ""));
                }
            }
        }
        signatures.forEach(System.out::println);
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 0) {
            for (var feature : Feature.values()) System.out.println(feature);
            return;
        }
        if (args[0].equals("--discover")) {
            discover();
            return;
        }
        Generate generator = new Generate();
        generator.baseline();
        for (int i = 1; i < args.length; i++) generator.enable(Feature.valueOf(args[i]));
        generator.write(Path.of(args[0]));
    }
}
