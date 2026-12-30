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

export type AircraftClass = 'FIGHTER' | 'ATTACKER' | 'AIRLINER'

/**
 * How well a bound is grounded. The envelope test names this in its titles so a
 * passing check never reads as stronger evidence than it is.
 * - published: the bound brackets a figure from public aircraft data.
 * - derived: computed from published figures by a stated rule.
 * - estimate: no public figure was found; the bound is an engineering
 *   reference that guards against regressions and is NOT verification.
 */
export type ReferenceBasis = 'published' | 'derived' | 'estimate'

/** Where a bound came from and the condition it holds under. */
export interface ReferenceNote {
  basis: ReferenceBasis
  /** Source and the figure it gives, with units. */
  source: string
  /** Test condition the bound is checked under, and any mismatch with the source's condition. */
  conditions: string
}

/** 1 g, flaps up, sea level, half fuel, clean: stall speed in knots (calibrated, = indicated at sea level). */
export interface StallCheck {
  minKts: number
  maxKts: number
  reference: ReferenceNote
}

/** Best-rate climb at military power, 1 g, half fuel, clean, at `altM`: feet per minute. */
export interface ClimbCheck {
  altM: number
  minFpm: number
  maxFpm: number
  reference: ReferenceNote
}

/** Full-stick roll from wings level to 90 degrees of bank (data/aircraft/handling.ts condition), seconds. */
export interface RollCheck {
  minSec: number
  maxSec: number
  reference: ReferenceNote
}

/**
 * Positive G the limiter must settle on for a stated load. `selection` is a
 * hardpoint-id -> store-id map (the loadout screen's own shape); the check
 * adds its mass to the half-fuel airframe.
 */
export interface LoadoutGCheck {
  label: string
  selection: Readonly<Record<string, string>>
  /** Internal fuel as a fraction of capacity (default 0.5, the envelope test's standard weight). */
  fuelFraction: number
  /** Expected placard at that gross mass, G. */
  positiveG: number
  /** Allowed |settled - positiveG|, G. */
  toleranceG: number
  reference: ReferenceNote
}

export interface EnvelopeDescriptor {
  aircraftClass: AircraftClass
  /** Notes for the speed, supercruise and sustained-turn bounds of this airframe. Absent on the fighter fleet. */
  references?: Readonly<{
    seaLevelDash: ReferenceNote
    sustainedTurn: ReferenceNote
  }>
  /** Checks beyond speed and turn. null: not part of this airframe's envelope. */
  stall: StallCheck | null
  climb: ClimbCheck | null
  roll: RollCheck | null
  loadoutG: ReadonlyArray<LoadoutGCheck> | null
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
  /**
   * Level sustained turn: the best steady turn rate at military power, 1 g
   * level flight lift-drag balance solved with the sim's own aero and thrust, at
   * `altM`. Null where the open-loop manoeuvre above is the only turn check.
   */
  steadyTurn: { altM: number; minDegS: number; maxDegS: number; reference: ReferenceNote } | null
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
    stall: null,
    climb: null,
    roll: null,
    loadoutG: null,
    gPlacardCheckKts: FIGHTER_G_PLACARD_CHECK_KTS,
    steadyTurn: null,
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
  /** Defaults: ATTACKER, no Vmax-at-altitude figure, the shared 400 kt pull. */
  aircraftClass?: AircraftClass
  vmaxMachAt11km?: number
  gPlacardCheckKts?: number
  seaLevelDash: { minMach: number; maxMach: number }
  vmaxToleranceMach: number
  references: NonNullable<EnvelopeDescriptor['references']>
  stall: StallCheck
  climb: ClimbCheck
  roll: RollCheck
  loadoutG: ReadonlyArray<LoadoutGCheck>
}

/**
 * A subsonic straight-wing attacker with no afterburner: no Vmax-at-altitude
 * check (no published figure), no supercruise, military power is full throttle.
 */
function attacker(id: AircraftId, p: AttackerParams): EnvelopeDescriptor {
  const band = turnBand(id)
  return Object.freeze({
    aircraftClass: p.aircraftClass ?? 'ATTACKER',
    references: Object.freeze({ ...p.references }),
    stall: Object.freeze({ ...p.stall }),
    climb: Object.freeze({ ...p.climb }),
    roll: Object.freeze({ ...p.roll }),
    loadoutG: Object.freeze(p.loadoutG.map(load => Object.freeze({ ...load, selection: Object.freeze({ ...load.selection }) }))),
    vmaxMachAt11km: p.vmaxMachAt11km ?? null,
    vmaxToleranceMach: p.vmaxToleranceMach,
    seaLevelDash: Object.freeze({ ...p.seaLevelDash }),
    supercruise: false,
    supercruiseMinMach: FIGHTER_SUPERCRUISE_MIN_MACH,
    subsonicMilCeilingMach: FIGHTER_SUBSONIC_MIL_CEILING_MACH,
    afterburner: false,
    gPlacardCheckKts: p.gPlacardCheckKts ?? ATTACKER_G_PLACARD_CHECK_KTS,
    steadyTurn: Object.freeze({
      altM: ATTACKER_TURN_ALT_M,
      minDegS: band.min,
      maxDegS: band.max,
      reference: Object.freeze({ ...p.references.sustainedTurn }),
    }),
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

const A10C_SIX_BOMBS = { W2: 'mk82', W3: 'mk82', W4: 'mk82', E4: 'mk82', E3: 'mk82', E2: 'mk82' } as const
const A10C_NINE_BOMBS_TWO_AIM9 = {
  ...A10C_SIX_BOMBS, 'CL-L': 'mk82', CL: 'mk82', 'CL-R': 'mk82', W1: 'aim9x', E1: 'aim9x',
} as const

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
  a10c: attacker('a10c', {
    // Level speed: 381 kn (439 mph, 706 km/h) at sea level, clean, from public
    // type data = Mach 0.575. The USAF fact sheet gives 420 mph (Mach 0.55) as
    // a typical-load figure. The band brackets both with +/-0.075 M.
    seaLevelDash: { minMach: 0.50, maxMach: 0.65 },
    vmaxToleranceMach: 0.075,
    references: {
      seaLevelDash: {
        basis: 'published',
        source: '381 kn (Mach 0.575) clean at sea level; USAF fact sheet 420 mph (Mach 0.55) typical load',
        conditions: 'Trimmed 1 g, half fuel, clean, military power (full throttle), ISA sea level',
      },
      sustainedTurn: {
        basis: 'estimate',
        source: 'No published sustained turn rate for the A-10C was found. Band 10 to 18 deg/s is an engineering reference from thrust-limited sustained load factor at 10 000 ft',
        conditions: '55 deg bank, 65 percent stick, 150 m/s true, 10 000 ft. The fighters\' 206 m/s is above the A-10 top speed at that altitude and was not used',
      },
    },
    stall: {
      minKts: 95,
      maxKts: 125,
      reference: {
        basis: 'published',
        source: 'Stall speed 120 kn in public type data; flap setting and weight are not stated there',
        conditions: '1 g, flaps up, sea level, clean, half fuel. Unstated source conditions mean 125 kn is only an upper bound (120 kn + 5); the 95 kn floor is a plausibility limit, not a figure from a source',
      },
    },
    climb: {
      altM: 0,
      minFpm: 5000,
      maxFpm: 7500,
      reference: {
        basis: 'published',
        source: 'Rate of climb 6 000 ft/min (30 m/s) in public type data; weight and altitude are not stated there',
        conditions: 'Best-rate speed, military power, 1 g, sea level, clean, half fuel. Band is the published figure +25 / -17 percent because the source condition is unknown',
      },
    },
    roll: {
      minSec: 0.8,
      maxSec: 1.8,
      reference: {
        basis: 'estimate',
        source: 'No published A-10C roll rate or time-to-bank was found; manuals describe the roll response qualitatively as good. Bounds are an engineering reference, not verification',
        conditions: 'Full lateral stick from wings level to 90 deg bank at 180 m/s true, 10 000 ft, 85 percent throttle (handling.ts condition)',
      },
    },
    loadoutG: [
      {
        label: 'clean, half fuel',
        selection: {},
        fuelFraction: 0.5,
        positiveG: 7.33,
        toleranceG: 0.35,
        reference: {
          basis: 'published',
          source: '+7.33 g symmetric at the 14 100 kg (31 000 lb) air-to-surface design gross weight',
          conditions: 'Gross mass 13 816 kg is below the design weight, so the full +7.33 g applies',
        },
      },
      {
        label: '6 x Mk-82, half fuel',
        selection: A10C_SIX_BOMBS,
        fuelFraction: 0.5,
        positiveG: 6.81,
        toleranceG: 0.35,
        reference: {
          basis: 'derived',
          source: 'Constant structural load (n x W = 7.33 x 14 100): 103 353 kg g divided by gross mass',
          conditions: 'Gross mass 15 178 kg. The manual\'s own intermediate weights are not available; the rule is an approximation',
        },
      },
      {
        label: '9 x Mk-82 + 2 x AIM-9X, full fuel',
        selection: A10C_NINE_BOMBS_TWO_AIM9,
        fuelFraction: 1,
        positiveG: 5.55,
        toleranceG: 0.35,
        reference: {
          basis: 'derived',
          source: 'Constant structural load (n x W = 7.33 x 14 100)',
          conditions: 'Gross mass about 18 620 kg. Same approximation as above',
        },
      },
    ],
  }),
  // The airliner shares the attackers' subsonic checks at its own speeds.
  b738: attacker('b738', {
    aircraftClass: 'AIRLINER',
    vmaxMachAt11km: 0.82,
    vmaxToleranceMach: 0.05,
    gPlacardCheckKts: 320,
    seaLevelDash: { minMach: 0.60, maxMach: 0.85 },
    references: {
      seaLevelDash: {
        basis: 'estimate',
        source: 'Airliners are limited by placard (340 kt), not thrust, at sea level, so no published figure exists',
        conditions: 'Trimmed 1 g, half fuel, clean, full throttle, ISA sea level',
      },
      sustainedTurn: {
        basis: 'derived',
        source: 'Turn rate at the 2.5 g transport limit over the speeds the wing can make it',
        conditions: '55 deg bank, 65 percent stick, 150 m/s true, 10 000 ft',
      },
    },
    stall: {
      minKts: 115,
      maxKts: 150,
      reference: {
        basis: 'estimate',
        source: 'Clean stall worked out from wing area and a clean CL max near 1.45',
        conditions: '1 g, flaps up, sea level, clean, half fuel',
      },
    },
    climb: {
      altM: 0,
      minFpm: 3000,
      maxFpm: 7000,
      reference: {
        basis: 'estimate',
        source: 'Light 737-800s are seen climbing at 4 000 ft/min and more after takeoff',
        conditions: 'Best-rate speed, full throttle, 1 g, sea level, clean, half fuel',
      },
    },
    roll: {
      minSec: 2,
      maxSec: 5,
      reference: {
        basis: 'estimate',
        source: 'No published roll rate; must be clearly slower than every combat jet',
        conditions: 'Full lateral stick from wings level to 90 deg bank at 180 m/s true, 10 000 ft (handling.ts condition)',
      },
    },
    loadoutG: [],
  }),
} satisfies Record<AircraftId, EnvelopeDescriptor>

export const ENVELOPES: Readonly<Record<string, EnvelopeDescriptor>> = Object.freeze(TABLE)

/** The envelope descriptor for an aircraft id. Throws an Error naming the id when it has none. */
export function getEnvelope(id: string): EnvelopeDescriptor {
  if (!Object.hasOwn(ENVELOPES, id)) {
    throw new Error(`No envelope descriptor for aircraft id '${id}'`)
  }
  return ENVELOPES[id]!
}
