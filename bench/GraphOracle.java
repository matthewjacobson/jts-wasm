import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.io.WKBWriter;
import org.locationtech.jts.io.WKTReader;

// Run only with the original Maven JAR. Hash the complete, ordered XY output,
// including all component types, ring boundaries and repeated coordinates.
class GraphOracle {
    public static void main(String[] args) throws Exception {
        var in = new BufferedReader(new InputStreamReader(System.in));
        var reader = new WKTReader();
        var writer = new WKBWriter();
        var digest = MessageDigest.getInstance("SHA-256");
        for (String line; (line = in.readLine()) != null;) {
            String[] pair = line.split("\t");
            Geometry a = reader.read(pair[0]), b = reader.read(pair[1]);
            for (Geometry result : new Geometry[] {
                    a.intersection(b), a.union(b), a.difference(b), a.symDifference(b) }) {
                System.out.println(HexFormat.of().formatHex(digest.digest(writer.write(result))));
            }
        }
    }
}
