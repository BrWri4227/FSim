import { Scene } from 'three'
import { vi } from 'vitest'
import { F16C } from '../renderer/data/aircraft/f16c'
import { EntityManager } from '../renderer/entities/EntityManager'
import { PlayerAircraft } from '../renderer/entities/PlayerAircraft'
import { FlightSession } from '../renderer/FlightSession'
import { applyPlayerSpawn } from '../renderer/mission/ScenarioSpawner'
import { getMultiplayerScenario } from '../renderer/mission/scenarios'
import { CombatBatcher } from '../renderer/network/CombatBatcher'
import type { MultiplayerClient } from '../renderer/network/MultiplayerClient'

/**
 * One pilot's flight in the session's mission, started and synced by the real
 * session code. Nothing is drawn and no frame loop runs, so nobody moves.
 */
export async function coopGame(client: MultiplayerClient) {
  const scenario = getMultiplayerScenario(client.getMatchConfig().scenarioId)
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  // As the session's constructor leaves him: on the scenario start.
  applyPlayerSpawn(player, scenario)
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: client, multiplayerConfig: { mode: 'join' }, scenario, player, entityManager: manager,
    hud: { setLocalNetworkId() {}, setScoreboard() {}, setLinkQuality() {}, setMatchStatus() {}, notifyKill() {} },
    audioManager: { play() {} }, replay: { mark() {} }, combatBatcher: new CombatBatcher(),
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
    client, player, manager, session,
    /** The AI this game runs itself. */
    ai: () => manager.getSimulatedAI(),
    /** The AI it shows on another pilot's word. */
    mirrored: () => [...session['trackedAIIds']].sort(),
    tick: () => session['syncMultiplayer'](1 / 60),
    dispose() {
      manager.dispose()
      player.dispose()
    },
  }
}
