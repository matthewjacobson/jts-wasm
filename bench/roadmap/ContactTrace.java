package poc;

import java.io.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.geom.util.AffineTransformation;
import org.locationtech.jts.io.WKTReader;
import org.locationtech.jts.operation.overlayng.OverlayNG;
import org.locationtech.jts.operation.valid.IsValidOp;

// Replay the arithmetic of the two binary cuts with stock JVM JTS. Keep
// the local origin, projection and grid fallback separate in the trace.
public class ContactTrace {
    static Geometry overlay(Geometry a, Geometry b, int op) {
        return new RobustOverlay(a,b,op).compute(0);
    }
    static Geometry diff(Geometry a, Geometry b) {
        return overlay(a,b,OverlayNG.DIFFERENCE);
    }
    static String holes(Geometry g) {
        int[] counts=new int[g.getNumGeometries()];
        for(int i=0;i<counts.length;i++) counts[i]=((Polygon)g.getGeometryN(i)).getNumInteriorRing();
        Arrays.sort(counts);
        return Arrays.toString(counts);
    }
    static String error(Geometry g,double x,double y) {
        var e=new IsValidOp(g).getValidationError();
        if(e==null)return "null";
        var p=e.getCoordinate();
        return "["+e.getErrorType()+","+(p.x-x)+","+(p.y-y)+"]";
    }
    public static void main(String[] args) throws Exception {
        var reader=new WKTReader();
        var in=new BufferedReader(new InputStreamReader(System.in));
        for(String row;(row=in.readLine())!=null;){
            var data=row.split("\t");
            double x=Double.parseDouble(data[0]),y=Double.parseDouble(data[1]);
            var local=AffineTransformation.translationInstance(-x,-y);
            var a=reader.read(data[2]);
            var b=reader.read(data[3]);
            var c=reader.read(data[4]);
            var cut=diff(local.transform(b),local.transform(c));
            var fine=diff(local.transform(a),cut);
            var projected=AffineTransformation.translationInstance(x,y).transform(fine);
            var split=overlay(diff(a,b),overlay(a,c,OverlayNG.INTERSECTION),OverlayNG.UNION);
            System.out.println("{\"fine\":"+holes(fine)+",\"projectionError\":"+error(projected,x,y)
                +",\"split\":"+holes(split)+"}");
        }
    }
}
