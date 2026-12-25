import { describe, expect, it } from 'vitest'
import { ResolutionGovernor } from './ResolutionGovernor'

/** Run `seconds` on a machine whose GPU needs `fullMs` per frame at full resolution. */
function fly(g: ResolutionGovernor, seconds: number, fullMs: number, opts: { cpuMs?: number; fixedMs?: number; timer?: boolean } = {}): number {
  const { cpuMs = 4, fixedMs = 0, timer = true } = opts
  let changes = 0
  for (let ms = 0; ms < seconds * 1000;) {
    const gpu = fixedMs + (fullMs - fixedMs) * g.scale ** 2
    const interval = Math.max(1000 / 60, gpu, cpuMs)
    if (g.frame(interval, timer ? gpu : null)) changes++
    ms += interval
  }
  return changes
}

describe('ResolutionGovernor', () => {
  it('leaves a machine that keeps up at full resolution', () => {
    const g = new ResolutionGovernor(1080)
    expect(fly(g, 60, 8)).toBe(0)
    expect(g.scale).toBe(1)
  })

  it('drops resolution until a slow GPU reaches 60 fps, then holds steady', () => {
    const g = new ResolutionGovernor(1440)
    fly(g, 5, 34)
    expect(34 * g.scale ** 2).toBeLessThan(17.8)
    expect(fly(g, 120, 34)).toBe(0)
  })

  it('leaves the picture alone when the processor or a capped display is what is slow', () => {
    const g = new ResolutionGovernor(1080)
    expect(fly(g, 30, 6, { cpuMs: 33 })).toBe(0)
  })

  it('does nothing where the GPU cannot be timed', () => {
    const g = new ResolutionGovernor(1080)
    expect(fly(g, 30, 40, { timer: false })).toBe(0)
  })

  it('goes back to full resolution once the view gets lighter', () => {
    const g = new ResolutionGovernor(1440)
    fly(g, 5, 34)
    fly(g, 60, 6)
    expect(g.scale).toBe(1)
  })

  it('keeps the cockpit readable on a small screen', () => {
    const g = new ResolutionGovernor(720)
    fly(g, 20, 200)
    expect(720 * g.scale).toBeGreaterThanOrEqual(540)
  })

  it('ignores the gap after loading or a hidden window', () => {
    const g = new ResolutionGovernor(1080)
    for (let i = 0; i < 100; i++) g.frame(1000, 50)
    expect(g.scale).toBe(1)
  })
})
