import java.io.File;
import java.lang.reflect.*;
import java.util.*;
import java.util.jar.JarFile;
import org.locationtech.jts.geom.Geometry;

/** Emit a deterministic, tab-delimited inventory from the actual Maven dependency. */
public class Scan {
    static final String PREFIX = "org.locationtech.jts.";
    static String type(Class<?> c) {
        return c.getTypeName().replace(PREFIX, "");
    }
    static boolean visible(Class<?> c) {
        return c == null || (Modifier.isPublic(c.getModifiers()) && visible(c.getEnclosingClass()));
    }
    static void parents(Class<?> c, Set<String> out) {
        if (c == null || !out.add(type(c))) return;
        parents(c.getSuperclass(), out);
        for (Class<?> i : c.getInterfaces()) parents(i, out);
    }
    // Resolve reviewed construction dependencies separately from the public
    // inventory. javac alone could silently select a wider overload on upgrade.
    static String access(int flags) {
        if (Modifier.isPublic(flags)) return "public";
        if (Modifier.isProtected(flags)) return "protected";
        if (Modifier.isPrivate(flags)) return "private";
        return "package";
    }
    static void construction(Class<?> c, Set<String> lines) {
        var bases = new TreeSet<String>();
        parents(c, bases);
        lines.add(String.join("\t", "access", type(c), access(c.getModifiers()),
            String.join(",", bases), Modifier.isAbstract(c.getModifiers()) ? "abstract" : "concrete"));
        for (Constructor<?> ctor : c.getDeclaredConstructors()) {
            if (ctor.isSynthetic()) continue;
            var params = new StringJoiner(",");
            for (Type p : ctor.getGenericParameterTypes()) params.add(p.getTypeName().replace(PREFIX, ""));
            lines.add(String.join("\t", "factory", type(c), access(ctor.getModifiers()), params.toString()));
        }
    }
    public static void main(String[] args) throws Exception {
        var location = Geometry.class.getProtectionDomain().getCodeSource().getLocation();
        var lines = new TreeSet<String>();
        boolean surface = Arrays.asList(args).contains("--surface");
        var inspect = new HashSet<>(Arrays.asList(args));
        try (var jar = new JarFile(new File(location.toURI()))) {
            for (var entry : Collections.list(jar.entries())) {
                String path = entry.getName();
                if (!path.startsWith("org/locationtech/jts/") || !path.endsWith(".class")) continue;
                var c = Class.forName(path.substring(0, path.length()-6).replace('/', '.'), false,
                    Geometry.class.getClassLoader());
                if (surface && inspect.contains("--access=" + type(c))) construction(c, lines);
                if (!visible(c) || c.isSynthetic()) continue;
                var bases = new TreeSet<String>();
                parents(c, bases);
                String row = String.join("\t", "type", type(c), String.join(",", bases));
                if (surface) {
                    row += "\t" + (c.isInterface() ? "interface" : c.isEnum() ? "enum" :
                            Modifier.isAbstract(c.getModifiers()) ? "abstract" : "class");
                    for (Field f : c.getDeclaredFields()) {
                        int flags = f.getModifiers();
                        if (!Modifier.isPublic(flags) || f.isSynthetic()) continue;
                        lines.add(String.join("\t", "field", type(c), f.getName(), type(f.getType()),
                            Modifier.isStatic(flags) ? "static" : "instance",
                            Modifier.isFinal(flags) ? "final" : "mutable"));
                    }
                    // Subclass adapters can also implement protected hooks on
                    // a directly constructible abstract base with no superclass state.
                    boolean base = Modifier.isAbstract(c.getModifiers()) && c.getSuperclass()==Object.class &&
                        Arrays.stream(c.getConstructors()).anyMatch(k -> k.getParameterCount()==0);
                    if (c.isInterface() || base) {
                        for (Method m : base ? c.getDeclaredMethods() : c.getMethods()) {
                            if (!Modifier.isAbstract(m.getModifiers()) || m.isSynthetic()) continue;
                            var argsList = new StringJoiner(",");
                            for (Class<?> p : m.getParameterTypes()) argsList.add(type(p));
                            lines.add(String.join("\t", base ? "hook" : "callback", type(c), m.getName(),
                                    type(m.getReturnType()), argsList.toString()));
                        }
                    }
                }
                lines.add(row);
                List<Executable> members = new ArrayList<>(List.of(c.getDeclaredMethods()));
                if (surface || !Modifier.isAbstract(c.getModifiers())) members.addAll(List.of(c.getConstructors()));
                for (var member : members) {
                    if (!Modifier.isPublic(member.getModifiers()) || member.isSynthetic()) continue;
                    boolean ctor = member instanceof Constructor;
                    var parameters = new StringJoiner(",");
                    for (var p : member.getParameterTypes()) parameters.add(type(p));
                    lines.add(String.join("\t", ctor ? "new" : Modifier.isStatic(member.getModifiers())
                        ? "static" : "instance", type(c), ctor ? "newInstance" : member.getName(),
                        ctor ? type(c) : type(((Method)member).getReturnType()), parameters.toString(),
                        ctor && Modifier.isAbstract(c.getModifiers()) ? "abstract constructor" :
                        member.isAnnotationPresent(Deprecated.class) || c.isAnnotationPresent(Deprecated.class)
                            ? "deprecated" : ""));
                }
            }
        }
        lines.forEach(System.out::println);
    }
}
