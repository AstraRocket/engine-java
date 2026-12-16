package mmrocket;

import api.JsonLite;
import api.OpenRocketEngine;
import info.openrocket.core.aerodynamics.AerodynamicForces;
import info.openrocket.core.aerodynamics.BarrowmanCalculator;
import info.openrocket.core.aerodynamics.FlightConditions;
import info.openrocket.core.aerodynamics.RASAeroDragCalculator;
import info.openrocket.core.aerodynamics.RASAeroStabilityCalculator;
import info.openrocket.core.logging.WarningSet;
import info.openrocket.core.rocketcomponent.FlightConfiguration;
import info.openrocket.core.rocketcomponent.Rocket;
import info.openrocket.core.util.Coordinate;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;

/**
 * The MMRocket model's forces on a turning rocket, which the facade does not give, for validation/mmrocket-sim.mjs.
 *
 * <p>Arguments: the file of requests and the file to write. A request is a line of JSON: {@code tree}, {@code center}
 * (m from the nose tip), {@code machs} and {@code turns}, each turn the angle of attack (rad) and the pitch, yaw and
 * roll rates (rad/s). The answer is a line: for each turn and each Mach number, CN, Cm, Croll, its forcing and its
 * damping, and the pitch and yaw damping moments.
 */
public final class ForcesMain {
    private ForcesMain() {
    }

    public static void main(String[] args) throws IOException {
        try (PrintStream out = new PrintStream(args[1], StandardCharsets.UTF_8)) {
            for (String line : Files.readAllLines(Paths.get(args[0]), StandardCharsets.UTF_8)) {
                out.println(answer(JsonLite.parseObject(line)));
            }
        }
    }

    private static String answer(Map<String, Object> request) {
        int handle = OpenRocketEngine.buildRocket((String) request.get("tree"));
        Rocket rocket = OpenRocketEngine.getRocketForTesting(handle);
        FlightConfiguration config = rocket.getSelectedConfiguration();
        RASAeroStabilityCalculator stability = new RASAeroStabilityCalculator();
        stability.setRogersKbf(true);
        stability.setSupersonicAero(true);
        RASAeroDragCalculator drag = new RASAeroDragCalculator();
        drag.setRogersKbf(true);
        drag.setSupersonicAero(true);
        drag.setStubbyNoseFloor(true);
        BarrowmanCalculator calculator = new BarrowmanCalculator(stability, drag);

        StringBuilder out = new StringBuilder("[");
        for (Object t : (List<?>) request.get("turns")) {
            List<?> turn = (List<?>) t;
            out.append(out.length() > 1 ? ",[" : "[");
            String next = "[";
            for (Object mach : (List<?>) request.get("machs")) {
                FlightConditions c = new FlightConditions(config);
                c.setMach((Double) mach);
                c.setAOA((Double) turn.get(0));
                c.setPitchRate((Double) turn.get(1));
                c.setYawRate((Double) turn.get(2));
                c.setRollRate((Double) turn.get(3));
                c.setPitchCenter(new Coordinate((Double) request.get("center"), 0, 0));
                AerodynamicForces f = calculator.getAerodynamicForces(config, c, new WarningSet());
                out.append(next);
                next = ",[";
                String comma = "";
                for (double v : new double[] {f.getCN(), f.getCm(), f.getCroll(), f.getCrollForce(), f.getCrollDamp(),
                        f.getPitchDampingMoment(), f.getYawDampingMoment()}) {
                    out.append(comma).append(Double.isFinite(v) ? Double.toString(v) : "null");
                    comma = ",";
                }
                out.append(']');
            }
            out.append(']');
        }
        OpenRocketEngine.free(handle);
        return out.append(']').toString();
    }
}
