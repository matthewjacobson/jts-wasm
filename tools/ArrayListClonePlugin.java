import java.util.ArrayList;
import java.util.Arrays;
import org.teavm.model.*;
import org.teavm.model.emit.ProgramEmitter;
import org.teavm.model.instructions.ConstructInstruction;
import org.teavm.vm.spi.*;

// Upstream tracking: https://github.com/konsoletyper/teavm/issues/1451
// TeaVM 0.17.1 constructs a base ArrayList in clone(). Java subclasses
// calling super.clone() need the receiver's concrete type and fields.
public final class ArrayListClonePlugin implements TeaVMPlugin, ClassHolderTransformer {
  public void install(TeaVMHost host) { host.add(this); }

  public void transformClass(ClassHolder cls, ClassHolderTransformerContext ctx) {
    if (!cls.getName().equals("java.util.ArrayList")) return;
    var clone = cls.getMethod(new MethodDescriptor("clone", Object.class));
    if (clone == null || clone.getProgram() == null || clone.hasModifier(ElementModifier.STATIC)
        || cls.getField("array") == null || !ValueType.parse(Object[].class).equals(cls.getField("array").getType())
        || cls.getField("size") == null || !ValueType.INTEGER.equals(cls.getField("size").getType())) {
      throw new IllegalStateException("Review TeaVM ArrayList clone layout");
    }
    int allocations = 0;
    for (var block : clone.getProgram().getBasicBlocks()) {
      for (var insn : block) {
        if (insn instanceof ConstructInstruction alloc && cls.getName().equals(alloc.getType())) allocations++;
      }
    }
    if (allocations != 1) throw new IllegalStateException("Review TeaVM ArrayList.clone implementation");

    var body = ProgramEmitter.create(clone, ctx.getHierarchy());
    var self = body.var(0, ArrayList.class);
    // Invoke Object.clone directly. Virtual dispatch would recurse into the subclass.
    var copy = self.invokeSpecial("java.lang.Object", "clone", ValueType.parse(Object.class)).cast(ArrayList.class);
    var items = body.invoke(Arrays.class, "copyOf", Object[].class,
        self.getField("array", Object[].class), self.getField("size", int.class));
    copy.setField("array", items);
    copy.cast(java.util.AbstractList.class).setField("modCount", body.constant(0));
    copy.returnValue();
  }
}
