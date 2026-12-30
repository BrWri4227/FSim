/**
 * A CAS mission flown by several pilots: a real server, real clients and, for
 * each pilot, the launch, briefing, radio logic and tick of a real sortie. Only
 * the screen, the sound and the jets' own movement are the test's. Files using
 * it mock the explosion pools and the kneeboard, as for casSession.
 */
import { afterEach } from 'vitest'
import type { MultiplayerClient } from '../renderer/network/MultiplayerClient'
import type { Vec3 } from '../renderer/types/common'
import type { ScenarioDescriptor } from '../renderer/types/mission'
import { getTerrainHeightAtNED } from '../renderer/scene/TerrainHeight'
import { matchConfigForScenario } from '../shared/combat/groundRules'
import { DT, launchSortie, settle, stubBrowser, type SortieOptions } from './casSession'
import { multiplayerClients, waitFor } from './multiplayerClients'

/** Launch this client's jet into the session's mission. */
async function launchPilot(client: MultiplayerClient, scenario: ScenarioDescriptor, options: SortieOptions = {}) {
  stubBrowser()
  const sortie = await launchSortie(scenario, { judged: true, ...options, client })
  sortie.controls.fireGun = false
  sortie.player.state.invincible = true // The air defences are not what is on trial.
  const id = client.getLocalPlayerId()!
  let releases = 0
  const unit = (unitId: string) => sortie.em.getGroundTargets().find(u => u.entityId === unitId)
  return {
    ...sortie, client, id, unit,
    units: () => sortie.em.getGroundTargets(),
    wrecks: () => sortie.em.getGroundWrecks().map(w => w.entityId).sort(),
    /** Hold the jet over a map point, 300 m up; the server measures a hit's range from there. */
    over(north: number, east: number) {
      const down = -(getTerrainHeightAtNED([north, east, 0]) + 300)
      Object.assign(sortie.player.state, { positionNED: [north, east, down], velocityNED: [150, 0, 0], onGround: false })
    },
    /** A bomb of this pilot's goes off on these units, as his weapons report it. */
    bomb(unitIds: readonly string[], raw = 187) {
      for (const targetId of unitIds) {
        const { positionNED } = unit(targetId)!.state
        sortie.bus.emit({
          kind: 'HIT', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', targetId, targetKind: 'GROUND',
          damage: raw, rawDamage: raw, damageKind: 'BOMB', impactNED: [...positionNED],
        })
      }
    },
    /** A weapon of this pilot's that the JTAC judges, let go far from everything unless told otherwise. */
    release(weaponId = 'mk82', shooterState: { positionNED: Vec3; velocityNED: Vec3 } = { positionNED: [0, 0, -3000], velocityNED: [150, 0, 0] }) {
      const own = { shooterId: 'player', weaponId, weaponClass: 'BOMB', releaseId: `by_hand_${++releases}` } as const
      sortie.bus.emit({ kind: 'RELEASE', ...own, shooterState })
      return {
        impact: (north: number, east: number) => sortie.bus.emit({ kind: 'IMPACT', ...own, impactNED: [north, east, 0] }),
        hit: (targetId: string, raw: number) => sortie.bus.emit({
          kind: 'HIT', ...own, targetId, targetKind: 'GROUND', damage: raw, rawDamage: raw, damageKind: 'BOMB',
          impactNED: [...unit(targetId)!.state.positionNED],
        }),
      }
    },
    /** Back to the lobby on the same connection: the real teardown of the sortie. */
    leaveCockpit() {
      sortie.flight.dispose({ preserveMultiplayer: true })
    },
    /** What his comms line has shown. */
    texts: () => sortie.heard(),
  }
}

export type CoopPilot = Awaited<ReturnType<typeof launchPilot>>

export function coopCasGames() {
  const { startServer, joinClient } = multiplayerClients()
  const flying: CoopPilot[] = []

  afterEach(() => {
    for (const { em, player, flight } of flying.splice(0)) {
      if (flight.disposed) continue
      em.dispose()
      player.dispose()
    }
  })

  /** Tick these games as time passes, until it holds. */
  const until = (pilots: readonly CoopPilot[], predicate: () => boolean, message: string, timeoutMs = 10_000) => waitFor(() => {
    for (let i = 0; i < 6; i++) for (const pilot of pilots) if (!pilot.flight.disposed) pilot.flight.tick(DT)
    return predicate()
  }, message, timeoutMs)

  /** Sim seconds in every game, with the network running alongside. */
  const step = async (pilots: readonly CoopPilot[], seconds: number) => {
    for (let i = Math.round(seconds / DT); i > 0; i--) {
      for (const pilot of pilots) if (!pilot.flight.disposed) pilot.flight.tick(DT)
      if (i % 6 === 0) await settle()
    }
    await settle()
  }

  async function launch(...args: Parameters<typeof launchPilot>) {
    const pilot = await launchPilot(...args)
    flying.push(pilot)
    return pilot
  }

  /** `count` pilots in a live match of this mission, all launched. The first runs the battlefield. */
  async function coopCas(
    scenario: ScenarioDescriptor, count = 2,
    { timeLimitSec, server: serverOptions, ...options }: SortieOptions & {
      timeLimitSec?: number; server?: Parameters<typeof startServer>[0]
    } = {},
  ) {
    // A test runs faster than the clock the server counts messages by.
    const server = await startServer({ msgRateLimit: 100_000, ...serverOptions })
    const clients: MultiplayerClient[] = []
    for (let i = 0; i < count; i++) clients.push(await joinClient(server.port, `Pilot${i + 1}`, 'a10c'))
    const host = clients[0]!
    const config = matchConfigForScenario(host.getMatchConfig(), scenario.id)
    host.setMatchConfig({ ...config, ...(timeLimitSec !== undefined && { timeLimitSec }) })
    await waitFor(() => clients.every(c => c.getMatchConfig().scenarioId === scenario.id), 'the mission was not picked')
    host.startMatch()
    await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
    const pilots: CoopPilot[] = []
    for (const client of clients) {
      pilots.push(await launch(client, scenario, options))
      await until(pilots, () => host.isSimulator(), 'the host never got the battlefield')
    }
    await until(pilots, () => clients.every(c =>
      c.getRemoteSnapshots().length === count - 1 && c.getRemoteSnapshots().every(p => p.state)), 'not everyone is flying')
    return { server, clients, pilots, host }
  }

  return { coopCas, launch, until, step, startServer, joinClient }
}
