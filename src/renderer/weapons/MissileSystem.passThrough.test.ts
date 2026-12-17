/**
 * Reproduction suite for the CONCERNS.md entry "Missiles can pass through targets".
 *
 * Status: LIVE. Fixed by HIT-02 in Phase 2 (one swept hit path for every weapon
 * and target). Until then each repro below is an `it.fails`: it documents the
 * wrong behaviour without turning CI red. When HIT-02 lands, flip the `it.fails`
 * to `it` in the same change; never delete it.
 *
 * Phase 1 is behaviour-neutral. This file is a tripwire for the Phase 1
 * refactors (hit-resolver extraction, AGM branch split, session-systems block):
 * a refactor that accidentally changes fuse behaviour turns a control red, and a
 * refactor that accidentally fixes the bug turns a repro unexpectedly green.
 *
 * Two live defects are pinned, both read from MissileSystem.update():
 *  1. The air proximity fuze (checkProximityFuse) runs only inside the guided
 *     branch. A missile in COAST never fuses, so it flies through any aircraft
 *     it passes.
 *  2. The ground fuze is a point test on the post-integration position, so a
 *     missile whose segment crosses the fuze radius between two ticks is missed.
 *
 * Every `it.fails` has a passing control on the same harness, so a broken
 * harness fails the run instead of silently passing a repro. Each test builds
 * its own scene, system and targets; nothing is shared between tests, so the
 * result does not depend on file or test order.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { GroundTarget } from '../entities/GroundTarget'
import { MissileSystem } from './MissileSystem'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { AGM65 } from '../data/weapons/agm65'
import { T90 } from '../data/groundTargets/catalog'
import { F16C } from '../data/aircraft/f16c'
import type { Vec3 } from '../types/common'
import type { LoadedStore } from '../types/weapons'
import type { AircraftState } from '../types/aircraft'

const DT = 1 / 60

function store(weaponId: string): LoadedStore {
  const spec = MISSILE_SPECS[weaponId]
  return {
    hardpointId: F16C.hardpoints[0]!.id,
    weaponId,
    category: spec?.category ?? 'BOMB',
    massKg: spec?.massKg ?? 227,
    dragPenalty: spec ? getStoreDragPenalty(spec) : 0.0025,
    remainingRounds: 1,
  }
}

function jet(id?: string): PlayerAircraft {
  const stores = [store('aim120b')]
  const a = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
  a.state.loadedStores = stores
  if (id) Object.defineProperty(a, 'entityId', { value: id })
  return a
}

/** The shooter: level at 5000 m, flying north at 250 m/s. */
function shooterState(): AircraftState {
  const a = jet('shooter')
  a.state.positionNED = [0, 0, -5000]
  a.state.velocityNED = [250, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a.state
}

interface AirRun {
  /** setOnTargetHit callback count. */
  hitCallbacks: number
  /** applyIncomingHit call count on the bandit. */
  damageApplied: number
  /** True once the missile has been removed from the system. */
  missileGone: boolean
}

/**
 * Fly one AIM-120 head-on past a bandit that sits on the missile's straight
 * line. `targetId` decides whether the missile is guided on the bandit
 * ('bandit') or has no valid target and goes COAST (any other id).
 */
function flyAirPass(targetId: string, bandits = true): AirRun {
  const own = shooterState()
  const bandit = jet('bandit')
  bandit.state.positionNED = [400, 0, -5000]
  bandit.state.velocityNED = [-250, 0, 0]
  bandit.state.attitudeQuat = [0, 0, 0, 1]
  const damageSpy = vi.spyOn(bandit, 'applyIncomingHit')

  const ms = new MissileSystem(new THREE.Scene())
  let hitCallbacks = 0
  ms.setOnTargetHit(() => { hitCallbacks++ })
  const startPos = [...bandit.state.positionNED] as Vec3
  ms.launch('aim120b', own, targetId, 'shooter', startPos, [...bandit.state.velocityNED] as Vec3)

  const enemies = bandits ? [bandit] : []
  // 6 s is far longer than the ~0.7 s the two jets need to merge.
  for (let tick = 0; tick < 360 && ms.getMissiles().length > 0; tick++) {
    bandit.state.positionNED = [
      bandit.state.positionNED[0] + bandit.state.velocityNED[0] * DT,
      bandit.state.positionNED[1],
      bandit.state.positionNED[2],
    ]
    ms.update(DT, own, enemies, undefined, id => id === 'bandit' ? bandit.state : undefined)
    // Stop as soon as the missile is clearly past the bandit: nothing more can fuse.
    const m = ms.getMissiles()[0]
    if (m && m.positionNED[0] > bandit.state.positionNED[0] + 2000) break
  }
  const run: AirRun = {
    hitCallbacks,
    damageApplied: damageSpy.mock.calls.length,
    missileGone: ms.getMissiles().length === 0,
  }
  damageSpy.mockRestore()
  return run
}

interface GroundRun {
  hpMax: number
  hpAfter: number
  /** Missile position before and after its single tick. */
  prevPos: Vec3
  nextPos: Vec3
  targetPos: Vec3
  /** Effective ground fuze radius for the missile spec. */
  groundFuseM: number
  missileGone: boolean
}

const GROUND_STEP_DT = 0.1
const GROUND_ALTITUDE_M = 6

/**
 * Fly one AGM-65, past its arming delay and with no valid target id, level
 * across a ground target in a single 0.1 s tick. `startNorthM` is the missile's
 * distance south of the target at the start of that tick.
 */
function flyGroundPass(startNorthM: number, groundList = true): GroundRun {
  const scene = new THREE.Scene()
  const gt = new GroundTarget(T90, scene, [3000, 0, 0], 0, 'tank_1')
  const targetPos = [...gt.state.positionNED] as Vec3

  const ms = new MissileSystem(scene)
  const own = shooterState()
  own.positionNED = [targetPos[0] - 5000, 0, targetPos[2] - 400]
  ms.launch('agm65', own, 'no_such_target', 'shooter', undefined, undefined)
  const m = ms.getMissiles()[0]!
  m.ageSec = 1.0
  m.burnActive = false
  m.positionNED = [targetPos[0] - startNorthM, targetPos[1], targetPos[2] - GROUND_ALTITUDE_M]
  m.velocityNED = [300, 0, 0]
  const prevPos = [...m.positionNED] as Vec3

  ms.update(GROUND_STEP_DT, own, [], undefined, undefined, groundList ? [gt] : [])

  // `m` outlives its removal from the system, so its integrated end-of-tick
  // position is readable even when the missile detonated this tick.
  return {
    hpMax: T90.hpMax,
    hpAfter: gt.state.hp,
    prevPos,
    nextPos: [...m.positionNED] as Vec3,
    targetPos,
    groundFuseM: Math.max(AGM65.proxFuseRadiusM, AGM65.lethalRadiusM * 0.6),
    missileGone: ms.getMissiles().length === 0,
  }
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** Closest distance from point `p` to segment a-b. */
function segmentDistance(a: Vec3, b: Vec3, p: Vec3): number {
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]
  const t = len2 > 0
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / len2))
    : 0
  return dist([a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t], p)
}

describe('air proximity fuze: coasting missile (HIT-02)', () => {
  // Control: same harness, missile guided on the bandit. It fuses.
  it('control: a missile guided on the bandit fuses and reports a hit', () => {
    const run = flyAirPass('bandit')
    expect(run.hitCallbacks).toBeGreaterThanOrEqual(1)
    expect(run.damageApplied).toBeGreaterThanOrEqual(1)
    expect(run.missileGone).toBe(true)
  })

  // Repro: the identical geometry, but the missile has no valid target (COAST).
  // The bandit sits exactly on its line, so it passes inside proxFuseRadiusM.
  it.fails('a coasting missile that passes inside its fuze radius detonates', () => {
    const run = flyAirPass('nobody_in_the_list')
    expect(run.hitCallbacks + run.damageApplied).toBeGreaterThan(0)
  })

  it('empty probe: no enemies produces zero hit callbacks and throws nothing', () => {
    expect(() => {
      const guided = flyAirPass('bandit', false)
      expect(guided.hitCallbacks).toBe(0)
      expect(guided.damageApplied).toBe(0)
      const coast = flyAirPass('nobody_in_the_list', false)
      expect(coast.hitCallbacks).toBe(0)
      expect(coast.damageApplied).toBe(0)
    }).not.toThrow()
  })
})

describe('ground fuze: point test after integration (HIT-02)', () => {
  const fuseM = Math.max(AGM65.proxFuseRadiusM, AGM65.lethalRadiusM * 0.6)

  // Geometry guard, a plain `it`: the repro below is only meaningful if the
  // missile's segment crosses the fuze radius while neither endpoint is inside.
  it('geometry: the tunnelling pass crosses the fuze radius between two tick points', () => {
    const run = flyGroundPass(14.5)
    expect(run.missileGone).toBe(false)
    expect(run.groundFuseM).toBeCloseTo(fuseM)
    expect(dist(run.prevPos, run.targetPos)).toBeGreaterThan(fuseM)
    expect(dist(run.nextPos, run.targetPos)).toBeGreaterThan(fuseM)
    expect(segmentDistance(run.prevPos, run.nextPos, run.targetPos)).toBeLessThan(fuseM)
    expect(run.hpAfter).toBe(run.hpMax)
  })

  // Control: the end-of-tick point lands inside the radius, so the point test fires.
  it('control: a missile whose end-of-tick point is inside the fuze radius damages the target', () => {
    const run = flyGroundPass(24)
    expect(dist(run.nextPos, run.targetPos)).toBeLessThan(fuseM)
    expect(run.hpAfter).toBeLessThan(run.hpMax)
    expect(run.missileGone).toBe(true)
  })

  it.fails('a fast missile detonates when its path passes inside the ground fuze radius of a ground target', () => {
    const run = flyGroundPass(14.5)
    expect(run.hpAfter).toBeLessThan(run.hpMax)
  })

  it('empty probe: no ground targets produces no damage and throws nothing', () => {
    expect(() => {
      const run = flyGroundPass(24, false)
      expect(run.hpAfter).toBe(run.hpMax)
    }).not.toThrow()
  })
})
