/**
 * Existing single-player missions in the A-10C, which has no radar.
 *
 * The missions were written for jets with a search radar. These check that a
 * pilot in the A-10C reads wording that fits (menu note, intro text, radio
 * calls, key feedback), that a radar jet still reads the original text, that the
 * shared mission data is never edited, and that every mission still starts and
 * can be completed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn().mockName('stepExplosionPool'),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn().mockName('stepAircraftExplosions'),
}))

import { FlightSession } from '../FlightSession'
import { groundUnitId } from '../battlefield/groundIds'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { AIRCRAFT_ROSTER, MULTIPLAYER_ROSTER, getAircraftById } from '../data/aircraft/catalog'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { F22 } from '../data/aircraft/f22'
import { InputManager } from '../input/InputManager'
import { GamepadManager } from '../input/GamepadManager'
import { preferences } from '../input/PilotPreferences'
import { MissionTracker } from './MissionTracker'
import { applyPlayerSpawn, spawnPhase, spawnScenario } from './ScenarioSpawner'
import {
  BASE_DEFENSE, CAP_WITH_WINGMAN, HEAD_ON_BVR, MULTIPLAYER_SCENARIOS, SCENARIO_CATALOG, SOLO_SCENARIOS,
  STRIKE_PACKAGE, NO_RADAR_KEY_MESSAGE, NO_RADAR_NOTE,
  getScenarioById, hasOnboardRadar, menuRadarNote, phaseMessageFor, scenarioForAircraft, scenarioMentionsRadar,
} from './scenarios'
import { briefLines, briefRestrictions } from './cas/Brief'
import type { AircraftSpec } from '../types/aircraft'
import type { MissionTickState } from './MissionTracker'
import type { ScenarioDescriptor } from '../types/mission'

const DT = 1 / 60
const RADAR_WORD = /\bradar\b/i

/** Every string a pilot can read from a mission, in one list. */
function allText(s: ScenarioDescriptor): string[] {
  return [s.description, s.briefing, ...(s.phases ?? []).map(p => p.message)]
}

const spotterMentions = (s: ScenarioDescriptor): number =>
  allText(s).filter(t => /AWACS/.test(t)).length

describe('radar capability comes from the aircraft data', () => {
  it('marks only the A-10C as radar-less, without naming the id in the check', () => {
    expect(A10C.sensors?.radar).toBe(false)
    expect(hasOnboardRadar(A10C)).toBe(false)
    for (const spec of AIRCRAFT_ROSTER.filter(s => s.id !== 'a10c')) expect(hasOnboardRadar(spec)).toBe(true)
    // The check follows the sensor data: the same airframe with a radar declared has one.
    expect(hasOnboardRadar({ ...A10C, sensors: { radar: true } })).toBe(true)
  })
})

describe('menu note and intro wording for a mission that refers to radar', () => {
  it('shows the note beside the A-10C only, and not for a mission that never mentions radar', () => {
    expect(scenarioMentionsRadar(HEAD_ON_BVR)).toBe(true)
    // The jet-select menu draws one card per roster entry; the note is asked of each.
    const notes = AIRCRAFT_ROSTER.filter(spec => menuRadarNote(HEAD_ON_BVR, spec) !== null).map(spec => spec.id)
    expect(notes).toEqual(['a10c'])
    expect(menuRadarNote(HEAD_ON_BVR, A10C)).toBe(NO_RADAR_NOTE)
    expect(NO_RADAR_NOTE).toBe('No onboard radar')

    const quiet = SCENARIO_CATALOG.find(s => !scenarioMentionsRadar(s))!
    expect(menuRadarNote(quiet, A10C)).toBeNull()
  })

  it('rewords the intro for the A-10C and keeps the goal and the rest of the line', () => {
    const read = scenarioForAircraft(HEAD_ON_BVR, A10C)
    expect(read).not.toBe(HEAD_ON_BVR)
    for (const text of allText(read)) expect(text).not.toMatch(RADAR_WORD)
    // The goal and the rest of the line are still there.
    expect(read.briefing).toContain('Hostile MiG-29 pair inbound head-on at 40 km.')
    expect(read.briefing).toContain('take the first shot you can, and pick your merge.')
    expect(read.briefing).toContain('Destroy both bandits.')
    expect(read.briefing).toContain('F-15C escort')
    for (const mission of [HEAD_ON_BVR, CAP_WITH_WINGMAN, BASE_DEFENSE]) {
      const adapted = scenarioForAircraft(mission, A10C)
      expect(adapted.wingmen).toHaveLength(mission.wingmen.length + 1)
      expect(adapted.wingmen.at(-1)?.aircraftId).toBe('f15c')
    }
    expect(read.objectives).toBe(HEAD_ON_BVR.objectives)
    expect(read.enemies).toBe(HEAD_ON_BVR.enemies)
    expect(read.winConditions).toBe(HEAD_ON_BVR.winConditions)
  })

  it('leaves the text unchanged for a jet that has radar, and never edits the shared mission', () => {
    const before = JSON.stringify(SCENARIO_CATALOG)
    for (const radarJet of [F16C, F22]) {
      for (const scenario of SCENARIO_CATALOG) {
        expect(scenarioForAircraft(scenario, radarJet)).toBe(scenario)
        expect(menuRadarNote(scenario, radarJet)).toBeNull()
      }
    }
    // Reading every mission through the A-10C and back leaves the originals as authored.
    for (const scenario of SCENARIO_CATALOG) scenarioForAircraft(scenario, A10C)
    expect(JSON.stringify(SCENARIO_CATALOG)).toBe(before)
    expect(HEAD_ON_BVR.briefing).toMatch(RADAR_WORD)
    expect(scenarioForAircraft(HEAD_ON_BVR, F22).briefing).toBe(HEAD_ON_BVR.briefing)
  })
})

describe('later wave messages and spotter calls', () => {
  const wave3 = BASE_DEFENSE.phases!.find(p => p.id === 'wave3')!

  it('keeps the call to listen for the spotter and drops the radar', () => {
    const text = phaseMessageFor(wave3, A10C)
    expect(text).not.toMatch(RADAR_WORD)
    expect(text).toContain('Final wave. Su-57 pair, low observable. Watch the AWACS calls')
    expect(phaseMessageFor(wave3, F22)).toBe(wave3.message)
    expect(wave3.message).toMatch(RADAR_WORD)
  })

  it('rewrites the scenario copy the same way as the live radio call', () => {
    const read = scenarioForAircraft(BASE_DEFENSE, A10C)
    const readWave3 = read.phases!.find(p => p.id === 'wave3')!
    expect(readWave3.message).toBe(phaseMessageFor(wave3, A10C))
    // Only the text differs: the wave itself is the same object.
    expect(readWave3.enemies).toBe(wave3.enemies)
    expect(readWave3.objectives).toBe(wave3.objectives)
    expect(readWave3.delaySec).toBe(wave3.delaySec)
  })

  it('says nothing about radar anywhere in any mission after rewording', () => {
    for (const scenario of SCENARIO_CATALOG) {
      for (const text of allText(scenarioForAircraft(scenario, A10C))) expect(text).not.toMatch(RADAR_WORD)
    }
  })

  it('keeps the spotter in missions that had one and never adds one to the others', () => {
    for (const scenario of SCENARIO_CATALOG) {
      expect(spotterMentions(scenarioForAircraft(scenario, A10C))).toBe(spotterMentions(scenario))
    }
    expect(spotterMentions(CAP_WITH_WINGMAN)).toBeGreaterThan(0)
    expect(spotterMentions(BASE_DEFENSE)).toBeGreaterThan(0)
    expect(scenarioForAircraft(CAP_WITH_WINGMAN, A10C).briefing).toContain('AWACS will call them well before you can see them')
    expect(scenarioForAircraft(BASE_DEFENSE, A10C).briefing).toContain('AWACS will call out long before you can see them')
    expect(spotterMentions(HEAD_ON_BVR)).toBe(0)
    expect(spotterMentions(scenarioForAircraft(HEAD_ON_BVR, A10C))).toBe(0)
  })
})

/** A session built the way FlightSession.tickOrder.test builds one: no WebGL, stubs for what tick touches. */
function sessionIn(spec: Pick<AircraftSpec, 'sensors'> & Partial<AircraftSpec>, input: InputManager) {
  const player = {
    enginesStarted: true,
    spec: { engine: { afterburnerThrottleMin: 0.8 }, nation: 'USA', ...spec },
    state: { ejected: false, throttle: 0.5, positionNED: [0, 0, -1000] },
    autopilot: { navTarget: null, spdActive: false },
    update: vi.fn(),
    stepJettisoned: vi.fn(),
    rwr: { addMissileThreats: vi.fn() },
    cmdsProgrammer: { notifyThreats: vi.fn() },
  }
  const entityManager = {
    commandWingmen: vi.fn(),
    getHostiles: () => [],
    getGroundTargets: () => [],
    update: vi.fn(),
    getAllAircraft: () => [],
    getWingmen: () => [],
    getLocalTeam: () => 'BLUE',
    teamOf: () => 'BLUE',
    getInboundMissiles: () => [],
  }
  const hud = { setInboundPicture: vi.fn(), showCaption: vi.fn(), isRadarShootCueActive: () => false }
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    simTimeSec: 0,
    isMultiplayerLive: () => false,
    inputManager: input,
    switches: {},
    previousThrottle: null,
    player,
    hud,
    audioManager: { update: vi.fn(), play: vi.fn(), playThrottleClick: vi.fn() },
    entityManager,
    cameraManager: { setLookBack: vi.fn(), setPadlockHeld: vi.fn(), togglePadlock: vi.fn() },
    sceneManager: { scene: { name: 'scene' } },
    nav: { route: [] },
    localNetworkId: null,
    updatePilotOut: vi.fn(),
    updatePractice: vi.fn(),
    syncMultiplayer: vi.fn(),
    awacs: { update: vi.fn() },
    seenInboundMissileIds: new Set<string>(),
    sortieStats: { onIncomingMissile: vi.fn() },
    wasRadarShootCueActive: false,
    sampleFlightState: vi.fn(),
    updateCoopWaves: vi.fn(),
    updateMissionEnd: vi.fn(),
  })
  const radarMessages = () => hud.showCaption.mock.calls.filter(c => c[0] === NO_RADAR_KEY_MESSAGE).length
  const radarToggleSeenByPlayer = () => player.update.mock.calls.map(c => c[1].radarAirGroundToggle as boolean)
  return { session, hud, player, radarMessages, radarToggleSeenByPlayer }
}

function newInput(): InputManager {
  return new InputManager({ gamepad: new GamepadManager({ getGamepads: () => [null], target: null }) })
}

describe('radar-mode key in a jet with no radar', () => {
  it('shows NO ONBOARD RADAR once per press: not while held, again after release and a new press', () => {
    const input = newInput()
    const h = sessionIn(A10C, input)
    const key = preferences.keys.radarAirGround
    const tick = (n = 1) => { for (let i = 0; i < n; i++) h.session['tick'](DT) }

    tick(3)
    expect(h.radarMessages()).toBe(0)

    input.handleKey(key, true)       // press
    tick()
    expect(h.radarMessages()).toBe(1)
    tick(120)                         // held for two seconds
    expect(h.radarMessages()).toBe(1)

    input.handleKey(key, false)      // release
    tick(5)
    expect(h.radarMessages()).toBe(1)

    input.handleKey(key, true)       // press again
    tick()
    expect(h.radarMessages()).toBe(2)
    tick(30)
    expect(h.radarMessages()).toBe(2)

    // The key does nothing else: the aircraft never sees a mode toggle.
    expect(h.radarToggleSeenByPlayer().some(Boolean)).toBe(false)
    input.dispose()
  })

  it('stays silent and passes the key to a jet that has radar', () => {
    const input = newInput()
    const h = sessionIn(F16C, input)
    const key = preferences.keys.radarAirGround
    h.session['tick'](DT)
    input.handleKey(key, true)
    h.session['tick'](DT)
    h.session['tick'](DT)
    expect(h.radarMessages()).toBe(0)
    expect(h.radarToggleSeenByPlayer()).toEqual([false, true, false])
    input.dispose()
  })
})

describe('every existing single-player mission in the A-10C', () => {
  it('lists the A-10C on the jet-select menu and in the multiplayer lobby', () => {
    expect(SOLO_SCENARIOS.length).toBeGreaterThan(0)
    for (const scenario of SOLO_SCENARIOS) {
      // The menu draws the whole roster whatever the mission, and the jet resolves by id.
      expect(AIRCRAFT_ROSTER.some(spec => spec.id === 'a10c'), scenario.id).toBe(true)
      expect(getAircraftById('a10c'), scenario.id).toBe(A10C)
    }
    expect(MULTIPLAYER_ROSTER).toContain(A10C)
  })

  // Missions for named aircraft only, such as the carrier's, never offer the A-10C.
  const open = SOLO_SCENARIOS.filter(s => !s.aircraftIds || s.aircraftIds.includes(A10C.id))
  it.each(open.map(s => [s.id, s] as const))('%s: starts, spawns its opening and can be completed', (_id, scenario) => {
    const read = scenarioForAircraft(scenario, A10C)
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(A10C, [], scene, true, false)
    const em = new EntityManager(scene, player)
    applyPlayerSpawn(player, read)
    const counts = spawnScenario(read, em, player)

    const opening = read.phases?.[0]
    expect(counts.enemies).toBe((opening?.enemies ?? read.enemies).length)
    expect(counts.groundTargets).toBe((opening?.groundTargets ?? read.groundTargets).length)
    expect(em.getHostiles().length).toBe(counts.enemies)
    if ([HEAD_ON_BVR.id, CAP_WITH_WINGMAN.id, BASE_DEFENSE.id].includes(scenario.id)) {
      expect(em.getWingmen().map(wingman => wingman.spec.id)).toContain('f15c')
    }

    const tracker = new MissionTracker(read, counts)
    if (read.objectives.some(o => o.type === 'destroy_target_set')) {
      const flight = Object.assign(Object.create(FlightSession.prototype), {
        scenario: read, multiplayerConfig: { mode: 'single' }, missionTracker: tracker, combatEvents: em.combatEvents,
      })
      flight['watchObjectiveDeaths']()
    }
    const phases = read.phases ?? []
    let kills = 0
    let ground = 0
    let phaseStartKills = 0
    let phaseStartGround = 0
    let spawned = counts
    let outcome: string | null = null
    const visited = [tracker.currentPhaseIndex]
    let t = 0

    for (let guard = 0; guard < 40 && outcome === null && read.objectives.length > 0; guard++) {
      const active = tracker.activeObjectives
      let needKills = 0
      let needGround = 0
      let waypoint: [number, number, number] | undefined
      for (const o of active) {
        if (o.type === 'destroy_enemies') needKills = Math.max(needKills, o.targetCount ?? spawned.enemies)
        if (o.type === 'all_enemies_destroyed') needKills = Math.max(needKills, spawned.enemies)
        if (o.type === 'destroy_ground') needGround = Math.max(needGround, o.targetCount ?? spawned.groundTargets)
        if (o.type === 'reach_waypoint' && o.waypoint && !waypoint) {
          waypoint = [o.waypoint.north, o.waypoint.east, -(o.waypoint.altitudeM ?? 1000)]
        }
      }
      const named = active.flatMap(o => o.type === 'destroy_target_set' ? o.targetIds ?? [] : [])
      if (named.length > 0) {
        for (const id of named) em.getGroundTargets().find(u => u.entityId === id)!.applyDamage(1e9)
        em.update(DT, player)
      }
      kills = phaseStartKills + needKills
      ground = phaseStartGround + needGround
      const state: MissionTickState = {
        elapsedSec: t, enemyKills: kills, groundKills: ground,
        enemiesRemaining: 0, groundRemaining: 0,
        playerEjected: false, playerKilled: false,
        startedOnRunway: Boolean(read.playerSpawn.onRunway || read.playerSpawn.inShelter), hasBeenAirborne: true, landedSafely: true,
        playerPositionNED: waypoint,
        nextTaskReady: true, // A CAS set's damage report has been heard.
      }
      // A dead CAS set alone brings nothing: not the next tasking, and not a win.
      if (read.cas && tracker.currentPhaseIndex < phases.length - 1) {
        const waiting = tracker.evaluate({ ...state, nextTaskReady: false })
        expect([waiting.outcome, waiting.phaseToStart]).toEqual([null, null])
      }
      const result = tracker.evaluate(state)
      outcome = result.outcome
      if (result.phaseToStart !== null) {
        const next = phases[result.phaseToStart]!
        spawned = spawnPhase(next, em, player, read.id)
        tracker.startPhase(result.phaseToStart, spawned, { enemyKills: kills, groundKills: ground })
        phaseStartKills = kills
        phaseStartGround = ground
        visited.push(result.phaseToStart)
      }
      t += 30
    }

    // Free-flight style missions have no goals and end only by the pilot's choice.
    if (read.objectives.length > 0) expect(outcome).toBe('success')
    if (phases.length > 0) expect(visited).toEqual(phases.map((_, i) => i))
  })
})

/**
 * A solo sortie on the real start, bus, spawner, tracker and end-of-mission
 * paths. Only the screen, sound and frame loop are stubbed.
 */
async function sortie(scenario: ScenarioDescriptor) {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(A10C, [], scene, true, false)
  const em = new EntityManager(scene, player)
  applyPlayerSpawn(player, scenario)
  const scheduleMissionEnd = vi.fn()
  const flight = Object.assign(Object.create(FlightSession.prototype), {
    scenario, player, entityManager: em, combatEvents: em.combatEvents,
    multiplayerConfig: { mode: 'single' }, multiplayer: null, missionTracker: null,
    disposed: false, completionScheduled: false, respawning: false, missionAccomplished: false,
    missionAbortRequested: false, simTimeSec: 0, startedOnRunway: false, hasBeenAirborne: true, landedSafely: false,
    ejection: null, hud: { setMissionStatus: vi.fn() }, taskingNav: null,
    isMultiplayerLive: () => false, initMultiplayer: async () => null, multiplayerSpawnInput: () => null,
    announcePhase: vi.fn(), openChecklist: vi.fn(), onVisibility: vi.fn(), loop: vi.fn(), startBriefing: vi.fn(),
    scheduleMissionEnd,
  })
  vi.stubGlobal('document', { addEventListener: vi.fn() })
  await flight['startInternal']()
  vi.unstubAllGlobals()

  const units = () => em.getGroundTargets()
  const of = (targetId: string) => units().filter(u => u.spec.id === targetId)
  /** Destroy units, then run one tick: entities first, mission verdict after, as in FlightSession.tick. */
  const tick = (...dead: ReturnType<typeof units>) => {
    for (const unit of dead) unit.applyDamage(1e9)
    flight.simTimeSec += DT
    em.update(DT, player)
    flight['updateMissionEnd'](DT)
  }
  return { flight, player, em, units, of, tick, scheduleMissionEnd }
}

const openField = (): ScenarioDescriptor => {
  const scenario = getScenarioById('cas_open_field')
  expect(scenario, 'Open Field is not in the catalog').not.toBeNull()
  return scenario!
}

describe('Open Field', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is one daylight card, solo or co-op, with a red smoke 9-line and nothing friendly', () => {
    const scenario = openField()
    expect(SOLO_SCENARIOS).toContain(scenario)
    expect(MULTIPLAYER_SCENARIOS).toContain(scenario)
    expect(scenario.name).toBe('Open Field')
    expect(scenario.multiplayer).toBe('coop')
    expect(scenario.timeOfDay).toBe('DAY')
    expect(scenario.weather).toBe('SCATTERED')
    expect(scenario.loseConditions).toEqual(['player_killed', 'player_ejected'])
    expect(scenario.phases).toHaveLength(1)
    expect(scenario.phases![0]!.anchor).toBe('world')

    const units = scenario.phases![0]!.groundTargets!
    expect(units.map(u => [u.targetId, u.role])).toEqual([
      ['t90', 'TARGET'], ['t90', 'TARGET'], ['ural', 'TARGET'], ['zu232', 'THREAT'],
      ['ural', 'NEUTRAL'], ['ural', 'NEUTRAL'],
    ])
    expect(units.every(u => (u.team ?? 'RED') === 'RED')).toBe(true)

    const lines = briefLines(scenario.brief!)
    expect(lines[6]!.phrase).toBe('Line 7. Mark is red smoke')
    expect(lines[7]!.phrase).toBe('Line 8. No friendlies nearby')
    expect(briefRestrictions(scenario.brief!)).toEqual(['No restrictions'])

    const [north, east] = scenario.playerSpawn.positionNED!
    const ip = scenario.brief!.ip
    expect(Math.hypot(north - ip.north, east - ip.east)).toBeLessThan(3000)
  })

  it('stays open with only the AAA destroyed, and wins on the last briefed vehicle', async () => {
    const s = await sortie(openField())
    const phase = s.flight.scenario.phases[0]!
    const ids = [0, 1, 2].map(i => groundUnitId('cas_open_field', phase.id, i))
    expect(s.units().slice(0, 3).map(u => u.entityId)).toEqual(ids)

    s.tick(...s.of('zu232'))
    expect(s.scheduleMissionEnd).not.toHaveBeenCalled()

    const [first, second] = s.of('t90')
    s.tick(first!)
    s.tick(second!)
    s.tick()
    expect(s.scheduleMissionEnd).not.toHaveBeenCalled()

    s.tick(...s.of('ural').filter(u => u.role === 'TARGET'))
    expect(s.units().filter(u => u.role === 'NEUTRAL')).toHaveLength(2)
    expect(s.scheduleMissionEnd).toHaveBeenCalledWith('success', 2)
  })

  it('wins with the AAA still standing', async () => {
    const s = await sortie(openField())
    s.tick(...s.units().filter(u => u.role === 'TARGET'))
    expect(s.of('zu232')).toHaveLength(1)
    expect(s.units().filter(u => u.role === 'NEUTRAL')).toHaveLength(2)
    expect(s.scheduleMissionEnd).toHaveBeenCalledWith('success', 2)
  })

  it('loses when the pilot dies on the tick of the last kill', async () => {
    const s = await sortie(openField())
    s.player.state.ejected = true
    s.tick(...s.units().filter(u => u.role === 'TARGET'))
    expect(s.scheduleMissionEnd.mock.calls.map(c => c[0])).toEqual(['killed'])
  })

  it('stops counting deaths once the session is disposed', async () => {
    const s = await sortie(openField())
    const record = vi.spyOn(s.flight.missionTracker as MissionTracker, 'recordGroundDestroyed')
    vi.stubGlobal('window', { removeEventListener: vi.fn() })
    vi.stubGlobal('document', { removeEventListener: vi.fn(), getElementById: () => null })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    // Everything dispose() tears down besides the subscription is stubbed out.
    const anything: unknown = new Proxy(function () {}, { get: () => anything, apply: () => anything })
    const units = s.units()
    Object.assign(s.flight, { entityManager: anything, player: anything, hud: anything })
    FlightSession.prototype.dispose.call(new Proxy(s.flight, {
      get: (t, key) => (key in t ? Reflect.get(t, key) : anything),
    }))

    for (const unit of units) unit.applyDamage(1e9)
    s.em.update(DT, s.player)
    expect(s.em.getGroundTargets()).toHaveLength(0)
    expect(record).not.toHaveBeenCalled()
  })
})

describe('a target-set objective', () => {
  const set = (targetIds: string[] | undefined): ScenarioDescriptor => ({
    ...STRIKE_PACKAGE, id: 'set', timeLimitSec: undefined,
    objectives: [{ id: 'set', description: 'Destroy the set', type: 'destroy_target_set', targetIds }],
    winConditions: ['primary_objectives_complete'],
    loseConditions: ['player_killed', 'player_ejected'],
  })
  const state = (over: Partial<MissionTickState> = {}): MissionTickState => ({
    elapsedSec: 1, enemyKills: 0, groundKills: 99, enemiesRemaining: 0, groundRemaining: 0,
    playerEjected: false, playerKilled: false, ...over,
  })
  const verdict = (targetIds: string[] | undefined, deaths: string[], over?: Partial<MissionTickState>) => {
    const tracker = new MissionTracker(set(targetIds), { enemies: 0, groundTargets: 3 })
    for (const id of deaths) tracker.recordGroundDestroyed(id)
    return tracker.evaluate(state(over)).outcome
  }

  it('never wins on a missing or empty set, whatever the kill count', () => {
    expect(verdict(undefined, ['a'])).toBeNull()
    expect(verdict([], ['a'])).toBeNull()
  })

  it('wins a singleton only on its own death', () => {
    expect(verdict(['gt:set:main:1'], ['gt:set:main:0', 'gt:set:main:2', 'gt:set:main:10', 'gt:old:main:1'])).toBeNull()
    expect(verdict(['gt:set:main:1'], ['gt:set:main:1'])).toBe('success')
  })

  it('counts each required unit once, in any order', () => {
    expect(verdict(['a', 'b'], ['a', 'a', 'stale'])).toBeNull()
    expect(verdict(['a', 'b'], ['a', 'b'])).toBe('success')
    expect(verdict(['a', 'b'], ['b', 'stale', 'a'])).toBe('success')
  })

  it('puts the pilot being lost ahead of the win', () => {
    expect(verdict(['a'], ['a'], { playerKilled: true })).toBe('killed')
    expect(verdict(['a'], ['a'], { playerEjected: true })).toBe('ejected')
  })
})

describe('timing in the slower jet', () => {
  /** Time for the player and a head-on bandit to close the opening gap, in seconds. */
  function contactSec(spec: AircraftSpec, scenario: ScenarioDescriptor): number {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(spec, [], scene, true, false)
    const em = new EntityManager(scene, player)
    applyPlayerSpawn(player, scenario)
    spawnScenario(scenario, em, player)
    const p = player.state.positionNED
    const own = Math.hypot(...player.state.velocityNED)
    const bandit = em.getHostiles()[0]!
    const q = bandit.state.positionNED
    const closing = own + Math.hypot(...bandit.state.velocityNED)
    return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / closing
  }

  it('starts at the jet\'s own cruise and still meets the first bandits within a couple of minutes', () => {
    for (const scenario of [HEAD_ON_BVR, CAP_WITH_WINGMAN, STRIKE_PACKAGE]) {
      const slow = contactSec(A10C, scenario)
      const fast = contactSec(F22, scenario)
      expect(slow, scenario.id).toBeGreaterThan(fast)
      expect(slow, scenario.id).toBeLessThan(150)
      expect(slow / fast, scenario.id).toBeLessThan(1.5)
    }
  })

  it('reaches the strike targets well inside the strike mission\'s time limit', () => {
    const limit = STRIKE_PACKAGE.timeLimitSec!
    const farthestKm = Math.max(...STRIKE_PACKAGE.groundTargets.map(g => g.offsetM.forward)) / 1000
    const seconds = farthestKm * 1000 / A10C.airStartSpeedMS!
    expect(seconds).toBeLessThan(limit / 10)
  })
})
