import { describe, it, expect } from 'vitest'
import {
  terrainGradient,
  terrainImpactSpeedMS,
  isLethalGroundContact,
  BELLY_MAX_GROUND_SPEED_MS,
} from './GroundImpact'

describe('terrainImpactSpeedMS', () => {
  it('equals the sink rate on flat ground, so landing grading is unchanged', () => {
    expect(terrainImpactSpeedMS([80, 0, 3.2], 0, 0)).toBeCloseTo(3.2)
  })

  it('is zero when climbing away from flat ground', () => {
    expect(terrainImpactSpeedMS([80, 0, -5], 0, 0)).toBe(0)
  })

  it('turns level forward speed into impact speed on a rising slope', () => {
    // Level at 250 m/s north into a 20° up-slope.
    const slope = Math.tan(20 * Math.PI / 180)
    const v = terrainImpactSpeedMS([250, 0, 0], slope, 0)
    expect(v).toBeCloseTo(250 * Math.sin(20 * Math.PI / 180), 1)
  })

  it('ignores a slope that falls away in the direction of travel', () => {
    expect(terrainImpactSpeedMS([250, 0, 0], -0.3, 0)).toBe(0)
  })
})

describe('terrainGradient', () => {
  it('recovers the slope of a plane', () => {
    const g = terrainGradient((n, e) => 0.2 * n - 0.1 * e + 40, 1000, -500)
    expect(g.dhdN).toBeCloseTo(0.2)
    expect(g.dhdE).toBeCloseTo(-0.1)
  })
})

describe('isLethalGroundContact', () => {
  const base = { impactSpeedMS: 0, groundSpeedMS: 70, rollDeg: 0, gearOk: true }

  it('survives a normal gear-down landing roll', () => {
    expect(isLethalGroundContact({ ...base, impactSpeedMS: 2.5 })).toBe(false)
  })

  it('survives a hard landing that only collapses the gear', () => {
    expect(isLethalGroundContact({ ...base, impactSpeedMS: 7 })).toBe(false)
  })

  it('destroys the airframe flying level into a hillside', () => {
    const slope = Math.tan(15 * Math.PI / 180)
    const impact = terrainImpactSpeedMS([250, 0, 0], slope, 0)
    expect(isLethalGroundContact({ ...base, gearOk: false, groundSpeedMS: 250, impactSpeedMS: impact })).toBe(true)
  })

  it('destroys a fast gear-up contact even with no sink', () => {
    expect(isLethalGroundContact({ ...base, gearOk: false, groundSpeedMS: BELLY_MAX_GROUND_SPEED_MS + 1 })).toBe(true)
  })

  it('allows a slow, shallow belly landing', () => {
    expect(isLethalGroundContact({ ...base, gearOk: false, groundSpeedMS: 70, impactSpeedMS: 2 })).toBe(false)
  })

  it('treats a high-bank contact at speed as a wingtip strike', () => {
    expect(isLethalGroundContact({ ...base, rollDeg: -75 })).toBe(true)
    expect(isLethalGroundContact({ ...base, rollDeg: -75, groundSpeedMS: 5 })).toBe(false)
  })
})
