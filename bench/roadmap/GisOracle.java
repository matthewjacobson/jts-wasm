import java.io.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.index.strtree.STRtree;
import org.locationtech.jts.io.*;
import org.locationtech.jts.simplify.TopologyPreservingSimplifier;

class GisOracle {
    public static void main(String[] args) throws Exception {
        WKTReader reader=new WKTReader();
        WKBWriter writer=new WKBWriter();
        var items=new ArrayList<Geometry>();
        var index=new STRtree();
        var in=new BufferedReader(new InputStreamReader(System.in));
        for(String line;(line=in.readLine())!=null;){
            Geometry g=reader.read(line);
            index.insert(g.getEnvelopeInternal(),items.size());
            items.add(g);
        }
        for(Geometry g:items){
            var hits=new ArrayList<Integer>();
            for(Object id:index.query(g.getEnvelopeInternal()))hits.add((Integer)id);
            Collections.sort(hits);
            double tolerance=g.getEnvelopeInternal().getWidth()/500;
            Geometry reduced=TopologyPreservingSimplifier.simplify(g,tolerance);
            if(!g.isValid()||!reduced.isValid())throw new IllegalStateException("Invalid geometry");
            Coordinate centre=g.getEnvelopeInternal().centre();
            String probe="POINT ("+centre.x+" "+centre.y+")";
            System.out.println(g.getNumPoints()+"\t"+g.getArea()+"\t"+hits+"\t"+
                Base64.getEncoder().encodeToString(writer.write(reduced))+"\t"+probe+"\t"+g.intersects(reader.read(probe)));
        }
    }
}
