/**
 * The CAS block of the debrief screen: the grade and part scores, the required
 * targets and weapons of the sortie, then each attack pass with the time of its
 * first release, the weapons it used and the mistakes judged against it. A team
 * has one grade and one set of targets, above the pilot's own passes.
 */
import { getMissileSpec } from '../data/weapons/catalog'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import type { CasAttacks, CasDebrief, DeviationKind, PassRecord, PassWeapon } from '../mission/cas/casDebrief'
import type { CasScore } from '../mission/cas/CasScore'
import { LOST_JET_POINTS } from '../mission/cas/teamDebrief'
import { tallySentence, type TargetTally } from '../mission/cas/CasCalls'
import type { ReplayFrame, ReplayMark } from '../mission/Replay'
import type { ReplayShots } from '../mission/ReplayShots'
import { viewReplay } from './ReplayViewer'

export interface CasDebriefRow {
  passId: number
  /** Sim time of the first release. */
  timeSec: number
  heading: string
  mistakes: string[]
  /** The damage report as it was worded for the radio. */
  report: string
}

export const DEVIATION_LABELS: Record<DeviationKind, string> = {
  WRONG_ORDNANCE: 'Wrong ordnance',
  WRONG_TARGET: 'Wrong target',
  ATTACK_HEADING: 'Off heading',
  MIN_ALTITUDE: 'Below minimum',
  MAX_ALTITUDE: 'Above maximum',
  RESTRICTED_SECTOR: 'Restricted area',
  RELEASED_AFTER_ABORT: 'Released after abort',
  DANGER_CLOSE: 'Danger close',
  FRIENDLY_DAMAGED: 'Friendly damaged',
}

/** Collateral is charged for each vehicle, so a row that means more than one says how many. */
function mistakeText(kind: DeviationKind, pass: PassRecord): string {
  const vehicles = kind === 'WRONG_TARGET' ? pass.wrongIds : kind === 'FRIENDLY_DAMAGED' ? pass.friendlyIds : []
  return vehicles.length > 1 ? `${DEVIATION_LABELS[kind]} (${vehicles.length} vehicles)` : DEVIATION_LABELS[kind]
}

/** The heavier mistake is listed first. */
const weight = (kind: DeviationKind): number => kind === 'RELEASED_AFTER_ABORT' ? 1 : 0

function weaponText({ weaponId, family, count, onThreat }: PassWeapon): string {
  const threat = onThreat > 0 ? ` (${onThreat} on air defences)` : ''
  if (family === 'gun') return `Gun ${count} rounds${threat}`
  const spec = BOMB_SPECS[weaponId] ?? ROCKET_SPECS[weaponId] ?? getMissileSpec(weaponId)
  return `${spec?.displayName ?? weaponId} x${count}${threat}`
}

function clockText(sec: number): string {
  const whole = Math.max(0, Math.floor(sec))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

const tallyText = (tallies: readonly TargetTally[]): string =>
  tallies.map(tally => tallySentence(tally).phrase).join(', ') || 'none'

/** Required targets destroyed and left, and everything used on the passes. */
export function casSummaryLines(cas: CasAttacks): string[] {
  const used = new Map<string, PassWeapon>()
  for (const weapon of cas.passes.flatMap(pass => pass.weapons)) {
    const total = used.get(weapon.weaponId)
    used.set(weapon.weaponId, total
      ? { ...total, count: total.count + weapon.count, onThreat: total.onThreat + weapon.onThreat }
      : weapon)
  }
  return [
    `Destroyed: ${tallyText(cas.destroyed)}`,
    `Remaining: ${tallyText(cas.remaining)}`,
    `Weapons used: ${[...used.values()].map(weaponText).join(', ') || 'none'}`,
  ]
}

/** The grade, then the part scores it comes from. */
export function casGradeLines(score: CasScore, heading = 'GRADE'): string[] {
  return [
    `${heading} ${score.grade}`,
    `Restrictions: ${score.restrictions}/100`,
    `Ordnance: ${score.ordnance}/100 (${score.usedUnits} used / ${score.parUnits} par)`,
    `Collateral: ${score.collateral}/100`,
  ]
}

/** How many, and what they cost; not whose they were. */
const lostJetsLine = (count: number): string =>
  `Team jets lost: ${count}${count > 0 ? ` (-${count * LOST_JET_POINTS})` : ''}`

/** `taskName` is null where the sortie had only one tasking. */
export function passTitle(pass: PassRecord, number: number, taskName: string | null, recordingStartSec: number): string {
  return [
    `Pass ${number}`, ...(taskName === null ? [] : [taskName]), clockText(pass.startSec - recordingStartSec),
    pass.weapons.map(weaponText).join(', '),
  ].join('   ')
}

/** One row per pass, in the order flown, timed from the start of the recording. */
export function casDebriefRows(cas: CasAttacks, recordingStartSec = 0): CasDebriefRow[] {
  const taskName = (id: string): string | null =>
    cas.tasks.length > 1 ? cas.tasks.find(task => task.id === id)?.name ?? null : null
  return cas.passes.map((pass, index) => ({
    passId: pass.passId,
    timeSec: pass.startSec,
    heading: passTitle(pass, index + 1, taskName(pass.taskId), recordingStartSec),
    mistakes: [...pass.deviations].sort((a, b) => weight(b.kind) - weight(a.kind))
      .map(deviation => mistakeText(deviation.kind, pass)),
    report: pass.report?.call.text ?? 'No report',
  }))
}

/** With a recording, each pass gets a button that opens it at the first release. */
export function casDebriefSection(
  cas: CasDebrief, recording?: ReplayFrame[], marks: readonly ReplayMark[] = [], shots?: ReplayShots,
): HTMLDivElement {
  const playable = recording && recording.length > 1 ? recording : null
  const wrap = document.createElement('div')
  wrap.style.cssText =
    'border:1px solid #226644;padding:12px 16px;box-sizing:border-box;width:min(620px,90vw);overflow-wrap:anywhere'
  const line = (text: string, css: string, parent = wrap): void => {
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText = css
    parent.appendChild(el)
  }
  line('CAS DEBRIEF', 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:6px')
  const { team } = cas
  const score = team ? team.score : cas.score
  const [grade, ...parts] = score ? casGradeLines(score, team && 'TEAM GRADE') : ['NOT GRADED']
  line(grade!, 'font-size:18px;font-weight:bold;letter-spacing:2px;color:#00ff88')
  for (const text of parts) line(text, 'font-size:11px;line-height:1.7;color:#aaffcc')
  if (team?.score) line(lostJetsLine(team.score.lostJets), 'font-size:11px;line-height:1.7;color:#aaffcc')
  const [destroyed, remaining, used] = casSummaryLines(cas)
  for (const text of [destroyed!, remaining!]) line(text, 'font-size:11px;line-height:1.7;color:#aaffcc')
  if (team) {
    line('YOUR PASSES', 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-top:10px')
    line(`Your ground kills: ${team.groundKills}`, 'font-size:11px;line-height:1.7;color:#aaffcc')
  }
  line(used!, 'font-size:11px;line-height:1.7;color:#aaffcc')
  const rows = casDebriefRows(cas, playable?.[0]?.time ?? 0)
  if (rows.length === 0) line('No attack passes', 'font-size:11px;line-height:1.7;color:#88bb88')
  for (const row of rows) {
    const header = document.createElement('div')
    header.style.cssText = 'display:flex;align-items:flex-start;gap:10px;margin-top:8px'
    wrap.appendChild(header)
    line(row.heading, 'flex:1;min-width:0;font-size:11px;line-height:1.7;white-space:pre-wrap;color:#00ff88', header)
    if (playable) {
      const view = document.createElement('button')
      view.textContent = 'VIEW'
      view.title = 'Open the replay at the first release of this pass'
      view.style.cssText = 'font:bold 10px monospace;padding:2px 8px;background:#0a2a0a;color:#00ff88;border:1px solid #00ff88;cursor:pointer'
      view.onclick = () => viewReplay(playable, undefined, { marks, shots, startTime: row.timeSec })
      header.appendChild(view)
    }
    const indent = 'font-size:11px;line-height:1.7;padding-left:16px;'
    if (row.mistakes.length === 0) line('No mistakes', `${indent}color:#88bb88`)
    for (const mistake of row.mistakes) line(mistake, `${indent}color:#ffaa44`)
    line(row.report, `${indent}color:#88bb88`)
  }
  return wrap
}
