import java.nio.file.Path;
import java.util.*;
import org.locationtech.jts.algorithm.distance.DiscreteHausdorffDistance;
import org.locationtech.jts.operation.union.UnaryUnionOp;
import org.locationtech.jtstest.testrunner.*;

// Revisit changed geometry expectations after timing. Never relax the XML matcher.
public class OverlayDifferences {
  public static void main(String[] args) throws Exception {
    var wanted = new LinkedHashSet<>(Arrays.asList(args).subList(1, args.length));
    var files = new LinkedHashSet<String>();
    for (var id : wanted) files.add(id.substring(0, id.lastIndexOf('#')));
    for (var file : files) {
      var reader = new TestReader();
      var run = reader.createTestRun(Path.of(args[0],file).toFile(), 1);
      if (run == null || !reader.getParsingProblems().isEmpty()) throw new IllegalStateException(file);
      for (TestCase c : run.getTestCases()) for (Test t : c.getTests()) {
        var id = file + "#" + c.getCaseIndex() + "." + t.getTestIndex();
        if (!wanted.remove(id)) continue;
        t.run();
        if (t.isPassed()) throw new AssertionError("Unstable XML result for " + id);
        if (!(t.getExpectedResult() instanceof GeometryResult expected)
            || !(t.getActualResult() instanceof GeometryResult actual)) continue;
        var a = expected.getGeometry();
        var b = actual.getGeometry();
        // Dissolve redundant linework for a secondary structural comparison.
        boolean same = UnaryUnionOp.union(a).norm().equalsExact(UnaryUnionOp.union(b).norm());
        System.out.println(String.join("\t", id, a.getGeometryType(), b.getGeometryType(),
            ""+a.getNumPoints(), ""+b.getNumPoints(), ""+a.isValid(), ""+b.isValid(), ""+same,
            ""+(b.getArea()-a.getArea()), ""+(b.getLength()-a.getLength()),
            ""+DiscreteHausdorffDistance.distance(a,b)));
      }
    }
    if (!wanted.isEmpty()) throw new AssertionError("Missing XML tests " + wanted);
  }
}
