/**
 * Catapult launch and arrested landing.
 *
 * Runs right after the flight model each tick. While the ship has hold of the
 * jet (shuttle or wire), the along-deck motion is set here, whatever the
 * engines and tyres are doing; the rest of the time this only moves the hook
 * and launch bar and watches for a wire.
 */
import type { Vec3 } from '../types/common'
import type { AircraftSpec, AircraftState } from '../types/aircraft'
import { alongLine, CARRIER, CATAPULTS, LANDING_AREA, LANDING_HALF_WIDTH_M, onLine, overDeck, WIRES_M, type DeckLine } from '../scene/Carrier'
import { quatFromEulerZYX, quatRotateVec, wrapAngle180 } from '../utils/MathUtils'
import { windNEDAt } from './WeatherState'

/** Hook, launch bar and what the ship is doing with them. Only carrier jets have one. */
export interface DeckGear {
  hookDown: boolean
  /** 0 stowed to 1 down. */
  hook: number
  barDown: boolean
  /** 0 stowed to 1 down. */
  bar: number
  cat: {
    /** Index into CATAPULTS. */
    index: number
    /** Being pulled onto the shuttle, held under tension, or going. */
    phase: 'spotting' | 'ready' | 'stroke'
    /** Nosewheel distance along the track, m. */
    along: number
    speedMS: number
    accel: number
  } | null
  wire: {
    /** Index into WIRES_M. */
    index: number
    /** Along the landing run; below zero while the wire pulls the jet back. */
    speedMS: number
    decel: number
    /** How far it has pulled the jet back since the stop, m. */
    backM: number
    dirN: number
    dirE: number
  } | null
  /** Wire (1 to 4) that stopped the last landing; cleared on leaving the deck. */
  trappedWire: number | null
  launches: number
  /** Time left of the hands-off climb-away after a launch, s. */
  flyawaySec: number
  /** This pass's hook has already gone by the last wire. */
  bolterCalled: boolean
}

export type DeckEvent =
  | 'bar_down' | 'bar_up' | 'hook_down' | 'hook_up' | 'shuttle_hooked' | 'unhooked'
  | 'launch' | 'airborne' | 'wire' | 'stopped' | 'wire_released' | 'bolter'

/** Length scale of each carrier jet's model, on the F/A-18C's. */
const CARRIER_JETS: Record<string, number> = { fa18c: 1, fa18e: 1.07 }

export const isCarrierJet = (aircraftId: string): boolean => aircraftId in CARRIER_JETS

export const newDeckGear = (): DeckGear => ({
  hookDown: false, hook: 0, barDown: false, bar: 0, cat: null, wire: null, trappedWire: null, launches: 0, flyawaySec: 0, bolterCalled: false,
})

const CAT_PHASES = ['spotting', 'ready', 'stroke'] as const

/** What other pilots need to draw this jet on the ship: hook, bar, catapult + 1, its phase, and wire + 1. */
export function encodeDeckGear(d: DeckGear | undefined): number {
  if (!d) return 0
  return (d.hookDown ? 1 : 0) | (d.barDown ? 2 : 0) |
    (d.cat ? d.cat.index + 1 : 0) << 2 | (d.cat ? CAT_PHASES.indexOf(d.cat.phase) : 0) << 5 | (d.wire ? d.wire.index + 1 : 0) << 7
}

/** Set a remote jet's deck gear from `encodeDeckGear`. Anything out of range reads as nothing. */
export function applyDeckGear(d: DeckGear, bits: number): void {
  d.hookDown = (bits & 1) !== 0
  d.barDown = (bits & 2) !== 0
  const cat = (bits >> 2 & 7) - 1, phase = CAT_PHASES[bits >> 5 & 3], wire = (bits >> 7 & 7) - 1
  d.cat = phase && CATAPULTS[cat] ? { index: cat, phase, along: d.cat?.index === cat ? d.cat.along : 0, speedMS: 0, accel: 0 } : null
  d.wire = WIRES_M[wire] !== undefined ? { index: wire, speedMS: 0, decel: 0, backM: 0, dirN: 0, dirE: 0 } : null
}

/** Travel of the hook and launch bar toward where their handles are. */
export function moveDeckGear(d: DeckGear, dt: number): void {
  d.hook = Math.min(1, Math.max(0, d.hook + (d.hookDown ? dt : -dt) / HOOK_TRAVEL_SEC))
  d.bar = Math.min(1, Math.max(0, d.bar + (d.barDown ? dt : -dt) / BAR_TRAVEL_SEC))
}

/** Catapults and wires other jets are using, by index. */
export interface DeckInUse { cats: ReadonlySet<number>; wires: ReadonlySet<number> }

export function deckInUse(others: Iterable<{ state: Pick<AircraftState, 'deck' | 'ejected'> }>): DeckInUse {
  const cats = new Set<number>(), wires = new Set<number>()
  for (const { state } of others) {
    if (state.ejected) continue
    if (state.deck?.cat) cats.add(state.deck.cat.index)
    if (state.deck?.wire) wires.add(state.deck.wire.index)
  }
  return { cats, wires }
}

/** Hook hinge behind and below the jet's centre on the F/A-18C, and the hook's length, m. */
export const HOOK = { aftM: 5.3, downM: 0.56, lengthM: 2.3 }
/** Hook angle below the tail in the air, and riding on the deck, rad. */
export const HOOK_DOWN_RAD = 0.9
export const HOOK_ON_DECK_RAD = 0.43

/** Jet's centre to its nosewheel, m. */
export const noseGearM = (aircraftId: string): number => 5.6 * (CARRIER_JETS[aircraftId] ?? 1)

const HOOK_TRAVEL_SEC = 1.5
const BAR_TRAVEL_SEC = 1
/** Sideways miss, distance along the track and misalignment the deck crew can still hook up. */
const SPOT_OFF_M = 3
const SPOT_BACK_M = 6
const SPOT_AHEAD_M = 4
const SPOT_HEADING_DEG = 15
const SPOT_MAX_SPEED_MS = 6
const SPOT_PULL_MS = 1.5
const SPOT_TURN_DEG_S = 8
/** Full power for a launch: afterburner is allowed but not needed. */
export const LAUNCH_THROTTLE = 0.74
const MAX_ACCEL_MS2 = 42
/** Lift coefficient the end speed is worked out for, with flaps set and with them up. */
const LAUNCH_CL = 1.05
const LAUNCH_CL_FLAPS_UP = 0.8
/** Nose-up rate the nose strut gives as the shuttle lets go, rad/s. */
const RELEASE_PITCH_RATE = 0.2
/** Off the bow the flight computer brings the nose up to this and holds it until the pilot moves the stick, deg. */
const FLYAWAY_PITCH_DEG = 11
const FLYAWAY_SEC = 6
/** Every wire is set for the jet's weight, so all stop it in the same distance, m. */
const RUNOUT_M = 98
const WIRE_HEIGHT_M = 0.25
/** Once stopped, the stretched wire draws the jet back this far, then goes slack and falls off the hook. */
export const PULL_BACK_M = 10
const PULL_BACK_MS = 2.5
const PULL_BACK_ACCEL_MS2 = 1.5
const DEG = Math.PI / 180

/** Airspeed off the end of the stroke, m/s: enough to fly away at this weight. */
export function launchAirspeedMS(massKg: number, wingAreaM2: number, flaps: number): number {
  return Math.sqrt(2 * massKg * 9.81 / (1.225 * wingAreaM2 * (flaps > 0 ? LAUNCH_CL : LAUNCH_CL_FLAPS_UP)))
}

/** The stick after a launch: the pilot's if they are using it, else the flight computer's climb-away. */
export function flyawayPitch(s: Pick<AircraftState, 'deck' | 'pitchDeg' | 'angularRateBody'>, stick: number, dt: number): number {
  const d = s.deck
  if (!d || d.flyawaySec <= 0) return stick
  if (Math.abs(stick) > 0.05) { d.flyawaySec = 0; return stick }
  d.flyawaySec -= dt
  return Math.min(0.6, Math.max(-0.3, 0.09 * (FLYAWAY_PITCH_DEG - s.pitchDeg) - 1.2 * s.angularRateBody[1]))
}

function hookTip(s: Pick<AircraftState, 'positionNED' | 'attitudeQuat'>, id: string): Vec3 {
  const { aftM, downM, lengthM } = HOOK
  const b = quatRotateVec(s.attitudeQuat, [
    -aftM * CARRIER_JETS[id]! - lengthM * Math.cos(HOOK_DOWN_RAD), 0, downM + lengthM * Math.sin(HOOK_DOWN_RAD),
  ])
  return [s.positionNED[0] + b[0], s.positionNED[1] + b[1], s.positionNED[2] + b[2]]
}

function setMotion(s: AircraftState, pos: Vec3, vel: Vec3): void {
  s.positionNED = pos
  s.velocityNED = vel
  for (let i = 0; i < 3; i++) { s.sv[i] = pos[i]!; s.sv[i + 3] = vel[i]! }
  s.altitudeM = -pos[2]
}

function setAttitude(s: AircraftState, headingDeg: number, pitchDeg: number): void {
  const q = quatFromEulerZYX(headingDeg * DEG, pitchDeg * DEG, 0)
  s.attitudeQuat = q
  s.angularRateBody = [0, 0, 0]
  for (let i = 0; i < 4; i++) s.sv[6 + i] = q[i]!
  s.sv[10] = s.sv[11] = s.sv[12] = 0
  s.headingDeg = (headingDeg + 360) % 360
  s.pitchDeg = pitchDeg
  s.rollDeg = 0
}

const noseAt = (s: AircraftState, noseM: number) => {
  const h = s.headingDeg * DEG
  return { north: s.positionNED[0] + noseM * Math.cos(h), east: s.positionNED[1] + noseM * Math.sin(h) }
}

const onCarrier = (s: AircraftState) => s.onGround && Math.abs(s.altitudeM - CARRIER.deckM) < 4 &&
  overDeck(s.positionNED[0], s.positionNED[1])

/** The catapult this jet could be hooked to from where it stands, or -1. */
export function catapultInReach(s: AircraftState, noseM: number): number {
  if (!onCarrier(s) || Math.hypot(s.velocityNED[0], s.velocityNED[1]) > SPOT_MAX_SPEED_MS) return -1
  const nose = noseAt(s, noseM)
  return CATAPULTS.findIndex(cat => {
    const { along, off } = alongLine(cat, nose.north, nose.east)
    return Math.abs(off) < SPOT_OFF_M && along > -SPOT_BACK_M && along < SPOT_AHEAD_M &&
      Math.abs(wrapAngle180(s.headingDeg - cat.headingDeg)) < SPOT_HEADING_DEG
  })
}

export interface DeckInputs { tailhookToggle?: boolean; catapultAction?: boolean; throttle: number }

/** HOOK and L BAR lights: shown while down, `true` once fully there. */
export function deckGearLabels(s: Pick<AircraftState, 'deck'>): [label: string, set: boolean][] {
  const d = s.deck, out: [string, boolean][] = []
  if (d?.hookDown) out.push(['HOOK', d.hook === 1])
  if (d?.barDown) out.push(['L BAR', d.bar === 1])
  return out
}

/** Put the nosewheel `along` metres up a track, with the jet pointing down it. */
function placeOnTrack(s: AircraftState, cat: DeckLine, along: number, noseM: number, z: number, speed: number, off = 0): void {
  const h = cat.headingDeg * DEG
  const p = onLine(cat, along - noseM, off)
  setMotion(s, [CARRIER.north + p.fwd, CARRIER.east + p.right, z], [speed * Math.cos(h), speed * Math.sin(h), 0])
}

/**
 * Advance the hook, launch bar, catapult and wires by one tick.
 * `before` is where the jet was when the tick began; `s` is after the flight model.
 */
export function stepDeckGear(
  s: AircraftState, spec: Pick<AircraftSpec, 'id' | 'mass'>, input: DeckInputs, before: { positionNED: Vec3; attitudeQuat: AircraftState['attitudeQuat'] }, dt: number,
  inUse?: DeckInUse | null,
): DeckEvent[] {
  const d = s.deck
  if (!d) return []
  const events: DeckEvent[] = []
  const noseM = noseGearM(spec.id)
  const wheelsOk = s.gearPosition === 1 && !s.gearCollapsed

  if (input.tailhookToggle) {
    d.hookDown = !d.hookDown
    events.push(d.hookDown ? 'hook_down' : 'hook_up')
    if (!d.hookDown && d.wire) {
      d.wire = null
      events.push('wire_released')
    }
  }
  if (input.catapultAction && d.cat?.phase !== 'stroke') {
    if (d.cat && input.throttle >= LAUNCH_THROTTLE) {
      if (d.cat.phase === 'ready') {
        const cat = CATAPULTS[d.cat.index]!, h = cat.headingDeg * DEG
        const wind = windNEDAt(s.altitudeM)
        // The wind down the deck is speed the shuttle does not have to give.
        const headwind = -(wind[0] * Math.cos(h) + wind[1] * Math.sin(h))
        const end = Math.max(25, launchAirspeedMS(s.totalMassKg, spec.mass.wingAreaM2, s.flaps) - headwind)
        d.cat.phase = 'stroke'
        d.cat.accel = Math.min(MAX_ACCEL_MS2, end * end / (2 * cat.lengthM))
        events.push('launch')
      }
    } else if (d.barDown) {
      d.barDown = false
      events.push(d.cat ? 'unhooked' : 'bar_up')
      d.cat = null
    } else if (s.gearDown) {
      d.barDown = true
      events.push('bar_down')
    }
  }
  if (!s.gearDown) d.barDown = false
  moveDeckGear(d, dt)

  if (!d.cat && !d.wire && d.bar === 1 && wheelsOk) {
    const index = catapultInReach(s, noseM)
    if (index >= 0 && !inUse?.cats.has(index)) {
      const nose = noseAt(s, noseM)
      s.parkingBrake = false
      d.cat = { index, phase: 'spotting', along: alongLine(CATAPULTS[index]!, nose.north, nose.east).along, speedMS: 0, accel: 0 }
    }
  }
  if (d.cat) stepCatapult(s, d, d.cat, before.positionNED[2], noseM, dt, events)
  else stepWires(s, d, spec.id, input.throttle, before, dt, events, inUse)

  if (!s.onGround) {
    d.trappedWire = null
    if (s.altitudeM > CARRIER.deckM + 20) d.bolterCalled = false
  }
  return events
}

function stepCatapult(s: AircraftState, d: DeckGear, c: NonNullable<DeckGear['cat']>, z: number, noseM: number, dt: number, events: DeckEvent[]): void {
  const cat = CATAPULTS[c.index]!
  if (s.gearCollapsed) { d.cat = null; return }
  if (c.phase === 'spotting') {
    // The crew walk the jet the last metre or two onto the shuttle.
    const nose = noseAt(s, noseM), off = alongLine(cat, nose.north, nose.east).off
    const toward = (v: number, target: number, step: number) => v + Math.min(step, Math.max(-step, target - v))
    const heading = cat.headingDeg + toward(wrapAngle180(s.headingDeg - cat.headingDeg), 0, SPOT_TURN_DEG_S * dt)
    c.along = toward(c.along, 0, SPOT_PULL_MS * dt)
    const offNow = toward(off, 0, SPOT_PULL_MS * dt)
    setAttitude(s, heading, s.pitchDeg)
    const p = onLine(cat, c.along, offNow), h = heading * DEG
    setMotion(s, [CARRIER.north + p.fwd - noseM * Math.cos(h), CARRIER.east + p.right - noseM * Math.sin(h), s.positionNED[2]], [0, 0, 0])
    if (c.along === 0 && offNow === 0 && heading === cat.headingDeg) {
      c.phase = 'ready'
      events.push('shuttle_hooked')
    }
    return
  }
  if (c.phase === 'ready') {
    setAttitude(s, cat.headingDeg, s.pitchDeg)
    placeOnTrack(s, cat, 0, noseM, s.positionNED[2], 0)
    return
  }
  // The bar holds the nose down and the wheels on the deck for the whole stroke.
  c.speedMS += c.accel * dt
  c.along += c.speedMS * dt
  setAttitude(s, cat.headingDeg, Math.min(s.pitchDeg, 1))
  placeOnTrack(s, cat, c.along, noseM, z, c.speedMS)
  if (c.along >= cat.lengthM) {
    s.sv[11] = RELEASE_PITCH_RATE
    s.angularRateBody = [0, RELEASE_PITCH_RATE, 0]
    d.cat = null
    d.barDown = false
    d.launches++
    d.flyawaySec = FLYAWAY_SEC
    events.push('airborne')
  }
}

/** Speed of a stopped jet the wire is drawing back: slower against more thrust, held still at full power. */
function pullBackSpeed(w: NonNullable<DeckGear['wire']>, throttle: number, dt: number): number {
  const slack = Math.min(1, Math.max(0, 1 - throttle / LAUNCH_THROTTLE))
  const easing = Math.max(0.3, Math.sqrt(2 * PULL_BACK_ACCEL_MS2 * Math.max(0, PULL_BACK_M - w.backM)))
  const target = -Math.min(PULL_BACK_MS * slack, easing), step = PULL_BACK_ACCEL_MS2 * dt
  return w.speedMS + Math.min(step, Math.max(-step, target - w.speedMS))
}

function stepWires(s: AircraftState, d: DeckGear, id: string, throttle: number, before: { positionNED: Vec3; attitudeQuat: AircraftState['attitudeQuat'] }, dt: number, events: DeckEvent[], inUse?: DeckInUse | null): void {
  if (d.wire) {
    const w = d.wire
    const stopped = d.trappedWire === w.index + 1
    const speed = stopped ? pullBackSpeed(w, throttle, dt) : Math.max(0, w.speedMS - w.decel * dt)
    const [n, e] = before.positionNED
    // Brakes and stick make no difference to a jet in the wire, and it cannot climb away.
    setMotion(s, [n + w.dirN * speed * dt, e + w.dirE * speed * dt, Math.max(s.positionNED[2], before.positionNED[2])],
      [w.dirN * speed, w.dirE * speed, Math.max(0, s.velocityNED[2])])
    s.sv[12] = 0
    s.angularRateBody[2] = 0
    if (speed === 0 && w.speedMS > 0) {
      d.trappedWire = w.index + 1
      events.push('stopped')
    }
    w.speedMS = speed
    if (stopped) w.backM -= speed * dt
    if (w.backM >= PULL_BACK_M) {
      d.wire = null
      // Idle thrust would roll an unattended jet up the deck and off the bow.
      s.parkingBrake = true
      events.push('wire_released')
    }
    return
  }
  if (d.hook < 1 || !(s.gearPosition === 1)) return
  const from = hookTip(before, id), to = hookTip(s, id)
  if (-to[2] > CARRIER.deckM + WIRE_HEIGHT_M || !overDeck(to[0], to[1]) || s.altitudeM < CARRIER.deckM) return
  const a = alongLine(LANDING_AREA, from[0], from[1]), b = alongLine(LANDING_AREA, to[0], to[1])
  const speed = Math.hypot(s.velocityNED[0], s.velocityNED[1])
  if (speed < 15 || Math.abs(b.off) > LANDING_HALF_WIDTH_M) return
  // A wire another jet has pulled out is not across the deck to catch.
  const index = WIRES_M.findIndex((w, i) => a.along < w && b.along >= w && !inUse?.wires.has(i))
  if (index >= 0) {
    d.wire = {
      index, speedMS: speed, decel: speed * speed / (2 * RUNOUT_M), backM: 0, dirN: s.velocityNED[0] / speed, dirE: s.velocityNED[1] / speed,
    }
    events.push('wire')
  } else if (!d.bolterCalled && b.along > WIRES_M[3]! && b.along < LANDING_AREA.lengthM) {
    d.bolterCalled = true
    events.push('bolter')
  }
}
