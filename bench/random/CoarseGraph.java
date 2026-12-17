import org.locationtech.jts.algorithm.CGAlgorithmsDD;
import org.locationtech.jts.algorithm.ExactGrid;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.operation.overlayng.OverlayNG;

// Run with either generated graph jar. Isolate robustGrid and the two
// operands of the first binary split, independently of TeaVM and JS.
public class CoarseGraph {
  static final long ORIGIN = 100000000000L;
  static final PrecisionModel PM = new PrecisionModel(10);
  static Coordinate point(int x, int y) {
    return new Coordinate((ORIGIN+x)/10., (ORIGIN+y)/10.);
  }
  static Polygon polygon(int... xy) {
    Coordinate[] ring = new Coordinate[xy.length/2+1];
    for (int k=0; k<xy.length; k+=2) ring[k/2] = point(xy[k],xy[k+1]);
    ring[ring.length-1] = ring[0];
    return new GeometryFactory().createPolygon(ring);
  }
  public static void main(String[] args) {
    ExactGrid.enabled = true;
    Polygon a = polygon(96,101,283,104,291,246,238,281,182,244,110,271);
    Polygon b = polygon(96,100,283,105,290,247,239,280,183,244,111,272);
    Coordinate p = a.getCoordinates()[0], q = a.getCoordinates()[1];
    Coordinate r = b.getCoordinates()[0], s = b.getCoordinates()[1];
    ExactGrid grid = PM.exactGrid();
    Coordinate pixel = CGAlgorithmsDD.exactIntersection(p,q,r,s,grid);
    Coordinate cut = CGAlgorithmsDD.intersection(p,q,b.getCoordinates()[5],r);
    if (!pixel.equals2D(point(189,103)) || !grid.intersects(pixel,p,q)
        || !grid.intersects(pixel,r,s) || grid.intersects(pixel,cut,q))
      throw new AssertionError("Expected the rounded upstream cut to miss the crossing");
    OverlayNG run = new OverlayNG(a,b,PM,OverlayNG.SYMDIFFERENCE);
    run.setStrictMode(true);
    run.setOutputResultEdges(true);
    Geometry edges = run.getResult();
    int in=0, out=0;
    for (int i=0;i<edges.getNumGeometries();i++) {
      Coordinate[] edge = edges.getGeometryN(i).getCoordinates();
      if (edge[0].equals2D(s)) out++;
      if (edge[edge.length-1].equals2D(s)) in++;
    }
    System.out.println("Junction (283,105) has "+in+" incoming and "+out+" outgoing edges");
    boolean previous = args[0].equals("previous");
    if (in!=(previous?3:2) || out!=(previous?1:2)) throw new AssertionError("Unexpected degree");
    OverlayNG xor = new OverlayNG(a,b,PM,OverlayNG.SYMDIFFERENCE);
    xor.setStrictMode(true);
    try {
      Geometry g=xor.getResult();
      if (previous || !g.isValid() || g.getNumGeometries()!=6) throw new AssertionError();
    } catch (TopologyException e) {
      if (!previous || !e.getMessage().contains("Ring edge missing")) throw e;
    }
  }
}
