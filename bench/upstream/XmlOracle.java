import java.io.*;
import java.nio.file.*;
import java.util.*;
import org.jdom2.Element;
import org.jdom2.input.SAXBuilder;
import org.locationtech.jts.io.WKBReader;
import org.locationtech.jtstest.geomop.PreparedGeometryOperation;
import org.locationtech.jtstest.testrunner.*;

public class XmlOracle {
  static final BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
  static final WKBReader wkb = new WKBReader();

  static String geometry(Element c, String name) {
    String text = c.getChildTextTrim(name);
    return text == null ? "" : Base64.getEncoder().encodeToString(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }

  static Result decode(String value) throws Exception {
    return switch (value.charAt(0)) {
      case 'G' -> new GeometryResult(wkb.read(Base64.getDecoder().decode(value.substring(1))));
      case 'D' -> new DoubleResult(Double.valueOf(value.substring(1)));
      case 'B' -> new BooleanResult(Boolean.valueOf(value.substring(1)));
      default -> throw new IllegalArgumentException(value);
    };
  }

  static String brief(Object value) {
    String s = (value instanceof Result r ? r.toLongString() : String.valueOf(value)).replaceAll("\\s+", " ");
    return s.substring(0, Math.min(200, s.length()));
  }

  static void compare(String id, Test t, double tolerance) throws Exception {
    String row = input.readLine();
    if (row == null || !row.startsWith(id + "\t")) throw new IOException("Out of order at " + id);
    var c = t.getTestCase();
    var matcher = c.getTestRun().getResultMatcher();
    var target = t.getGeometryIndex().equalsIgnoreCase("A") ? c.getGeometryA() : c.getGeometryB();
    Object[] args = new Object[t.getArgumentCount()];
    for (int i=0; i<args.length; i++) {
      args[i] = switch(t.getArgument(i).toUpperCase(Locale.ROOT)) {
        case "A" -> c.getGeometryA();
        case "B" -> c.getGeometryB();
        case "NULL" -> null;
        default -> t.getArgument(i);
      };
    }
    long start = System.nanoTime();
    t.run();
    long nanos = System.nanoTime() - start;
    Result ref = t.getException() == null ? t.getActualResult() : null;
    String jvm = ref == null ? brief(t.getException()) : t.isPassed() ? "pass" : "fail";
    String wasm = "error", parity = "error", detail = "";
    String payload = row.substring(id.length()+1);
    if (payload.startsWith("E")) {
      String message = payload.substring(1);
      if (t.getException() != null && message.equals(String.valueOf(t.getException().getMessage()).replaceAll("\\s+", " ")))
        parity = "same error message";
      detail = brief(message);
    } else try {
      Result actual = decode(payload);
      wasm = !t.hasExpectedResult() || matcher.isMatch(target,t.getOperation(),args,actual,t.getExpectedResult(),tolerance)
        ? "pass" : "fail";
      parity = ref == null ? "no reference" : actual.equals(ref,0) ? "exact"
        : matcher.isMatch(target,t.getOperation(),args,actual,ref,tolerance) ? "tolerance" : "different";
      if (!wasm.equals("pass") || parity.equals("different"))
        detail = "Wasm " + brief(actual) + " JVM " + brief(ref) + " XML " + brief(t.getExpectedResult());
    } catch (Exception e) { detail = brief(e); }
    String rowResult = String.join("\t", id,jvm,wasm,parity,detail);
    if (Boolean.getBoolean("trial.timing")) {
      rowResult += "\t" + nanos / 1e6;
    } else if ("ng".equals(System.getProperty("jts.overlay")) && "overlayAreaTest".equalsIgnoreCase(t.getOperation()) && ref != null) {
      // The test runner above is authoritative. Replay just the five operations
      // for diagnostics, outside the timing of the unmodified XML test.
      var a = target;
      var b = (org.locationtech.jts.geom.Geometry) args[0];
      var geometries = List.of(a,b,a.union(b),a.intersection(b),a.difference(b),b.difference(a),a.symDifference(b));
      var areas = geometries.stream().map(g -> g.getArea()).toList();
      var points = geometries.stream().map(g -> g.getNumPoints()).toList();
      rowResult += "\t" + nanos / 1e6 + "\t" + areas + "\t" + points;
    }
    System.out.println(rowResult);
  }

  public static void main(String[] args) throws Exception {
    boolean replay = args[0].equals("compare");
    int index = 0;
    Path root = Path.of(args[1]);
    for (String file : Files.readAllLines(Path.of(args[2]))) {
      var path = root.resolve(file).toFile();
      TestReader reader = new TestReader();
      TestRun run = reader.createTestRun(path,++index);
      if (run == null || !reader.getParsingProblems().isEmpty())
        throw new IOException(file + " " + reader.getParsingProblems());
      Element xml = new SAXBuilder().build(path).getRootElement();
      var elements = xml.getChildren("case");
      if (elements.size() != run.getTestCases().size()) throw new IOException("Missing cases in " + file);
      var pm = run.getPrecisionModel();
      String scale = pm.isFloating() ? "" : Double.toString(pm.getScale());
      boolean prepared = run.getGeometryOperation() instanceof PreparedGeometryOperation;
      double tolerance = xml.getChild("tolerance") == null ? 0 : Double.parseDouble(xml.getChildTextTrim("tolerance"));
      for (TestCase c : run.getTestCases()) {
        Element raw = elements.get(c.getCaseIndex()-1);
        if (raw.getChildren("test").size() != c.getTests().size()) throw new IOException("Missing tests in " + file);
        if (!replay) System.out.println(String.join("\t","case",scale,Boolean.toString(prepared),geometry(raw,"a"),geometry(raw,"b")));
        for (Test t : c.getTests()) {
          String id = file + "#" + c.getCaseIndex() + "." + t.getTestIndex();
          if (replay) compare(id,t,tolerance);
          else {
            var fields = new ArrayList<>(List.of("op",id,Integer.toString(c.getLineNumber()),
              Boolean.toString(t.hasExpectedResult()),t.getOperation(),t.getGeometryIndex()));
            for (int i=0; i<t.getArgumentCount(); i++) fields.add(t.getArgument(i));
            System.out.println(String.join("\t",fields));
          }
        }
      }
    }
    if (replay && input.readLine()!=null) throw new IOException("Trailing results");
  }
}
