import * as THREE from 'three'
import { StructureKit, Surface, type P3, type Style } from './StructureKit'

/**
 * Airfield buildings, shared by the home base and the satellite fields.
 * Each stands on y = 0 at the kit's current frame, front facing west (-x).
 */

const CONCRETE: Style = [0xb0afa4, Surface.CONCRETE]
const PALE: Style = [0xd0cec2, Surface.CONCRETE]
const STEEL: Style = [0x7d868c, Surface.PLAIN]
const DARK: Style = [0x25292d, Surface.PLAIN]
const RAIL: Style = [0xb9bdbd, Surface.PLAIN]
const GLASS: Style = [0x23384a, Surface.WINDOW]
const LINING: Style = [0xb8b4a6, Surface.INTERIOR]
const YELLOW: Style = [0xe0ab2c, Surface.PLAIN]
const WARM = 0xffd9a0
const RED_LAMP = 0xff3020

/** Arched maintenance hangar: `width` along z, `depth` along x, doors half open. */
export function buildHangar(kit: StructureKit, width: number, depth: number, height: number, tint = 0xa3adb0): void {
  const wall: Style = [tint, Surface.CLADDING]
  const roof: Style = [0x7c878d, Surface.ROOF]
  const eaves = height * 0.68, rise = height - eaves
  const x0 = -depth / 2, x1 = depth / 2, halfW = width / 2

  for (const s of [-1, 1]) {
    kit.box(0, 0, s * (halfW - 0.4), depth, eaves, 0.8, wall)
    kit.box(0, 0, s * (halfW - 0.9), depth - 2, eaves, 0.2, LINING)
    kit.box(0, 0, s * (halfW - 0.3), depth + 0.2, 1.1, 0.9, CONCRETE)
    // Side windows high on the wall, downpipes between them.
    kit.box(0, eaves * 0.68, s * halfW, depth * 0.86, eaves * 0.14, 0.25, GLASS)
    kit.detail(() => {
      for (let i = 0; i <= 4; i++) kit.box(x0 + 1 + (depth - 2) * i / 4, 0, s * (halfW + 0.25), 0.35, eaves, 0.35, STEEL)
    })
  }
  kit.box(x1 - 0.4, 0, 0, 0.8, eaves, width, wall)
  kit.box(x1 - 0.95, 0, 0, 0.2, eaves, width - 2, LINING)
  kit.box(0, 0.02, 0, depth - 1, 0.06, width - 2, [0x8b8d88, Surface.INTERIOR])

  // Roof overhangs a little (unlit there); gable walls close it front and back.
  kit.arch(x0 - 0.8, x0 + 0.3, eaves, halfW + 0.5, rise, 0.5, roof, STEEL)
  kit.arch(x0 + 0.3, x1 + 0.5, eaves, halfW + 0.5, rise, 0.5, roof, LINING)
  kit.archWall(x0, x0 + 0.6, eaves, halfW, rise - 0.4, wall)
  kit.archWall(x1 - 0.6, x1, eaves, halfW, rise - 0.4, wall)
  kit.box(x0 + 0.3, eaves * 0.9, 0, 1.4, eaves * 0.1, width, [0x59646b, Surface.PLAIN])
  kit.detail(() => {
    for (let i = 1; i < 6; i++) {
      const x = x0 + depth * i / 6
      kit.beam([x, eaves, -halfW + 1], [x, eaves, halfW - 1], 0.4, STEEL)
      kit.box(x, height - 0.35, 0, 1.6, 1.2, 1.6, STEEL)
    }
    kit.box(0, eaves - 0.8, 0, depth * 0.8, 0.3, 1.2, [WARM, Surface.LAMP])
    for (const s of [-1, 1]) kit.box(0, eaves - 0.8, s * halfW * 0.55, depth * 0.8, 0.3, 1.2, [WARM, Surface.LAMP])
  })

  // Eight sliding leaves on two tracks, stacked toward the corners.
  const leaf = width / 8, doorH = eaves * 0.9
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = s * (halfW - leaf * (0.5 + i * 0.62))
      const x = x0 - 0.35 + (i % 2) * 0.6
      kit.box(x, 0.1, z, 0.35, doorH, leaf, [i % 2 ? 0x87939a : 0x95a1a7, Surface.CLADDING])
      kit.box(x - 0.1, doorH * 0.62, z, 0.35, doorH * 0.1, leaf * 0.7, GLASS)
    }
    kit.detail(() => {
      // Hazard stripes on the leading edges.
      for (let k = 0; k < 6; k++) kit.box(x0 - 0.62, 0.2 + k * 0.8, s * (halfW - leaf * 2.85), 0.1, 0.4, 0.5, k % 2 ? YELLOW : DARK)
    })
  }
  kit.box(x0 - 0.1, 0, 0, 1.4, 0.05, width, STEEL)

  // Lean-to workshops along the back.
  const annex = depth * 0.13
  kit.box(x1 + annex / 2, 0, 0, annex, eaves * 0.42, width * 0.8, CONCRETE)
  kit.box(x1 + annex / 2, eaves * 0.42, 0, annex + 0.6, 0.35, width * 0.8 + 0.6, [0x6c777d, Surface.ROOF])
  kit.box(x1 + annex, eaves * 0.2, 0, 0.25, 1.4, width * 0.72, GLASS)
  kit.lamp(x0 - 1, doorH + 0.6, 0, WARM, 0.7)
}

/** Hardened aircraft shelter: hollow, open at the west end. */
export function buildShelter(kit: StructureKit, width: number, depth: number, height: number): void {
  const shell: Style = [0x9a9a88, Surface.CONCRETE]
  const x0 = -depth / 2, x1 = depth / 2, halfW = width / 2
  kit.arch(x0, x1, 0, halfW, height, 1.2, shell, LINING, 24)
  kit.archWall(x1 - 1, x1, 0, halfW, height, shell, 24)
  kit.archWall(x1 - 1.15, x1 - 1, 0, halfW - 1.2, height - 1.2, LINING, 24)
  // Raised headwall round the door, and earth-retaining toes along the sides.
  kit.arch(x0 - 0.9, x0 + 0.6, 0, halfW + 0.7, height + 0.7, 1.9, PALE, PALE, 24)
  for (const s of [-1, 1]) {
    kit.prism([[s * (halfW + 2.2), 0], [s * (halfW - 0.8), 0], [s * (halfW - 0.8), 3.4]], x0 + 1, x1, shell)
    // Blast doors rolled back clear of the opening.
    kit.box(x0 - 1.5, 0.2, s * (halfW + 5.4), 0.9, height * 0.82, 9.4, [0x6d7568, Surface.CLADDING])
    kit.detail(() => {
      for (const y of [1.5, 4.5, 7.5]) kit.box(x0 - 2.05, y, s * (halfW + 5.4), 0.25, 0.4, 9.4, STEEL)
      kit.box(x0 - 0.95, 0, s * (halfW - 0.2), 0.1, 3, 0.9, YELLOW)
    })
  }
  kit.box(x0 - 1.5, 0, 0, 1.2, 0.06, width + 21, STEEL)
  // Exhaust duct behind.
  kit.box(x1 + 1.5, 0, 0, 3, 5, 8, shell)
  kit.box(x1 + 3.05, 1, 0, 0.1, 3, 6.5, DARK)
  kit.detail(() => {
    kit.box(0, height - 1.7, 0, depth * 0.75, 0.25, 0.8, [WARM, Surface.LAMP])
    for (const x of [x0 + 7, 0, x1 - 7]) kit.cylinder(x, height - 0.15, 0, 0.6, 0.6, 1.1, 8, STEEL)
  })
}

/** Control tower. The roof tops out at `height`; aerials stand above it. */
export function buildTower(kit: StructureKit, height: number): void {
  const turn = Math.PI / 8
  const cabFloor = height - 6.3
  // Equipment building at the foot.
  kit.box(3, 0, 0, 20, 6, 17, CONCRETE)
  kit.box(3, 2.6, 0, 20.3, 1.7, 14, GLASS)
  kit.box(3, 2.6, 0, 17, 1.7, 17.3, GLASS)
  kit.box(3, 6, 0, 21, 0.6, 18, STEEL)
  // Shaft with a glazed stair slot, flaring out to carry the cab.
  kit.cylinder(0, 0, 0, 4.3, 3.7, cabFloor - 4, 8, PALE, turn)
  kit.box(-3.75, 7, 0, 0.5, cabFloor - 13, 1.5, GLASS)
  kit.cylinder(0, cabFloor - 4, 0, 3.7, 6.8, 3.4, 8, PALE, turn)
  kit.cylinder(0, cabFloor - 0.6, 0, 7.8, 7.8, 0.6, 8, STEEL, turn)
  // Cab glass leans outward to kill reflections.
  kit.cylinder(0, cabFloor, 0, 5.7, 5.8, 1.1, 8, PALE, turn)
  kit.cylinder(0, cabFloor + 1.1, 0, 5.8, 6.7, 3.6, 8, [0x2b4a5c, Surface.WINDOW], turn)
  kit.cylinder(0, cabFloor + 4.7, 0, 7.4, 7.2, 1, 8, [0xb5502f, Surface.PLAIN], turn)
  kit.cylinder(0, cabFloor + 5.7, 0, 4, 3.6, 0.6, 8, STEEL, turn)
  const ring = (r: number, y: number): P3[] => Array.from({ length: 9 }, (_, i): P3 => {
    const a = (i / 8) * Math.PI * 2 + turn
    return [Math.sin(a) * r, y, Math.cos(a) * r]
  })
  kit.rail(ring(7.6, cabFloor), RAIL, 1.1, 2.5)
  kit.detail(() => {
    const foot = ring(5.85, cabFloor + 1.1), head = ring(6.75, cabFloor + 4.7)
    for (let i = 0; i < 8; i++) kit.beam(foot[i]!, head[i]!, 0.28, DARK)
    kit.beam([2, height - 0.6, 2], [2, height + 5, 2], 0.14, STEEL)
    kit.beam([-2, height - 0.6, 2], [-2, height + 3.5, 2], 0.12, STEEL)
    kit.sphere(2.2, height + 0.3, -2, 1.1, [0xeeeeea, Surface.PLAIN])
    kit.box(10, 6.6, 4, 3, 1.6, 3, STEEL)
    kit.box(10, 6.6, -4, 3, 1.6, 3, STEEL)
  })
  // Beacon mount: its rotating light sits just above.
  kit.cylinder(0, height - 0.2, 0, 0.5, 0.4, 1, 8, STEEL)
  kit.beam([0, height, 0], [0, height + 2.4, 0], 0.14, STEEL)
}

/** Operations building: two storeys, `length` along z. */
export function buildOps(kit: StructureKit, length: number, depth: number, height: number): void {
  const wing = length * 0.36
  const brick: Style = [0xa9886d, Surface.CONCRETE]
  for (const s of [-1, 1]) {
    const z = s * (length - wing) / 2
    kit.box(1.5, 0, z, depth - 3, height - 1.5, wing, PALE)
    kit.box(1.5, 0, z, depth - 2.7, 1.2, wing + 0.2, brick)
    for (const y of [2.2, 5.6]) {
      kit.box(1.5, y, z, depth - 2.6, 1.8, wing - 4, GLASS)
      kit.box(1.5, y, z, depth - 8, 1.8, wing + 0.35, GLASS)
    }
    kit.box(1.5, height - 1.5, z, depth - 2, 0.9, wing + 1, [0x6c767b, Surface.PLAIN])
    kit.detail(() => {
      for (let i = 0; i < 5; i++) {
        const uz = z + (i - 2) * wing / 6
        kit.box(6 - (i % 2) * 12, height - 0.6, uz, 5, 2, 3.2, STEEL)
        kit.cylinder(6 - (i % 2) * 12, height + 1.4, uz, 1.1, 1.1, 0.4, 12, DARK)
      }
      for (let i = 0; i < 8; i++) kit.box(-depth / 2 + 2.6, 0, z + (i - 3.5) * (wing - 4) / 8, 0.6, height - 1.5, 0.5, PALE)
    })
  }
  // Central hall: taller, glazed front, with an entrance canopy.
  const hall = length - wing * 2
  kit.box(0, 0, 0, depth, height + 1.5, hall, brick)
  kit.box(-depth / 2, 0.8, 0, 0.5, height - 1, hall - 5, GLASS)
  kit.box(depth / 2, 3, 0, 0.5, 5, hall - 8, GLASS)
  kit.box(0, height + 1.5, 0, depth + 1.4, 0.6, hall + 1.4, STEEL)
  kit.box(-depth / 2 - 4, 4, 0, 8, 0.5, 16, PALE)
  for (const z of [-7, 7]) kit.cylinder(-depth / 2 - 7, 0, z, 0.35, 0.35, 4, 10, STEEL)
  kit.lamp(-depth / 2 - 4, 3.8, 0, WARM, 0.8)
  // Roof aerials and a satellite dish.
  kit.lattice(12, height + 2.1, 8, 16, 1.6, 0.5, 6, 0.18, [0xc84a30, Surface.PLAIN])
  kit.lamp(12, height + 18.6, 8, RED_LAMP, 0.5)
  kit.detail(() => {
    kit.cylinder(8, height + 2.1, -8, 0.4, 0.4, 2, 8, STEEL)
    kit.at(8, height + 4.6, -8, () => kit.cylinder(0, 0, 0, 0.4, 2.4, 0.9, 18, [0xe6e6e0, Surface.PLAIN]), 0.6, 0.8)
    kit.beam([-depth / 2 - 6, 0, 18], [-depth / 2 - 6, 13, 18], 0.18, RAIL)
    kit.box(-depth / 2 - 6, 10.6, 19.6, 0.06, 2, 3, [0x2d5fa0, Surface.PLAIN])
  })
}

function fireTruck(kit: StructureKit): void {
  const red: Style = [0xc0301f, Surface.PLAIN]
  kit.box(0.8, 0.8, 0, 8.4, 2.3, 2.7, red)
  kit.box(-4.4, 0.8, 0, 2.6, 2.7, 2.7, red)
  kit.box(-5.2, 2.1, 0, 1.2, 1.1, 2.5, GLASS)
  kit.box(0.8, 1.7, 0, 8.5, 0.3, 2.8, [0xf0efe6, Surface.PLAIN])
  kit.beam([-3, 3.6, 0], [4, 4, 0], 0.4, RAIL)
  for (const x of [-4, 1.6, 3.6]) for (const s of [-1, 1]) kit.beam([x, 0.65, s * 1.1], [x, 0.65, s * 1.4], 1.3, DARK, 10)
}

/** Fire station: `length` along z, engine bays facing the ramp on its south side. */
export function buildFireStation(kit: StructureKit, length: number, depth: number, height: number): void {
  const front = length / 2
  kit.box(0, 0, 0, depth, height - 1, length, PALE)
  kit.box(0, 0, 0, depth + 0.2, 1.2, length + 0.2, [0x8d4a38, Surface.CONCRETE])
  kit.box(0, height - 1, 0, depth + 0.8, 1, length + 0.8, [0x9c3a2a, Surface.PLAIN])
  kit.box(0, height, 0, depth - 0.4, 0.12, length - 0.4, [0x8b9091, Surface.ROOF])
  kit.detail(() => { for (const z of [-14, 0, 14]) kit.box(-6, height, z, 5, 1.8, 3.4, STEEL) })
  kit.box(0, 4, -8, depth + 0.3, 1.8, length * 0.6, GLASS)
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * depth * 0.235
    kit.box(x, 0, front + 0.1, depth * 0.19, height * 0.62, 0.3, [0xb5301f, Surface.CLADDING])
    kit.box(x, height * 0.38, front + 0.2, depth * 0.17, 0.9, 0.3, GLASS)
    kit.box(x, height * 0.62, front + 0.2, depth * 0.21, 0.4, 0.6, [0xe8e6dc, Surface.PLAIN])
    kit.lamp(x, height * 0.72, front + 0.5, WARM, 0.4)
  }
  // Hose-drying tower.
  kit.box(depth / 2 - 4, 0, -front + 5, 6, height + 9, 6, PALE)
  kit.box(depth / 2 - 4, height + 5, -front + 5, 6.2, 2, 4, GLASS)
  kit.box(depth / 2 - 4, height + 9, -front + 5, 7, 0.6, 7, [0x9c3a2a, Surface.PLAIN])
  kit.at(-depth * 0.35, 0, front + 13, () => fireTruck(kit), -Math.PI / 2)
  kit.at(depth * 0.12, 0, front + 13, () => fireTruck(kit), -Math.PI / 2)
}

/** Storage tank with a spiral stair, inside its own bund wall. */
export function buildFuelTank(kit: StructureKit, radius: number, height: number): void {
  const shell: Style = [0xdad9d0, Surface.PLAIN]
  const seam: Style = [0xb9b8ae, Surface.PLAIN]
  kit.cylinder(0, 0, 0, radius, radius, height, 32, shell)
  kit.cylinder(0, height, 0, radius + 0.15, 0.6, 1.5, 32, seam)
  const bund = radius + 3
  for (const s of [-1, 1]) {
    kit.box(s * bund, 0, 0, 0.5, 1.1, bund * 2 + 0.5, CONCRETE)
    kit.box(0, 0, s * bund, bund * 2, 1.1, 0.5, CONCRETE)
  }
  kit.beam([-radius + 0.5, 0.8, 0], [-radius - 7, 0.8, 0], 0.5, STEEL, 8)
  kit.detail(() => {
    for (let i = 1; i < 5; i++) kit.cylinder(0, height * i / 5, 0, radius + 0.06, radius + 0.06, 0.18, 32, seam)
    const at = (t: number, r: number): P3 => {
      const a = Math.PI * (0.8 + t * 1.1)
      return [Math.cos(a) * r, height * t, Math.sin(a) * r]
    }
    const rail: P3[] = []
    for (let i = 0; i <= 30; i++) {
      const p = at(i / 30, radius + 0.6)
      kit.beam(at(i / 30, radius), at(i / 30, radius + 1.1), 0.32, STEEL)
      if (i % 3 === 0) rail.push([p[0] * 1.05, p[1], p[2] * 1.05])
    }
    kit.rail(rail, YELLOW, 1.1, 2)
    const top: P3[] = Array.from({ length: 17 }, (_, i): P3 => {
      const a = i / 16 * Math.PI * 2
      return [Math.cos(a) * radius, height, Math.sin(a) * radius]
    })
    kit.rail(top, YELLOW, 1.1, 3.5)
    kit.box(-radius - 1.5, 0.3, 0, 1, 1.2, 1, [0xb5301f, Surface.PLAIN])
  })
}

/** Surveillance radar mast. The antenna turns, so it is a separate kit. */
export function buildRadarMast(kit: StructureKit, height: number): void {
  kit.box(0, 0, 0, 9, 0.6, 9, CONCRETE)
  kit.lattice(0, 0.6, 0, height - 1.4, 6, 3.4, 6, 0.4, [0xc9503a, Surface.PLAIN])
  kit.box(0, height - 0.8, 0, 6, 0.5, 6, STEEL)
  kit.rail([[-3, height - 0.3, -3], [3, height - 0.3, -3], [3, height - 0.3, 3], [-3, height - 0.3, 3], [-3, height - 0.3, -3]], YELLOW, 1.1, 2)
  kit.cylinder(0, height - 0.3, 0, 1.1, 0.8, 1.6, 14, STEEL)
  kit.box(10, 0, 0, 7, 3.2, 5, [0xb8bfae, Surface.CLADDING])
}

/** Rotating reflector: a curved mesh dish with its feed horn, turning about y. */
export function buildRadarAntenna(kit: StructureKit): void {
  const mesh: Style = [0xd9d8d0, Surface.PLAIN]
  const at = (u: number, v: number): P3 => [u * 6.5, v * 2 * Math.sqrt(1 - 0.55 * u * u), 1.6 - 1.7 * u * u - 0.45 * v * v]
  const cols = 14, rows = 4
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const u0 = i / cols * 2 - 1, u1 = (i + 1) / cols * 2 - 1, v0 = j / rows * 2 - 1, v1 = (j + 1) / rows * 2 - 1
      const c = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)] as const
      const nx = (u0 + u1) * 0.26
      kit.quad(...c, mesh, [nx, 0.1, 1])
      kit.quad(...c, [0x8e938f, Surface.PLAIN], [-nx, -0.1, -1])
    }
  }
  kit.beam([0, -1.4, 0.2], [0, 0, 1.4], 0.8, STEEL)
  kit.beam([-4.5, -0.2, 0.8], [4.5, -0.2, 0.8], 0.4, STEEL)
  kit.beam([0, -1.5, 0.8], [0, -1, -3.6], 0.3, STEEL)
  kit.box(0, -1.1, -3.6, 1.1, 0.9, 0.9, YELLOW)
}

/** Apron floodlight: a mast with a tilted bank of lamps facing east, turned by `yaw`. */
export function buildFloodPole(kit: StructureKit, height: number, yaw: number): void {
  kit.box(0, 0, 0, 1.6, 0.8, 1.6, CONCRETE)
  kit.cylinder(0, 0.8, 0, 0.42, 0.22, height - 0.8, 10, STEEL)
  kit.at(0, height, 0, () => {
    kit.box(0, -1.2, 0, 1.2, 0.2, 6, STEEL)
    for (const y of [-1, 0.1]) for (const z of [-2.4, -0.8, 0.8, 2.4]) {
      kit.box(0.5, y, z, 0.5, 0.9, 1.3, DARK)
      kit.box(0.8, y + 0.1, z, 0.12, 0.7, 1.1, [0xffc070, Surface.LAMP])
    }
  }, yaw)
}

/** Windsock on a pivot at its pole top; the sock runs along the pivot's +z. */
export function buildWindsock(material: THREE.Material): THREE.Group {
  const pivot = new THREE.Group()
  const kit = new StructureKit()
  for (let i = 0; i < 5; i++) {
    const r0 = 0.48 - i * 0.055
    kit.at(0, 0, i * 0.75, () => {
      const sides = 12
      for (let k = 0; k < sides; k++) {
        const p = (a: number, r: number, z: number): P3 => [Math.cos(a) * r, Math.sin(a) * r, z]
        const a0 = k / sides * Math.PI * 2, a1 = (k + 1) / sides * Math.PI * 2
        const n: P3 = [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2), 0]
        const style: Style = [i % 2 ? 0xf2f0e6 : 0xff6a00, Surface.PLAIN]
        const c = [p(a0, r0, 0), p(a1, r0, 0), p(a1, r0 - 0.055, 0.75), p(a0, r0 - 0.055, 0.75)] as const
        kit.quad(...c, style, n)
        kit.quad(...c, style, [-n[0], -n[1], 0])
      }
    })
  }
  kit.mount(pivot, 'sock', 0, 0, 0, material, Infinity)
  return pivot
}

export function aimWindsock(pivot: THREE.Object3D, windNorth: number, windEast: number): void {
  const speed = Math.hypot(windNorth, windEast)
  // Points downwind; full extension at ~15 kt, hanging limp in calm air.
  const lift = Math.min(1, speed / 7.7) * (Math.PI / 2 - 0.1)
  // three: x = E, z = -N; turns the pivot's +z axis toward where the wind goes.
  const yaw = speed > 0.05 ? Math.atan2(windEast, -windNorth) : 0
  pivot.rotation.set(0, 0, 0)
  pivot.rotateY(yaw)
  pivot.rotateX(Math.PI / 2 - 0.1 - lift)
}
