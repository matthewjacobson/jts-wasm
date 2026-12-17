import java.io.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.WKTReader;
import org.locationtech.jts.operation.overlay.snap.GeometrySnapper;
import org.locationtech.jts.operation.overlayng.OverlayNGRobust;
import org.locationtech.jts.operation.overlayng.OverlayNG;
import org.locationtech.jts.operation.polygonize.Polygonizer;
import org.locationtech.jts.precision.GeometryPrecisionReducer;
import org.locationtech.jts.simplify.TopologyPreservingSimplifier;

// Run once for every distinct browser output. No JS engine supplies expected IDs or geometry.
public class MigrationOracle {
  static final WKTReader reader = new WKTReader();
  static final List<Geometry> parcels = new ArrayList<>();
  static final List<String> ids = new ArrayList<>();
  static final Map<String,Map<String,Geometry>> expected = new LinkedHashMap<>();
  static final Map<String,String> flags = new HashMap<>();

  static void reference(String[] fields) throws Exception {
    Geometry input = reader.read(fields[2]);
    if (fields[0].equals("parcel")) {
      parcels.add(input);
      ids.add(fields[1]);
      return;
    }
    String key = fields[0];
    var shapes = new LinkedHashMap<String,Geometry>();
    expected.put(key, shapes);
    if (key.startsWith("cleanup")) {
      flags.put(key, String.valueOf(input.isValid()));
      Geometry repaired = input.isValid() ? input : input.buffer(0);
      Geometry simplified = TopologyPreservingSimplifier.simplify(repaired, 0.35);
      shapes.put("repair", repaired);
      shapes.put("simplify", simplified);
      shapes.put("grid", GeometryPrecisionReducer.reduce(simplified, new PrecisionModel(10)));
      return;
    }
    int seed = Integer.parseInt(fields[1]);
    Geometry parcel = parcels.get(seed);
    if (key.startsWith("analyze")) {
      Geometry zone = input.buffer(150, 8);
      var neighbors = new TreeSet<String>();
      for (int i = 0; i < parcels.size(); i++) {
        Geometry g = parcels.get(i);
        if (zone.getEnvelopeInternal().intersects(g.getEnvelopeInternal())) {
          Geometry clip = g.intersection(zone);
          if (clip.getArea() > 0) shapes.put(ids.get(i), clip);
        }
        if (i != seed && parcel.touches(g) && parcel.intersection(g).getLength() > 0)
          neighbors.add(ids.get(i));
      }
      if (shapes.isEmpty()) throw new AssertionError(key);
      flags.put(key, String.join(",", neighbors));
    } else {
      Geometry cut = new GeometrySnapper(input).snapTo(parcel, 0.1);
      Polygonizer p = new Polygonizer();
      p.add(parcel.getBoundary().union(cut));
      List<Geometry> parts = new ArrayList<>();
      for (Object member : p.getPolygons()) {
        Geometry piece = (Geometry)member;
        if (parcel.covers(piece.getInteriorPoint())) parts.add(piece);
      }
      if (parts.size()!=2 || cut.equalsExact(input)) throw new AssertionError(key);
      parts.sort(Comparator.comparingDouble(Geometry::getArea));
      shapes.put("cut",cut);
      shapes.put("small",parts.get(0));
      shapes.put("large",parts.get(1));
      shapes.put("merged",parcel);
    }
  }

  static String compare(Geometry a, Geometry b, double floor) {
    if (!b.isValid() || b.isEmpty()) return "invalid/empty";
    if (a.getDimension()==1) return a.equalsTopo(b) ? null : "snap";
    if (a.getNumGeometries()!=b.getNumGeometries()) return "components";
    int holes = 0;
    for (int i=0; i<a.getNumGeometries(); i++)
      holes += ((Polygon)a.getGeometryN(i)).getNumInteriorRing()
             - ((Polygon)b.getGeometryN(i)).getNumInteriorRing();
    if (holes!=0) return "holes";
    if (a.equalsExact(b)) return null;
    double delta = OverlayNGRobust.overlay(a,b,OverlayNG.SYMDIFFERENCE).getArea();
    return delta <= Math.max(floor,a.getArea()*1e-9) ? null : "symmetric difference " + delta;
  }

  public static void main(String[] args) throws Exception {
    var in = new BufferedReader(new InputStreamReader(System.in));
    String line;
    if (args.length==1 && args[0].equals("turf")) {
      while ((line=in.readLine())!=null) {
        String[] row = line.split("\t");
        Geometry a = reader.read(row[2]), b = reader.read(row[3]);
        boolean pair = row[0].equals("pair");
        if (!pair) a = a.buffer(Double.parseDouble(row[4]),Integer.parseInt(row[5]));
        if (a.isEmpty() && b.isEmpty()) continue;
        String diff = a.isValid() ? compare(a,b,pair ? 1e-14 : 1e-7) : "invalid original";
        if (diff!=null) System.out.println(row[0]+"\t"+row[1]+(pair ? "" : " "+row[4]+" m")+" "+diff);
      }
      return;
    }
    while (!(line=in.readLine()).equals("results")) reference(line.split("\t"));
    while ((line=in.readLine())!=null) {
      String[] row = line.split("\t",-1);
      String key = row[1];
      String reason = null;
      try {
        var actual = new TreeMap<String,Geometry>();
        for (int i=3; i<row.length; i+=2)
          if (actual.put(row[i],reader.read(row[i+1]))!=null) throw new Exception("duplicate ID");
        var ref = expected.get(key);
        if (key.startsWith("edit") && actual.containsKey("small") && actual.containsKey("large")
            && actual.get("small").getArea()>actual.get("large").getArea())
          actual.put("small",actual.put("large",actual.get("small")));
        if (!flags.getOrDefault(key,"").equals(row[2])) reason = key.startsWith("cleanup") ? "validity" : "neighbors";
        else if (!ref.keySet().equals(actual.keySet())) reason = "IDs/count";
        else for (String id : ref.keySet()) {
          String diff = compare(ref.get(id),actual.get(id),1e-7);
          if (diff!=null) { reason=id+" "+diff; break; }
        }
      } catch (Exception ex) { reason=ex.toString(); }
      System.out.println(row[0]+"\t"+key+"\t"+(reason==null ? "ok" : reason));
    }
  }
}
