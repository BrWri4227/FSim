import type { HardpointDef } from '../../types/aircraft'

/** F-35A — internal weapon bays + wing pylons for non-stealth config. */
export const F35A_HARDPOINTS: HardpointDef[] = [
  { id: 'SB-L', posBodyM: [-0.30, -0.98, 0.30], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 85  },
  { id: 'SB-R', posBodyM: [-0.30, 0.98, 0.30], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 85  },
  { id: 'MB-L', posBodyM: [-0.20, -0.50, 0.32], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 200 },
  { id: 'MB-R', posBodyM: [-0.20, 0.50, 0.32], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 200 },
  { id: 'W1',   posBodyM: [-2.02, 4.45, 0.31], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120, pylonM: 0.26 },
  { id: 'W2',   posBodyM: [-1.75, 3.45, 0.37], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'W3',   posBodyM: [-1.71, 2.45, 0.53], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.42 },
  { id: 'E3',   posBodyM: [-1.71, -2.45, 0.53], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-1.75, -3.45, 0.37], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-2.02, -4.45, 0.31], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120, pylonM: 0.26 },
]
