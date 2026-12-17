    // Only the scalar escapes this synchronous call. Stored geometries, output
    // geometries and user-visible sequences must never alias these coordinates.
    private static final Coordinate[][] rings = new Coordinate[2][];
    private static final GeometryFactory overlayFactory = new GeometryFactory();

    private static Polygon readShell(org.teavm.jso.typedarrays.Float64Array input, int side) {
        // worker-tasks.js verifies the exact single-ring XY WKB layout.
        int n = input.getLength() / 2;
        if (n < 4 || n > 16384) throw new IllegalArgumentException("Invalid scratch ring size");
        Coordinate[] points = rings[side];
        if (points == null || points.length < n) {
            int old = points == null ? 0 : points.length;
            points = points == null ? new Coordinate[n] : java.util.Arrays.copyOf(points, n);
            for (int i = old; i < n; i++) points[i] = new CoordinateXY();
            rings[side] = points;
        }
        int i = 0;
        // Limit each temporary primitive array to 64 KiB, even for long rings.
        while (i < n) {
            double[] xy = new org.teavm.jso.typedarrays.Float64Array(input.getBuffer(),
                    input.getByteOffset() + 16*i, Math.min(n - i, 4096)*2).copyToJavaArray();
            for (int k = 0; k < xy.length; k += 2) {
                points[i].x = xy[k];
                points[i].y = xy[k+1];
                i++;
            }
        }
        // Recreate the polygon so JTS never reuses a stale envelope.
        if (points.length != n) points = java.util.Arrays.copyOf(points, n);
        return overlayFactory.createPolygon(
                new org.locationtech.jts.geom.impl.CoordinateArraySequence(points, 2, 0));
    }

    @JSExport public static double __overlayArea(String op, Bridge[] other,
            org.teavm.jso.typedarrays.Float64Array a, org.teavm.jso.typedarrays.Float64Array b) {
        Geometry x = a.getLength() != 0 ? readShell(a, 0) : other[0].geom;
        if (op.equals("area")) return x.getArea();
        Geometry y = b.getLength() != 0 ? readShell(b, 1) : other[0].geom;
        return switch (op) {
            case "intersection" -> x.intersection(y).getArea();
            case "union" -> x.union(y).getArea();
            case "difference" -> x.difference(y).getArea();
            case "symDifference" -> x.symDifference(y).getArea();
            default -> throw new IllegalArgumentException("Unknown overlay");
        };
    }

    @JSExport public static Bridge __robustOverlay(Bridge a, Bridge b, int op, double scale) {
        return wrapBridge(new RobustOverlay(a.geom,b.geom,op).compute(scale));
    }
