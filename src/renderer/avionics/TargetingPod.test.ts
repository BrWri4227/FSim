import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { TargetingPod, bodyVecFromGimbal } from './TargetingPod'
import { drawFLIRPage } from '../cockpit/MFDPages/FLIRPage'
import { podView } from '../scene/PodCamera'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { A10C } from '../data/aircraft/a10c'
import { stationStore } from '../data/weapons/stationLoadout'
import { neutralControls } from '../input/neutralControls'
import { quatRotateVec } from '../utils/MathUtils'
import type { ControlInputs } from '../types/aircraft'
import type { GroundTarget } from '../entities/GroundTarget'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { Marks } from '../battlefield/Marks'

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
  const hog = () => new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], new THREE.Scene(), true, false)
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

type Team = 'RED' | 'BLUE'
function vehicle(id: string, n: number, e: number, team: Team = 'RED') {
  return { entityId: id, team, state: { positionNED: [n, e, 0] as [number, number, number], destroyed: false } }
}
type Vehicle = ReturnType<typeof vehicle>

describe('lock, snap and masking (D-01, D-03, D-04)', () => {
  const at: [number, number, number] = [0, 0, -1000]
  const flat = () => 0
  /** A wall of terrain 1 km north of the origin, east of `fromEast`. */
  const ridge = (fromEast = -1e9) => (p: [number, number, number]) =>
    p[0] > 900 && p[0] < 1100 && p[1] > fromEast ? 900 : 0
  const sight = (targets: Vehicle[], over: object = {}) => ({
    ownNED: at, attitude: level, targets: targets as unknown as GroundTarget[], heightAt: flat, ...over,
  })
  const run = (pod: TargetingPod, targets: Vehicle[], over: object = {}) => {
    const s = sight(targets, over)
    pod.update(s.ownNED, s.attitude, s.targets, { heightAt: s.heightAt, ...over })
  }
  /** Aim the gimbal from `at` at a ground point, wings level and heading north. */
  const lookAt = (pod: TargetingPod, n: number, e: number) => {
    pod.state.gimbalAzDeg = Math.atan2(e, n) * 180 / Math.PI
    pod.state.gimbalElDeg = Math.atan2(1000, Math.hypot(n, e)) * 180 / Math.PI
  }

  it('locks the ground point under the crosshair when no vehicle is there', () => {
    const pod = activePod()
    lookAt(pod, 2000, 0)
    pod.toggleLock(sight([vehicle('far', 2000, 600)]))
    expect(pod.state.track?.kind).toBe('POINT')
    expect(pod.state.track!.pointNED[0]).toBeCloseTo(2000, -1)
    expect(pod.state.track!.pointNED[1]).toBeCloseTo(0, -1)
    expect(pod.state.designatedNED).toEqual(pod.state.track!.pointNED)
    expect(pod.state.lockedEntityId).toBeNull()
    expect(pod.state.tracking).toBe(true)
  })

  it('locks the vehicle under the crosshair, and releases it on the next press', () => {
    const pod = activePod()
    const targets = [vehicle('truck', 2000, 0)]
    lookAt(pod, 2000, 0)
    pod.toggleLock(sight(targets))
    expect(pod.state.track?.kind).toBe('VEHICLE')
    expect(pod.state.lockedEntityId).toBe('truck')
    pod.toggleLock(sight(targets))
    expect(pod.state.track).toBeNull()
    expect(pod.state.designatedNED).toBeNull()
  })

  it('cannot lock a vehicle behind a ridge: the ridge itself is what is under the crosshair', () => {
    const pod = activePod()
    lookAt(pod, 2000, 0)
    pod.toggleLock(sight([vehicle('hidden', 2000, 0)], { heightAt: ridge() }))
    expect(pod.state.lockedEntityId).toBeNull()
    expect(pod.state.track?.kind).toBe('POINT')
    expect(pod.state.track!.pointNED[0]).toBeLessThan(1100)
  })

  it('says so when there is no ground under the crosshair', () => {
    const pod = activePod()
    pod.state.gimbalElDeg = -5
    pod.toggleLock(sight([]))
    expect(pod.state.track).toBeNull()
    expect(pod.takeCaption()).toBe('NO GROUND UNDER CROSSHAIR')
  })

  it('follows a moving vehicle, holds the last seen point while masked, and resumes', () => {
    const pod = activePod()
    const truck = vehicle('truck', 2000, 0)
    lookAt(pod, 2000, 0)
    pod.toggleLock(sight([truck]))
    truck.state.positionNED = [2000, 100, 0]
    run(pod, [truck])
    expect(pod.state.track!.pointNED[1]).toBe(100)

    truck.state.positionNED = [2000, 300, 0]
    run(pod, [truck], { heightAt: ridge() })
    expect(pod.state.masked).toBe(true)
    expect(pod.state.maskReason).toBe('TERRAIN')
    expect(pod.state.tracking).toBe(false)
    expect(pod.state.track!.pointNED[1]).toBe(100)
    expect(pod.state.designatedNED![1]).toBe(100)
    expect(pod.state.gimbalAzDeg).toBeCloseTo(Math.atan2(100, 2000) * 180 / Math.PI, 3)
    expect(pod.lookPointNED(at, level, [truck as unknown as GroundTarget])).toEqual([2000, 100, 0])
    const view = podView(at, level, pod, [truck as unknown as GroundTarget])
    expect(Math.atan2(view.dirNED[1], view.dirNED[0])).toBeCloseTo(Math.atan2(100, 2000), 3)

    run(pod, [truck])
    expect(pod.state.masked).toBe(false)
    expect(pod.state.tracking).toBe(true)
    expect(pod.state.track!.pointNED[1]).toBe(300)
  })

  it('masks through the jet itself, from where the pod hangs, and past the gimbal limits', () => {
    const a10 = new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], new THREE.Scene(), true, false)
    const mount = a10.podMount
    const low: [number, number, number] = [0, 0, -100]
    const bank = (deg: number): Quat => [Math.cos(deg * Math.PI / 360), Math.sin(deg * Math.PI / 360), 0, 0]
    const pod = activePod()
    pod.state.gimbalAzDeg = -90
    pod.state.gimbalElDeg = Math.atan2(100, 2000) * 180 / Math.PI
    pod.toggleLock(sight([], { ownNED: low, mount }))
    run(pod, [], { ownNED: low, mount })
    expect(pod.state.masked).toBe(false)
    // Left wing down: the point on the left is now behind the right gear pod.
    run(pod, [], { ownNED: low, mount, attitude: bank(-8) })
    expect(pod.state.maskReason).toBe('BODY')
    run(pod, [], { ownNED: low, mount })
    expect(pod.state.masked).toBe(false)
    run(pod, [], { ownNED: low, mount, attitude: bank(-40) })
    expect(pod.state.maskReason).toBe('GIMBAL')
  })

  it('snaps to the 9-line point, then visible hostiles nearest first, and round again', () => {
    const pod = activePod()
    const targets = [
      vehicle('far', 6000, 0), vehicle('friend', 1500, 0, 'BLUE'), vehicle('near', 3000, 0),
      vehicle('hidden', 2000, 1500),
    ]
    const dead = vehicle('dead', 2500, 0)
    dead.state.destroyed = true
    const s = sight([...targets, dead], { heightAt: ridge(500), cueNED: [4000, -500, 0] })
    pod.snap(s)
    expect(pod.state.track).toMatchObject({ kind: 'POINT', pointNED: [4000, -500, 0] })
    pod.snap(s)
    expect(pod.state.lockedEntityId).toBe('near')
    pod.snap(s)
    expect(pod.state.lockedEntityId).toBe('far')
    pod.snap(s)
    expect(pod.state.track?.kind).toBe('POINT')
  })

  it('never snaps to anything it cannot see', () => {
    const pod = activePod()
    pod.snap(sight([vehicle('hidden', 2000, 0), vehicle('friend', 500, 0, 'BLUE')], {
      heightAt: ridge(), cueNED: [3000, 0, 0],
    }))
    expect(pod.state.track).toBeNull()
    expect(pod.takeCaption()).toBe('NO VISIBLE TARGET')
  })

  it('snaps to the 9-line point from the player aircraft controls', () => {
    const a = new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], new THREE.Scene(), true, false)
    const [n, e] = a.state.positionNED
    a.podCueNED = [n + 3000, e, -getTerrainHeightAtNED([n + 3000, e, 0])]
    a.update(1 / 60, neutralControls({ tgpToggle: true }), [])
    a.update(1 / 60, neutralControls({ tgpSnap: true }), [])
    expect(a.targetingPod.state.track?.pointNED).toEqual(a.podCueNED)
  })

  it('draws no targets of its own when there is no camera picture', () => {
    const pod = activePod()
    const targets = [vehicle('t', 2000, 0)]
    lookAt(pod, 2000, 0)
    const r = recorder()
    let arcs = 0
    ;(r.ctx as unknown as { arc: () => void }).arc = () => { arcs++ }
    drawFLIRPage(r.ctx, 256, 242, pod.state, at, targets as unknown as GroundTarget[], level)
    expect(arcs).toBe(0)
  })

  it('labels a point track and a masked view', () => {
    const pod = activePod()
    lookAt(pod, 2000, 0)
    const words = () => {
      const r = recorder()
      drawFLIRPage(r.ctx, 256, 242, pod.state, at, [], level, IMAGE)
      return r.texts.map(t => t.text)
    }
    pod.toggleLock(sight([]))
    expect(words()).toContain('POINT')
    expect(words()).not.toContain('MASKED')
    run(pod, [], { heightAt: ridge() })
    expect(words()).toContain('MASKED')
  })
})

describe('the laser (D-09, D-10, D-11)', () => {
  type Spot = [number, number, number]
  /** Looking straight down on `spot` from 1000 m above it, on this code. */
  const above = (spot: readonly number[], code = 1688) => ({
    code, positionNED: [spot[0]!, spot[1]!, spot[2]! - 1000] as Spot, axisNED: [0, 0, 1] as Spot,
    halfFovDeg: 5, maxRangeM: 5000,
  })

  /** An A-10 with its pod on, and a ground point ahead for the snap key. */
  function hog() {
    const a = new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], new THREE.Scene(), true, false)
    const [n, e] = a.state.positionNED
    const cue: Spot = [n + 3000, e, -getTerrainHeightAtNED([n + 3000, e, 0])]
    a.podCueNED = cue
    const step = (over: Partial<ControlInputs> = {}, targets: GroundTarget[] = []) =>
      a.update(1 / 60, neutralControls(over), [], undefined, targets)
    step({ tgpToggle: true })
    return { a, cue, step, pod: a.targetingPod }
  }
  /** Laser on and holding the point ahead. */
  function lasing() {
    const h = hog()
    h.step({ tgpSnap: true })
    h.step({ laserToggle: true })
    return h
  }
  const spot = (a: PlayerAircraft, at: readonly number[], code = 1688) => a.marks.visibleLaser(above(at, code))

  it('switches on and off from the laser key, and says so', () => {
    const { pod, step } = hog()
    step({ laserToggle: true })
    expect(pod.state.laserOn).toBe(true)
    expect(pod.takeCaption()).toBe('LASER ON · 1688')
    step({ laserToggle: true })
    expect(pod.state.laserOn).toBe(false)
    expect(pod.takeCaption()).toBe('LASER OFF')
  })

  it('will not switch on with the pod off', () => {
    const { pod, step } = hog()
    step({ tgpToggle: true })
    step({ laserToggle: true })
    expect(pod.state.laserOn).toBe(false)
    expect(pod.takeCaption()).toContain('TGP OFF')
  })

  it('puts a spot on the tracked point only while switched on', () => {
    const { a, cue, step } = hog()
    step({ tgpSnap: true })
    expect(spot(a, cue)).toBeNull()
    step({ laserToggle: true })
    expect(spot(a, cue)).toMatchObject({ sourceId: 'pod', code: 1688, positionNED: cue })
    step({ laserToggle: true })
    expect(spot(a, cue)).toBeNull()
  })

  it('marks nothing with no track', () => {
    const { a, cue, step, pod } = hog()
    step({ laserToggle: true })
    expect(pod.state.laserOn).toBe(true)
    expect(spot(a, cue)).toBeNull()
  })

  it('withdraws the spot when the track is let go, and lases the next one', () => {
    const { a, cue, step } = lasing()
    step({ tgpUnlock: true })
    expect(spot(a, cue)).toBeNull()
    step({ tgpSnap: true })
    expect(spot(a, cue)).not.toBeNull()
  })

  it('stops while the track is masked, and drops a destroyed vehicle', () => {
    const { a, step, pod, cue } = hog()
    const truck = gt('truck', cue[0], cue[1])
    truck.state.positionNED = [...cue]
    pod.lockEntity('truck', [truck])
    step({ laserToggle: true }, [truck])
    expect(spot(a, cue)).not.toBeNull()
    // Far behind the jet: past the gimbal stops.
    truck.state.positionNED = [cue[0] - 9000, cue[1], cue[2]]
    step({}, [truck])
    expect(pod.state.masked).toBe(true)
    expect(spot(a, cue)).toBeNull()
    truck.state.positionNED = [...cue]
    step({}, [truck])
    expect(spot(a, cue)).not.toBeNull()
    truck.state.destroyed = true
    step({}, [truck])
    expect(spot(a, cue)).toBeNull()
  })

  it('has the spot out before the weapons look for it in the same tick', () => {
    const { a, cue, step } = hog()
    step({ tgpSnap: true })
    let seen: unknown = 'bombs not updated'
    const update = vi.spyOn(a.bombs, 'update').mockImplementation(() => { seen = spot(a, cue) })
    step({ laserToggle: true })
    expect(update).toHaveBeenCalled()
    expect(seen).toMatchObject({ sourceId: 'pod' })
  })

  it('lases with the switch off while a falling bomb asks for it, on a track only', () => {
    const { a, cue, step, pod } = hog()
    // The jet reads the request from its falling bombs each tick.
    vi.spyOn(a.bombs, 'needsLaser').mockReturnValue(true)
    step()
    expect(pod.state.autoLase).toBe(true)
    expect(spot(a, cue)).toBeNull()
    step({ tgpSnap: true })
    expect(spot(a, cue)).not.toBeNull()
    expect(pod.state.laserOn).toBe(false)
  })

  it.each([
    ['pod off', (a: PlayerAircraft) => a.update(1 / 60, neutralControls({ tgpToggle: true }), [])],
    ['ejection', (a: PlayerAircraft) => a.eject(true)],
    ['reset', (a: PlayerAircraft) => a.resetPosition()],
    ['respawn', (a: PlayerAircraft) => a.respawn()],
    ['disposal', (a: PlayerAircraft) => a.dispose()],
  ])('switches off and withdraws the spot on %s', (_name, end) => {
    const { a, cue, pod } = lasing()
    expect(spot(a, cue)).not.toBeNull()
    end(a)
    expect(spot(a, cue)).toBeNull()
    expect(pod.state.laserOn).toBe(false)
  })

  /** What the page draws for this pod, on a cockpit display or the overlay. */
  const drawn = (a: PlayerAircraft, bezelKeys = false) => {
    const r = recorder()
    drawFLIRPage(r.ctx, 256, 242, a.targetingPod.state, a.state.positionNED, [], a.state.attitudeQuat, null, bezelKeys)
    return r.texts
  }
  const words = (a: PlayerAircraft, bezelKeys = false) => drawn(a, bezelKeys).map(t => t.text)

  it('shows the switch and the lasing on the picture', () => {
    const { a, step } = hog()
    expect(words(a)).toContain('LSR 1688')
    step({ laserToggle: true })
    expect(words(a)).toContain('LSR ON 1688')
    step({ tgpSnap: true })
    expect(words(a)).toContain('LASE 1688')
  })

  it('shows NO SPOT and the code in amber for a spot on another code, until corrected or gone', () => {
    const { a, cue, step, pod } = hog()
    step({ tgpSnap: true })
    a.marks.set('jtac:axe', { code: 1788, positionNED: cue })
    step()
    expect(pod.state.noSpot).toBe(true)
    const amber = drawn(a).filter(t => t.fill === '#ffb000').map(t => t.text)
    expect(amber).toEqual(expect.arrayContaining(['NO SPOT', 'LSR 1688']))
    // Lasing on the wrong code does not count as finding the JTAC's spot.
    step({ laserToggle: true })
    expect(pod.state.noSpot).toBe(true)

    pod.stepCodeDigit(2)
    step()
    expect(pod.state.laserCode).toBe(1788)
    expect(pod.state.noSpot).toBe(false)
    expect(words(a)).not.toContain('NO SPOT')

    pod.stepCodeDigit(2)
    step()
    expect(pod.state.noSpot).toBe(true)
    a.marks.set('jtac:axe', null)
    step()
    expect(pod.state.noSpot).toBe(false)
  })

  it('says nothing about a spot the pod cannot see', () => {
    const pod = activePod()
    const marks = new Marks()
    const at: Spot = [0, 0, -1000]
    marks.set('jtac:axe', { code: 1111, positionNED: [2000, 0, 0] })
    pod.state.gimbalAzDeg = 0
    pod.state.gimbalElDeg = Math.atan2(1000, 2000) * 180 / Math.PI
    const see = (heightAt: (p: Spot) => number) =>
      pod.matchSpots(marks, { ownNED: at, attitude: level, targets: [], heightAt })
    see(() => 0)
    expect(pod.state.noSpot).toBe(true)
    see(p => (p[0] > 900 && p[0] < 1100 ? 900 : 0))
    expect(pod.state.noSpot).toBe(false)
  })

  it('labels the code keys on a cockpit display only', () => {
    const { a } = hog()
    expect(words(a, true)).toEqual(expect.arrayContaining(['2ND 6', '3RD 8', '4TH 8']))
    expect(words(a).some(t => t.startsWith('2ND'))).toBe(false)
  })
})
