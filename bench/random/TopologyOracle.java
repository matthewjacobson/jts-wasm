import java.io.*;
import java.util.Base64;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.*;
import org.locationtech.jts.operation.overlayng.*;

// Replay the whole chain in unmodified JVM JTS, with no Wasm intermediates.
// One token per stage: "-" skipped, "!" exception, "~" floating retry.
public class TopologyOracle {
  final WKBWriter writer=new WKBWriter();
  final StringBuilder line=new StringBuilder();
  PrecisionModel grid;
  boolean strict;

  Geometry step(Geometry a, Geometry b, int op) {
    line.append(' ');
    if (a==null || b==null) {
      line.append('-');
      return null;
    }
    Geometry g;
    boolean retry=false;
    try {
      if (grid!=null) {
        OverlayNG run=new OverlayNG(a,b,grid,op);
        run.setStrictMode(strict);
        g=run.getResult();
      } else {
        try {
          g=OverlayNG.overlay(a,b,op);
        } catch (RuntimeException rawFailure) {
          retry=true;
          g=OverlayNGRobust.overlay(a,b,op);
        }
      }
    } catch (RuntimeException e) {
      line.append('!').append(e.getClass().getSimpleName());
      return null;
    }
    if (retry) line.append('~');
    line.append(Base64.getEncoder().encodeToString(writer.write(g)));
    return g;
  }

  void replay(String row,int rounds) throws Exception {
    String[] fields=row.split("\t");
    int scale=Integer.parseInt(fields[0]);
    grid=scale==0 ? null : new PrecisionModel(scale);
    strict=Boolean.parseBoolean(fields[1]);
    WKTReader reader=new WKTReader();
    Geometry a=reader.read(fields[2]), b=reader.read(fields[3]);
    if (!a.isValid() || !b.isValid()) throw new IllegalArgumentException("Invalid fixture");
    line.setLength(0);
    Geometry intersection=step(a,b,OverlayNG.INTERSECTION);
    step(a,b,OverlayNG.UNION);
    step(a,b,OverlayNG.DIFFERENCE);
    step(a,b,OverlayNG.SYMDIFFERENCE);
    Geometry state=intersection==null ? null : a;
    for(int i=0;i<rounds;i++) {
      state=step(state,b,OverlayNG.DIFFERENCE);
      state=step(state,intersection,OverlayNG.UNION);
    }
    System.out.println(line.substring(1));
  }

  public static void main(String[] args) throws Exception {
    BufferedReader input=new BufferedReader(new InputStreamReader(System.in));
    TopologyOracle oracle=new TopologyOracle();
    String row;
    while ((row=input.readLine())!=null) oracle.replay(row,Integer.parseInt(args[0]));
  }
}
