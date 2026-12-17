import java.util.Random;
import java.util.Arrays;
import org.locationtech.jts.shape.random.RandomPointsBuilder;
import org.locationtech.jts.shape.random.RandomPointsInGridBuilder;
import org.locationtech.jts.geom.Geometry;

class RandomOracle {
    public static void main(String[] args) {
        for (String arg : args) {
            long seed = Long.parseLong(arg);
            RandomPointsBuilder points = new RandomPointsBuilder();
            RandomPointsInGridBuilder grid = new RandomPointsInGridBuilder();
            points.setRandom(new Random(seed));
            grid.setRandom(new Random(seed));
            points.setNumPoints(4);
            grid.setNumPoints(4);
            for (Geometry g : new Geometry[] {points.getGeometry(), grid.getGeometry()}) {
                System.out.println(Arrays.toString(Arrays.stream(g.getCoordinates())
                    .flatMapToDouble(p -> java.util.stream.DoubleStream.of(p.x, p.y)).toArray()));
            }
        }
    }
}
