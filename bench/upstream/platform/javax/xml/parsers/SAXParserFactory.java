package javax.xml.parsers;
public final class SAXParserFactory {
  public static SAXParserFactory newInstance(){return new SAXParserFactory();}
  public void setNamespaceAware(boolean enabled){if(enabled)throw new UnsupportedOperationException();}
  public void setValidating(boolean enabled){if(enabled)throw new UnsupportedOperationException();}
  public void setXIncludeAware(boolean enabled){if(enabled)throw new UnsupportedOperationException();}
  // XmlHost always enforces these restrictions. Reject attempts to relax them.
  public void setFeature(String name,boolean value) throws ParserConfigurationException {
    switch(name){
      case javax.xml.XMLConstants.FEATURE_SECURE_PROCESSING:
      case "http://apache.org/xml/features/disallow-doctype-decl":
        if(value)return;
        break;
      case "http://xml.org/sax/features/external-general-entities":
      case "http://xml.org/sax/features/external-parameter-entities":
      case "http://apache.org/xml/features/nonvalidating/load-external-dtd":
        if(!value)return;
        break;
    }
    throw new ParserConfigurationException(name);
  }
  public SAXParser newSAXParser(){return new SAXParser();}
}
