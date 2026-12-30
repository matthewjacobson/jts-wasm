import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import junit.framework.TestCase;
import org.junit.Test;
import org.junit.runner.*;
import org.junit.runner.notification.*;

// Discover with JUnit on stock Core. Generate direct calls because TeaVM
// cannot discover test methods by reflection at run time.
public class CoreSuite extends RunListener {
  final Map<String,String> outcomes = new TreeMap<>();
  final Map<String,Long> durations = new HashMap<>();
  Runnable resetOverlay;
  long start;

  static String id(Description d) { return d.getClassName() + "#" + d.getMethodName(); }
  public void testStarted(Description d) {
    if (resetOverlay != null) resetOverlay.run();
    if (outcomes.put(id(d), "pass") != null) throw new IllegalStateException("Duplicate " + id(d));
    if (resetOverlay != null) start = System.nanoTime();
  }
  public void testFinished(Description d) {
    if (resetOverlay != null) durations.put(id(d), System.nanoTime() - start);
  }
  public void testFailure(Failure f) {
    outcomes.put(id(f.getDescription()), f.getException().toString().replaceAll("\\s+", " "));
  }

  static String skip(String id) {
    if (id.contains(".awt.")) return "Java2D";
    if (id.endsWith("#testTurkishLocale")) return "Locale.forLanguageTag";
    if (id.contains(".io.gml2.") || id.contains(".io.kml.KMLReaderTest#")) return "XML parser";
    if (id.endsWith("#testSerializable") || id.endsWith("#testSerialization")) return "Java object serialization";
    if (id.endsWith("InteriorPointTest#testAll") || id.contains("CascadedPolygonUnionFileTest#"))
      return "external resource";
    return "";
  }

  public static void main(String[] args) throws Exception {
    var suite = new CoreSuite();
    if (args.length == 3) {
      suite.resetOverlay = (Runnable) Class.forName(args[2]).getConstructor().newInstance();
      suite.resetOverlay.run();
    }
    var junit = new JUnitCore();
    junit.addListener(suite);
    for (String name : Files.readAllLines(Path.of(args[0]))) {
      Class<?> type = Class.forName(name);
      if (Modifier.isAbstract(type.getModifiers())) continue;
      if (!TestCase.class.isAssignableFrom(type)
          && Arrays.stream(type.getMethods()).noneMatch(m -> m.isAnnotationPresent(Test.class))) continue;
      var result = junit.run(type);
      if (result.getIgnoreCount() + result.getAssumptionFailureCount() != 0)
        throw new IllegalStateException("Review skipped tests in " + name);
    }
    List<String> rows = new ArrayList<>();
    for (var entry : suite.outcomes.entrySet()) {
      String id = entry.getKey();
      String[] parts = id.split("#");
      var type = Class.forName(parts[0]);
      Method method = type.getMethod(parts[1]);
      Test test = method.getAnnotation(Test.class);
      if (test != null && (test.expected() != Test.None.class || test.timeout() != 0))
        throw new IllegalStateException("Review JUnit annotation " + id);
      String param = "";
      try {
        type.getConstructor(String.class);
        param = "\"" + parts[1] + "\"";
      } catch (NoSuchMethodException e) { type.getConstructor(); }
      boolean hooks = false;
      for (Class<?> parent = type; parent != TestCase.class && parent != null; parent = parent.getSuperclass()) {
        for (Method m : parent.getDeclaredMethods()) {
          if ((m.getName().equals("setUp") || m.getName().equals("tearDown")) && m.getParameterCount()==0)
            hooks = true;
        }
      }
      String row = String.join("\t", id, entry.getValue(), skip(id), Boolean.toString(hooks), param);
      if (suite.resetOverlay != null) row += "\t" + suite.durations.get(id);
      rows.add(row);
    }
    Files.write(Path.of(args[1]), rows);
  }
}
