import java.util.Arrays;
import org.locationtech.jts.math.Matrix;

// Capture the return value and both mutable arguments from the pinned JVM.
class MatrixAudit {
    public static void main(String[] args) {
        double[][] a = {{2, 1}, {1, 1}};
        double[] b = {5, 3};
        double[] answer = Matrix.solve(a, b);
        System.out.println(Arrays.deepToString(new Object[]{answer, a, b}));
    }
}
