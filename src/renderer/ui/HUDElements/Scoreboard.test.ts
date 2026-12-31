import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_CALLSIGN_LENGTH } from '../../../shared/network/validation'
import { AIRCRAFT_ROSTER } from '../../data/aircraft/catalog'
import { FlightSession } from '../../FlightSession'
import type { MatchState } from '../../network/MultiplayerTypes'
import { MatchEndScreen, pickMVP, type MatchEndOptions } from '../MatchEndScreen'
import { drawScoreboard, sortStandings, type ScoreboardRow } from './Scoreboard'

const row = (playerId: string, over: Partial<ScoreboardRow> = {}): ScoreboardRow => ({
  playerId, name: playerId, aircraft: 'F-16C Fighting Falcon',
  kills: 0, groundKills: 0, deaths: 0, isLocal: false, team: 'BLUE', ...over,
})

interface Drawn { text: string; left: number; right: number; y: number }

/** Draws the board and records where each piece of text lands, in a monospace font. */
function draw(rows: ScoreboardRow[], groundScoring: boolean, uiScale = 1, freeForAll = false): Drawn[] {
  const drawn: Drawn[] = []
  const ctx = {
    font: '', textAlign: 'left', fillStyle: '', strokeStyle: '', lineWidth: 0,
    save() {}, restore() {}, fillRect() {}, strokeRect() {},
    measureText(text: string) {
      return { width: text.length * Number(/(\d+)px/.exec(this.font)![1]) * 0.6 }
    },
    fillText(text: string, x: number, y: number, maxWidth = Infinity) {
      const width = Math.min(this.measureText(text).width, maxWidth)
      const left = this.textAlign === 'right' ? x - width : x
      drawn.push({ text, left, right: left + width, y })
    },
  }
  drawScoreboard(ctx as unknown as CanvasRenderingContext2D, 500, 0, rows, uiScale, freeForAll, groundScoring)
  return drawn
}

/** The board's lines below the title, each left to right. */
function lines(drawn: Drawn[]): Drawn[][] {
  const byY = new Map<number, Drawn[]>()
  for (const item of drawn.slice(1)) byY.set(item.y, [...(byY.get(item.y) ?? []), item])
  return [...byY.values()].map(line => line.sort((a, b) => a.left - b.left))
}

const texts = (drawn: Drawn[]) => lines(drawn).map(line => line.map(item => item.text))

interface FakeElement {
  textContent: string
  innerHTML: string
  style: Record<string, string>
  children: FakeElement[]
  append(...nodes: FakeElement[]): void
  appendChild(node: FakeElement): void
  remove(): void
}

function element(): FakeElement {
  return {
    textContent: '', innerHTML: '', style: {}, children: [],
    append(...nodes) { this.children.push(...nodes) },
    appendChild(node) { this.children.push(node) },
    remove() {},
  }
}

/** Every piece of text on the end-of-match screen, in document order. */
function endScreen(
  standings: ScoreboardRow[], groundScoring: boolean,
  over: Partial<MatchState> = {}, options: Partial<MatchEndOptions> = {},
): string[] {
  const body = element()
  vi.stubGlobal('document', { createElement: element, body })
  const match = {
    phase: 'ENDED', winner: 'BLUE', winnerId: null, teamScores: { BLUE: 1, RED: 0 }, ...over,
  } as MatchState
  new MatchEndScreen({ match, standings, ownStats: null, isHost: false, groundScoring, ...options }, {
    onRematch() {}, onShuffleAndRematch() {}, onLeave() {},
  })
  const walk = (node: FakeElement): string[] =>
    [node.innerHTML || node.textContent, ...node.children.flatMap(walk)].filter(Boolean)
  return walk(body)
}

afterEach(() => { vi.unstubAllGlobals() })

describe('standings', () => {
  it('a co-op mission ends on its result and its objectives, with no sides to shuffle', () => {
    const objectives = ['[x] Fly to the IP', '[ ] Destroy 5 vehicles']
    const texts = endScreen([row('Viper')], true, { outcome: 'failure', winner: null }, { objectives, isHost: true })
    expect(texts[0]).toBe('MISSION FAILED')
    expect(texts).toContain(objectives.join('\n'))
    expect(texts).toContain('REMATCH')
    expect(texts.join('|')).not.toMatch(/SHUFFLE|BLUE \d|DRAW/)
    expect(endScreen([row('Viper')], true, { outcome: 'success' }, { objectives })[0]).toBe('MISSION COMPLETE')
  })

  it('the board shows ground kills in Ground War and is unchanged elsewhere', () => {
    const rows = [row('Viper', { aircraft: 'F-22A Raptor', kills: 2, groundKills: 7, deaths: 1 })]

    const air = draw(rows, false)
    expect(texts(air)).toEqual([['PILOT', 'K', 'D'], ['◆ Viper  F-22A Raptor', '2', '1']])
    // A 420 wide panel centred on 500, with K and D where they have always been.
    expect(lines(air)[1]!.slice(1).map(item => item.right)).toEqual([608, 698])
    expect(texts(draw(rows, true))).toEqual([['PILOT', 'K', 'G', 'D'], ['◆ Viper  F-22A Raptor', '2', '7', '1']])

    const airTable = endScreen(rows, false)
    expect(airTable).toContain('<span>PILOT</span><span>K / D</span>')
    expect(airTable).toContain('2 / 1')
    expect(airTable).toContain('MVP  Viper  2/1  (F-22A Raptor)')
    const groundTable = endScreen(rows, true).join('|')
    expect(groundTable).toContain('PILOT|K|G|D|◆ Viper — F-22A Raptor|2|7|1')
    expect(groundTable).toContain('MVP  Viper  2 air  7 ground  (F-22A Raptor)')
  })

  it('equal air kills are ordered by ground kills and then by deaths', () => {
    const rows = [
      row('clean', { kills: 2 }),
      row('unlucky', { kills: 2, groundKills: 3, deaths: 2 }),
      row('first', { kills: 2, groundKills: 3, deaths: 1 }),
      row('ace', { kills: 3, deaths: 5 }),
      row('second', { kills: 2, groundKills: 3, deaths: 1 }),
      row('bandit', { kills: 9, team: 'RED' }),
    ]
    const names = (sorted: readonly ScoreboardRow[]) => sorted.map(r => r.name)
    const ground = ['ace', 'first', 'second', 'unlucky', 'clean']
    expect(names(sortStandings(rows, { groundScoring: true }))).toEqual([...ground, 'bandit'])
    expect(names(sortStandings(rows, { groundScoring: true, freeForAll: true }))).toEqual(['bandit', ...ground])
    // Where ground kills score nothing, the order is as it was.
    expect(names(sortStandings(rows))).toEqual(['ace', 'clean', 'first', 'second', 'unlucky', 'bandit'])

    // Both views draw in that order.
    const board = texts(draw(rows, true)).slice(1).map(line => line[0]!.split(/\s+/)[1])
    expect(board).toEqual([...ground, 'bandit'])
    const table = endScreen(rows, true).filter(text => /^[◆◇] /.test(text)).map(text => text.split(' ')[1])
    expect(table).toEqual([...ground, 'bandit'])

    const level = rows.filter(r => r.kills === 2)
    expect(pickMVP(level, true)?.name).toBe('first')
    expect(pickMVP(level)?.name).toBe('clean')
    const strikers = [row('idle'), row('striker', { groundKills: 4 })]
    expect(pickMVP(strikers, true)?.name).toBe('striker')
    expect(pickMVP(strikers)).toBeNull()

    // The session lists pilots as they joined, wherever the local one sits.
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      localNetworkId: 'peer_2', player: { spec: AIRCRAFT_ROSTER[0] },
      multiplayer: {
        getProfile: () => ({ callsign: 'Me' }),
        getScore: (id: string) => ({ kills: 0, deaths: 0, groundKills: Number(id.slice(5)) }),
        getRemoteSnapshots: () => ['peer_10', 'peer_1'].map(playerId => ({ playerId, profile: { aircraftId: 'f16c' } })),
      },
    })
    expect(session['collectStandings']().map(r => [r.playerId, r.groundKills]))
      .toEqual([['peer_1', 1], ['peer_2', 2], ['peer_10', 10]])
  })

  it('columns do not overlap at the longest callsign', () => {
    const name = 'W'.repeat(MAX_CALLSIGN_LENGTH)
    // Ten rows or more, so that free-for-all numbers them with two digits.
    const rows = AIRCRAFT_ROSTER.map((spec, i) =>
      row(`peer_${i}`, { name, aircraft: spec.displayName, kills: 999, groundKills: 999, deaths: 999 }))
    expect(rows.length).toBeGreaterThanOrEqual(10)
    for (const uiScale of [1, 1.5, 0.75]) {
      for (const [ground, freeForAll] of [[true, false], [false, false], [false, true]] as const) {
        const board = lines(draw(rows, ground, uiScale, freeForAll))
        for (const line of board) {
          line.slice(1).forEach((item, i) => expect(item.left).toBeGreaterThan(line[i]!.right))
        }
        // The aircraft gives up room, and keeps the designation whole.
        for (const [label] of board.slice(1)) {
          expect(label!.text).toContain(`${name}  `)
          const aircraft = label!.text.split(`${name}  `)[1]!
          expect(rows.some(r => r.aircraft.split(' ')[0] === aircraft)).toBe(true)
          const fontPx = Math.round(12 * uiScale)
          expect(label!.right - label!.left).toBeCloseTo(label!.text.length * fontPx * 0.6, 6)
        }
      }
    }
  })
})
