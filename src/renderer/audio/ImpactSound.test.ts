import { describe, expect, it } from 'vitest'
import { impactSoundParams, MAX_IMPACT_DELAY_SEC, panFor, SOUND_SPEED_MPS } from './ImpactSound'

describe('impact sound over distance', () => {
  it('arrives after the flash at the speed of sound, out to the cap', () => {
    expect(impactSoundParams(1000)!.delaySec).toBeCloseTo(1000 / SOUND_SPEED_MPS)
    expect(impactSoundParams(2500, 'bomb')!.delaySec).toBeCloseTo(2500 / SOUND_SPEED_MPS)
    expect(impactSoundParams(7000, 'bomb')!.delaySec).toBe(MAX_IMPACT_DELAY_SEC)
  })

  it('gets quieter and duller with distance', () => {
    const near = impactSoundParams(200)!, far = impactSoundParams(3000)!
    expect(far.gain).toBeLessThan(near.gain)
    expect(far.lowpassHz).toBeLessThan(near.lowpassHz)
    expect(far.near).toBeLessThan(near.near)
  })

  it('scales with the size of the charge', () => {
    expect(impactSoundParams(400, 'cannon')!.gain).toBeLessThan(impactSoundParams(400, 'missile')!.gain)
    expect(impactSoundParams(400, 'missile')!.gain).toBeLessThan(impactSoundParams(400, 'bomb')!.gain)
    expect(impactSoundParams(2500, 'cannon')).toBeNull()
    expect(impactSoundParams(8500, 'missile')).toBeNull()
    expect(impactSoundParams(8500, 'bomb')).not.toBeNull()
    expect(impactSoundParams(800, 'bomb')!.thump).toBeGreaterThan(0)
    expect(impactSoundParams(800, 'missile')!.thump).toBe(0)
  })

  it('makes a GAU-8 strike heavier than other cannon, short of a missile', () => {
    const heavy = impactSoundParams(400, 'heavyCannon')!
    expect(heavy.gain).toBeGreaterThan(impactSoundParams(400, 'cannon')!.gain)
    expect(heavy.gain).toBeLessThan(impactSoundParams(400, 'missile')!.gain)
    expect(heavy.thump).toBeGreaterThan(0)
    expect(impactSoundParams(2500, 'heavyCannon')).not.toBeNull()
  })

  it('is muffled and quieter behind the canopy, but the felt thump stays', () => {
    const outside = impactSoundParams(150, 'missile', 'soil', false)!
    const inside = impactSoundParams(150, 'missile', 'soil', true)!
    expect(inside.lowpassHz).toBeLessThanOrEqual(2400)
    expect(inside.lowpassHz).toBeLessThan(outside.lowpassHz)
    expect(inside.gain).toBeLessThan(outside.gain)
    expect(inside.thump).toBeGreaterThanOrEqual(outside.thump)
  })

  it('pans toward the side the sound came from', () => {
    expect(panFor(100, 100)).toBeGreaterThan(0.8)
    expect(panFor(-100, 100)).toBeLessThan(-0.8)
    expect(panFor(0, 100)).toBe(0)
    expect(panFor(5, 0)).toBe(0)
  })
})
