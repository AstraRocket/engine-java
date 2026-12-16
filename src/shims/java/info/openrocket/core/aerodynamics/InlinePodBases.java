package info.openrocket.core.aerodynamics;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import info.openrocket.core.rocketcomponent.AxialStage;
import info.openrocket.core.rocketcomponent.FlightConfiguration;
import info.openrocket.core.rocketcomponent.ParallelStage;
import info.openrocket.core.rocketcomponent.PodSet;
import info.openrocket.core.rocketcomponent.Rocket;
import info.openrocket.core.rocketcomponent.RocketComponent;
import info.openrocket.core.rocketcomponent.SymmetricComponent;
import info.openrocket.core.rocketcomponent.position.RadiusMethod;
import info.openrocket.core.util.MathUtil;
import info.openrocket.core.util.ModID;

/**
 * The exposed bases of a rocket whose centerline runs through in-line pods: one
 * copy, on the axis. Original work of the mmrocket-sim project (its
 * InlinePodBaseIndex); see engine-java/ATTRIBUTION.md.
 *
 * <p>Stock OpenRocket asks the next component in the tree what covers a base,
 * and misses a part that continues the body from inside an in-line pod. This
 * asks by station instead. Only pod members, the bodies that carry them and
 * bases within an active pod member's length are answered here; everything else
 * keeps the stock answer.
 */
final class InlinePodBases {

	/** The same station tolerance as FinSetCalc's afterbody walk (m). */
	private static final double STATION_TOL = 1e-6;

	private static final class Station {
		final SymmetricComponent component;
		final AxialStage stage;
		final double fore;
		final double aft;
		final boolean inPod;
		final boolean hostsPod;

		Station(SymmetricComponent component, AxialStage stage, boolean inPod, boolean hostsPod) {
			this.component = component;
			this.stage = stage;
			this.fore = component.getComponentLocations()[0].getX();
			this.aft = fore + component.getLength();
			this.inPod = inPod;
			this.hostsPod = hostsPod;
		}
	}

	private final Rocket rocket;
	private final ModID modID;
	/** Every centerline body, in tree order; empty when no in-line pod carries a body. */
	private final List<Station> stations = new ArrayList<>();
	private final Map<SymmetricComponent, Integer> index = new HashMap<>();
	/** Each stage's in-line pods, for the stages that have any. */
	private final Map<AxialStage, List<PodSet>> pods = new LinkedHashMap<>();

	InlinePodBases(Rocket rocket) {
		this.rocket = rocket;
		this.modID = rocket.getAerodynamicModID();
		for (RocketComponent child : rocket.getChildren()) {
			if (child instanceof AxialStage && !(child instanceof ParallelStage)) {
				addLine(child, (AxialStage) child, false);
			}
		}
		if (pods.isEmpty()) {
			stations.clear();
			index.clear();
		}
	}

	/** Whether this still describes the rocket. */
	boolean isFor(Rocket other) {
		return rocket == other && modID == other.getAerodynamicModID();
	}

	private void addLine(RocketComponent line, AxialStage stage, boolean inPod) {
		for (RocketComponent child : line.getChildren()) {
			if (!(child instanceof SymmetricComponent)) {
				continue;
			}
			SymmetricComponent body = (SymmetricComponent) child;
			List<PodSet> hosted = new ArrayList<>();
			for (RocketComponent attachment : body.getChildren()) {
				if (isInline(attachment)) {
					hosted.add((PodSet) attachment);
				}
			}
			index.put(body, stations.size());
			stations.add(new Station(body, stage, inPod, !hosted.isEmpty()));
			for (PodSet pod : hosted) {
				pods.computeIfAbsent(stage, s -> new ArrayList<>()).add(pod);
				addLine(pod, stage, true);
			}
		}
	}

	/** One copy on the axis, carrying a body. RELATIVE and SURFACE add the bodies' radii, so they are off it. */
	private static boolean isInline(RocketComponent component) {
		if (!(component instanceof PodSet) || component.getInstanceCount() != 1) {
			return false;
		}
		PodSet pod = (PodSet) component;
		RadiusMethod method = pod.getRadiusMethod();
		if (method != RadiusMethod.COAXIAL
				&& !(method == RadiusMethod.FREE && MathUtil.equals(pod.getRadiusOffset(), 0))) {
			return false;
		}
		for (RocketComponent child : pod.getChildren()) {
			if (child instanceof SymmetricComponent) {
				return true;
			}
		}
		return false;
	}

	private static double effectiveAftRadius(SymmetricComponent component) {
		return component.getLength() == 0 ? Math.max(component.getForeRadius(), component.getAftRadius())
				: component.getAftRadius();
	}

	private boolean answers(Station station, FlightConfiguration configuration) {
		if (station.inPod || station.hostsPod) {
			return true;
		}
		for (Station pod : stations) {
			if (pod.inPod && station.aft >= pod.fore - STATION_TOL && station.aft <= pod.aft + STATION_TOL
					&& configuration.isComponentActive(pod.component)) {
				return true;
			}
		}
		return false;
	}

	/** The radius covering a body's base of {@code aftRadius}, or {@code stock} where the stock answer stands. */
	double coverRadius(FlightConfiguration configuration, SymmetricComponent component, double aftRadius,
			double stock) {
		Integer own = index.get(component);
		if (own == null || !answers(stations.get(own), configuration)) {
			return stock;
		}
		double base = stations.get(own).aft;
		double cover = 0;
		for (int i = 0; i < stations.size(); i++) {
			Station other = stations.get(i);
			if (i == own || !configuration.isComponentActive(other.component)) {
				continue;
			}
			if (Math.abs(other.fore - base) <= STATION_TOL && other.aft > base + STATION_TOL) {
				cover = Math.max(cover, other.component.getForeRadius());
			} else if (other.fore < base - STATION_TOL && other.aft > base + STATION_TOL) {
				cover = Math.max(cover, other.component.getRadius(base - other.fore));
			} else if (Math.abs(other.aft - base) <= STATION_TOL) {
				// Bodies ending together expose one base: the widest, then the first in tree order.
				double radius = effectiveAftRadius(other.component);
				if (radius > aftRadius || (radius == aftRadius && i < own)) {
					cover = Math.max(cover, radius);
				}
			}
		}
		return cover;
	}

	/**
	 * The thrusting nozzle exit area in a body's wake, or {@code stock} for a body off such a centerline. A stage and
	 * its in-line pods exhaust through one base, the aftmost, the widest of those ending together.
	 */
	double nozzleArea(FlightConditions conditions, SymmetricComponent component, double stock) {
		Integer own = index.get(component);
		AxialStage stage = own == null ? null : stations.get(own).stage;
		if (stage == null || !pods.containsKey(stage)) {
			return stock;
		}
		double aftmost = Double.NEGATIVE_INFINITY;
		for (Station station : stations) {
			if (station.stage == stage) {
				aftmost = Math.max(aftmost, station.aft);
			}
		}
		SymmetricComponent owner = null;
		double widest = Double.NEGATIVE_INFINITY;
		for (Station station : stations) {
			if (station.stage != stage || station.aft < aftmost - STATION_TOL) {
				continue;
			}
			double radius = effectiveAftRadius(station.component);
			if (radius > widest) {
				owner = station.component;
				widest = radius;
			}
		}
		if (owner != component) {
			return 0;
		}
		double area = conditions.getThrustingNozzleExitArea(stage);
		for (PodSet pod : pods.get(stage)) {
			area += conditions.getThrustingNozzleExitArea(pod);
		}
		return area;
	}
}
