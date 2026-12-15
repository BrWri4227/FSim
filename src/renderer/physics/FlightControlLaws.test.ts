/**
 * Player fly-by-wire control laws, flown through the real PlayerAircraft chain
 * (auto-trim → FCS limits → input shaping → integrator augmentation).
 *
 * Guards the handling fixes: rudder sense, yaw damper / turn coordinator (no
 * dutch-roll wag after rolls), neutral-stick pitch hold (no porpoise after a
 * pull), roll-rate hold, and the AoA limiter not bobbing in a hard pull.
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { SU35 } from '../data/aircraft/su35'
import { preferences } from '../input/PilotPreferences'
import { neutralControls } from '../input/neutralControls'
import type { AircraftSpec, ControlInputs } from '../types/aircraft'

const DT = 1 / 60
const R2D = 180 / Math.PI

interface Sample { t: number; beta: number; r: number; q: number; g: number; roll: number; pitch: number; cmdPitch: number }

function fly(spec: AircraftSpec, sched: (t: number) => Partial<ControlInputs>, seconds: number, autoRudder = true): Sample[] {
  const p = new PlayerAircraft(spec, [], new THREE.Scene(), autoRudder, false)
  p.resetPosition()
  p.state.sv[3] = 230
  p.state.velocityNED = [230, 0, 0]
  const out: Sample[] = []
  for (let i = 0; i < seconds / DT; i++) {
    const t = i * DT
    p.update(DT, neutralControls({ throttle: 0.85, ...sched(t) }), [])
    const [, q, r] = p.state.angularRateBody
    out.push({
      t, beta: p.state.betaDeg, r: r * R2D, q: q * R2D, g: p.state.gCurrent,
      roll: p.state.rollDeg, pitch: p.state.pitchDeg, cmdPitch: p.controlAxes.pitch,
    })
  }
  return out
}

const after = (s: Sample[], t0: number) => s.filter(x => x.t >= t0)

describe.each([F16C, SU35])('control laws — $id', (spec) => {
  it('right pedal yaws the nose right', () => {
    const s = fly(spec, t => (t < 0.8 ? { yaw: 1 } : {}), 0.8, false)
    expect(s[s.length - 1]!.r).toBeGreaterThan(3)
  })

  it('roll reversal leaves no dutch-roll wag', () => {
    const s = fly(spec, t => ({ roll: t < 0.6 ? 1 : t < 1.8 ? -1 : t < 2.4 ? 1 : 0 }), 5)
    const maxBeta = Math.max(...after(s, 0.3).map(x => Math.abs(x.beta)))
    expect(maxBeta).toBeLessThan(2.5)
    // Settled: sideslip and yaw-rate excursions gone a couple of seconds after the last input.
    for (const x of after(s, 4)) {
      expect(Math.abs(x.beta)).toBeLessThan(0.8)
    }
  })

  it('releasing a hard pull does not porpoise or go negative G', () => {
    const s = fly(spec, t => ({ pitch: t < 1 ? 1 : 0 }), 4)
    const post = after(s, 1.2)
    expect(Math.min(...post.map(x => x.g))).toBeGreaterThan(0.3)
    // Pitch rate falls through zero once and then settles; no repeated swings.
    let crossings = 0
    for (let i = 1; i < post.length; i++) {
      if (Math.sign(post[i]!.q) !== Math.sign(post[i - 1]!.q) && Math.abs(post[i]!.q) > 0.5) crossings++
    }
    expect(crossings).toBeLessThanOrEqual(1)
  })

  it('holds pitch attitude hands-off', () => {
    const s = fly(spec, () => ({}), 10)
    const end = after(s, 6)
    const pitchSpan = Math.max(...end.map(x => x.pitch)) - Math.min(...end.map(x => x.pitch))
    expect(pitchSpan).toBeLessThan(1)
    expect(Math.abs(end[end.length - 1]!.q)).toBeLessThan(0.5)
  })

  it('optional roll arrest reduces bank travel after release', () => {
    const schedule = (t: number) => ({ roll: t < 0.35 ? 1 : 0 })
    const travel = () => {
      const released = after(fly(spec, schedule, 1), 0.35)
      return Math.max(...released.map(x => Math.abs(x.roll - released[0]!.roll)))
    }
    const original = preferences.rollArrest
    try {
      preferences.rollArrest = false
      const baseline = travel()
      preferences.rollArrest = true
      expect(travel()).toBeLessThan(baseline)
    } finally {
      preferences.rollArrest = original
    }
  })

  it('holds bank after a roll input is released', () => {
    const s = fly(spec, t => ({ roll: t < 0.35 ? 1 : 0 }), 4)
    const end = after(s, 1.5)
    const rollSpan = Math.max(...end.map(x => x.roll)) - Math.min(...end.map(x => x.roll))
    expect(Math.abs(end[0]!.roll)).toBeGreaterThan(20)
    expect(rollSpan).toBeLessThan(3)
  })

  it('a held aileron roll rolls about its own axis instead of coning into a barrel roll', () => {
    // Uncancelled inertial coupling (−Ixz·p² in pitch) drove the nose down every
    // revolution: sideslip built to 5–15°, G went negative and the path corkscrewed.
    const s = fly(spec, () => ({ roll: 1 }), 6)
    const rolling = after(s, 0.5)
    expect(Math.max(...rolling.map(x => Math.abs(x.beta)))).toBeLessThan(2.5)
    expect(Math.min(...rolling.map(x => x.g))).toBeGreaterThan(0)
  })

  it('AoA limiter does not bob the stick in a sustained full pull', () => {
    const s = fly(spec, t => ({ pitch: t < 5 ? 1 : 0 }), 5)
    const pull = after(s, 1.5)
    // Commanded pitch may be eased off once at the limit, but must not repeatedly
    // collapse and recover (the old limiter cut 1.0 → 0.4 → 1.0).
    expect(Math.min(...pull.map(x => x.cmdPitch))).toBeGreaterThan(0.6)
  })
})
