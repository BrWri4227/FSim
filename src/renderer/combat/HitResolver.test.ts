/**
 * Parity and edge tests for the pure hit resolver.
 *
 * Gun half (plan 01-04): sweepRound must reproduce the old GunSystem test
 * exactly — the distance from the target's centre to the round's segment,
 * compared with a strict `<` against the 5 m air sphere, with the target
 * sampled at one instant. The old helper `segmentPointDistance` is the oracle.
 *
 * Every test builds its own scene, gun and targets; nothing is shared.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { sweepRound } from './HitResolver'
import { DEFAULT_AIR_HIT_VOLUME, type HitVolume } from './HitVolume'
import type { Hittable } from './Hittable'
import type { CombatEventDraft } from './CombatEvents'
import { segmentPointDistance } from '../utils/MathUtils'
import { GunSystem } from '../weapons/GunSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { M61A1 } from '../data/weapons/m61a1'
import type { Vec3 } from '../types/common'
import type { GunRoundState } from '../types/weapons'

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
