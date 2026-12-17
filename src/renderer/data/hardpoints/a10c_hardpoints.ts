import type { HardpointDef } from '../../types/aircraft'

/**
 * A-10C stations. The real jet has eleven: four under each wing (1-4 left,
 * 8-11 right, numbered outboard to inboard on the left) and three under the
 * fuselage (5, 6, 7). Ids follow the roster's mirror convention (the W side is
 * +y, as on every other airframe): W1..W4 are stations 1..4, E4..E1 are
 * stations 8..11, and the fuselage stations are CL-L (5), CL (6) and CL-R (7).
 *
 * Positions are provisional: they are laid out from the airframe's planform
 * (47 m2 wing, 17.5 m span, nacelles at +/-1.4 m) and not yet measured against
 * the A-10C exterior model, which arrives with plan 06-02. Station weight
 * limits are conservative round numbers, not the technical-order figures.
 * The full 11-station loadout, presets and final station limits belong to the
 * weapons phases (WPN-12); this file only gives the free-flight jet stations
 * that carry the stores the game already has (AIM-9, AGM-65, Mk-82, GBU-12).
 */
export const A10C_HARDPOINTS: HardpointDef[] = [
  { id: 'W1',   posBodyM: [-0.10,  7.00, 0.95], compatibleTypes: ['IR_MISSILE'],                       maxStoreKg: 150,  pylonM: 0.32 },
  { id: 'W2',   posBodyM: [-0.10,  5.50, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB'],       maxStoreKg: 600,  pylonM: 0.36 },
  { id: 'W3',   posBodyM: [-0.10,  4.10, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB'],       maxStoreKg: 1000, pylonM: 0.40 },
  { id: 'W4',   posBodyM: [-0.10,  2.75, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB'],       maxStoreKg: 1000, pylonM: 0.40 },
  { id: 'CL-L', posBodyM: [ 0.30, -0.80, 1.05], compatibleTypes: ['BOMB', 'LGB'],                      maxStoreKg: 900,  pylonM: 0.38 },
  { id: 'CL',   posBodyM: [ 0.30,  0.00, 1.10], compatibleTypes: ['BOMB', 'LGB'],                      maxStoreKg: 900,  pylonM: 0.38 },
  { id: 'CL-R', posBodyM: [ 0.30,  0.80, 1.05], compatibleTypes: ['BOMB', 'LGB'],                      maxStoreKg: 900,  pylonM: 0.38 },
  { id: 'E4',   posBodyM: [-0.10, -2.75, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB'],       maxStoreKg: 1000, pylonM: 0.40 },
  { id: 'E3',   posBodyM: [-0.10, -4.10, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB'],       maxStoreKg: 1000, pylonM: 0.40 },
  { id: 'E2',   posBodyM: [-0.10, -5.50, 0.95], compatibleTypes: ['AGM_MISSILE', 'BOMB', 'LGB'],       maxStoreKg: 600,  pylonM: 0.36 },
  { id: 'E1',   posBodyM: [-0.10, -7.00, 0.95], compatibleTypes: ['IR_MISSILE'],                       maxStoreKg: 150,  pylonM: 0.32 },
]
