import java.io.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.WKBReader;
import org.locationtech.jts.operation.overlayng.*;

// A stock JVM scan of every feature, independent of the browser's STRtree.
// Compare on identical projected coordinates to isolate the overlay calls.
class RangeOracle {
    static WKBReader reader = new WKBReader();
    static Geometry read(String field) throws Exception {
        Geometry g=reader.read(Base64.getDecoder().decode(field));
        if (!g.isValid()) throw new AssertionError("Invalid polygon");
        return g;
    }
    static double error(double v,double expected){
        double diff=Math.abs(v-expected);
        if (!(diff<=1e-7+expected*1e-10)) throw new AssertionError(v+" vs "+expected);
        return diff;
    }
    public static void main(String[] args) throws Exception {
        var in=new BufferedReader(new InputStreamReader(System.in));
        var features=new ArrayList<Geometry>();
        int cases=0,hits=0,comparisons=0;
        double worst=0,delta=0;
        for(String line;(line=in.readLine())!=null;){
            String[] fields=line.split("\t");
            if(fields[0].equals("layer") || fields[0].equals("states")) {
                features.clear();
                for(int i=1;i<fields.length;i++) features.add(read(fields[i]));
                if(fields[0].equals("states")){
                    if(features.size()!=49)throw new AssertionError("Unexpected sample layer");
                    for(int i=0;i<features.size();i++)for(int j=0;j<i;j++){
                        Geometry a=features.get(i),b=features.get(j);
                        if(a.getEnvelopeInternal().intersects(b.getEnvelopeInternal()) && a.relate(b,"T********"))
                            throw new AssertionError("Overlapping sample regions "+i+" and "+j);
                    }
                }
                continue;
            }
            Geometry zone=read(fields[1]);
            var expected=new ArrayList<Geometry>();
            var outputs=new HashMap<Integer,Integer>();
            for(int i=2;i<fields.length;i+=4) outputs.put(Integer.parseInt(fields[i]),i);
            for(int i=0;i<features.size();i++){
                comparisons++;
                Geometry g=OverlayNGRobust.overlay(features.get(i),zone,OverlayNG.INTERSECTION);
                if(g.getArea()==0)continue;
                hits++;
                expected.add(g);
                Integer field=outputs.remove(i);
                if(field==null) throw new AssertionError("Missing region "+i+" in case "+cases);
                Geometry got=read(fields[field+1]);
                worst=Math.max(worst,error(Double.parseDouble(fields[field+2]),g.getArea()));
                double expectedShare=g.getArea()/features.get(i).getArea();
                if(!(Math.abs(Double.parseDouble(fields[field+3])-expectedShare)<=1e-10))
                    throw new AssertionError("Coverage share mismatch for region "+i+" in case "+cases);
                worst=Math.max(worst,error(got.getArea(),g.getArea()));
                double diff=OverlayNGRobust.overlay(g,got,OverlayNG.SYMDIFFERENCE).getArea();
                if(!(diff<=1e-7+g.getArea()*1e-10)) throw new AssertionError("Different clipped shape "+diff);
                delta=Math.max(delta,diff);
            }
            if(!outputs.isEmpty())throw new AssertionError("Spurious intersections");
            double total=expected.isEmpty()?0:OverlayNGRobust.union(expected).getArea();
            worst=Math.max(worst,error(Double.parseDouble(fields[0]),total));
            cases++;
        }
        System.out.printf(Locale.ROOT,"{\"cases\":%d,\"comparisons\":%d,\"positiveClips\":%d,\"maxAreaErrorKm2\":%.12g,\"maxSymDifferenceKm2\":%.12g}%n",
            cases,comparisons,hits,worst,delta);
    }
}
