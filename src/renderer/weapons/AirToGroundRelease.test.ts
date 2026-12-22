/**
 * Air-to-ground release (weapons/AirToGroundRelease), moved out of
 * PlayerAircraft.fireMissile. Pins the edges of the two inline loops it
 * replaces and the release outcomes:
 * - cone edges (a hair inside and outside 45 and 30 degrees);
 * - the 12 km AGM range edge (inclusive: the old loop skipped only `d2 > max^2`);
 * - destroyed targets skipped, the closest live target wins;
 * - unknown bomb id is NONE, an AGM with no target is REFUSED NO_GROUND_TARGET,
 *   an LGB designates nothing at release (only a live spot steers it, D-12),
 *   a GPS bomb takes its point at release and is refused without one (D-13).
 *
 * The shooter sits at the origin, level and pointing north, so a target at
 * angle theta off the nose has dot = cos(theta).
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { pickGroundTargetInCone, releaseAirToGround } from './AirToGroundRelease'
import type { BombSystem } from './BombSystem'
import type { MissileSystem } from './MissileSystem'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { T90 } from '../data/groundTargets/catalog'
import { F16C } from '../data/aircraft/f16c'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { LAUNCH_REFUSAL } from '../combat/CombatEvents'
import { neutralControls } from '../input/neutralControls'
import type { AircraftState } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { Vec3 } from '../types/common'

const DT = 1 / 60
const WIDE_DOT = 0.7071
const AGM_DOT = 0.866
const HAIR = 1e-6

function shooter(): AircraftState {
  return {
    positionNED: [0, 0, 0],
    velocityNED: [250, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
  } as unknown as AircraftState
}

/** A tank at an exact NED position (the constructor snaps to terrain, so it is set after). */
function tank(id: string, pos: Vec3, vel: Vec3 = [0, 0, 0]): GroundTarget {
  const gt = new GroundTarget(T90, new THREE.Scene(), [...pos] as Vec3, 0, id)
  gt.state.positionNED = [...pos] as Vec3
  gt.state.velocityNED = [...vel] as Vec3
  return gt
}

/** A target `rangeM` away, `thetaRad` right of the nose, level with the shooter. */
function tankOffNose(id: string, rangeM: number, thetaRad: number): GroundTarget {
  return tank(id, [rangeM * Math.cos(thetaRad), rangeM * Math.sin(thetaRad), 0])
}

function store(weaponId: string, category: LoadedStore['category']): LoadedStore {
  return { hardpointId: 'W3', weaponId, category, massKg: 227, dragPenalty: 0.0025, remainingRounds: 1 }
}

function fakes() {
  const drop = vi.fn()
  const launch = vi.fn()
  return {
    drop,
    launch,
    bombs: { drop } as unknown as BombSystem,
    missiles: { launch } as unknown as MissileSystem,
  }
}

describe('pickGroundTargetInCone', () => {
  it.each([
    ['45-degree cone', WIDE_DOT],
    ['30-degree AGM cone', AGM_DOT],
  ])('keeps a target a hair inside the %s and skips one a hair outside', (_name, minDot) => {
    const edge = Math.acos(minDot)
    const inside = tankOffNose('inside', 5000, edge - HAIR)
    const outside = tankOffNose('outside', 5000, edge + HAIR)
    expect(pickGroundTargetInCone(shooter(), [inside], minDot, Infinity)).toBe(inside)
    expect(pickGroundTargetInCone(shooter(), [outside], minDot, Infinity)).toBeNull()
  })

  it('keeps a target at exactly the range limit and skips one just past it', () => {
    const atLimit = tank('at', [12000, 0, 0])
    const past = tank('past', [12000.01, 0, 0])
    expect(pickGroundTargetInCone(shooter(), [atLimit], AGM_DOT, 12000)).toBe(atLimit)
    expect(pickGroundTargetInCone(shooter(), [past], AGM_DOT, 12000)).toBeNull()
  })

  it('ignores range when the limit is infinite', () => {
    const far = tank('far', [500_000, 0, 0])
    expect(pickGroundTargetInCone(shooter(), [far], WIDE_DOT, Infinity)).toBe(far)
  })

  it('skips destroyed targets and picks the closest live one', () => {
    const closestDead = tank('dead', [1000, 0, 0])
    closestDead.state.destroyed = true
    const near = tank('near', [3000, 100, 0])
    const far = tank('far', [6000, 0, 0])
    expect(pickGroundTargetInCone(shooter(), [far, closestDead, near], AGM_DOT, 12000)).toBe(near)
  })

  it('returns null with no targets', () => {
    expect(pickGroundTargetInCone(shooter(), [], AGM_DOT, 12000)).toBeNull()
  })
})

describe('releaseAirToGround', () => {
  it('an unknown bomb id does nothing (NONE)', () => {
    const f = fakes()
    const s = store('mk999', 'BOMB')
    const out = releaseAirToGround({ store: s, state: shooter(), groundTargets: [], ...f, shooterId: 'player' })
    expect(out).toEqual({ kind: 'NONE' })
    expect(f.drop).not.toHaveBeenCalled()
    expect(s.remainingRounds).toBe(1)
  })

  it('a dumb bomb drops undesignated and is RELEASED; the store is left to the caller', () => {
    const f = fakes()
    const s = store('mk82', 'BOMB')
    const state = shooter()
    const hp: Vec3 = [-1.46, 1.95, 0.58]
    const out = releaseAirToGround({
      store: s, state, hardpointBodyM: hp, groundTargets: [tank('t', [2000, 0, 0])], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'RELEASED' })
    expect(f.drop).toHaveBeenCalledTimes(1)
    const [spec, pos, vel, quat, hpArg, designated] = f.drop.mock.calls[0]!
    expect(spec.id).toBe('mk82')
    expect(pos).toBe(state.positionNED)
    expect(vel).toBe(state.velocityNED)
    expect(quat).toBe(state.attitudeQuat)
    expect(hpArg).toBe(hp)
    expect(designated).toBeNull()
    expect(s.remainingRounds).toBe(1)
  })

  it('an LGB designates nothing at release, even with a target dead ahead', () => {
    const f = fakes()
    const out = releaseAirToGround({
      store: store('gbu12', 'LGB'), state: shooter(), groundTargets: [tank('t', [4000, 500, 0])], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'RELEASED' })
    expect(f.drop.mock.calls[0]![5]).toBeNull()
  })

  it('an LGB takes no aim point either: only a live spot steers it', () => {
    const f = fakes()
    const out = releaseAirToGround({
      store: store('gbu12', 'LGB'), state: shooter(), groundTargets: [], ...f, shooterId: 'player',
      aimPointNED: [4000, 0, 0],
    })
    expect(out).toEqual({ kind: 'RELEASED' })
    expect(f.drop.mock.calls[0]![5]).toBeNull()
  })

  it('a GPS bomb drops on a copy of the aim point it is given', () => {
    const f = fakes()
    const aim: Vec3 = [4000, 500, 0]
    const out = releaseAirToGround({
      store: store('gbu38', 'BOMB'), state: shooter(), groundTargets: [], ...f, shooterId: 'player', aimPointNED: aim,
    })
    expect(out).toEqual({ kind: 'RELEASED' })
    const designated = f.drop.mock.calls[0]![5] as Vec3
    expect(designated).toEqual(aim)
    expect(designated).not.toBe(aim)
  })

  it('a GPS bomb with no aim point is REFUSED NO_TARGET_POINT, whatever is ahead', () => {
    const f = fakes()
    const out = releaseAirToGround({
      store: store('gbu38', 'BOMB'), state: shooter(), groundTargets: [tank('t', [2000, 0, 0])], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'REFUSED', reason: 'NO_TARGET_POINT' })
    expect(f.drop).not.toHaveBeenCalled()
  })

  it('a free-fall bomb never takes an aim point', () => {
    const f = fakes()
    releaseAirToGround({
      store: store('mk82', 'BOMB'), state: shooter(), groundTargets: [], ...f, shooterId: 'player', aimPointNED: [4000, 0, 0],
    })
    expect(f.drop.mock.calls[0]![5]).toBeNull()
  })

  it('an AGM with no target is REFUSED with NO_GROUND_TARGET and launches nothing', () => {
    const f = fakes()
    const out = releaseAirToGround({
      store: store('agm65', 'AGM_MISSILE'), state: shooter(), groundTargets: [], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'REFUSED', reason: LAUNCH_REFUSAL.NO_GROUND_TARGET })
    expect(f.launch).not.toHaveBeenCalled()
  })

  it('an AGM refuses a target outside its 30-degree cone or beyond 12 km', () => {
    const f = fakes()
    const wide = tankOffNose('wide', 5000, Math.acos(AGM_DOT) + 0.01)
    const far = tank('far', [12000.01, 0, 0])
    const out = releaseAirToGround({
      store: store('agm65', 'AGM_MISSILE'), state: shooter(), groundTargets: [wide, far], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'REFUSED', reason: LAUNCH_REFUSAL.NO_GROUND_TARGET })
    expect(f.launch).not.toHaveBeenCalled()
  })

  it('an AGM launches at the target with copies of its position and velocity', () => {
    const f = fakes()
    const state = shooter()
    const target = tank('tank_1', [8000, 300, 0], [5, 1, 0])
    const hp: Vec3 = [-2.25, 3.7, 0.52]
    const out = releaseAirToGround({
      store: store('agm65', 'AGM_MISSILE'), state, hardpointBodyM: hp, groundTargets: [target], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'RELEASED' })
    expect(f.launch).toHaveBeenCalledTimes(1)
    const [weaponId, st, targetId, shooterId, pos, vel, hpArg] = f.launch.mock.calls[0]!
    expect([weaponId, st, targetId, shooterId, hpArg]).toEqual(['agm65', state, 'tank_1', 'player', hp])
    expect(pos).toEqual(target.state.positionNED)
    expect(pos).not.toBe(target.state.positionNED)
    expect(vel).toEqual(target.state.velocityNED)
    expect(vel).not.toBe(target.state.velocityNED)
  })

  it('an air-to-air store is not an air-to-ground release (NONE)', () => {
    const f = fakes()
    const out = releaseAirToGround({
      store: store('aim9x', 'IR_MISSILE'), state: shooter(), groundTargets: [], ...f, shooterId: 'player',
    })
    expect(out).toEqual({ kind: 'NONE' })
    expect(f.drop).not.toHaveBeenCalled()
    expect(f.launch).not.toHaveBeenCalled()
  })
})

describe('PlayerAircraft trigger pull through the air-to-ground path', () => {
  function groundJet(weaponId: string, category: LoadedStore['category']): PlayerAircraft {
    const agm = MISSILE_SPECS[weaponId]
    const stores: LoadedStore[] = [{
      hardpointId: 'W3',
      weaponId,
      category,
      massKg: agm?.massKg ?? 227,
      dragPenalty: agm ? getStoreDragPenalty(agm) : 0.0025,
      remainingRounds: 1,
    }]
    const jet = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
    jet.state.loadedStores = stores
    jet.state.positionNED = [0, 0, -5000]
    jet.state.velocityNED = [250, 0, 0]
    jet.state.attitudeQuat = [1, 0, 0, 0]
    jet.cycleWeapon()   // gun first; step to the ground store
    return jet
  }

  const pull = (jet: PlayerAircraft, targets: GroundTarget[]) =>
    jet.update(DT, neutralControls({ throttle: 0.8, fireMissile: true }), [], undefined, targets)

  it('a Mk-82 release drops one bomb and spends the store', () => {
    const jet = groundJet('mk82', 'BOMB')
    pull(jet, [])
    expect(jet.bombs.getBombs()).toHaveLength(1)
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(0)
    expect(jet.weaponInhibitRemainSec).toBe(0)
  })

  it('a GBU-12 with a tank ahead and no spot falls like an unguided bomb', () => {
    const jet = groundJet('gbu12', 'LGB')
    pull(jet, [tank('tank_1', [4000, 600, 0])])
    const bomb = jet.bombs.getBombs()[0]!
    const east = bomb.velocityNED[1]
    for (let i = 0; i < 120; i++) jet.bombs.update(DT, [])
    expect(bomb.velocityNED[1]).toBeCloseTo(east, 0)
  })

  it('a GBU-12 with a pod designation arms CCRP instead of dropping', () => {
    const jet = groundJet('gbu12', 'LGB')
    jet.targetingPod.toggle()
    jet.targetingPod.lockEntity('tank_1', [tank('tank_1', [12000, 0, 0])])
    pull(jet, [tank('tank_1', [12000, 0, 0])])
    expect(jet.ccrpPending).not.toBeNull()
    expect(jet.bombs.getBombs()).toHaveLength(0)
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(1)
  })

  it('a GBU-38 with no pod designation or 9-line is refused and kept', () => {
    const jet = groundJet('gbu38', 'BOMB')
    pull(jet, [tank('tank_1', [4000, 0, 0])])
    expect(jet.bombs.getBombs()).toHaveLength(0)
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(1)
    expect(jet.weaponInhibitRemainSec).toBe(1.6)
  })

  it('an AGM with a target in its cone launches and spends the store', () => {
    const jet = groundJet('agm65', 'AGM_MISSILE')
    // 5 km up, 9.5 km out: 27.8 degrees below the nose and 10.7 km away.
    pull(jet, [tank('tank_1', [9500, 0, 0])])
    expect(jet.missiles.getMissiles().map(m => m.targetEntityId)).toEqual(['tank_1'])
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(0)
    expect(jet.weaponInhibitRemainSec).toBe(0)
  })

  it('an AGM with no target keeps the store and sets the 1.6 s NO LOCK timer', () => {
    const jet = groundJet('agm65', 'AGM_MISSILE')
    pull(jet, [])
    expect(jet.missiles.getMissiles()).toHaveLength(0)
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(1)
    expect(jet.weaponInhibitRemainSec).toBe(1.6)
  })
})
