package javax.xml.parsers;
import org.xml.sax.*;
import org.xml.sax.helpers.DefaultHandler;
import poc.XmlInput;
public final class SAXParser {
  public void setProperty(String name,Object value) throws SAXNotSupportedException {
    if(("".equals(value)) && (javax.xml.XMLConstants.ACCESS_EXTERNAL_DTD.equals(name)
        || javax.xml.XMLConstants.ACCESS_EXTERNAL_SCHEMA.equals(name)))return;
    throw new SAXNotSupportedException(name);
  }
  public void parse(InputSource source,DefaultHandler handler) throws SAXException,java.io.IOException {
    XmlInput input=new XmlInput(source.getCharacterStream());
    handler.startDocument();
    while(input.next()!=8){
      switch(input.type){
        case 1: handler.startElement("","",input.value,input.attributes); break;
        case 2: handler.endElement("","",input.value); break;
        case 4: handler.characters(input.value.toCharArray(),0,input.value.length()); break;
        case 11: throw new SAXException("DOCTYPE is disabled");
        default: throw new SAXException("Invalid XML or unsupported entity");
      }
    }
    handler.endDocument();
  }
}
