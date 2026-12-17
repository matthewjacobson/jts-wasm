package poc;

// No JTS dependencies. Never call Double.parseDouble here: this class is
// also used from inside TeaVM's implementation of that method.
public final class DecimalParser {
    private DecimalParser() {}

    // Java also accepts ASCII padding and a single floating-point suffix.
    // The fallback receives the original string, including any suffix.
    public static double tryJavaDecimal(String text) {
        int n = text.length();
        if (n == 0) return Double.NaN;
        if (text.charAt(0) <= ' ' || text.charAt(n - 1) <= ' ') {
            text = text.trim();
            n = text.length();
            if (n == 0) return Double.NaN;
        }
        char last = text.charAt(n - 1);
        if (last == 'D' || last == 'd' || last == 'F' || last == 'f')
            text = text.substring(0, n - 1);
        return tryDecimal(text);
    }

    // TeaVM 0.17.1 can round decimal tokens to the adjacent double.
    // Only use Number for decimal syntax. NaN signals the caller to use
    // the original runtime parser, including for invalid and special values.
    @org.teavm.jso.JSBody(params = "text", script =
        "return /^[+-]?(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(text) ? Number(text) : NaN;")
    private static native double decimalValue(String text);

    static double tryDecimal(String text) {
        // Up to 15 digits and no exponent: the significand and denominator
        // are exact integers in binary64. Only the final division rounds.
        int n = text.length();
        if (n > 0 && n <= 15) {
            boolean negative = text.charAt(0) == '-';
            int start = negative || text.charAt(0) == '+' ? 1 : 0;
            int dot = -1;
            double digits = 0, divisor = 1;
            int i = start;
            for (; i < n; i++) {
                char ch = text.charAt(i);
                if (ch == '.' && dot < 0) {
                    dot = i;
                    continue;
                }
                if (ch < '0' || ch > '9') break;
                digits = digits * 10 + (ch - '0');
                if (dot >= 0) divisor *= 10;
            }
            if (i == n && n - start > (dot < 0 ? 0 : 1))
                return (negative ? -digits : digits) / divisor;
        }
        else if (n <= 21 && n > 15) {
            double result = longDecimal(text, n);
            if (!Double.isNaN(result)) return result;
        }
        return decimalValue(text);
    }

    // Avoid crossing to JS for long fixed-point coordinates. A NaN here
    // means the token needs the full host parser, including exponent syntax.
    private static double longDecimal(String text, int n) {
        boolean negative = text.charAt(0) == '-';
        int start = negative || text.charAt(0) == '+' ? 1 : 0;
        int dot = -1;
        long digits = 0, divisor = 1;
        for (int i = start; i < n; i++) {
            char ch = text.charAt(i);
            if (ch == '.' && dot < 0) {
                dot = i;
                if (n - i > 19) return Double.NaN;
                continue;
            }
            if (ch < '0' || ch > '9' || digits >= 900000000000000000L) return Double.NaN;
            digits = digits * 10 + (ch - '0');
            if (dot >= 0) divisor *= 10;
        }
        // Powers of ten through 10^18 are exactly representable. The only
        // possible double rounding comes from converting a large numerator.
        double q = (double)digits / divisor;
        if (digits > (1L << 53) && divisor != 1) {
            long bits = Double.doubleToRawLongBits(q);
            long fraction = bits & ((1L << 52) - 1);
            int shift = 1075 - (int)(bits >>> 52);
            if (shift < 0 || fraction == 0) return Double.NaN;
            // Exact residual in units of divisor * ulp(q). Compute mod 2^64:
            // each operand can overflow, but their difference fits. Rounding
            // the numerator and dividing moves q by at most 1.5 ulps in all,
            // so |residual| <= 1.5 * 10^18. Defer uncertain boundaries.
            long residual = (digits << shift) - ((1L << 52) | fraction) * divisor;
            long twice = Math.abs(residual) * 2;
            if (twice >= 3 * divisor) return Double.NaN;
            if (twice > divisor || (twice == divisor && (bits & 1) != 0))
                q = Double.longBitsToDouble(bits + (residual > 0 ? 1 : -1));
        }
        return negative ? -q : q;
    }
}
