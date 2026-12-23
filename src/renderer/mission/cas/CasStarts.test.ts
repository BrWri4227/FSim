/**
 * Both CAS starts on the real launch, spawn and tick paths: navigation is up at
 * once, and line 1 waits for the jet to be at the IP. Sim time is the ticks run
 * here; the radio is a stand-in that records each call.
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

import type { ScenarioDescriptor } from '../../types/mission'
import { casStartScenario, type CasStart } from '../../ui/CasBriefingScreen'
import { DT, fakeRadio, launchSortie, settle, stubBrowser, type Sortie } from '../../../test/casSession'
import { DEPOT_RIDGE, OPEN_FIELD, TIMBER_EDGE } from '../scenarios'
import { recommendedLoadout } from '../../ui/CasBriefingScreen'
import { depotSortie } from '../../../test/casDepot'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import type { FlightResult } from '../../types/mission'
import { briefLines, mapGrid } from './Brief'
import { END_PAUSE_SEC, PASS_QUIET_SEC } from './CasBda'
import { AIR_BRIEF_DELAY_SEC, BriefSequencer, IP_ARRIVAL_M } from './BriefSequencer'

const BRIEF = OPEN_FIELD.brief!
const LINE_1 = briefLines(BRIEF)[0]!
const IP = BRIEF.ip

/** A sortie whose jet is placed relative to the IP. */
async function launch(scenario: ScenarioDescriptor) {
  const sortie = await launchSortie(scenario)
  /** Put the jet `south` metres short of the IP, on the ground or 300 m above it. */
  const place = (south: number, airborne: boolean) => sortie.placeAt(IP.north - south, IP.east, airborne)
  return { ...sortie, place }
}

const start = (kind: CasStart) => launch(casStartScenario(OPEN_FIELD, kind))
const GRACE_TICKS = AIR_BRIEF_DELAY_SEC / DT

beforeEach(stubBrowser)
afterEach(() => vi.unstubAllGlobals())

describe.each(['air', 'runway'] as const)('the %s start', kind => {
  it('has the steerpoints, map and card up before anything is said', async () => {
    const s = await start(kind)

    expect(s.nav.route.map(p => p.name)).toEqual(['IP Granite', 'TGT'])
    expect(s.desk.setTasking.mock.lastCall![0]).toMatchObject({ ip: IP })
    expect(s.flight.kneeboard).not.toBeNull()
    expect(s.flight.briefing.brief).toBe(BRIEF)
    expect(s.flight.briefing.started).toBe(false)
    expect(s.flight.briefing.delivered).toEqual([])
    expect(s.heard()).toEqual([])
  })

  it('shows the phase banner and leaves the voice to the JTAC', async () => {
    const s = await start(kind)
    expect(s.hud.notifyPhase).toHaveBeenCalledOnce()
    expect(s.audioManager.speakUtterance).not.toHaveBeenCalled()
  })
})

describe('the air start', () => {
  it('speaks line 1 once, after three seconds of sim time', async () => {
    const s = await start('air')
    await s.run(GRACE_TICKS - 1)
    expect(s.heard()).toEqual([])
    await s.run(1)
    expect(s.heard()).toEqual([LINE_1.text])
    expect(s.flight.briefing.started).toBe(true)
    await s.run(600)
    expect(s.heard()).toEqual([LINE_1.text])
  })

  it('does not count time the sim is not running', async () => {
    const s = await start('air')
    await s.run(GRACE_TICKS / 2)
    await new Promise(done => setTimeout(done, 20)) // paused: no ticks
    expect(s.heard()).toEqual([])
    await s.run(GRACE_TICKS / 2)
    expect(s.heard()).toEqual([LINE_1.text])
  })

  it('is not hurried by Say Again, which repeats it once it has begun', async () => {
    const s = await start('air')
    s.controls.sayAgain = true
    await s.run(2)
    expect(s.heard()).toEqual([])
    s.controls.sayAgain = false
    await s.run(GRACE_TICKS)
    expect(s.heard()).toEqual([LINE_1.text])
    s.controls.sayAgain = true
    await s.run(1)
    expect(s.heard()).toEqual([LINE_1.text, LINE_1.text])
  })

  it('waits for arrival when the start is nowhere near the IP', async () => {
    const far: ScenarioDescriptor = {
      ...OPEN_FIELD,
      playerSpawn: { positionNED: [IP.north - IP_ARRIVAL_M - 500, IP.east, -1500], velocityNED: [150, 0, 0] },
    }
    const s = await launch(far)
    await s.run(GRACE_TICKS * 2)
    expect(s.heard()).toEqual([])
    s.place(IP_ARRIVAL_M, true)
    await s.run(1)
    expect(s.heard()).toEqual([LINE_1.text])
  })
})

describe('the runway start', () => {
  it('speaks nothing on the ground, even within range of the IP', async () => {
    const s = await start('runway')
    await s.run(GRACE_TICKS * 2)
    s.place(100, false)
    await s.run(60)
    expect(s.heard()).toEqual([])
  })

  it('speaks on the first entry within 3 km after departure, and only then', async () => {
    const s = await start('runway')
    s.place(IP_ARRIVAL_M + 2000, true)
    await s.run(GRACE_TICKS * 2)
    expect(s.heard()).toEqual([])
    s.place(IP_ARRIVAL_M + 0.5, true)
    await s.run(2)
    expect(s.heard()).toEqual([])
    s.place(IP_ARRIVAL_M, true)
    await s.run(1)
    expect(s.heard()).toEqual([LINE_1.text])

    s.place(IP_ARRIVAL_M + 2000, true)
    await s.run(10)
    s.place(0, true)
    await s.run(10)
    expect(s.heard()).toEqual([LINE_1.text])
  })

  it('leaves the weapons alone while the brief is still waiting', async () => {
    const s = await start('runway')
    await s.run(1)
    expect(s.flew.mock.calls[0]![1]).toMatchObject({ fireGun: true })
    expect(s.flight.briefing.started).toBe(false)
  })
})

describe('the arrival latch', () => {
  it.each([
    ['the tasking has ended', (s: Sortie) => s.flight.endTasking()],
    ['the session is disposed', (s: Sortie) => s.flight.dispose()],
    ['the pilot is out of the jet', (s: Sortie) => { s.player.state.ejected = true }],
    ['the mission is over', (s: Sortie) => { s.flight.completionScheduled = true }],
    ['the pilot flies on after winning', (s: Sortie) => { s.flight.missionAccomplished = true }],
  ])('says nothing once %s', async (_case, end) => {
    const s = await start('air')
    s.place(0, true)
    end(s)
    await s.run(GRACE_TICKS * 2)
    expect(s.heard()).toEqual([])
  })

  it('is new for a retry, and the old sortie stays quiet', async () => {
    const first = await start('air')
    await first.run(GRACE_TICKS)
    first.flight.dispose()
    const second = await start('air')
    await second.run(GRACE_TICKS)
    first.radio.finish()
    await first.run(GRACE_TICKS)

    expect(first.heard()).toEqual([LINE_1.text])
    expect(second.heard()).toEqual([LINE_1.text])
  })

  it('does not hold back a replacement tasking, and a held one is replaced whole', async () => {
    const radio = fakeRadio()
    const sequencer = new BriefSequencer(radio)
    sequencer.hold(BRIEF, { north: 0, east: 0, airborne: false })
    const next = { ...BRIEF, jtac: 'Axe 31' }
    sequencer.start(next)
    await settle()
    expect(sequencer.started).toBe(true)
    sequencer.tick(DT, { north: IP.north, east: IP.east, airborne: true })
    await settle()
    expect(radio.calls.map(call => call.text)).toEqual([briefLines(next)[0]!.text])
  })
})

it('places the same units under the same sky for both starts', async () => {
  const where = (s: Sortie) =>
    s.em.getGroundTargets().map(u => [u.entityId, [...u.state.positionNED]])
  const air = await start('air')
  const runway = await start('runway')

  expect(where(air)).toHaveLength(4)
  expect(where(runway)).toEqual(where(air))
  expect(runway.flight.scenario.weather).toBe(air.flight.scenario.weather)
  expect(runway.flight.scenario.timeOfDay).toBe(air.flight.scenario.timeOfDay)
  expect(air.player.state.positionNED).not.toEqual(runway.player.state.positionNED)
})

describe('Timber Edge from either start', () => {
  const where = (s: Sortie) => s.em.getGroundTargets().map(u => [u.entityId, u.role, [...u.state.positionNED]])

  it('places the first tasking only, with IP Flint up and the laser code loaded', async () => {
    const [first, second] = TIMBER_EDGE.cas!.tasks
    const air = await launchSortie(casStartScenario(TIMBER_EDGE, 'air'))
    const runway = await launchSortie(casStartScenario(TIMBER_EDGE, 'runway'))
    expect(where(air).map(([id]) => id)).toEqual(first!.roster.map(u => u.id))
    expect(where(runway)).toEqual(where(air))
    expect(second!.roster.length).toBeGreaterThan(0)
    for (const s of [air, runway]) {
      expect(s.nav.route.map(p => p.name)).toEqual(['IP Flint', 'TGT'])
      expect(s.flight.briefing.brief).toBe(first!.brief)
      expect(s.heard()).toEqual([])
    }
  })
})

describe('Depot Ridge from either start', () => {
  const where = (s: Sortie) => s.em.getGroundTargets().map(u => [u.entityId, u.role, [...u.state.positionNED]])

  it('places the same units, with the steerpoints up and Line 6 on the depot', async () => {
    const air = await launchSortie(casStartScenario(DEPOT_RIDGE, 'air'))
    const runway = await launchSortie(casStartScenario(DEPOT_RIDGE, 'runway'))
    expect(where(air)).toHaveLength(9)
    expect(where(runway)).toEqual(where(air))

    const targets = air.em.getGroundTargets().filter(u => u.role === 'TARGET')
    const mean = (axis: 0 | 1) => targets.reduce((sum, u) => sum + u.state.positionNED[axis]!, 0) / targets.length
    for (const s of [air, runway]) {
      expect(s.nav.route.map(p => p.name)).toEqual(['IP Slate', 'TGT'])
      const lines = briefLines(s.flight.briefing.brief)
      expect(lines[5]!.value).toBe(mapGrid({ north: mean(0), east: mean(1) }))
      expect(lines[6]!.value).toBe('None, grid only')
      expect(lines[7]!.value).toBe('East 700 m')
      expect(lines[8]!.value).toBe('West to IP Cobalt')
      expect(s.heard()).toEqual([])
    }
    expect(air.player.state.positionNED).not.toEqual(runway.player.state.positionNED)
  })

  it('is finished by the recommended Bombs load, with the air defences still alive', async () => {
    const stores = buildStationLoadout(A10C, recommendedLoadout(DEPOT_RIDGE.cas!).stations).stores
    const rounds = (id: string) =>
      stores.filter(st => st.weaponId === id).reduce((sum, st) => sum + st.remainingRounds, 0)
    expect([rounds('mk82'), rounds('gbu12'), rounds('gbu38')]).toEqual([6, 2, 1])
    const s = await depotSortie({ judged: true, stores })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    // The JDAM goes to the briefed coordinates, not to where the test knows the shelter is.
    const jdam = s.player.state.loadedStores.find(st => st.weaponId === 'gbu38')!
    const briefed = s.player.attackPoint(jdam)!.pointNED
    s.bomb('gbu38', { north: briefed[0], east: briefed[1] }, 150, briefed)
    await s.flySec(7)
    expect(s.shelter.state.hp).toBeGreaterThan(0)
    expect(s.shelter.state.hp).toBeLessThan(s.shelter.spec.hpMax / 2)

    s.bomb('gbu12', s.place(s.shelter), 150)
    for (const truck of s.trucks) s.bomb('mk82', s.place(truck), 150)
    await s.flySec(7 + PASS_QUIET_SEC)
    await vi.advanceTimersByTimeAsync(0)
    for (const call of s.radio.calls) s.radio.end(call)
    await settle()
    await s.flySec(END_PAUSE_SEC + 1)
    await vi.advanceTimersByTimeAsync(1000)

    expect(s.targets.every(u => u.state.destroyed)).toBe(true)
    expect(s.threats.every(u => !u.state.destroyed)).toBe(true)
    expect(s.friends.map(u => u.state.hp)).toEqual(s.friends.map(u => u.spec.hpMax))
    expect(s.onComplete.mock.calls.map(c => (c[0] as FlightResult).outcome)).toEqual(['success'])
    vi.useRealTimers()
  })
})
