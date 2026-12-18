import { describe, it, expect } from 'vitest'
import { getAircraftById } from '../data/aircraft/catalog'
import { defaultDamageState } from '../types/damage'
import {
  applyOverG, createOverGMemory, heldPullOverrideFraction, overGDamageRate, overGExcess, overrideGLimits,
  positiveGLimit, OVERRIDE_G_FACTOR,
} from './OverGModel'

const spec = getAircraftById('f16c')!

function hold(g: number, seconds: number, invincible = false) {
  const dmg = defaultDamageState()
  const mem = createOverGMemory()
  for (let t = 0; t < seconds; t += 1 / 60) applyOverG(dmg, g, spec, mem, 1 / 60, invincible)
  return dmg
}

describe('over-G model', () => {
  it('does nothing at or just past placard', () => {
    expect(overGDamageRate(spec.maxGPositive, spec)).toBe(0)
    expect(overGDamageRate(spec.maxGPositive * 1.04, spec)).toBe(0)
    expect(hold(spec.maxGPositive * 1.04, 30).zones.WING_LEFT).toBe(0)
  })

  it('charges steeply more the further over placard', () => {
    const half = overGDamageRate(spec.maxGPositive * (1 + (OVERRIDE_G_FACTOR - 1) / 2), spec)
    const full = overGDamageRate(spec.maxGPositive * OVERRIDE_G_FACTOR, spec)
    expect(full).toBeGreaterThan(half * 3)
  })

  it('a 4 s hold at ×1.33 dents the wings without breaking them', () => {
    const dmg = hold(spec.maxGPositive * OVERRIDE_G_FACTOR, 4)
    expect(dmg.zones.WING_LEFT).toBeGreaterThan(0.1)
    expect(dmg.zones.WING_LEFT).toBeLessThan(0.3)
    expect(dmg.zones.FUSELAGE).toBeLessThan(dmg.zones.WING_LEFT)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('a 3 s full-deflection hold (~×1.8) badly damages the wings but leaves the jet flying', () => {
    const dmg = hold(spec.maxGPositive * 1.8, 3)
    expect(dmg.zones.WING_LEFT).toBeGreaterThan(0.3)
    expect(dmg.zones.WING_LEFT).toBeLessThan(0.7)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('negative over-G counts too', () => {
    expect(hold(spec.maxGNegative * OVERRIDE_G_FACTOR, 4).zones.WING_LEFT).toBeGreaterThan(0.05)
  })

  it('a brief spike past ultimate load is smoothed away; a sustained one breaks a wing off', () => {
    const dmg = defaultDamageState()
    const mem = createOverGMemory()
    for (let t = 0; t < 2; t += 1 / 60) applyOverG(dmg, spec.maxGPositive, spec, mem, 1 / 60)
    for (let i = 0; i < 3; i++) applyOverG(dmg, spec.maxGPositive * 2, spec, mem, 1 / 60)
    expect(dmg.structuralFailure).toBe(false)
    expect(dmg.wingLeftLost || dmg.wingRightLost).toBe(false)
    expect(hold(spec.maxGPositive * 1.8, 3).wingLeftLost).toBe(false)
    const broken = hold(spec.maxGPositive * 2.2, 1.5)
    // One wing, not the jet: the pilot is left flying what remains.
    expect(broken.wingLeftLost !== broken.wingRightLost).toBe(true)
    expect(broken.structuralFailure).toBe(false)
  })

  it('the wing carrying more load goes first: rolling right loads the rising left wing', () => {
    const dmg = defaultDamageState()
    const mem = createOverGMemory()
    for (let t = 0; t < 1.5; t += 1 / 60) applyOverG(dmg, spec.maxGPositive * 2.2, spec, mem, 1 / 60, false, 1.5)
    expect(dmg.wingLeftLost).toBe(true)
    expect(dmg.wingRightLost).toBe(false)
  })

  it('an already damaged wing is the weaker one', () => {
    const dmg = defaultDamageState()
    dmg.zones.WING_RIGHT = 0.5
    const mem = createOverGMemory()
    for (let t = 0; t < 1.5; t += 1 / 60) applyOverG(dmg, spec.maxGPositive * 2.2, spec, mem, 1 / 60)
    expect(dmg.wingRightLost).toBe(true)
    expect(dmg.wingLeftLost).toBe(false)
  })

  it('fatigue never takes both wings on the same tick', () => {
    const dmg = defaultDamageState()
    dmg.zones.WING_LEFT = 0.999
    dmg.zones.WING_RIGHT = 0.999
    const mem = createOverGMemory()
    mem.loadG = spec.maxGPositive * 1.9
    applyOverG(dmg, spec.maxGPositive * 1.9, spec, mem, 1 / 60)
    expect(dmg.wingLeftLost !== dmg.wingRightLost).toBe(true)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('invincible absorbs it', () => {
    const dmg = hold(spec.maxGPositive * 2.2, 3, true)
    expect(dmg.zones.WING_LEFT).toBe(0)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('the override feeds in over a held pull', () => {
    expect(heldPullOverrideFraction(0.2)).toBe(0)
    expect(heldPullOverrideFraction(1)).toBeGreaterThan(0)
    expect(heldPullOverrideFraction(1)).toBeLessThan(0.25)
    expect(heldPullOverrideFraction(5)).toBe(1)
    expect(overrideGLimits(spec, 0).pos).toBe(spec.maxGPositive)
    expect(overrideGLimits(spec, 0.5).pos).toBeCloseTo(spec.maxGPositive * 1.5)
    expect(overrideGLimits(spec, 1).pos).toBe(Infinity)
  })
})

describe('load-factor limit by gross mass', () => {
  const a10 = getAircraftById('a10c')!

  it('is the fixed placard for an aircraft with no table, at any weight', () => {
    expect(positiveGLimit(spec, undefined)).toBe(spec.maxGPositive)
    expect(positiveGLimit(spec, 4000)).toBe(spec.maxGPositive)
    expect(positiveGLimit(spec, 40000)).toBe(spec.maxGPositive)
    expect(overGExcess(spec.maxGPositive * 1.1, spec, 30000)).toBeCloseTo(0.1)
  })

  it('holds the design limit up to the design weight and falls steadily past it', () => {
    expect(positiveGLimit(a10, 10000)).toBe(a10.maxGPositive)
    expect(positiveGLimit(a10, 14100)).toBe(a10.maxGPositive)
    const heavier = [15000, 17000, 20000, 23000].map(kg => positiveGLimit(a10, kg))
    for (let i = 1; i < heavier.length; i++) expect(heavier[i]!).toBeLessThan(heavier[i - 1]!)
    expect(heavier[0]!).toBeLessThan(a10.maxGPositive)
    // Interpolates between breakpoints rather than stepping.
    const mid = positiveGLimit(a10, 17000)
    expect(mid).toBeLessThan(positiveGLimit(a10, 16000))
    expect(mid).toBeGreaterThan(positiveGLimit(a10, 18000))
    // And is held at the last breakpoint beyond maximum takeoff weight.
    expect(positiveGLimit(a10, 30000)).toBe(positiveGLimit(a10, 23000))
  })

  it('charges over-G damage against the limit for the weight actually flown', () => {
    const g = 6.5
    expect(overGExcess(g, a10, 14000)).toBe(0)
    expect(overGExcess(g, a10, 20000)).toBeGreaterThan(0.2)
    expect(overGDamageRate(g, a10, 14000)).toBe(0)
    expect(overGDamageRate(g, a10, 20000)).toBeGreaterThan(0)
    // The limiter override opens from the loaded limit, not the light one.
    expect(overrideGLimits(a10, 0, 20000).pos).toBeCloseTo(positiveGLimit(a10, 20000))
    expect(overrideGLimits(a10, 0.5, 20000).pos).toBeCloseTo(positiveGLimit(a10, 20000) * 1.5)
  })
})
