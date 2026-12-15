import type { DamageState, DamageZone } from '../types/damage'
import type { ReplayMark } from './Replay'

/** The airframe's condition when the sortie ended, for the debrief. */
export interface DamageReport {
  zones: Record<DamageZone, number>
  engines: { damage: number; failed: boolean; onFire: boolean }[]
  wingLeftLost: boolean
  wingRightLost: boolean
  tailLost: boolean
  structuralFailure: boolean
}

export function damageReport(dmg: DamageState): DamageReport {
  return {
    zones: { ...dmg.zones },
    engines: dmg.engines.slice(0, dmg.engineCount).map(e => ({ damage: e.damage, failed: e.failed, onFire: e.onFire })),
    wingLeftLost: dmg.wingLeftLost,
    wingRightLost: dmg.wingRightLost,
    tailLost: dmg.tailLost,
    structuralFailure: dmg.structuralFailure,
  }
}

export const ZONE_LABELS: Record<DamageZone, string> = {
  COCKPIT: 'Cockpit',
  FUSELAGE: 'Fuselage',
  ENGINE: 'Engines',
  WING_LEFT: 'Left wing',
  WING_RIGHT: 'Right wing',
  TAIL: 'Tail',
}
const ZONE_ORDER: DamageZone[] = ['COCKPIT', 'FUSELAGE', 'ENGINE', 'WING_LEFT', 'WING_RIGHT', 'TAIL']

export interface InspectionRow {
  zone: DamageZone
  label: string
  /** 0..1 */
  damage: number
  /** Hits that landed here during the sortie. */
  hits: number
  /** LOST, BURNING, FAILED, or the condition band. */
  status: string
  /** Sim time of the first hit here, to open the replay at. */
  firstHitTime: number | null
}

function band(d: number): string {
  if (d <= 0) return 'intact'
  if (d < 0.25) return 'light'
  if (d < 0.6) return 'moderate'
  if (d < 1) return 'heavy'
  return 'destroyed'
}

/**
 * Every zone of the airframe, with its end-of-sortie damage and the hits that
 * caused it. Zones untouched all sortie are left out, so a clean flight lists
 * nothing.
 */
export function inspectAirframe(report: DamageReport, marks: readonly ReplayMark[]): InspectionRow[] {
  const taken = marks.filter(m => m.kind === 'hit-taken')
  const rows: InspectionRow[] = []
  for (const zone of ZONE_ORDER) {
    const here = taken.filter(m => m.zone === zone)
    const hits = here.reduce((n, m) => n + m.count, 0)
    let damage = report.zones[zone]
    let status = band(damage)
    if (zone === 'ENGINE') {
      const worst = report.engines.reduce((w, e) => Math.max(w, e.damage), 0)
      damage = Math.max(damage, worst)
      status = band(damage)
      const failed = report.engines.filter(e => e.failed).length
      if (report.engines.some(e => e.onFire)) status = 'BURNING'
      else if (failed > 0) status = report.engines.length > 1 ? `${failed} of ${report.engines.length} FAILED` : 'FAILED'
    }
    if ((zone === 'WING_LEFT' && report.wingLeftLost) || (zone === 'WING_RIGHT' && report.wingRightLost) ||
        (zone === 'TAIL' && report.tailLost)) {
      status = 'LOST'
      damage = 1
    }
    if (zone === 'FUSELAGE' && report.structuralFailure) status = 'BROKEN UP'
    if (damage <= 0 && hits === 0) continue
    rows.push({ zone, label: ZONE_LABELS[zone], damage, hits, status, firstHitTime: here[0]?.time ?? null })
  }
  return rows
}

/** A ten-cell bar for a 0..1 value. */
export function damageBar(d: number): string {
  const filled = Math.round(Math.max(0, Math.min(1, d)) * 10)
  return '█'.repeat(filled) + '░'.repeat(10 - filled)
}
