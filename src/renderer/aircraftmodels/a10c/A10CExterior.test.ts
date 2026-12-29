import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { getAircraftById } from '../../data/aircraft/catalog'
import {
  INTERIM_EXTERIOR_STAND_INS, createNozzlePoints, createPlaceholderAircraftMesh, exteriorModelIds, getGroundClearance, setGearAnimT,
} from '../../scene/PlaceholderMeshes'
import { createControlSurfaceRig, updateControlSurfaceRig, type ControlSurfaceCommand, type ControlSurfaceRig } from '../../scene/ControlSurfaces'
import { A10CExterior } from './A10CExterior'

/**
 * The A-10C exterior as the game reaches it: through the roster's exterior
 * factory (`createPlaceholderAircraftMesh('a10c', ...)`), which is what the
 * player's aircraft, the hangar and the replay viewer all build from. Nothing
 * here constructs the class directly except the identity check.
 *
 * Published dimensions (USAF fact sheet): length 16.26 m (53 ft 4 in), wing
 * span 17.53 m (57 ft 6 in), height 4.47 m (14 ft 8 in), wing area 47.01 m2.
 * Builder output frame: nose along -Z, span along X, up along Y, origin at the CG.
 */
const LENGTH_M = 16.26
const SPAN_M = 17.53
const HEIGHT_M = 4.47
const WING_AREA_M2 = 47.01

const a10c = () => createPlaceholderAircraftMesh('a10c', 'USA')

function bounds(obj: THREE.Object3D): THREE.Box3 {
  obj.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(obj)
}

function worldPos(obj: THREE.Object3D): THREE.Vector3 {
  obj.updateWorldMatrix(true, false)
  return obj.getWorldPosition(new THREE.Vector3())
}

describe('A-10C exterior through the roster factory', () => {
  it('is the A-10C airframe, not the F/A-18C that stood in for it in plan 06-01', () => {
    expect(exteriorModelIds()).toContain('a10c')
    expect(INTERIM_EXTERIOR_STAND_INS).not.toHaveProperty('a10c')
    const mesh = a10c()
    expect(mesh.getObjectByName('A-10C Thunderbolt II Exterior')).toBeDefined()
    expect(mesh.getObjectByName('F/A-18C Hornet Exterior')).toBeUndefined()
    expect(new A10CExterior().name).toBe('A-10C Thunderbolt II Exterior')
  })

  it('is at real-world scale: length, span and height within 6 percent', () => {
    const size = bounds(a10c()).getSize(new THREE.Vector3())
    expect(Math.abs(size.z - LENGTH_M) / LENGTH_M).toBeLessThan(0.06)
    expect(Math.abs(size.x - SPAN_M) / SPAN_M).toBeLessThan(0.06)
    expect(Math.abs(size.y - HEIGHT_M) / HEIGHT_M).toBeLessThan(0.06)
  })

  it('has a wing planform area close to the published 47.01 m2', () => {
    const mesh = a10c()
    mesh.updateMatrixWorld(true)
    const wing: THREE.Object3D[] = []
    mesh.traverse(o => { if (o instanceof THREE.Mesh && /^(Left|Right)Wing/.test(o.name)) wing.push(o) })
    expect(wing.length).toBeGreaterThan(0)
    // Project the wing meshes onto the ground plane: count grid cells a ray from above hits.
    const ray = new THREE.Raycaster()
    const down = new THREE.Vector3(0, -1, 0)
    const cell = 0.1
    let hits = 0
    for (let x = -9; x <= 9; x += cell) {
      for (let z = -3; z <= 4; z += cell) {
        ray.set(new THREE.Vector3(x, 10, z), down)
        if (ray.intersectObjects(wing, false).length > 0) hits++
      }
    }
    // The wing continues through the fuselage between its two root stations (1.0 m wide, 3.0 m chord).
    const area = hits * cell * cell + 1.0 * 3.0
    expect(Math.abs(area - WING_AREA_M2) / WING_AREA_M2).toBeLessThan(0.05)
  })

  it('is centred on the origin, with the wing mid-fuselage rather than at either end', () => {
    const box = bounds(a10c())
    expect(Math.abs((box.min.x + box.max.x) / 2)).toBeLessThan(0.1)
    const wing = new THREE.Box3()
    a10c().traverse(o => { if (o instanceof THREE.Mesh && /^(Left|Right)Wing/.test(o.name)) wing.expandByObject(o) })
    const wingMidZ = (wing.min.z + wing.max.z) / 2
    // Nose is at -z. The wing sits within a few metres of the CG (the engines and tail are behind it).
    expect(Math.abs(wingMidZ)).toBeLessThan(2)
  })

  it('has two engine nozzle anchors, symmetric, on the visible nozzle meshes', () => {
    const mesh = a10c()
    const anchors = createNozzlePoints(mesh)
    expect(anchors).toHaveLength(2)
    const [a, b] = anchors
    expect(Math.abs(a!.position.z + b!.position.z)).toBeLessThan(0.02)
    expect(Math.abs(a!.position.y - b!.position.y)).toBeLessThan(0.02)
    expect(Math.abs(a!.position.x - b!.position.x)).toBeLessThan(0.02)

    const visuals: THREE.Object3D[] = []
    mesh.traverse(o => {
      if (o instanceof THREE.Mesh && /nozzle/i.test(o.name) && !/interior|petal/i.test(o.name)) visuals.push(o)
    })
    expect(visuals).toHaveLength(2)
    const anchorWorld = anchors.map(worldPos).sort((p, q) => p.x - q.x)
    const visualWorld = visuals.map(worldPos).sort((p, q) => p.x - q.x)
    for (let i = 0; i < 2; i++) expect(anchorWorld[i]!.distanceTo(visualWorld[i]!)).toBeLessThan(0.05)
  })

  it('puts the nacelles at the roster engine arm', () => {
    const spec = getAircraftById('a10c')!
    // Anchor frame: group-local, nose +X, starboard +Z.
    for (const n of createNozzlePoints(a10c())) expect(Math.abs(n.position.z)).toBeCloseTo(spec.engineLateralArmM ?? 0, 1)
  })

  it('seats the pilot eye point from the roster data under the canopy', () => {
    const spec = getAircraftById('a10c')!
    const mesh = a10c()
    const canopy = mesh.getObjectByName('Canopy')
    expect(canopy, 'canopy group').toBeDefined()
    const glass = new THREE.Box3().setFromObject(canopy!)
    // Roster body frame is (forward, right, down); the model's is (right, up, aft).
    const [fwd, right, down] = spec.pilotEyePointM!
    const eye = new THREE.Vector3(right, -down, -fwd)
    // The model is yawed into the roster frame; undo that for a model-frame comparison.
    mesh.updateMatrixWorld(true)
    const eyeWorld = eye.clone().applyMatrix4(canopyFrame(mesh))
    expect(glass.containsPoint(eyeWorld), `eye ${eyeWorld.toArray()} in canopy ${glass.min.toArray()} .. ${glass.max.toArray()}`).toBe(true)
  })

  it('has a ground clearance table that matches the model with the gear down and up', () => {
    const mesh = a10c()
    const withGear = bounds(mesh)
    expect(Math.abs(-withGear.min.y - getGroundClearance('a10c', true))).toBeLessThan(0.03)

    mesh.getObjectByName('gear-group')!.visible = false
    const airframe = new THREE.Box3()
    mesh.traverseVisible(o => { if (o instanceof THREE.Mesh) airframe.expandByObject(o) })
    expect(Math.abs(-airframe.min.y - getGroundClearance('a10c', false))).toBeLessThan(0.03)
  })

  it('measures the wheels on the ground at the model origin height, as the clearance table says', () => {
    const mesh = a10c()
    const tyres: THREE.Object3D[] = []
    mesh.traverse(o => { if (o instanceof THREE.Mesh && /Wheel$|Wheel[A-B]$/.test(o.name) && !/Hub/.test(o.name)) tyres.push(o) })
    // One nose wheel and two single main wheels.
    expect(tyres).toHaveLength(3)
    const lowest = Math.min(...tyres.map(t => bounds(t).min.y))
    expect(Math.abs(-lowest - getGroundClearance('a10c', true))).toBeLessThan(0.03)
  })
})

/**
 * The factory yaws the airframe into the roster's nose-along-+X frame and
 * nests it; this is the matrix that takes model coordinates to the mesh's
 * world coordinates, taken from the airframe group itself.
 */
function canopyFrame(mesh: THREE.Group): THREE.Matrix4 {
  const airframe = mesh.getObjectByName('A-10C Thunderbolt II Exterior')!
  airframe.updateWorldMatrix(true, false)
  return airframe.matrixWorld.clone()
}

// ── Gear ─────────────────────────────────────────────────────────────────────
// The mesh the game animates is the factory's group; in world terms nose along -Z,
// starboard +X, up +Y (its local frame is the roster's nose +X). Gear position runs 0 (up) to 1 (down) through setGearAnimT,
// the same call Aircraft.updateMesh makes each frame.

const GEAR_PARTS = ['NoseGearLeg', 'RightMainGearLeg', 'LeftMainGearLeg', 'RightMainGearDoorR', 'RightMainGearDoorL', 'LeftMainGearDoorR', 'LeftMainGearDoorL', 'NoseGearDoorR', 'NoseGearDoorL']

function wheelAt(mesh: THREE.Group, name: string): THREE.Vector3 {
  mesh.updateMatrixWorld(true)
  const wheel = mesh.getObjectByName(name)
  expect(wheel, name).toBeDefined()
  return bounds(wheel!).getCenter(new THREE.Vector3())
}

/** Local transforms of the gear's moving parts, for exact comparisons between frames. */
function gearPose(mesh: THREE.Group): number[] {
  const out: number[] = []
  for (const name of GEAR_PARTS) {
    const part = mesh.getObjectByName(name)!
    out.push(part.position.x, part.position.y, part.position.z, part.rotation.x, part.rotation.y, part.rotation.z)
  }
  return out
}

describe('A-10C gear animation', () => {
  it('has every moving gear part under the animated gear group', () => {
    const mesh = a10c()
    const gear = mesh.getObjectByName('gear-group')!
    for (const name of GEAR_PARTS) expect(gear.getObjectByName(name), name).toBeDefined()
  })

  it('extended (1): wheels stand on the ground the clearance table names, legs and doors at their down pose', () => {
    const mesh = a10c()
    setGearAnimT(mesh, 1)
    const gear = mesh.getObjectByName('gear-group')!
    expect(gear.visible).toBe(true)
    for (const name of ['NoseGearLeg', 'RightMainGearLeg', 'LeftMainGearLeg']) {
      const leg = mesh.getObjectByName(name)!
      expect(leg.rotation.x, name).toBeCloseTo(0, 9)
      expect(leg.rotation.z, name).toBeCloseTo(0, 9)
    }
    mesh.updateMatrixWorld(true)
    const tyres = ['NoseWheel', 'RightMainWheel', 'LeftMainWheel'].map(n => bounds(mesh.getObjectByName(n)!).min.y)
    for (const y of tyres) expect(Math.abs(-y - getGroundClearance('a10c', true))).toBeLessThan(0.03)
  })

  it('retracted (0): the whole gear group is hidden and the lowest airframe point is the clearance-table value', () => {
    const mesh = a10c()
    setGearAnimT(mesh, 0)
    const gear = mesh.getObjectByName('gear-group')!
    expect(gear.visible).toBe(false)
    for (const name of ['NoseGearLeg', 'RightMainGearLeg', 'LeftMainGearLeg']) {
      expect(Math.abs(mesh.getObjectByName(name)!.rotation.x), name).toBeCloseTo(Math.PI / 2, 6)
    }
    for (const name of GEAR_PARTS.filter(n => /Door/.test(n))) {
      expect(mesh.getObjectByName(name)!.rotation.x, name).toBeCloseTo(0, 9)
      expect(mesh.getObjectByName(name)!.rotation.z, name).toBeCloseTo(0, 9)
    }
    mesh.updateMatrixWorld(true)
    const airframe = new THREE.Box3()
    mesh.traverseVisible(o => { if (o instanceof THREE.Mesh) airframe.expandByObject(o) })
    expect(Math.abs(-airframe.min.y - getGroundClearance('a10c', false))).toBeLessThan(0.03)
  })

  it('stowing swings the main wheels forward and up and the nose wheel aft and up', () => {
    const mesh = a10c()
    setGearAnimT(mesh, 1)
    const down = { main: wheelAt(mesh, 'RightMainWheel'), nose: wheelAt(mesh, 'NoseWheel') }
    // 0.25 is the end of the door phase: legs just begin to swing, so the quarter-way point is fully down
    // and a small t is fully folded.
    setGearAnimT(mesh, 0.26)
    const mid = { main: wheelAt(mesh, 'RightMainWheel'), nose: wheelAt(mesh, 'NoseWheel') }
    setGearAnimT(mesh, 0.01)
    const up = { main: wheelAt(mesh, 'RightMainWheel'), nose: wheelAt(mesh, 'NoseWheel') }
    // World frame of the factory's group: nose along -Z, starboard +X, up +Y.
    expect(up.main.z).toBeLessThan(down.main.z - 0.6)
    expect(up.main.y).toBeGreaterThan(down.main.y + 0.3)
    expect(up.nose.z).toBeGreaterThan(down.nose.z + 0.8)
    expect(up.nose.y).toBeGreaterThan(down.nose.y + 0.5)
    // Monotone on the way: the half-folded leg is between the two ends.
    expect(mid.main.z).toBeLessThanOrEqual(down.main.z + 1e-6)
    expect(mid.main.z).toBeGreaterThanOrEqual(up.main.z - 1e-6)
  })

  it('keeps the wheels below the pod roof throughout visible retraction', () => {
    const mesh = a10c()
    for (let step = 1; step <= 100; step++) {
      setGearAnimT(mesh, step / 100)
      mesh.updateMatrixWorld(true)
      for (const side of ['Left', 'Right']) {
        const tyre = mesh.getObjectByName(side + 'MainWheel')!
        const wheel = new THREE.Box3().setFromObject(tyre, true)
        expect(wheel.max.y).toBeLessThan(-0.49)
        if (step <= 25) expect(wheel.min.y).toBeGreaterThan(-1.22)
      }
    }
  })

  it('left and right main gear move as mirror images at every position', () => {
    const mesh = a10c()
    for (const t of [0.01, 0.1, 0.25, 0.4, 0.6, 0.8, 1]) {
      setGearAnimT(mesh, t)
      const r = wheelAt(mesh, 'RightMainWheel'), l = wheelAt(mesh, 'LeftMainWheel')
      expect(r.x, `t=${t}`).toBeCloseTo(-l.x, 6)
      expect(r.y, `t=${t}`).toBeCloseTo(l.y, 6)
      expect(r.z, `t=${t}`).toBeCloseTo(l.z, 6)
      const rd = mesh.getObjectByName('RightMainGearDoorR')!, ld = mesh.getObjectByName('LeftMainGearDoorR')!
      expect(Math.abs(rd.rotation.x) + Math.abs(rd.rotation.z), `door t=${t}`).toBeCloseTo(Math.abs(ld.rotation.x) + Math.abs(ld.rotation.z), 9)
    }
  })

  it('doors open before the legs move and shut after they are up', () => {
    const mesh = a10c()
    const door = mesh.getObjectByName('RightMainGearDoorR')!
    const leg = mesh.getObjectByName('RightMainGearLeg')!
    setGearAnimT(mesh, 0.12)
    const halfOpen = Math.abs(door.rotation.x) + Math.abs(door.rotation.z)
    expect(halfOpen).toBeGreaterThan(0.1)
    expect(Math.abs(leg.rotation.x)).toBeCloseTo(Math.PI / 2, 6) // still stowed while the doors open
    setGearAnimT(mesh, 0.6)
    expect(Math.abs(door.rotation.x) + Math.abs(door.rotation.z)).toBeGreaterThan(halfOpen)
    expect(Math.abs(leg.rotation.x)).toBeLessThan(Math.PI / 2 - 0.1) // legs on their way down
  })

  it('is stable across repeated frames and returns to the same pose from either direction', () => {
    const mesh = a10c()
    for (const t of [0, 0.3, 0.7, 1]) {
      setGearAnimT(mesh, t)
      const first = gearPose(mesh)
      for (let i = 0; i < 120; i++) setGearAnimT(mesh, t)
      expect(gearPose(mesh), `t=${t}`).toEqual(first)
    }
    // Down, up, down again: the extended pose is exactly what it was.
    setGearAnimT(mesh, 1)
    const extended = gearPose(mesh)
    for (const t of [0.8, 0.5, 0.2, 0, 0.2, 0.5, 0.8]) setGearAnimT(mesh, t)
    setGearAnimT(mesh, 1)
    expect(gearPose(mesh)).toEqual(extended)
  })
})

// ── Control surfaces ─────────────────────────────────────────────────────────

const NEUTRAL: ControlSurfaceCommand = { pitch: 0, roll: 0, yaw: 0, flaps: 0, alphaDeg: 2, speedBrake: false }

function settle(rig: ControlSurfaceRig, cmd: ControlSurfaceCommand, frames = 400): void {
  for (let i = 0; i < frames; i++) updateControlSurfaceRig(rig, cmd, 0.02)
}

/** The panel mesh under a tagged pivot. */
function skinOf(pivot: THREE.Object3D): THREE.Mesh {
  let skin: THREE.Mesh | undefined
  pivot.traverse(o => { if (!skin && o instanceof THREE.Mesh) skin = o })
  return skin!
}

/** Panel bulk position in the aircraft group frame (nose +X, up +Y, starboard +Z). */
function centroidIn(root: THREE.Object3D, pivot: THREE.Object3D): THREE.Vector3 {
  root.updateMatrixWorld(true)
  // Averaged over the meshes: the ailerons are an upper and a lower half.
  const sum = new THREE.Vector3()
  let count = 0
  pivot.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const g = o.geometry as THREE.BufferGeometry
    g.computeBoundingBox()
    sum.add(root.worldToLocal(o.localToWorld(g.boundingBox!.getCenter(new THREE.Vector3()))))
    count++
  })
  return sum.divideScalar(count)
}

describe('A-10C control surfaces', () => {
  const setup = () => {
    const mesh = a10c()
    const rig = createControlSurfaceRig(mesh)
    const at = (cmd: ControlSurfaceCommand) => {
      settle(rig, cmd)
      return new Map(rig.panels.map(p => [p, centroidIn(mesh, p.mesh)]))
    }
    return { mesh, rig, at }
  }
  const role = (rig: ControlSurfaceRig, r: string, side?: -1 | 1) => rig.panels.filter(p => p.tag.role === r && (side === undefined || p.tag.side === side))

  it('has an elevator, aileron and flap on each side and a rudder on each fin, all with finite geometry', () => {
    const { rig } = setup()
    for (const r of ['elevator', 'aileron', 'flap', 'rudder']) {
      expect(role(rig, r, 1), `right ${r}`).toHaveLength(1)
      expect(role(rig, r, -1), `left ${r}`).toHaveLength(1)
    }
    // Each aileron splits into an upper and a lower half as the speed brake.
    expect(role(rig, 'airbrake')).toHaveLength(4)
    expect(rig.panels).toHaveLength(12)
    for (const p of rig.panels) {
      const pos = skinOf(p.mesh).geometry.getAttribute('position')
      expect(pos.count).toBeGreaterThan(0)
      for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i])).toBe(true)
    }
  })

  it('neutral: every panel is undeflected', () => {
    const { rig } = setup()
    settle(rig, NEUTRAL)
    for (const p of rig.panels) {
      expect(p.angle, `${p.tag.role} ${p.tag.side}`).toBe(0)
      expect(p.mesh.rotation.x).toBeCloseTo(0, 12)
    }
  })

  it('pull raises both elevator trailing edges equally; push lowers them; roll does not move them', () => {
    const { rig, at } = setup()
    const base = at(NEUTRAL)
    const pull = at({ ...NEUTRAL, pitch: 1 })
    const push = at({ ...NEUTRAL, pitch: -1 })
    const els = role(rig, 'elevator')
    for (const p of els) {
      expect(pull.get(p)!.y - base.get(p)!.y).toBeGreaterThan(0.1)
      expect(push.get(p)!.y - base.get(p)!.y).toBeLessThan(-0.1)
    }
    const [a, b] = els
    expect(pull.get(a!)!.y - base.get(a!)!.y).toBeCloseTo(pull.get(b!)!.y - base.get(b!)!.y, 6)
    // Fixed tailplane with hinged elevators: no differential mixing from the roll axis.
    const roll = at({ ...NEUTRAL, roll: 1 })
    for (const p of els) expect(roll.get(p)!.distanceTo(base.get(p)!)).toBeLessThan(1e-6)
  })

  it('right roll: right aileron trailing edge up, left down, equal and opposite; left roll reverses', () => {
    const { rig, at } = setup()
    const base = at(NEUTRAL)
    const right = at({ ...NEUTRAL, roll: 1 })
    const [ar] = role(rig, 'aileron', 1), [al] = role(rig, 'aileron', -1)
    const dyR = right.get(ar!)!.y - base.get(ar!)!.y, dyL = right.get(al!)!.y - base.get(al!)!.y
    expect(dyR).toBeGreaterThan(0.1)
    expect(dyL).toBeLessThan(-0.1)
    expect(dyR).toBeCloseTo(-dyL, 6)
    const left = at({ ...NEUTRAL, roll: -1 })
    expect(left.get(ar!)!.y - base.get(ar!)!.y).toBeCloseTo(dyL, 6)
    expect(left.get(al!)!.y - base.get(al!)!.y).toBeCloseTo(dyR, 6)
    // Roll leaves the flaps alone.
    for (const p of role(rig, 'flap')) expect(right.get(p)!.distanceTo(base.get(p)!)).toBeLessThan(1e-6)
  })

  it('flaps lower both flap trailing edges together by the same amount, landing more than takeoff', () => {
    const { rig, at } = setup()
    const base = at(NEUTRAL)
    const takeoff = at({ ...NEUTRAL, flaps: 1 })
    const landing = at({ ...NEUTRAL, flaps: 2 })
    const [fr] = role(rig, 'flap', 1), [fl] = role(rig, 'flap', -1)
    const drop = (m: Map<unknown, THREE.Vector3>, p: typeof fr) => m.get(p)!.y - base.get(p!)!.y
    expect(drop(takeoff, fr)).toBeLessThan(-0.05)
    expect(drop(landing, fr)).toBeLessThan(drop(takeoff, fr))
    expect(drop(landing, fr)).toBeCloseTo(drop(landing, fl), 6)
  })

  it('right rudder swings both rudder trailing edges to starboard, left rudder to port', () => {
    const { rig, at } = setup()
    const base = at(NEUTRAL)
    const right = at({ ...NEUTRAL, yaw: 1 })
    const left = at({ ...NEUTRAL, yaw: -1 })
    const rudders = role(rig, 'rudder')
    expect(rudders).toHaveLength(2)
    for (const p of rudders) {
      expect(right.get(p)!.z - base.get(p)!.z).toBeGreaterThan(0.1)
      expect(left.get(p)!.z - base.get(p)!.z).toBeLessThan(-0.1)
    }
  })

  it('stays put across repeated frames at a held command, and returns to neutral when released', () => {
    const { mesh, rig } = setup()
    const cmd: ControlSurfaceCommand = { pitch: 0.6, roll: -0.8, yaw: 0.5, flaps: 1, alphaDeg: 6, speedBrake: true }
    settle(rig, cmd)
    const snapshot = () => rig.panels.map(p => [...p.mesh.matrix.elements, p.angle])
    const held = snapshot()
    settle(rig, cmd, 200)
    expect(snapshot()).toEqual(held)

    const neutralPose = (() => { const f = createControlSurfaceRig(a10c()); settle(f, NEUTRAL); return f.panels.map(p => [...p.mesh.matrix.elements, p.angle]) })()
    settle(rig, NEUTRAL)
    expect(snapshot()).toEqual(neutralPose)
    // The panels were driven on this mesh, so its world matrices are finite after all of it.
    mesh.updateMatrixWorld(true)
    const box = bounds(mesh)
    expect(Number.isFinite(box.min.x + box.max.x + box.min.y + box.max.y + box.min.z + box.max.z)).toBe(true)
  })

  it('full deflection keeps the airframe inside its real-scale envelope', () => {
    const { mesh, rig } = setup()
    settle(rig, { pitch: 1, roll: 1, yaw: 1, flaps: 2, alphaDeg: 12, speedBrake: false })
    const size = bounds(mesh).getSize(new THREE.Vector3())
    expect(Math.abs(size.x - SPAN_M) / SPAN_M).toBeLessThan(0.06)
    expect(Math.abs(size.z - LENGTH_M) / LENGTH_M).toBeLessThan(0.06)
    expect(Math.abs(size.y - HEIGHT_M) / HEIGHT_M).toBeLessThan(0.06)
  })
})
