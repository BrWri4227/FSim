import type { HardpointDef } from '../../types/aircraft'

/** Su-57 — internal bays + wing/knee stations. */
export const SU57_HARDPOINTS: HardpointDef[] = [
  { id: 'IB-L', posBodyM: [-0.20, -2.45, 0.12], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120 },
  { id: 'IB-R', posBodyM: [-0.20, 2.45, 0.12], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120 },
  { id: 'MB-L', posBodyM: [-0.50, -0.42, -0.02], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 350 },
  { id: 'MB-R', posBodyM: [-0.50, 0.42, -0.02], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 350 },
  { id: 'W1',   posBodyM: [-3.12, 5.90, 0.22], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120, pylonM: 0.26 },
  { id: 'W2',   posBodyM: [-2.33, 4.60, 0.28], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'W3',   posBodyM: [-1.68, 3.30, 0.43], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],  maxStoreKg: 900, pylonM: 0.42 },
  { id: 'E3',   posBodyM: [-1.68, -3.30, 0.43], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],  maxStoreKg: 900, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-2.33, -4.60, 0.28], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-3.12, -5.90, 0.22], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120, pylonM: 0.26 },
]
