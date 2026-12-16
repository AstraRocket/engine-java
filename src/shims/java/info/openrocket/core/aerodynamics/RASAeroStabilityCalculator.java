package info.openrocket.core.aerodynamics;

import info.openrocket.core.aerodynamics.barrowman.FinSetCalc;
import info.openrocket.core.aerodynamics.barrowman.RocketComponentCalc;
import info.openrocket.core.aerodynamics.barrowman.SymmetricComponentCalc;
import info.openrocket.core.rocketcomponent.RocketComponent;

/**
 * Original work of the mmrocket-sim project; see engine-java/ATTRIBUTION.md.
 * With both flags off it must stay bit-identical to {@link BarrowmanStabilityCalculator}.
 */
public class RASAeroStabilityCalculator extends BarrowmanStabilityCalculator {

	private boolean supersonicAero = false;
	private boolean rogersKbf = false;

	// The last non-axial pass's sums of CNa, CNa x and CNa x^2 over every instance, x from the nose tip.
	private double dampingCNa0 = 0;
	private double dampingCNa1 = 0;
	private double dampingCNa2 = 0;

	public void setSupersonicAero(boolean enabled) {
		this.supersonicAero = enabled;
	}

	public boolean isSupersonicAero() {
		return supersonicAero;
	}

	public void setRogersKbf(boolean enabled) {
		this.rogersKbf = enabled;
	}

	public boolean isRogersKbf() {
		return rogersKbf;
	}

	@Override
	public StabilityCalculator newInstance() {
		RASAeroStabilityCalculator copy = new RASAeroStabilityCalculator();
		copy.supersonicAero = this.supersonicAero;
		copy.rogersKbf = this.rogersKbf;
		return copy;
	}

	@Override
	protected void resetLinearDamping() {
		dampingCNa0 = 0;
		dampingCNa1 = 0;
		dampingCNa2 = 0;
	}

	@Override
	protected void addLinearDamping(double cna, double x) {
		dampingCNa0 += cna;
		dampingCNa1 += cna * x;
		dampingCNa2 += cna * x * x;
	}

	/**
	 * With either model on, the linear rotary damping sum CNa_i (x_i - x_cg)^2 w / (V d)
	 * (Barrowman 3-108 to 3-114), added after the quadratic term is capped. A net
	 * negative sum adds nothing.
	 */
	@Override
	protected double linearDampingMoment(double cgx, double lateralRate, double velocity, double refLength) {
		if (!(rogersKbf || supersonicAero)) {
			return 0;
		}
		double arm2 = dampingCNa2 - 2 * cgx * dampingCNa1 + cgx * cgx * dampingCNa0;
		return arm2 > 0 ? arm2 * lateralRate / (velocity * refLength) : 0;
	}

	@Override
	protected RocketComponentCalc createCalcObject(RocketComponent comp) {
		RocketComponentCalc calc = super.createCalcObject(comp);
		if (calc instanceof FinSetCalc) {
			((FinSetCalc) calc).setRogersKbf(rogersKbf);
			((FinSetCalc) calc).setSupersonicAero(supersonicAero);
		} else if (calc instanceof SymmetricComponentCalc) {
			((SymmetricComponentCalc) calc).setRogersKbf(rogersKbf);
			((SymmetricComponentCalc) calc).setSupersonicAero(supersonicAero);
		}
		return calc;
	}
}
