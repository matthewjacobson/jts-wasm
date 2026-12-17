import java.util.Arrays;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.CoordinateList;

// The number of coordinates in the copy has changed across JTS releases.
// Compute the expectation from the same unmodified JAR used by the build.
class CloneOracle {
  public static void main(String[] args) {
    CoordinateList source = new CoordinateList();
    for (int i = 0; i < 3; i++) source.add(new Coordinate(i, i + 10), false);
    CoordinateList copy = (CoordinateList) source.clone();
    if (args.length == 1 && args[0].equals("--sharing")) {
      java.util.List<Integer> shared = new java.util.ArrayList<>();
      for (int i = 0; i < copy.size(); i++) {
        for (Coordinate original : source) {
          if (original == copy.getCoordinate(i)) shared.add(i);
        }
      }
      System.out.println(shared);
      return;
    }
    int[] xy = new int[2 * copy.size()];
    for (int i = 0; i < copy.size(); i++) {
      Coordinate point = copy.getCoordinate(i);
      xy[2 * i] = (int) point.x;
      xy[2 * i + 1] = (int) point.y;
    }
    System.out.println(Arrays.toString(xy));
  }
}
