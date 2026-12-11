import { describe, expect, it } from 'vitest'
import { nosewheelYawRate } from './NosewheelSteering'

describe('nosewheel steering', () => {
  it('turns toward the pedal and not at all when stopped', () => {
    expect(nosewheelYawRate(1, 5, 4.5)).toBeGreaterThan(0)
    expect(nosewheelYawRate(-1, 5, 4.5)).toBeLessThan(0)
    expect(nosewheelYawRate(1, 0, 4.5)).toBe(0)
  })

  it('reverses with the direction of travel', () => {
    expect(nosewheelYawRate(1, -2, 4.5)).toBeLessThan(0)
  })

  it('is limited by tyre grip at speed', () => {
    // 70 m/s: 3 m/s² sideways allows ~2.5°/s, whatever the wheel angle.
    const r = nosewheelYawRate(1, 70, 4.5)
    expect(r * 70).toBeCloseTo(3, 5)
  })
})
