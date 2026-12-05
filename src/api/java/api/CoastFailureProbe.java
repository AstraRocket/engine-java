package api;

import info.openrocket.core.simulation.SimulationStatus;
import info.openrocket.core.simulation.exception.SimulationException;
import info.openrocket.core.simulation.listeners.AbstractSimulationListener;

/**
 * Tells the bridge when a flight failed because OpenRocket's optimum-coast estimate failed.
 *
 * <p>When a recovery device deploys before apogee, BasicEventSimulationEngine.computeCoastTime flies
 * a nested coast simulation. If that throws anything but a SimulationException, computeCoastTime
 * logs it and returns null, and the caller dereferences the null. Desktop OpenRocket fails there
 * with a NullPointerException; the JS build with a TypeError naming {@code $getMaxAltitude}. Neither
 * says what went wrong, so the bridge reports {@link #MESSAGE} instead.
 *
 * <p>A system listener, so the coast simulation's copy of the conditions keeps it. Every
 * simulation fires startSimulation, and endSimulation only when it finishes. A flight that failed
 * with two simulations started and not finished failed inside the nested coast simulation.
 */
final class CoastFailureProbe extends AbstractSimulationListener {

    static final String MESSAGE = "Simulation failed: OpenRocket could not estimate the coast to apogee after a "
            + "recovery device deployed before apogee (desktop OpenRocket stops here with a NullPointerException)";

    /** One-slot array, not a field: listeners are shallow-cloned and must share it. */
    private final int[] open = { 0 };

    @Override
    public boolean isSystemListener() {
        return true;
    }

    @Override
    public void startSimulation(SimulationStatus status) throws SimulationException {
        open[0]++;
    }

    @Override
    public void endSimulation(SimulationStatus status, SimulationException exception) {
        open[0]--;
    }

    /** After the flight threw: whether the coast simulation inside it was among what did not finish. */
    boolean coastFailed() {
        return open[0] >= 2;
    }
}
