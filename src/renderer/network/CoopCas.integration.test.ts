/** Close air support flown by a team: one server, a real sortie for each pilot. */
import { describe, expect, it, vi } from 'vitest'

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

import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { DT, settle } from '../../test/casSession'
import { waitFor } from '../../test/multiplayerClients'
import { matchConfigForScenario } from '../../shared/combat/groundRules'
import { DEPOT_RIDGE, OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'

const { coopCas, until, step, startServer, joinClient } = coopCasGames()

const field = ({ units }: CoopPilot) => units().map(u =>
  ({ id: u.entityId, role: u.role, north: u.state.positionNED[0], east: u.state.positionNED[1] }))
const lines = ({ flight }: CoopPilot) => flight.briefing.lines.map((l: { text: string }) => l.text)

describe('one mission for the team', () => {
  it('two pilots get the same nine lines and the same targets', async () => {
    for (const scenario of [OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE]) {
      const [a, b] = (await coopCas(scenario)).pilots as [CoopPilot, CoopPilot]
      expect(lines(a)).toHaveLength(9)
      expect(lines(b)).toEqual(lines(a))
      const roster = scenario.cas!.tasks[0]!.roster
      expect(field(a)).toEqual(roster.map(u => ({ id: u.id, role: u.role, north: u.positionNED[0], east: u.positionNED[1] })))
      expect(field(b)).toEqual(field(a))
      expect([a, b].map(p => p.client.getProfile().team)).toEqual(['BLUE', 'BLUE'])
    }
  })

  it('Say Again replays only for the pilot who pressed it', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const a = pilots[0]!
    const { ip } = OPEN_FIELD.cas!.tasks[0]!.brief
    for (const pilot of pilots) pilot.over(ip.north, ip.east)
    for (let line = 0; line < 9; line++) {
      await until(pilots, () => pilots.every(p => p.texts().length > line), `line ${line + 1} was not read`)
      for (const pilot of pilots) pilot.radio.finish()
      await settle()
    }
    const openings = (p: CoopPilot) => p.texts().filter(text => text === lines(a)[0]).length
    expect(pilots.map(openings)).toEqual([1, 1])
    a.controls.sayAgain = true
    a.flight.tick(DT)
    a.controls.sayAgain = false
    await step(pilots, 1)
    expect(pilots.map(openings)).toEqual([2, 1])
  })

  it('no bandit waves fly in a CAS match', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    await step(pilots, 20)
    for (const pilot of pilots) expect(pilot.em.getEnemyCount()).toBe(0)
  })

  it('a target destroyed by one pilot is a wreck for both', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const [target] = OPEN_FIELD.cas!.tasks[0]!.targetIds
    b.bomb([target!])
    await until(pilots, () => pilots.every(p => p.wrecks().includes(target!)), 'the wreck did not reach both')
    expect(a.unit(target!)).toBeUndefined()
    // Only the shooter reports on it as his own.
    await step(pilots, 6)
    expect(b.flight.casBda.history).toMatchObject([{ effect: 'destroyed' }])
    expect(a.flight.casBda.history).toEqual([])
  })
})

describe('one side for the team', () => {
  const choose = (host: Awaited<ReturnType<typeof joinClient>>, id: string) =>
    host.setMatchConfig(matchConfigForScenario(host.getMatchConfig(), id))
  type Client = Parameters<typeof choose>[0]
  /** Every side as every machine has it. */
  const sides = (clients: Client[]) => clients.flatMap(c =>
    [c.getProfile().team, ...c.getRemoteSnapshots().map(p => p.profile.team)])
  const allBlue = (clients: Client[]) => () => sides(clients).length === clients.length ** 2 && sides(clients).every(t => t === 'BLUE')

  it('choosing a CAS mission moves RED pilots to BLUE on every machine', async () => {
    const { port } = await startServer()
    const host = await joinClient(port, 'Host', 'a10c', 'RED')
    const guest = await joinClient(port, 'Guest', 'a10c', 'RED')
    host.setMatchConfig({ ...host.getMatchConfig(), mode: 'FFA' })
    choose(host, 'cas_depot_ridge')
    await waitFor(allBlue([host, guest]), 'somebody is still RED')
    expect(guest.getMatchConfig()).toMatchObject({ mode: 'TDM', timeLimitSec: 45 * 60 })
    // Another mission gives the choice back.
    choose(host, 'dogfight')
    await waitFor(() => guest.getMatchConfig().scenarioId === 'dogfight', 'the mission did not change')
    guest.updateProfile({ team: 'RED' })
    await waitFor(() => host.getRemoteSnapshots()[0]!.profile.team === 'RED', 'the guest cannot pick a side again')
  })

  it('every pilot of a CAS match flies for BLUE', async () => {
    const { port } = await startServer()
    const host = await joinClient(port, 'Host', 'a10c', 'RED')
    choose(host, 'cas_open_field')
    const guest = await joinClient(port, 'Guest', 'a10c', 'RED')
    await waitFor(allBlue([host, guest]), 'a RED pilot joined')
    guest.updateProfile({ team: 'RED' })
    await waitFor(() => guest.getProfile().team === 'BLUE', 'the guest changed sides')
    expect(sides([host, guest])).toEqual(['BLUE', 'BLUE', 'BLUE', 'BLUE'])
  })

  it('a CAS match is never auto-balanced', async () => {
    const { port } = await startServer()
    const host = await joinClient(port, 'Host', 'a10c')
    choose(host, 'cas_timber_edge')
    const others = [
      await joinClient(port, 'Second', 'a10c', 'BLUE', { autoTeam: true }),
      await joinClient(port, 'Third', 'a10c', 'RED', { autoTeam: true }),
    ]
    await waitFor(allBlue([host, ...others]), 'the sides were balanced')
  })
})
