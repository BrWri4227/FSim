import type { HardpointDef } from '../../types/aircraft'

export const MIG29_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-2.55, 4.65, 0.39], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120, pylonM: 0.26 },
  { id: 'W2',   posBodyM: [-1.81, 3.45, 0.41], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 250, pylonM: 0.29 },
  { id: 'CL',   posBodyM: [-1.20, 0, 0.48], compatibleTypes: ['ARH_MISSILE','FUEL_TANK'],  maxStoreKg: 800, pylonM: 0.35 },
  { id: 'E2',   posBodyM: [-1.81, -3.45, 0.41], compatibleTypes: ['IR_MISSILE','ARH_MISSILE'], maxStoreKg: 250, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-2.55, -4.65, 0.39], compatibleTypes: ['IR_MISSILE'],               maxStoreKg: 120, pylonM: 0.26 },
]
