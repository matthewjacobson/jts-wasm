package poc;
import java.io.*;
import java.net.*;
import java.util.Locale;

public final class TestResources {
  public static int localeCalls,worldCalls,africaCalls;
  public static java.nio.file.Path toPath(File file){
    return java.nio.file.Paths.get(file.getPath());
  }
  public static Locale forLanguageTag(String tag){
    if(!tag.equals("tr")) throw new UnsupportedOperationException(tag);
    localeCalls++;
    return new Locale(tag);
  }
  public static URL getResource(String name) throws IOException {
    if(!name.equals("testdata/world.wkt"))throw new FileNotFoundException(name);
    worldCalls++;
    return new URL("file","",new File("world.wkt").getAbsolutePath());
  }
  public static InputStream getResourceAsStream(String name) throws IOException {
    if(!name.endsWith("data/africa.wkt"))throw new FileNotFoundException(name);
    africaCalls++;
    return new FileInputStream("africa.wkt");
  }
}
