import com.sun.source.tree.*;
import com.sun.source.util.JavacTask;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.tools.*;

// Read constants without executing arbitrary source text or matching commented
// calls. Only unconditional top-level helper invocations in discovered tests.
public class LiteralChecks {
  public static void main(String[] args) throws Exception {
    var compiler = ToolProvider.getSystemJavaCompiler();
    try (var files = compiler.getStandardFileManager(null, null, StandardCharsets.UTF_8)) {
      var job = (JavacTask)compiler.getTask(null, files, null, List.of("-proc:none"), null,
          files.getJavaFileObjects(args));
      for (var unit : job.parse()) {
        for (var decl : unit.getTypeDecls()) if (decl instanceof ClassTree cls) {
          for (var member : cls.getMembers()) if (member instanceof MethodTree test
              && test.getBody() != null && test.getName().toString().startsWith("test")) {
            String id = unit.getPackageName()+"."+cls.getSimpleName()+"#"+test.getName();
            statements: for (var stmt : test.getBody().getStatements()) {
              if (!(stmt instanceof ExpressionStatementTree expr
                  && expr.getExpression() instanceof MethodInvocationTree call)) continue;
              var fields = new ArrayList<>(List.of(id, call.getMethodSelect().toString()));
              for (var arg : call.getArguments()) {
                if (!(arg instanceof LiteralTree literal) || literal.getValue() == null) continue statements;
                Object value = literal.getValue();
                fields.add(value instanceof String s
                  ? "s"+Base64.getEncoder().encodeToString(s.getBytes(StandardCharsets.UTF_8))
                  : value.toString());
              }
              System.out.println(String.join("\t", fields));
            }
          }
        }
      }
    }
  }
}
