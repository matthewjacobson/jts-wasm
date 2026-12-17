    // Each export copies one typed array across the JS boundary. Walk the
    // sequences in JTS order without allocating a Coordinate[] or JS handles.
    @JSExport public double[] __flat(boolean z, boolean m) {
        if (geom instanceof LineString line
                && line.getCoordinateSequence() instanceof org.locationtech.jts.geom.impl.PackedCoordinateSequence.Double packed
                && packed.getDimension() == 2 + (z ? 1 : 0) + (m ? 1 : 0)
                && packed.hasZ() == z && packed.hasM() == m)
            return packed.getRawCoordinates();
        double[] out = new double[Math.multiplyExact(geom.getNumPoints(), 2 + (z ? 1 : 0) + (m ? 1 : 0))];
        flatten(geom, out, 0, z, m);
        return out;
    }

    private static int flatten(Geometry g, double[] out, int offset, boolean z, boolean m) {
        if (g instanceof GeometryCollection collection) {
            for (int i = 0; i < collection.getNumGeometries(); i++)
                offset = flatten(collection.getGeometryN(i), out, offset, z, m);
            return offset;
        }
        if (g instanceof Polygon polygon) {
            offset = flatten(polygon.getExteriorRing(), out, offset, z, m);
            for (int i = 0; i < polygon.getNumInteriorRing(); i++)
                offset = flatten(polygon.getInteriorRingN(i), out, offset, z, m);
            return offset;
        }
        CoordinateSequence seq = g instanceof Point p ? p.getCoordinateSequence()
                : ((LineString) g).getCoordinateSequence();
        for (int i = 0; i < seq.size(); i++) {
            out[offset++] = seq.getX(i);
            out[offset++] = seq.getY(i);
            if (z) out[offset++] = seq.getZ(i);
            if (m) out[offset++] = seq.getM(i);
        }
        return offset;
    }
