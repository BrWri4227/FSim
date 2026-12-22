import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { TargetingPod, bodyVecFromGimbal } from './TargetingPod'
import { drawFLIRPage } from '../cockpit/MFDPages/FLIRPage'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { A10C } from '../data/aircraft/a10c'
import { neutralControls } from '../input/neutralControls'
import { quatRotateVec } from '../utils/MathUtils'
import type { ControlInputs } from '../types/aircraft'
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

/** Angle between two NED directions, degrees. */
function angleDeg(a: readonly number[], b: readonly number[]): number {
  const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
  return Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b))))) * 180 / Math.PI
}

type Quat = [number, number, number, number]
/** World direction the pod's gimbal points in. */
function losNED(pod: TargetingPod, attitude: Quat = level): [number, number, number] {
  return quatRotateVec(attitude, bodyVecFromGimbal(pod.state.gimbalAzDeg, pod.state.gimbalElDeg))
}
/** Compass bearing and depression of a NED direction, degrees. */
const bearingOf = (d: readonly number[]) => Math.atan2(d[1]!, d[0]!) * 180 / Math.PI
const depressionOf = (d: readonly number[]) => Math.atan2(d[2]!, Math.hypot(d[0]!, d[1]!)) * 180 / Math.PI

const banked: Quat = [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8), 0, 0] // 45 degrees right wing down
const yawed: Quat = [Math.cos(Math.PI / 18), 0, 0, Math.sin(Math.PI / 18)] // nose 20 degrees right

const ownship: [number, number, number] = [0, 0, -3000]

describe('TargetingPod zoom, recenter and control mode (D-02, D-18)', () => {
  it('steps one fixed zoom level at a time and stops at either end', () => {
    const pod = activePod()
    expect(pod.fovDeg).toBe(12)
    pod.zoom(1)
    expect(pod.fovDeg).toBe(6)
    pod.zoom(1)
    pod.zoom(1)
    pod.zoom(1)
    expect(pod.fovDeg).toBe(1.5)
    pod.zoom(-1)
    expect(pod.fovDeg).toBe(3)
    pod.zoom(-9)
    expect(pod.fovDeg).toBe(12)
  })

  it('recenters to boresight and keeps the zoom', () => {
    const pod = activePod()
    pod.zoom(2)
    pod.slewBy(25, 10, level)
    pod.recenter()
    expect(pod.state.gimbalAzDeg).toBe(0)
    expect(pod.state.gimbalElDeg).toBe(0)
    expect(pod.fovDeg).toBe(3)
  })

  it('only enters control mode while powered, and leaves it at power off', () => {
    const pod = new TargetingPod()
    expect(pod.setControlMode(true)).toBe(false)
    expect(pod.state.controlMode).toBe(false)
    pod.toggle()
    expect(pod.setControlMode(true)).toBe(true)
    expect(pod.state.controlMode).toBe(true)
    pod.toggle()
    expect(pod.state.controlMode).toBe(false)
  })

  it('pans in proportion to deflection and field of view, and stops at once', () => {
    const moved = (dx: number, zoom: number): number => {
      const pod = activePod()
      pod.zoom(zoom)
      const before = losNED(pod)
      pod.slew(dx, 0, 0.5, level)
      return angleDeg(before, losNED(pod))
    }
    expect(moved(1, 0)).toBeCloseTo(6, 1)   // one 12 degree field per second
    expect(moved(0.5, 0)).toBeCloseTo(3, 1)
    expect(moved(1, 2)).toBeCloseTo(1.5, 1) // 3 degree field

    const pod = activePod()
    pod.slew(1, 0, 0.5, level)
    const held = losNED(pod)
    pod.slew(0, 0, 0.5, level)
    pod.update(ownship, level, [])
    expect(angleDeg(held, losNED(pod))).toBeLessThan(0.01)
  })

  it('looks right and down in the picture whatever the bank', () => {
    for (const attitude of [level, banked]) {
      const pod = activePod()
      pod.slewBy(0.001, 0, attitude) // take the line of sight in the world
      const start = losNED(pod, attitude)
      pod.slewBy(5, 0, attitude)
      const right = losNED(pod, attitude)
      expect(bearingOf(right)).toBeGreaterThan(bearingOf(start) + 3)
      expect(depressionOf(right)).toBeCloseTo(depressionOf(start), 0)
      pod.slewBy(0, 5, attitude)
      expect(depressionOf(losNED(pod, attitude))).toBeGreaterThan(depressionOf(right) + 4)
    }
  })

  it('is body-fixed until slewed, then holds the line of sight in the world', () => {
    const fixed = activePod()
    fixed.update(ownship, yawed, [])
    expect(fixed.state.gimbalAzDeg).toBe(0)

    const pod = activePod()
    pod.slewBy(10, 0, level)
    const before = losNED(pod)
    pod.update(ownship, yawed, [])
    expect(angleDeg(before, losNED(pod, yawed))).toBeLessThan(0.01)
    expect(pod.state.gimbalAzDeg).toBeLessThan(0)
  })
})

/** A 2D context that records each text drawn with its colour, and each filled box. */
function recorder() {
  const texts: { text: string; fill: string; x: number; y: number }[] = []
  const boxes: { fill: string; x: number; y: number; w: number; h: number }[] = []
  const gradient = { addColorStop: () => {} }
  const ctx: Record<string, unknown> = {
    fillStyle: '', strokeStyle: '',
    measureText: (t: string) => ({ width: t.length * 6 }),
    createLinearGradient: () => gradient,
    fillText: (text: string, x: number, y: number) => { texts.push({ text, fill: String(ctx['fillStyle']), x, y }) },
    fillRect: (x: number, y: number, w: number, h: number) => { boxes.push({ fill: String(ctx['fillStyle']), x, y, w, h }) },
  }
  for (const m of ['beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'arc', 'strokeRect', 'drawImage', 'save', 'restore', 'closePath']) ctx[m] = () => {}
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, boxes }
}

const IMAGE = { canvas: {} as HTMLCanvasElement, fovDeg: 6 }

describe('pod picture labels', () => {
  const draw = (pod: TargetingPod) => {
    const r = recorder()
    drawFLIRPage(r.ctx, 256, 242, pod.state, ownship, [], level, IMAGE)
    return r
  }

  it('keeps view name and zoom level together, white on a dark backing, upper left', () => {
    const pod = activePod()
    pod.zoom(1)
    const { texts, boxes } = draw(pod)
    const label = texts.find(t => t.text.startsWith('FLIR WHOT'))!
    expect(label.text).toBe('FLIR WHOT  2X')
    expect(label.fill).toBe('#ffffff')
    expect(label.x).toBeLessThan(20)
    expect(label.y).toBeLessThan(20)
    const backing = boxes.find(b => b.fill.startsWith('rgba(0, 0, 0'))!
    expect(backing.x).toBeLessThanOrEqual(label.x)
    expect(backing.w).toBeGreaterThanOrEqual(label.text.length * 6)
    expect(backing.w).toBeLessThan(label.text.length * 6 + 20)
  })

  it('hides the control hints until Help, and hides them again on the next tap', () => {
    const pod = activePod()
    const hinted = () => draw(pod).texts.some(t => t.text.includes('RECENTER'))
    expect(hinted()).toBe(false)
    pod.toggleHelp()
    expect(hinted()).toBe(true)
    pod.toggleHelp()
    expect(hinted()).toBe(false)
  })
})

describe('pod controls through the player aircraft', () => {
  const hog = () => new PlayerAircraft(A10C, [], new THREE.Scene(), true, false)
  const step = (a: PlayerAircraft, over: Partial<ControlInputs>) => a.update(1 / 60, neutralControls(over), [])

  it('toggles control mode, zooms, slews and recenters from control frames', () => {
    const a = hog()
    step(a, { tgpToggle: true })
    step(a, { podControlToggle: true })
    expect(a.targetingPod.state.controlMode).toBe(true)
    step(a, { podZoomStep: 1 })
    expect(a.targetingPod.fovDeg).toBe(6)
    for (let i = 0; i < 30; i++) step(a, { podSlewX: 1 })
    expect(a.targetingPod.state.gimbalAzDeg).toBeGreaterThan(2)
    step(a, { podRecenter: true })
    expect(a.targetingPod.state.gimbalAzDeg).toBeCloseTo(0, 6)
    step(a, { podHelpToggle: true })
    expect(a.targetingPod.state.helpVisible).toBe(true)
    step(a, { podControlToggle: true })
    expect(a.targetingPod.state.controlMode).toBe(false)
  })

  it('ignores slew outside control mode and says why the mode will not engage with the pod off', () => {
    const a = hog()
    step(a, { podControlToggle: true })
    expect(a.targetingPod.takeCaption()).toContain('TGP OFF')
    step(a, { tgpToggle: true })
    const az = a.targetingPod.state.gimbalAzDeg
    step(a, { podSlewX: 1 })
    expect(a.targetingPod.state.gimbalAzDeg).toBe(az)
  })
})
