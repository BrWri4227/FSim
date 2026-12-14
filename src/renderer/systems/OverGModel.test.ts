import { describe, it, expect } from 'vitest'
import { getAircraftById } from '../data/aircraft/catalog'
import { defaultDamageState } from '../types/damage'
import {
  applyOverG, createOverGMemory, heldPullOverrideFraction, overGDamageRate, overrideGLimits, OVERRIDE_G_FACTOR,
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

  it('charges more the further over placard, quadratically', () => {
    const half = overGDamageRate(spec.maxGPositive * (1 + (OVERRIDE_G_FACTOR - 1) / 2), spec)
    const full = overGDamageRate(spec.maxGPositive * OVERRIDE_G_FACTOR, spec)
    expect(full).toBeGreaterThan(half * 3)
  })

  it('a 4 s hold at the override ceiling dents the wings without breaking them', () => {
    const dmg = hold(spec.maxGPositive * OVERRIDE_G_FACTOR, 4)
    expect(dmg.zones.WING_LEFT).toBeGreaterThan(0.1)
    expect(dmg.zones.WING_LEFT).toBeLessThan(0.3)
    expect(dmg.zones.FUSELAGE).toBeLessThan(dmg.zones.WING_LEFT)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('negative over-G counts too', () => {
    expect(hold(spec.maxGNegative * OVERRIDE_G_FACTOR, 4).zones.WING_LEFT).toBeGreaterThan(0.05)
  })

  it('a brief spike past ultimate load is smoothed away; a sustained one breaks the jet', () => {
    const dmg = defaultDamageState()
    const mem = createOverGMemory()
    for (let t = 0; t < 2; t += 1 / 60) applyOverG(dmg, spec.maxGPositive, spec, mem, 1 / 60)
    for (let i = 0; i < 3; i++) applyOverG(dmg, spec.maxGPositive * 2, spec, mem, 1 / 60)
    expect(dmg.structuralFailure).toBe(false)
    expect(hold(spec.maxGPositive * 1.6, 1.5).structuralFailure).toBe(true)
  })

  it('invincible absorbs it', () => {
    const dmg = hold(spec.maxGPositive * 1.6, 3, true)
    expect(dmg.zones.WING_LEFT).toBe(0)
    expect(dmg.structuralFailure).toBe(false)
  })

  it('the override feeds in over a held pull', () => {
    expect(heldPullOverrideFraction(0.2)).toBe(0)
    expect(heldPullOverrideFraction(1)).toBeGreaterThan(0)
    expect(heldPullOverrideFraction(1)).toBeLessThan(1)
    expect(heldPullOverrideFraction(5)).toBe(1)
    expect(overrideGLimits(spec, 0).pos).toBe(spec.maxGPositive)
    expect(overrideGLimits(spec, 1).pos).toBeCloseTo(spec.maxGPositive * OVERRIDE_G_FACTOR)
  })
})
