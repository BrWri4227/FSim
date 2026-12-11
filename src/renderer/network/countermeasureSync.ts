/**
 * Merging a peer's countermeasure re-sync into the copies we already have.
 *
 * Remote flares and chaff are aged locally between re-syncs (2 Hz while any
 * are active). A re-sync used to replace every object, which made the effects
 * treat each one as new: a flare's smoke trail restarted and chaff bloomed
 * again. Matching incoming items to existing ones by age keeps each object's
 * identity, so the trail stays continuous; positions only snap when the local
 * copy has drifted.
 */

type V3 = [number, number, number]

interface Aged {
  positionNED: V3
  velocityNED: V3
  ageSec: number
}

/** Two copies are the same item when their ages agree this closely (s). */
const AGE_MATCH_SEC = 0.3
/** Local copy kept as-is unless it has drifted further than this (m). */
const SNAP_DIST_M = 30

/**
 * Returns the new set: existing objects (updated in place) where an incoming
 * item matches one by age, fresh objects from `create` where none does.
 * Items missing from `incoming` have expired at the sender and are dropped.
 */
export function reconcileAged<T extends Aged, N extends Aged>(
  existing: readonly T[],
  incoming: readonly N[],
  create: (n: N) => T,
  update: (t: T, n: N) => void,
): T[] {
  const used = new Set<T>()
  const out: T[] = []
  for (const n of incoming) {
    let best: T | null = null
    let bestDiff = AGE_MATCH_SEC
    for (const e of existing) {
      if (used.has(e)) continue
      const diff = Math.abs(e.ageSec - n.ageSec)
      if (diff <= bestDiff) { best = e; bestDiff = diff }
    }
    if (!best) { out.push(create(n)); continue }
    used.add(best)
    const dx = best.positionNED[0] - n.positionNED[0]
    const dy = best.positionNED[1] - n.positionNED[1]
    const dz = best.positionNED[2] - n.positionNED[2]
    if (dx * dx + dy * dy + dz * dz > SNAP_DIST_M * SNAP_DIST_M) {
      best.positionNED = [...n.positionNED] as V3
      best.velocityNED = [...n.velocityNED] as V3
      best.ageSec = n.ageSec
    }
    update(best, n)
    out.push(best)
  }
  return out
}
