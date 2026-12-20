import type { ScenarioGroundSpawn } from '../types/mission'

/**
 * Placement templates for ground forces (GRND-01, GRND-07).
 *
 * A layered air defence is the cluster a CAS pilot has to plan around: a
 * short-range radar SAM in the middle covering medium altitude, radar AAA
 * inside its minimum range covering the low band, and IR MANPADS teams pushed
 * out on the approaches where an attacker lines up for a run. Each layer
 * covers the others' gaps.
 *
 * Offsets are in the scenario frame (forward, right) like every other spawn.
 * Roles (TARGET / THREAT) are left to the CAS missions of phases 8 and 11.
 */
export interface Point2 {
  forward: number
  right: number
}

export interface LayeredDefenceOptions {
  /** Group name stored on every unit. */
  group: string
  /** Radar SAM at the centre (default sa8). */
  sam?: 'sa8' | 'sa15' | 'sa13' | null
  /** Radar AAA around it (default 2 × zsu234). */
  aaa?: number
  /** Optical AAA (default 1 × zu232). */
  towedAaa?: number
  /** MANPADS teams on the approaches (default 2). */
  manpads?: number
  /** Ring radius of the AAA (m). */
  aaaRingM?: number
  /** Ring radius of the MANPADS (m). */
  manpadsRingM?: number
  /** Bearing (deg, scenario frame, 0 = forward) the cluster faces: MANPADS go out this way. */
  facingDeg?: number
}

function ring(centre: Point2, radiusM: number, count: number, startDeg: number, spanDeg: number): Point2[] {
  const out: Point2[] = []
  for (let i = 0; i < count; i++) {
    const a = (startDeg + (count === 1 ? 0 : spanDeg * (i / (count - 1) - 0.5))) * Math.PI / 180
    out.push({ forward: centre.forward + Math.cos(a) * radiusM, right: centre.right + Math.sin(a) * radiusM })
  }
  return out
}

/** A mutually supporting SAM + AAA + MANPADS cluster around `centre`. */
export function layeredDefence(centre: Point2, opts: LayeredDefenceOptions): ScenarioGroundSpawn[] {
  const group = opts.group
  const facing = opts.facingDeg ?? 180
  const out: ScenarioGroundSpawn[] = []
  const sam = opts.sam === undefined ? 'sa8' : opts.sam
  if (sam) out.push({ targetId: sam, group, offsetM: { ...centre }, headingDeg: facing })
  const aaaRing = opts.aaaRingM ?? 600
  // Radar AAA spread across the facing arc, optical AAA behind.
  for (const p of ring(centre, aaaRing, opts.aaa ?? 2, facing, 140)) {
    out.push({ targetId: 'zsu234', group, offsetM: p, headingDeg: facing })
  }
  for (const p of ring(centre, aaaRing * 0.8, opts.towedAaa ?? 1, facing + 180, 90)) {
    out.push({ targetId: 'zu232', group, offsetM: p, headingDeg: facing })
  }
  for (const p of ring(centre, opts.manpadsRingM ?? 1800, opts.manpads ?? 2, facing, 100)) {
    out.push({ targetId: 'manpads', group, offsetM: p, headingDeg: facing })
  }
  return out
}

/** A column of vehicles along a road heading `headingDeg`, `spacingM` apart. */
export function column(
  start: Point2, headingDeg: number, unitIds: readonly string[], group: string, spacingM = 40,
): ScenarioGroundSpawn[] {
  const a = headingDeg * Math.PI / 180
  return unitIds.map((targetId, i) => ({
    targetId,
    group,
    headingDeg,
    offsetM: { forward: start.forward - Math.cos(a) * spacingM * i, right: start.right - Math.sin(a) * spacingM * i },
  }))
}
