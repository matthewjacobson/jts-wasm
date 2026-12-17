package org.xml.sax;

// The JDK implementation's initializer requires Java object serialization.
public class SAXException extends Exception {
  public SAXException(String message){super(message);}
  public SAXException(Exception cause){super(cause);}
  public SAXException(String message,Exception cause){super(message,cause);}
}
