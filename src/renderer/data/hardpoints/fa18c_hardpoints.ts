import type { HardpointDef } from '../../types/aircraft'

export const FA18C_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-2.15, 5.78, 0.21], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120  },
  { id: 'W2',   posBodyM: [-1.58, 4.10, 0.40], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 250, pylonM: 0.29 },
  { id: 'W3',   posBodyM: [-1.37, 2.75, 0.56], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.42 },
  { id: 'W4',   posBodyM: [-0.60, 0.98, 0.78], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 300, pylonM: 0.14 },
  { id: 'CL',   posBodyM: [-1.70, 0, 0.95], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 1000, pylonM: 0.37 },
  { id: 'E4',   posBodyM: [-0.60, -0.98, 0.78], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 300, pylonM: 0.14 },
  { id: 'E3',   posBodyM: [-1.37, -2.75, 0.56], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-1.58, -4.10, 0.40], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 250, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-2.15, -5.78, 0.21], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120  },
]
