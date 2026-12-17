import com.sun.source.util.DocTrees;
import com.sun.source.util.JavacTask;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.*;
import java.util.stream.Collectors;
import javax.lang.model.element.*;
import javax.lang.model.type.*;
import javax.lang.model.util.*;
import javax.tools.*;

/** Resolve erased JVM signatures, names and comments from the matching sources JAR. */
public class SourceDocs {
    private final Elements elements;
    private final Types types;
    private final DocTrees docs;

    SourceDocs(JavacTask task) {
        elements = task.getElements();
        types = task.getTypes();
        docs = DocTrees.instance(task);
    }

    String type(TypeMirror mirror) {
        TypeMirror t = types.erasure(mirror);
        if (t instanceof ArrayType array) return type(array.getComponentType()) + "[]";
        if (t instanceof DeclaredType d) {
            return elements.getBinaryName((TypeElement)d.asElement()).toString()
                .replaceFirst("^org[.]locationtech[.]jts[.]", "");
        }
        return t.toString();
    }

    String comment(Element e) {
        var path = docs.getPath(e);
        return path == null ? "" : Objects.toString(docs.getDocComment(path), "").strip();
    }

    ExecutableElement inherited(TypeElement owner, ExecutableElement method) {
        var queue = new ArrayDeque<TypeMirror>(types.directSupertypes(owner.asType()));
        Set<Element> visited = new HashSet<>();
        while (!queue.isEmpty()) {
            var parent = queue.remove();
            var base = types.asElement(parent);
            if (base == null || !visited.add(base)) continue;
            for (var candidate : ElementFilter.methodsIn(base.getEnclosedElements())) {
                if (elements.overrides(method, candidate, owner)
                        && !comment(candidate).replace("{@inheritDoc}", "").isBlank()) return candidate;
            }
            queue.addAll(types.directSupertypes(parent));
        }
        return null;
    }

    static String params(ExecutableElement method) {
        return method.getParameters().stream().map(p -> p.getSimpleName().toString())
            .collect(Collectors.joining(","));
    }

    static String encode(String text) {
        return Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }

    void visit(TypeElement owner) {
        if (!owner.getModifiers().contains(Modifier.PUBLIC)) return;
        String className = type(owner.asType());
        System.out.println("class\t" + className + "\t" + encode(comment(owner)));
        for (Element e : owner.getEnclosedElements()) {
            if (e instanceof TypeElement nested) visit(nested);
            if (!(e instanceof ExecutableElement m) || !m.getModifiers().contains(Modifier.PUBLIC)) continue;
            boolean ctor = m.getKind() == ElementKind.CONSTRUCTOR;
            String key = className + "." + (ctor ? "newInstance" : m.getSimpleName()) +
                m.getParameters().stream().map(p -> type(p.asType())).collect(Collectors.joining(",", "(", ")"));
            String text = comment(m), sourceNames = params(m), origin = "";
            if ((text.isBlank() || text.contains("{@inheritDoc}")) && !ctor
                    && !m.getModifiers().contains(Modifier.STATIC)) {
                var parent = inherited(owner, m);
                if (parent != null) {
                    origin = type(parent.getEnclosingElement().asType());
                    sourceNames = params(parent);
                    text = text.isBlank() ? comment(parent) : text.replace("{@inheritDoc}", comment(parent));
                }
            }
            System.out.println(String.join("\t", "method", key, params(m), encode(text), origin, sourceNames));
        }
    }

    public static void main(String[] args) throws Exception {
        var compiler = ToolProvider.getSystemJavaCompiler();
        var diagnostics = new DiagnosticCollector<JavaFileObject>();
        try (var fm = compiler.getStandardFileManager(diagnostics, Locale.ROOT, StandardCharsets.UTF_8)) {
            fm.setLocationFromPaths(StandardLocation.SOURCE_PATH, List.of(Path.of(args[0])));
            var units = fm.list(StandardLocation.SOURCE_PATH, "org.locationtech.jts",
                Set.of(JavaFileObject.Kind.SOURCE), true);
            var task = (JavacTask) compiler.getTask(null, fm, diagnostics,
                List.of("-proc:none", "-implicit:none", "-Xlint:none"), null, units);
            var notices = new TreeSet<String>();
            for (var unit : task.parse()) {
                String source = unit.getSourceFile().getCharContent(true).toString();
                source.lines().takeWhile(line -> !line.startsWith("package "))
                    .map(line -> line.replaceFirst("^[/* ]+", "").trim())
                    .filter(line -> line.startsWith("Copyright")).forEach(notices::add);
            }
            notices.forEach(line -> System.out.println("notice\t" + line));
            var roots = task.analyze();
            var extractor = new SourceDocs(task);
            for (var d : diagnostics.getDiagnostics())
                if (d.getKind() == Diagnostic.Kind.ERROR) throw new IllegalStateException(d.toString());
            for (var e : roots) if (e instanceof TypeElement owner) extractor.visit(owner);
        }
    }
}
