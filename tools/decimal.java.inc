    // Legacy builds install a WKT-only callback in the patched reader.
    private static double parseOrdinate(String text) {
        double value = DecimalParser.tryDecimal(text);
        return Double.isNaN(value) ? Double.parseDouble(text) : value;
    }

    static {
        org.locationtech.jts.io.WKTReader.parseOrdinate = Bridge::parseOrdinate;
    }

