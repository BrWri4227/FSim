import { apronCrew } from './GroundCrew'
import { FIELDS, HOME } from './Fields'
/**
 * Background activity at the home airbase (roadmap item 19).
 *
 * A few service vehicles drive a loop on the main apron, east of the parked
 * jets. The loop never touches a taxiway or the runway, so training flights
 * are never blocked. The runway check below drives the HUD occupancy cue and
 * the optional tower calls.
 */
import * as THREE from 'three'
import { RUNWAY_ELEV_M } from './TerrainHeight'
import { RWY_HALF_W } from './airbase/AirbaseLayout'
import type { Vec3 } from '../types/common'
import type { PoseVisitor } from './DrawPoses'

/** Service road behind the stands: north/south legs and short east/west turns. */
export const SERVICE_LOOP: ReadonlyArray<readonly [number, number]> = [
  [-280, 520], [660, 520], [660, 565], [-280, 565],
]

const VEHICLES = [
  { color: 0xd9c13a, size: [2.5, 2.4, 7.5], speed: 6, start: 0 },     // fuel truck
  { color: 0xe0e0e0, size: [1.9, 1.6, 4.2], speed: 8, start: 0.35 },  // follow-me car
  { color: 0x3a6fd9, size: [2.2, 1.4, 3.6], speed: 4.5, start: 0.7 }, // tug
] as const

function loopLength(): number {
  let total = 0
  for (let i = 0; i < SERVICE_LOOP.length; i++) {
    const a = SERVICE_LOOP[i]!
    const b = SERVICE_LOOP[(i + 1) % SERVICE_LOOP.length]!
    total += Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  return total
}
const LOOP_M = loopLength()

/** Position and heading (radians, NED) at a distance along the loop. */
export function pointOnLoop(distanceM: number): { n: number; e: number; heading: number } {
  let d = ((distanceM % LOOP_M) + LOOP_M) % LOOP_M
  for (let i = 0; i < SERVICE_LOOP.length; i++) {
    const a = SERVICE_LOOP[i]!
    const b = SERVICE_LOOP[(i + 1) % SERVICE_LOOP.length]!
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (d <= len) {
      const t = d / len
      return { n: a[0] + (b[0] - a[0]) * t, e: a[1] + (b[1] - a[1]) * t, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) }
    }
    d -= len
  }
  return { n: SERVICE_LOOP[0]![0], e: SERVICE_LOOP[0]![1], heading: 0 }
}

/** True when any of the positions is on the runway surface, below 20 m. */
export function runwayOccupied(positions: readonly Vec3[], field = HOME): boolean {
  return positions.some(([n, e, d]) =>
    Math.abs(n - field.north) <= field.half && Math.abs(e - field.east) <= RWY_HALF_W + 10 && -d - field.elevation < 20)
}

export class AirfieldLife {
  private readonly crews = FIELDS.map(apronCrew)
  private time = 0
  private group = new THREE.Group()
  private meshes: THREE.Mesh[] = []
  private distance: number[] = []

  constructor(private scene: THREE.Scene) {
    for (const v of VEHICLES) {
      const geo = new THREE.BoxGeometry(v.size[0], v.size[1], v.size[2])
      geo.translate(0, v.size[1] / 2 + 0.3, 0)
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: v.color, roughness: 0.6 }))
      // Amber roof beacon so vehicles read at a distance.
      const beacon = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.25, 0.5),
        new THREE.MeshBasicMaterial({ color: 0xffa020 }),
      )
      beacon.position.y = v.size[1] + 0.45
      mesh.add(beacon)
      this.group.add(mesh)
      this.meshes.push(mesh)
      this.distance.push(v.start * LOOP_M)
    }
    this.group.add(...this.crews.map(c => c.mesh))
    scene.add(this.group)
    this.update(0)
  }

  update(dt: number, position?: Vec3): void {
    this.time += dt
    for (const crew of this.crews) {
      const p = crew.mesh.position
      crew.mesh.visible = !position || Math.hypot(position[0] + p.z, position[1] - p.x, position[2] + p.y) < 1500
      if (crew.mesh.visible) crew.update(this.time)
    }
    this.meshes.forEach((mesh, i) => {
      this.distance[i]! += VEHICLES[i]!.speed * dt
      const p = pointOnLoop(this.distance[i]!)
      mesh.position.set(p.e, RUNWAY_ELEV_M, -p.n)
      // Box length lies along three's z (south). Heading 0 = north = -z.
      mesh.rotation.y = Math.PI - p.heading
    })
  }

  visitMovers(v: PoseVisitor): void {
    for (const mesh of this.meshes) v.object(mesh)
  }

  dispose(): void {
    for (const crew of this.crews) crew.mesh.dispose()
    this.scene.remove(this.group)
    this.group.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    })
  }
}
