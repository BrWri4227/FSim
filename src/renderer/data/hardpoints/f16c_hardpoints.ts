import type { HardpointDef } from '../../types/aircraft'

export const F16C_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-2.35, 4.68, 0.24], compatibleTypes: ['IR_MISSILE'],                                                       maxStoreKg: 120  },
  { id: 'W2',   posBodyM: [-2.25, 3.70, 0.52], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE', 'AGM_MISSILE', 'BOMB', 'LGB'],            maxStoreKg: 500, pylonM: 0.39 },
  { id: 'W3',   posBodyM: [-1.46, 1.95, 0.58], compatibleTypes: ['ARH_MISSILE', 'AGM_MISSILE', 'BOMB', 'LGB', 'FUEL_TANK'],             maxStoreKg: 800, pylonM: 0.42 },
  { id: 'CL',   posBodyM: [-1.60, 0, 1.10], compatibleTypes: ['ARH_MISSILE', 'BOMB', 'LGB', 'FUEL_TANK'],                            maxStoreKg: 1000, pylonM: 0.37 },
  { id: 'E3',   posBodyM: [-1.46, -1.95, 0.58], compatibleTypes: ['ARH_MISSILE', 'AGM_MISSILE', 'BOMB', 'LGB', 'FUEL_TANK'],             maxStoreKg: 800, pylonM: 0.42 },
  { id: 'E2',   posBodyM: [-2.25, -3.70, 0.52], compatibleTypes: ['IR_MISSILE', 'ARH_MISSILE', 'AGM_MISSILE', 'BOMB', 'LGB'],            maxStoreKg: 500, pylonM: 0.39 },
  { id: 'E1',   posBodyM: [-2.35, -4.68, 0.24], compatibleTypes: ['IR_MISSILE'],                                                       maxStoreKg: 120  },
  { id: 'WC',   posBodyM: [-1.78, 2.85, 0.43], compatibleTypes: ['ARH_MISSILE'],                                                      maxStoreKg: 200, pylonM: 0.29 },
  { id: 'EC',   posBodyM: [-1.78, -2.85, 0.43], compatibleTypes: ['ARH_MISSILE'],                                                      maxStoreKg: 200, pylonM: 0.29 },
]
