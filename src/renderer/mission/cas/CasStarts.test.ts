/**
 * Both CAS starts on the real launch, spawn and tick paths: navigation is up at
 * once, and line 1 waits for the jet to be at the IP. Then all six launches,
 * each won with real releases from its recommended load and each lost. Sim time
 * is the ticks run here; the radio is a stand-in that records each call. The
 * jet is placed by the test, not flown.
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
import { attacker } from '../../../test/casAttack'
import { casSortie } from '../../../test/casOpenField'
import { JTAC_LASER_SOURCE } from '../../battlefield/CasMarks'
import manifest from '../../audio/radioManifest.json'
import { getAircraftById } from '../../data/aircraft/catalog'
import { HOME } from '../../scene/Fields'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { Vec3 } from '../../types/common'
import { ftToM } from '../../utils/Units'
import { RETASK_PAUSE_SEC } from './CasRetask'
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

  expect(where(air)).toHaveLength(6)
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
    expect(where(air)).toHaveLength(11)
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

// ── All six launches, both ways out ──────────────────────────────────────────

const words = (text: string) => text.replace(/[.,]/g, '').toLowerCase()

/** Every JTAC call of a sortie is on committed clips that say what it shows. */
function expectVoiced(calls: ReturnType<typeof fakeRadio>['calls']): void {
  const jtac = calls.filter(call => call.speaker === 'jtac')
  expect(jtac.length).toBeGreaterThan(0)
  for (const call of jtac) {
    const phrases = call.clips.map(id => manifest.clips.find(c => c.id === id)?.phrase ?? id)
    expect(words(`Axe 21: ${phrases.join(' ')}`), call.text).toBe(words(call.text))
  }
}

async function sortie(scenario: ScenarioDescriptor, kind: CasStart) {
  const { spec, stations } = recommendedLoadout(scenario.cas!)
  const stores = buildStationLoadout(spec, stations).stores
  const s = await casSortie(scenario, { start: kind, judged: true, stores: structuredClone(stores) })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const results = () => s.onComplete.mock.calls.map(c => (c[0] as FlightResult).outcome)
  const hearAll = async () => {
    for (let i = 0; i < 40; i++) {
      s.radio.finish()
      await settle()
    }
  }
  /** Run over a point heading north and level, hearing each call out. */
  const listen = async (at: { north: number; east: number }, sec: number) => {
    const position: Vec3 = [at.north, at.east, -2500]
    for (let t = 0; t < sec; t += 0.5) {
      Object.assign(s.player.state, {
        positionNED: [...position], velocityNED: [150, 0, 0], attitudeQuat: [1, 0, 0, 0], onGround: false,
        sv: [...position, 150, 0, 0, 1, 0, 0, 0, 0, 0, 0],
      })
      await s.run(30)
      s.radio.finish()
      await settle()
    }
  }
  return { ...s, stores, results, hearAll, listen, ...attacker(s) }
}

type Flown = Awaited<ReturnType<typeof sortie>>
const unitsOf = (s: Flown, task: number, role: string) => {
  const ids = new Set(s.flight.scenario.cas.tasks[task].roster.filter((u: { role: string }) => u.role === role)
    .map((u: { id: string }) => u.id))
  return s.em.getGroundTargets().filter(u => ids.has(u.entityId))
}

/** Feet above sea level, inside Depot Ridge's limits. */
const DEPOT_RELEASE_FT = 6500

/** How each card is won with its own load, and what is left on the pylons afterwards. */
const WINS: Record<string, { fly: (s: Flown) => Promise<void>; spare: Record<string, number> }> = {
  cas_open_field: {
    fly: async s => {
      const [first, second, truck] = unitsOf(s, 0, 'TARGET')
      await s.maverick('agm65d', first!)
      await s.maverick('agm65d', second!)
      await s.strafe(truck!)
    },
    spare: { agm65d: 1, agm65h: 3 },
  },
  cas_timber_edge: {
    fly: async s => {
      // Leg one: the run from the IP brings the brief and the JTAC's laser.
      await s.listen(TIMBER_EDGE.cas!.tasks[0]!.brief.ip, 14)
      const spot = () => s.player.marks['spots'].get(JTAC_LASER_SOURCE)
      const tanks = unitsOf(s, 0, 'TARGET')
      const lased = tanks.find(u => u.state.positionNED.every((v, i) => v === spot()?.positionNED[i]))!
      expect(lased, 'no tank under the JTAC laser').toBeDefined()
      await s.maverick('agm65e', lased)
      await s.maverick('agm65d', tanks.find(u => u !== lased)!)
      await s.quiet()
      await s.hearAll()
      await s.run(Math.round((RETASK_PAUSE_SEC + 0.5) / DT))

      // Leg two, on the same jet and load.
      await s.listen(TIMBER_EDGE.cas!.tasks[1]!.brief.ip, 14)
      const [tank, ...trucks] = unitsOf(s, 1, 'TARGET')
      expect(tank!.spec.id).toBe('t90')
      await s.drop('mk82', tank!)
      for (const truck of trucks) await s.strafe(truck)
    },
    spare: { gbu12: 1, gbu38: 1, hydra70_wp: 7 },
  },
  cas_depot_ridge: {
    fly: async s => {
      const targets = unitsOf(s, 0, 'TARGET')
      const shelter = targets.find(u => u.spec.id === 'shelter')!
      // From inside the card's altitude limits, which a win is not to break.
      const release = (unit: typeof shelter) => {
        const { north, east } = s.place(unit)
        return s.drop('mk82', unit, { heightM: ftToM(DEPOT_RELEASE_FT) - getTerrainHeightAtNED([north, east, 0]) })
      }
      await release(shelter)
      await release(shelter)
      for (const truck of targets.filter(u => u.spec.id === 'ural')) {
        if (!truck.state.destroyed) await release(truck)
      }
    },
    spare: { gbu12: 2, gbu38: 1 },
  },
}

describe.each([OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE].map(scenario => [scenario.name, scenario] as const))(
  '%s', (_name, scenario) => {
    afterEach(() => vi.useRealTimers())

    describe.each(['air', 'runway'] as const)('from the %s start', kind => {
      const cas = scenario.cas!

      it('stands its roster and load where briefed, and is won with that load', async () => {
        const s = await sortie(scenario, kind)
        const roster = cas.tasks[0]!.roster
        expect(s.em.getGroundTargets().map(u => [u.entityId, u.role, ...u.state.positionNED.map(Math.round)]))
          .toEqual(roster.map(u => [u.id, u.role, ...u.positionNED.map(Math.round)]))
        expect(s.player.spec).toBe(getAircraftById('a10c'))
        expect(s.player.state.loadedStores).toEqual(s.stores)
        expect(s.flight.briefing.brief).toBe(cas.tasks[0]!.brief)
        expect(s.nav.route.map(p => p.name)).toEqual([`IP ${cas.tasks[0]!.brief.ip.name}`, 'TGT'])
        const [north, east] = s.player.state.positionNED
        if (kind === 'air') expect([north, east]).toEqual(cas.starts.air.positionNED!.slice(0, 2))
        else {
          expect(s.player.state.onGround).toBe(true)
          expect(Math.hypot(north - HOME.north, east - HOME.east)).toBeLessThan(HOME.half + 100)
        }

        await WINS[scenario.id]!.fly(s)
        await s.quiet()
        await s.hearAll()
        await s.flySec(END_PAUSE_SEC + 1)
        await vi.advanceTimersByTimeAsync(5000)

        expect(s.results()).toEqual(['success'])
        expect(s.onComplete.mock.calls[0]![0]).toMatchObject({
          objectivesCompleted: cas.tasks.length, objectivesTotal: cas.tasks.length, canContinue: true,
        })
        const history = s.flight.casBda.history as { taskId: string; final: boolean; call: { text: string } }[]
        expect(history.filter(r => r.final).map(r => r.taskId)).toEqual(cas.tasks.map(t => t.id))
        expect(history.at(-1)!.call.text).toContain('no targets remaining')
        for (const [weaponId, count] of Object.entries(WINS[scenario.id]!.spare)) {
          expect(s.left(weaponId), weaponId).toBe(count)
        }
        for (const friend of s.em.getGroundTargets().filter(u => u.role === 'FRIENDLY')) {
          expect(friend.state.hp).toBe(friend.spec.hpMax)
        }
        expectVoiced(s.radio.calls)

        // Flying on brings no second report and no second result.
        const reports = history.length
        s.flight.continueFlying()
        await s.burst(s.clear)
        await s.quiet()
        await vi.advanceTimersByTimeAsync(5000)
        expect(s.flight.casBda.history).toHaveLength(reports)
        expect(s.results()).toEqual(['success'])
      })

      it('reports a pass that hits nothing, and is lost with the pilot', async () => {
        const s = await sortie(scenario, kind)
        await s.listen(cas.tasks[0]!.brief.ip, 6)
        await s.burst(s.clear)
        await s.quiet()
        await s.hearAll()
        const history = s.flight.casBda.history as { effect: string; call: { text: string } }[]
        expect(history.map(r => r.effect)).toEqual(['none'])
        expect(history[0]!.call.text).toMatch(/^Axe 21: No effect\. .*remaining/)
        expectVoiced(s.radio.calls)

        s.player.state.ejected = true
        await s.fly(1)
        await vi.advanceTimersByTimeAsync(5000)
        expect(s.results()).toEqual(['killed'])
      })
    })
  })
