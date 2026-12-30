import type * as THREE from 'three'
import { PART_BITS, decodeEngineLevel, engineDamageForLevel, ENGINE_SMOKE_FROM } from '../types/damage'

/**
 * What damage looks like from outside, shared by every view that draws a jet:
 * the live exterior (chase and first person), peers over the network, and the
 * replay. Each reads the same rules so a jet trailing grey smoke with its left
 * wing gone looks that way wherever it is seen.
 */

/** Exterior pieces that can come off, by the names AirframeBuilder gives them. */
export type LostPart = 'wingLeft' | 'wingRight' | 'tail'
export const LOST_PART_NAMES: Record<LostPart, RegExp> = {
  wingLeft: /^LeftWing$/,
  wingRight: /^RightWing$/,
  tail: /^(Left|Right)?VerticalTail$/,
}

/** Built beside the wing rather than under it, but part of it all the same. */
const WINGTIP_PIECES = /^(Left|Right)(WingtipRail|Winglet|NavLight)$/

/**
 * Move the wingtip rail and nav light under their wing, keeping where they
 * are, so a wing that comes off takes its tip with it instead of leaving it
 * hanging in the air. Call once on a freshly built exterior.
 */
export function foldWingtipsIntoWings(root: THREE.Object3D): void {
  root.updateMatrixWorld(true)
  const tips: THREE.Object3D[] = []
  root.traverse(o => { if (WINGTIP_PIECES.test(o.name)) tips.push(o) })
  for (const tip of tips) {
    const wing = root.getObjectByName(tip.name.startsWith('Left') ? 'LeftWing' : 'RightWing')
    if (wing && tip.parent !== wing) wing.attach(tip)
  }
}

/** Smoke density (0..1) behind one engine. */
export function engineSmokeAmount(engineDamage: number, engineOut: boolean, burning: boolean): number {
  if (burning) return 1
  if (engineDamage <= ENGINE_SMOKE_FROM) return 0
  if (engineOut) return 0.7
  return 0.2 + 0.8 * (engineDamage - ENGINE_SMOKE_FROM) / (1 - ENGINE_SMOKE_FROM)
}

export interface EngineView {
  smoke: number
  burning: boolean
}

export interface DamageView {
  lost: Record<LostPart, boolean>
  /** One per engine slot: [left or only, right]. */
  engines: [EngineView, EngineView]
}

/** Decode an `encodeDamageParts` mask into what should be drawn. */
export function damageViewFromParts(mask: number): DamageView {
  const engine = (i: 0 | 1): EngineView => {
    const burning = (mask & (i === 0 ? PART_BITS.ENGINE0_FIRE : PART_BITS.ENGINE1_FIRE)) !== 0
    const out = (mask & (i === 0 ? PART_BITS.ENGINE0_OUT : PART_BITS.ENGINE1_OUT)) !== 0
    return { burning, smoke: engineSmokeAmount(engineDamageForLevel(decodeEngineLevel(mask, i)), out, burning) }
  }
  return {
    lost: {
      wingLeft: (mask & PART_BITS.WING_LEFT) !== 0,
      wingRight: (mask & PART_BITS.WING_RIGHT) !== 0,
      tail: (mask & PART_BITS.TAIL) !== 0,
    },
    engines: [engine(0), engine(1)],
  }
}

/**
 * The engine a nozzle belongs to. A model with one nozzle shows the worse of
 * the two engines, so a twin drawn with a single exhaust still smokes.
 */
export function engineForNozzle(view: DamageView, nozzle: number, nozzleCount: number): EngineView {
  if (nozzleCount >= 2) return view.engines[Math.min(nozzle, 1)]!
  const [a, b] = view.engines
  return { smoke: Math.max(a.smoke, b.smoke), burning: a.burning || b.burning }
}

/** Show or hide the lost parts of an exterior model (for meshes with no damage model, such as the replay's). */
export function setLostPartsVisible(root: THREE.Object3D, lost: Record<LostPart, boolean>): void {
  root.traverse(obj => {
    for (const part of Object.keys(LOST_PART_NAMES) as LostPart[]) {
      if (LOST_PART_NAMES[part].test(obj.name)) obj.visible = !lost[part]
    }
  })
}
