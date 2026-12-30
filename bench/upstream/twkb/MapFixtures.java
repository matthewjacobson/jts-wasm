import java.nio.file.Files;
import java.nio.file.Path;
import org.teavm.asm.ClassReader;
import org.teavm.asm.ClassWriter;
import org.teavm.asm.commons.ClassRemapper;
import org.teavm.asm.commons.SimpleRemapper;

// TeaVM development maps platform classes to T-prefixed implementations.
// Only copy our JDK shims. Never transform the input JTS jar or its tests.
public final class MapFixtures {
    public static void main(String[] args) throws Exception {
        Path root = Path.of(args[0]);
        for (String prefix : new String[]{"java/io/LineNumberReader.class", "java/awt", "javax/xml",
                "org/xml/sax/SAXException.class"}) {
            Path source = root.resolve(prefix);
            if (!Files.exists(source)) continue;
            try (var paths = Files.walk(source)) {
                for (Path path : paths.filter(p -> p.toString().endsWith(".class")).toList()) {
                    String name = root.relativize(path).toString().replace(".class", "");
                    int split = name.lastIndexOf('/') + 1;
                    String mapped = "org/teavm/classlib/" + name.substring(0, split) + "T" + name.substring(split);
                    var output = new ClassWriter(0);
                    new ClassReader(Files.readAllBytes(path)).accept(
                        new ClassRemapper(output, new SimpleRemapper(name, mapped)), 0);
                    Path dest = Path.of(args[1], mapped + ".class");
                    Files.createDirectories(dest.getParent());
                    Files.write(dest, output.toByteArray());
                }
            }
        }
    }
}
