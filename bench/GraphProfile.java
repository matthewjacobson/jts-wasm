import com.sun.management.ThreadMXBean;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.management.ManagementFactory;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import jdk.jfr.Recording;
import jdk.jfr.consumer.RecordingFile;
import org.locationtech.jts.io.WKTReader;

// Run with one JTS JAR at a time. The thread counter measures total allocation.
// Use sampled stacks only to locate allocation sites, never as exact counts.
class GraphProfile {
    public static void main(String[] args) throws Exception {
        var input = new BufferedReader(new InputStreamReader(System.in));
        var reader = new WKTReader();
        var a = reader.read(input.readLine());
        var b = reader.read(input.readLine());
        var bean = (ThreadMXBean) ManagementFactory.getThreadMXBean();
        if (!bean.isThreadAllocatedMemoryEnabled()) bean.setThreadAllocatedMemoryEnabled(true);
        for (int i = 0; i < 200; i++) a.intersection(b);
        int count = 1500;
        Path path = Path.of("target/overlay-graph.jfr");
        try (var recording = new Recording()) {
            recording.enable("jdk.ObjectAllocationSample").with("throttle","off").withStackTrace();
            recording.start();
            long start = bean.getCurrentThreadAllocatedBytes();
            for (int i = 0; i < count; i++) {
                double area = a.intersection(b).getArea();
                if (!(Math.abs(area - 20866.73102180039) < 1e-7)) throw new AssertionError(area);
            }
            long allocated = bean.getCurrentThreadAllocatedBytes() - start;
            recording.stop();
            recording.dump(path);
            System.out.println(allocated / count);
        }
        Map<String,Long> sites = new HashMap<>();
        try (var recording = new RecordingFile(path)) {
            while (recording.hasMoreEvents()) {
                var event = recording.readEvent();
                if (!event.getEventType().getName().equals("jdk.ObjectAllocationSample")
                        || event.getStackTrace() == null) continue;
                for (var frame : event.getStackTrace().getFrames()) {
                    var method = frame.getMethod();
                    String owner = method.getType().getName();
                    if (!owner.startsWith("org.locationtech.jts.")) continue;
                    sites.merge(owner.substring("org.locationtech.jts.".length()) + "." + method.getName(),
                            event.getLong("weight"), Long::sum);
                    break;
                }
            }
        }
        sites.entrySet().stream().sorted(Map.Entry.<String,Long>comparingByValue().reversed())
            .limit(12).forEach(System.out::println);
    }
}
