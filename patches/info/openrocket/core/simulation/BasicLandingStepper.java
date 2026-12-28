package info.openrocket.core.simulation;

import info.openrocket.core.rocketcomponent.InstanceMap;
import info.openrocket.core.rocketcomponent.RecoveryDevice;

public class BasicLandingStepper extends AbstractEulerStepper {

	// PATCH(astrarrocketjs): the MMRocket model's share of each device's Cd that flies
	// (mmrocket-sim's spill hole); null, or a device not in it, is upstream's whole Cd.
	private java.util.Map<RecoveryDevice, Double> recoveryCdShares = null;

	public void setRecoveryCdShares(java.util.Map<RecoveryDevice, Double> shares) {
		this.recoveryCdShares = shares;
	}

	@Override
	protected double computeCD(SimulationStatus status) {
		// Accumulate CD for all recovery devices
		double cd = 0;
		final InstanceMap imap = status.getConfiguration().getActiveInstances();
		for (RecoveryDevice c : status.getDeployedRecoveryDevices()) {
			double share = 1.0;
			if (recoveryCdShares != null) {
				Double s = recoveryCdShares.get(c);
				if (s != null) {
					share = s;
				}
			}
			cd += imap.count(c) * c.getCD() * share * c.getArea() / status.getConfiguration().getReferenceArea();
		}
		return cd;
	}
}
