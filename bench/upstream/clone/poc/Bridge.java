package poc;
import java.util.ArrayList;
public class Bridge {
  static class Tagged extends ArrayList<Object> {
    final Object tag = new Object();
    int count() { return modCount; }
    public Tagged clone() { return (Tagged) super.clone(); }
  }
  @org.teavm.jso.JSExport public static String check() {
    Tagged a = new Tagged();
    Tagged empty = a.clone();
    empty.add(null);
    if (!a.isEmpty() || empty.size() != 1) return "empty";
    for (int n: new int[]{1,3,10,257,4096}) {
      a.clear();
      for(int i=0;i<n;i++) a.add(new Object());
      Tagged b = a.clone();
      if (a == b || b.tag != a.tag || b.count() != 0 || b.size() != n) return "fields";
      if (a.get(n-1) != b.get(n-1)) return "element identity";
      a.set(n-1,null);
      if (b.get(n-1)==null) return "storage";
      b.add(null);
      if (a.size()!=n || b.size()!=n+1) return "append";
      Tagged c = b.clone();
      if (c.size()!=n+1 || c.get(n)!=null || c.tag!=a.tag) return "repeat";
    }
    ArrayList<Object> list = new ArrayList<>();
    list.add(new Object());
    ArrayList<?> base = (ArrayList<?>)list.clone();
    if(list == base || base.get(0)!=list.get(0))return "base";
    return "pass";
  }
  public static void main(String[] args) { System.out.println(check()); }
}
