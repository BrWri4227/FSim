/**
 * Pins the per-tick order documented at the top of FlightSession.tick (the
 * numbered [1]..[10] block). Moving one of the pinned steps, or stepping the
 * shared explosion pool anywhere but once in the session tick (research P-18),
 * fails here by name.
 *
 * The session is built with the prototype harness used by FlightSession.test:
 * no WebGL, no scene, only stubs for the members tick touches.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('./scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn().mockName('stepExplosionPool'),
}))
vi.mock('./scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('./scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn().mockName('stepAircraftExplosions'),
}))
vi.mock('./ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { createAttackRun } from '../test/casAttackRun'
import { DT, stubBrowser } from '../test/casSession'
import { A10C } from './data/aircraft/a10c'
import { buildStationLoadout } from './data/weapons/stationLoadout'
import { FlightSession } from './FlightSession'
import { PASS_QUIET_SEC } from './mission/cas/CasBda'
import { OPEN_FIELD } from './mission/scenarios'
import { stepExplosionPool } from './scene/ExplosionEffect'
import { stepAircraftExplosions } from './scene/AircraftExplosion'

function tickHarness() {
  const scene = { name: 'scene' }
  const player = {
    enginesStarted: true,
    spec: { engine: { afterburnerThrottleMin: 0.8 }, nation: 'USA' },
    state: { ejected: false, throttle: 0.5, positionNED: [0, 0, -1000], velocityNED: [150, 0, 0], onGround: false },
    autopilot: { navTarget: null, spdActive: false },
    update: vi.fn().mockName('player.update'),
    stepJettisoned: vi.fn(),
    rwr: { addMissileThreats: vi.fn() },
    cmdsProgrammer: { notifyThreats: vi.fn() },
  }
  const entityManager = {
    commandWingmen: vi.fn(),
    getHostiles: () => [],
    getGroundTargets: () => [],
    update: vi.fn().mockName('entityManager.update'),
    getAllAircraft: () => [],
    getWingmen: () => [],
    getLocalTeam: () => 'BLUE',
    teamOf: () => 'BLUE',
    getInboundMissiles: vi.fn<() => import('./entities/EntityManager').InboundMissile[]>(() => []),
  }
  const awacs = { update: vi.fn().mockName('awacs.update') }
  const audioManager = { update: vi.fn().mockName('audioManager.update'), play: vi.fn(), playThrottleClick: vi.fn() }
  const syncMultiplayer = vi.fn().mockName('syncMultiplayer')
  const updateMissionEnd = vi.fn().mockName('updateMissionEnd')
  const radio = vi.fn()
  const briefing = { delivered: [{ number: 7 }], tick: vi.fn().mockName('briefing.tick') }
  const casMarks = { update: vi.fn().mockName('casMarks.update'), transmit: vi.fn().mockName('casMarks.transmit') }
  const casBda = { update: vi.fn().mockName('casBda.update') }
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    simTimeSec: 0,
    isMultiplayerLive: () => false,
    inputManager: { getControls: () => ({ throttle: 0.5 }), setThrottle: vi.fn(), pollAimingActions: () => ({ sightMode: false, visualTargetCycle: false, padlockHold: false }) },
    switches: {},
    previousThrottle: null,
    player,
    radioVoice: { play: radio },
    hud: { setInboundPicture: vi.fn(), showCaption: vi.fn(), isRadarShootCueActive: () => false },
    audioManager,
    entityManager,
    cameraManager: { setLookBack: vi.fn(), setPadlockHeld: vi.fn(), togglePadlock: vi.fn() },
    sceneManager: { scene },
    nav: { route: [] },
    localNetworkId: null,
    updatePilotOut: vi.fn(),
    updatePractice: vi.fn(),
    syncMultiplayer,
    awacs,
    seenInboundMissileIds: new Set<string>(),
    sortieStats: { onIncomingMissile: vi.fn() },
    wasRadarShootCueActive: false,
    sampleFlightState: vi.fn(),
    updateCoopWaves: vi.fn(),
    updateMissionEnd,
    briefing,
    casMarks,
    casBda,
    casField: () => 'the field',
  })
  return { session, scene, player, entityManager, awacs, audioManager, syncMultiplayer, updateMissionEnd, radio, briefing, casMarks, casBda }
}

describe('FlightSession tick order', () => {
  it('runs the pinned session steps in the documented order', () => {
    vi.mocked(stepExplosionPool).mockClear()
    vi.mocked(stepAircraftExplosions).mockClear()
    const h = tickHarness()

    h.session['tick'](DT)

    // [2] -> [3] -> [4] -> [5] -> [7] -> [9] -> [10]
    expect(stepExplosionPool).toHaveBeenCalledBefore(h.player.update)
    expect(h.player.update).toHaveBeenCalledBefore(h.syncMultiplayer)
    expect(h.syncMultiplayer).toHaveBeenCalledBefore(h.entityManager.update)
    expect(h.entityManager.update).toHaveBeenCalledBefore(h.awacs.update)
    expect(h.awacs.update).toHaveBeenCalledBefore(h.audioManager.update)
    expect(h.audioManager.update).toHaveBeenCalledBefore(h.updateMissionEnd)

    for (const step of [h.player.update, h.syncMultiplayer, h.entityManager.update, h.awacs.update,
      h.audioManager.update, h.updateMissionEnd]) {
      expect(step).toHaveBeenCalledTimes(1)
    }
  })

  it('marks at [6] after the entities, and calls it at [8] before the mission is judged at [10]', () => {
    const h = tickHarness()

    h.session['tick'](DT)

    expect(h.entityManager.update).toHaveBeenCalledBefore(h.casMarks.update)
    expect(h.casMarks.update).toHaveBeenCalledBefore(h.awacs.update)
    expect(h.awacs.update).toHaveBeenCalledBefore(h.briefing.tick)
    expect(h.briefing.tick).toHaveBeenCalledBefore(h.casMarks.transmit)
    expect(h.casMarks.transmit).toHaveBeenCalledBefore(h.updateMissionEnd)
    expect(h.casMarks.update).toHaveBeenCalledExactlyOnceWith(
      DT, expect.objectContaining({ airborne: true }), [], true)
    expect(h.casMarks.transmit).toHaveBeenCalledTimes(1)
  })

  it('closes a damage report at [8], after the brief and before the mark calls and the verdict', () => {
    const h = tickHarness()

    h.session['tick'](DT)

    expect(h.briefing.tick).toHaveBeenCalledBefore(h.casBda.update)
    expect(h.casBda.update).toHaveBeenCalledBefore(h.casMarks.transmit)
    expect(h.casBda.update).toHaveBeenCalledBefore(h.updateMissionEnd)
    expect(h.casBda.update).toHaveBeenCalledExactlyOnceWith(DT, 'the field')
  })

  it('voices an inbound missile once, when it is first seen', () => {
    const h = tickHarness()
    h.entityManager.getInboundMissiles.mockReturnValue([
      { id: 'test-missile', positionNED: [0, 0, 0], velocityNED: [0, 0, 0] },
    ])
    h.session['tick'](DT)
    h.session['tick'](DT)
    expect(h.radio).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      text: 'AWACS: Incoming missile', clips: ['awacs.incoming_missile'], priority: 'urgent',
    }))
  })

  it('says a missile warning that was cut off again, while a missile is still inbound', async () => {
    const h = tickHarness()
    const ends: ((outcome: string) => void)[] = []
    h.radio.mockImplementation(() => new Promise(done => { ends.push(done) }))
    h.entityManager.getInboundMissiles.mockReturnValue([
      { id: 'test-missile', positionNED: [0, 0, 0], velocityNED: [0, 0, 0] },
    ])
    h.session['tick'](DT)
    ends[0]!('interrupted')
    await new Promise<void>(done => setImmediate(done))
    expect(h.radio).toHaveBeenCalledTimes(2)

    h.entityManager.getInboundMissiles.mockReturnValue([])
    h.session['tick'](DT)
    ends[1]!('interrupted')
    await new Promise<void>(done => setImmediate(done))
    expect(h.radio).toHaveBeenCalledTimes(2)
  })

  it('defers damage audio until the inbound threat clears and plays it once', () => {
    const h = tickHarness()
    h.session['pendingDamageSound'] = true
    h.entityManager.getInboundMissiles.mockReturnValueOnce([
      { id: 'test-missile', positionNED: [0, 0, 0], velocityNED: [0, 0, 0] },
    ])
    h.session['tick'](DT)
    expect(h.audioManager.play).not.toHaveBeenCalledWith('HIT')
    h.session['tick'](DT)
    h.session['tick'](DT)
    expect(h.audioManager.play.mock.calls.filter(call => call[0] === 'HIT')).toHaveLength(1)
  })

  it('steps the shared explosion pool exactly once per tick, on the session scene', () => {
    vi.mocked(stepExplosionPool).mockClear()
    vi.mocked(stepAircraftExplosions).mockClear()
    const h = tickHarness()

    h.session['tick'](DT)
    expect(stepExplosionPool).toHaveBeenCalledTimes(1)
    expect(stepExplosionPool).toHaveBeenCalledWith(h.scene, DT)
    expect(stepAircraftExplosions).toHaveBeenCalledTimes(1)
    expect(stepAircraftExplosions).toHaveBeenCalledWith(h.scene, DT)

    h.session['tick'](DT)
    h.session['tick'](DT)
    expect(stepExplosionPool).toHaveBeenCalledTimes(3)
    expect(stepAircraftExplosions).toHaveBeenCalledTimes(3)
  })
})

describe('FlightSession tick order on a CAS sortie', () => {
  it('judges the attack before the pass report closes', async () => {
    stubBrowser()
    const { stores } = buildStationLoadout(A10C, { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' })
    const s = await createAttackRun(OPEN_FIELD, { stores })
    const assessor = s.flight.attackAssessor
    const bda = s.flight.casBda

    // An unrequested bomb on a tank, and an earlier impact that starts the pass's quiet time.
    await s.drop('mk82', s.tanksOf()[0]!, { heightM: 700, diveDeg: 30, wait: false })
    s.impact()
    await s.flySec(PASS_QUIET_SEC + 0.5)
    expect(s.player.bombs.outstandingCount).toBe(1)
    expect(bda.history).toEqual([])
    expect(assessor.buildDebrief().passes[0].deviations).toEqual([])

    // The bomb is gone with no effect, so one tick both settles it and closes the pass.
    s.player.bombs.clear()
    const judged = vi.spyOn(assessor, 'tick')
    const reported = vi.spyOn(bda, 'update')
    const heard = vi.fn()
    Object.assign(s.audioManager, { update: heard })
    s.flight.tick(DT)

    expect(judged).toHaveBeenCalledBefore(reported)
    expect(reported).toHaveBeenCalledBefore(heard)
    expect(bda.history).toHaveLength(1)
    const [pass] = assessor.buildDebrief().passes
    expect(pass.report).toBe(bda.history[0])
    expect(pass.deviations).toMatchObject([{ kind: 'WRONG_ORDNANCE', spoken: true }])
    expect(s.heard().slice(-2)).toEqual(['Axe 21: Wrong ordnance.', bda.history[0].call.text])
    vi.unstubAllGlobals()
  })
})
