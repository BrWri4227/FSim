/**
 * Reproduction suite for the CONCERNS.md entry "Gun rounds tunnel through targets".
 *
 * Status: LIVE. Fixed by HIT-01 in Phase 2 (one swept hit path for every weapon
 * and target). Until then the repro below is an `it.fails`: it documents the
 * wrong behaviour without turning CI red. When HIT-01 lands, flip the `it.fails`
 * to `it` in the same change; never delete it.
 *
 * Cause, read from GunSystem.update(): the hit test is
 * `segmentPointDistance(prevPos, round.positionNED, enemy.state.positionNED) < HIT_RADIUS`.
 * The round is swept over the tick, but the target is sampled at one instant
 * and treated as stationary for the whole segment. A crossing target at
 * 250-300 m/s moves ~5 m per 1/60 s tick, the same size as the 5 m hit sphere,
 * so a round whose relative-frame closest approach is well inside HIT_RADIUS
 * can still be scored a miss.
 *
 * Phase 1 is behaviour-neutral. This file is a tripwire for the Phase 1
 * refactors (hit-resolver extraction, session-systems block): a refactor that
 * changes gun hit behaviour turns a control red, and one that accidentally
 * fixes the bug turns the repro unexpectedly green.
 *
 * Every test builds its own scene, gun and targets; nothing is shared between
 * tests, so results do not depend on file or test order.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GunSystem } from './GunSystem'
import { updateGunRound } from './GunRound'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { M61A1 } from '../data/weapons/m61a1'
import type { Vec3 } from '../types/common'
import type { GunRoundState } from '../types/weapons'

const DT = 1 / 60
/** Mirrors the unexported GunSystem.ts HIT_RADIUS. */
const HIT_RADIUS_M = 5
const ALT_M = -5000

/**
 * GunSystem keeps its rounds private. Tests place one round with a known
 * position and velocity so the geometry is exact, instead of reconstructing
 * where fire() put it. The two arrays are kept parallel, as update() expects.
 */
interface GunInternals {
  rounds: GunRoundState[]
  roundMeshes: THREE.Mesh[]
}

function placeRound(gun: GunSystem, scene: THREE.Scene, pos: Vec3, vel: Vec3): GunRoundState {
  const round: GunRoundState = {
    positionNED: [...pos] as Vec3,
    velocityNED: [...vel] as Vec3,
    ageSec: 0.5,
    active: true,
    shooterEntityId: 'player',
    spec: M61A1,
  }
  const internals = gun as unknown as GunInternals
  internals.rounds.push(round)
  const mesh = new THREE.Mesh()
  scene.add(mesh)
  internals.roundMeshes.push(mesh)
  return round
}

function target(id: string, pos: Vec3, vel: Vec3): PlayerAircraft {
  const a = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  Object.defineProperty(a, 'entityId', { value: id })
  a.state.positionNED = [...pos] as Vec3
  a.state.velocityNED = [...vel] as Vec3
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a
}

interface GunRun {
  hits: PlayerAircraft[]
}

function harness(): { scene: THREE.Scene; gun: GunSystem; run: GunRun } {
  const scene = new THREE.Scene()
  const gun = new GunSystem(M61A1, scene)
  const run: GunRun = { hits: [] }
  gun.setOnTargetHit(t => { run.hits.push(t as PlayerAircraft) })
  return { scene, gun, run }
}

/** Where the round will be after one tick, from the same integrator update() uses. */
function roundEndOfTick(pos: Vec3, vel: Vec3): Vec3 {
  const probe: GunRoundState = {
    positionNED: [...pos] as Vec3, velocityNED: [...vel] as Vec3,
    ageSec: 0.5, active: true, shooterEntityId: 'probe', spec: M61A1,
  }
  updateGunRound(probe, DT)
  return probe.positionNED
}

function segmentDistance(a: Vec3, b: Vec3, p: Vec3): number {
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]
  const t = len2 > 0
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / len2))
    : 0
  return Math.hypot(a[0] + ab[0] * t - p[0], a[1] + ab[1] * t - p[1], a[2] + ab[2] * t - p[2])
}

/**
 * Closest approach over the tick in the relative frame: the round flies
 * p0 -> p1 and the target flies (tEnd - vT*dt) -> tEnd, both in straight lines.
 */
function relativeMiss(p0: Vec3, p1: Vec3, tEnd: Vec3, vT: Vec3): number {
  const tStart: Vec3 = [tEnd[0] - vT[0] * DT, tEnd[1] - vT[1] * DT, tEnd[2] - vT[2] * DT]
  const rel0: Vec3 = [p0[0] - tStart[0], p0[1] - tStart[1], p0[2] - tStart[2]]
  const rel1: Vec3 = [p1[0] - tEnd[0], p1[1] - tEnd[1], p1[2] - tEnd[2]]
  return segmentDistance(rel0, rel1, [0, 0, 0])
}

// The round: flying north at 1000 m/s, ~16.6 m per tick.
const ROUND_POS: Vec3 = [0, 0, ALT_M]
const ROUND_VEL: Vec3 = [1000, 0, 0]

describe('gun hit test: target sampled stationary within the tick (HIT-01)', () => {
  // Geometry guard, a plain `it`: the repro is only meaningful if the relative
  // miss is inside HIT_RADIUS while the sampled-target distance is outside it.
  it('geometry: the crossing pass is inside HIT_RADIUS relatively, outside it as sampled', () => {
    const p1 = roundEndOfTick(ROUND_POS, ROUND_VEL)
    // Crossing target at 300 m/s eastbound. Its sampled position is the end of
    // the tick; it was 5 m further west when the tick began.
    const tEnd: Vec3 = [1, 5.5, ALT_M]
    const vT: Vec3 = [0, 300, 0]
    expect(relativeMiss(ROUND_POS, p1, tEnd, vT)).toBeLessThan(HIT_RADIUS_M)
    expect(segmentDistance(ROUND_POS, p1, tEnd)).toBeGreaterThan(HIT_RADIUS_M)
  })

  it.fails('a round whose relative closest approach is inside HIT_RADIUS registers a hit at high closure', () => {
    const { scene, gun, run } = harness()
    const p1 = roundEndOfTick(ROUND_POS, ROUND_VEL)
    const tEnd: Vec3 = [1, 5.5, ALT_M]
    const vT: Vec3 = [0, 300, 0]
    // Repeated here so the repro cannot pass on a geometry that is not a near hit.
    expect(relativeMiss(ROUND_POS, p1, tEnd, vT)).toBeLessThan(HIT_RADIUS_M)

    const bandit = target('bandit', tEnd, vT)
    placeRound(gun, scene, ROUND_POS, ROUND_VEL)
    gun.update(DT, [bandit])
    expect(run.hits).toHaveLength(1)
  })

  // Control: same harness, a stationary target directly on the round's path.
  it('control: a stationary target on the round path is hit exactly once', () => {
    const { scene, gun, run } = harness()
    const bandit = target('bandit', [8, 0, ALT_M], [0, 0, 0])
    placeRound(gun, scene, ROUND_POS, ROUND_VEL)
    gun.update(DT, [bandit])
    // The round is spent on the hit: later ticks report nothing more.
    for (let i = 0; i < 10; i++) gun.update(DT, [bandit])
    expect(run.hits).toEqual([bandit])
  })

  it('empty probe: rounds in flight with no enemies fire no callback and throw nothing', () => {
    const { scene, gun, run } = harness()
    placeRound(gun, scene, ROUND_POS, ROUND_VEL)
    placeRound(gun, scene, [0, 3, ALT_M], ROUND_VEL)
    expect(() => {
      for (let i = 0; i < 30; i++) gun.update(DT, [])
    }).not.toThrow()
    expect(run.hits).toHaveLength(0)
  })

  // Pins today's break-after-first-hit: list order wins, not distance along the path.
  it('ordering probe: two targets on one segment produce one callback, for the first in list order', () => {
    const { scene, gun, run } = harness()
    const near = target('near', [4, 0, ALT_M], [0, 0, 0])
    const far = target('far', [12, 0, ALT_M], [0, 0, 0])
    placeRound(gun, scene, ROUND_POS, ROUND_VEL)
    gun.update(DT, [far, near])
    expect(run.hits).toEqual([far])
  })
})
