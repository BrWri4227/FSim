import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { createControlSurfaceRig, updateControlSurfaceRig, RemoteControlEstimator, type ControlSurfaceCommand } from './ControlSurfaces'
import { quatFromEulerZYX, quatRotateVec } from '../utils/MathUtils'

const ROSTER = ['f15c', 'f16c', 'fa18c', 'fa18e', 'mig29', 'su27', 'su35', 'f22', 'f35a', 'su57']
const NEUTRAL: ControlSurfaceCommand = { pitch: 0, roll: 0, yaw: 0, flaps: 0, alphaDeg: 2 }

/** Panel bulk position in the aircraft group frame (nose +X, up +Y, starboard +Z). */
function centroidIn(root: THREE.Object3D, pivot: THREE.Object3D): THREE.Vector3 {
  root.updateMatrixWorld(true)
  const panel = skinOf(pivot)
  const geo = panel.geometry
  geo.computeBoundingBox()
  const c = geo.boundingBox!.getCenter(new THREE.Vector3())
  return root.worldToLocal(panel.localToWorld(c))
}

/** The panel mesh under a tagged pivot. */
function skinOf(pivot: THREE.Object3D): THREE.Mesh {
  return pivot.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!
}

function settle(rig: ReturnType<typeof createControlSurfaceRig>, cmd: ControlSurfaceCommand): void {
  for (let i = 0; i < 400; i++) updateControlSurfaceRig(rig, cmd, 0.02)
}

describe('control surfaces', () => {
  for (const id of ROSTER) {
    it(`${id}: has pitch, roll and yaw panels with finite geometry`, () => {
      const mesh = createPlaceholderAircraftMesh(id, 'USA')
      const rig = createControlSurfaceRig(mesh)
      const roles = new Set(rig.panels.map(p => p.tag.role))
      expect(roles.has('stabilator')).toBe(true)
      expect(roles.has('rudder')).toBe(true)
      expect(roles.has('aileron') || roles.has('flaperon')).toBe(true)
      for (const p of rig.panels) {
        const pos = skinOf(p.mesh).geometry.getAttribute('position')
        expect(pos.count).toBeGreaterThan(0)
        for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i])).toBe(true)
      }
    })

    it(`${id}: surfaces deflect the physically correct way`, () => {
      const mesh = createPlaceholderAircraftMesh(id, 'USA')
      const rig = createControlSurfaceRig(mesh)
      // Aircraft group frame: nose +X, up +Y; the model's starboard (+X) maps to +Z here.
      const at = (cmd: ControlSurfaceCommand) => {
        settle(rig, cmd)
        return new Map(rig.panels.map(p => [p, centroidIn(mesh, p.mesh)]))
      }
      const base = at(NEUTRAL)

      // Pull: stabilator trailing edges go up.
      const pull = at({ ...NEUTRAL, pitch: 1 })
      for (const p of rig.panels.filter(q => q.tag.role === 'stabilator')) {
        expect(pull.get(p)!.y - base.get(p)!.y).toBeGreaterThan(0.01)
      }

      // Right roll: right-side roll surfaces TE up, left-side TE down.
      const roll = at({ ...NEUTRAL, roll: 1 })
      for (const p of rig.panels.filter(q => q.tag.role === 'aileron' || q.tag.role === 'flaperon')) {
        const dy = roll.get(p)!.y - base.get(p)!.y
        if (p.tag.side > 0) expect(dy).toBeGreaterThan(0.01)
        else expect(dy).toBeLessThan(-0.01)
      }

      // Right rudder: rudder trailing edges swing to starboard.
      const yaw = at({ ...NEUTRAL, yaw: 1 })
      for (const p of rig.panels.filter(q => q.tag.role === 'rudder')) {
        expect(yaw.get(p)!.z - base.get(p)!.z).toBeGreaterThan(0.01)
      }

      // Landing flaps: flap/flaperon trailing edges go down.
      const flaps = at({ ...NEUTRAL, flaps: 2 })
      for (const p of rig.panels.filter(q => q.tag.role === 'flap' || q.tag.role === 'flaperon')) {
        expect(flaps.get(p)!.y - base.get(p)!.y).toBeLessThan(-0.01)
      }
    })
  }

  it('actuators slew at a finite rate', () => {
    const rig = createControlSurfaceRig(createPlaceholderAircraftMesh('f16c', 'USA'))
    updateControlSurfaceRig(rig, { ...NEUTRAL, roll: 1 }, 0.05)
    for (const p of rig.panels) expect(Math.abs(p.angle)).toBeLessThanOrEqual(60 * Math.PI / 180 * 0.05 + 1e-9)
  })
})

describe('remote control estimate', () => {
  const V = 200
  /** Fly the estimator through a pose sequence generated from Euler angles. */
  const run = (pose: (t: number) => { yaw: number; pitch: number; roll: number }, vBody: [number, number, number] = [V, 0, 0]) => {
    const est = new RemoteControlEstimator()
    let out = est.update(quatFromEulerZYX(0, 0, 0), [V, 0, 0], 0)
    for (let i = 1; i <= 120; i++) {
      const e = pose(i / 60)
      const q = quatFromEulerZYX(e.yaw, e.pitch, e.roll)
      out = est.update(q, quatRotateVec(q, vBody), 1 / 60)
    }
    return out
  }

  it('reads a steady right roll as right stick', () => {
    const out = run(t => ({ yaw: 0, pitch: 0, roll: 2 * t }))
    expect(out.roll).toBeGreaterThan(0.45)
    expect(out.roll).toBeLessThan(0.55)
    expect(Math.abs(out.pitch)).toBeLessThan(0.05)
  })

  it('reads a pull-up as aft stick and recovers AoA from velocity', () => {
    const a = 6 * Math.PI / 180
    const out = run(t => ({ yaw: 0, pitch: 0.2 * t, roll: 0 }), [V * Math.cos(a), 0, V * Math.sin(a)])
    expect(out.pitch).toBeGreaterThan(0.45)
    expect(out.alphaDeg).toBeCloseTo(6, 1)
  })

  it('sees no rudder in a coordinated level turn, and rudder in a flat yaw', () => {
    const bank = 60 * Math.PI / 180
    const turnRate = 9.81 * Math.tan(bank) / V
    const turn = run(t => ({ yaw: turnRate * t, pitch: 0, roll: bank }))
    expect(Math.abs(turn.yaw)).toBeLessThan(0.05)
    const flat = run(t => ({ yaw: 0.1 * t, pitch: 0, roll: 0 }))
    expect(flat.yaw).toBeGreaterThan(0.3)
  })
})

describe('flap travel', () => {
  it('flaperons run out at flap speed while still rolling at hydraulic speed', () => {
    const rig = createControlSurfaceRig(createPlaceholderAircraftMesh('f16c', 'USA'))
    const flaperons = rig.panels.filter(p => p.tag.role === 'flaperon')
    expect(flaperons.length).toBe(2)
    const step = (cmd: ControlSurfaceCommand, sec: number) => {
      for (let i = 0; i < sec * 60; i++) updateControlSurfaceRig(rig, cmd, 1 / 60)
    }
    // One second into a landing-flap selection: ~12°, nowhere near 35°.
    step({ ...NEUTRAL, flaps: 2 }, 1)
    for (const p of flaperons) expect(p.angle * 180 / Math.PI).toBeCloseTo(12, 0)
    // Fully out after ~3 s.
    step({ ...NEUTRAL, flaps: 2 }, 3)
    for (const p of flaperons) expect(p.angle * 180 / Math.PI).toBeCloseTo(35, 1)
    // Roll on top of flaps responds fast: right flaperon up, left down within 0.4 s.
    step({ ...NEUTRAL, flaps: 2, roll: 1 }, 0.4)
    const right = flaperons.find(p => p.tag.side > 0)!, left = flaperons.find(p => p.tag.side < 0)!
    expect(right.angle * 180 / Math.PI).toBeCloseTo(15, 0)
    expect(left.angle * 180 / Math.PI).toBeCloseTo(40, 0) // flap + roll, at the travel limit
  })
})
