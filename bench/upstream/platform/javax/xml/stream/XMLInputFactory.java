package javax.xml.stream;
import poc.XmlInput;

public final class XMLInputFactory {
  // Fixed host policy. A resolver can be registered, but no external lookup
  // is requested when DTDs and external entities are disabled.
  private XMLResolver resolver;
  public void setXMLResolver(XMLResolver value){resolver=value;}
  public XMLResolver getXMLResolver(){return resolver;}
  public boolean isPropertySupported(String name){
    return "javax.xml.stream.supportDTD".equals(name)
        || "javax.xml.stream.isSupportingExternalEntities".equals(name)
        || javax.xml.XMLConstants.ACCESS_EXTERNAL_DTD.equals(name)
        || javax.xml.XMLConstants.ACCESS_EXTERNAL_SCHEMA.equals(name);
  }
  public Object getProperty(String name){
    if(!isPropertySupported(name))throw new IllegalArgumentException(name);
    if(name.startsWith("javax.xml.stream."))return Boolean.FALSE;
    return "";
  }
  public void setProperty(String name,Object value){
    if(!getProperty(name).equals(value))throw new IllegalArgumentException(name);
  }
  public static XMLInputFactory newInstance(){return new XMLInputFactory();}
  public XMLStreamReader createXMLStreamReader(java.io.Reader reader) throws XMLStreamException {
    try {return new Cursor(new XmlInput(reader));}
    catch(java.io.IOException e){throw new XMLStreamException(e.toString());}
  }
  private static final class Cursor implements XMLStreamReader {
    private final XmlInput in;
    Cursor(XmlInput input){in=input;}
    public boolean hasNext(){return in.type!=8;}
    public boolean isStartElement(){return in.type==1;}
    public boolean isEndElement(){return in.type==2;}
    public int next() throws XMLStreamException {
      int event;
      do {event=in.next();} while(event==11);
      if(event==0||event==9)throw new XMLStreamException("Invalid XML or unsupported entity");
      return event;
    }
    public String getLocalName(){return in.value;}
    public String getElementText() throws XMLStreamException {
      if(!isStartElement())throw new XMLStreamException("Expected an element");
      StringBuilder text=new StringBuilder();
      while(next()==4)text.append(in.value);
      if(!isEndElement())throw new XMLStreamException("Expected text content");
      return text.toString();
    }
  }
}
