import type { HardpointDef } from '../../types/aircraft'

export const F15C_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-0.87, 3.40, 0.12], compatibleTypes: ['IR_MISSILE'],                        maxStoreKg: 120, pylonM: 0.26 },
  { id: 'W2',   posBodyM: [-0.25, 2.50, 0.16], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'],          maxStoreKg: 300, pylonM: 0.29 },
  { id: 'W3',   posBodyM: [-1.19, 2.95, 0.41], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],           maxStoreKg: 900, pylonM: 0.55 },
  { id: 'W4',   posBodyM: [-1.60, 1.05, 0.62], compatibleTypes: ['ARH_MISSILE'],                       maxStoreKg: 300, pylonM: 0.14 },
  { id: 'E4',   posBodyM: [-1.60, -1.05, 0.62], compatibleTypes: ['ARH_MISSILE'],                       maxStoreKg: 300, pylonM: 0.14 },
  { id: 'E3',   posBodyM: [-1.19, -2.95, 0.41], compatibleTypes: ['ARH_MISSILE', 'FUEL_TANK'],           maxStoreKg: 900, pylonM: 0.55 },
  { id: 'E2',   posBodyM: [-0.25, -2.50, 0.16], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE'],          maxStoreKg: 300, pylonM: 0.29 },
  { id: 'E1',   posBodyM: [-0.87, -3.40, 0.12], compatibleTypes: ['IR_MISSILE'],                        maxStoreKg: 120, pylonM: 0.26 },
]
