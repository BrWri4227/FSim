/**
 * Runs the scenery's own structure builders, but keeps the simple shapes they
 * are made of instead of baking a mesh. What is drawn is therefore what is
 * solid. Left out: the close-up detail layer (railings, bracing, bridge
 * hangers), lamps, and flat sheets such as floors, roads and paint.
 *
 * Every solid is a convex block, so a swept test is one exact clip.
 * Frame as in StructureKit: +x east, +y up, +z south.
 */
import * as THREE from 'three'
import { StructureKit, type P3 } from './structures/StructureKit'

export interface Bounds { min: P3; max: P3 }

export interface Solid {
  bounds: Bounds
  /** Outward faces, four numbers each: normal x, y, z and distance from the origin. */
  planes: Float64Array
}

/** Sheets no thicker than this (m) are paint, floors and road surface. */
const FLAT_M = 0.15

const UP = new THREE.Vector3(0, 1, 0)
const BOX_FACES = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]

export class ColliderKit extends StructureKit {
  readonly solids: Solid[] = []
  private place = new THREE.Matrix4()

  override detail(): void { /* not solid */ }
  override lamp(): void { /* not solid */ }
  override quad(): void { /* surface dressing, not solid */ }

  override at(x: number, y: number, z: number, fn: () => void, yaw = 0, tilt = 0): void {
    const outer = this.place
    this.place = outer.clone()
      .multiply(new THREE.Matrix4().makeTranslation(x, y, z))
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeRotationZ(tilt))
    fn()
    this.place = outer
  }

  override box(x: number, y: number, z: number, w: number, h: number, d: number): void {
    if (h <= FLAT_M) return
    const ring = (at: number): P3[] => [
      [x - w / 2, at, z - d / 2], [x + w / 2, at, z - d / 2], [x + w / 2, at, z + d / 2], [x - w / 2, at, z + d / 2],
    ]
    this.block([...ring(y), ...ring(y + h)], BOX_FACES)
  }

  override cylinder(
    x: number, y: number, z: number, r0: number, r1: number, h: number, sides: number, _style?: unknown, turn = 0,
  ): void {
    const ring = (r: number, at: number): P3[] => Array.from({ length: sides }, (_, i): P3 => {
      const a = i / sides * Math.PI * 2 + turn
      return [x + Math.sin(a) * r, at, z + Math.cos(a) * r]
    })
    this.tube(ring(r0, y), ring(r1, y + h))
  }

  override beam(a: P3, b: P3, thickness: number, _style?: unknown, sides = 0): void {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    if (dir.length() < 1e-6) return
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize())
    // Square section has its corners at 45 degrees; a round one starts on z like three's cylinder.
    const n = sides || 4, r = sides ? thickness / 2 : thickness * Math.SQRT1_2, turn = sides ? 0 : Math.PI / 4
    const ring = (at: P3): P3[] => Array.from({ length: n }, (_, i): P3 => {
      const angle = i / n * Math.PI * 2 + turn
      const v = new THREE.Vector3(Math.sin(angle) * r, 0, Math.cos(angle) * r).applyQuaternion(q)
      return [at[0] + v.x, at[1] + v.y, at[2] + v.z]
    })
    this.tube(ring(a), ring(b))
  }

  override prism(profile: ReadonlyArray<readonly [z: number, y: number]>, x0: number, x1: number): void {
    const slab = (points: ReadonlyArray<readonly [number, number]>): void =>
      this.tube(points.map(([z, y]): P3 => [x0, y, z]), points.map(([z, y]): P3 => [x1, y, z]))
    if (isConvex(profile)) { slab(profile); return }
    // Same fan about the middle that the model is drawn with.
    const mid = [0, 1].map(k => profile.reduce((t, p) => t + p[k as 0 | 1], 0) / profile.length) as [number, number]
    profile.forEach((p, i) => {
      const q = profile[(i + 1) % profile.length]!
      if (Math.abs(turnOf(mid, p, q)) > 1e-6) slab([mid, p, q])
    })
  }

  override arch(
    x0: number, x1: number, y: number, halfW: number, rise: number, thick: number,
    _outer?: unknown, _inner?: unknown, segments = 20,
  ): void {
    const at = (i: number, inset: number): [number, number] => {
      const a = i / segments * Math.PI
      return [Math.cos(a) * (halfW - inset), y + Math.sin(a) * (rise - inset)]
    }
    for (let i = 0; i < segments; i++) this.prism([at(i, 0), at(i + 1, 0), at(i + 1, thick), at(i, thick)], x0, x1)
  }

  /** Block between two matching end faces. */
  private tube(from: P3[], to: P3[]): void {
    const n = from.length
    const faces = [from.map((_, i) => i), from.map((_, i) => n + i)]
    for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + (i + 1) % n, n + i])
    this.block([...from, ...to], faces)
  }

  private block(corners: readonly P3[], faces: ReadonlyArray<readonly number[]>): void {
    const points = corners.map(c => new THREE.Vector3(c[0], c[1], c[2]).applyMatrix4(this.place))
    const box = new THREE.Box3().setFromPoints(points)
    const middle = points.reduce((t, p) => t.add(p), new THREE.Vector3()).divideScalar(points.length)
    const planes: number[] = []
    for (const face of faces) {
      // Newell's sum copes with repeated corners, such as a cone's tip.
      const n = new THREE.Vector3()
      face.forEach((k, i) => { n.add(new THREE.Vector3().crossVectors(
        points[k]!.clone().sub(middle), points[face[(i + 1) % face.length]!]!.clone().sub(middle))) })
      if (n.length() < 1e-9) continue
      n.normalize()
      let d = n.dot(points[face[0]!]!)
      if (n.dot(middle) > d) { n.negate(); d = -d }
      planes.push(n.x, n.y, n.z, d)
    }
    this.solids.push({
      bounds: { min: box.min.toArray(), max: box.max.toArray() },
      planes: Float64Array.from(planes),
    })
  }
}

function turnOf(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): number {
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
}

function isConvex(p: ReadonlyArray<readonly [number, number]>): boolean {
  const distinct = p.filter((v, i) => {
    const next = p[(i + 1) % p.length]!
    return Math.hypot(v[0] - next[0], v[1] - next[1]) > 1e-6
  })
  let sign = 0
  for (let i = 0; i < distinct.length; i++) {
    const t = turnOf(distinct[i]!, distinct[(i + 1) % distinct.length]!, distinct[(i + 2) % distinct.length]!)
    if (Math.abs(t) < 1e-6) continue
    if (sign !== 0 && Math.sign(t) !== sign) return false
    sign = Math.sign(t)
  }
  return true
}
