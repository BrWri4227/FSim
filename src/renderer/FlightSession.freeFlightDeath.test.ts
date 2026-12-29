/**
 * Regression suite for the CONCERNS.md entry "Death in free flight leaves the
 * player frozen in the wreck". Owning requirement: HIT-09.
 *
 * ALREADY FIXED (Phase 1 triage). Evidence:
 *  - FlightSession.updateMissionEnd ends with an unconditional fallback
 *    (`if (this.player.state.ejected) this.handlePlayerDown(...)`). Free Flight's
 *    tracker returns outcome null forever, so this fallback is the only way out,
 *    and it is reached every tick.
 *  - handlePlayerDown waits only on an EjectionSequence, and updatePilotOut
 *    creates one only for a voluntary ejection. Killed with the pilot still in
 *    the jet takes the wreck path (no ejection), so the end is scheduled on the
 *    first tick. A voluntary ejection always finishes: the seat falls under
 *    gravity until it reaches the ground, then holds briefly (EjectionSequence.update).
 *  - updatePilotOut runs before updateMissionEnd in FlightSession.tick, so an
 *    ejection exists by the time the end check first sees `ejected`.
 *
 * The probe for an ejection whose `finished` never becomes true found no such
 * path, so it is a passing bounded-time test rather than an `it.fails`.
 *
 * Every test builds its own session harness; nothing is shared between tests,
 * so results do not depend on file or test order.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { App } from './App'
import { defaultDamageState } from './types/damage'
import { FlightSession } from './FlightSession'
import { RUNWAY_ELEV_M } from './scene/TerrainHeight'
import { CombatEventBus } from './combat/CombatEventBus'
import type { CombatEvent } from './combat/CombatEvents'

const DT = 1 / 60

interface FakeEjection { finished: boolean; outcome: 'survived' | 'killed' | null; update: (dt: number) => void }

interface Harness {
  session: FlightSession
  scheduleMissionEnd: ReturnType<typeof vi.fn>
  wreckAircraft: ReturnType<typeof vi.fn>
  player: { state: { ejected: boolean; positionNED: [number, number, number]; velocityNED: [number, number, number]; attitudeQuat: [number, number, number, number] }; voluntaryEject: boolean }
  /** Everything published on the session's combat bus. */
  events: CombatEvent[]
  /** One tick of the two FlightSession.tick steps this bug lives in, in tick order. */
  tick: () => void
}

/**
 * A single-player Free Flight session: the tracker never reaches a verdict
 * (outcome null, no phase to start) and multiplayer is off. Only the members
 * updatePilotOut, updateMissionEnd and handlePlayerDown touch are stubbed.
 */
function freeFlight(opts: { ejected: boolean; voluntaryEject: boolean; aglM?: number; ejection?: FakeEjection | null }): Harness {
  const player = {
    state: {
      ejected: opts.ejected,
      positionNED: [-1000, 0, -(RUNWAY_ELEV_M + (opts.aglM ?? 300))] as [number, number, number],
      velocityNED: [120, 0, 0] as [number, number, number],
      attitudeQuat: [1, 0, 0, 0] as [number, number, number, number],
    },
    voluntaryEject: opts.voluntaryEject,
    spec: { pilotEyePointM: [3.5, 0, -1.2] },
    takeCanopy: () => null,
    consumePilotlessImpact: () => false,
  }
  const wreckAircraft = vi.fn()
  const combatEvents = new CombatEventBus(() => 0)
  const events: CombatEvent[] = []
  combatEvents.onAny(e => { events.push(e) })
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    completionScheduled: false,
    respawning: false,
    simTimeSec: 0,
    missionAbortRequested: false,
    missionAccomplished: false,
    missionTracker: { evaluate: vi.fn(() => ({ outcome: null, phaseToStart: null })) },
    entityManager: {
      getKillCredit: () => ({ killerId: null, weaponClass: null }),
      enemiesDestroyed: 0, groundKillCount: 0,
      getEnemyCount: () => 0, getGroundTargetCount: () => 0,
      wreckAircraft,
    },
    startedOnRunway: false,
    hasBeenAirborne: true,
    landedSafely: false,
    hud: { setMissionStatus: vi.fn() },
    missionStatusForHud: () => '',
    isMultiplayerLive: () => false,
    beginRespawn: vi.fn(),
    sceneManager: { scene: new THREE.Scene() },
    ejection: opts.ejection ?? null,
    pilotOutHandled: Boolean(opts.ejection),
    wreckFocus: null,
    player,
    combatEvents,
  })
  // Mirrors the real scheduleMissionEnd's latch, without starting a timer.
  const scheduleMissionEnd = vi.fn(() => { session['completionScheduled'] = true })
  Object.assign(session, { scheduleMissionEnd })
  return {
    session,
    scheduleMissionEnd,
    wreckAircraft,
    player,
    events,
    tick: () => {
      session['updatePilotOut'](DT)
      session['updateMissionEnd'](DT)
    },
  }
}

describe('free-flight death ends the sortie (HIT-09)', () => {
  it('case A: killed with no ejection object, one end check schedules "killed"', () => {
    const h = freeFlight({ ejected: true, voluntaryEject: false })
    h.session['updateMissionEnd'](DT)
    expect(h.scheduleMissionEnd).toHaveBeenCalledTimes(1)
    expect(h.scheduleMissionEnd).toHaveBeenCalledWith('killed', expect.any(Number))
  })

  it('case B: with an ejection present, the end waits for it and is scheduled once it finishes', () => {
    const ejection: FakeEjection = { finished: false, outcome: null, update: () => {} }
    const h = freeFlight({ ejected: true, voluntaryEject: true, ejection })
    for (let i = 0; i < 10; i++) h.session['updateMissionEnd'](DT)
    expect(h.scheduleMissionEnd).not.toHaveBeenCalled()

    ejection.finished = true
    ejection.outcome = 'survived'
    h.session['updateMissionEnd'](DT)
    expect(h.scheduleMissionEnd).toHaveBeenCalledTimes(1)
    expect(h.scheduleMissionEnd).toHaveBeenCalledWith('ejected', expect.any(Number))
  })

  it('case B: a seat that hits the ground first ends the sortie as "killed"', () => {
    const ejection: FakeEjection = { finished: true, outcome: 'killed', update: () => {} }
    const h = freeFlight({ ejected: true, voluntaryEject: true, ejection })
    h.session['updateMissionEnd'](DT)
    expect(h.scheduleMissionEnd).toHaveBeenCalledWith('killed', expect.any(Number))
  })

  // Probe: killed with the pilot still in the jet, ticked the real way. No
  // ejection is created, so nothing can wait forever.
  it('probe: killed in the jet takes the wreck path and schedules the end on the first tick', () => {
    const h = freeFlight({ ejected: false, voluntaryEject: false })
    h.tick()
    h.player.state.ejected = true
    h.tick()
    expect(h.session['ejection']).toBeNull()
    expect(h.wreckAircraft).toHaveBeenCalled()
    // The pilot's own death is one DESTROYED, published once however many ticks follow.
    h.tick()
    expect(h.events).toEqual([{
      kind: 'DESTROYED',
      t: 0,
      targetId: 'player',
      targetKind: 'AIR',
      targetDisplayName: 'You',
      friendlyToLocal: true,
      killerId: null,
      weaponClass: null,
    }])
    expect(h.scheduleMissionEnd).toHaveBeenCalledTimes(1)
    expect(h.scheduleMissionEnd).toHaveBeenCalledWith('killed', expect.any(Number))
  })

  // Probe: a real EjectionSequence, ticked the real way, finishes in bounded
  // time and the sortie ends.
  it('probe: a voluntary ejection with a real seat sequence ends the sortie within a bounded time', () => {
    const h = freeFlight({ ejected: false, voluntaryEject: true, aglM: 300 })
    h.tick()
    h.player.state.ejected = true
    const maxTicks = 180 / DT
    let ticks = 0
    while (!h.scheduleMissionEnd.mock.calls.length && ticks < maxTicks) {
      h.tick()
      ticks++
    }
    expect(h.session['ejection']).not.toBeNull()
    expect(h.scheduleMissionEnd).toHaveBeenCalledTimes(1)
    expect(ticks).toBeLessThan(maxTicks)
    // The end really waited on the descent: no seat reaches the ground from 300 m in a second.
    expect(ticks).toBeGreaterThan(1 / DT)
    // A pulled handle is not a death: nothing is published.
    expect(h.events).toEqual([])
  })

  // Control and empty probe on the same harness: a living pilot never ends the sortie.
  it('control: a pilot still flying never schedules an end, however long the sortie runs', () => {
    const h = freeFlight({ ejected: false, voluntaryEject: false })
    for (let i = 0; i < 600; i++) h.tick()
    expect(h.scheduleMissionEnd).not.toHaveBeenCalled()
    expect(h.wreckAircraft).not.toHaveBeenCalled()
    expect(h.events).toEqual([])
  })
})

it.each(['Free Flight', 'Single-player mission'])('completes %s death once and restarts the prior setup', name => {
  vi.useFakeTimers()
  try {
    const { session, player, tick } = freeFlight({ ejected: true, voluntaryEject: false })
    Object.assign(player, { damage: defaultDamageState(), gun: { getRoundsRemaining: () => 0 }, cmds: {} })
    const complete = vi.fn()
    Object.assign(session, {
      scheduleMissionEnd: FlightSession.prototype['scheduleMissionEnd'],
      onComplete: complete,
      multiplayerConfig: { mode: 'single' },
      sessionDeaths: 0,
      scenario: { name, objectives: [] },
      missionTracker: { evaluate: () => ({ outcome: null, completedObjectiveIds: [] }), getObjectiveLabels: () => [] },
      sortieStats: { finalize: () => ({}) },
      landingRecord: { goArounds: 0, last: null },
      nav: { distance: 0 },
      replay: { recording: () => null, snapshot: () => [], marks: () => [], weapons: { shots: () => ({ paths: [], hits: [] }) } },
    })
    tick()
    tick()
    vi.runAllTimers()
    expect(complete).toHaveBeenCalledTimes(1)
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ missionName: name, outcome: 'killed', canContinue: false }))
    const dispose = vi.fn()
    const enterFlight = vi.fn()
    const previous = { options: { airStart: true } }
    const app: App = Object.assign(Object.create(App.prototype), {
      flightSession: { dispose }, lastFlightArgs: previous, enterFlight,
    })
    app['restartFlight']()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(enterFlight).toHaveBeenCalledExactlyOnceWith({ ...previous, client: null })
    expect(app['flightSession']).toBeNull()
    vi.runAllTimers()
    expect(complete).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
