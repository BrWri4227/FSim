import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { EjectionSequence, CATAPULT_AT_SEC, type EjectionStart } from './EjectionSequence'
import { RUNWAY_ELEV_M } from './TerrainHeight'
import { quatRotateVec } from '../utils/MathUtils'

type Quat = [number, number, number, number]

const DT = 1 / 120
const LEVEL: Quat = [1, 0, 0, 0]
const INVERTED: Quat = [0, 1, 0, 0]
/** Nose down 60° (rotation about body y). */
const DIVE_60: Quat = [Math.cos(-Math.PI / 6), 0, Math.sin(-Math.PI / 6), 0]

/** Over the runway, where the ground is flat at RUNWAY_ELEV_M. */
function start(aglM: number, speedMS: number, attitudeQuat: Quat = LEVEL): EjectionStart {
  const v = quatRotateVec(attitudeQuat, [speedMS, 0, 0])
  return {
    positionNED: [-1000, 0, -(RUNWAY_ELEV_M + aglM)],
    velocityNED: [v[0], v[1], v[2]],
    attitudeQuat,
    pilotEyePointM: [3.5, 0, -1.2],
    canopy: null,
  }
}

function run(seq: EjectionSequence, maxSec: number, onTick?: (s: EjectionSequence) => void): number {
  let t = 0
  while (!seq.finished && t < maxSec) {
    seq.update(DT)
    t += DT
    onTick?.(seq)
  }
  return t
}

describe('EjectionSequence', () => {
  it('fires the seat clear of the jet, opens the chute and lands the pilot from altitude', () => {
    const scene = new THREE.Scene()
    const jetY = RUNWAY_ELEV_M + 3000
    const seq = new EjectionSequence(scene, start(3000, 200))
    let riseAt1s = 0
    let sawFade = false
    const t = run(seq, 120, s => {
      if (Math.abs(s.elapsedSec - 1) < DT / 2) riseAt1s = s.position.y - jetY
      if (s.fade > 0.99) sawFade = true
    })
    expect(riseAt1s).toBeGreaterThan(10)
    expect(sawFade).toBe(true)
    expect(seq.outcome).toBe('survived')
    expect(seq.fade).toBe(0)
    // The descent cut keeps a high ejection watchable.
    expect(t).toBeLessThan(30)
    seq.dispose()
  })

  it('holds the canopy for a moment before the seat fires', () => {
    const seq = new EjectionSequence(new THREE.Scene(), start(3000, 0))
    const y0 = seq.position.y
    seq.update(CATAPULT_AT_SEC * 0.9)
    expect(seq.phase).toBe('canopy')
    expect(seq.position.y).toBeCloseTo(y0, 6)
    seq.update(CATAPULT_AT_SEC * 0.2)
    seq.update(DT)
    expect(seq.phase).toBe('rocket')
    expect(seq.velocity.y).toBeGreaterThan(10)
    seq.dispose()
  })

  it('throws the canopy off with the same clipping-plane count, so no shader compiles mid-ejection', () => {
    const scene = new THREE.Scene()
    const mat = new THREE.MeshStandardMaterial()
    mat.clippingPlanes = Array.from({ length: 6 }, () => new THREE.Plane())
    const source = new THREE.Mesh(new THREE.BoxGeometry(), mat)
    source.name = 'TestCanopy'
    const seq = new EjectionSequence(scene, {
      ...start(3000, 200),
      canopy: { source, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) },
    })
    const thrown = scene.getObjectByName('TestCanopy') as THREE.Mesh
    const copy = thrown.material as THREE.Material
    expect(copy).not.toBe(mat)
    expect(copy.clippingPlanes).toHaveLength(6)
    expect(copy.clippingPlanes!.some(p => mat.clippingPlanes!.includes(p))).toBe(false)
    seq.dispose()
  })

  it('survives a zero-zero ejection on the runway', () => {
    const seq = new EjectionSequence(new THREE.Scene(), start(1.5, 0))
    let apogee = 0
    run(seq, 60, s => { apogee = Math.max(apogee, s.position.y - RUNWAY_ELEV_M) })
    expect(apogee).toBeGreaterThan(40)
    expect(seq.outcome).toBe('survived')
    seq.dispose()
  })

  it('kills a pilot who ejects inverted close to the ground, and ends quickly', () => {
    const seq = new EjectionSequence(new THREE.Scene(), start(40, 150, INVERTED))
    const t = run(seq, 30)
    expect(seq.outcome).toBe('killed')
    expect(t).toBeLessThan(4)
    seq.dispose()
  })

  it('kills a pilot who ejects too late in a steep dive', () => {
    const seq = new EjectionSequence(new THREE.Scene(), start(300, 250, DIVE_60))
    run(seq, 30)
    expect(seq.outcome).toBe('killed')
    seq.dispose()
  })

  it('only lets the player skip once the canopy is fully open', () => {
    const seq = new EjectionSequence(new THREE.Scene(), start(3000, 150))
    expect(seq.canSkip).toBe(false)
    seq.skip()
    expect(seq.finished).toBe(false)
    run(seq, 10, s => { if (s.chuteInflation >= 1 && !s.finished) s.skip() })
    expect(seq.finished).toBe(true)
    expect(seq.outcome).toBe('survived')
    seq.dispose()
  })

  it('removes everything it added to the scene', () => {
    const scene = new THREE.Scene()
    const seq = new EjectionSequence(scene, start(2000, 200))
    run(seq, 3)
    seq.dispose()
    const ours = scene.children.filter(o => o.name === 'EjectionSeat' || o.name === 'Parachute')
    expect(ours).toHaveLength(0)
  })
})
