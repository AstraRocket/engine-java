package jvmsemantics;

/**
 * The JVM's floating-point to integer casts (JLS 5.1.3): NaN gives 0, and a value past the target's
 * range gives its MIN or MAX. {@link JvmSemanticsPlugin} sends every such cast in the build here.
 *
 * <p>TeaVM's JavaScript backend gets these wrong. Its double-to-long passes the value to
 * {@code BigInt()}, which throws a RangeError on NaN and Infinity and wraps past 2^63 instead of
 * saturating; its double-to-int is {@code v | 0}, which gives 0 for Infinity and wraps past 2^31.
 * Every {@code Math.round}, {@code Double.longValue()} and {@code String.format("%f")} of a
 * non-finite value goes through one of them. The casts inside this class are left as TeaVM emits
 * them; each is reached only with a value in range. {@link JvmSemanticsPlugin} also sends every
 * call to {@code Math.round} and {@code StrictMath.round} to {@link #round(double)} or
 * {@link #round(float)}.
 */
public final class JvmCasts {

    private static final double TWO_POW_63 = 9.223372036854775808E18;
    private static final double TWO_POW_31 = 2147483648.0;

    private JvmCasts() {
    }

    public static long d2l(double v) {
        if (v != v) {
            return 0L;
        }
        if (v >= TWO_POW_63) {
            return Long.MAX_VALUE;
        }
        if (v <= -TWO_POW_63) {
            return Long.MIN_VALUE;
        }
        return (long) v;
    }

    public static long f2l(float v) {
        return d2l(v);
    }

    public static int d2i(double v) {
        if (v != v) {
            return 0;
        }
        if (v >= TWO_POW_31 - 1) {
            return Integer.MAX_VALUE;
        }
        if (v <= -TWO_POW_31) {
            return Integer.MIN_VALUE;
        }
        return (int) v;
    }

    public static int f2i(float v) {
        return d2i(v);
    }

    /**
     * {@code Math.round(double)}: the closest long, ties toward positive infinity. TeaVM's rounds
     * ties away from zero ({@code round(-2.5)} is -3 there, -2 on the JVM) and casts through
     * BigInt. {@code v - floor(v)} is exact, so 0.49999999999999994 rounds to 0 as on the JVM.
     */
    public static long round(double v) {
        double floor = Math.floor(v);
        return d2l(v - floor >= 0.5 ? floor + 1 : floor);
    }

    private static final double TWO_POW_52 = 4.503599627370496E15;

    /**
     * {@code Math.rint(double)}: the closest whole number as a double, ties to the even one. NaN, the
     * infinities and every value of 2^52 or more in size are already whole and come back unchanged, and
     * a zero result keeps the sign of {@code v}. TeaVM's rint returns its round, which ties away from
     * zero, gives 0 for NaN and saturates at 2^63.
     */
    public static double rint(double v) {
        if (v != v || Math.abs(v) >= TWO_POW_52) {
            return v;
        }
        double floor = Math.floor(v);
        double diff = v - floor;
        double r;
        if (diff > 0.5) {
            r = floor + 1;
        } else if (diff < 0.5) {
            r = floor;
        } else {
            r = floor % 2 == 0 ? floor : floor + 1;
        }
        return r == 0 && (v < 0 || 1 / v < 0) ? -0.0 : r;
    }

    /** {@code Math.round(float)}, by the same rule; a float widens to double exactly. */
    public static int round(float v) {
        double floor = Math.floor(v);
        return d2i(v - floor >= 0.5 ? floor + 1 : floor);
    }
}
