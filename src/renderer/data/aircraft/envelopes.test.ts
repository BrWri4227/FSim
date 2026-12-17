/**
 * Legacy parity for the envelope descriptors.
 *
 * LEGACY is a frozen copy of the per-aircraft constants that
 * PerformanceEnvelope.test.ts and TurnRateRegression.test.ts (and the turn
 * table in turnPerformance.ts) held before the descriptors existed. Every
 * descriptor field must equal it exactly (`toBe`, no re-derived floats), so
 * loosening a guard band means editing this file, which shows up in review.
 *
 * The A-10C is the attacker class and has no legacy constants: its values are
 * pinned in the second describe block below by the same rule.
 */
import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER } from './catalog'
import { ENVELOPES, getEnvelope } from './envelopes'
import { sustainedTurnRateRefDegS } from './turnPerformance'

const LEGACY = Object.freeze({
  /** PerformanceEnvelope.test.ts PUBLISHED_VMAX_HIGH. */
  vmaxMachAt11km: Object.freeze<Record<string, number>>({
    f22: 2.25, f35a: 1.6, f16c: 2.05, f15c: 2.5, fa18c: 1.8,
    fa18e: 1.6, mig29: 2.25, su57: 2.0, su27: 2.35, su35: 2.25,
  }),
  /** PerformanceEnvelope.test.ts SUPERCRUISERS. */
  supercruisers: Object.freeze(['f22', 'su57']),
  vmaxToleranceMach: 0.15,
  seaLevelDashMinMach: 0.95,
  seaLevelDashMaxMach: 1.3,
  supercruiseMinMach: 1.15,
  subsonicMilCeilingMach: 1.3,
  gPlacardCheckKts: 550,
  /** TurnRateRegression.test.ts start condition and relaxation factors. */
  turnTasMS: 206,
  turnAltM: 3048,
  turnBankDeg: 55,
  turnMinRefFactor: 0.35,
  turnMaxRefFactor: 1.20,
  /** turnPerformance.ts SUSTAINED_TURN_RATE_DEG_S. */
  turnBandDegS: Object.freeze<Record<string, { min: number; max: number }>>({
    f22: { min: 18, max: 28 },
    f35a: { min: 14, max: 22 },
    f16c: { min: 16, max: 26 },
    f15c: { min: 14, max: 24 },
    fa18c: { min: 12, max: 21 },
    fa18e: { min: 12, max: 20 },
    mig29: { min: 17, max: 27 },
    su57: { min: 17, max: 28 },
    su27: { min: 16, max: 26 },
    su35: { min: 16, max: 27 },
  }),
})

const FIGHTERS = AIRCRAFT_ROSTER.filter(spec => getEnvelope(spec.id).aircraftClass === 'FIGHTER')

describe('envelope descriptors match the legacy test constants', () => {
  it('has exactly one descriptor per roster aircraft, in roster order', () => {
    expect(Object.keys(ENVELOPES)).toEqual(AIRCRAFT_ROSTER.map(spec => spec.id))
  })

  it('classes every roster aircraft but the A-10C as a fighter', () => {
    expect(AIRCRAFT_ROSTER.filter(spec => !FIGHTERS.includes(spec)).map(spec => spec.id)).toEqual(['a10c'])
  })

  for (const spec of FIGHTERS) {
    it(`${spec.id}: every descriptor field equals the legacy value`, () => {
      const env = getEnvelope(spec.id)
      expect(env.aircraftClass).toBe('FIGHTER')
      expect(env.sustainedTurn.pitchInput).toBeUndefined()
      expect(env.sustainedTurn.rollInput).toBeUndefined()
      expect(env.vmaxMachAt11km).toBe(LEGACY.vmaxMachAt11km[spec.id])
      expect(env.vmaxToleranceMach).toBe(LEGACY.vmaxToleranceMach)
      expect(env.seaLevelDash.minMach).toBe(LEGACY.seaLevelDashMinMach)
      expect(env.seaLevelDash.maxMach).toBe(LEGACY.seaLevelDashMaxMach)
      expect(env.supercruise).toBe(LEGACY.supercruisers.includes(spec.id))
      expect(env.supercruiseMinMach).toBe(LEGACY.supercruiseMinMach)
      expect(env.subsonicMilCeilingMach).toBe(LEGACY.subsonicMilCeilingMach)
      expect(env.afterburner).toBe(true)
      expect(env.gPlacardCheckKts).toBe(LEGACY.gPlacardCheckKts)

      const turn = env.sustainedTurn
      expect(turn.tasMS).toBe(LEGACY.turnTasMS)
      expect(turn.altM).toBe(LEGACY.turnAltM)
      expect(turn.bankDeg).toBe(LEGACY.turnBankDeg)
      expect(turn.minRefFactor).toBe(LEGACY.turnMinRefFactor)
      expect(turn.maxRefFactor).toBe(LEGACY.turnMaxRefFactor)
      expect(turn.minDegS).toBe(LEGACY.turnBandDegS[spec.id]!.min)
      expect(turn.maxDegS).toBe(LEGACY.turnBandDegS[spec.id]!.max)
    })

    it(`${spec.id}: turn band comes from the turnPerformance table`, () => {
      const ref = sustainedTurnRateRefDegS(spec.id)
      expect(ref).toBeDefined()
      expect(getEnvelope(spec.id).sustainedTurn.minDegS).toBe(ref!.min)
      expect(getEnvelope(spec.id).sustainedTurn.maxDegS).toBe(ref!.max)
    })
  }
})

describe('A-10C envelope descriptor', () => {
  const env = getEnvelope('a10c')

  it('is the attacker class: no afterburner, no supercruise, no Vmax-at-altitude check', () => {
    expect(env.aircraftClass).toBe('ATTACKER')
    expect(env.afterburner).toBe(false)
    expect(env.supercruise).toBe(false)
    expect(env.vmaxMachAt11km).toBeNull()
  })

  it('pins the published level-speed anchor and its own G-check and turn conditions', () => {
    // 381 kn (Mach 0.575) clean at sea level; the band is +/-0.075 M around it.
    expect(env.seaLevelDash).toEqual({ minMach: 0.50, maxMach: 0.65 })
    expect(env.vmaxToleranceMach).toBe(0.075)
    expect(env.gPlacardCheckKts).toBe(400)
    const turn = env.sustainedTurn
    expect([turn.tasMS, turn.altM, turn.bankDeg, turn.pitchInput, turn.rollInput]).toEqual([150, 3048, 55, 0.65, 0])
    expect([turn.minDegS, turn.maxDegS]).toEqual([10, 18])
  })
})

describe('envelope descriptor helpers', () => {
  it('getEnvelope throws an error naming an unknown id', () => {
    expect(() => getEnvelope('nope')).toThrow(/nope/)
    expect(() => getEnvelope('toString')).toThrow(/toString/)
  })

  it('descriptors are frozen', () => {
    const env = getEnvelope('f22')
    expect(Object.isFrozen(ENVELOPES)).toBe(true)
    expect(Object.isFrozen(env)).toBe(true)
    expect(Object.isFrozen(env.seaLevelDash)).toBe(true)
    expect(Object.isFrozen(env.sustainedTurn)).toBe(true)
  })
})
