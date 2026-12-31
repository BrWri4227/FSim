import { describe, expect, it } from 'vitest'
import { renderSonicBoom, sonicBoomParams, SonicBoomTracker } from './SonicBoom'

const DT = 1 / 60
type V3 = [number, number, number]

/** Fly a jet along +x and return the times its boom is heard. */
function fly(o: { mach: (t: number) => number; from: number; listener: (t: number, jetX: number) => V3; riding?: boolean; sec?: number }): number[] {
  const tracker = new SonicBoomTracker<object>()
  const jet = {}, heard: number[] = []
  let x = o.from
  for (let t = 0; t < (o.sec ?? 40); t += DT) {
    const m = o.mach(t), v = m * 340
    x += v * DT
    if (tracker.step(jet, [x, 0, 0], [v, 0, 0], m, o.listener(t, x), o.riding ?? false, DT)) heard.push(t)
  }
  return heard
}

describe('sonic boom', () => {
  it('reaches a listener below only after the jet has passed', () => {
    const heard = fly({ mach: () => 1.5, from: -8000, listener: () => [0, 3000, 0] })
    expect(heard).toHaveLength(1)
    const overheadAt = 8000 / 510
    expect(heard[0]).toBeCloseTo(overheadAt + 3000 * Math.sqrt(1.25) / 510, 1)
  })

  it('is never heard from a subsonic jet', () => {
    expect(fly({ mach: () => 0.98, from: -8000, listener: () => [0, 300, 0] })).toEqual([])
  })

  it('is not heard behind the point where the jet went supersonic', () => {
    const mach = (t: number): number => (t < 5 ? 0.9 : 1.3)
    expect(fly({ mach, from: 0, listener: () => [0, 200, 0] })).toEqual([])
    expect(fly({ mach, from: 0, listener: () => [9000, 200, 0] })).toHaveLength(1)
  })

  it('is heard once by someone riding along, and again only after slowing down', () => {
    const riding = (mach: (t: number) => number): number =>
      fly({ mach, from: 0, listener: (_t, x) => [x - 25, 6, 0], riding: true }).length
    expect(riding(t => 0.9 + t * 0.01)).toBe(1)
    expect(riding(t => 1 + 0.01 * Math.sin(t))).toBe(1)
    expect(riding(t => 1 + 0.2 * Math.sin(t / 3))).toBeGreaterThan(1)
  })

  it('ignores the camera cutting to a new place', () => {
    expect(fly({ mach: () => 1.2, from: 0, listener: (t, x) => (t < 10 ? [x + 500, 0, 0] : [x - 500, 0, 0]) })).toEqual([])
  })

  it('gets quieter, duller and longer with distance, and is muffled in the cockpit', () => {
    const near = sonicBoomParams(100, false)!, far = sonicBoomParams(6000, false)!, inside = sonicBoomParams(100, true)!
    expect(far.gain).toBeLessThan(near.gain)
    expect(far.lowpassHz).toBeLessThan(near.lowpassHz)
    expect(far.gapSec).toBeGreaterThan(near.gapSec)
    expect(inside.gain).toBeLessThan(near.gain)
    expect(inside.lowpassHz).toBeLessThan(near.lowpassHz)
    expect(sonicBoomParams(20000, false)).toBeNull()
  })

  it('renders a clean, full-scale sound that starts and ends silent', () => {
    const s = renderSonicBoom(8000)
    expect(s.every(Number.isFinite)).toBe(true)
    expect(s.reduce((a, b) => Math.max(a, Math.abs(b)), 0)).toBeCloseTo(1)
    expect(Math.abs(s[0]!)).toBe(0) // The noise may leave it at -0.
    expect(Math.abs(s[s.length - 1]!)).toBeLessThan(0.01)
  })
})
