import type { HardpointDef } from '../../types/aircraft'

/**
 * 737-800 stations. No airline has these: they are the joke. The idea is
 * borrowed from the P-8A Poseidon, the Navy's armed 737. Positions hang from
 * the wing outboard of the engines in aircraftmodels/b738/B738Exterior.ts
 * (hardpointFit.test.ts holds the two together); weights are game values.
 */
export const B738_HARDPOINTS: HardpointDef[] = [
  { id: 'W1', posBodyM: [-2.6, 11.4, 0.41], compatibleTypes: ['IR_MISSILE'], maxStoreKg: 220, pylonM: 0.45 },
  { id: 'W2', posBodyM: [-1.6, 9.2, 0.69], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 500, pylonM: 0.45 },
  { id: 'W3', posBodyM: [-0.8, 7.3, 0.92], compatibleTypes: ['ARH_MISSILE', 'AGM_MISSILE', 'BOMB', 'LGB'], maxStoreKg: 1000, pylonM: 0.45 },
  { id: 'E3', posBodyM: [-0.8, -7.3, 0.92], compatibleTypes: ['ARH_MISSILE', 'AGM_MISSILE', 'BOMB', 'LGB'], maxStoreKg: 1000, pylonM: 0.45 },
  { id: 'E2', posBodyM: [-1.6, -9.2, 0.69], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 500, pylonM: 0.45 },
  { id: 'E1', posBodyM: [-2.6, -11.4, 0.41], compatibleTypes: ['IR_MISSILE'], maxStoreKg: 220, pylonM: 0.45 },
]
