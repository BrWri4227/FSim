/**
 * The missiles and gun rounds of a sortie, for the replay: the path each one
 * flew and where the hits landed.
 *
 * `sample` runs once per simulation step, after every weapon has moved. A shot
 * that is no longer reported has ended; the last body seen for it still holds
 * where, because weapons move a shot to its point of impact before dropping it.
 */
import type { CombatEvent } from '../combat/CombatEvents'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { SAM_MISSILE_SPECS } from '../data/weapons/samMissiles'
import type { Vec3 } from '../types/common'

export type ShotKind = 'missile' | 'round'
export type ShotSide = 'own' | 'friendly' | 'enemy'

export interface ShotPath {
  kind: ShotKind
  side: ShotSide
  hit: boolean
  /** time, north, east, down for each point, in time order. */
  points: number[]
}

export interface ShotHit {
  time: number
  position: Vec3
  side: ShotSide
  /** The missile that hit; empty for gun rounds, which land by the dozen. */
  label: string
}

export interface ReplayShots {
  paths: ShotPath[]
  hits: ShotHit[]
}

export interface ShotBody {
  positionNED: readonly number[]
  velocityNED: readonly number[]
  ageSec?: number
}

/** `key` is the same from step to step: an id, or the round itself. */
export type ShotVisitor = (key: unknown, kind: ShotKind, side: ShotSide, body: ShotBody, tracer?: boolean) => void

/** Missiles turn hard; rounds only slow and drop. */
const SAMPLE_SEC: Record<ShotKind, number> = { missile: 0.1, round: 0.25 }
/** The most finished paths kept; the oldest go first. */
export const MAX_PATHS: Record<ShotKind, number> = { missile: 500, round: 4000 }
export const MAX_HITS = 4000
/** Other people's rounds fired further than this from the jet are not recorded (m). */
const ROUND_RANGE_M = 12_000
/** A hit this close to where a shot ended was that shot (m). */
const SAME_POINT_M = 1
/** A shot first seen younger than this is traced back to its launch (s). */
const FRESH_SEC = 0.1
/** How long a finished path stays in view (s). */
const LINGER_SEC: Record<ShotKind, number> = { missile: 20, round: 2 }

interface LiveShot {
  path: ShotPath
  body: ShotBody
  tracer: boolean
  sampledAt: number
  seenAt: number
}

interface PendingHit {
  hit: ShotHit
  /** Show it even if no recorded path ends there. */
  keep: boolean
}

function distance(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
}

function weaponLabel(weaponId: string): string {
  return (MISSILE_SPECS[weaponId] ?? SAM_MISSILE_SPECS[weaponId])?.displayName ?? 'Missile'
}

export class ShotRecorder {
  private readonly live = new Map<unknown, LiveShot>()
  private readonly done: Record<ShotKind, ShotPath[]> = { missile: [], round: [] }
  private readonly hitList: ShotHit[] = []
  private pending: PendingHit[] = []
  /** Damage to the pilot this step, and how much of it the bus also reported. */
  private taken: ShotHit[] = []
  private takenReported = 0

  /** A HIT from the combat bus. Bombs and rockets are not recorded. */
  hit(e: Extract<CombatEvent, { kind: 'HIT' }>, localId: string): void {
    if (e.weaponClass === 'BOMB' || e.weaponClass === 'ROCKET') return
    const gun = e.weaponClass === 'GUN' || e.weaponClass === 'AAA'
    const own = e.shooterId === localId
    this.pending.push({
      hit: { time: e.t, position: [...e.impactNED], side: own ? 'own' : 'enemy', label: gun ? '' : weaponLabel(e.weaponId) },
      keep: own || e.targetId === localId,
    })
    if (e.targetId === localId) this.takenReported++
  }

  /**
   * The pilot's jet was damaged. A weapon simulated here also reports its HIT;
   * another player's shot arrives as damage alone, so that hit goes on the jet.
   */
  hitTaken(time: number, position: Vec3): void {
    this.taken.push({ time, position: [...position], side: 'enemy', label: '' })
  }

  /** Record every shot in the air at `time`. `jet` is where the pilot is. */
  sample(time: number, jet: Vec3, visit: (v: ShotVisitor) => void): void {
    visit((key, kind, side, body, tracer = false) => {
      const shot = this.live.get(key)
      if (shot) {
        shot.body = body
        shot.seenAt = time
        if (time - shot.sampledAt >= SAMPLE_SEC[kind] - 1e-6) this.push(shot, time)
        return
      }
      if (kind === 'round' && side !== 'own' && distance(body.positionNED, jet) > ROUND_RANGE_M) return
      const fresh: LiveShot = { path: { kind, side, hit: false, points: [] }, body, tracer, sampledAt: time, seenAt: time }
      const age = body.ageSec ?? Infinity
      if (age > 0 && age < FRESH_SEC) {
        const [n, e, d] = body.positionNED, [vn, ve, vd] = body.velocityNED
        fresh.path.points.push(time - age, n! - vn! * age, e! - ve! * age, d! - vd! * age)
      }
      this.push(fresh, time)
      this.live.set(key, fresh)
    })
    for (const [key, shot] of this.live) {
      if (shot.seenAt === time) continue
      this.live.delete(key)
      this.finish(shot, time)
    }
    for (const { hit, keep } of this.pending) if (keep) this.hitList.push(hit)
    this.hitList.push(...this.taken.slice(this.takenReported))
    this.taken = []
    this.takenReported = 0
    if (this.hitList.length > MAX_HITS) this.hitList.splice(0, this.hitList.length - MAX_HITS)
    this.pending = []
  }

  shots(): ReplayShots {
    const copy = (p: ShotPath): ShotPath => ({ ...p, points: p.points.slice() })
    return {
      paths: [...this.done.missile, ...this.done.round, ...[...this.live.values()].map(s => copy(s.path))],
      hits: this.hitList.slice(),
    }
  }

  private push(shot: LiveShot, time: number): void {
    const [n, e, d] = shot.body.positionNED
    shot.path.points.push(time, n!, e!, d!)
    shot.sampledAt = time
  }

  private finish(shot: LiveShot, time: number): void {
    const { path, body } = shot
    this.push(shot, time)
    for (const p of this.pending) {
      if (distance(p.hit.position, body.positionNED) > SAME_POINT_M) continue
      path.hit = true
      p.hit.side = path.side
      p.keep = true
    }
    // Everyone else's gunfire is shown as they saw it: the tracers, and what connected.
    if (path.kind === 'round' && path.side !== 'own' && !shot.tracer && !path.hit) return
    const list = this.done[path.kind]
    list.push(path)
    if (list.length > MAX_PATHS[path.kind]) list.shift()
  }
}

/** Whether a path is on show at `time`: from launch until a while after it ends. */
export function pathVisible(path: ShotPath, time: number): boolean {
  const p = path.points
  return p.length >= 8 && p[0]! < time && time <= p[p.length - 4]! + LINGER_SEC[path.kind]
}

/**
 * Calls `segment` with each stretch flown by `time`, the last one cut off where
 * the shot was then. Returns that place, or null once the shot has ended.
 */
export function tracePath(path: ShotPath, time: number, segment: (from: Vec3, to: Vec3) => void): Vec3 | null {
  const p = path.points
  let from: Vec3 = [p[1]!, p[2]!, p[3]!]
  for (let i = 4; i < p.length; i += 4) {
    const t0 = p[i - 4]!, t1 = p[i]!
    const f = t1 > t0 ? Math.min(1, Math.max(0, (time - t0) / (t1 - t0))) : 1
    const to: Vec3 = [
      from[0] + (p[i + 1]! - from[0]) * f, from[1] + (p[i + 2]! - from[1]) * f, from[2] + (p[i + 3]! - from[2]) * f,
    ]
    segment(from, to)
    if (time < t1) return to
    from = to
  }
  return null
}
