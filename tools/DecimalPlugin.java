import org.teavm.model.*;
import org.teavm.model.emit.ProgramEmitter;
import org.teavm.vm.spi.*;

// Apply to the Java runtime, including callers outside WKTReader. Keep TeaVM's
// parser for nondecimal tokens and its normal NumberFormatException behavior.
public final class DecimalPlugin implements TeaVMPlugin, ClassHolderTransformer {
  public void install(TeaVMHost host) { host.add(this); }

  public void transformClass(ClassHolder cls, ClassHolderTransformerContext ctx) {
    if (!cls.getName().equals("java.lang.Double")) return;
    var parse = cls.getMethod(new MethodDescriptor("parseDouble", String.class, double.class));
    var backup = new MethodDescriptor("originalParseDouble", String.class, double.class);
    if (parse == null || !parse.hasModifier(ElementModifier.STATIC) ||
        parse.getProgram() == null || cls.getMethod(backup) != null) {
      throw new IllegalStateException("Review TeaVM Double.parseDouble");
    }

    var fallback = new MethodHolder(backup);
    fallback.getModifiers().add(ElementModifier.STATIC);
    fallback.setLevel(AccessLevel.PRIVATE);
    fallback.setProgram(parse.getProgram());
    cls.addMethod(fallback);

    var body = ProgramEmitter.create(parse, ctx.getHierarchy());
    var text = body.var(1, String.class);
    var value = body.invoke("poc.DecimalParser", "tryJavaDecimal", ValueType.DOUBLE, text);
    body.when(body.invoke(Double.class, "isNaN", boolean.class, value).isTrue()).thenDo(() ->
        body.invoke(Double.class, backup.getName(), double.class, text).returnValue());
    value.returnValue();
  }
}
