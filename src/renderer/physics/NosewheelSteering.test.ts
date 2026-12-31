import { describe, expect, it } from 'vitest'
import { nosewheelSteering, stepSteering } from './NosewheelSteering'

describe('nosewheel steering', () => {
  it.each([30, 60, 120])('slews through centre and self-centres at %i Hz', hz => {
    let travel = 0
    for (let i = 0; i < hz / 2; i++) travel = stepSteering(travel, 1, 1 / hz)
    expect(travel).toBeCloseTo(0.9)
    travel = stepSteering(travel, -1, 1 / hz)
    expect(travel).toBeGreaterThan(0)
    for (let i = 0; i < hz / 2; i++) travel = stepSteering(travel, 0, 1 / hz)
    expect(travel).toBe(0)
  })

  it('preserves fine pedal control at runway speed and reduces authority with grip', () => {
    const full = nosewheelSteering(1, 50, 4.5).yawRate
    const quarter = nosewheelSteering(stepSteering(0, 0.25, 1), 50, 4.5).yawRate
    expect(quarter).toBeGreaterThan(0)
    expect(quarter).toBeLessThan(full / 4)
    expect(nosewheelSteering(1, 50, 4.5, 0.7).yawRate).toBeCloseTo(full * 0.7)
  })

  it('turns toward the pedal and not at all when stopped', () => {
    expect(nosewheelSteering(1, 5, 4.5).yawRate).toBeGreaterThan(0)
    expect(nosewheelSteering(-1, 5, 4.5).yawRate).toBeLessThan(0)
    expect(nosewheelSteering(1, 0, 4.5).yawRate).toBe(0)
  })

  it('reverses with the direction of travel', () => {
    expect(nosewheelSteering(1, -2, 4.5).yawRate).toBeLessThan(0)
  })

  it('is limited by tyre grip at speed', () => {
    // 70 m/s: 3 m/s² sideways allows ~2.5°/s, whatever the wheel angle.
    const r = nosewheelSteering(1, 70, 4.5).yawRate
    expect(r * 70).toBeCloseTo(3, 5)
  })
})
