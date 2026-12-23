/**
 * Rearming at home (D-15) on Open Field with a custom load: the real tick,
 * weapons, ground contact, landing record, HUD lines and mission verdict.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { DT, launchSortie, stubBrowser, type Sortie } from '../../../test/casSession'
import { openFieldSortie } from '../../../test/casOpenField'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout, type StationSelection } from '../../data/weapons/stationLoadout'
import { getGroundClearance } from '../../scene/PlaceholderMeshes'
import { HOME, type Field } from '../../scene/Fields'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { ControlInputs } from '../../types/aircraft'
import type { FlightResult } from '../../types/mission'
import type { LoadedStore } from '../../types/weapons'
import { casStartScenario } from '../../ui/CasBriefingScreen'
import { Navigator } from '../Excursion'
import { LandingRecord } from '../Practice'
import { OPEN_FIELD } from '../scenarios'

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
    setJet(s, field.north - 1500, field.east + eastM, 200, [70, 0, 0])
    await s.run(1)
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
