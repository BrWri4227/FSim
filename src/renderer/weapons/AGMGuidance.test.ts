/**
 * AGM guidance (weapons/AGMGuidance), moved verbatim out of
 * MissileSystem.update. Pins the four transitions of the inline branch:
 * - a live ground target: IR_TRACK, locked, fresh last-known point, and
 *   steering values that are copies of the target's state;
 * - a destroyed target from IR_TRACK: COAST, unlocked, no steering;
 * - a missing target while already coasting: state left untouched;
 * - a live target after COAST: re-acquired in IR_TRACK.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { updateAGMGuidance } from './AGMGuidance'
import { GroundTarget } from '../entities/GroundTarget'
import { FRIGATE } from '../data/groundTargets/catalog'
import type { MissileState, MissileGuidanceMode } from '../types/weapons'
import type { Vec3 } from '../types/common'

/** Only the fields the AGM branch reads or writes. */
function round(guidanceMode: MissileGuidanceMode, locked: boolean): MissileState {
  return {
    targetEntityId: 'ship_1',
    guidanceMode,
    locked,
    lastKnownTargetPos: [1, 2, 3] as Vec3,
    lastKnownTargetVel: [4, 5, 6] as Vec3,
  } as unknown as MissileState
}

function ship(): GroundTarget {
  const gt = new GroundTarget(FRIGATE, new THREE.Scene(), [8000, -2000, 0], 90, 'ship_1')
  gt.update(1)                                          // under way: non-zero velocity
  return gt
}

describe('updateAGMGuidance', () => {
  it('tracks a live target: IR_TRACK, locked, copies of its position and velocity', () => {
    const m = round('INERTIAL', false)
    const gt = ship()

    const out = updateAGMGuidance(m, gt)

    expect(out).not.toBeNull()
    expect(out!.targetPos).toEqual(gt.state.positionNED)
    expect(out!.targetVel).toEqual(gt.state.velocityNED)
    expect(out!.targetPos).not.toBe(gt.state.positionNED)
    expect(out!.targetVel).not.toBe(gt.state.velocityNED)
    expect(m.guidanceMode).toBe('IR_TRACK')
    expect(m.locked).toBe(true)
    expect(m.lastKnownTargetPos).toEqual(gt.state.positionNED)
    expect(m.lastKnownTargetVel).toEqual(gt.state.velocityNED)
    expect(m.lastKnownTargetPos).not.toBe(out!.targetPos)
    expect(m.lastKnownTargetVel).not.toBe(out!.targetVel)
  })

  it('drops to COAST, unlocked, when the target is destroyed', () => {
    const m = round('INERTIAL', false)
    const gt = ship()
    updateAGMGuidance(m, gt)
    const lastPos = [...m.lastKnownTargetPos]
    gt.state.destroyed = true

    expect(updateAGMGuidance(m, gt)).toBeNull()
    expect(m.guidanceMode).toBe('COAST')
    expect(m.locked).toBe(false)
    expect(m.lastKnownTargetPos).toEqual(lastPos)          // coasts onto the last known point
  })

  it('leaves a coasting round untouched when the target is missing', () => {
    // locked: true is not a state the branch produces; it shows nothing is rewritten.
    const m = round('COAST', true)

    expect(updateAGMGuidance(m, undefined)).toBeNull()
    expect(m.guidanceMode).toBe('COAST')
    expect(m.locked).toBe(true)
    expect(m.lastKnownTargetPos).toEqual([1, 2, 3])
    expect(m.lastKnownTargetVel).toEqual([4, 5, 6])
  })

  it('re-acquires a live target after COAST', () => {
    const m = round('COAST', false)
    const gt = ship()

    const out = updateAGMGuidance(m, gt)

    expect(out).not.toBeNull()
    expect(m.guidanceMode).toBe('IR_TRACK')
    expect(m.locked).toBe(true)
    expect(m.lastKnownTargetPos).toEqual(gt.state.positionNED)
  })
})
