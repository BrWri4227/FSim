import { describe, it, expect } from 'vitest'
import type { Vec3, Quat } from '../../types/common'
import type { DataLinkContact, RadarState, RadarTrack } from '../../types/radar'
import { computeTrackBScope, drawRadarScope } from './RadarScope'

const IDENTITY: Quat = [1, 0, 0, 0]

describe('computeTrackBScope', () => {
  it('reports range and ~0° azimuth for a contact dead ahead (no quat)', () => {
    const r = computeTrackBScope([10000, 0, 0] as Vec3, [0, 0, 0] as Vec3)
    expect(r.rangeM).toBeCloseTo(10000)
    expect(Math.abs(r.azDeg)).toBeLessThan(0.01)
  })

  it('reports positive azimuth for a contact off the right (no quat)', () => {
    // East (+y) of us, still ahead — right side.
    const r = computeTrackBScope([10000, 4000, 0] as Vec3, [0, 0, 0] as Vec3)
    expect(r.azDeg).toBeGreaterThan(0)
    expect(r.azDeg).toBeLessThan(60)
  })

  it('matches the no-quat path when attitude is identity', () => {
    const track: Vec3 = [8000, 3000, -500]
    const own: Vec3 = [0, 0, 0]
    const a = computeTrackBScope(track, own)
    const b = computeTrackBScope(track, own, IDENTITY)
    expect(b.rangeM).toBeCloseTo(a.rangeM)
    expect(b.azDeg).toBeCloseTo(a.azDeg)
  })

  it('rotates azimuth with own heading (90° yaw puts an east contact dead ahead)', () => {
    // Quat for +90° yaw about NED down axis (z): w=cos45, z=sin45.
    const yaw90: Quat = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]
    const r = computeTrackBScope([0, 10000, 0] as Vec3, [0, 0, 0] as Vec3, yaw90)
    expect(Math.abs(r.azDeg)).toBeLessThan(1)
  })

  it('holds a contact at the same azimuth through a bank, in step with the level scan', () => {
    const az = 40 * Math.PI / 180
    const track: Vec3 = [10000 * Math.cos(az), 10000 * Math.sin(az), 0]
    const bank60: Quat = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0, 0]
    expect(computeTrackBScope(track, [0, 0, 0], bank60).azDeg).toBeCloseTo(40)
  })
})

function track(entityId: string, positionNED: Vec3, confidence = 1): RadarTrack {
  return { entityId, positionNED, velocityNED: [0, 100, 0], confidence, lastUpdateSec: 0, rcsM2: 1, isSTT: false }
}

function render(state: Partial<RadarState>, picture: DataLinkContact[] = [], detailed = false) {
  const radar: RadarState = {
    mode: 'TWS', rangeModeM: 37040, tracks: [], selectedTrackId: null, sttTargetId: null,
    barIndex: 0, scanBarsElDeg: [0], elevationBarDeg: 0, azimuthDeg: 0, scanRateDegs: 60,
    lastFullScanSec: 0, ...state,
  }
  const text: string[] = []
  const colors: string[] = []
  const dashes: number[][] = []
  const ctx = new Proxy({
    fillText(label: string) { text.push(label) },
    setLineDash(pattern: number[]) { dashes.push(pattern) },
  }, {
    get: (obj, key) => Reflect.get(obj, key) ?? (() => undefined),
    set(obj, key, value) {
      if (key === 'fillStyle') colors.push(value)
      return Reflect.set(obj, key, value)
    },
  }) as unknown as CanvasRenderingContext2D
  drawRadarScope(ctx, 0, 0, 220, 174, radar, [0, 0, 0], IDENTITY, [0, 0, 0], undefined, undefined, picture, detailed)
  return { text, colors, dashes }
}

describe('radar display', () => {
  const a = track('a', [18520, 0, -3000])
  const b = track('b', [12000, 5000, -6000])

  it('classifies only matching returns and keeps selection independent of identity', () => {
    const { colors } = render({ tracks: [a], selectedTrackId: 'a' }, [
      { ...a, classification: 'FRIENDLY' }, { ...b, classification: 'HOSTILE' },
    ])
    expect(colors).toContain('#55e6ff')
    expect(colors).toContain('#ffe15a')
    expect(colors).not.toContain('#ff716a')
  })

  it('keeps the lock readout when selection moves and reserves course for the MFD', () => {
    const state: Partial<RadarState> = { mode: 'STT', tracks: [a, b], sttTargetId: 'a', selectedTrackId: 'b' }
    const hud = render(state)
    expect(hud.text).toContainEqual(expect.stringMatching(/^LOCK  10.1NM  9.8K/))
    expect(hud.text.join(' ')).not.toContain('TRK')
    expect(render(state, [], true).text.join(' ')).toContain('TRK 090  194KT  ASP')
  })

  it('limits coincident labels to the four free positions and reserves one for selection', () => {
    const tracks = Array.from({ length: 8 }, (_, i) => track(String(i), [18520, 0, i === 7 ? -3500 : -3000]))
    const { text } = render({ tracks, selectedTrackId: '7' })
    expect(text).toContain('11') // selected altitude, even though the return came last
    expect(text.filter(t => t === '10')).toHaveLength(4) // three tags plus half-range scale
  })

  it('shows memory and off-scale cues without presenting stale returns when off', () => {
    const stale = { ...a, confidence: 0.4 }
    const state = { tracks: [stale], selectedTrackId: 'a' }
    expect(render(state).dashes).toEqual([[2, 2], []])
    expect(render(state).text.join(' ')).toContain('SEL MEM')
    expect(render({ ...state, rangeModeM: 9000 }).text.join(' ')).toContain('SEL OUT')
    expect(render({ ...state, mode: 'OFF' }).text.join(' ')).not.toContain('SEL')
  })
})
