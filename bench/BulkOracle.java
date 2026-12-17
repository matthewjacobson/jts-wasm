import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.Base64;
import org.locationtech.jts.io.ByteOrderValues;
import org.locationtech.jts.io.WKBWriter;
import org.locationtech.jts.io.WKTReader;

// Produce reference bytes independently of TeaVM and the JavaScript codecs.
class BulkOracle {
    public static void main(String[] args) throws Exception {
        var in = new BufferedReader(new InputStreamReader(System.in));
        var reader = new WKTReader();
        var big = new WKBWriter();
        var little = new WKBWriter(2, ByteOrderValues.LITTLE_ENDIAN);
        var b64 = Base64.getEncoder();
        for (String line; (line = in.readLine()) != null;) {
            var g = reader.read(line);
            System.out.println(b64.encodeToString(big.write(g)) + "\t" + b64.encodeToString(little.write(g)));
        }
    }
}
