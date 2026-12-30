/**
 * The one id registry for aircraft, ground units and stores.
 *
 * Every per-aircraft table in the game (roster data, hardpoints, turn table,
 * afterburner profiles, identity, engine audio, cockpit, MFD binding, exterior
 * model, gear clearance) and the server's profile validation key off these
 * ids. `src/renderer/data/aircraft/rosterCompleteness.test.ts` compares each of
 * those tables against `AIRCRAFT_IDS` in both directions and names the table
 * that drifts, so adding an aircraft starts here and the test lists every table
 * still to fill.
 *
 * This module lives in `src/shared` and is compiled into the standalone server,
 * so it stays a set of pure literals: no imports from the renderer, three, the
 * DOM or Electron.
 */

/** Aircraft ids, in roster order. The network accepts exactly these. */
export const AIRCRAFT_IDS = [
  'f22', 'f35a', 'f16c', 'f15c', 'fa18c', 'fa18e', 'mig29', 'su57', 'su27', 'su35', 'a10c', 'b738',
] as const

export type AircraftId = typeof AIRCRAFT_IDS[number]

const AIRCRAFT_ID_SET: ReadonlySet<string> = new Set<string>(AIRCRAFT_IDS)

/** True only for a string that is exactly one of `AIRCRAFT_IDS` (case-sensitive). */
export function isAircraftId(v: unknown): v is AircraftId {
  return typeof v === 'string' && AIRCRAFT_ID_SET.has(v)
}

/** Ground unit ids, matching the `GROUND_TARGET_SPECS` keys. */
export const GROUND_TARGET_IDS = [
  'sa10', 't90', 'frigate', 'shelter',
  'sa8', 'sa15', 'sa13', 'manpads', 'zsu234', 'zu232', 'bmp2', 'ural',
] as const

export type GroundTargetId = typeof GROUND_TARGET_IDS[number]

/**
 * Store ids: the `MISSILE_SPECS` keys, then the `BOMB_SPECS` keys.
 * `aim9m` is a legacy alias the missile catalog keeps for old saved loadouts.
 */
export const WEAPON_IDS = [
  'aim9x', 'aim120b', 'aim260', 'r73', 'r77', 'agm65', 'aim9m',
  'mk82', 'gbu12', 'cbu87',
  'hydra70_he', 'hydra70_wp',
  'gbu38',
  'agm65d', 'agm65h', 'agm65e',
] as const

export type WeaponId = typeof WEAPON_IDS[number]
