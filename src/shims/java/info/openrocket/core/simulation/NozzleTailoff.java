package info.openrocket.core.simulation;

import info.openrocket.core.util.MathUtil;

/**
 * Original work of the mmrocket-sim project (v0.265's {@code AbstractSimulationStepper.NozzleTailoff}); see
 * engine-java/ATTRIBUTION.md. Only the law mmrocket-sim flies by default, "sep-linear" (their {@code SEP_LINEAR}:
 * gamma 1.20, eta_F 0.96, psi 0.40); their research settings are not carried.
 * <p>
 * The tail-off of a burning motor's two nozzle terms, the pressure thrust A_e (P_ref - P) and the base-drag relief of
 * the exit area. Both assume a nozzle flowing full; as the thrust falls the flow separates and they overstate. Per
 * motor copy, with eps = (d_e / d_t)^2 and A_t = pi d_t^2 / 4:
 * <ul>
 * <li>f = min(1, F / F_sep,stand) scales the pressure thrust and r = min(1, F / F_sep,flight) the relief, F the copy's
 * curve thrust. Both are exactly 1 above F_sep, so the main burn is unchanged, and exactly 0 at F = 0.</li>
 * <li>F_sep is the stand thrust eta P_c A_t C_F,total(P_c / P_ref) at the chamber pressure where the isentropic
 * full-flow exit pressure q P_c equals psi P_ref (stand, a per-mount constant) or psi P_h (flight, P_h the free-stream
 * static pressure). psi 0.40 is the Summerfield criterion, a literature value, not fitted.</li>
 * <li>C_F,total is NASA SP-8039 (1971): eq. (22) at full flow, eqs. (66) to (67) once eq. (32), read in the physical
 * sense, says the flow has separated.</li>
 * <li>An F_sep that is not positive and finite gives 1, as does an exit no wider than the throat (eps &lt;= 1 + 1e-9).</li>
 * </ul>
 * Only Math.pow and Math.sqrt; no allocation per evaluation.
 */
public final class NozzleTailoff {
	/** The stand reference, the pressure thrust's own (AtmosphericConditions.STANDARD_PRESSURE). */
	public static final double P_REF = 101325.0;
	public static final double GAMMA = 1.20;
	public static final double ETA = 0.96;
	public static final double PSI = 0.40;

	private static final int NEWTON_STEPS = 40;
	private static final double B = (GAMMA - 1.0) / 2.0;
	private static final double A = 2.0 / (GAMMA + 1.0);
	private static final double K = (GAMMA + 1.0) / (2.0 * (GAMMA - 1.0));
	private static final double GM1G = (GAMMA - 1.0) / GAMMA;
	private static final double PRESSURE_EXPONENT = -GAMMA / (GAMMA - 1.0);
	private static final double MOMENTUM_SCALE = Math.sqrt((2.0 * GAMMA * GAMMA / (GAMMA - 1.0))
			* Math.pow(A, (GAMMA + 1.0) / (GAMMA - 1.0)));
	private static final double THROAT_PRESSURE_RATIO = Math.pow(1.0 + B, PRESSURE_EXPONENT);

	/** The throat and exit the constants were made for, m. */
	public final double throat;
	public final double exit;
	/** (d_e / d_t)^2. */
	public final double eps;
	/** pi d_t^2 / 4, m^2. */
	private final double throatArea;
	/** P_e / P_c at full flow; NaN for eps &lt;= 1 + 1e-9. */
	private final double q;
	/** C_F,vac; NaN for eps &lt;= 1 + 1e-9. */
	private final double cfVac;
	/** F_sep,stand, N; NaN for eps &lt;= 1 + 1e-9. */
	public final double sepThrustStand;

	/** The relief's factor r from the last {@link #fade}. */
	public double lastRelief = 1.0;

	public NozzleTailoff(double throat, double exit) {
		this.throat = throat;
		this.exit = exit;
		double ratio = exit / throat;
		this.eps = ratio * ratio;
		this.throatArea = Math.PI * MathUtil.pow2(throat / 2.0);
		if (eps > 1.0 + 1e-9) {
			double mach = machFromAreaRatio(eps);
			this.q = Math.pow(1.0 + B * mach * mach, PRESSURE_EXPONENT);
			this.cfVac = momentum(q) + q * eps;
			this.sepThrustStand = separationThrust(P_REF);
		} else {
			this.q = Double.NaN;
			this.cfVac = Double.NaN;
			this.sepThrustStand = Double.NaN;
		}
	}

	private static double areaRatio(double mach) {
		return (1.0 / mach) * Math.pow(A * (1.0 + B * mach * mach), K);
	}

	/** Supersonic Mach for an area ratio eps &gt; 1 (fixed-count Newton from the large-Mach asymptote). */
	static double machFromAreaRatio(double eps) {
		double mach = Math.pow(eps / Math.pow(A * B, K), 1.0 / (2.0 * K - 1.0));
		for (int i = 0; i < NEWTON_STEPS; i++) {
			double e = areaRatio(mach);
			double slope = e * (-1.0 / mach + 2.0 * K * B * mach / (1.0 + B * mach * mach));
			if (!(slope > 0.0)) {
				break;
			}
			mach -= (e - eps) / slope;
		}
		return mach;
	}

	private static double momentum(double q) {
		return MOMENTUM_SCALE * Math.sqrt(1.0 - Math.pow(q, GM1G));
	}

	/** Eq. (22) at full flow, or eqs. (66) to (67) when separated; x = P_c / P_a. */
	private double thrustCoefficient(double x) {
		double piOverPa = (2.0 / 3.0) * Math.pow(1.0 / x, 0.2);
		if (!(q * x < piOverPa)) {
			return cfVac - eps / x;
		}
		double qi = piOverPa / x;
		double ei;
		double upstream;
		if (qi >= THROAT_PRESSURE_RATIO) {
			// Separation cannot sit upstream of the throat.
			ei = 1.0;
			upstream = momentum(THROAT_PRESSURE_RATIO) + THROAT_PRESSURE_RATIO;
		} else {
			double mi = Math.sqrt((Math.pow(qi, -GM1G) - 1.0) * 2.0 / (2.0 * B));
			ei = areaRatio(mi);
			upstream = momentum(qi) + qi * ei;
		}
		double d = ei <= eps / 1.604 + 0.377 ? (ei - 1.0) / 2.4 : (eps - ei) / 1.45;
		double e95 = ei + d;
		return upstream + 0.55 * ((piOverPa + 0.95) / x) * d + 0.975 * (1.0 / x) * (eps - e95) - eps / x;
	}

	/** The stand thrust at the chamber pressure whose full-flow exit pressure is psi times the ambient, N. */
	public double separationThrust(double ambient) {
		double chamber = PSI * ambient / q;
		return ETA * chamber * throatArea * thrustCoefficient(chamber / P_REF);
	}

	/** min(1, F / F_sep); 1 when F_sep is not positive and finite. */
	private static double linearFactor(double thrust, double sepThrust) {
		if (!(sepThrust > 0.0 && sepThrust < Double.POSITIVE_INFINITY) || thrust >= sepThrust) {
			return 1.0;
		}
		return thrust > 0.0 ? thrust / sepThrust : 0.0;
	}

	/**
	 * The pressure thrust's factor f for one motor copy; the relief's r is left in {@link #lastRelief}.
	 *
	 * @param thrust  the copy's curve (stand) thrust, N
	 * @param ambient the flight ambient pressure, Pa
	 */
	public double fade(double thrust, double ambient) {
		if (!(eps > 1.0 + 1e-9)) {
			lastRelief = 1.0;
			return 1.0;
		}
		double flight = ambient > 0.0 ? separationThrust(ambient) : 0.0;
		lastRelief = linearFactor(thrust, flight);
		return linearFactor(thrust, sepThrustStand);
	}
}
