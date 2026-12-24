/**
 * The CAS block of the debrief screen: the required targets and weapons of the
 * sortie, then each attack pass with the time of its first release, the weapons
 * it used and the mistakes judged against it.
 */
import { getMissileSpec } from '../data/weapons/catalog'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import type { CasDebrief, DeviationKind, PassWeapon } from '../mission/cas/casDebrief'
import { tallySentence, type TargetTally } from '../mission/cas/CasCalls'

export interface CasDebriefRow {
  passId: number
  /** Sim time of the first release. */
  timeSec: number
  heading: string
  mistakes: string[]
}

const MISTAKES: Record<DeviationKind, string> = {
  WRONG_ORDNANCE: 'Wrong ordnance',
  WRONG_TARGET: 'Hit the wrong vehicle',
  ATTACK_HEADING: 'Off heading',
  MIN_ALTITUDE: 'Below minimum altitude',
  MAX_ALTITUDE: 'Above maximum altitude',
  RESTRICTED_SECTOR: 'Flew through the restricted area',
  RELEASED_AFTER_ABORT: 'Released after abort',
  DANGER_CLOSE: 'Danger close',
  FRIENDLY_DAMAGED: 'Friendly damaged',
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
  const whole = Math.floor(sec)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

const tallyText = (tallies: readonly TargetTally[]): string =>
  tallies.map(tally => tallySentence(tally).phrase).join(', ') || 'none'

/** Required targets destroyed and left, and everything used on the passes. */
export function casSummaryLines(cas: CasDebrief): string[] {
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

export function casDebriefRows(cas: CasDebrief): CasDebriefRow[] {
  return cas.passes.map((pass, index) => ({
    passId: pass.passId,
    timeSec: pass.startSec,
    heading: `Pass ${index + 1}   ${clockText(pass.startSec)}   ${pass.weapons.map(weaponText).join(', ')}`,
    mistakes: [...pass.deviations].sort((a, b) => weight(b.kind) - weight(a.kind))
      .map(deviation => MISTAKES[deviation.kind]),
  }))
}

export function casDebriefSection(cas: CasDebrief): HTMLDivElement {
  const wrap = document.createElement('div')
  wrap.style.cssText = 'border:1px solid #226644;padding:12px 16px;min-width:min(420px,90vw)'
  const line = (text: string, css: string): void => {
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText = css
    wrap.appendChild(el)
  }
  line('CAS DEBRIEF', 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:6px')
  for (const text of casSummaryLines(cas)) line(text, 'font-size:11px;line-height:1.7;color:#aaffcc')
  const rows = casDebriefRows(cas)
  if (rows.length === 0) line('No attack passes', 'font-size:11px;line-height:1.7;color:#88bb88')
  for (const row of rows) {
    line(row.heading, 'font-size:11px;line-height:1.7;white-space:pre-wrap;color:#00ff88')
    const indent = 'font-size:11px;line-height:1.7;padding-left:16px;'
    if (row.mistakes.length === 0) line('No mistakes', `${indent}color:#88bb88`)
    for (const mistake of row.mistakes) line(mistake, `${indent}color:#ffaa44`)
  }
  return wrap
}
