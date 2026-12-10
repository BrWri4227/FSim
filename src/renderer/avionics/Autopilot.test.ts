/**
 * Autopilot flown through the real PlayerAircraft chain (autopilot → FBW
 * attitude hold → FCS → integrator), so the gains are checked against the
 * actual airframes, not a toy plant.
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { SU35 } from '../data/aircraft/su35'
import { F15C } from '../data/aircraft/f15c'
import { neutralControls } from '../input/neutralControls'
import type { AircraftSpec, ControlInputs } from '../types/aircraft'
import { mToFt } from '../utils/Units'

const DT = 1 / 60

interface Sample { t: number; altFt: number; hdg: number; roll: number; ias: number; g: number; throttle: number }

function makeJet(spec: AircraftSpec): PlayerAircraft {
  const p = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
  p.resetPosition()
  p.state.sv[3] = 230
  p.state.velocityNED = [230, 0, 0]
  // Settle for a second so the derived state (IAS, VVI…) is live before engaging.
  fly(p, 1)
  return p
}

/** Fly with a pilot that, like the real loop, leaves the lever where the autothrottle put it. */
function fly(p: PlayerAircraft, seconds: number, sched: (t: number) => Partial<ControlInputs> = () => ({}), throttle = 0.85): Sample[] {
  const out: Sample[] = []
  let lever = throttle
  for (let i = 0; i < seconds / DT; i++) {
    const t = i * DT
    p.update(DT, neutralControls({ throttle: lever, ...sched(t) }), [])
    if (p.autopilot.spdActive) lever = p.state.throttle
    out.push({
      t, altFt: mToFt(p.state.altitudeM), hdg: p.state.headingDeg, roll: p.state.rollDeg,
      ias: p.state.iasKts, g: p.state.gCurrent, throttle: p.state.throttle,
    })
  }
  return out
}

const after = (s: Sample[], t0: number) => s.filter(x => x.t >= t0)
const hdgErr = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

describe.each([F16C, SU35, F15C])('autopilot — $id', (spec) => {
  it('master engages HDG + ALT on the current values and holds them', () => {
    const p = makeJet(spec)
    const alt0 = mToFt(p.state.altitudeM), hdg0 = p.state.headingDeg
    fly(p, 1, t => (t < DT ? { apMaster: true } : {}))
    expect(p.autopilot.hdgActive && p.autopilot.altActive).toBe(true)
    const s = fly(p, 30)
    for (const x of after(s, 5)) {
      expect(Math.abs(x.altFt - alt0)).toBeLessThan(100)
      expect(hdgErr(x.hdg, hdg0)).toBeLessThan(2)
    }
  })

  it('captures a new altitude without a big overshoot', () => {
    const p = makeJet(spec)
    fly(p, 1, t => (t < DT ? { apAlt: true } : {}))
    const before = mToFt(p.autopilot.targetAltM)
    fly(p, 0.1, t => (t < DT ? { apAltBug: 4 } : {}))
    // Bugs snap to the 500 ft grid, then step.
    const target = Math.round(mToFt(p.autopilot.targetAltM))
    expect(target % 500).toBe(0)
    expect(Math.abs(target - before - 2000)).toBeLessThanOrEqual(250)
    const s = fly(p, 60)
    const peak = Math.max(...s.map(x => x.altFt))
    expect(peak - target).toBeLessThan(150)
    expect(Math.abs(s[s.length - 1]!.altFt - target)).toBeLessThan(60)
    // Gentle: no more than ~0.6 G either side of 1 G (allow a little on top for transients).
    for (const x of s) expect(Math.abs(x.g - 1)).toBeLessThan(0.9)
  })

  it('turns onto a bugged heading at a limited bank', () => {
    const p = makeJet(spec)
    fly(p, 1, t => (t < DT ? { apMaster: true } : {}))
    // 18 steps of 5° = 90° right.
    fly(p, 0.1, t => (t < DT ? { apHdgBug: 18 } : {}))
    expect(p.autopilot.targetHdgDeg).toBe(90)
    const s = fly(p, 110)
    expect(Math.max(...s.map(x => Math.abs(x.roll)))).toBeLessThan(32)
    const end = after(s, 95)
    for (const x of end) expect(hdgErr(x.hdg, 90)).toBeLessThan(2)
    expect(Math.abs(s[s.length - 1]!.altFt - mToFt(p.autopilot.targetAltM))).toBeLessThan(150)
  })

  it('autothrottle holds the selected speed', () => {
    const p = makeJet(spec)
    fly(p, 1, t => (t < DT ? { apMaster: true, apSpd: true } : {}))
    fly(p, 0.1, t => (t < DT ? { apSpdBug: 4 } : {}), p.state.throttle)
    const target = p.autopilot.targetIasKts
    const s = fly(p, 90, () => ({}), p.state.throttle)
    expect(p.autopilot.spdActive).toBe(true)
    expect(Math.abs(s[s.length - 1]!.ias - target)).toBeLessThan(5)
  })

  it('a firm stick input disconnects that axis only', () => {
    const p = makeJet(spec)
    fly(p, 1, t => (t < DT ? { apMaster: true } : {}))
    fly(p, 0.5, () => ({ roll: 0.5 }))
    expect(p.autopilot.hdgActive).toBe(false)
    expect(p.autopilot.altActive).toBe(true)
    expect(p.autopilot.disconnectWarnSec).toBeGreaterThan(0)
    fly(p, 0.5, () => ({ pitch: 0.5 }))
    expect(p.autopilot.engaged).toBe(false)
  })

  it('VS mode flies the selected vertical speed', () => {
    const p = makeJet(spec)
    fly(p, 1, t => (t < DT ? { apVs: true } : {}))
    fly(p, 0.1, t => (t < DT ? { apAltBug: 4 } : {}))
    const target = p.autopilot.targetVsMps * 196.85
    expect(target).toBeGreaterThan(1000)
    const s = fly(p, 40)
    const vs = p.state.vviMps * 196.85
    expect(Math.abs(vs - target)).toBeLessThan(250)
    expect(s[s.length - 1]!.altFt).toBeGreaterThan(s[0]!.altFt + 400)
  })
})
