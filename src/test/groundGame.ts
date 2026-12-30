import { Scene } from 'three'
import { vi } from 'vitest'
import { F16C } from '../renderer/data/aircraft/f16c'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../renderer/entities/EntityManager'
import { PlayerAircraft } from '../renderer/entities/PlayerAircraft'
import { FlightSession } from '../renderer/FlightSession'
import { GROUND_WAR } from '../renderer/mission/groundWar'
import { spawnScenario } from '../renderer/mission/ScenarioSpawner'
import { CombatBatcher } from '../renderer/network/CombatBatcher'
import { WeaponFxBatcher } from '../renderer/network/WeaponFxBatcher'
import type { MultiplayerClient } from '../renderer/network/MultiplayerClient'
import { createCombatFeedback } from '../renderer/ui/combatFeedback'

/** One pilot's Ground War game: the real session sync and combat feedback, with what he sees and hears recorded. */
export function groundGame(client: MultiplayerClient) {
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  manager.setLocalTeam(client.getProfile().team!)
  spawnScenario(GROUND_WAR, manager, player, { multiplayer: true, suppressAI: !client.isHost() })
  const destroyed: string[] = []
  manager.combatEvents.on('DESTROYED', e => { destroyed.push(e.targetId) })
  const hud = {
    notifyKill: vi.fn(), notifyKillScored: vi.fn(),
    setLocalNetworkId() {}, setScoreboard() {}, setLinkQuality() {}, setMatchStatus() {},
  }
  const audio = { play: vi.fn() }
  const replay = { mark: vi.fn(), recording: () => null, landing: null, snapshot: () => null, marks: () => [], weapons: { shots: () => ({ paths: [], hits: [] }) } }
  const transmit = vi.fn()
  const onComplete = vi.fn()
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: client, multiplayerConfig: { mode: 'join' }, localNetworkId: client.getLocalPlayerId(),
    scenario: GROUND_WAR, player, entityManager: manager, hud, audioManager: audio, replay, transmit, onComplete,
    combatBatcher: new CombatBatcher(), weaponFxBatcher: new WeaponFxBatcher(), trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(),
    // What the end of a sortie reads.
    simTimeSec: 0, sessionDeaths: 0, missionTracker: null, sortieStats: { finalize: () => ({}) },
    landingRecord: { goArounds: 0, last: null }, nav: { distance: 0 }, exitPodControl() {}, endTasking() {},
  })
  createCombatFeedback(manager.combatEvents, {
    hud, audio, replay,
    stats: { onWeaponHit() {}, onMissileLaunch() {} },
    localShooterId: LOCAL_PLAYER_SOURCE_ID,
    localDisplayName: () => client.getProfile().callsign!,
    announceSplash: transmit,
    killerName: id => id,
    isMultiplayerLive: () => session['isMultiplayerLive'](),
    slots: {},
  })
  return {
    client, hud, audio, replay, transmit, onComplete, manager, session, destroyed,
    wrecks: () => manager.getGroundWrecks().map(w => w.entityId),
    tick() {
      manager.update(1 / 60, player)
      session['syncSessionEvents'](1 / 60)
    },
    dispose() {
      manager.dispose()
      player.dispose()
    },
  }
}
