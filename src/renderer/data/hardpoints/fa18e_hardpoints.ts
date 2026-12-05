import type { HardpointDef } from '../../types/aircraft'

/** F/A-18E — same stations as the Hornet, spread over the larger wing. */
export const FA18E_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-2.65, 6.76, 0.21], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120  },
  { id: 'W2',   posBodyM: [-1.93, 4.90, 0.40], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 250, pylonM: 0.29 },
  { id: 'W3',   posBodyM: [-1.52, 3.20, 0.55], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.42 },
  { id: 'W4',   posBodyM: [-0.60, 0.98, 0.78], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 300, pylonM: 0.14 },
  { id: 'CL',   posBodyM: [-1.70, 0, 0.95], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 1000, pylonM: 0.37 },
  { id: 'E4',   posBodyM: [-0.60, -0.98, 0.78], compatibleTypes: ['ARH_MISSILE'],              maxStoreKg: 300, pylonM: 0.14 },
  { id: 'E3',   posBodyM: [-1.52, -3.20, 0.55], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-1.93, -4.90, 0.40], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 250, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-2.65, -6.76, 0.21], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120  },
]
