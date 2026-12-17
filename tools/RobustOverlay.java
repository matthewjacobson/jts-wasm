package poc;

import org.locationtech.jts.algorithm.locate.SimplePointInAreaLocator;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.operation.overlayng.OverlayNG;

/** Opt-in, two-dimensional polygon overlay. Never use the magnitude-based
 * snapping fallback of OverlayNGRobust on translated world coordinates. */
final class RobustOverlay {
    private final Geometry a, b;
    private final int op;
    private final double areaA, areaB, length, step, span;
    private final Envelope bounds;

    RobustOverlay(Geometry a, Geometry b, int op) {
        if (!(a instanceof Polygonal) || !(b instanceof Polygonal))
            throw new IllegalArgumentException("Expected Polygon or MultiPolygon");
        this.a = a;
        this.b = b;
        this.op = op;
        bounds = new Envelope(a.getEnvelopeInternal());
        bounds.expandToInclude(b.getEnvelopeInternal());
        span = Math.max(bounds.getWidth(), bounds.getHeight());
        double magnitude = Math.max(Math.max(Math.abs(bounds.getMinX()), Math.abs(bounds.getMaxX())),
                                    Math.max(Math.abs(bounds.getMinY()), Math.abs(bounds.getMaxY())));
        step = Math.ulp(magnitude);
        areaA = a.getArea();
        areaB = b.getArea();
        length = a.getLength() + b.getLength();
        if (!Double.isFinite(span) || !Double.isFinite(areaA + areaB + length))
            throw new IllegalArgumentException("Expected finite XY polygon measurements");
    }

    // An origin must preserve both operands and the phase of the world grid.
    // Non-binary grids can turn half-cell ties into non-ties after subtraction.
    private static double origin(double min, double max, double cell) {
        if (min <= 0 && max >= 0) return 0;
        double mid = min + (max-min)/2;
        // For adaptive grids, anchor on an actual extremum. Vertices can
        // share a fractional offset on one axis despite a coarser other axis.
        if (cell == 0) return min > 0 ? min : max;
        if ((Double.doubleToLongBits(cell) & 0xfffffffffffffL) != 0) return 0;
        double u = mid / cell;
        if (Math.abs(u) >= 0x1p52) return mid;
        return Math.rint(u) * cell;
    }

    private static Geometry translate(Geometry source, double x, double y) {
        if (x == 0 && y == 0) return source;
        Geometry result = source.copy();
        result.apply(new CoordinateSequenceFilter() {
            public void filter(CoordinateSequence s, int i) {
                s.setOrdinate(i, 0, s.getX(i) + x);
                s.setOrdinate(i, 1, s.getY(i) + y);
            }
            public boolean isDone() { return false; }
            public boolean isGeometryChanged() { return true; }
        });
        return result;
    }

    Geometry compute(double scale) {
        if (bounds.isNull()) {
            Geometry empty = a.getFactory().createPolygon();
            empty.setSRID(a.getSRID());
            return empty;
        }
        boolean fixed = scale != 0;
        double cell = fixed ? (scale < 0 ? -scale : 1/scale) : step;
        if (!Double.isFinite(cell) || !Double.isFinite(1/cell))
            throw new IllegalArgumentException("Unsupported grid spacing");
        double x = origin(bounds.getMinX(),bounds.getMaxX(),fixed ? cell : 0);
        double y = origin(bounds.getMinY(),bounds.getMaxY(),fixed ? cell : 0);
        boolean aligned = true;
        for (Geometry g : new Geometry[]{a,b}) {
            for (Coordinate p : g.getCoordinates()) {
                if (!Double.isFinite(p.x) || !Double.isFinite(p.y))
                    throw new IllegalArgumentException("Expected finite XY coordinates");
                if (p.x-x+x != p.x) { x = 0; aligned = false; }
                if (p.y-y+y != p.y) { y = 0; aligned = false; }
                if (!fixed && aligned && ((p.x-x) % cell != 0 || (p.y-y) % cell != 0)) aligned = false;
            }
        }
        Geometry left = translate(a,-x,-y), right = translate(b,-x,-y);
        // Use a one-ULP grid when it preserves every input vertex. Otherwise
        // try full floating precision first. Bound subsequent coarsening by
        // local extent, particularly for a tiny axis beside a huge offset.
        double local = Math.ulp(span);
        double spacing = aligned ? cell : 0;
        int attempts = fixed ? 2 : 4;
        TopologyException last = null;
        for (int i=0; i<attempts; i++) {
            PrecisionModel pm = fixed ? new PrecisionModel(scale) :
                spacing == 0 ? new PrecisionModel() : new PrecisionModel(1/spacing);
            try {
                OverlayNG run = new OverlayNG(left,right,pm,op);
                run.setStrictMode(true);
                // Retry without envelope clipping before giving up an
                // explicit grid. Never change a caller's precision model.
                if (i > 0) run.setOptimized(false);
                Geometry result = run.getResult();
                if (result.getDimension() < 2) result = a.getFactory().createPolygon();
                result = translate(result,x,y);
                if (accept(result, fixed ? cell : spacing, fixed)) {
                    result.setSRID(a.getSRID());
                    return result;
                }
                last = new TopologyException("result failed world-coordinate checks");
            } catch (TopologyException failure) {
                last = failure;
            }
            if (!fixed) {
                if (spacing == 0) {
                    if (!Double.isFinite(1/local)) break;
                    spacing = local;
                }
                else if (spacing >= local * 16) break;
                else spacing *= 4;
            }
        }
        throw new TopologyException("Robust overlay rejected: " + last.getMessage());
    }

    private boolean accept(Geometry result, double spacing, boolean fixed) {
        if (!(result instanceof Polygonal) || !result.isValid()) return false;
        double area = result.getArea();
        if (!Double.isFinite(area)) return false;
        double tolerance = 2 * Math.max(step,spacing);
        double error = tolerance * length + 8 * Math.ulp(areaA + areaB);
        double lower = switch (op) {
            case OverlayNG.UNION -> Math.max(areaA,areaB);
            case OverlayNG.DIFFERENCE -> Math.max(0,areaA-areaB);
            case OverlayNG.SYMDIFFERENCE -> Math.abs(areaA-areaB);
            default -> 0;
        };
        double upper = switch (op) {
            case OverlayNG.INTERSECTION -> Math.min(areaA,areaB);
            case OverlayNG.DIFFERENCE -> areaA;
            default -> areaA+areaB;
        };
        if (area + error < lower || area > upper + error) return false;
        if (!fixed && result.isEmpty()) {
            // A strip as narrow as one representable coordinate can escape
            // every interior probe, but an exposed extremum proves it exists.
            Envelope l = a.getEnvelopeInternal(), r = b.getEnvelopeInternal();
            if (op == OverlayNG.DIFFERENCE && !a.isEmpty() && !r.covers(l)) return false;
            if (op == OverlayNG.SYMDIFFERENCE && !l.equals(r)) return false;
            if (op == OverlayNG.UNION && (!a.isEmpty() || !b.isEmpty())) return false;
        }
        // Independent point-in-polygon probes. A snap can legitimately
        // change the answer inside a narrow band around either boundary.
        for (int i=1;i<4;i++) for (int j=1;j<4;j++) {
            Coordinate p = new Coordinate(bounds.getMinX()+bounds.getWidth()*(i*0.25),
                                          bounds.getMinY()+bounds.getHeight()*(j*0.25));
            int l = SimplePointInAreaLocator.locate(p,a);
            int r = SimplePointInAreaLocator.locate(p,b);
            int v = SimplePointInAreaLocator.locate(p,result);
            if (l == Location.BOUNDARY || r == Location.BOUNDARY || v == Location.BOUNDARY) continue;
            if (org.locationtech.jts.operation.overlay.OverlayOp.isResultOfOp(l,r,op) == (v == Location.INTERIOR)) continue;
            Point point = a.getFactory().createPoint(p);
            if (!a.isEmpty() && point.distance(a.getBoundary()) <= tolerance) continue;
            if (!b.isEmpty() && point.distance(b.getBoundary()) <= tolerance) continue;
            return false;
        }
        return true;
    }
}
