package javax.xml.stream;

public interface XMLResolver {
  Object resolveEntity(String publicId, String systemId, String baseURI, String namespace)
      throws XMLStreamException;
}
