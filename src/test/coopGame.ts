import { Scene } from 'three'
import { vi } from 'vitest'
import { F16C } from '../renderer/data/aircraft/f16c'
import { EntityManager } from '../renderer/entities/EntityManager'
import { PlayerAircraft } from '../renderer/entities/PlayerAircraft'
import { FlightSession } from '../renderer/FlightSession'
import { ContactSteps } from '../renderer/mission/contactSteps'
import { applyPlayerSpawn } from '../renderer/mission/ScenarioSpawner'
import { getMultiplayerScenario } from '../renderer/mission/scenarios'
import { CombatBatcher } from '../renderer/network/CombatBatcher'
import { WeaponFxBatcher } from '../renderer/network/WeaponFxBatcher'
import type { AircraftSpec } from '../renderer/types/aircraft'
import type { MultiplayerClient } from '../renderer/network/MultiplayerClient'

/**
 * One pilot's flight in the session's mission, started and synced by the real
 * session code. Nothing is drawn and no frame loop runs, so nobody moves.
 */
export async function coopGame(client: MultiplayerClient, spec: AircraftSpec = F16C) {
  const scenario = getMultiplayerScenario(client.getMatchConfig().scenarioId)
  const scene = new Scene()
  const player = new PlayerAircraft(spec, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  // As the session's constructor leaves him: on the scenario start.
  applyPlayerSpawn(player, scenario)
  const hud = {
    setLocalNetworkId() {}, setScoreboard() {}, setLinkQuality() {}, setMatchStatus() {}, notifyKill: vi.fn(), notifyPhase: vi.fn(), setMissionStatus() {}, notifyKillScored() {}, acknowledgeDamage() {},
  }
  const onComplete = vi.fn()
  let torn = false
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: client, multiplayerConfig: { mode: 'join' }, scenario, player, entityManager: manager,
    hud, transmit() {}, audioManager: { play() {}, speakUtterance() {} }, onComplete,
    // What the end of a sortie reads.
    simTimeSec: 0, sortieStats: { finalize: () => ({}) }, landingRecord: { goArounds: 0, last: null }, nav: { distance: 0 },
    exitPodControl() {}, endTasking() {},
    replay: { mark() {}, recording: () => null, landing: null, snapshot: () => null, marks: () => [], weapons: { shots: () => ({ paths: [], hits: [] }) } }, combatBatcher: new CombatBatcher(), weaponFxBatcher: new WeaponFxBatcher(),
    sharedMatch: null, matchResult: 'aborted', flownThisLeg: false, sharedLeg: 0, legBanditsFor: '', objectivesReported: new Set(),
    seenInboundMissileIds: new Set(), contactSteps: new ContactSteps(),
    coopWaveTimerSec: FlightSession['COOP_WAVE_DELAY_SEC'],
    trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(), _remoteIdSwap: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(), sessionDeaths: 0,
    loop() {}, onVisibility() {}, openChecklist() {}, startBriefing() {}, watchForDisconnect() {},
  })
  // Starting a flight only listens to the page; stubbed no longer, since models probe it.
  const page = { addEventListener() {}, removeEventListener() {} }
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', page)
  try {
    await session['startInternal']()
  } finally {
    vi.unstubAllGlobals()
  }
  return {
    client, player, manager, session, hud, onComplete,
    /** The real teardown of a sortie that goes back to the lobby; the screens and the sound are stubbed. */
    leaveCockpit() {
      const gone = { dispose() {} }
      Object.assign(session, {
        cameraManager: { setPadlockTarget() {}, dispose() {} }, sceneManager: { scene, dispose() {} },
        hud: { ...hud, dispose() {} }, audioManager: { play() {}, dispose() {} },
        desk: gone, inputManager: gone, combatFeedback: gone, debugOverlay: gone, debugVisuals: gone,
        flareEffect: gone, chaffEffect: gone, cockpit: gone, podCamera: gone, maverickCamera: gone,
        postFX: gone, lowFlight: gone, airfieldLife: gone, exitPodControl() {}, endTasking() {},
      })
      vi.stubGlobal('window', page)
      vi.stubGlobal('document', { ...page, getElementById: () => null })
      vi.stubGlobal('cancelAnimationFrame', () => {})
      try {
        session.dispose({ preserveMultiplayer: true })
        torn = true
      } finally {
        vi.unstubAllGlobals()
      }
    },
    /** The AI this game runs itself. */
    ai: () => manager.getSimulatedAI(),
    /** The AI it shows on another pilot's word. */
    mirrored: () => [...session['trackedAIIds']].sort(),
    tick: () => session['syncMultiplayer'](1 / 60),
    /** The mission's own step, which the frame loop runs last. */
    mission: () => session['updateMissionEnd'](1 / 60),
    tracker: () => session['missionTracker']!,
    dispose() {
      if (torn) return
      manager.dispose()
      player.dispose()
    },
  }
}
