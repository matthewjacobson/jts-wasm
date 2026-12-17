import org.teavm.model.*;
import org.teavm.model.emit.ProgramEmitter;
import org.teavm.vm.spi.*;

// Registered only on the Core probe classpath. Adapt TeaVM's Java platform,
// never the JTS or JUnit classes. Keep the supported operations deliberately small.
public final class TestPlatformPlugin implements TeaVMPlugin, ClassHolderTransformer {
  public void install(TeaVMHost host) { host.add(this); }
  public void transformClass(ClassHolder cls, ClassHolderTransformerContext context) {
    switch(cls.getName()) {
      case "java.io.File" -> {
        var signature=new MethodDescriptor("toPath",java.nio.file.Path.class);
        if(cls.getMethod(signature)==null){
          var method=new MethodHolder(signature);
          method.setLevel(AccessLevel.PUBLIC);
          cls.addMethod(method);
          var body=ProgramEmitter.create(method,context.getHierarchy());
          body.invoke("poc.TestResources","toPath",ValueType.parse(java.nio.file.Path.class),
              body.var(0,java.io.File.class)).returnValue();
        }
      }
      case "java.util.Locale" -> forward(cls,context,"forLanguageTag",java.util.Locale.class,true);
      case "java.lang.ClassLoader" -> {
        forward(cls,context,"getResource",java.net.URL.class,false);
        forward(cls,context,"getResourceAsStream",java.io.InputStream.class,false);
      }
    }
  }
  private void forward(ClassHolder cls, ClassHolderTransformerContext ctx,String name,Class<?> result,boolean stat) {
    var signature=new MethodDescriptor(name,String.class,result);
    var method=cls.getMethod(signature);
    if(method==null){
      method=new MethodHolder(signature);
      method.setLevel(AccessLevel.PUBLIC);
      if(stat)method.getModifiers().add(ElementModifier.STATIC);
      cls.addMethod(method);
    }
    var body=ProgramEmitter.create(method,ctx.getHierarchy());
    body.invoke("poc.TestResources",name,ValueType.parse(result),body.var(1,String.class)).returnValue();
  }
}
