import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.WKBReader;

// Each row is a sequence of exact, inventory-derived signatures. Run
// against the Maven jar without TeaVM's generated bridge or source edits.
class Compat {
    static final GeometryFactory factory = new GeometryFactory();
    static Object invoke(String[] row) throws Exception {
        Object receiver = null, value = null;
        for (int i=2;i<row.length;) {
            Class<?> owner = ValueOracle.type(row[i++]);
            String method = row[i++], params = row[i++];
            String[] names = params.isEmpty() ? new String[0] : params.split(",");
            Class<?>[] types = new Class<?>[names.length];
            Object[] args = new Object[names.length];
            for (int j=0;j<names.length;j++) {
                types[j] = ValueOracle.type(names[j]);
                String arg = row[i++];
                args[j] = ValueOracle.argument(names[j],arg);
            }
            if (method.equals("newInstance")) value = receiver = owner.getConstructor(types).newInstance(args);
            else {
                Method target = owner.getDeclaredMethod(method,types);
                value = target.invoke(receiver,args);
                if (target.getReturnType()==void.class) value=receiver;
            }
        }
        if (value instanceof List<?> ids && row[2].startsWith("index.")) return ids.stream().map(Object::toString).sorted().toList().toString();
        return value;
    }
    static boolean equal(Object ref,String actual,double eps) throws Exception {
        if (ref==null) return actual.equals("null");
        if (ref instanceof Coordinate c) {
            String[] coords=actual.split(",");
            return coords.length==4 && equal(c.x,coords[0],eps) && equal(c.y,coords[1],eps)
                && equal(c.getZ(),coords[2],eps) && equal(c.getM(),coords[3],eps);
        }
        if (ref instanceof Geometry g) {
            Geometry v=decode(actual);
            if (v==null) return false;
            return g.getGeometryType().equals(v.getGeometryType()) && g.isValid()==v.isValid()
                && g.norm().equalsExact(v.norm(),eps);
        }
        if (ref instanceof Object[] gs) {
            String[] parts=actual.isEmpty()?new String[0]:actual.split("[|]",-1);
            if (gs.length!=parts.length) return false;
            for (int i=0;i<parts.length;i++) if (!equal(gs[i],parts[i],eps)) return false;
            return true;
        }
        double[] fields=ValueOracle.components(ref);
        if(fields!=null) {
            if (!actual.startsWith("@")) return false;
            String[] values=actual.length()==1?new String[0]:actual.substring(1).split(",");
            if (fields.length!=values.length) return false;
            for(int i=0;i<fields.length;i++) if(!equal(fields[i],values[i],ref instanceof org.locationtech.jts.math.DD ? 0 : eps))return false;
            return true;
        }
        if (ref instanceof Double d) {
            double other=Double.parseDouble(actual);
            return Double.compare(d,other)==0 || (Double.isFinite(d) && Double.isFinite(other)
                && Math.abs(d-other)<=eps*Math.max(1,Math.abs(d)));
        }
        return ref.toString().equals(actual);
    }
    static Geometry decode(String text) throws Exception {
        int split=text.indexOf(':');
        if (split<0) return null;
        Geometry v=new WKBReader().read(Base64.getDecoder().decode(text.substring(split+1)));
        // WKB erases LinearRing, so carry the actual runtime type separately.
        String type=text.substring(0,split);
        if (type.equals("LinearRing") && v instanceof LineString) v=factory.createLinearRing(v.getCoordinates());
        return type.equals(v.getGeometryType())?v:null;
    }
    static boolean alternateCircle(Geometry ref,String[] row) throws Exception {
        Geometry polygon=Oracle.reader.read(row[5]), boundary=polygon.getBoundary();
        Geometry v=decode(row[0]);
        if (v==null || !v.isValid() || !v.getGeometryType().equals(ref.getGeometryType()) ||
                v.getNumPoints()!=ref.getNumPoints()) return false;
        Point centre=factory.createPoint(v.getCoordinate());
        double radius=centre.distance(boundary);
        double expected=factory.createPoint(ref.getCoordinate()).distance(boundary);
        if (!polygon.covers(centre) || Math.abs(radius-expected)>1e-10) return false;
        return v instanceof Point || (v instanceof LineString line &&
            line.getEndPoint().distance(boundary)<1e-10 && Math.abs(line.getLength()-radius)<1e-10);
    }
    static String check(String[] row) throws Exception {
        Object ref;
        try {ref=invoke(row);}
        catch (InvocationTargetException e) {
            return "JVM_ERROR "+e.getCause().getClass().getSimpleName()+" "+e.getCause().getMessage();
        }
        if (!row[0].startsWith("!") && equal(ref,row[0],Double.parseDouble(row[1]))) return "PASS";
        if (row[2].equals("algorithm.construct.MaximumInscribedCircle") &&
                !row[0].startsWith("!") && alternateCircle((Geometry)ref,row)) return "EQUAL_RADIUS "+ref;
        String text=ref instanceof Object[] a?Arrays.toString(a):String.valueOf(ref);
        return "DIFFERENCE "+text.substring(0,Math.min(180,text.length()));
    }
    public static void main(String[] args) throws Exception {
        var in=new BufferedReader(new InputStreamReader(System.in));
        for (String line;(line=in.readLine())!=null;) {
            System.out.println(check(line.split("\t",-1)).replaceAll("[\\r\\n\\t]+"," "));
        }
    }
}
