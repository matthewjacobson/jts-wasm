import org.teavm.model.*;
import org.teavm.model.emit.ProgramEmitter;
import org.teavm.model.instructions.*;
import org.teavm.vm.spi.*;

// Align two unspecified collection ordering choices with OpenJDK. Applies to
// TeaVM's class library only, in both the package and the companion test build.
public final class CollectionOrderPlugin implements TeaVMPlugin, ClassHolderTransformer {
  public void install(TeaVMHost host) { host.add(this); }

  public void transformClass(ClassHolder cls, ClassHolderTransformerContext context) {
    switch (cls.getName()) {
      case "java.util.PriorityQueue" -> preferLeft(cls);
      case "java.util.HashMap" -> appendCollision(cls, context);
    }
  }

  // During sift-down, take the right child only if it ranks strictly ahead
  // of the left one. Leave the subsequent parent/child comparison alone.
  private void preferLeft(ClassHolder cls) {
    var method = cls.getMethod(new MethodDescriptor("removeAt", int.class, void.class));
    int changed = 0;
    for (var block : method.getProgram().getBasicBlocks()) {
      for (var insn : block) {
        if (insn instanceof BranchingInstruction branch &&
            branch.getCondition() == BranchingCondition.GREATER_OR_EQUAL &&
            branch.getPrevious() instanceof InvokeInstruction call &&
            call.getMethod().getName().equals("compare") && call.getReceiver() == branch.getOperand()) {
          branch.setCondition(BranchingCondition.GREATER);
          changed++;
        }
      }
    }
    if (changed != 1) throw new IllegalStateException("Review TeaVM PriorityQueue.removeAt");
  }

  // TeaVM normally prepends a new entry to a nonempty bucket. Insert at
  // the tail instead. The caller has already checked for a matching key.
  private void appendCollision(ClassHolder cls, ClassHolderTransformerContext context) {
    String name = "java.util.HashMap$HashEntry";
    var type = ValueType.object(name);
    var method = cls.getMethod(new MethodDescriptor("createHashedEntry",
        ValueType.parse(Object.class), ValueType.INTEGER, ValueType.INTEGER, type));
    var b = ProgramEmitter.create(method, context.getHierarchy());
    var table = b.var(0, java.util.HashMap.class).getField("elementData", ValueType.arrayOf(type));
    var index = b.var(2, int.class);
    var entry = b.construct(name, b.var(1, Object.class), b.var(3, int.class));
    var head = table.getElement(index);
    b.when(head.isNull()).thenDo(() -> {
      table.setElement(index, entry);
      entry.returnValue();
    });

    var loop = b.prepareBlock();
    var tail = b.phi(type, loop);
    head.propagateTo(tail);
    b.jump(loop);
    b.enter(loop);
    var next = tail.getValue().getField("next", type);
    b.when(next.isNull()).thenDo(() -> {
      tail.getValue().setField("next", entry);
      entry.returnValue();
    });
    next.propagateTo(tail);
    b.jump(loop);
  }
}
