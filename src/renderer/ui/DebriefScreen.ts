import { plan } from '../mission/Excursion'
import type { FlightResult } from '../types/mission'
import { formatTime, loadLogbook, summariseCareer, type BestResult, type CasBestResult } from '../persistence'
import { trapGrade } from '../mission/CarrierApproach'
import { landingReview } from '../mission/Practice'
import { markText, viewReplay } from './ReplayViewer'
import { damageBar, inspectAirframe } from '../mission/DamageReport'
import { mToFt } from '../utils/Units'
import { casDebriefSection } from './CasDebriefSection'

function debriefTitle({ incomplete, outcome }: FlightResult): string {
  if (incomplete) return 'SESSION ENDED'
  switch (outcome) {
    case 'success':
      return 'MISSION COMPLETE'
    case 'aborted':
      return 'MISSION ABORTED'
    case 'ejected':
      return 'MISSION ABORTED — EJECTED'
    case 'killed':
      return 'MISSION FAILED — AIRCRAFT DESTROYED'
    case 'failure':
      return 'MISSION FAILED'
    default:
      return 'MISSION END'
  }
}

function titleColor({ incomplete, outcome }: FlightResult): string {
  if (incomplete) return '#ffaa44'
  switch (outcome) {
    case 'success':
      return '#00ff88'
    case 'aborted':
      return '#ffaa44'
    case 'ejected':
    case 'killed':
    case 'failure':
      return '#ff6666'
    default:
      return '#00ff88'
  }
}

function landingGrade(sinkMS: number): string {
  if (sinkMS < 1.5) return 'A — greaser'
  if (sinkMS < 3) return 'B — firm'
  if (sinkMS < 5) return 'C — hard'
  return 'D — carrier arrival'
}

export class DebriefScreen {
  private el: HTMLDivElement

  constructor(
    _container: HTMLElement,
    stats: FlightResult,
    onRestart: () => void,
    options?: {
      primaryButtonLabel?: string
      onContinue?: () => void
      /** Fly the same setup again: aircraft, stores, conditions and assists. */
      onRetry?: () => void
      onChangeAircraft?: () => void
      personalBest?: BestResult | null
      /** A CAS mission's best, shown in place of the time-only one. */
      casBest?: CasBestResult | null
    }
  ) {
    this.el = document.createElement('div')
    Object.assign(this.el.style, {
      position: 'fixed', inset: '0',
      background: 'rgba(0,0,0,0.9)',
      color: '#00ff88', fontFamily: 'monospace',
      display: 'flex', flexDirection: 'column',
      // 'safe': a long debrief starts at the top, where it can be scrolled to.
      alignItems: 'center', justifyContent: 'safe center',
      zIndex: '9000', gap: '14px',
      overflowY: 'auto', padding: '32px 16px',
    })

    const title = document.createElement('h1')
    title.textContent = debriefTitle(stats)
    title.style.cssText = `color:${titleColor(stats)};letter-spacing:4px;font-size:20px;margin:0;text-align:center`
    this.el.appendChild(title)

    if (stats.sessionNotice) {
      const text = stats.incomplete ? `${stats.sessionNotice}\nIncomplete sortie: no result and no grade.` : stats.sessionNotice
      this.el.appendChild(this.panel(text, { small: true, color: '#ffcc77' }))
    }

    const minutes = Math.floor(stats.flightTimeSec / 60)
    const secs = Math.floor(stats.flightTimeSec % 60)
    const summaryLines = [
      `Mission:       ${stats.missionName}`,
      `Flight time:   ${minutes}m ${secs.toString().padStart(2, '0')}s`,
      `Air kills:     ${stats.kills}`,
      `Ground kills:  ${stats.groundKills}`,
      `Aircraft:      ${stats.aircraftName}`,
    ]
    if (stats.distanceM !== undefined) summaryLines.push('Distance       ' + (stats.distanceM / 1000).toFixed(1) + ' km')
    if (stats.objectivesTotal > 0) {
      summaryLines.push(`Objectives:    ${stats.objectivesCompleted}/${stats.objectivesTotal}`)
    }
    this.el.appendChild(this.panel(summaryLines.join('\n')))

    const best = options?.personalBest
    const casBest = options?.casBest
    if (casBest && stats.cas?.score) {
      const text = (grade: string, sec: number) => `${grade} in ${formatTime(sec)}`
      const run = text(stats.cas.score.grade, stats.cas.verdictTimeSec)
      const was = casBest.previous && text(casBest.previous.grade, casBest.previous.seconds)
      const line = casBest.improved
        ? was === null ? `First grade: ${run}` : `NEW BEST GRADE ${run} (was ${was})`
        : `This run ${run}   Personal best ${was ?? run}`
      this.el.appendChild(this.panel(line, { color: casBest.improved ? '#ffe66d' : '#88bb88' }))
    } else if (best) {
      const line = best.improved
        ? best.previousSec === null
          ? `First completion: ${formatTime(stats.flightTimeSec)}. Beat it next time.`
          : `NEW PERSONAL BEST ${formatTime(stats.flightTimeSec)}  (was ${formatTime(best.previousSec)})`
        : `This run ${formatTime(stats.flightTimeSec)}   Personal best ${formatTime(best.previousSec ?? stats.flightTimeSec)}`
      this.el.appendChild(this.panel(line, { color: best.improved ? '#ffe66d' : '#88bb88' }))
    }

    if (stats.objectiveLabels.length > 0) {
      this.el.appendChild(this.panel(stats.objectiveLabels.join('\n'), { small: true, color: '#88bb88' }))
    }

    if (stats.cas) this.el.appendChild(casDebriefSection(stats.cas, stats.recording, stats.marks, stats.shots))

    const metric = plan.units === 'Metric'
    const s = stats.stats
    if (s) {
      const pk = s.missilesFired > 0 ? `${Math.round(s.missilePk * 100)}%` : '—'
      const ttk = s.timeToFirstKillSec !== null ? `${Math.round(s.timeToFirstKillSec)}s` : '—'
      this.el.appendChild(this.section('COMBAT', [
        `Missiles fired:   ${s.missilesFired}   hits ${s.missileHits}   Pk ${pk}`,
        `Gun rounds:       ${s.gunRoundsFired}   hits ${s.gunHits}`,
        `Countermeasures:  ${s.flares} flare / ${s.chaff} chaff   defeats ${s.decoyDefeats}`,
        `Missiles evaded:  ${s.incomingMissiles}`,
        `Time to 1st kill: ${ttk}`,
      ].join('\n')))

      this.el.appendChild(this.section('FLIGHT ENVELOPE', [
        `Max G:     ${s.maxG.toFixed(1)}`,
        `Max Mach:  ${s.maxMach.toFixed(2)}`,
        metric ? `Top speed: ${Math.round(s.topSpeedKts * 1.852)} km/h IAS` : `Top speed: ${Math.round(s.topSpeedKts)} kts IAS`,
        metric ? `Min AGL:   ${Math.round(s.minAglM)} m` : `Min AGL:   ${Math.round(mToFt(s.minAglM))} ft`,
      ].join('\n')))
    }

    if (stats.landing) {
      this.el.appendChild(this.section('LANDING', [
        metric ? `Touchdown sink ${stats.landing.sinkMS.toFixed(1)} m/s` :
          `Touchdown sink ${Math.round(mToFt(stats.landing.sinkMS) * 60)} ft/min`,
        `Gear           ${stats.landing.gearIntact ? 'intact' : 'COLLAPSED'}`,
        `Grade          ${stats.landing.carrier ? trapGrade(stats.landing.wire) : landingGrade(stats.landing.sinkMS)}`,
        landingReview(stats.landing),
      ].join('\n')))
    }

    const inspection = this.damageInspection(stats)
    if (inspection) this.el.appendChild(inspection)

    const career = summariseCareer(loadLogbook())
    if (career.sorties > 0) {
      const kd = career.deaths > 0 ? career.killDeathRatio.toFixed(2) : `${career.kills}`
      this.el.appendChild(this.section('CAREER', [
        `Sorties: ${career.sorties}   wins ${career.wins}`,
        `Kills:   ${career.kills} air / ${career.groundKills} ground   deaths ${career.deaths}   K/D ${kd}`,
        `Flight hours: ${career.flightHours.toFixed(1)}`,
        career.bestLandingSinkMS !== null
          ? metric ? `Best landing: ${career.bestLandingSinkMS.toFixed(1)} m/s` : `Best landing: ${Math.round(mToFt(career.bestLandingSinkMS) * 60)} ft/min`
          : `Best landing: —`,
      ].join('\n'), '#88bb88'))
    }

    const buttons = document.createElement('div')
    buttons.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-top:4px'
    const btnStyle = 'padding:12px 40px;font:bold 14px monospace;background:#0a2a0a;color:#00ff88;border:2px solid #00ff88;cursor:pointer;letter-spacing:2px'

    if (options?.onContinue) {
      const cont = document.createElement('button')
      cont.textContent = 'CONTINUE FLYING'
      cont.style.cssText = btnStyle
      const onContinue = options.onContinue
      cont.onclick = () => onContinue()
      buttons.appendChild(cont)
    }

    const extra = (label: string, action: () => void): void => {
      const b = document.createElement('button')
      b.textContent = label
      b.style.cssText = btnStyle
      b.onclick = () => action()
      buttons.appendChild(b)
    }
    if (options?.onRetry) extra('RETRY SAME SETUP', options.onRetry)
    if (options?.onChangeAircraft) extra('CHANGE AIRCRAFT', options.onChangeAircraft)
    const { marks = [], shots } = stats
    if (stats.landingClip && stats.landingClip.length > 1) {
      extra('REPLAY LANDING', () => viewReplay(stats.landingClip!, undefined, { marks, shots }))
    }
    if (stats.recording && stats.recording.length > 1) {
      extra('FULL FLIGHT', () => viewReplay(stats.recording!, undefined, { marks, shots }))
    }
    const frames = stats.replay
    if (frames && frames.length > 1) extra('REPLAY LAST 20 S', () => viewReplay(frames, undefined, { marks, shots }))

    const btn = document.createElement('button')
    btn.textContent = options?.primaryButtonLabel ?? 'RETURN TO LOADOUT'
    btn.style.cssText = btnStyle
    btn.onclick = () => {
      onRestart()
    }
    buttons.appendChild(btn)
    this.el.appendChild(buttons)

    document.body.appendChild(this.el)
  }

  /**
   * Post-flight walkaround of the airframe: each damaged zone with how badly,
   * how many hits, and a link to the moment it was first hit; then the hits
   * and near misses in order, each opening the replay there.
   */
  private damageInspection(stats: FlightResult): HTMLDivElement | null {
    const marks = stats.marks ?? []
    const rows = stats.damage ? inspectAirframe(stats.damage, marks) : []
    const events = marks.filter(m => m.kind === 'hit-taken' || m.kind === 'near-miss')
    if (rows.length === 0 && events.length === 0) return null
    const recording = stats.recording && stats.recording.length > 1 ? stats.recording : null
    const start = recording?.[0]?.time ?? 0
    const open = (time: number) => { if (recording) viewReplay(recording, undefined, { marks, shots: stats.shots, startTime: time }) }

    const wrap = document.createElement('div')
    wrap.style.cssText = 'border:1px solid #226644;padding:12px 16px;min-width:min(420px,90vw)'
    const h = document.createElement('div')
    h.textContent = 'DAMAGE INSPECTION'
    h.style.cssText = 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:6px'
    wrap.appendChild(h)

    const line = (text: string, color: string, time: number | null): void => {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;gap:10px;font-size:11px;line-height:1.9'
      const pre = document.createElement('pre')
      pre.textContent = text
      pre.style.cssText = `margin:0;flex:1;color:${color}`
      row.appendChild(pre)
      if (time !== null && recording) {
        const b = document.createElement('button')
        b.textContent = 'VIEW'
        b.title = 'Open the flight replay at this moment'
        b.style.cssText = 'font:bold 10px monospace;padding:2px 8px;background:#0a2a0a;color:#00ff88;border:1px solid #00ff88;cursor:pointer'
        b.onclick = () => open(time)
        row.appendChild(b)
      }
      wrap.appendChild(row)
    }

    if (rows.length === 0) line('Airframe undamaged', '#88bb88', null)
    for (const r of rows) {
      const color = r.status === 'LOST' || r.status === 'BURNING' || r.status === 'BROKEN UP' ? '#ff6666'
        : r.damage >= 0.6 ? '#ffaa44' : '#00ff88'
      const hits = r.hits > 0 ? `${r.hits} hit${r.hits === 1 ? '' : 's'}` : ''
      line(`${r.label.padEnd(11)} ${damageBar(r.damage)} ${String(Math.round(r.damage * 100)).padStart(3)}%  ` +
        `${r.status.padEnd(10)} ${hits}`, color, r.firstHitTime)
    }

    if (events.length > 0) {
      const sub = document.createElement('div')
      sub.textContent = 'TIMELINE'
      sub.style.cssText = 'color:#aaffcc;font-size:10px;letter-spacing:2px;margin:10px 0 2px'
      wrap.appendChild(sub)
      const shown = events.slice(0, 12)
      for (const m of shown) line(markText(m, start), m.kind === 'hit-taken' ? '#ff8877' : '#88ccee', m.time)
      if (events.length > shown.length) line(`… ${events.length - shown.length} more on the replay timeline`, '#88bb88', null)
    }
    return wrap
  }

  private panel(text: string, opts?: { small?: boolean; color?: string }): HTMLPreElement {
    const el = document.createElement('pre')
    el.textContent = text
    el.style.cssText =
      `border:1px solid #226644;padding:${opts?.small ? '10px 14px' : '14px 16px'};` +
      `line-height:1.7;min-width:min(320px,90vw);font-size:${opts?.small ? '11px' : '12px'};` +
      `color:${opts?.color ?? '#00ff88'};margin:0`
    return el
  }

  private section(heading: string, body: string, color = '#00ff88'): HTMLDivElement {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'border:1px solid #226644;padding:12px 16px;min-width:min(360px,90vw)'
    const h = document.createElement('div')
    h.textContent = heading
    h.style.cssText = 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:6px'
    const pre = document.createElement('pre')
    pre.textContent = body
    pre.style.cssText = `margin:0;line-height:1.7;font-size:11px;color:${color}`
    wrap.appendChild(h)
    wrap.appendChild(pre)
    return wrap
  }

  dispose(): void {
    this.el.remove()
  }
}
