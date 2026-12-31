/** The host quits in the middle of a match: what every other pilot is left with, from the closed socket to his screen. */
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
import { coopGame } from '../../test/coopGame'
import { waitFor } from '../../test/multiplayerClients'
import { matchConfigForScenario } from '../../shared/combat/groundRules'
import { App } from '../App'
import { FlightSession } from '../FlightSession'
import type { CasTask } from '../mission/cas/CasCatalog'
import { OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import { SortieStats } from '../mission/SortieStats'
import { createMemoryBackend, loadLogbook, setStorageBackend } from '../persistence'
import type { FlightResult } from '../types/mission'
import { describeClose, type MultiplayerClient } from './MultiplayerClient'

const NOTICE = 'The host ended the session.'
const { coopCas, until, step, startServer, joinClient } = coopCasGames()
const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const TRUCK = ARMOUR.roster.find(u => u.role === 'NEUTRAL')!.id
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]

const games: Awaited<ReturnType<typeof coopGame>>[] = []
beforeEach(() => setStorageBackend(createMemoryBackend()))
afterEach(() => {
  for (const each of games.splice(0)) each.dispose()
  setStorageBackend(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

interface FakeElement {
  textContent: string
  innerHTML: string
  style: Record<string, string>
  children: FakeElement[]
  parent: FakeElement | null
  onclick?: () => void
  append(...nodes: FakeElement[]): void
  appendChild(node: FakeElement): void
  after(node: FakeElement): void
  remove(): void
}

function element(): FakeElement {
  return {
    textContent: '', innerHTML: '', style: {}, children: [], parent: null,
    append(...nodes) { for (const node of nodes) this.appendChild(node) },
    appendChild(node) { node.parent = this; this.children.push(node) },
    after(node) {
      const { children } = this.parent!
      node.parent = this.parent
      children.splice(children.indexOf(this) + 1, 0, node)
    },
    remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1) },
  }
}

const canvasDocument = globalThis.document

/** The page all these pilots' screens are put on. Called once their flights are up, which stub a page of their own. */
function page(): FakeElement {
  const body = element()
  vi.stubGlobal('document', {
    body, getElementById: () => null, addEventListener() {}, removeEventListener() {},
    createElement: (tag: string) => tag === 'canvas' ? canvasDocument.createElement(tag) : element(),
  })
  return body
}

const elements = (el: FakeElement): FakeElement[] => [el, ...el.children.flatMap(elements)]
/** What the pilot reads on this screen, in order. */
const read = (screen: unknown): string[] =>
  elements((screen as { el: FakeElement }).el).map(el => el.innerHTML || el.textContent).filter(Boolean)
const buttons = (screen: unknown) => elements((screen as { el: FakeElement }).el).filter(el => el.onclick)

/** The app around a flight: its real way from the result to the debrief. Only the lobby is the test's. */
function seat({ flight, onComplete }: { flight: FlightSession; onComplete: CoopPilot['onComplete'] }) {
  const app = new App()
  app['inMultiplayer'] = true
  app['flightSession'] = flight
  const enterLobby = app['enterLobby'] = vi.fn()
  onComplete.mockImplementation((result: FlightResult) => app['enterDebrief'](result))
  return { app, enterLobby, debrief: () => app['debriefScreen'] }
}

const result = ({ onComplete }: { onComplete: CoopPilot['onComplete'] }): FlightResult => onComplete.mock.calls[0]![0]
const ended = (p: CoopPilot) => p.onComplete.mock.calls.length > 0
const win = (p: CoopPilot) => { for (const id of ARMOUR.targetIds) p.release('agm65d').hit(id, 187) }

/** Host and guest in a live match of another mission, with ears for a closed session. */
async function match(scenarioId: string, scoreLimit = 50) {
  const server = await startServer()
  const host = await joinClient(server.port, 'Host')
  const guest = await joinClient(server.port, 'Guest', 'f16c', 'RED')
  const clients = [host, guest]
  host.setMatchConfig({ ...matchConfigForScenario(host.getMatchConfig(), scenarioId), scoreLimit })
  await waitFor(() => clients.every(c => c.getMatchConfig().scenarioId === scenarioId && c.getMatchConfig().scoreLimit === scoreLimit),
    'the mission was not picked')
  host.startMatch()
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  const flying: Awaited<ReturnType<typeof coopGame>>[] = []
  for (const client of clients) {
    const flown = await coopGame(client)
    Object.assign(flown.session, { sortieStats: new SortieStats(), completionTimer: null, respawnTimer: null })
    FlightSession.prototype['watchForDisconnect'].call(flown.session)
    games.push(flown)
    flying.push(flown)
  }
  const fly = (predicate: () => boolean, message: string) => waitFor(() => {
    for (const each of flying) each.tick()
    return predicate()
  }, message)
  await fly(() => host.isSimulator() && clients.every(c => c.getRemoteSnapshots()[0]?.state), 'not everyone is flying')
  return { server, host, guest, pilot: flying[1]!, fly }
}

/** This pilot's socket closes in this way. */
function cut(client: MultiplayerClient, code: number, reason: string): void {
  client['ws']!.dispatchEvent(Object.assign(new Event('close'), { code, reason, wasClean: code !== 1006 }))
}

describe('a host who quits in mid-mission', () => {
  it('a host who quits leaves the others an incomplete debrief', async () => {
    const { server, pilots } = await coopCas(OPEN_FIELD)
    page()
    const seats = pilots.map(seat)
    await server.close()
    await until(pilots, () => pilots.every(ended), 'nobody got a debrief')

    for (const [i, pilot] of pilots.entries()) {
      expect(pilot.onMultiplayerFailed).not.toHaveBeenCalled()
      expect(result(pilot)).toMatchObject({ outcome: 'aborted', incomplete: true, sessionNotice: NOTICE, fromMatchEnd: false })
      const { app, debrief, enterLobby } = seats[i]!
      const texts = read(debrief())
      expect(texts[0]).toBe('SESSION ENDED')
      expect(texts[1]).toContain(NOTICE)
      expect(texts[1]).toMatch(/incomplete/i)
      expect(texts.join('|')).not.toMatch(/MISSION (COMPLETE|FAILED|ABORTED)/)
      expect(texts.join('|')).not.toContain('RETURN TO LOADOUT')
      const back = buttons(debrief()).find(b => b.textContent === 'RETURN TO LOBBY')!
      back.onclick!()
      expect(enterLobby).toHaveBeenCalledTimes(1)
      // The lobby starts afresh: there is no dead session to go back to.
      expect(app['lobbyRestore']).toBeNull()
    }
    expect(loadLogbook()).toMatchObject([{ incomplete: true }, { incomplete: true }])
  }, 20_000)

  it('the incomplete debrief lists the pilot\'s own passes and no grade', async () => {
    const { server, pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb(TREELINE.targetIds)
    await until(pilots, () => pilots.every(p => !!p.unit(COLUMN.targetIds[0]!)), 'the next task did not open')
    b.bomb([COLUMN.targetIds[0]!])
    b.release('gbu12').impact(0, 0)
    await until(pilots, () => pilots.every(p => p.wrecks().includes(COLUMN.targetIds[0]!)), 'the target did not fall')
    await step(pilots, 0.5)
    page()
    const [, bravo] = pilots.map(seat)
    const standing = b.flight.casTeamDebrief(b.flight.casSync, b.flight.simTimeSec)
    expect(standing.passes).toHaveLength(1)
    expect(standing.remaining).not.toEqual([])

    await server.close()
    await until(pilots, () => pilots.every(ended), 'nobody got a debrief')
    // Where the team stood, in the second task, although the client has let go of the session.
    expect(result(b).cas).toMatchObject({ ...standing, verdictTimeSec: expect.any(Number), team: { score: null, groundKills: 1 } })
    expect(result(b).groundKills).toBe(1)
    expect(result(a).cas!.passes).toEqual([])
    const texts = read(bravo!.debrief())
    for (const line of ['NOT GRADED', 'YOUR PASSES', 'Your ground kills: 1']) expect(texts).toContain(line)
    expect(texts.join('|')).not.toMatch(/GRADE [A-F]|jets lost/)
  }, 20_000)

  it('a pilot waiting to respawn gets the incomplete debrief', async () => {
    const { server, pilots } = await coopCas(OPEN_FIELD)
    const b = pilots[1]!
    b.player.voluntaryEject = false
    b.player.state.ejected = true
    await until(pilots, () => b.flight.respawning, 'his loss was not noticed')
    page()
    const { debrief } = seat(b)
    const overlay = b.flight.respawnOverlay
    // Without the app around him, who would take the timer away with the flight.
    let waiting: unknown = 'no debrief'
    const show = b.onComplete.getMockImplementation()!
    b.onComplete.mockImplementation((flown: FlightResult) => { waiting = b.flight.respawnTimer; show(flown) })

    await server.close()
    await until([b], () => ended(b), 'he got no debrief')
    expect(waiting).toBeNull()
    expect(overlay.dispose).toHaveBeenCalled()
    expect(result(b)).toMatchObject({ outcome: 'aborted', incomplete: true, deaths: 1 })
    expect(read(debrief())[0]).toBe('SESSION ENDED')
  }, 20_000)

  it.each([['Ground War', 'ground_war'], ['Dogfight', 'dogfight']])('%s ends with an incomplete debrief too', async (_name, id) => {
    const { server, pilot } = await match(id)
    page()
    const { debrief } = seat({ flight: { dispose() {} } as unknown as FlightSession, onComplete: pilot.onComplete })
    await server.close()
    await waitFor(() => pilot.onComplete.mock.calls.length > 0, 'he got no debrief')
    expect(result(pilot)).toMatchObject({ outcome: 'aborted', incomplete: true, cas: undefined })
    const texts = read(debrief())
    expect(texts[0]).toBe('SESSION ENDED')
    expect(texts).not.toContain('CAS DEBRIEF')
    expect(texts).toContain('RETURN TO LOBBY')
  })

  it('a lost connection still leads to the lobby with its own message', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 4)
    const closes = [[1001, 'Server restarting.'], [1006, ''], [1008, 'Too many messages.'], [1011, '']] as const
    for (const [i, [code, reason]] of closes.entries()) cut(pilots[i]!.client, code, reason)
    for (const [i, [code, reason]] of closes.entries()) {
      const { onMultiplayerFailed, onComplete } = pilots[i]!
      expect(onMultiplayerFailed.mock.calls).toEqual([
        [code === 1006 ? expect.stringMatching(/rejoin this address within 60 seconds.*If the host's game or the server crashed, that session is gone/) : describeClose(code, reason)],
      ])
      expect(onComplete).not.toHaveBeenCalled()
    }
  }, 20_000)
})

describe('a match that was over before the host quit', () => {
  it('a finished match keeps its board when the host quits', async () => {
    const { server, host, guest, pilot, fly } = await match('ground_war', 1)
    const body = page()
    const { enterLobby } = seat({ flight: { dispose() {} } as unknown as FlightSession, onComplete: pilot.onComplete })
    guest.sendDeath(host.getLocalPlayerId())
    await fly(() => !!pilot.session['matchEndScreen'], 'the board never came up')
    const board = pilot.session['matchEndScreen']!
    const before = read(board)
    expect(before[0]).toBe('BLUE TEAM WINS')

    await server.close()
    await waitFor(() => !guest.isConnected(), 'the link never dropped')
    // Whatever happens to his jet behind the board, the match is over.
    pilot.player.state.ejected = true
    for (let i = 0; i < 10; i++) pilot.mission()
    expect(pilot.session['completionTimer']).toBeNull()
    expect(pilot.onComplete).not.toHaveBeenCalled()
    expect(pilot.session['matchEndScreen']).toBe(board)
    const waiting = 'Waiting for the host to start the next match…'
    expect(before).toContain(waiting)
    expect(read(board)).toEqual([before[0], NOTICE, ...before.slice(1).filter(text => text !== waiting)])
    expect(buttons(board).map(b => b.textContent)).toEqual(['LEAVE'])

    buttons(board)[0]!.onclick!()
    expect(result(pilot)).toMatchObject({ fromMatchEnd: true })
    expect(result(pilot).incomplete).toBeUndefined()
    expect(enterLobby).toHaveBeenCalledTimes(1)
    expect(body.children).not.toContain((board as unknown as { el: FakeElement }).el)
  })

  it('a match whose end came with the close is over too', async () => {
    const { server, host, guest, pilot } = await match('ground_war', 1)
    page()
    guest.sendDeath(host.getLocalPlayerId())
    // His game takes no step between the two.
    await waitFor(() => guest.getMatchState().phase === 'ENDED', 'the match did not end')
    await server.close()
    await waitFor(() => !!pilot.session['matchEndScreen'], 'he never saw the board')
    const texts = read(pilot.session['matchEndScreen'])
    expect(texts.slice(0, 2)).toEqual(['BLUE TEAM WINS', NOTICE])
    // Both pilots are on it, although the client has forgotten them.
    expect(texts.join('|')).toMatch(/Guest/)
    expect(texts.join('|')).toMatch(/Host/)
    expect(pilot.onComplete).not.toHaveBeenCalled()
  })

  it('a won CAS mission stays won when the host quits before the grade', async () => {
    const { server, pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 3 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    // The server waits for Alpha's last word.
    vi.spyOn(a.client, 'sendCasPasses').mockImplementation(() => {})
    b.release('agm65d').hit(TRUCK, 5)
    win(a)
    await until(pilots, () => pilots.every(p => p.flight.casEnd?.record), 'the match never ended')
    expect(ended(b)).toBe(false)
    page()
    const [, bravo] = pilots.map(seat)

    await server.close()
    await waitFor(() => pilots.every(ended), 'they were left waiting', 1000)
    for (const p of pilots) {
      expect(result(p)).toMatchObject({ outcome: 'success', sessionNotice: NOTICE, cas: { team: { score: null } } })
      expect(result(p).incomplete).toBeUndefined()
      expect(p.onComplete).toHaveBeenCalledTimes(1)
    }
    const texts = read(bravo!.debrief())
    expect(texts[0]).toBe('MISSION COMPLETE')
    expect(texts[1]).toBe(NOTICE)
    expect(texts).toContain('NOT GRADED')
    expect(texts.join('|')).not.toMatch(/incomplete/i)
    expect(loadLogbook().map(r => [r.outcome, 'incomplete' in r])).toEqual([['success', false], ['success', false]])
  }, 20_000)

  it('an open debrief is not replaced', async () => {
    const { server, pilots } = await coopCas(OPEN_FIELD)
    const b = pilots[1]!
    page()
    const { debrief, enterLobby } = seat(b)
    b.flight.missionAbortRequested = true
    await until(pilots, () => ended(b), 'he could not leave')
    const screen = debrief()
    const before = read(screen)
    expect(before[0]).toBe('MISSION ABORTED')
    expect(b.client.isConnected()).toBe(true)

    await server.close()
    await waitFor(() => !b.client.isConnected(), 'the link never dropped')
    expect(b.onComplete).toHaveBeenCalledTimes(1)
    expect(b.onMultiplayerFailed).not.toHaveBeenCalled()
    expect(debrief()).toBe(screen)
    expect(read(screen)).toEqual(before)
    buttons(screen).find(button => button.textContent === 'RETURN TO LOBBY')!.onclick!()
    expect(enterLobby).toHaveBeenCalledTimes(1)
  }, 20_000)
})
