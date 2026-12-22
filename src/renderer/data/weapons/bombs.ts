/**
 * Free-fall and guided bomb data: the Mk-82, GBU-12, GBU-38 and CBU-87, keyed by
 * store id in BOMB_SPECS. BombSystem flies them; the loadout screen and the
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
  /** JDAM: flies to a point fixed at release (D-13). */
  gpsGuided?: boolean
  /**
   * Seconds after release before the fuze arms. A bomb that hits the ground
   * sooner is a dud: it thuds in and does nothing. Default 0.
   */
  armingSec?: number
  /** Cluster munition: opens above the ground and scatters submunitions. */
  cluster?: ClusterSpec
}

/** A dispenser and its submunitions (CBU-87 / BLU-97 class). */
export interface ClusterSpec {
  /** Submunitions in the dispenser. */
  bomblets: number
  /** Height above the ground at which the dispenser opens (m). */
  functionAglM: number
  /** Footprint radius as a fraction of the opening height, clamped to [minRadiusM, maxRadiusM]. */
  radiusPerAglM: number
  minRadiusM: number
  maxRadiusM: number
  /** Raw damage of one bomblet landing on a unit (before armour). */
  bombletDamage: number
  /** A bomblet hurts units within this distance of where it lands (m). */
  bombletRadiusM: number
}

/**
 * Published filled weights (.planning/research/STACK.md): Mk-82 LDGP 241 kg
 * (531 lb), GBU-12 275 kg (606 lb, with its guidance kit), CBU-87 430 kg.
 * GBU-38 253.6 kg (en.wikipedia.org/wiki/Joint_Direct_Attack_Munition).
 * Fuze arming times are typical settings, not technical-order figures.
 */
export const MK82: BombSpec = {
  id: 'mk82',
  displayName: 'Mk-82 (500 lb)',
  massKg: 241,
  bodyDiameterM: 0.273,
  dragCd: 0.18,
  lethalRadiusM: 50,
  damageAtCenter: 200,
  armingSec: 4,
}

export const GBU12: BombSpec = {
  id: 'gbu12',
  displayName: 'GBU-12 Paveway II',
  massKg: 275,
  bodyDiameterM: 0.273,
  dragCd: 0.16,
  lethalRadiusM: 55,
  damageAtCenter: 220,
  laserGuided: true,
  armingSec: 4,
}

/** GBU-38 JDAM: the 500 lb body with a GPS guidance kit. */
export const GBU38: BombSpec = {
  id: 'gbu38',
  displayName: 'GBU-38 JDAM',
  massKg: 253.6,
  bodyDiameterM: 0.273,
  dragCd: 0.17,
  lethalRadiusM: 55,
  damageAtCenter: 220,
  gpsGuided: true,
  armingSec: 4,
}

/** CBU-87/B Combined Effects Munition: 202 BLU-97/B bomblets. */
export const CBU87: BombSpec = {
  id: 'cbu87',
  displayName: 'CBU-87 CEM',
  massKg: 430,
  bodyDiameterM: 0.396,
  dragCd: 0.24,
  lethalRadiusM: 0,
  damageAtCenter: 0,
  armingSec: 1.5,
  cluster: {
    bomblets: 202,
    functionAglM: 450,
    radiusPerAglM: 0.12,
    minRadiusM: 20,
    maxRadiusM: 120,
    bombletDamage: 40,
    bombletRadiusM: 7,
  },
}

export const BOMB_SPECS: Record<string, BombSpec> = {
  [MK82.id]: MK82,
  [GBU12.id]: GBU12,
  [GBU38.id]: GBU38,
  [CBU87.id]: CBU87,
}
