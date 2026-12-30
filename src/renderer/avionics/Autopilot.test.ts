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
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { turnBankLimitDeg } from './Autopilot'

const DT = 1 / 60

interface Sample { t: number; altFt: number; hdg: number; roll: number; ias: number; g: number; throttle: number }

function makeJet(spec: AircraftSpec, speedMps = 230): PlayerAircraft {
  const p = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
  p.resetPosition()
  // Flat sea under the jet unless a test sets its own terrain.
  p.autopilotTerrain = () => 0
  p.state.sv[3] = speedMps
  p.state.velocityNED = [speedMps, 0, 0]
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

/** Roll hard until the bank is past 70°, then centre the stick. */
function bankPast70(p: PlayerAircraft): void {
  for (let i = 0; i < 600 && Math.abs(p.state.rollDeg) < 70; i++) fly(p, DT, () => ({ roll: 1 }))
}

const after = (s: Sample[], t0: number) => s.filter(x => x.t >= t0)
const hdgErr = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

it.each([0, 1])('speed hold releases a saturated throttle at %i when IAS recovers', limit => {
  const p = makeJet(F16C)
  const ap = p.autopilot
  const pilot = { pitch: 0, roll: 0, throttle: 0.5 }
  const limits = { maxThrottle: 1 }
  ap.handlePanel({ master: false, hdg: false, alt: false, vs: false, spd: true,
    hdgBug: 0, altBug: 0, spdBug: 0 }, p.state, pilot.throttle)
  ap.targetIasKts = p.state.iasKts + (limit ? 80 : -80)
  for (let i = 0; i < 300; i++) {
    pilot.throttle = ap.update(p.state, pilot, limits, DT).throttle!
  }
  expect(pilot.throttle).toBe(limit)
  ap.targetIasKts = p.state.iasKts
  expect(ap.update(p.state, pilot, limits, DT).throttle).toBeCloseTo(0.5)
})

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
    // Bank limit rises with speed: 30° slow, 45° fast.
    for (const x of s) expect(Math.abs(x.roll)).toBeLessThan(turnBankLimitDeg(x.ias) + 3)
    expect(Math.max(...s.map(x => Math.abs(x.roll)))).toBeGreaterThan(35)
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

  it.each([-1, 1])('VS captures the selected altitude in direction %i', direction => {
    const p = makeJet(spec)
    fly(p, DT, () => ({ apMaster: true, apAltBug: direction * 4 }))
    const target = Math.round(mToFt(p.autopilot.targetAltM))
    fly(p, DT, () => ({ apVs: true, apAltBug: direction * 6 }))
    expect(p.autopilot.annunciation()).toContain(`ALT ARM ${target}`)
    const samples = fly(p, 90)
    expect(p.autopilot.activeModes()).toEqual(['HDG', 'ALT'])
    expect(Math.max(...samples.map(x => direction * (x.altFt - target)))).toBeLessThan(100)
    expect(Math.abs(mToFt(p.state.altitudeM) - target)).toBeLessThan(60)
  })

  it('arms only toward the selection and carries it into FLC', () => {
    const p = makeJet(spec)
    fly(p, DT, () => ({ apAltBug: 6 }))
    const target = p.autopilot.targetAltM
    fly(p, DT, () => ({ apVs: true, apAltBug: -4 }))
    expect(p.autopilot.annunciation()).not.toContain('ALT ARM')
    fly(p, DT, () => ({ apAltBug: 8 }))
    expect(p.autopilot.annunciation()).toContain('ALT ARM')
    fly(p, DT, () => ({ apFlc: true }))
    expect(p.autopilot.flcActive).toBe(true)
    expect(p.autopilot.targetAltM).toBe(target)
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

  it('low-speed protection trades height for speed instead of stalling', () => {
    const p = makeJet(spec, 150)
    fly(p, 0.1, t => (t < DT ? { apMaster: true } : {}), 0)
    let protectedSec = 0
    let maxAlpha = 0
    for (let i = 0; i < 120; i++) {
      fly(p, 1, () => ({}), 0)
      if (p.autopilot.speedProtect) protectedSec++
      maxAlpha = Math.max(maxAlpha, p.state.alphaDeg)
    }
    // Still engaged at idle after two minutes, never near the stall.
    expect(p.autopilot.altActive).toBe(true)
    expect(p.autopilot.lastDisconnect).toBe(null)
    expect(maxAlpha).toBeLessThan(18)
    expect(protectedSec).toBeGreaterThan(10)
  })

  it('master outside the limits rolls wings level, then engages HDG + ALT', () => {
    const p = makeJet(spec)
    bankPast70(p)
    expect(Math.abs(p.state.rollDeg)).toBeGreaterThan(60)
    fly(p, 0.1, t => (t < DT ? { apMaster: true } : {}))
    expect(p.autopilot.recovering).toBe(true)
    expect(p.autopilot.annunciation()).toContain('LVL')
    fly(p, 15)
    expect(p.autopilot.recovering).toBe(false)
    expect(p.autopilot.hdgActive && p.autopilot.altActive).toBe(true)
    expect(Math.abs(p.state.rollDeg)).toBeLessThan(5)
  })

  it('a mode button outside the limits says why it did nothing', () => {
    const p = makeJet(spec)
    bankPast70(p)
    fly(p, DT, () => ({ apAlt: true }))
    expect(p.autopilot.altActive).toBe(false)
    expect(p.autopilot.notice).toBe('LIMITS')
  })

  it('terrain fly-up climbs over a ridge in ALT hold and holds above it', () => {
    const p = makeJet(spec)
    const n0 = p.state.positionNED[0]
    const ridgeM = p.state.altitudeM + 150
    p.autopilotTerrain = n => (n > n0 + 15000 && n < n0 + 18000 ? ridgeM : 0)
    fly(p, 0.1, t => (t < DT ? { apMaster: true } : {}))
    let flewUp = false
    let minClear = Infinity
    for (let i = 0; i < 90 * 60; i++) {
      fly(p, DT)
      flewUp ||= p.autopilot.flyUp
      const n = p.state.positionNED[0]
      if (n > n0 + 15000 && n < n0 + 18000) minClear = Math.min(minClear, p.state.altitudeM - ridgeM)
    }
    expect(flewUp).toBe(true)
    expect(minClear).toBeGreaterThan(60)
    expect(p.autopilot.altActive).toBe(true)
    // Levels near the safe height rather than zooming far above it.
    expect(p.state.altitudeM - ridgeM).toBeLessThan(800)
  })

  it('terrain fly-up stops a VS descent into real hills', () => {
    const p = makeJet(spec)
    p.autopilotTerrain = (n, e) => getTerrainHeightAtNED([n, e, 0])
    fly(p, 0.1, t => (t < DT ? { apVs: true } : {}))
    p.autopilot.targetVsMps = -40
    let flewUp = false
    let minAgl = Infinity
    for (let i = 0; i < 160; i++) {
      fly(p, 1, () => ({}), 0.6)
      flewUp ||= p.autopilot.flyUp
      minAgl = Math.min(minAgl, p.state.altitudeM - getTerrainHeightAtNED(p.state.positionNED))
    }
    expect(flewUp).toBe(true)
    expect(p.state.onGround).toBe(false)
    expect(minAgl).toBeGreaterThan(30)
  })

  it('NAV steers the ground track to the waypoint, then holds heading at the end', () => {
    const p = makeJet(spec)
    const wp = { name: 'WP1', north: p.state.positionNED[0] + 10000, east: 25000 }
    p.autopilot.navTarget = wp
    fly(p, 0.1, t => (t < DT ? { apMaster: true } : {}))
    fly(p, 0.1, t => (t < DT ? { apNav: true } : {}))
    expect(p.autopilot.navActive && !p.autopilot.hdgActive).toBe(true)
    let reached = false
    for (let i = 0; i < 150 && !reached; i++) {
      fly(p, 1)
      reached = Math.hypot(wp.north - p.state.positionNED[0], wp.east - p.state.positionNED[1]) < 850
    }
    expect(reached).toBe(true)
    p.autopilot.navTarget = null
    fly(p, 1)
    expect(p.autopilot.hdgActive).toBe(true)
    expect(p.autopilot.notice).toBe('ROUTE END')
  })

  it('FLC climbs to the selected altitude at the selected speed and captures it', () => {
    const p = makeJet(spec)
    fly(p, 0.1, t => (t < DT ? { apMaster: true, apSpd: true } : {}))
    const ias0 = p.autopilot.targetIasKts
    fly(p, 0.1, t => (t < DT ? { apAltBug: 16 } : {}), p.state.throttle)
    const target = mToFt(p.autopilot.targetAltM)
    fly(p, 0.1, t => (t < DT ? { apFlc: true } : {}), p.state.throttle)
    expect(p.autopilot.flcActive).toBe(true)
    const s = fly(p, 150, () => ({}), p.state.throttle)
    for (const x of after(s, 15)) {
      if (Math.abs(x.altFt - target) > 1000) expect(Math.abs(x.ias - ias0)).toBeLessThan(40)
    }
    expect(p.autopilot.altActive).toBe(true)
    expect(Math.abs(s[s.length - 1]!.altFt - target)).toBeLessThan(150)
  })

  it('FLC still descends with too much power, letting the speed run', () => {
    const p = makeJet(spec)
    fly(p, 0.1, t => (t < DT ? { apMaster: true } : {}))
    fly(p, 0.1, t => (t < DT ? { apAltBug: -10 } : {}))
    fly(p, 0.1, t => (t < DT ? { apFlc: true } : {}))
    const alt0 = mToFt(p.state.altitudeM)
    fly(p, 60, () => ({}), 0.6)
    expect(mToFt(p.state.altitudeM)).toBeLessThan(alt0 - 2000)
  })
})
