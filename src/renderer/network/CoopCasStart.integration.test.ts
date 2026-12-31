/** Where each pilot of a CAS team starts: his own choice in the lobby, his own place, and one mission for all. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))
vi.mock('../ui/RespawnOverlay', () => ({ RespawnOverlay: class { dispose = vi.fn() } }))

import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { settle } from '../../test/casSession'
import { waitFor } from '../../test/multiplayerClients'
import { matchConfigForScenario } from '../../shared/combat/groundRules'
import { A10C } from '../data/aircraft/a10c'
import { briefLines } from '../mission/cas/Brief'
import type { CasTask } from '../mission/cas/CasCatalog'
import { freeRunwayPlace, runwayPlace } from '../mission/missionSpawn'
import { initialSpawn } from '../mission/multiplayerSpawn'
import { applyRunwaySpawn } from '../mission/ScenarioSpawner'
import { OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import { saveSettings } from '../persistence'
import { createMemoryBackend, setStorageBackend } from '../persistence/Storage'
import { getGroundClearance } from '../scene/PlaceholderMeshes'
import { RWY_HALF_W } from '../scene/airbase/AirbaseLayout'
import { getRunwaySpawnNED, getTerrainHeightAtNED, RUNWAY_HALF_LEN_M } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import type { ScenarioDescriptor } from '../types/mission'
import { casStartScenario, type CasStart } from '../ui/CasBriefingScreen'
import { MultiplayerLobbyScreen, type LobbyLaunchArgs } from '../ui/MultiplayerLobbyScreen'
import type { MultiplayerClient } from './MultiplayerClient'

const { coopCas, launch, until, step, startServer, joinClient } = coopCasGames()

const linesOf = (task: CasTask) => briefLines(task.brief).map(l => l.text)
const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
/** Everyone hears out what is on the air as time passes, until it holds. */
const listen = (pilots: readonly CoopPilot[], predicate: () => boolean, message: string) => until(pilots, () => {
  for (const pilot of pilots) pilot.radio.finish()
  return predicate()
}, message)
const times = (pilot: CoopPilot, text: string) => pilot.texts().filter(t => t === text).length

async function lobby(count: number, scenario: ScenarioDescriptor, aircraftId = 'a10c') {
  const server = await startServer({ msgRateLimit: 100_000 })
  const clients: MultiplayerClient[] = []
  for (let i = 0; i < count; i++) clients.push(await joinClient(server.port, `Pilot${i + 1}`, aircraftId))
  const host = clients[0]!
  const choose = async (id: string) => {
    host.setMatchConfig(matchConfigForScenario(host.getMatchConfig(), id))
    await waitFor(() => clients.every(c => c.getMatchConfig().scenarioId === id), 'the mission was not picked')
  }
  const start = async () => {
    host.startMatch()
    await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  }
  await choose(scenario.id)
  return { clients, host, choose, start }
}

/** A live match with one pilot launched for each of these starts, in order. */
async function team(scenario: ScenarioDescriptor, ...starts: CasStart[]) {
  const { clients, start } = await lobby(starts.length, scenario)
  await start()
  const pilots: CoopPilot[] = []
  const join = async () => {
    const at = pilots.length
    pilots.push(await launch(clients[at]!, casStartScenario(scenario, starts[at]!)))
    await until(pilots, () => clients[0]!.isSimulator() && pilots.every(p =>
      p.client.getRemoteSnapshots().filter(r => r.state).length === pilots.length - 1), 'not everyone sees everyone')
  }
  return { clients, pilots, join, everyone: async () => { for (const _ of starts) await join() } }
}

/** What the lobby touches of a page: its nodes, their text and their clicks. */
class NodeStub {
  style: Record<string, string> = {}
  children: NodeStub[] = []
  textContent = ''
  disabled = false
  onclick?: () => void
  constructor(private parent?: NodeStub) {}
  set innerHTML(_: string) { this.children = [] }
  get all(): NodeStub[] { return this.children.flatMap(child => [child, ...child.all]) }
  appendChild(node: NodeStub): void { node.parent = this; this.children.push(node) }
  append(...nodes: NodeStub[]): void { nodes.forEach(node => this.appendChild(node)) }
  setAttribute(): void {}
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this) }
}

/** This pilot's lobby screen, on the connection he has. */
function lobbyScreen(client: MultiplayerClient) {
  const body = new NodeStub()
  vi.stubGlobal('document', { body, createElement: () => new NodeStub() })
  vi.stubGlobal('window', {})
  const onLaunch = vi.fn<(args: LobbyLaunchArgs) => void>()
  const screen = new MultiplayerLobbyScreen({ onLaunch, onBack: vi.fn() },
    { client, config: { mode: 'join', host: '127.0.0.1', port: 45454 } })
  const button = (label: string) => body.all.find(node => node.textContent === label)
  return {
    /** The start that is lit, null when neither is, undefined when there is no choice. */
    chosen: (): string | null | undefined => {
      const toggles = ['AIR START NEAR IP', 'RUNWAY START'].map(button)
      if (toggles.every(node => !node)) return undefined
      return toggles.find(node => node?.style['cssText']?.includes('#00ff88'))?.textContent ?? null
    },
    press: (label: string) => button(label)!.onclick!(),
    /** Press Launch: the scenario the flight is given. The screen then goes, as the app has it. */
    launch: () => {
      button('LAUNCH MISSION')!.onclick!()
      screen.dispose()
      return onLaunch.mock.lastCall![0].scenario
    },
    launched: () => onLaunch.mock.lastCall![0],
    dispose: () => screen.dispose(),
  }
}

beforeEach(() => { setStorageBackend(createMemoryBackend()) })
afterEach(() => {
  setStorageBackend(null)
  vi.restoreAllMocks()
})

describe('the choice in the lobby', () => {
  it('each pilot chooses his own start for a CAS mission', async () => {
    const { clients, choose, start } = await lobby(2, OPEN_FIELD)
    const [alpha, bravo] = clients as [MultiplayerClient, MultiplayerClient]
    const [a, b] = [lobbyScreen(alpha), lobbyScreen(bravo)]
    expect([a.chosen(), b.chosen()]).toEqual(['AIR START NEAR IP', 'AIR START NEAR IP'])

    const sent = vi.spyOn(alpha as unknown as { send: () => void }, 'send')
    a.press('RUNWAY START')
    expect(a.chosen()).toBe('RUNWAY START')
    expect(sent).not.toHaveBeenCalled()
    // Only a CAS mission has two starts, and the choice is still there for the next one.
    await choose('op_long_reach')
    expect([a.chosen(), b.chosen()]).toEqual([undefined, undefined])
    await choose('cas_open_field')
    expect(a.chosen()).toBe('RUNWAY START')
    await start()
    expect(b.chosen()).toBe('AIR START NEAR IP')

    const flown = [a.launch(), b.launch()]
    expect(flown.map(s => s.playerSpawn)).toEqual([{ onRunway: true }, OPEN_FIELD.cas!.starts.air])
    expect(flown.map(s => s.id)).toEqual(['cas_open_field', 'cas_open_field'])
    expect(OPEN_FIELD.playerSpawn).toBe(OPEN_FIELD.cas!.starts.air)

    // Back from the debrief, in the same lobby.
    const again = lobbyScreen(alpha)
    expect(again.chosen()).toBe('RUNWAY START')
    again.dispose()
  })

  it('another mission is launched as it was', async () => {
    const { clients, choose, start } = await lobby(1, OPEN_FIELD)
    const alpha = lobbyScreen(clients[0]!)
    alpha.press('RUNWAY START')
    await choose('iron_hand')
    await start()
    const { playerSpawn, id } = alpha.launch()
    expect(id).toBe('iron_hand')
    expect(playerSpawn.onRunway).toBeUndefined()
  })

  it('a pilot without ground weapons gets the recommended jet, and can still change it', async () => {
    saveSettings({ lastAircraftId: 'f22', lastLoadoutPreset: 'BALANCED' })
    const { clients, start } = await lobby(2, OPEN_FIELD, 'f22')
    const [alpha, bravo] = clients as [MultiplayerClient, MultiplayerClient]
    const [a, b] = [lobbyScreen(alpha), lobbyScreen(bravo)]
    await start()
    b.press('Air-to-air')

    a.launch()
    expect(a.launched().spec.id).toBe('a10c')
    expect(a.launched().stores.some(s => s.weaponId.startsWith('agm65'))).toBe(true)
    await waitFor(() => bravo.getRemoteSnapshots().some(r => r.profile.aircraftId === 'a10c'),
      'the other pilot was not told of the new jet')
    b.launch()
    expect(b.launched().stores.every(s => s.weaponId === 'aim9x')).toBe(true)
  })
})

const units = (pilot: CoopPilot) => pilot.units().map(u => ({ id: u.entityId, role: u.role, at: [...u.state.positionNED] }))

it('pilots with different starts fly the same mission', async () => {
  const { pilots, everyone } = await team(TIMBER_EDGE, 'runway', 'air')
  await everyone()
  const [a, b] = pilots as [CoopPilot, CoopPilot]
  const tasking = ({ flight }: CoopPilot) => [flight.briefing.brief, flight.taskingPoints, flight.casSync.task]
  expect(units(a).map(u => u.id)).toEqual(TREELINE.roster.map(u => u.id))
  expect(units(b)).toEqual(units(a))
  expect(tasking(b)).toEqual(tasking(a))

  // The mark the air pilot is given while the other still stands at base.
  await listen(pilots, () => !!b.flight.casMarks.mark && !!a.flight.casMarks.mark, 'the team got no mark')
  expect(a.player.state.onGround).toBe(true)
  expect(a.flight.casMarks.mark.originNED).toEqual(b.flight.casMarks.mark.originNED)

  b.bomb(TREELINE.targetIds)
  await listen(pilots, () => pilots.every(p => p.flight.casSync.task === 1), 'the second task did not open for both')
  expect(units(a).map(u => u.id)).toEqual(expect.arrayContaining(COLUMN.roster.map(u => u.id)))
  expect(units(b)).toEqual(units(a))
  expect(tasking(b)).toEqual(tasking(a))
}, 20_000)

describe('the place on the runway', () => {
  const [north, east] = getRunwaySpawnNED().positionNED
  const placed = (place: number): [number, number] => {
    const { forwardM, rightM } = runwayPlace(place)
    return [north + forwardM, east + rightM]
  }
  const apart = (a: Readonly<Vec3>, b: Readonly<Vec3>) => Math.hypot(a[0] - b[0], a[1] - b[1])

  it('sixteen pilots stand on the runway clear of each other', async () => {
    const { pilots, everyone } = await team(OPEN_FIELD, 'air')
    await everyone()
    const { player } = pilots[0]!
    const standing: Vec3[] = []
    for (let slot = 0; slot < 16; slot++) {
      applyRunwaySpawn(player, freeRunwayPlace(slot, standing))
      const { state } = player
      expect(state).toMatchObject({ onGround: true, gearDown: true, velocityNED: [0, 0, 0], attitudeQuat: [1, 0, 0, 0] })
      expect(state.sv.slice(0, 3)).toEqual(state.positionNED)
      const [n, e, d] = state.positionNED
      expect(Math.abs(n)).toBeLessThan(RUNWAY_HALF_LEN_M)
      expect(Math.abs(e) + A10C.mass.wingspanM / 2).toBeLessThan(RWY_HALF_W)
      expect(-d - getTerrainHeightAtNED([n, e, 0])).toBeCloseTo(getGroundClearance(A10C.id, true), 6)
      for (const other of standing) expect(apart(state.positionNED, other)).toBeGreaterThan(80)
      standing.push([n, e, d])
    }
  })

  it('a runway start is not pulled into the air formation', async () => {
    const { pilots, everyone } = await team(OPEN_FIELD, 'runway', 'air', 'runway')
    await everyone()
    const [a, b, c] = pilots as [CoopPilot, CoopPilot, CoopPilot]
    for (const [pilot, place] of [[a, 0], [c, 2]] as const) {
      const { state } = pilot.player
      expect(state).toMatchObject({ onGround: true, gearDown: true, gearPosition: 1, velocityNED: [0, 0, 0] })
      expect(state.positionNED.slice(0, 2)).toEqual(placed(place))
      expect(state.sv.slice(0, 6)).toEqual([...state.positionNED, 0, 0, 0])
    }
    const { positionNED, velocityNED } = OPEN_FIELD.cas!.starts.air
    expect(b.player.state.positionNED).toEqual(initialSpawn({
      kind: 'coop', team: 'BLUE', slot: 1, scenarioPositionNED: positionNED!, scenarioVelocityNED: velocityNED!,
    }).positionNED)
    expect(b.player.state.onGround).toBe(false)
  }, 20_000)

  it('a pilot who launches later gets a place nobody stands on', async () => {
    const { clients, pilots, join } = await team(OPEN_FIELD, 'runway', 'runway')
    await join()
    const { state } = pilots[0]!.player
    // Alpha has rolled forward onto the next pilot's place.
    state.positionNED = [...placed(1), state.positionNED[2]]
    await until(pilots, () => {
      const seen = clients[1]!.getRemoteSnapshots()[0]?.state
      return !!seen && Math.abs(seen.positionNED[0] - placed(1)[0]) < 1
    }, 'the next pilot does not see him there')
    await join()
    expect(pilots[1]!.player.state.positionNED.slice(0, 2)).toEqual(placed(2))
  }, 20_000)
})

describe('the brief', () => {
  const { ip } = ARMOUR.brief
  const [LINE_1] = linesOf(ARMOUR) as [string]

  it('a runway pilot and an air pilot are each briefed at the right time', async () => {
    const { pilots, everyone } = await team(OPEN_FIELD, 'runway', 'air')
    await everyone()
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    await until(pilots, () => times(b, LINE_1) > 0, 'the air pilot was not briefed')
    await step(pilots, 5)
    expect(a.texts()).toEqual([])
    expect(a.flight.briefing.delivered).toEqual([])
    a.over(ip.north - 5000, ip.east)
    await step(pilots, 5)
    expect(a.texts()).toEqual([])
    a.over(ip.north, ip.east)
    await step(pilots, 0.1)
    expect(pilots.map(p => times(p, LINE_1))).toEqual([1, 1])
  }, 20_000)

  /** He loses his jet, and has the next one without the wait. */
  async function anotherJet(pilots: readonly CoopPilot[], pilot: CoopPilot) {
    pilot.player.state.ejected = true
    await until(pilots, () => pilot.flight.respawning, 'his loss was not noticed')
    pilot.flight.completeRespawn()
    pilot.player.state.invincible = true
    expect(pilot.player.state.onGround).toBe(false)
  }

  it('a pilot lost before he reached the IP is briefed in his new jet, and only once', async () => {
    const { pilots, everyone } = await team(OPEN_FIELD, 'runway', 'air')
    await everyone()
    const a = pilots[0]!
    // Twice: the second jet is lost before the first word too.
    for (let loss = 0; loss < 2; loss++) {
      await anotherJet(pilots, a)
      expect(a.flight.briefing.delivered).toEqual([])
      expect(a.flight.nav.route[0].name).toContain(ip.name)
      await step(pilots, 1)
      expect(a.texts()).toEqual([])
    }
    await until(pilots, () => times(a, LINE_1) > 0, 'he was never briefed')
    expect(a.flight.briefing.delivered).toHaveLength(1)

    // He has heard some of it now, so the next jet is not read to.
    await anotherJet(pilots, a)
    expect(a.flight.briefing.delivered).toHaveLength(9)
    await step(pilots, 5)
    expect(times(a, LINE_1)).toBe(1)
  }, 20_000)

  it('a pilot who joined late and lost his jet is still not read to', async () => {
    const { clients, pilots, join } = await team(OPEN_FIELD, 'air', 'runway')
    await join()
    pilots[0]!.bomb([ARMOUR.targetIds[0]!])
    // Alpha's own game may know before the one who is about to launch.
    await until(pilots, () => pilots[0]!.wrecks().length > 0 &&
      clients[1]!.getGroundSnapshot().some(([,, destroyed]) => destroyed), 'the target did not fall')
    await join()
    const late = pilots[1]!
    expect(late.flight.briefing.delivered).toHaveLength(9)
    await anotherJet(pilots, late)
    await step(pilots, 5)
    await settle()
    expect(times(late, LINE_1)).toBe(0)
  }, 20_000)
})

it('in a large team every air pilot hears the brief and can bring the mark', async () => {
  const { pilots } = await coopCas(OPEN_FIELD, 9)
  const { ip } = OPEN_FIELD.cas!.tasks[0]!.brief
  const wide = pilots.at(-1)!
  const [north, east] = wide.player.state.positionNED
  expect(Math.hypot(north - ip.north, east - ip.east)).toBeGreaterThan(3000)
  await until(pilots, () => pilots.every(p => p.flight.briefing.delivered.length > 0 || p.texts().length > 0), 'somebody was not briefed')
  expect(wide.flight.casMarks['reachedIP']).toBe(true)
}, 20_000)
