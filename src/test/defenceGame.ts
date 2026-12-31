import { afterEach } from 'vitest'
import type { CombatEvent } from '../renderer/combat/CombatEvents'
import { groundPlacements } from '../renderer/mission/groundPlacement'
import { GROUND_WAR } from '../renderer/mission/groundWar'
import type { MultiplayerClient } from '../renderer/network/MultiplayerClient'
import { getTerrainHeightAtNED } from '../renderer/scene/TerrainHeight'
import type { AircraftSpec } from '../renderer/types/aircraft'
import type { Team } from '../shared/network/MultiplayerTypes'
import { coopGame } from './coopGame'
import { multiplayerClients, waitFor } from './multiplayerClients'

export const DT = 1 / 60
const UNITS = groundPlacements(GROUND_WAR)

export type Game = Awaited<ReturnType<typeof coopGame>>
export type Hit = Extract<CombatEvent, { kind: 'HIT' }>

/**
 * Ground War games through a real server, with the jets held where the test puts
 * them and the ground units' fire run on whichever machine owns it.
 */
export function defenceGames() {
  const { startServer, joinClient } = multiplayerClients()
  const games: Game[] = []

  afterEach(() => {
    for (const pilot of games.splice(0)) pilot.dispose()
  })

  async function game(client: MultiplayerClient, spec?: AircraftSpec): Promise<Game> {
    const pilot = await coopGame(client, spec)
    // What the session's constructor does.
    Object.assign(pilot.session, { combatEvents: pilot.manager.combatEvents })
    pilot.session['wireHitReports']()
    games.push(pilot)
    return pilot
  }

  const tickUntil = (flying: Game[], predicate: () => boolean, message: string) => waitFor(() => {
    for (const pilot of flying) {
      pilot.tick()
      // A remote jet moves as it is drawn.
      pilot.manager.updateMeshes()
    }
    return predicate()
  }, message)

  /** A live Ground War. The RED pilot flies first, so his machine runs the air defences. */
  async function groundWar() {
    const server = await startServer()
    const red = await joinClient(server.port, 'Host', 'f16c', 'RED')
    const blue = await joinClient(server.port, 'Guest', 'f16c', 'BLUE')
    red.setMatchConfig({ ...red.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id, scoreLimit: 500 })
    await waitFor(() => blue.getMatchConfig().scoreLimit === 500, 'the rules did not reach the guest')
    red.startMatch()
    await waitFor(() => [red, blue].every(c => c.getMatchState().phase === 'LIVE'), 'Ground War did not start')
    const host = await game(red)
    await tickUntil([host], () => red.isSimulator(), 'the host never got the battlefield')
    const guest = await game(blue)
    return { server, host, guest }
  }

  /** The unit of this side and type, as this game has it. */
  function unit(pilot: Game, side: Team, unitType: string) {
    const { id } = UNITS.find(u => u.team === side && u.unitType === unitType)!
    return pilot.manager.getGroundTargets().find(u => u.entityId === id)!
  }

  /** Leave the pilot's game only these units, so that no other joins the fight. */
  function onlyUnits(pilot: Game, ...keep: ReturnType<typeof unit>[]): void {
    const all = pilot.manager['groundTargets']
    all.splice(0, all.length, ...keep)
  }

  /** Hold a jet in the air, this far north of a unit and above its ground. */
  function place(pilot: Game, site: ReturnType<typeof unit>, northM: number, aglM: number): void {
    const [n, e] = site.state.positionNED
    const state = pilot.player.state
    state.positionNED = [n + northM, e, -(getTerrainHeightAtNED(site.state.positionNED) + aglM)]
    state.velocityNED = [0, 0, 0]
    state.attitudeQuat = [1, 0, 0, 0]
    state.onGround = false
  }

  /** Until the host's game shows the guest where he now is. */
  async function arrive(host: Game, guest: Game): Promise<void> {
    const id = guest.client.getLocalPlayerId()!
    const [n, e] = guest.player.state.positionNED
    await tickUntil([host, guest], () => {
      const shown = host.manager.getAllAircraft().find(a => a.entityId === id)?.state.positionNED
      return shown !== undefined && Math.hypot(shown[0] - n, shown[1] - e) < 1
    }, 'the guest did not arrive in the host\'s game')
  }

  /** Run the battlefield, with no network traffic, until `done` or the time is up; every hit on a pilot. */
  function engage(host: Game, done: (hits: Hit[]) => boolean, seconds = 60): Hit[] {
    const hits: Hit[] = []
    const off = host.manager.combatEvents.on('HIT', e => { if (e.targetKind === 'AIR') hits.push(e) })
    for (let step = 0; step < seconds / DT && !done(hits); step++) host.manager.update(DT, host.player)
    off()
    return hits
  }

  /** Long enough for the combat batch to leave. */
  function sendBatches(host: Game): void {
    for (let step = 0; step < 12; step++) host.session['syncSessionEvents'](DT)
  }

  return { startServer, joinClient, game, groundWar, unit, onlyUnits, place, arrive, engage, sendBatches, tickUntil }
}
