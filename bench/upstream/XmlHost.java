import java.io.*;
import java.nio.file.*;
import javax.xml.stream.*;
import static java.nio.charset.StandardCharsets.UTF_8;

// This process has no JTS dependency. Only the platform tokenizer runs here.
// The event stream is length-prefixed in UTF-16 code units.
public class XmlHost {
  static void field(StringBuilder out,String text) {
    out.append(text.length()).append(':').append(text);
  }
  public static void main(String[] args) throws Exception {
    if (args.length != 0) {
      // Use the local JDK's SAX interfaces, data objects and default handler
      // in the temporary test module. They never enter the npm distribution.
      for (String name : new String[]{"Attributes","ContentHandler","DTDHandler","EntityResolver",
          "SAXNotRecognizedException","SAXNotSupportedException","ErrorHandler","InputSource","Locator","SAXParseException",
          "helpers/DefaultHandler","helpers/AttributesImpl"}) {
        String entry="org/xml/sax/"+name+".class";
        Path path=Path.of(args[0],entry);
        Files.createDirectories(path.getParent());
        try (var in=ClassLoader.getPlatformClassLoader().getResourceAsStream(entry)) {
          Files.copy(in,path);
        }
      }
      String error="javax/xml/parsers/ParserConfigurationException.class";
      Path to=Path.of(args[0],error);
      Files.createDirectories(to.getParent());
      try(var in=ClassLoader.getPlatformClassLoader().getResourceAsStream(error)) { Files.copy(in,to); }
      Path desktop=FileSystems.getFileSystem(java.net.URI.create("jrt:/")).getPath("/modules/java.desktop");
      try(var paths=Files.list(desktop.resolve("java/awt/geom"))){
        for(Path src:paths.toList()){
          Path dst=Path.of(args[0],desktop.relativize(src).toString());
          Files.createDirectories(dst.getParent());
          Files.copy(src,dst);
        }
      }
      Files.copy(desktop.resolve("java/awt/Shape.class"),Path.of(args[0],"java/awt/Shape.class"));
      return;
    }
    XMLInputFactory f=XMLInputFactory.newFactory();
    f.setProperty(XMLInputFactory.IS_NAMESPACE_AWARE,false);
    f.setProperty(XMLInputFactory.SUPPORT_DTD,false);
    f.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES,false);
    f.setProperty(XMLInputFactory.IS_COALESCING,true);
    f.setProperty(javax.xml.XMLConstants.ACCESS_EXTERNAL_DTD,"");
    f.setXMLResolver((id,system,base,ns)->{throw new XMLStreamException("External resolution disabled");});
    try {
      var reader=f.createXMLStreamReader(new InputStreamReader(System.in,UTF_8));
      var out=new StringBuilder();
      while (reader.hasNext()) {
        switch (reader.next()) {
          case XMLStreamConstants.START_ELEMENT -> {
            field(out,"1");
            field(out,reader.getLocalName());
            field(out,Integer.toString(reader.getAttributeCount()));
            for (int i=0;i<reader.getAttributeCount();i++) {
              field(out,reader.getAttributeLocalName(i));
              field(out,reader.getAttributeValue(i));
            }
          }
          case XMLStreamConstants.END_ELEMENT -> { field(out,"2"); field(out,reader.getLocalName()); }
          case XMLStreamConstants.CHARACTERS -> { field(out,"4"); field(out,reader.getText()); }
          // Pass a marker only. Never expand or forward DTD content.
          case XMLStreamConstants.DTD -> field(out,"11");
          case XMLStreamConstants.ENTITY_REFERENCE -> field(out,"9");
        }
      }
      reader.close();
      field(out,"8");
      System.out.write(out.toString().getBytes(UTF_8));
    } catch(XMLStreamException invalid) {
      // Report a parser error inside Wasm, where the caller can catch it.
      System.out.print("1:0");
    }
    System.out.flush();
  }
}
