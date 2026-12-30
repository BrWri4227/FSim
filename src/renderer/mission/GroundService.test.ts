/**
 * Rearming and refuelling after a landing, on Open Field with a custom load: the real tick,
 * weapons, ground contact, landing record, HUD lines and mission verdict.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { Scene } from 'three'
import { DT, launchSortie, settle, stubBrowser, type Sortie } from '../../test/casSession'
import { openFieldSortie } from '../../test/casOpenField'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { hasTargetingPod } from '../data/weapons/groundStores'
import { isStoreAttached, spendStoreRound } from '../data/weapons/racks'
import { buildStationLoadout, type StationSelection } from '../data/weapons/stationLoadout'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { computeTotalMass } from '../physics/MassProperties'
import { getGroundClearance } from '../scene/PlaceholderMeshes'
import { HOME, SATELLITES, type Field } from '../scene/Fields'
import { CARRIER } from '../scene/Carrier'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { neutralControls } from '../input/neutralControls'
import { DEFAULT_PREFLIGHT } from '../data/preflight'
import type { ControlInputs } from '../types/aircraft'
import type { FlightResult } from '../types/mission'
import type { LoadedStore } from '../types/weapons'
import { casStartScenario } from '../ui/CasBriefingScreen'
import { Navigator } from './Excursion'
import { LandingRecord } from './Practice'
import { OPEN_FIELD } from './scenarios'
import { PASS_QUIET_SEC } from './cas/CasBda'
import { atServicePoint, GroundService, SERVICE_STOP_MS, SESSION_SERVICE, SOLO_SERVICE, type ServiceSample, type ServiceTimes } from './GroundService'

const REARM_SEC = SOLO_SERVICE.rearmSec

/** A load no preset builds. */
const LOAD: StationSelection = { W2: 'targeting_pod', W3: 'mk82*3', E3: 'mk82*3', W4: 'hydra70_wp' }
const stores = (load = LOAD): LoadedStore[] => buildStationLoadout(A10C, load).stores
const GUN_ROUNDS = A10C.gunSpec!.totalRounds

/** Give a launched sortie the real landing record, HUD lines and tower. */
function wireAirfield(s: Pick<Sortie, 'flight' | 'hud'>) {
  delete s.flight.updatePractice
  s.flight.landingRecord = new LandingRecord()
  s.flight.nav = new Navigator()
  s.flight.towerCalls = new Set<string>()
  const setPracticeLines = vi.fn()
  Object.assign(s.hud, { setPracticeLines })
  return () => (setPracticeLines.mock.lastCall?.[0] ?? []) as string[]
}

/** Put the jet somewhere, level and heading north. */
function setJet(s: Pick<Sortie, 'player'>, north: number, east: number, aboveM: number, velocity: [number, number, number]) {
  const position: [number, number, number] = [north, east, -(getTerrainHeightAtNED([north, east, 0]) + aboveM)]
  Object.assign(s.player.state, {
    positionNED: position, velocityNED: velocity, attitudeQuat: [1, 0, 0, 0], angularRateBody: [0, 0, 0],
    sv: [...position, ...velocity, 1, 0, 0, 0, 0, 0, 0], onGround: false, lastTouchdownSinkMS: null,
    gearDown: true, gearPosition: 1, gearCollapsed: false,
  })
}

function groundHandling(s: Pick<Sortie, 'player' | 'controls' | 'run' | 'flight'>) {
  const controls = s.controls as Partial<ControlInputs>
  const speed = () => Math.hypot(s.player.state.velocityNED[0], s.player.state.velocityNED[1])
  const runSec = (sec: number) => s.run(Math.round(sec / DT))
  /** Fly, then settle onto a runway with the brakes off. */
  const touchDown = async (field: Field = HOME, { sinkMS = 1, eastM = 0 } = {}) => {
    controls.brakeHeld = false
    controls.fireGun = false
    // Long enough airborne that the landing record does not take this for a bounce.
    setJet(s, field.north - 1500, field.east + eastM, 200, [70, 0, 0])
    await runSec(6)
    setJet(s, field.north - 1400, field.east + eastM, getGroundClearance(A10C.id, true) + 0.1, [30, 0, sinkMS])
    for (let i = 0; i < 120 && !s.player.state.onGround; i++) await s.run(1)
    expect(s.player.state.onGround).toBe(true)
  }
  /** Brake to a stop; the countdown may already have started when this returns. */
  const brake = async () => {
    controls.brakeHeld = true
    for (let i = 0; i < 4000 && speed() > 0.9; i++) await s.run(1)
    expect(speed()).toBeLessThanOrEqual(1)
  }
  const land = async (field: Field = HOME) => {
    await touchDown(field)
    await brake()
  }
  return { speed, runSec, touchDown, brake, land }
}

async function rearmSortie(load: StationSelection = LOAD) {
  const s = await openFieldSortie({ judged: true, stores: stores(load) })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const lines = wireAirfield(s)
  const launch = structuredClone(s.player.state.loadedStores)
  const ordnance = () => s.player.state.loadedStores.filter(store => store.category !== 'TGP_POD')
  const roundsLeft = () => ordnance().reduce((n, store) => n + store.remainingRounds, 0)
  /** Expend every bomb, rocket and gun round through the triggers. */
  const deplete = async () => {
    const controls = s.controls as Partial<ControlInputs>
    s.aim.at = s.clear
    for (let i = 0; i < 40 && roundsLeft() > 0; i++) {
      if (s.player.getSelectedWeaponName() === 'GUN') s.player.cycleWeapon()
      controls.fireMissile = true
      await s.fly(1)
      controls.fireMissile = false
      await s.fly(1)
    }
    s.controls.fireGun = true
    await s.flySec(22)
    s.controls.fireGun = false
    expect([roundsLeft(), s.player.gun.getRoundsRemaining()]).toEqual([0, 0])
  }
  const results = (): FlightResult[] => s.onComplete.mock.calls.map(call => call[0] as FlightResult)
  const wait = (sec: number) => vi.advanceTimersByTimeAsync(sec * 1000)
  return { ...s, ...groundHandling(s), lines, launch, roundsLeft, deplete, results, wait }
}

beforeEach(() => stubBrowser())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('rearming at home', () => {
  it('restores the flown load after a safe stop and carries the same sortie on', async () => {
    const s = await rearmSortie()
    const tracker = s.flight.missionTracker
    const bda = s.flight.casBda
    await s.deplete()
    expect(s.results()).toEqual([])

    await s.land()
    await s.runSec(3)
    expect(s.lines()).toContainEqual(expect.stringMatching(/^REARMING [1-9] S/))
    expect(s.roundsLeft()).toBe(0)
    const reports = s.said()

    await s.runSec(8)
    expect(s.player.state.loadedStores).toEqual(s.launch)
    expect(s.player.gun.getRoundsRemaining()).toBe(GUN_ROUNDS)
    expect(s.player.state.totalMassKg).toBeGreaterThan(A10C.mass.emptyMassKg)
    expect(s.hud.showCaption).toHaveBeenCalledWith('REARMED', 1)
    expect(s.lines().join()).not.toMatch(/REARM/)
    expect(s.flight.missionTracker).toBe(tracker)
    expect(s.flight.casBda).toBe(bda)
    expect(s.said()).toEqual(reports)
    expect(s.em.getGroundTargets()).toEqual(expect.arrayContaining(s.units))
    expect(s.results()).toEqual([])

    // Back to the same vehicles with the restored gun.
    await s.burst(s.place(s.truck), 90)
    await s.flySec(2)
    expect(s.truck.state.destroyed).toBe(true)
    expect(s.player.gun.getRoundsRemaining()).toBeLessThan(GUN_ROUNDS)
  })

  it('gives nothing to a jet parked at the runway start', async () => {
    const s = await launchSortie(casStartScenario(OPEN_FIELD, 'runway'), { weapons: true, judged: true, stores: stores() })
    const lines = wireAirfield(s)
    const ground = groundHandling(s)
    ;(s.controls as Partial<ControlInputs>).brakeHeld = true
    s.controls.fireGun = false
    s.player.state.loadedStores.find(store => store.weaponId === 'mk82')!.remainingRounds = 0
    await ground.runSec(20)
    expect(ground.speed()).toBeLessThanOrEqual(1)
    expect(lines().join()).not.toMatch(/REARM/)
    expect(s.player.state.loadedStores.find(store => store.weaponId === 'mk82')!.remainingRounds).toBe(0)
  })
})

/** A landed jet with one bomb rack partly spent, and the things that may happen to its service. */
async function parkedSortie() {
  const s = await rearmSortie()
  const rack = () => s.player.state.loadedStores.find(store => store.weaponId === 'mk82')!
  const spend = () => spendStoreRound(rack())
  const restored = () => rack().remainingRounds === 3
  const rearming = () => s.lines().some(line => line.startsWith('REARMING'))
  /** Land with a bomb gone and wait until the countdown is nearly over. */
  const almostServed = async () => {
    spend()
    await s.land()
    await s.runSec(REARM_SEC - 2)
    expect([rearming(), restored()]).toEqual([true, false])
  }
  return { ...s, rack, spend, restored, rearming, almostServed }
}

/** The jet and its service alone, fed exact samples. */
function bench(player = new PlayerAircraft(A10C, stores(), new Scene(), true, false), times?: ServiceTimes) {
  const rearm = new GroundService(player, times)
  const touchdown = { offsetM: 0, thresholdM: 500, bounces: 0, goArounds: 0, sinkMS: 1, gearIntact: true }
  const sample = (over: Partial<ServiceSample> = {}, velocityNED: [number, number, number] = [0, 0, 0]): ServiceSample => ({
    jet: { positionNED: [0, 0, -52], velocityNED, onGround: true, ejected: false },
    aglM: 2, safe: true, touchdown, open: true, ...over,
  })
  const fly = () => rearm.update(DT, sample({
    jet: { positionNED: [0, 0, -300], velocityNED: [150, 0, 0], onGround: false, ejected: false },
    aglM: 250, safe: false,
  }))
  return { player, rearm, touchdown, sample, fly }
}

describe('the limits of a service', () => {
  it('allows exactly the stopping speed and no more', () => {
    const b = bench()
    b.fly()
    b.rearm.update(DT, b.sample({}, [SERVICE_STOP_MS + 0.001, 0, 0]))
    expect(b.rearm.line).toBe('REARM AND REFUEL   STOP TO BEGIN')
    b.rearm.update(DT, b.sample({}, [0.6 * SERVICE_STOP_MS, -0.8 * SERVICE_STOP_MS, 0]))
    expect(b.rearm.line).toMatch(/^REARMING 10 S/)
  })

  it('ends at ten seconds and not a tick sooner', () => {
    const b = bench()
    b.fly()
    const ticks = Math.round(REARM_SEC / DT)
    for (let i = 1; i < ticks; i++) expect(b.rearm.update(DT, b.sample())).toBeNull()
    expect(b.rearm.line).toMatch(/^REARMING 1 S/)
    expect(b.rearm.update(DT, b.sample())).toBe('REARMED')
    expect(b.rearm.line).toBeNull()
  })

  it('counts a height of thirty metres or less as never having flown', () => {
    const b = bench()
    b.rearm.update(DT, b.sample({
      jet: { positionNED: [0, 0, -80], velocityNED: [70, 0, 0], onGround: false, ejected: false }, aglM: 30,
    }))
    expect(b.rearm.update(REARM_SEC, b.sample())).toBeNull()
  })

  it('cancels when the pilot moves, and counts again from the start at the next stop', async () => {
    const s = await parkedSortie()
    await s.almostServed()
    s.player.state.velocityNED = [3, 0, 0]
    s.player.state.sv.splice(3, 3, 3, 0, 0)
    await s.run(1)
    expect(s.flight.groundService.line).toBe('REARM AND REFUEL   STOP TO BEGIN')
    await s.brake()
    await s.runSec(REARM_SEC - 2)
    expect(s.restored()).toBe(false)
    await s.runSec(3)
    expect(s.restored()).toBe(true)
  })

  it('cancels on the grass and starts again back on the pavement', async () => {
    const s = await parkedSortie()
    await s.almostServed()
    const shift = async (eastM: number) => {
      s.player.state.positionNED[1] += eastM
      s.player.state.sv[1]! += eastM
      await s.runSec(1)
    }
    await shift(120)
    expect(s.rearming()).toBe(false)
    await s.runSec(5)
    expect(s.restored()).toBe(false)
    await shift(-120)
    await s.runSec(REARM_SEC - 3)
    expect(s.restored()).toBe(false)
    await s.runSec(3)
    expect(s.restored()).toBe(true)
  })

  it('gives nothing for a touch and go', async () => {
    const s = await parkedSortie()
    s.spend()
    await s.touchDown()
    await s.runSec(1)
    setJet(s, HOME.north, HOME.east, 300, [150, 0, 0])
    await s.runSec(REARM_SEC + 2)
    expect([s.rearming(), s.restored()]).toEqual([false, false])
  })

  it('gives nothing after a hard landing', async () => {
    const s = await parkedSortie()
    s.spend()
    await s.touchDown(HOME, { sinkMS: 7 })
    ;(s.controls as Partial<ControlInputs>).brakeHeld = true
    await s.runSec(60)
    expect([s.rearming(), s.restored()]).toEqual([false, false])
  })

  it('serves at another airfield too', async () => {
    const s = await parkedSortie()
    s.spend()
    await s.land(SATELLITES[0])
    await s.runSec(REARM_SEC + 2)
    expect(s.restored()).toBe(true)
  })

  it('freezes while the game is paused', async () => {
    const s = await parkedSortie()
    await s.almostServed()
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    delete s.flight.loop
    Object.assign(s.flight, { drawFrame: vi.fn(), awayTimer: null, lastTime: 0, accumulator: 0, paused: true })
    s.flight.inputManager.getFrameActions = () => ({})
    let now = 0
    const frames = (sec: number) => { for (let i = 0; i < sec * 10; i++) s.flight.loop(now += 100) }
    frames(30)
    expect(s.restored()).toBe(false)
    s.flight.paused = false
    frames(3)
    expect(s.restored()).toBe(true)
  })

  it.each([
    ['the pilot leaves the sortie', (s: Sortie) => { s.flight.missionAbortRequested = true }],
    ['the pilot is out of the jet', (s: Sortie) => { s.player.state.ejected = true }],
    ['the session is torn down', (s: Sortie) => { s.flight.dispose() }],
  ])('is dropped when %s', async (_, happens) => {
    const s = await parkedSortie()
    await s.almostServed()
    happens(s)
    await s.runSec(3)
    expect(s.restored()).toBe(false)
  })

  it('is closed while a won mission is decided, and open again after Continue Flying', async () => {
    const s = await parkedSortie()
    await s.almostServed()
    s.impact()
    s.kill(...s.tanks, s.truck)
    await s.runSec(3)
    expect(s.flight.casWon).toBe(true)
    expect([s.rearming(), s.restored()]).toEqual([false, false])

    // The last report is heard, the debrief comes, and the pilot flies home again.
    await s.runSec(PASS_QUIET_SEC)
    await s.wait(0)
    s.radio.end(s.reports()[0]!)
    await settle()
    await s.runSec(3)
    await s.wait(10)
    expect(s.results().map(r => r.outcome)).toEqual(['success'])
    s.flight.continueFlying()
    await s.land()
    await s.runSec(REARM_SEC + 2)
    expect(s.restored()).toBe(true)
  })
})

describe('repeated visits', () => {
  it('serves each landing once, and two landings twice', async () => {
    const s = await parkedSortie()
    await s.almostServed()
    await s.runSec(3)
    expect(s.restored()).toBe(true)

    s.spend()
    await s.runSec(REARM_SEC * 2)
    expect([s.rearming(), s.restored()]).toEqual([false, false])

    await s.land()
    await s.runSec(REARM_SEC + 1)
    expect(s.restored()).toBe(true)
  })

  it('reports the gun rounds fired across every load', async () => {
    const s = await parkedSortie()
    s.flight.sortieStats = { onTick: vi.fn(), onIncomingMissile: vi.fn(), finalize: (totals: object) => totals }
    const shoot = async () => {
      const before = s.player.gun.getRoundsRemaining()
      await s.burst(s.clear, 30)
      return before - s.player.gun.getRoundsRemaining()
    }
    const first = await shoot()
    await s.land()
    await s.runSec(REARM_SEC + 1)
    expect(s.player.gun.getRoundsRemaining()).toBe(GUN_ROUNDS)
    const second = await shoot()
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await s.wait(2)
    expect(first).toBeGreaterThan(0)
    expect((s.results()[0]!.stats as { gunRoundsFired: number }).gunRoundsFired).toBe(first + second)
  })

  it('leaves a bomb still falling to land and be reported', async () => {
    const s = await parkedSortie()
    await s.almostServed()
    s.bomb('mk82', s.place(s.truck), 3000)
    await s.runSec(3)
    expect(s.restored()).toBe(true)
    expect(s.player.bombs.outstandingCount).toBe(1)
    await s.runSec(40)
    expect(s.truck.state.destroyed).toBe(true)
    expect(s.said().join()).toMatch(/truck destroyed/)
  })

  it('tells the landed pilot about the service', async () => {
    const s = await parkedSortie()
    s.spend()
    await s.land()
    await s.runSec(3)
    const tower = s.audioManager.speakUtterance.mock.calls.map(call => String(call[0]))
    expect(tower).toContain('Home ground. Welcome back. Stop to rearm and refuel.')
  })
})

describe('fuel and countermeasures', () => {
  it('refuels after rearming, at a steady rate, and says when it is done', () => {
    const b = bench()
    const full = b.player.launchFuelKg
    b.player.state.fuelKg = 0
    b.fly()
    expect(b.rearm.update(REARM_SEC, b.sample())).toBe('REARMED')
    expect(b.player.totalFuelKg).toBe(0)
    b.rearm.update(SOLO_SERVICE.refuelSec / 2, b.sample())
    expect(b.player.totalFuelKg).toBeCloseTo(full / 2, 6)
    expect(b.rearm.line).toBe('REFUELING 50%   TAXI WHEN READY')
    expect(b.rearm.update(SOLO_SERVICE.refuelSec / 2, b.sample())).toBe('REFUELED')
    expect(b.player.totalFuelKg).toBeCloseTo(full, 6)
    expect(b.rearm.line).toBeNull()
  })

  it('lets the pilot leave with part of the fuel, and carries on at the next stop', () => {
    const b = bench()
    b.player.state.fuelKg = 0
    b.fly()
    b.rearm.update(REARM_SEC, b.sample())
    b.rearm.update(6, b.sample())
    const part = b.player.totalFuelKg
    b.rearm.update(5, b.sample({}, [8, 0, 0]))
    expect(b.player.totalFuelKg).toBe(part)
    expect(b.rearm.line).toBeNull()
    // Off the runway onto the apron, where no landing is judged any more.
    const apron = b.sample({ safe: false })
    apron.jet.positionNED = [100, 400, -52]
    b.rearm.update(6, apron)
    expect(b.player.totalFuelKg).toBeCloseTo(part * 2, 6)
  })

  it('gives back the fuel load chosen for the flight, not a full one, and fills the tanks', () => {
    const [left, right] = F16C.hardpoints.filter(hp => hp.compatibleTypes.includes('FUEL_TANK'))
    const player = new PlayerAircraft(
      F16C, buildStationLoadout(F16C, { [left!.id]: 'tank370', [right!.id]: 'tank370' }).stores, new Scene(), true, false,
      { ...DEFAULT_PREFLIGHT, fuelFraction: 0.5 })
    const launch = structuredClone(player.state.loadedStores)
    const b = bench(player)
    player.state.fuelKg = 300
    const [kept, gone] = player.state.loadedStores
    kept!.massKg -= 1100
    kept!.fuelKg = 0
    gone!.remainingRounds = 0
    gone!.jettisoned = true
    b.fly()
    b.rearm.update(REARM_SEC, b.sample())
    expect(b.rearm.update(SOLO_SERVICE.refuelSec, b.sample())).toBe('REFUELED')
    expect(player.state.fuelKg).toBeCloseTo(F16C.mass.fuelCapacityKg / 2, 6)
    expect(player.state.loadedStores).toEqual(launch)
  })

  it('starts engines that ran dry, and not one that was shot out', () => {
    const player = new PlayerAircraft(A10C, stores(), new Scene(), true, false)
    player.damage.engines[1]!.failed = true
    player.state.fuelKg = 0
    player.state.loadedStores.forEach(store => { store.fuelKg = undefined })
    player.update(DT, neutralControls({ throttle: 0 }), [])
    expect(player.damage.engineFailed).toBe(true)
    player.refuel(100)
    expect(player.damage.engines.map(e => e.failed)).toEqual([false, true])
    expect(player.damage.engineFailed).toBe(false)
  })

  it('restocks flares and chaff, and still counts the ones dropped', () => {
    const b = bench()
    const { flareCount, chaffCount } = b.player.cmds
    b.player.cmds.flareCount -= 7
    b.player.cmds.chaffCount -= 4
    b.fly()
    b.rearm.update(REARM_SEC, b.sample())
    expect([b.player.cmds.flareCount, b.player.cmds.chaffCount]).toEqual([flareCount, chaffCount])
    b.player.cmds.flareCount -= 2
    expect(b.rearm.expended()).toEqual({ gunRoundsFired: 0, flaresUsed: 9, chaffUsed: 4 })
  })

  it('keeps the count right when the stores are refused', () => {
    const b = bench()
    b.player.cmds.flareCount -= 3
    b.player.state.loadedStores.pop()
    b.fly()
    expect(b.rearm.update(REARM_SEC, b.sample())).toBe('REARM REFUSED')
    expect(b.rearm.expended()).toMatchObject({ gunRoundsFired: 0, flaresUsed: 3 })
  })
})

describe('in a session', () => {
  it('takes half the time', () => {
    const b = bench(undefined, SESSION_SERVICE)
    b.player.state.fuelKg = 0
    b.fly()
    expect(b.rearm.update(4.9, b.sample())).toBeNull()
    expect(b.rearm.update(0.1, b.sample())).toBe('REARMED')
    expect(b.rearm.update(15, b.sample())).toBe('REFUELED')
  })

  it('drops the service with the jet, and keeps the count of what that jet used', () => {
    const b = bench()
    b.fly()
    b.rearm.update(1, b.sample())
    b.player.cmds.flareCount -= 5
    b.rearm.newJet()
    b.player.respawn()
    expect(b.rearm.line).toBeNull()
    // The old landing is still the last one on record.
    expect(b.rearm.update(REARM_SEC, b.sample())).toBeNull()
    expect(b.rearm.expended().flaresUsed).toBe(5)
  })
})

it('works on pavement and on the ship, and nowhere else', () => {
  expect(atServicePoint(HOME.north, HOME.east)).toBe(true)
  expect(atServicePoint(100, 400)).toBe(true) // The apron.
  expect(atServicePoint(100, 120)).toBe(false) // Grass between the runway and the taxiway.
  for (const field of SATELLITES) {
    expect(atServicePoint(field.north, field.east)).toBe(true)
    expect(atServicePoint(field.north, field.east + 150)).toBe(true)
    expect(atServicePoint(field.north + 400, field.east + 150)).toBe(false)
  }
  expect(atServicePoint(CARRIER.north, CARRIER.east)).toBe(true)
  expect(atServicePoint(CARRIER.north + 400, CARRIER.east)).toBe(false)
})

describe('the load put back', () => {
  const MIXED: StationSelection = {
    W1: 'aim9x*2', W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3', W4: 'hydra70_wp', CL: 'gbu38', E1: 'aim9x',
  }

  it('brings back jettisoned racks, spent pods and the targeting pod, with their meshes', async () => {
    const s = await rearmSortie(MIXED)
    const meshes = () => [...(s.player['storeMeshes'] as Map<string, { visible: boolean }>).values()]
      .map(mesh => mesh.visible)
    const mass = () => computeTotalMass(A10C, 0, s.player.state.loadedStores)
    const launchMass = mass()
    const launchSelection = s.player.getSelectedWeaponName()
    const pod = s.player.state.loadedStores.find(store => store.weaponId === 'hydra70_wp')!
    for (let i = 0; i < 7; i++) spendStoreRound(pod)
    const controls = s.controls as Partial<ControlInputs>
    controls.jettisonStores = true
    await s.fly(1)
    controls.jettisonStores = false
    expect(s.player.state.loadedStores.some(isStoreAttached)).toBe(false)
    expect(hasTargetingPod(A10C, s.player.state.loadedStores)).toBe(false)

    await s.land()
    await s.runSec(REARM_SEC + 1)
    expect(s.player.state.loadedStores).toEqual(s.launch)
    expect(mass()).toBeCloseTo(launchMass, 9)
    expect(hasTargetingPod(A10C, s.player.state.loadedStores)).toBe(true)
    expect(meshes()).toEqual(s.launch.map(() => true))
    expect(s.player.getSelectedWeaponName()).toBe(launchSelection)
  })

  it('hangs the flown load again each time, sharing nothing with it', () => {
    const b = bench()
    const launch = structuredClone(b.player.state.loadedStores)
    for (let visit = 0; visit < 2; visit++) {
      for (const store of b.player.state.loadedStores) {
        spendStoreRound(store)
        // A copy that shared its rack with the manifest would corrupt it.
        if (store.mount) Object.assign(store.mount, { roundMassKg: 0 })
      }
      b.fly()
      // Each visit is a new landing.
      expect(b.rearm.update(REARM_SEC, b.sample({ touchdown: { ...b.touchdown } }))).toBe('REARMED')
      expect(b.player.state.loadedStores).toEqual(launch)
    }
  })

  it('starts a retried sortie with everything, from the same loadout', () => {
    const load = stores()
    const first = new PlayerAircraft(A10C, load, new Scene(), true, false)
    for (const store of first.state.loadedStores) spendStoreRound(store)
    const retry = new PlayerAircraft(A10C, load, new Scene(), true, false)
    expect(retry.state.loadedStores).toEqual(stores())
  })

  it('keeps the fuel aboard: a tank still hung as it is, a jettisoned one dry', () => {
    const [left, right] = F16C.hardpoints.filter(hp => hp.compatibleTypes.includes('FUEL_TANK'))
    const player = new PlayerAircraft(
      F16C, buildStationLoadout(F16C, { [left!.id]: 'tank370', [right!.id]: 'tank370' }).stores,
      new Scene(), true, false)
    const snapshot = player.snapshotLoadout()
    const [kept, gone] = player.state.loadedStores
    kept!.massKg -= 400
    kept!.fuelKg! -= 400
    gone!.remainingRounds = 0
    gone!.jettisoned = true
    const fuel = player.totalFuelKg
    expect(player.restoreLoadout(snapshot)).toBe(true)
    expect(player.totalFuelKg).toBe(fuel)
    const after = player.state.loadedStores
    expect(after.map(store => [store.remainingRounds, store.fuelKg, store.massKg])).toEqual([
      [1, 700, 840], [1, 0, 140],
    ])
  })

  it('restores a fighter that launched with its default missiles', () => {
    const player = new PlayerAircraft(F16C, [], new Scene(), true, false)
    const launch = structuredClone(player.state.loadedStores)
    const snapshot = player.snapshotLoadout()
    expect(launch.length).toBeGreaterThan(0)
    for (const store of player.state.loadedStores) spendStoreRound(store)
    expect(player.restoreLoadout(snapshot)).toBe(true)
    expect(player.state.loadedStores).toEqual(launch)
  })

  it.each<[string, (snapshot: LoadedStore[]) => void]>([
    ['an unknown store', load => { load[1]!.weaponId = 'nuke' }],
    ['an unknown station', load => { load[1]!.hardpointId = 'Z9' }],
    ['one station twice', load => { load[2] = { ...load[1]! } }],
    ['a rack larger than the station takes', load => { Object.assign(load[1]!.mount!, { capacity: 4 }) }],
    ['more rounds than the rack holds', load => { load[1]!.remainingRounds = 4 }],
    ['a negative count', load => { load[2]!.remainingRounds = -1 }],
    ['a store of another kind', load => { load[1]!.category = 'LGB' }],
  ])('rejects %s and leaves the jet as it was', (_, tamper) => {
    const player = new PlayerAircraft(A10C, stores(), new Scene(), true, false)
    const snapshot = player.snapshotLoadout()
    for (const store of player.state.loadedStores) spendStoreRound(store)
    const held = player.state.loadedStores
    const before = structuredClone(held)
    tamper(snapshot)
    expect(player.restoreLoadout(snapshot)).toBe(false)
    expect(player.state.loadedStores).toBe(held)
    expect(held).toEqual(before)
  })
})
