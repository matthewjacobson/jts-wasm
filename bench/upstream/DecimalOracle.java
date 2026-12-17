import java.io.*;
import java.nio.charset.StandardCharsets;

// Independent binary64 oracle. Binary output preserves the sign of zero.
public class DecimalOracle {
  public static void main(String[] args) throws IOException {
    var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.US_ASCII));
    var out = new DataOutputStream(new BufferedOutputStream(System.out));
    for (String line; (line = in.readLine()) != null; )
      out.writeDouble(Double.parseDouble(line));
    out.flush();
  }
}
