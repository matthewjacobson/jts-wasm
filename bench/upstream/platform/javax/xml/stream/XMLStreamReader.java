package javax.xml.stream;
public interface XMLStreamReader {
  boolean hasNext();
  boolean isStartElement();
  boolean isEndElement();
  int next() throws XMLStreamException;
  String getLocalName();
  String getElementText() throws XMLStreamException;
}
