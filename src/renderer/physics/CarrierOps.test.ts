import { afterEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { getAircraftById } from '../data/aircraft/catalog'
import { neutralControls } from '../input/neutralControls'
import { alongLine, CARRIER, carrierApproachStart, CATAPULTS, catapultStart, GLIDE_DEG, HOOK_AIM_M, LANDING_AREA, PATH_HEIGHT_M } from '../scene/Carrier'
import { getContactHull, groundContact } from '../scene/ContactHull'
import { quatFromEulerZYX } from '../utils/MathUtils'
import type { ControlInputs } from '../types/aircraft'
import type { StateVec, Vec3 } from '../types/common'
import { GroundService } from '../mission/GroundService'
import { LandingRecord, safeTrap } from '../mission/Practice'
import { launchAirspeedMS, noseGearM, PULL_BACK_M, type DeckEvent } from './CarrierOps'
import { resetWeather, setWeather } from './WeatherState'

const DT = 1 / 60
const DEG = Math.PI / 180

interface Rig { p: PlayerAircraft; events: DeckEvent[]; step: (c?: Partial<ControlInputs>, sec?: number) => void }

function place(id: string, pos: Vec3, vel: Vec3, headingDeg: number, pitchDeg: number, fuel: number): Rig {
  const p = new PlayerAircraft(getAircraftById(id)!, [], new THREE.Scene(), true, false)
  const s = p.state, q = quatFromEulerZYX(headingDeg * DEG, pitchDeg * DEG, 0)
  s.sv = [...pos, ...vel, ...q, 0, 0, 0] as StateVec
  s.positionNED = [...pos]; s.velocityNED = [...vel]; s.attitudeQuat = q
  s.altitudeM = -pos[2]; s.headingDeg = (headingDeg + 360) % 360; s.pitchDeg = pitchDeg
  s.gearDown = true; s.gearPosition = 1
  s.fuelKg = p.spec.mass.fuelCapacityKg * fuel
  const events: DeckEvent[] = []
  p.onDeckEvent = e => events.push(e)
  const step = (c: Partial<ControlInputs> = {}, sec = DT) => {
    for (let i = 0; i < Math.round(sec / DT); i++) p.update(DT, neutralControls({ throttle: s.throttle, ...c }), [])
  }
  return { p, events, step }
}

function onDeck(id: string, cat = 0, fuel = 0.8): Rig {
  const at = catapultStart(noseGearM(id), cat, 3)
  const q = quatFromEulerZYX(at.headingDeg * DEG, 0, 0)
  const clear = groundContact(getContactHull(id), q, 1, false).clearanceM
  const r = place(id, [at.north, at.east, -(CARRIER.deckM + clear)], [0, 0, 0], at.headingDeg, 0, fuel)
  r.p.state.onGround = true
  r.p.state.flaps = 1
  r.p.state.throttle = 0
  return r
}

/** Hook the shuttle up and leave the throttle open, ready to fire. */
function tension(r: Rig): void {
  r.step({ throttle: 0 }, 0.5)
  r.step({ throttle: 0, catapultAction: true })
  r.step({ throttle: 0 }, 5)
  r.step({ throttle: 1 }, 5)
}

afterEach(() => { resetWeather() })

describe('catapult', () => {
  it.each([['fa18c', 0.3], ['fa18c', 1], ['fa18e', 0.3], ['fa18e', 1]] as const)(
    '%s with %s fuel flies away hands off from every track', (id, fuel) => {
      for (let cat = 0; cat < CATAPULTS.length; cat++) {
        const r = onDeck(id, cat, fuel), s = r.p.state
        tension(r)
        expect(r.events).toEqual(['bar_down', 'shuttle_hooked'])
        expect(Math.hypot(...s.velocityNED)).toBeLessThan(0.1)
        r.step({ throttle: 1, catapultAction: true })
        let t = 0
        while (!r.events.includes('airborne') && t < 6) { r.step({ throttle: 1 }); t += DT }
        expect(t).toBeGreaterThan(1.5)
        expect(t).toBeLessThan(3.5)
        expect(s.iasKts * 0.5144).toBeGreaterThan(launchAirspeedMS(s.totalMassKg, r.p.spec.mass.wingAreaM2, 1) * 0.95)
        let lowest = Infinity
        for (let i = 0; i < 60 * 8; i++) {
          r.step({ throttle: 1 })
          lowest = Math.min(lowest, s.altitudeM)
        }
        expect(r.p.damage.structuralFailure).toBe(false)
        expect(lowest).toBeGreaterThan(CARRIER.deckM - 6)
        expect(s.altitudeM).toBeGreaterThan(CARRIER.deckM + 40)
        expect(Math.abs(s.rollDeg)).toBeLessThan(5)
        expect(s.deck!.launches).toBe(1)
      }
    })

  it('needs full throttle to fire, and lets go when the key is pressed at idle', () => {
    const r = onDeck('fa18c')
    tension(r)
    r.step({ throttle: 0 }, 1)
    r.step({ throttle: 0.3, catapultAction: true })
    expect(r.events.at(-1)).toBe('unhooked')
    r.step({ throttle: 0 }, 2)
    expect(r.p.state.deck!.cat).toBeNull()
    expect(r.p.state.deck!.launches).toBe(0)
    expect(r.p.state.onGround).toBe(true)
  })

  it('only takes a jet that is lined up behind a shuttle', () => {
    const r = onDeck('fa18c')
    const s = r.p.state
    s.sv[1]! += 9; s.positionNED[1] += 9
    r.step({ throttle: 0, catapultAction: true })
    r.step({ throttle: 0 }, 3)
    expect(s.deck!.bar).toBe(1)
    expect(s.deck!.cat).toBeNull()
  })

  it('gives less push when the wind is down the deck', () => {
    const speed = (wind: number) => {
      setWeather({ surfaceWindFromDeg: 0, upperWindFromDeg: 0, surfaceWindMS: wind, upperWindMS: wind })
      const r = onDeck('fa18c')
      tension(r)
      r.step({ throttle: 1, catapultAction: true })
      for (let i = 0; i < 400 && !r.events.includes('airborne'); i++) r.step({ throttle: 1 })
      return Math.hypot(r.p.state.velocityNED[0], r.p.state.velocityNED[1])
    }
    expect(speed(0) - speed(12)).toBeGreaterThan(9)
  })

  it('leaves other jets without a hook or launch bar', () => {
    const r = onDeck('f16c')
    r.step({ throttle: 0, catapultAction: true, tailhookToggle: true }, 2)
    expect(r.p.state.deck).toBeUndefined()
    expect(r.events).toEqual([])
  })
})

/** Fly the light's path down to the deck. `highM` raises the whole path. */
function approach(id: string, { fuel = 0.25, highM = 0, hook = true, offM = 0, kts = 140, afterThrottle = 1 } = {}): Rig & { touchdownAlong: number | null; sink: number | null } {
  const start = carrierApproachStart(kts)
  const h = LANDING_AREA.headingDeg * DEG
  // Join the path 1200 m out.
  const t = 4800 / Math.hypot(start.velocityNED[0], start.velocityNED[1])
  const [n, e, d] = start.positionNED, [vn, ve, vd] = start.velocityNED
  const pos: Vec3 = [n + vn * t - offM * Math.sin(h), e + ve * t + offM * Math.cos(h), d + vd * t - highM]
  const r = place(id, pos, start.velocityNED, start.headingDeg, 4, fuel)
  const s = r.p.state
  s.flaps = 2
  s.throttle = 0.4
  if (hook) { s.deck!.hookDown = true; s.deck!.hook = 1 }
  let iThr = 20, trimDeg = 4, touchdownAlong: number | null = null
  const v = kts / 1.94384
  for (let i = 0; i < 60 * 45; i++) {
    const { along, off } = alongLine(LANDING_AREA, s.positionNED[0], s.positionNED[1])
    const path = CARRIER.deckM + PATH_HEIGHT_M + highM + (HOOK_AIM_M - along) * Math.tan(GLIDE_DEG * DEG)
    if (r.p.damage.structuralFailure || r.events.includes('stopped') || along > LANDING_AREA.lengthM + 200) break
    if (s.onGround || s.deck?.wire || touchdownAlong !== null) {
      touchdownAlong ??= along
      r.step({ throttle: afterThrottle, pitch: s.deck?.wire || s.onGround ? 0 : 0.2 })
      continue
    }
    iThr += (v - Math.hypot(...s.velocityNED)) * DT
    const throttle = Math.max(0, Math.min(0.74, 0.05 * (v - Math.hypot(...s.velocityNED)) + 0.01 * iThr))
    const wantSink = v * Math.sin(GLIDE_DEG * DEG) + 0.25 * (s.altitudeM - path)
    // Sink error sets the attitude, attitude sets the stick, as a pilot would fly it.
    const err = s.velocityNED[2] - wantSink
    trimDeg += 0.6 * err * DT
    const wantPitch = trimDeg + 0.8 * err
    r.step({
      throttle, pitch: Math.max(-1, Math.min(1, 0.25 * (wantPitch - s.pitchDeg) - 1.5 * s.angularRateBody[1])),
      roll: Math.max(-0.3, Math.min(0.3, -0.02 * (off - offM) - 0.03 * s.rollDeg)),
    })
  }
  return { ...r, touchdownAlong, sink: s.lastTouchdownSinkMS }
}

describe('arrested landing', () => {
  it.each(['fa18c', 'fa18e'])('%s on the light\'s path takes a wire and stops at full throttle', id => {
    for (const fuel of [0.15, 0.4]) {
      const r = approach(id, { fuel }), s = r.p.state
      expect(r.events).toContain('wire')
      expect(r.events).toContain('stopped')
      expect(s.gearCollapsed).toBe(false)
      expect(r.p.damage.structuralFailure).toBe(false)
      expect([2, 3]).toContain(s.deck!.trappedWire)
      const at = alongLine(LANDING_AREA, s.positionNED[0], s.positionNED[1])
      expect(at.along).toBeLessThan(200)
      const held = [...s.positionNED]
      r.step({ throttle: 1 }, 3)
      expect(Math.hypot(s.positionNED[0] - held[0]!, s.positionNED[1] - held[1]!)).toBeLessThan(0.05)
      r.step({ throttle: 0, tailhookToggle: true })
      expect(s.deck!.wire).toBeNull()
      r.step({ throttle: 0.6 }, 4)
      expect(Math.hypot(s.positionNED[0] - held[0]!, s.positionNED[1] - held[1]!)).toBeGreaterThan(1)
    }
  })

  it.each(['fa18c', 'fa18e'])('%s is pulled back at idle until the wire falls off the hook', id => {
    const r = approach(id), s = r.p.state
    const along = () => alongLine(LANDING_AREA, s.positionNED[0], s.positionNED[1]).along
    const stop = along()
    r.step({ throttle: 0 }, 2)
    expect(stop - along()).toBeGreaterThan(1)
    expect(s.deck!.wire).not.toBeNull()
    // Full power holds it against the wire.
    r.step({ throttle: 1 }, 2)
    const held = along()
    r.step({ throttle: 1 }, 2)
    expect(along()).toBeCloseTo(held, 2)
    r.step({ throttle: 0 }, 10)
    expect(r.events.slice(-2)).toEqual(['stopped', 'wire_released'])
    expect(s.deck).toMatchObject({ wire: null, hookDown: true })
    expect(s.parkingBrake).toBe(true)
    expect(stop - along()).toBeGreaterThan(PULL_BACK_M - 0.1)
    expect(stop - along()).toBeLessThan(PULL_BACK_M + 1.5)
    expect(Math.hypot(...s.velocityNED)).toBeLessThan(0.1)
    expect(r.p.damage.structuralFailure || s.gearCollapsed).toBe(false)
  })

  it('lets go part way through the pull when the hook is raised', () => {
    const r = approach('fa18c'), s = r.p.state
    r.step({ throttle: 0 }, 2)
    r.step({ throttle: 0, tailhookToggle: true })
    expect(s.deck!.wire).toBeNull()
    const at = [...s.positionNED]
    r.step({ throttle: 0, brakeHeld: true }, 5)
    const rolled = Math.hypot(s.positionNED[0] - at[0]!, s.positionNED[1] - at[1]!)
    expect(rolled).toBeGreaterThan(0.2)
    expect(rolled).toBeLessThan(5)
    expect(s.parkingBrake).toBe(false)
    expect(s.onGround).toBe(true)
  })

  it('is rearmed and refuelled on the deck after a trap', () => {
    const r = approach('fa18c', { fuel: 0.3 }), s = r.p.state
    const record = new LandingRecord()
    const service = new GroundService(r.p)
    s.loadedStores.forEach(store => { store.remainingRounds = 0 })
    const tick = () => {
      record.sample(s, DT)
      return service.update(DT, { jet: s, aglM: 0, safe: safeTrap(s), touchdown: record.last, open: true })
    }
    service.update(DT, { jet: { ...s, onGround: false }, aglM: 200, safe: false, touchdown: undefined, open: true })
    const captions: string[] = []
    for (let i = 0; i < 60 * 60 && !captions.includes('REFUELED'); i++) {
      r.step({ throttle: 0, brakeHeld: true })
      const caption = tick()
      if (caption) captions.push(caption)
    }
    expect(captions).toEqual(['REARMED', 'REFUELED'])
    expect(s.loadedStores.every(store => store.remainingRounds > 0)).toBe(true)
    expect(r.p.totalFuelKg).toBeCloseTo(r.p.launchFuelKg, 0)
  })

  it('rolls through and flies away with the hook up', () => {
    const r = approach('fa18c', { hook: false })
    expect(r.touchdownAlong).not.toBeNull()
    expect(r.events).toEqual([])
    expect(r.p.damage.structuralFailure).toBe(false)
    expect(r.p.state.altitudeM).toBeGreaterThan(CARRIER.deckM - 5)
  })

  it('calls a bolter when the hook lands past the last wire', () => {
    const r = approach('fa18c', { highM: 4 })
    expect(r.events).toEqual(['bolter'])
    expect(r.p.damage.structuralFailure).toBe(false)
  })

  it('has no wire to the right of the landing area', () => {
    const r = approach('fa18c', { offM: 17 })
    expect(r.events).not.toContain('wire')
  })

  it('clears a jet out of the wires on respawn', () => {
    const r = approach('fa18c')
    r.p.respawn()
    expect(r.p.state.deck).toMatchObject({ hookDown: false, wire: null, cat: null, trappedWire: null })
    r.step({ throttle: 0.5 }, 1)
    expect(Math.hypot(...r.p.state.velocityNED)).toBeGreaterThan(150)
  })

  it.each([-6.8, -8, -12])('hits the stern when it comes in %s m off the path', highM => {
    const r = approach('fa18c', { highM })
    expect(r.p.damage.structuralFailure).toBe(true)
    expect(alongLine(LANDING_AREA, r.p.state.positionNED[0], r.p.state.positionNED[1]).along).toBeLessThan(20)
  })
})

describe('the ship as an obstacle', () => {
  it('stops a jet flying into the island or the hull side, and leaves the air beside it clear', () => {
    const fly = (right: number, altM: number) => {
      const r = place('fa18c', [CARRIER.north - 400, CARRIER.east + right, -altM], [150, 0, 0], 0, 2, 0.5)
      for (let i = 0; i < 60 * 5 && !r.p.damage.structuralFailure; i++) r.step({ throttle: 0.6 })
      return r.p.damage.structuralFailure
    }
    expect(fly(31, CARRIER.deckM + 12)).toBe(true)
    expect(fly(0, CARRIER.deckM - 5)).toBe(true)
    expect(fly(75, CARRIER.deckM + 12)).toBe(false)
  })
})
