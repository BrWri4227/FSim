import { describe, expect, it } from 'vitest'
import { TargetingPod } from './TargetingPod'
import type { GroundTarget } from '../entities/GroundTarget'

const level: [number, number, number, number] = [1, 0, 0, 0]

function gt(id: string, n: number, e: number): GroundTarget {
  return { entityId: id, state: { positionNED: [n, e, 0], destroyed: false } } as unknown as GroundTarget
}

function activePod(): TargetingPod {
  const pod = new TargetingPod()
  pod.toggle()
  return pod
}

describe('TargetingPod', () => {
  const own: [number, number, number] = [0, 0, -3000]
  const targets = [gt('far', 9000, 0), gt('near', 4000, 0), gt('mid', 6000, 0)]

  it('cycles nearest-first and wraps, instead of re-picking the locked target', () => {
    const pod = activePod()
    expect(pod.cycleTarget(own, targets)?.entityId).toBe('near')
    expect(pod.cycleTarget(own, targets)?.entityId).toBe('mid')
    expect(pod.cycleTarget(own, targets)?.entityId).toBe('far')
    expect(pod.cycleTarget(own, targets)?.entityId).toBe('near')
  })

  it('skips destroyed targets when cycling', () => {
    const pod = activePod()
    const dead = gt('dead', 1000, 0)
    ;(dead.state as { destroyed: boolean }).destroyed = true
    expect(pod.cycleTarget(own, [dead, ...targets])?.entityId).toBe('near')
  })

  it('locks a specific entity and refuses a missing one', () => {
    const pod = activePod()
    expect(pod.lockEntity('mid', targets)).toBe(true)
    expect(pod.state.lockedEntityId).toBe('mid')
    expect(pod.lockEntity('ghost', targets)).toBe(false)
    expect(pod.state.lockedEntityId).toBe('mid')
  })

  it('keeps tracking a locked target in the body frame as the aircraft yaws', () => {
    const pod = activePod()
    const t = [gt('t', 5000, 0)]
    pod.lockEntity('t', t)
    pod.update(own, level, t)
    expect(pod.state.gimbalAzDeg).toBeCloseTo(0, 3)
    // Yaw the jet 90° right: the target (due north) is now 90° to the left.
    const h = Math.SQRT1_2
    pod.update(own, [h, 0, 0, h], t)
    expect(pod.state.gimbalAzDeg).toBeCloseTo(-90, 3)
    expect(pod.state.lockedEntityId).toBe('t')
  })
})

describe('TargetingPod.lookPointNED', () => {
  it('is null while off, the locked target when locked, else down the gimbal', () => {
    const pod = new TargetingPod()
    const own: [number, number, number] = [0, 0, -3000]
    const t = [gt('t', 5000, 200)]
    expect(pod.lookPointNED(own, level, t)).toBeNull()
    pod.toggle()
    pod.state.gimbalAzDeg = 0
    pod.state.gimbalElDeg = 0
    const ahead = pod.lookPointNED(own, level, t)!
    expect(ahead[0]).toBeGreaterThan(4000)
    expect(Math.abs(ahead[1])).toBeLessThan(1)
    pod.lockEntity('t', t)
    expect(pod.lookPointNED(own, level, t)).toEqual([5000, 200, 0])
  })
})
