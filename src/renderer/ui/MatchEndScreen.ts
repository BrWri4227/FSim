import { missionTitle } from './missionResult'
import { pilotText } from './pilotText'
import type { MatchState, Team } from '../network/MultiplayerTypes'
import { sortStandings, type ScoreboardRow } from './HUDElements/Scoreboard'
import type { SortieStatsResult } from '../mission/SortieStats'

export interface MatchEndActions {
  onRematch: () => void
  onShuffleAndRematch: () => void
  onLeave: () => void
}

export interface MatchEndOptions {
  match: MatchState
  standings: readonly ScoreboardRow[]
  /** Local pilot's own sortie telemetry, for the personal line. */
  ownStats: SortieStatsResult | null
  /** Only the host can start the next one. */
  isHost: boolean
  /** Free-for-all: a pilot wins, not a team. */
  freeForAll?: boolean
  /** Ground War: the board and the MVP line count ground kills. */
  groundScoring?: boolean
  sessionNotice?: string
  /** A co-op mission's objectives, each marked as met or not. */
  objectives?: readonly string[]
}

const TEAM_COLOR: Record<Team, string> = {
  BLUE: '#7ab8ff',
  RED: '#ff8080',
}

/**
 * The moment the session was missing.
 *
 * A LAN dogfight used to run until somebody quit: the server kept an
 * authoritative score and nothing ever compared it to anything, so there was no
 * point at which the match was *settled* and therefore no natural place to say
 * "again". This is that place — winner, board, MVP, and a rematch button.
 */
export class MatchEndScreen {
  private el: HTMLDivElement
  private title: HTMLElement
  /** What only a living session has: the way to the next match. */
  private nextMatch: HTMLElement[] = []

  constructor(opts: MatchEndOptions, actions: MatchEndActions) {
    const { match, standings, ownStats, isHost } = opts
    const ffa = opts.freeForAll === true
    const ground = opts.groundScoring === true

    this.el = document.createElement('div')
    Object.assign(this.el.style, {
      position: 'fixed', inset: '0',
      background: 'rgba(0,0,0,0.92)',
      color: '#00ff88', fontFamily: 'monospace',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      zIndex: '9200', gap: '14px',
      overflowY: 'auto', padding: '32px 16px',
    })

    const title = this.title = document.createElement('h1')
    if (ffa) {
      const champ = match.winnerId ? standings.find(r => r.playerId === match.winnerId) : undefined
      title.textContent = champ ? (champ.isLocal ? 'YOU WIN' : `${champ.name.toUpperCase()} WINS`) : 'DRAW'
      title.style.cssText =
        `color:${champ ? '#00ff88' : '#ffaa44'};letter-spacing:6px;font-size:26px;margin:0;text-align:center`
    } else {
      title.textContent = match.winner ? `${match.winner} TEAM WINS` : 'DRAW'
      title.style.cssText =
        `color:${match.winner ? TEAM_COLOR[match.winner] : '#ffaa44'};letter-spacing:6px;` +
        'font-size:26px;margin:0;text-align:center'
    }
    if (match.relay) {
      const r = match.relay
      title.textContent = `RELAY  ${r.gate}/6  |  ${r.seconds.toFixed(1)} s together  +  ${r.bonus} handoff`
    }
    if (match.outcome) {
      title.textContent = missionTitle(match.outcome)
      title.style.color = match.outcome === 'success' ? '#00ff88' : '#ffaa44'
    }
    this.el.appendChild(title)
    // A departure or expired seat can end a relay before the HUD paints again.
    if (opts.sessionNotice) this.el.appendChild(this.notice(opts.sessionNotice))

    const score = document.createElement('div')
    score.style.cssText = 'font-size:20px;letter-spacing:4px;display:flex;gap:14px;align-items:center'
    score.append(
      pilotText(`BLUE ${match.teamScores.BLUE}`, TEAM_COLOR.BLUE),
      pilotText('\u2014', '#446644'),
      pilotText(`${match.teamScores.RED} RED`, TEAM_COLOR.RED),
    )
    // Team scores mean nothing in a free-for-all; the board below says it all.
    if (!ffa && !match.relay && !match.outcome) this.el.appendChild(score)

    if (opts.objectives) this.el.appendChild(this.section('OBJECTIVES', opts.objectives.join('\n')))

    const mvp = pickMVP(standings, ground)
    if (mvp) {
      const mvpEl = document.createElement('div')
      mvpEl.style.cssText = 'font-size:12px;color:#aaffcc;letter-spacing:2px'
      const tally = ground ? `${mvp.kills} air  ${mvp.groundKills} ground` : `${mvp.kills}/${mvp.deaths}`
      mvpEl.textContent = `MVP  ${mvp.name}  ${tally}  (${mvp.aircraft})`
      this.el.appendChild(mvpEl)
    }

    this.el.appendChild(this.board(standings, ground))

    if (ownStats) {
      const pk = ownStats.missilesFired > 0 ? `${Math.round(ownStats.missilePk * 100)}%` : '—'
      const gunAcc = ownStats.gunRoundsFired > 0
        ? `${Math.round((ownStats.gunHits / ownStats.gunRoundsFired) * 100)}%`
        : '—'
      this.el.appendChild(this.section('YOUR MATCH', [
        `Missiles fired:  ${ownStats.missilesFired}   hits ${ownStats.missileHits}   Pk ${pk}`,
        `Gun rounds:      ${ownStats.gunRoundsFired}   hits ${ownStats.gunHits}   ${gunAcc}`,
        `Countermeasures: ${ownStats.flares} flare / ${ownStats.chaff} chaff   defeats ${ownStats.decoyDefeats}`,
        `Missiles evaded: ${ownStats.incomingMissiles}`,
      ].join('\n')))
    }

    const buttons = document.createElement('div')
    buttons.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:6px'
    if (isHost) {
      this.nextMatch.push(this.button('REMATCH', actions.onRematch, true))
      if (!ffa && !match.outcome) this.nextMatch.push(this.button('SHUFFLE TEAMS + REMATCH', actions.onShuffleAndRematch))
    } else {
      const waiting = document.createElement('div')
      waiting.textContent = 'Waiting for the host to start the next match…'
      waiting.style.cssText = 'font-size:11px;color:#88bb88;letter-spacing:1px'
      this.nextMatch.push(waiting)
    }
    buttons.append(...this.nextMatch)
    buttons.appendChild(this.button('LEAVE', actions.onLeave))
    this.el.appendChild(buttons)

    document.body.appendChild(this.el)
  }

  /** The session is gone: the result stands, and the only way on is out. */
  sessionGone(text: string): void {
    this.title.after(this.notice(text))
    for (const el of this.nextMatch.splice(0)) el.remove()
  }

  private notice(text: string): HTMLDivElement {
    const el = document.createElement('div')
    el.style.color = '#ffcc77'
    el.textContent = text
    return el
  }

  private board(rows: readonly ScoreboardRow[], ground: boolean): HTMLDivElement {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'border:1px solid #226644;padding:12px 16px;min-width:min(460px,92vw)'

    const header = document.createElement('div')
    header.style.cssText =
      'display:flex;justify-content:space-between;color:#66aa88;font-size:10px;' +
      'letter-spacing:2px;margin-bottom:6px'
    if (ground) header.append(pilotText('PILOT'), figures(['K', 'G', 'D']))
    else header.innerHTML = '<span>PILOT</span><span>K / D</span>'
    wrap.appendChild(header)

    // Sides first, then score inside each — the board should read as two teams.
    const sorted = sortStandings(rows, { groundScoring: ground })
    for (const row of sorted) {
      const line = document.createElement('div')
      line.style.cssText =
        `display:flex;justify-content:space-between;gap:24px;font-size:12px;margin:3px 0;` +
        `color:${row.isLocal ? '#00ff44' : TEAM_COLOR[row.team]}`
      line.append(
        pilotText(`${row.team === 'BLUE' ? '\u25c6' : '\u25c7'} ${row.name} \u2014 ${row.aircraft}`),
        ground
          ? figures([row.kills, row.groundKills, row.deaths].map(String))
          : pilotText(`${row.kills} / ${row.deaths}`),
      )
      wrap.appendChild(line)
    }
    if (sorted.length === 0) {
      const empty = document.createElement('div')
      empty.textContent = 'no pilots'
      empty.style.cssText = 'font-size:11px;color:#66aa88'
      wrap.appendChild(empty)
    }
    return wrap
  }

  private section(heading: string, body: string): HTMLDivElement {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'border:1px solid #226644;padding:12px 16px;min-width:min(460px,92vw)'
    const h = document.createElement('div')
    h.textContent = heading
    h.style.cssText = 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:6px'
    const pre = document.createElement('pre')
    pre.textContent = body
    pre.style.cssText = 'margin:0;line-height:1.7;font-size:11px;color:#00ff88'
    wrap.appendChild(h)
    wrap.appendChild(pre)
    return wrap
  }

  private button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const b = document.createElement('button')
    b.textContent = label
    b.style.cssText =
      `padding:12px 26px;font:bold 13px monospace;background:#0a2a0a;color:#00ff88;` +
      `border:${primary ? 2 : 1}px solid #00ff88;cursor:pointer;letter-spacing:2px`
    b.onclick = onClick
    return b
  }

  dispose(): void {
    this.el.remove()
  }
}

/** Number columns of equal width, so they line up under their headings. */
function figures(values: readonly string[]): HTMLSpanElement {
  const wrap = document.createElement('span')
  wrap.style.cssText = 'display:flex;flex-shrink:0'
  for (const value of values) {
    const cell = pilotText(value)
    cell.style.cssText = 'width:4ch;text-align:right'
    wrap.appendChild(cell)
  }
  return wrap
}

/** The best of either side in the board's order. Null when nobody scored at all. */
export function pickMVP(rows: readonly ScoreboardRow[], groundScoring = false): ScoreboardRow | null {
  return sortStandings(rows, { freeForAll: true, groundScoring })
    .find(row => row.kills > 0 || (groundScoring && row.groundKills > 0)) ?? null
}
