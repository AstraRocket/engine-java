package api;

import info.openrocket.core.simulation.FlightEvent;
import info.openrocket.core.simulation.MotorClusterState;
import info.openrocket.core.simulation.SimulationStatus;
import info.openrocket.core.simulation.exception.SimulationException;
import info.openrocket.core.simulation.listeners.AbstractSimulationListener;
import info.openrocket.core.util.CoordinateIF;

/** Runs on a separate probe flight so the real flight stays byte-identical to upstream; result is a rod length, not travel. */
public final class RailSpeedProbe extends AbstractSimulationListener {

	private final double minSpeed;
	private final boolean guideAware;

	private CoordinateIF origin = null;
	private double offset = 0;
	private double prevSpeed = Double.NaN;
	private double prevDistance = Double.NaN;
	private double maxSpeed = 0;
	/** The farthest travel reached so far, m. */
	private double reach = 0;
	private boolean done = false;

	/** One-slot array, not a field: listeners are shallow-cloned and must share it. */
	private final double[] result = { Double.NaN };

	/** minSpeed in m/s. */
	RailSpeedProbe(double minSpeed, boolean guideAware) {
		this.minSpeed = minSpeed;
		this.guideAware = guideAware;
	}

	@Override
	public boolean isSystemListener() {
		return true;
	}

	double railLength() {
		return result[0];
	}

	@Override
	public void startSimulationBranch(SimulationStatus status) throws SimulationException {
		if (origin != null) {
			return;
		}
		origin = status.getRocketPosition();
		if (guideAware) {
			// Not the real rod minus its effective length: a rod shorter than the overhang clamps that to the rod.
			offset = GuideClearanceListener.guideOffset(status.getConfiguration());
		}
	}

	@Override
	public void postStep(SimulationStatus status) throws SimulationException {
		if (done || origin == null || !status.isLiftoff()) {
			return;
		}
		double speed = status.getRocketVelocity().length();
		double distance = status.getRocketPosition().sub(origin).length();
		double at = firstPassage(prevSpeed, prevDistance, reach, speed, distance, minSpeed);
		if (!Double.isNaN(at)) {
			result[0] = at + offset;
			end(status);
			return;
		}
		if (speed < minSpeed && speed < maxSpeed && !anyThrusting(status)) {
			end(status);
			return;
		}
		maxSpeed = Math.max(maxSpeed, speed);
		reach = Math.max(reach, distance);
		prevSpeed = speed;
		prevDistance = distance;
	}

	/**
	 * The travel at which a step reached {@code minSpeed} on guide travel never covered before, or NaN. A rocket that
	 * slides back and climbs again leaves a shorter guide on the first pass, at the speed it had then, so a speed
	 * reached over travel already covered does not count. Without a slide-back this is the plain crossing,
	 * interpolated between the steps around it. Public for the parity harness, which pins the cases the kernel's
	 * {@code first_passage} tests assert (engine-astra/kernel/src/sim/flight/listeners.rs).
	 */
	public static double firstPassage(double prevSpeed, double prevDistance, double reach, double speed, double distance,
			double minSpeed) {
		if (Double.isNaN(prevSpeed)) {
			return speed >= minSpeed ? distance : Double.NaN;
		}
		if (distance <= reach) {
			return Double.NaN;
		}
		// Where this step's new travel starts, and the speed there.
		double fromDistance = prevDistance;
		double fromSpeed = prevSpeed;
		if (reach > prevDistance) {
			fromDistance = reach;
			fromSpeed = prevSpeed + (speed - prevSpeed) * (reach - prevDistance) / (distance - prevDistance);
		}
		if (fromSpeed >= minSpeed) {
			return fromDistance;
		}
		if (speed < minSpeed) {
			return Double.NaN;
		}
		return fromDistance + (distance - fromDistance) * (minSpeed - fromSpeed) / (speed - fromSpeed);
	}

	private void end(SimulationStatus status) throws SimulationException {
		done = true;
		status.addEvent(new FlightEvent(FlightEvent.Type.SIMULATION_END, status.getSimulationTime()));
	}

	private static boolean anyThrusting(SimulationStatus status) {
		for (MotorClusterState m : status.getMotors()) {
			if (m.isThrusting()) {
				return true;
			}
		}
		return false;
	}
}
