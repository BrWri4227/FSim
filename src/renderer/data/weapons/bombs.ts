/**
 * Free-fall and laser-guided bomb data: the Mk-82 and GBU-12, keyed by store id
 * in BOMB_SPECS. BombSystem flies them; the loadout screen and the
 * air-to-ground release path look them up here.
 *
 * The single home for bomb values, so a correction (Track 2) edits one file.
 */

export interface BombSpec {
  id: string
  displayName: string
  /** Empty mass (kg). */
  massKg: number
  /** Body diameter (m) for drag calculation. */
  bodyDiameterM: number
  /** Drag coefficient at subsonic. */
  dragCd: number
  /** Lethal blast radius (m). */
  lethalRadiusM: number
  /** Damage applied at point-blank to a ground target. */
  damageAtCenter: number
  /** Optional laser-guided behavior — biases acceleration toward designated point. */
  laserGuided?: boolean
}

export const MK82: BombSpec = {
  id: 'mk82',
  displayName: 'Mk-82 (500 lb)',
  massKg: 227,
  bodyDiameterM: 0.273,
  dragCd: 0.18,
  lethalRadiusM: 50,
  damageAtCenter: 200,
}

export const GBU12: BombSpec = {
  id: 'gbu12',
  displayName: 'GBU-12 Paveway II',
  massKg: 230,
  bodyDiameterM: 0.273,
  dragCd: 0.16,
  lethalRadiusM: 55,
  damageAtCenter: 220,
  laserGuided: true,
}

export const BOMB_SPECS: Record<string, BombSpec> = {
  [MK82.id]: MK82,
  [GBU12.id]: GBU12,
}
