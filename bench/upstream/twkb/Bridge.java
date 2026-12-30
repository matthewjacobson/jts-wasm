package poc;
import org.teavm.jso.JSExport;
public class Bridge {
 @JSExport public static int test(int count) {
   return read(count, null);
 }
 private static int read(int count, long[] target) {
   int total=0;
   for(int i=0; i<count; i++) {
     long id=i+1;
     total+=id;
     if(target!=null)target[i]=id;
   }
   return total;
 }
}
