/**
 * Per-aircraft performance envelope descriptors.
 *
 * These are the inputs for the envelope guard tests
 * (physics/PerformanceEnvelope.test.ts, physics/TurnRateRegression.test.ts)
 * and, later, for AI gains that need to know what an airframe can do. The
 * tests hold no per-aircraft numbers of their own: every top speed, band and
 * test condition comes from the descriptor for that aircraft's id.
 *
 * `aircraftClass` and the nullable / flag fields exist so an aircraft that is
 * not a supersonic fighter (a subsonic straight-wing attacker with no
 * afterburner) is added by writing its descriptor, with no special case in
 * either test.
 *
 * envelopes.test.ts pins every value here to the constants the tests used
 * before this module existed. Changing a number means changing that parity
 * test too, so a loosened guard is visible in review.
 */
import type { AircraftId } from '../../../shared/registry/ids'
import { sustainedTurnRateRefDegS } from './turnPerformance'

export type AircraftClass = 'FIGHTER' | 'ATTACKER'

export interface EnvelopeDescriptor {
  aircraftClass: AircraftClass
  /** Published clean top speed at 11 km (Mach). null: no Vmax-at-altitude check for this airframe. */
  vmaxMachAt11km: number | null
  /** Allowed |sim - published| at 11 km (Mach), compared strictly (<). */
  vmaxToleranceMach: number
  /** Full-power sea-level top speed band (Mach), strict: > minMach and < maxMach. */
  seaLevelDash: { minMach: number; maxMach: number }
  /** True when the real aircraft sustains supersonic flight without afterburner. */
  supercruise: boolean
  /** Military-power Mach at 11 km must exceed this when `supercruise` is true. */
  supercruiseMinMach: number
  /** Military-power Mach at 11 km must stay below this when `supercruise` is false. */
  subsonicMilCeilingMach: number
  afterburner: boolean
  /** Indicated airspeed (kt) for the full-aft-stick G limiter check. */
  gPlacardCheckKts: number
  /**
   * Sustained-turn regression condition and band. The test passes when
   * minDegS * minRefFactor <= rate <= maxDegS * maxRefFactor (inclusive).
   */
  sustainedTurn: {
    tasMS: number
    altM: number
    bankDeg: number
    minDegS: number
    maxDegS: number
    minRefFactor: number
    maxRefFactor: number
    /**
     * Stick inputs held through the manoeuvre. Omitted means the fighters' pull
     * (65 percent) and a slight left roll (-0.10), which keeps their bank angle.
     * A heavy-aileron straight-wing jet rolls out of the turn at -0.10, so the
     * attacker class holds the roll stick neutral.
     */
    pitchInput?: number
    rollInput?: number
  }
}

/** Shared fighter test conditions. */
const FIGHTER_VMAX_TOLERANCE_MACH = 0.15
const FIGHTER_SEA_LEVEL_DASH = { minMach: 0.95, maxMach: 1.3 } as const
const FIGHTER_SUPERCRUISE_MIN_MACH = 1.15
const FIGHTER_SUBSONIC_MIL_CEILING_MACH = 1.3
const FIGHTER_G_PLACARD_CHECK_KTS = 550
/** About 400 kt TAS at 10 000 ft (3048 m), 55 deg bank. */
const FIGHTER_TURN_TAS_MS = 206
const FIGHTER_TURN_ALT_M = 3048
const FIGHTER_TURN_BANK_DEG = 55
/** The sim manoeuvre is a subset of full EM-chart corner conditions, so the band is relaxed. */
const FIGHTER_TURN_MIN_REF_FACTOR = 0.35
const FIGHTER_TURN_MAX_REF_FACTOR = 1.20

function turnBand(id: AircraftId): { min: number; max: number } {
  const ref = sustainedTurnRateRefDegS(id)
  if (!ref) throw new Error(`envelopes: no sustained turn band for aircraft id '${id}'`)
  return ref
}

function fighter(id: AircraftId, vmaxMachAt11km: number, supercruise: boolean): EnvelopeDescriptor {
  const band = turnBand(id)
  return Object.freeze({
    aircraftClass: 'FIGHTER',
    vmaxMachAt11km,
    vmaxToleranceMach: FIGHTER_VMAX_TOLERANCE_MACH,
    seaLevelDash: Object.freeze({ ...FIGHTER_SEA_LEVEL_DASH }),
    supercruise,
    supercruiseMinMach: FIGHTER_SUPERCRUISE_MIN_MACH,
    subsonicMilCeilingMach: FIGHTER_SUBSONIC_MIL_CEILING_MACH,
    afterburner: true,
    gPlacardCheckKts: FIGHTER_G_PLACARD_CHECK_KTS,
    sustainedTurn: Object.freeze({
      tasMS: FIGHTER_TURN_TAS_MS,
      altM: FIGHTER_TURN_ALT_M,
      bankDeg: FIGHTER_TURN_BANK_DEG,
      minDegS: band.min,
      maxDegS: band.max,
      minRefFactor: FIGHTER_TURN_MIN_REF_FACTOR,
      maxRefFactor: FIGHTER_TURN_MAX_REF_FACTOR,
    }),
  })
}

/**
 * Shared attacker test conditions. The fighters' 550 kt G-check and 400 kt turn
 * are above an A-10's top speed (about 380 kt at sea level, Vne 450 KCAS), so
 * the attacker class carries its own: a 350 kt pull, comfortably inside the
 * envelope and well above the corner speed at which the wing can no longer
 * make the placard G, and an open-loop turn flown at 150 m/s (about 290 kt true)
 * at 10 000 ft, with the roll stick neutral. The fighters' -0.10 roll trim rolls
 * a heavy-aileron straight-wing jet out of its bank, so it is not used here.
 */
const ATTACKER_G_PLACARD_CHECK_KTS = 400
const ATTACKER_TURN_TAS_MS = 150
const ATTACKER_TURN_ALT_M = 3048
const ATTACKER_TURN_BANK_DEG = 55
const ATTACKER_TURN_MIN_REF_FACTOR = 0.35
const ATTACKER_TURN_MAX_REF_FACTOR = 1.20
const ATTACKER_TURN_PITCH_INPUT = 0.65
const ATTACKER_TURN_ROLL_INPUT = 0

interface AttackerParams {
  seaLevelDash: { minMach: number; maxMach: number }
  vmaxToleranceMach: number
}

/**
 * A subsonic straight-wing attacker with no afterburner: no Vmax-at-altitude
 * check (no published figure), no supercruise, military power is full throttle.
 */
function attacker(id: AircraftId, p: AttackerParams): EnvelopeDescriptor {
  const band = turnBand(id)
  return Object.freeze({
    aircraftClass: 'ATTACKER',
    vmaxMachAt11km: null,
    vmaxToleranceMach: p.vmaxToleranceMach,
    seaLevelDash: Object.freeze({ ...p.seaLevelDash }),
    supercruise: false,
    supercruiseMinMach: FIGHTER_SUPERCRUISE_MIN_MACH,
    subsonicMilCeilingMach: FIGHTER_SUBSONIC_MIL_CEILING_MACH,
    afterburner: false,
    gPlacardCheckKts: ATTACKER_G_PLACARD_CHECK_KTS,
    sustainedTurn: Object.freeze({
      tasMS: ATTACKER_TURN_TAS_MS,
      altM: ATTACKER_TURN_ALT_M,
      bankDeg: ATTACKER_TURN_BANK_DEG,
      minDegS: band.min,
      maxDegS: band.max,
      minRefFactor: ATTACKER_TURN_MIN_REF_FACTOR,
      maxRefFactor: ATTACKER_TURN_MAX_REF_FACTOR,
      pitchInput: ATTACKER_TURN_PITCH_INPUT,
      rollInput: ATTACKER_TURN_ROLL_INPUT,
    }),
  })
}

/** One descriptor per registered aircraft, in roster order. */
const TABLE = {
  f22: fighter('f22', 2.25, true),
  f35a: fighter('f35a', 1.6, false),
  f16c: fighter('f16c', 2.05, false),
  f15c: fighter('f15c', 2.5, false),
  fa18c: fighter('fa18c', 1.8, false),
  fa18e: fighter('fa18e', 1.6, false),
  mig29: fighter('mig29', 2.25, false),
  su57: fighter('su57', 2.0, true),
  su27: fighter('su27', 2.35, false),
  su35: fighter('su35', 2.25, false),
  // Level speed: 381 kn (439 mph, 706 km/h) at sea level, clean, from public
  // type data = Mach 0.575. The USAF fact sheet gives 420 mph (Mach 0.55) as a
  // typical-load figure. The band brackets both with +/-0.075 M.
  a10c: attacker('a10c', { seaLevelDash: { minMach: 0.50, maxMach: 0.65 }, vmaxToleranceMach: 0.075 }),
} satisfies Record<AircraftId, EnvelopeDescriptor>

export const ENVELOPES: Readonly<Record<string, EnvelopeDescriptor>> = Object.freeze(TABLE)

/** The envelope descriptor for an aircraft id. Throws an Error naming the id when it has none. */
export function getEnvelope(id: string): EnvelopeDescriptor {
  if (!Object.hasOwn(ENVELOPES, id)) {
    throw new Error(`No envelope descriptor for aircraft id '${id}'`)
  }
  return ENVELOPES[id]!
}
