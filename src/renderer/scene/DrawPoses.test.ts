import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { F16C } from '../data/aircraft/f16c'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import type { NetPlayerState } from '../network/MultiplayerTypes'
import { getAircraftExplosions } from './AircraftExplosion'
import { DrawPoses, drawnPosition, type AimCue, type MovingBody, type VisitMovers } from './DrawPoses'
import { EjectionSequence } from './EjectionSequence'
import { drawExplosionPool, ExplosionManager, stepExplosionPool } from './ExplosionEffect'
import { JettisonedStores } from './JettisonedStores'

const DT = 1 / 60
/** Frames per step here: four, evenly spaced. */
const PARTS = [0, 0.25, 0.5, 0.75]

/** Step a world and read it four times between each two steps. */
function film(steps: number, step: () => void, visit: VisitMovers, read: () => THREE.Vector3): THREE.Vector3[] {
  const poses = new DrawPoses(DT)
  const seen: THREE.Vector3[] = []
  for (let i = 0; i < steps; i++) {
    poses.record(visit)
    step()
    for (const part of PARTS) {
      poses.apply(part, visit)
      seen.push(read().clone())
      poses.restore()
    }
  }
  return seen
}

const gaps = (p: THREE.Vector3[]): number[] => p.slice(1).map((q, i) => q.distanceTo(p[i]!))

function expectEven(seen: THREE.Vector3[], perSecond: number): void {
  for (const gap of gaps(seen)) expect(gap / (perSecond * DT / 4)).toBeCloseTo(1, 1)
}

const body = (over: Partial<MovingBody> = {}): MovingBody => ({ positionNED: [0, 0, 0], velocityNED: [0, 0, 0], ...over })

describe('DrawPoses', () => {
  it('lends a body its blended pose and gives the very same values back', () => {
    const b = body({ velocityNED: [60, 0, 0], attitudeQuat: [1, 0, 0, 0], headingDeg: 359, pitchDeg: 0, rollDeg: 0, altitudeM: 0 })
    const poses = new DrawPoses(DT)
    const visit: VisitMovers = v => v.body(b)
    poses.record(visit)
    const own = { positionNED: [1, 0, 0], velocityNED: [60, 0, 6], attitudeQuat: [0, 0, 0, -1], headingDeg: 3, pitchDeg: 2, rollDeg: -4, altitudeM: 8 }
    Object.assign(b, own)
    poses.apply(0.5, visit)
    expect(b.positionNED).toEqual([0.5, 0, 0])
    expect(b.velocityNED).toEqual([60, 0, 3])
    expect(b.headingDeg).toBe(1)
    expect([b.pitchDeg, b.rollDeg, b.altitudeM]).toEqual([1, -2, 4])
    expect(Math.hypot(...b.attitudeQuat!)).toBeCloseTo(1)
    poses.restore()
    for (const key of Object.keys(own) as (keyof typeof own)[]) expect(b[key]).toBe(own[key])
  })

  it('places a body on its first step back along its velocity', () => {
    const b = body({ positionNED: [100, 0, 0], velocityNED: [60, 0, 0] })
    const poses = new DrawPoses(DT)
    poses.record(() => {})
    poses.apply(0.25, v => v.body(b))
    expect(b.positionNED[0]).toBeCloseTo(99.25)
  })

  it('does not blend across a jump, nor turn through it', () => {
    const b = body({ attitudeQuat: [1, 0, 0, 0] })
    const poses = new DrawPoses(DT)
    poses.record(v => v.body(b))
    b.positionNED = [5000, 0, 0]
    b.attitudeQuat = [0, 1, 0, 0]
    poses.apply(0.5, v => v.body(b))
    expect(b.positionNED).toEqual([5000, 0, 0])
    expect(b.attitudeQuat).toEqual([0, 1, 0, 0])
  })

  it('holds still what the simulation has stopped moving, whatever its speed says', () => {
    const b = body({ velocityNED: [1200, 0, 0] })
    const o = new THREE.Object3D()
    const visit: VisitMovers = v => { v.body(b); v.object(o, new THREE.Vector3(1200, 0, 0)) }
    const poses = new DrawPoses(DT)
    poses.record(visit)
    poses.apply(0.5, visit)
    expect(b.positionNED).toEqual([0, 0, 0])
    expect(drawnPosition(o, new THREE.Vector3()).x).toBe(0)
  })

  it('blends a model without touching the angle the simulation keeps adding to', () => {
    const o = new THREE.Object3D()
    o.rotation.y = 2.5
    const poses = new DrawPoses(DT)
    poses.record(v => v.object(o))
    o.rotation.y = 2.7
    poses.apply(0.5, v => v.object(o))
    o.updateMatrixWorld()
    expect(o.rotation.y).toBe(2.7)
    const drawn = new THREE.Vector3(0, 0, 1).transformDirection(o.matrixWorld)
    expect(Math.atan2(drawn.x, drawn.z)).toBeCloseTo(2.6)
    poses.restore()
    o.updateMatrixWorld()
    expect(o.matrixAutoUpdate).toBe(true)
    expect(Math.atan2(o.matrixWorld.elements[8]!, o.matrixWorld.elements[10]!)).toBeCloseTo(2.7)
  })

  it('blends a cue that follows a target, and cuts to a new one', () => {
    const sight = {}
    let cue: AimCue = { aimPointNED: [0, 0, 0] }
    const poses = new DrawPoses(DT)
    const visit: VisitMovers = v => v.cue(sight, cue)
    poses.record(visit)
    cue = { aimPointNED: [4, 0, 0] }
    poses.apply(0.5, visit)
    expect(cue.aimPointNED).toEqual([2, 0, 0])
    poses.restore()
    expect(cue.aimPointNED).toEqual([4, 0, 0])
    cue = { aimPointNED: [900, 0, 0] }
    poses.apply(0.5, visit)
    expect(cue.aimPointNED).toEqual([900, 0, 0])
  })
})

describe('what the simulation moves directly', () => {
  it('a jettisoned store falls evenly from its first frame', () => {
    const scene = new THREE.Scene()
    const stores = new JettisonedStores(scene)
    const store = new THREE.Object3D()
    stores.release(store, new THREE.Vector3(0, 5000, 0), new THREE.Quaternion(),
      new THREE.Vector3(200, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1))
    const mesh = scene.children.at(-1)!
    const p = new THREE.Vector3()
    expectEven(film(20, () => stores.update(DT), v => stores.visitMovers(v), () => drawnPosition(mesh, p)), 200)
  })

  it('the ejection view follows the drawn seat', () => {
    const scene = new THREE.Scene()
    const seat = new EjectionSequence(scene, {
      positionNED: [0, 0, -5000], velocityNED: [200, 0, 0], attitudeQuat: [1, 0, 0, 0],
      pilotEyePointM: [4, 0, -1], canopy: null,
    })
    // Before the seat fires it rides along with the jet.
    expectEven(film(8, () => seat.update(DT), v => seat.visitMovers(v), () => { seat.draw(); return seat.focus }), 200)
  })

  it('pieces of a jet that blew up fly evenly', () => {
    const scene = new THREE.Scene()
    const booms = getAircraftExplosions(scene)
    booms.spawn(new THREE.Vector3(0, 5000, 0), { velocity: new THREE.Vector3(200, 0, 0) })
    const piece = scene.children.find(o => o.name === 'ExplosionDebris')!
    const p = new THREE.Vector3()
    const seen = gaps(film(10, () => booms.update(DT), v => booms.visitMovers(v), () => drawnPosition(piece, p)))
    for (const [i, gap] of seen.entries()) if (i > 0) expect(gap / seen[i - 1]!).toBeCloseTo(1, 1)
  })

  it('an impact burst spreads evenly between steps', () => {
    const scene = new THREE.Scene()
    new ExplosionManager(scene).spawn(new THREE.Vector3(0, 5000, 0))
    const burst = scene.children.find(o => o.name === 'impact-burst' && o.visible) as THREE.Points
    const at = () => new THREE.Vector3().fromBufferAttribute(burst.geometry.getAttribute('position'), 0)
    const seen: THREE.Vector3[] = []
    for (let i = 0; i < 6; i++) {
      stepExplosionPool(scene, DT)
      for (const part of PARTS) {
        drawExplosionPool(scene, (1 - part) * DT)
        seen.push(at())
      }
    }
    const moved = gaps(seen)
    const mean = moved.reduce((a, b) => a + b) / moved.length
    for (const gap of moved) expect(gap / mean).toBeCloseTo(1, 0)
    expect(Math.min(...moved)).toBeGreaterThan(mean * 0.7)
  })
})

describe('another pilot in the session', () => {
  afterEach(() => vi.restoreAllMocks())

  it('is placed for the time of the frame, not for when it got drawn', () => {
    const clock = vi.spyOn(performance, 'now')
    const jet = new NetworkAircraft(F16C, new THREE.Scene(), 'peer')
    const net = (n: number): NetPlayerState => ({
      positionNED: [n, 0, -5000], velocityNED: [250, 0, 0], attitudeQuat: [1, 0, 0, 0], throttle: 0.6,
      ejected: false, structuralFailure: false, radar: { mode: 'OFF', sttTargetId: null }, missiles: [], countermeasures: null,
    })
    for (let ms = 0; ms <= 2000; ms += 50) {
      clock.mockReturnValue(ms)
      jet.applyNetworkState(net(ms / 1000 * 250))
    }
    const seen: number[] = []
    for (let i = 0; i < 24; i++) {
      const frame = 1900 + i * 1000 / 144
      // Every other frame does a step's work first and draws 3 ms later.
      clock.mockReturnValue(frame + (i % 2) * 3)
      jet.updateMesh(1 / 144, frame)
      seen.push(jet.state.positionNED[0])
    }
    for (const [i, n] of seen.entries()) if (i > 0) expect(n - seen[i - 1]!).toBeCloseTo(250 / 144, 3)
  })
})
