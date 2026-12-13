package info.openrocket.core.aerodynamics;

import static info.openrocket.core.util.MathUtil.pow2;

import info.openrocket.core.aerodynamics.barrowman.FinSetCalc;
import info.openrocket.core.aerodynamics.barrowman.RocketComponentCalc;
import info.openrocket.core.aerodynamics.barrowman.SymmetricComponentCalc;
import info.openrocket.core.rocketcomponent.RocketComponent;
import info.openrocket.core.util.MathUtil;

/**
 * Original work of the mmrocket-sim project; see engine-java/ATTRIBUTION.md.
 * With every flag off it must stay bit-identical to {@link BarrowmanDragCalculator}.
 */
public class RASAeroDragCalculator extends BarrowmanDragCalculator {

	private boolean supersonicAero = false;
	private boolean rogersKbf = false;
	private boolean stubbyNoseFloor = false;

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

	public void setStubbyNoseFloor(boolean enabled) {
		this.stubbyNoseFloor = enabled;
	}

	@Override
	public DragCalculator newInstance() {
		RASAeroDragCalculator copy = new RASAeroDragCalculator();
		copy.supersonicAero = this.supersonicAero;
		copy.rogersKbf = this.rogersKbf;
		copy.stubbyNoseFloor = this.stubbyNoseFloor;
		return copy;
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
			((SymmetricComponentCalc) calc).setStubbyNoseFloor(stubbyNoseFloor);
		}
		return calc;
	}

	/**
	 * Above M1, cap base CD at 1.2/M^2 (HB-2 base-drag trend; supersonic model).
	 * From M1.3 to M4.0 inclusive, with either model, take the greater of that
	 * and NASA TR R-100 Fig. 3's 3-D turbulent base-pressure magnitude, linearly
	 * interpolated. This is the shared coefficient, so
	 * it moves body bases, steps, blunt fin trailing edges, tube fins and lugs.
	 * The table ends at M4.00 (0.0638), above the 0.25/M branch there (0.0625),
	 * so the coefficient steps down 2 % just above M4.0, as measured.
	 */
	@Override
	protected double effectiveBaseCD(double mach) {
		double cd = super.effectiveBaseCD(mach);
		if (supersonicAero && mach > 1) {
			cd = Math.min(cd, 1.2 / (mach * mach));
		}
		if ((rogersKbf || supersonicAero) && mach >= 1.3 && mach <= 4.0) {
			int upper = 1;
			while (upper < R100_MACH.length - 1 && mach > R100_MACH[upper]) {
				upper++;
			}
			int lower = upper - 1;
			double fraction = (mach - R100_MACH[lower]) / (R100_MACH[upper] - R100_MACH[lower]);
			double r100 = R100_BASE_CD[lower] + fraction * (R100_BASE_CD[upper] - R100_BASE_CD[lower]);
			cd = Math.max(cd, r100);
		}
		return cd;
	}

	/** NASA TR R-100 Fig. 3: 3-D base-pressure magnitude with turbulent flow ahead of the base. */
	private static final double[] R100_MACH = {
			1.30, 1.50, 1.70, 1.95, 2.00, 2.30, 2.36, 2.55, 3.00, 3.50, 3.90, 4.00
	};
	private static final double[] R100_BASE_CD = {
			0.189, 0.178, 0.165, 0.1514, 0.1475, 0.1287, 0.1255, 0.1153, 0.0953, 0.0779, 0.0662, 0.0638
	};

	/**
	 * Fades M3.5 to M4.5 into 1/(1+0.144 M^2)^0.65, an engineering fit, which
	 * is not Van Driest II.
	 */
	@Override
	protected double turbulentCompressibility(double mach) {
		double c2 = super.turbulentCompressibility(mach);
		if (supersonicAero && mach > 3.5) {
			double cVD = 1 / Math.pow(1 + 0.144 * pow2(mach), 0.65);
			double t = MathUtil.clamp((mach - 3.5) / 1.0, 0, 1);
			c2 = c2 * (1 - t) + cVD * t;
		}
		return c2;
	}
}
