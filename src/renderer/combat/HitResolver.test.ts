/**
 * Parity and edge tests for the pure hit resolver.
 *
 * Gun half (plan 01-04): sweepRound must reproduce the old GunSystem test
 * exactly — the distance from the target's centre to the round's segment,
 * compared with a strict `<` against the 5 m air sphere, with the target
 * sampled at one instant. The old helper `segmentPointDistance` is the oracle.
 *
 * Fuze half (plan 01-05): proximityFuse must reproduce the old
 * Warhead.checkProximityFuse math bit for bit. The oracle is a copy of that
 * function as it stood before the move (MathUtils v3sub, v3dot, clamp, v3len),
 * so the parity check does not just compare the wrapper with itself.
 *
 * Every test builds its own scene, gun, missile and targets; nothing is shared.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { proximityFuse, sweepRound } from './HitResolver'
import { DEFAULT_AIR_HIT_VOLUME, type HitVolume } from './HitVolume'
import type { Hittable } from './Hittable'
import type { CombatEventDraft } from './CombatEvents'
import { clamp, segmentPointDistance, v3dot, v3len, v3sub } from '../utils/MathUtils'
import { GunSystem } from '../weapons/GunSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { M61A1 } from '../data/weapons/m61a1'
import { AIM120B } from '../data/weapons/aim120b'
import { checkProximityFuse } from '../weapons/Warhead'
import type { Vec3 } from '../types/common'
import type { GunRoundState, MissileState } from '../types/weapons'
import type { AircraftState } from '../types/aircraft'

const DT = 1 / 60
const ALT_M = -5000

/** A stationary point target. A huge volume makes sweepRound always report the distance. */
function pointTarget(pos: Vec3, volume: HitVolume = { shape: 'SPHERE', radiusM: 1e9 }): Hittable {
  return {
    entityId: 't1',
    kind: 'AIR',
    targetClass: 'FIGHTER',
    positionNED: pos,
    velocityNED: [0, 0, 0],
    volume,
    isDestroyed: () => false,
  }
}

interface GunInternals {
  rounds: GunRoundState[]
  roundMeshes: THREE.Mesh[]
}

function placeRound(gun: GunSystem, scene: THREE.Scene, pos: Vec3, vel: Vec3): void {
  const internals = gun as unknown as GunInternals
  internals.rounds.push({
    positionNED: [...pos] as Vec3,
    velocityNED: [...vel] as Vec3,
    ageSec: 0.5,
    active: true,
    shooterEntityId: 'player',
    spec: M61A1,
  })
  const mesh = new THREE.Mesh()
  scene.add(mesh)
  internals.roundMeshes.push(mesh)
}

function aircraftAt(id: string, pos: Vec3): PlayerAircraft {
  const a = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  Object.defineProperty(a, 'entityId', { value: id })
  a.state.positionNED = [...pos] as Vec3
  a.state.velocityNED = [0, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a
}

describe('sweepRound parity with the old segmentPointDistance helper', () => {
  const cases: { name: string; a: Vec3; b: Vec3; p: Vec3 }[] = [
    { name: 'point beside the middle of the segment', a: [0, 0, ALT_M], b: [16.6, 0, ALT_M], p: [8.3, 3.2, ALT_M + 1.1] },
    { name: 'point beyond the start', a: [0, 0, ALT_M], b: [16.6, 0.4, ALT_M], p: [-7.5, 2, ALT_M] },
    { name: 'point beyond the end', a: [0, 0, ALT_M], b: [16.6, -0.4, ALT_M - 0.2], p: [30, -4, ALT_M + 3] },
    { name: 'oblique segment and offset point', a: [120.25, -40.5, -3000], b: [131.75, -32.25, -3004.5], p: [126, -35, -3001] },
    { name: 'zero-length segment', a: [5, 5, ALT_M], b: [5, 5, ALT_M], p: [8, 9, ALT_M] },
  ]

  for (const c of cases) {
    it(`miss distance matches: ${c.name}`, () => {
      const contact = sweepRound(c.a, c.b, pointTarget(c.p))
      expect(contact).not.toBeNull()
      expect(contact!.missDistanceM).toBeCloseTo(segmentPointDistance(c.a, c.b, c.p), 9)
      expect(contact!.targetId).toBe('t1')
    })
  }

  it('impact point is the closest point on the segment', () => {
    const contact = sweepRound([0, 0, 0], [10, 0, 0], pointTarget([4, 3, 0]))
    expect(contact!.impactNED[0]).toBeCloseTo(4, 9)
    expect(contact!.impactNED[1]).toBeCloseTo(0, 9)
    expect(contact!.impactNED[2]).toBeCloseTo(0, 9)
  })
})

describe('sweepRound radius edges against the 5 m air sphere (strict <)', () => {
  const A: Vec3 = [-10, 0, ALT_M]
  const B: Vec3 = [10, 0, ALT_M]

  it('the air sphere is the gun\'s 5 m radius', () => {
    expect(DEFAULT_AIR_HIT_VOLUME).toEqual({ shape: 'SPHERE', radiusM: 5 })
  })

  it('exactly 5.0 m is a miss', () => {
    const p: Vec3 = [0, 5, ALT_M]
    expect(segmentPointDistance(A, B, p)).toBe(5)
    expect(sweepRound(A, B, pointTarget(p, DEFAULT_AIR_HIT_VOLUME))).toBeNull()
  })

  it('4.99 m is a hit', () => {
    const p: Vec3 = [0, 4.99, ALT_M]
    expect(segmentPointDistance(A, B, p) < 5).toBe(true)
    const contact = sweepRound(A, B, pointTarget(p, DEFAULT_AIR_HIT_VOLUME))
    expect(contact).not.toBeNull()
    expect(contact!.missDistanceM).toBeCloseTo(4.99, 9)
  })

  it('5.01 m is a miss', () => {
    const p: Vec3 = [0, 5.01, ALT_M]
    expect(segmentPointDistance(A, B, p) < 5).toBe(false)
    expect(sweepRound(A, B, pointTarget(p, DEFAULT_AIR_HIT_VOLUME))).toBeNull()
  })
})

describe('gun resolver path through a real GunSystem', () => {
  it('empty list: rounds in flight with no targets never reach the sink and throw nothing', () => {
    const scene = new THREE.Scene()
    const gun = new GunSystem(M61A1, scene)
    const sink = vi.fn<(e: CombatEventDraft) => void>()
    gun.setCombatEventSink(sink, 'player')
    placeRound(gun, scene, [0, 0, ALT_M], [1000, 0, 0])
    placeRound(gun, scene, [0, 3, ALT_M], [1000, 0, 0])
    expect(() => {
      for (let i = 0; i < 30; i++) gun.update(DT, [])
    }).not.toThrow()
    expect(sink).not.toHaveBeenCalled()
  })

  it('two targets on one segment: exactly one HIT, for the first in list order', () => {
    const scene = new THREE.Scene()
    const gun = new GunSystem(M61A1, scene)
    const sink = vi.fn<(e: CombatEventDraft) => void>()
    gun.setCombatEventSink(sink, 'player')
    const near = aircraftAt('near', [4, 0, ALT_M])
    const far = aircraftAt('far', [12, 0, ALT_M])
    placeRound(gun, scene, [0, 0, ALT_M], [1000, 0, 0])
    gun.update(DT, [far, near])
    // Later ticks add nothing: the round was spent on the first hit.
    for (let i = 0; i < 10; i++) gun.update(DT, [far, near])
    expect(sink).toHaveBeenCalledTimes(1)
    expect(sink.mock.calls[0]![0]).toMatchObject({ kind: 'HIT', targetId: 'far', weaponClass: 'GUN', targetKind: 'AIR' })
  })
})

// ── Fuze half (plan 01-05) ──────────────────────────────────────────────────

/** Warhead.checkProximityFuse exactly as it stood before the move to HitResolver. */
function legacyFuse(mPos: Vec3, mVel: Vec3, tPos: Vec3, tVel: Vec3, dt: number, gate: number) {
  const rel = v3sub(tPos, mPos)
  const relV = v3sub(tVel, mVel)
  const relV2 = v3dot(relV, relV)
  const t = clamp(relV2 > 1e-6 ? -v3dot(rel, relV) / relV2 : 0, 0, dt)
  const closest: Vec3 = [rel[0] + relV[0] * t, rel[1] + relV[1] * t, rel[2] + relV[2] * t]
  const missDistanceM = v3len(closest)
  return { detonate: missDistanceM <= gate, missDistanceM }
}

function missileAt(pos: Vec3, vel: Vec3): MissileState {
  return {
    id: 'm1',
    spec: AIM120B,
    positionNED: pos,
    velocityNED: vel,
    attitudeQuat: [1, 0, 0, 0],
    ageSec: 1,
    burnActive: true,
    targetEntityId: 't1',
    guidanceMode: 'ACTIVE',
    seekerAzDeg: 0,
    seekerElDeg: 0,
    locked: true,
    prevLOSUnit: [1, 0, 0],
    prevTargetVel: [0, 0, 0],
    lastKnownTargetPos: [100, 0, ALT_M],
    lastKnownTargetVel: [0, 0, 0],
    active: true,
    shooterEntityId: 'p1',
  }
}

function movingTarget(pos: Vec3, vel: Vec3): Hittable {
  return {
    entityId: 't1',
    kind: 'AIR',
    targetClass: 'FIGHTER',
    positionNED: pos,
    velocityNED: vel,
    volume: DEFAULT_AIR_HIT_VOLUME,
    isDestroyed: () => false,
  }
}

describe('proximityFuse parity with Warhead.checkProximityFuse', () => {
  const GATE = AIM120B.proxFuseRadiusM // 12
  // The three Warhead.test.ts fuse cases, then extra geometry for coverage.
  const cases: { name: string; mPos: Vec3; mVel: Vec3; tPos: Vec3; tVel: Vec3 }[] = [
    { name: 'already inside the gate', mPos: [0, 0, ALT_M], mVel: [0, 0, 0], tPos: [5, 0, ALT_M], tVel: [0, 0, 0] },
    { name: 'high-closure pass, closest approach mid-tick', mPos: [0, 0, ALT_M], mVel: [900, 0, 0], tPos: [10, 9, ALT_M], tVel: [-300, 0, 0] },
    { name: 'closest approach outside the gate', mPos: [0, GATE + 50, ALT_M], mVel: [300, 0, 0], tPos: [500, 0, ALT_M], tVel: [0, 0, 0] },
    { name: 'opening geometry clamps to t = 0', mPos: [0, 0, ALT_M], mVel: [-400, 0, 0], tPos: [8, 3, ALT_M], tVel: [200, 0, 0] },
    { name: 'closing but not reached this tick clamps to t = dt', mPos: [0, 0, ALT_M], mVel: [800, 10, -5], tPos: [60, 4, ALT_M + 2], tVel: [-150, 0, 0] },
    { name: 'oblique 3-D crossing', mPos: [120.25, -40.5, -3000], mVel: [650, 220, 40], tPos: [131.75, -32.25, -2999.5], tVel: [-180, 90, -12] },
  ]

  for (const c of cases) {
    it(`detonate and missDistanceM agree: ${c.name}`, () => {
      const oracle = legacyFuse(c.mPos, c.mVel, c.tPos, c.tVel, DT, GATE)
      const fuse = proximityFuse(c.mPos, c.mVel, movingTarget(c.tPos, c.tVel), DT, GATE)
      const wrapper = checkProximityFuse(
        missileAt(c.mPos, c.mVel),
        { positionNED: c.tPos, velocityNED: c.tVel } as AircraftState,
        DT,
      )
      expect(fuse.detonate).toBe(oracle.detonate)
      expect(fuse.missDistanceM).toBeCloseTo(oracle.missDistanceM, 9)
      // Same operations in the same order, so the floats are identical.
      expect(fuse.missDistanceM).toBe(oracle.missDistanceM)
      expect(wrapper).toEqual(oracle)
      expect(fuse.tClosestSec).toBeGreaterThanOrEqual(0)
      expect(fuse.tClosestSec).toBeLessThanOrEqual(DT)
    })
  }

  it('the wrapper keeps its { detonate, missDistanceM } shape', () => {
    const r = checkProximityFuse(
      missileAt([0, 0, ALT_M], [0, 0, 0]),
      { positionNED: [5, 0, ALT_M], velocityNED: [0, 0, 0] } as AircraftState,
      DT,
    )
    expect(Object.keys(r).sort()).toEqual(['detonate', 'missDistanceM'])
  })
})

describe('proximityFuse gate edges (<= gate detonates)', () => {
  const GATE = AIM120B.proxFuseRadiusM

  it('stationary: 0.01 m inside the gate detonates, 0.01 m outside does not', () => {
    const inside = proximityFuse([0, 0, ALT_M], [0, 0, 0], movingTarget([0, GATE - 0.01, ALT_M], [0, 0, 0]), DT, GATE)
    const outside = proximityFuse([0, 0, ALT_M], [0, 0, 0], movingTarget([0, GATE + 0.01, ALT_M], [0, 0, 0]), DT, GATE)
    expect(inside.detonate).toBe(true)
    expect(inside.missDistanceM).toBeCloseTo(GATE - 0.01, 9)
    expect(outside.detonate).toBe(false)
    expect(outside.missDistanceM).toBeCloseTo(GATE + 0.01, 9)
  })

  it('swept pass: a mid-tick closest approach 0.01 m inside detonates, 0.01 m outside does not', () => {
    // 1200 m/s closure; the target crosses abeam the missile at dt/2.
    const along = 1200 * (DT / 2)
    const inside = proximityFuse([0, 0, ALT_M], [900, 0, 0], movingTarget([along, GATE - 0.01, ALT_M], [-300, 0, 0]), DT, GATE)
    const outside = proximityFuse([0, 0, ALT_M], [900, 0, 0], movingTarget([along, GATE + 0.01, ALT_M], [-300, 0, 0]), DT, GATE)
    expect(inside.detonate).toBe(true)
    expect(outside.detonate).toBe(false)
    // Start and end of tick are both well outside the gate: only the sweep finds it.
    expect(Math.hypot(along, GATE - 0.01)).toBeGreaterThan(GATE)
  })
})

describe('proximityFuse closest-approach outputs', () => {
  it('high-closure mid-tick: tClosestSec is inside the tick and impactNED is the missile advanced by it', () => {
    const mPos: Vec3 = [0, 0, ALT_M]
    const mVel: Vec3 = [900, 0, 0]
    const fuse = proximityFuse(mPos, mVel, movingTarget([10, 9, ALT_M], [-300, 0, 0]), DT, AIM120B.proxFuseRadiusM)
    expect(fuse.detonate).toBe(true)
    expect(fuse.tClosestSec).toBeGreaterThan(0)
    expect(fuse.tClosestSec).toBeLessThan(DT)
    expect(fuse.tClosestSec).toBeCloseTo(DT / 2, 9)
    for (let k = 0; k < 3; k++) {
      expect(fuse.impactNED[k]).toBeCloseTo(mPos[k]! + mVel[k]! * fuse.tClosestSec, 9)
    }
    expect(fuse.impactNED[0]).toBeCloseTo(7.5, 9)
  })

  it('reads only position and velocity: a destroyed, oddly-classed view gives the same answer', () => {
    const live = movingTarget([10, 9, ALT_M], [-300, 0, 0])
    const odd: Hittable = { ...live, entityId: 'x', kind: 'GROUND', targetClass: 'SHIP', volume: { shape: 'SPHERE', radiusM: 0 }, isDestroyed: () => true }
    const a = proximityFuse([0, 0, ALT_M], [900, 0, 0], live, DT, 12)
    const b = proximityFuse([0, 0, ALT_M], [900, 0, 0], odd, DT, 12)
    expect(b).toEqual(a)
  })
})
