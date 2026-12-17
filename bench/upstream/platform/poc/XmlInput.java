package poc;

import java.io.*;
import java.util.function.Function;
import org.xml.sax.helpers.AttributesImpl;

// Minimal cursor used only by the test adapters for JTS's two XML readers.
public final class XmlInput {
  public static Function<String,String> tokenize;
  private final String events;
  private int pos;
  public int type = 7;
  public String value;
  public AttributesImpl attributes;

  public XmlInput(Reader reader) throws IOException {
    StringBuilder xml=new StringBuilder();
    char[] buffer=new char[4096];
    int n;
    while ((n=reader.read(buffer))!=-1) xml.append(buffer,0,n);
    events=tokenize.apply(xml.toString());
  }
  private String field() {
    int end=events.indexOf(':',pos);
    int length=Integer.parseInt(events.substring(pos,end));
    pos=end+1+length;
    return events.substring(end+1,pos);
  }
  public int next(){
    type=Integer.parseInt(field());
    if(type==1||type==2||type==4)value=field();
    if(type==1){
      attributes=new AttributesImpl();
      int count=Integer.parseInt(field());
      while(count-->0)attributes.addAttribute("","",field(),"CDATA",field());
    }
    return type;
  }
}
