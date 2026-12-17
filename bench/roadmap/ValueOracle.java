import java.util.Arrays;
import java.util.Collection;
import java.util.ArrayList;
import org.locationtech.jts.algorithm.*;
import org.locationtech.jts.geomgraph.Edge;
import org.locationtech.jts.geomgraph.Node;
import org.locationtech.jts.geomgraph.DirectedEdgeStar;
import org.locationtech.jts.geomgraph.NodeFactory;
import org.locationtech.jts.geomgraph.GeometryGraph;
import org.locationtech.jts.noding.*;
import org.locationtech.jts.noding.snapround.SnapRoundingNoder;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.geom.util.AffineTransformation;
import org.locationtech.jts.geomgraph.Label;
import org.locationtech.jts.geomgraph.TopologyLocation;
import org.locationtech.jts.linearref.LinearLocation;
import org.locationtech.jts.math.*;
import org.locationtech.jts.triangulate.quadedge.Vertex;
import org.locationtech.jts.triangulate.tri.Tri;

// Construct value arguments independently of TeaVM. Packed arrays travel
// as comma-separated numbers. WKT preserves the fixture's Z ordinates.
class ValueOracle {
    static Class<?> type(String name) throws Exception {
        return switch(name) {
            case "java.lang.Object" -> Object.class;
            case "java.util.Collection" -> Collection.class;
            case "int[]" -> int[].class;
            case "float[]" -> float[].class;
            case "double[]" -> double[].class;
            default -> GeneratedOracle.type(name);
        };
    }
    static double[] doubles(String s) {
        return Arrays.stream(s.split(",")).mapToDouble(Double::parseDouble).toArray();
    }
    static Object argument(String name,String s) throws Exception {
        return switch(name) {
            case "java.lang.Object" -> Integer.valueOf(s);
            case "algorithm.LineIntersector" -> new RobustLineIntersector();
            case "geomgraph.Edge" -> new Edge(Oracle.reader.read(s).getCoordinates(),new Label(0,1,0,2));
            case "geomgraph.EdgeEndStar" -> new DirectedEdgeStar();
            case "geomgraph.NodeFactory" -> new NodeFactory();
            case "geomgraph.GeometryGraph" -> new GeometryGraph(1,Oracle.reader.read(s));
            case "noding.SegmentString","noding.NodedSegmentString" -> new NodedSegmentString(Oracle.reader.read(s).getCoordinates(),1);
            case "noding.SegmentIntersector" -> new IntersectionAdder(new RobustLineIntersector());
            case "noding.Noder" -> new SnapRoundingNoder(new PrecisionModel(100));
            case "java.util.Collection" -> {
                var lines=new ArrayList<SegmentString>();
                for(String wkt:s.split("[|]")) lines.add((SegmentString)argument("noding.SegmentString",wkt));
                yield lines;
            }
            case "int[]" -> Arrays.stream(s.split(",")).mapToInt(Integer::parseInt).toArray();
            case "double[]" -> doubles(s);
            case "float[]" -> {
                double[] ds=doubles(s);
                float[] fs=new float[ds.length];
                for(int i=0;i<ds.length;i++) fs[i]=(float)ds[i];
                yield fs;
            }
            case "math.DD" -> new DD(Double.parseDouble(s));
            case "math.Vector2D" -> new Vector2D(Oracle.reader.read(s).getCoordinate());
            case "math.Vector3D" -> new Vector3D(Oracle.reader.read(s).getCoordinate());
            case "geom.OctagonalEnvelope" -> new OctagonalEnvelope(Oracle.reader.read(s));
            case "geom.IntersectionMatrix" -> new IntersectionMatrix(s);
            case "geom.util.AffineTransformation" -> new AffineTransformation(doubles(s));
            case "geomgraph.Label" -> new Label(0,Location.INTERIOR,Location.BOUNDARY,Location.EXTERIOR);
            case "geomgraph.TopologyLocation" -> new TopologyLocation(0,1,2);
            case "linearref.LinearLocation" -> new LinearLocation(0,1,Double.parseDouble(s));
            case "triangulate.quadedge.Vertex" -> new Vertex(Oracle.reader.read(s).getCoordinate());
            case "geom.CoordinateSequenceFactory" -> new GeometryFactory().getCoordinateSequenceFactory();
            default -> GeneratedOracle.argument(name,s);
        };
    }

    static double[] xy(Coordinate[] coords) {
        double[] out=new double[2*coords.length];
        for(int i=0;i<coords.length;i++){out[2*i]=coords[i].x; out[2*i+1]=coords[i].y;}
        return out;
    }
    static double[] components(Object v) {
        if(v instanceof org.locationtech.jts.geomgraph.index.SegmentIntersector si) {
            Coordinate p=si.getProperIntersectionPoint();
            return new double[]{si.hasIntersection()?1:0,si.hasProperIntersection()?1:0,si.hasProperInteriorIntersection()?1:0,
                p==null?Double.NaN:p.x,p==null?Double.NaN:p.y};
        }
        if(v instanceof Node n)return new double[]{n.getCoordinate().x,n.getCoordinate().y};
        if(v instanceof Edge e)return xy(e.getCoordinates());
        if(v instanceof SegmentString s)return xy(s.getCoordinates());
        if(v instanceof Collection<?> lines){
            double[][] parts=lines.stream().map(item->item instanceof Coordinate c?new double[]{c.x,c.y}:components(item))
                .sorted(Arrays::compare).toArray(double[][]::new);
            return Arrays.stream(parts).flatMapToDouble(a->java.util.stream.DoubleStream.concat(
                java.util.stream.DoubleStream.of(a.length),Arrays.stream(a))).toArray();
        }
        if(v instanceof DD d)return new double[]{d.doubleValue(),d.subtract(d.doubleValue()).doubleValue()};
        if(v instanceof Vector2D p)return new double[]{p.getX(),p.getY()};
        if(v instanceof Vector3D p)return new double[]{p.getX(),p.getY(),p.getZ()};
        if(v instanceof Vertex p)return new double[]{p.getX(),p.getY(),p.getZ()};
        if(v instanceof LinearLocation p)return new double[]{p.getComponentIndex(),p.getSegmentIndex(),p.getSegmentFraction()};
        if(v instanceof Envelope e)return new double[]{e.getMinX(),e.getMaxX(),e.getMinY(),e.getMaxY()};
        if(v instanceof OctagonalEnvelope e)return new double[]{e.getMinX(),e.getMaxX(),e.getMinY(),e.getMaxY(),e.getMinA(),e.getMaxA(),e.getMinB(),e.getMaxB()};
        if(v instanceof AffineTransformation a)return a.getMatrixEntries();
        if(v instanceof LineSegment line)return new double[]{line.p0.x,line.p0.y,line.p1.x,line.p1.y};
        if(v instanceof Tri t)return new double[]{t.getCoordinate(0).x,t.getCoordinate(0).y,t.getCoordinate(1).x,t.getCoordinate(1).y,t.getCoordinate(2).x,t.getCoordinate(2).y};
        if(v instanceof CoordinateSequence seq){
            int dim=seq.getDimension();
            double[] a=new double[3+seq.size()*dim];
            a[0]=seq.size(); a[1]=dim; a[2]=seq.getMeasures();
            for(int i=0;i<seq.size();i++)for(int j=0;j<dim;j++) a[3+i*dim+j]=seq.getOrdinate(i,j);
            return a;
        }
        if(v instanceof double[] a)return a;
        if(v instanceof int[] a)return Arrays.stream(a).asDoubleStream().toArray();
        if(v instanceof float[] a){
            double[] out=new double[a.length];
            for(int i=0;i<a.length;i++)out[i]=a[i];
            return out;
        }
        return null;
    }
}
