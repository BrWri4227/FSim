import type { HardpointDef } from '../../types/aircraft'

/** F-22A — internal bays (stealth loadout) + optional underwing pylons. */
export const F22_HARDPOINTS: HardpointDef[] = [
  { id: 'SB-L', posBodyM: [1.50, -1.05, 0.10], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 85  },
  { id: 'SB-R', posBodyM: [1.50, 1.05, 0.10], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 85  },
  { id: 'MB1',  posBodyM: [0.20, -0.60, 0.28], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 200 },
  { id: 'MB2',  posBodyM: [0.20, 0, 0.30], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 200 },
  { id: 'MB3',  posBodyM: [0.20, 0.60, 0.28], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 200 },
  { id: 'W1',   posBodyM: [-2.38, 5.00, 0.31], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'W2',   posBodyM: [-1.73, 3.40, 0.48], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],  maxStoreKg: 900, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-1.73, -3.40, 0.48], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],  maxStoreKg: 900, pylonM: 0.42 },
  { id: 'E1',   posBodyM: [-2.38, -5.00, 0.31], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
]
