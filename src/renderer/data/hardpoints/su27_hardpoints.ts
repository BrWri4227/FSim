import type { HardpointDef } from '../../types/aircraft'

export const SU27_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-3.30, 7.18, 0.28], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120  },
  { id: 'W2',   posBodyM: [-2.47, 5.40, 0.43], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'W3',   posBodyM: [-1.78, 3.90, 0.54], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 900, pylonM: 0.42 },
  { id: 'CL',   posBodyM: [-0.50, 0, 0.56], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 1200, pylonM: 0.35 },
  { id: 'E3',   posBodyM: [-1.78, -3.90, 0.54], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 900, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-2.47, -5.40, 0.43], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 300, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-3.30, -7.18, 0.28], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120  },
]
