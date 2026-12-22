import type { HardpointDef } from '../../types/aircraft'

/**
 * A-10C stations. The real jet has eleven: four under each wing (1-4 left,
 * 8-11 right, numbered outboard to inboard on the left) and three under the
 * fuselage (5, 6, 7). Ids follow the roster's mirror convention (the W side is
 * +y, as on every other airframe): W1..W4 are stations 1..4, E4..E1 are
 * stations 8..11, and the fuselage stations are CL-L (5), CL (6) and CL-R (7).
 *
 * Positions are laid out from the airframe's planform and measured against the
 * A-10C exterior model (aircraftmodels/a10c/A10CExterior.ts): each wing station
 * hangs `pylonM` below the model's wing underside at that span, each fuselage
 * station below the belly, and the inboard wing stations sit outboard of the
 * main gear pods (at +/-2.2 m). hardpointFit.test.ts holds the two together.
 * Capacity and weight limits are fictional game balance values.
 */
export const A10C_GAME_LOAD_LIMIT_KG = 5200

export const A10C_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-0.10,  7.00, 0.95], compatibleTypes: ['IR_MISSILE'],                       maxStoreKg: 220,  pylonM: 0.43 },
  { id: 'W2',   posBodyM: [-0.10,  5.60, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD', 'TGP_POD'], maxStoreKg: 600,  pylonM: 0.39 },
  { id: 'W3',   posBodyM: [-0.10,  4.40, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD'], maxStoreKg: 1000, pylonM: 0.37 },
  { id: 'W4',   posBodyM: [-0.10,  3.20, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD'], maxStoreKg: 1000, pylonM: 0.36 },
  { id: 'CL-L', posBodyM: [ 0.30, -0.80, 1.05], compatibleTypes: ['BOMB', 'LGB'],                      maxStoreKg: 900,  pylonM: 0.42 },
  { id: 'CL',   posBodyM: [ 0.30,  0.00, 1.10], compatibleTypes: ['BOMB', 'LGB'],                      maxStoreKg: 900,  pylonM: 0.34 },
  { id: 'CL-R', posBodyM: [ 0.30,  0.80, 1.05], compatibleTypes: ['BOMB', 'LGB'],                      maxStoreKg: 900,  pylonM: 0.42 },
  { id: 'E4',   posBodyM: [-0.10, -3.20, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD'], maxStoreKg: 1000, pylonM: 0.36 },
  { id: 'E3',   posBodyM: [-0.10, -4.40, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD'], maxStoreKg: 1000, pylonM: 0.37 },
  { id: 'E2',   posBodyM: [-0.10, -5.60, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD'], maxStoreKg: 600,  pylonM: 0.39 },
  { id: 'E1',   posBodyM: [-0.10, -7.00, 0.95], compatibleTypes: ['IR_MISSILE'],                       maxStoreKg: 220,  pylonM: 0.43 },
]
