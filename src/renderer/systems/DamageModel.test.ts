import { describe, expect, it } from 'vitest'
import { applyHit, computeFlightPenalties, updateDamage, WING_LIFT_SHARE } from './DamageModel'
import { defaultDamageState } from '../types/damage'
import type { DamageZone } from '../types/damage'
import { Aircraft } from '../entities/Aircraft'

describe('DamageModel.applyHit', () => {
  it('accumulates zone damage and clamps to 1', () => {
    const dmg = defaultDamageState()
    expect(applyHit(dmg, 'FUSELAGE', 0.3)).toBe(false)
    expect(dmg.zones.FUSELAGE).toBeCloseTo(0.3)
    applyHit(dmg, 'FUSELAGE', 0.9)
    expect(dmg.zones.FUSELAGE).toBe(1)
  })

  it('ignores hits when invincible', () => {
    const dmg = defaultDamageState()
    expect(applyHit(dmg, 'ENGINE', 1, true)).toBe(false)
    expect(dmg.zones.ENGINE).toBe(0)
    expect(dmg.engineFailed).toBe(false)
  })

  it('sets onFire when engine damage exceeds 0.65', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'ENGINE', 0.66)
    expect(dmg.onFire).toBe(true)
    expect(dmg.engineFailed).toBe(false)
  })

  it('sets engineFailed when engine damage exceeds 0.85', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'ENGINE', 0.86)
    expect(dmg.engineFailed).toBe(true)
  })

  it('a shot-out engine is an engine out, not a kill', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'ENGINE', 0.5)
    expect(applyHit(dmg, 'ENGINE', 0.5)).toBe(false)
    expect(dmg.zones.ENGINE).toBe(1)
    expect(dmg.engineFailed).toBe(true)
    expect(dmg.onFire).toBe(true)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('a single engine-bay blast still carries into the fuselage and kills', () => {
    // Dead-centre missile from below: severity 1.15 on ENGINE, plus fragments.
    const dmg = defaultDamageState(2)
    applyHit(dmg, 'ENGINE', 1.15, false, 0)
    applyHit(dmg, 'FUSELAGE', 0.15)
    expect(dmg.structuralFailure).toBe(true)
  })

  it('one wing gone is not a kill', () => {
    const dmg = defaultDamageState()
    expect(applyHit(dmg, 'WING_LEFT', 1.0)).toBe(false)
    expect(dmg.wingLeftLost).toBe(true)
    expect(dmg.wingRightLost).toBe(false)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('the fins shot away are lost, not a kill', () => {
    const dmg = defaultDamageState()
    expect(applyHit(dmg, 'TAIL', 1.0)).toBe(false)
    expect(dmg.tailLost).toBe(true)
  })

  it('marks destroyed when both wings are lost', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'WING_LEFT', 1.0)
    expect(applyHit(dmg, 'WING_RIGHT', 1.0)).toBe(true)
  })

  it('a dead-centre missile hit (lethality 1.0) destroys in one shot', () => {
    // MissileSystem severity formula: lethality^2 * 1.15, clamped to 1.0 by applyHit.
    const dmg = defaultDamageState()
    const lethality = 1.0
    const severity = lethality * lethality * 1.15
    expect(applyHit(dmg, 'FUSELAGE', severity)).toBe(true)
    expect(dmg.zones.FUSELAGE).toBe(1)
  })
})

describe('DamageModel twin engines', () => {
  it('a hit on one engine leaves the other running', () => {
    const dmg = defaultDamageState(2)
    applyHit(dmg, 'ENGINE', 0.86, false, 0)
    expect(dmg.engines[0]!.failed).toBe(true)
    expect(dmg.engines[1]!.failed).toBe(false)
    expect(dmg.engineFailed).toBe(false)
    expect(dmg.zones.ENGINE).toBeCloseTo(0.86)
  })

  it('a dead engine winds down over a couple of seconds and leaves asymmetric thrust', () => {
    const dmg = defaultDamageState(2)
    applyHit(dmg, 'ENGINE', 0.86, false, 0)
    const now = computeFlightPenalties(dmg, 0.7)
    expect(now.thrustMultiplier).toBeGreaterThan(0.9)
    for (let i = 0; i < 10 * 60; i++) updateDamage(dmg, 1 / 60)
    const later = computeFlightPenalties(dmg, 0.7)
    expect(later.thrustMultiplier).toBeCloseTo(0.5, 2)
    // Right engine still pulling: nose yaws left, toward the dead engine.
    expect(later.thrustYawArmM).toBeCloseTo(-0.35, 2)
  })

  it('no asymmetric yaw on a single-engine jet', () => {
    const dmg = defaultDamageState(1)
    applyHit(dmg, 'ENGINE', 0.5)
    expect(computeFlightPenalties(dmg, 0.7).thrustYawArmM).toBe(0)
  })

  it('an engine fire burns its engine out, then goes out, scorching the fuselage', () => {
    const dmg = defaultDamageState(2)
    applyHit(dmg, 'ENGINE', 0.7, false, 1)
    expect(dmg.engines[1]!.onFire).toBe(true)
    expect(dmg.engines[1]!.failed).toBe(false)
    let t = 0
    while (dmg.engines[1]!.onFire && t < 60) { updateDamage(dmg, 1 / 60); t += 1 / 60 }
    expect(dmg.engines[1]!.failed).toBe(true)
    expect(dmg.engines[1]!.onFire).toBe(false)
    expect(t).toBeGreaterThan(8)
    expect(t).toBeLessThan(20)
    expect(dmg.zones.FUSELAGE).toBeGreaterThan(0.03)
    expect(dmg.structuralFailure).toBe(false)
    expect(dmg.engines[0]!.failed).toBe(false)
  })

  it('a fire on an already battered fuselage can still finish the jet', () => {
    const dmg = defaultDamageState(2)
    applyHit(dmg, 'FUSELAGE', 0.8)
    applyHit(dmg, 'ENGINE', 0.7, false, 0)
    for (let i = 0; i < 20 * 60 && !dmg.structuralFailure; i++) updateDamage(dmg, 1 / 60)
    expect(dmg.structuralFailure).toBe(true)
  })
})

describe('DamageModel.computeFlightPenalties', () => {
  it('a lost wing takes its share of lift and rolls the jet toward the stump', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'WING_LEFT', 1)
    const p = computeFlightPenalties(dmg)
    expect(p.liftMultiplier).toBeCloseTo(1 - WING_LIFT_SHARE / 2)
    expect(p.asymmetricLiftCl).toBeLessThan(0)          // rolls left
    expect(p.rollDampingMultiplier).toBeCloseTo(0.5)
    const right = defaultDamageState()
    applyHit(right, 'WING_RIGHT', 1)
    expect(computeFlightPenalties(right).asymmetricLiftCl).toBeCloseTo(-p.asymmetricLiftCl!)
  })

  it('an intact jet has no lost-part penalties', () => {
    const p = computeFlightPenalties(defaultDamageState(2), 0.7)
    expect(p.liftMultiplier).toBe(1)
    expect(p.asymmetricLiftCl).toBeCloseTo(0, 10)
    expect(p.thrustYawArmM).toBe(0)
    expect(p.yawAuthorityMultiplier).toBe(1)
    expect(p.directionalStabilityMultiplier).toBe(1)
  })

  it('losing the fins takes the weathercock stability and the rudder', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'TAIL', 1)
    const p = computeFlightPenalties(dmg)
    expect(p.directionalStabilityMultiplier).toBeLessThan(0.3)
    expect(p.yawAuthorityMultiplier).toBeLessThan(0.2)
  })

  it('zeroes thrust when engineFailed is set', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'ENGINE', 0.86)
    const p = computeFlightPenalties(dmg)
    expect(p.thrustMultiplier).toBe(0)
  })

  it('reduces thrust proportionally to engine damage before failure', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'ENGINE', 0.5)
    const p = computeFlightPenalties(dmg)
    expect(p.thrustMultiplier).toBeCloseTo(0.575, 2)
    expect(p.thrustMultiplier).toBeGreaterThan(0)
  })

  it('adds asymmetric drag from unequal wing damage', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'WING_LEFT', 0.8)
    applyHit(dmg, 'WING_RIGHT', 0.2)
    const p = computeFlightPenalties(dmg)
    expect(p.asymmetricDragCD).toBeCloseTo(0.036, 3)
  })

  it('has zero asymmetric drag when wings are equally damaged', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'WING_LEFT', 0.5)
    applyHit(dmg, 'WING_RIGHT', 0.5)
    expect(computeFlightPenalties(dmg).asymmetricDragCD).toBe(0)
  })

  it('increases fuel leak when engine is damaged', () => {
    const dmg = defaultDamageState()
    applyHit(dmg, 'ENGINE', 0.4)
    expect(computeFlightPenalties(dmg).fuelLeakMultiplier).toBeGreaterThan(1)
  })
})

/**
 * `applyIncomingHit` is exercised against a minimal target rather than a real
 * `Aircraft`. The constructor builds canvas-backed thruster textures and so
 * needs a DOM, and the method itself touches only `damage`, `state.invincible`
 * and `onHitTaken` — the call below runs the real implementation.
 */
type HitTarget = Pick<Aircraft, 'damage' | 'onHitTaken'> & { state: { invincible: boolean } }

function mkTarget(invincible = false): HitTarget {
  // dropStoresFromLostWings is the real method's only other dependency: a
  // target with no stores has nothing to drop.
  return { damage: defaultDamageState(), state: { invincible }, onHitTaken: null, dropStoresFromLostWings: () => {} } as HitTarget
}

function applyIncomingHit(t: HitTarget, zone: DamageZone, severity: number, notify?: boolean): boolean {
  return Aircraft.prototype.applyIncomingHit.call(
    t as unknown as Aircraft,
    zone,
    severity,
    notify ?? true,
  )
}

describe('Aircraft.applyIncomingHit', () => {
  it('applies the damage and reports it to the observer', () => {
    const t = mkTarget()
    const seen: Array<[DamageZone, number]> = []
    t.onHitTaken = (zone, severity) => { seen.push([zone, severity]) }

    expect(applyIncomingHit(t, 'WING_LEFT', 0.4)).toBe(false)
    expect(t.damage.zones.WING_LEFT).toBeCloseTo(0.4)
    expect(seen).toEqual([['WING_LEFT', 0.4]])
  })

  it('returns true when the hit destroys the aircraft', () => {
    const t = mkTarget()
    expect(applyIncomingHit(t, 'FUSELAGE', 1.0)).toBe(true)
    expect(t.damage.structuralFailure).toBe(true)
  })

  it('reports nothing while invincible, and applies nothing either', () => {
    const t = mkTarget(true)
    let calls = 0
    t.onHitTaken = () => { calls++ }

    expect(applyIncomingHit(t, 'ENGINE', 1.0)).toBe(false)
    expect(t.damage.zones.ENGINE).toBe(0)
    expect(calls).toBe(0)
  })

  it('stays silent when notify is false but still applies the damage', () => {
    // Secondary fragmentation zones of a single detonation are one event to the
    // pilot, so only the primary zone raises feedback.
    const t = mkTarget()
    let calls = 0
    t.onHitTaken = () => { calls++ }

    applyIncomingHit(t, 'FUSELAGE', 0.3, false)
    expect(t.damage.zones.FUSELAGE).toBeCloseTo(0.3)
    expect(calls).toBe(0)
  })

  it('works with no observer attached', () => {
    const t = mkTarget()
    expect(() => applyIncomingHit(t, 'TAIL', 0.5)).not.toThrow()
    expect(t.damage.zones.TAIL).toBeCloseTo(0.5)
  })
})

it('reduces hydraulic control authority on an otherwise flyable airframe', () => {
  const damage = defaultDamageState()
  expect(applyHit(damage, 'FUSELAGE', 0.6)).toBe(false)
  const penalties = computeFlightPenalties(damage)
  expect(penalties.rollAuthorityMultiplier).toBeLessThan(1)
  expect(penalties.pitchAuthorityMultiplier).toBeLessThan(1)
  expect(penalties.yawAuthorityMultiplier).toBeLessThan(1)
  expect(penalties.thrustMultiplier).toBe(1)
})
