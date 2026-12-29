import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createNozzlePoints, createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { createControlSurfaceRig, updateControlSurfaceRig, RemoteControlEstimator, type ControlSurfaceCommand } from './ControlSurfaces'
import { quatFromEulerZYX, quatRotateVec } from '../utils/MathUtils'

const ROSTER = ['f15c', 'f16c', 'fa18c', 'fa18e', 'mig29', 'su27', 'su35', 'f22', 'f35a', 'su57', 'a10c']
const NEUTRAL: ControlSurfaceCommand = { pitch: 0, roll: 0, yaw: 0, flaps: 0, alphaDeg: 2, speedBrake: false }

/**
 * Where the inboard corner of a panel's free edge is, in the aircraft group frame
 * (nose +X, up +Y, starboard +Z): the leading edge of a drooping device, else the
 * trailing edge. An actual corner, not the panel's middle: on a swept all-moving
 * tail the middle of its bounding box lies ahead of the hinge and moves the other way.
 */
function freeEdgeIn(root: THREE.Object3D, p: ReturnType<typeof createControlSurfaceRig>['panels'][number]): THREE.Vector3 {
  root.updateMatrixWorld(true)
  const panel = skinOf(p.mesh)
  const pos = panel.geometry.getAttribute('position')
  // Panels are built with the chord along z and the span along x, or y for a fin.
  const span = (i: number) => p.tag.role === 'rudder' ? pos.getY(i) : Math.abs(pos.getX(i))
  const fwd = p.tag.role === 'lef' || p.tag.role === 'levcon' ? -1 : 1
  const all = Array.from({ length: pos.count }, (_, i) => i)
  const inboard = Math.min(...all.map(span))
  const corner = all.filter(i => span(i) < inboard + 1e-3).reduce((m, i) => fwd * pos.getZ(i) > fwd * pos.getZ(m) ? i : m)
  return root.worldToLocal(panel.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, corner)))
}

/** The panel mesh under a tagged pivot. */
function skinOf(pivot: THREE.Object3D): THREE.Mesh {
  let skin: THREE.Mesh | undefined
  pivot.traverse(o => { if (!skin && o instanceof THREE.Mesh) skin = o })
  return skin!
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
      expect(roles.has('stabilator') || roles.has('elevator')).toBe(true)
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
        return new Map(rig.panels.map(p => [p, freeEdgeIn(mesh, p)]))
      }
      const base = at(NEUTRAL)

      // Pull: stabilator and elevator trailing edges go up; push takes them down.
      const pull = at({ ...NEUTRAL, pitch: 1 }), push = at({ ...NEUTRAL, pitch: -1 })
      for (const p of rig.panels.filter(q => q.tag.role === 'stabilator' || q.tag.role === 'elevator')) {
        expect(pull.get(p)!.y - base.get(p)!.y, p.mesh.name).toBeGreaterThan(0.1)
        expect(push.get(p)!.y - base.get(p)!.y, p.mesh.name).toBeLessThan(-0.1)
      }

      // High AoA: leading-edge devices droop.
      const droop = at({ ...NEUTRAL, alphaDeg: 20 })
      for (const p of rig.panels.filter(q => q.tag.role === 'lef' || q.tag.role === 'levcon')) {
        expect(droop.get(p)!.y - base.get(p)!.y, p.mesh.name).toBeLessThan(-0.01)
      }

      // Right roll: right-side roll surfaces TE up, left-side TE down.
      const roll = at({ ...NEUTRAL, roll: 1 })
      for (const p of rig.panels.filter(q => q.tag.role === 'aileron' || q.tag.role === 'flaperon' || q.tag.role === 'stabilator')) {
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

  /** Mean point of each speed-brake panel, in the aircraft group frame. */
  const brakes = (id: string, cmd: Partial<ControlSurfaceCommand>) => {
    const mesh = createPlaceholderAircraftMesh(id, 'USA'), rig = createControlSurfaceRig(mesh)
    settle(rig, { ...NEUTRAL, ...cmd })
    mesh.updateMatrixWorld(true)
    return rig.panels.filter(p => p.tag.role === 'airbrake').map(p => {
      const skin = skinOf(p.mesh)
      skin.geometry.computeBoundingBox()
      return { p, at: mesh.worldToLocal(skin.localToWorld(skin.geometry.boundingBox!.getCenter(new THREE.Vector3()))) }
    })
  }

  it.each([['f15c', 1, 0], ['su27', 1, 0], ['fa18c', 1, 0], ['mig29', 1, 1], ['f16c', 2, 2], ['a10c', 2, 2]] as const)(
    '%s: its speed-brake panels open away from the body', (id, upper, lower) => {
      const shut = brakes(id, {}), open = brakes(id, { speedBrake: true })
      const rise = open.map((o, i) => o.at.y - shut[i]!.at.y)
      expect(rise.filter(y => y > 0.08)).toHaveLength(upper)
      expect(rise.filter(y => y < -0.08)).toHaveLength(lower)
      expect(open).toHaveLength(upper + lower)
      // Mirrored panels move alike.
      for (const s of [1, -1]) {
        const each = open.map((o, i) => ({ side: o.p.tag.side, y: rise[i]! })).filter(o => o.y * s > 0 && o.side !== 0)
        if (each.length) expect(each[0]!.y).toBeCloseTo(each[1]!.y, 6)
      }
    })

  it.each(['fa18e', 'su35', 'f22', 'f35a', 'su57'])('%s: brakes by splaying its fins, trailing edges out', id => {
    const mesh = createPlaceholderAircraftMesh(id, 'USA'), rig = createControlSurfaceRig(mesh)
    const fins = rig.panels.filter(p => p.tag.role === 'rudder')
    const z = () => fins.map(p => freeEdgeIn(mesh, p).z)
    settle(rig, NEUTRAL)
    const shut = z()
    settle(rig, { ...NEUTRAL, speedBrake: true })
    z().forEach((v, i) => expect((v - shut[i]!) * fins[i]!.tag.side).toBeGreaterThan(0.05))
    expect(rig.panels.some(p => p.tag.role === 'airbrake')).toBe(false)
    settle(rig, NEUTRAL)
    z().forEach((v, i) => expect(v).toBeCloseTo(shut[i]!, 6))
  })

  it('speed brakes take over a second to open, and the F-16 holds its short with the gear down', () => {
    const rig = createControlSurfaceRig(createPlaceholderAircraftMesh('f16c', 'USA'))
    for (let i = 0; i < 50; i++) updateControlSurfaceRig(rig, { ...NEUTRAL, speedBrake: true }, 0.02)
    const deg = () => rig.panels.filter(p => p.tag.role === 'airbrake').map(p => Math.round(Math.abs(p.angle) * 180 / Math.PI))
    expect(deg()).toEqual([30, 30, 30, 30])
    settle(rig, { ...NEUTRAL, speedBrake: true })
    expect(deg()).toEqual([60, 60, 60, 60])
    settle(rig, { ...NEUTRAL, speedBrake: true, gearDown: true })
    expect(deg()).toEqual([43, 43, 43, 43])
  })

  it('actuators slew at a finite rate', () => {
    const rig = createControlSurfaceRig(createPlaceholderAircraftMesh('f16c', 'USA'))
    updateControlSurfaceRig(rig, { ...NEUTRAL, roll: 1 }, 0.05)
    for (const p of rig.panels) expect(Math.abs(p.angle)).toBeLessThanOrEqual(60 * Math.PI / 180 * 0.05 + 1e-9)
  })
})

describe('vectoring nozzles', () => {
  /** Aft direction and position of every flame anchor and nozzle mesh, in the aircraft group frame. */
  const jetsOf = (id: string, cmd: ControlSurfaceCommand) => {
    const mesh = createPlaceholderAircraftMesh(id, 'USA')
    settle(createControlSurfaceRig(mesh), cmd)
    mesh.updateMatrixWorld(true)
    const inv = mesh.matrixWorld.clone().invert()
    const read = (o: THREE.Object3D, aft: THREE.Vector3) => {
      const m = inv.clone().multiply(o.matrixWorld)
      return { at: new THREE.Vector3().setFromMatrixPosition(m), dir: aft.transformDirection(m) }
    }
    const ducts = ['Left', 'Right'].map(s => mesh.getObjectByName(`${s}EngineNozzle`)!)
    return {
      flames: createNozzlePoints(mesh).map(o => read(o, new THREE.Vector3(-1, 0, 0))),
      ducts: ducts.map(o => read(o, new THREE.Vector3(0, 0, 1))),
    }
  }
  const sin17 = Math.sin(17 * Math.PI / 180)

  it.each(['f22', 'su35', 'su57'])('%s: pull turns the jet up, push turns it down', id => {
    for (const pitch of [1, -1]) {
      const { flames, ducts } = jetsOf(id, { ...NEUTRAL, pitch })
      for (const j of [...flames, ...ducts]) expect(j.dir.y).toBeCloseTo(pitch * sin17, 5)
    }
  })

  it.each([['f22', 0], ['su35', sin17], ['su57', sin17]] as const)('%s: right rudder turns the jet to starboard only with 3D nozzles', (id, z) => {
    const { flames, ducts } = jetsOf(id, { ...NEUTRAL, yaw: 1 })
    for (const j of [...flames, ...ducts]) expect(j.dir.z).toBeCloseTo(z, 5)
  })

  it.each(['f22', 'su35', 'su57'])('%s: the flame stays on its nozzle at full deflection', id => {
    const { flames, ducts } = jetsOf(id, { ...NEUTRAL, pitch: 1, yaw: 1 })
    flames.forEach((f, i) => {
      expect(f.at.distanceTo(ducts[i]!.at)).toBeLessThan(1e-5)
      expect(f.dir.distanceTo(ducts[i]!.dir)).toBeLessThan(1e-5)
    })
  })

  it('leaves fixed nozzles alone', () => {
    for (const id of ['f15c', 'su27', 'f35a']) {
      expect(createControlSurfaceRig(createPlaceholderAircraftMesh(id, 'USA')).nozzles).toHaveLength(0)
    }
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
