import * as THREE from 'three'

/**
 * Building blocks for scenery structures.
 *
 * Parts are baked into one vertex-coloured mesh per layer, so a bridge of a
 * thousand beams costs two draws. The base layer is always drawn; the detail
 * layer (hangers, railings, road paint) switches off with distance.
 *
 * Local frame: +x east, +y up, +z south.
 */

/** What a part is made of; picks its pattern in the shared shader. */
export const Surface = {
  PLAIN: 0,
  /** Poured concrete: formwork lines and rain streaks. */
  CONCRETE: 1,
  /** Ribbed wall cladding. */
  CLADDING: 2,
  /** Metal roof sheets, seams running across x. */
  ROOF: 3,
  /** Inside of a lit building: glows at night. */
  INTERIOR: 4,
  /** Glazing: divided into panes, some of them lit at night. */
  WINDOW: 5,
  /** A lamp: bright at night, faint by day. */
  LAMP: 6,
  ASPHALT: 7,
} as const

export type Style = readonly [color: number, surface: number]
export type P3 = readonly [x: number, y: number, z: number]

export interface Glow { x: number; y: number; z: number; color: number }

class Layer {
  readonly position: number[] = []
  readonly normal: number[] = []
  readonly color: number[] = []
  readonly surface: number[] = []

  mesh(material: THREE.Material): THREE.Mesh | null {
    if (this.position.length === 0) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3))
    g.setAttribute('surface', new THREE.Float32BufferAttribute(this.surface, 1))
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}

const UNIT_BOX = new THREE.BoxGeometry().toNonIndexed()
const UP = new THREE.Vector3(0, 1, 0)
const _m = new THREE.Matrix4()
const _n = new THREE.Matrix3()
const _v = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _c = new THREE.Color()

export class StructureKit {
  /** Lamps that should also carry a night glow, in this kit's frame. */
  readonly glows: Glow[] = []
  private readonly base = new Layer()
  private readonly fine = new Layer()
  private layer = this.base
  private frame = new THREE.Matrix4()

  /** Parts added inside `fn` are only drawn up close. */
  detail(fn: () => void): void {
    const outer = this.layer
    this.layer = this.fine
    fn()
    this.layer = outer
  }

  /** Build inside a moved and turned frame: yaw about y, then tilt about z. */
  at(x: number, y: number, z: number, fn: () => void, yaw = 0, tilt = 0): void {
    const outer = this.frame
    this.frame = outer.clone()
      .multiply(new THREE.Matrix4().makeTranslation(x, y, z))
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeRotationZ(tilt))
    fn()
    this.frame = outer
  }

  /** Box centred on (x, z) standing on `y`: w along x, h up, d along z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, style: Style): void {
    _m.makeScale(w, h, d).setPosition(x, y + h / 2, z)
    this.bake(UNIT_BOX, _m, style)
  }

  /** Upright cylinder or cone standing on `y`. Up to eight sides stay faceted. */
  cylinder(x: number, y: number, z: number, r0: number, r1: number, h: number, sides: number, style: Style, turn = 0): void {
    let g: THREE.BufferGeometry = new THREE.CylinderGeometry(r1, r0, h, sides).toNonIndexed()
    if (sides <= 8) g.computeVertexNormals()
    _m.makeRotationY(turn).setPosition(x, y + h / 2, z)
    this.bake(g, _m, style)
    g.dispose()
  }

  /** Straight member from a to b; square section, or round when `sides` is set. */
  beam(a: P3, b: P3, thickness: number, style: Style, sides = 0): void {
    _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const length = _v.length()
    if (length < 1e-6) return
    _q.setFromUnitVectors(UP, _v.divideScalar(length))
    _s.set(thickness, length, thickness)
    _m.compose(_v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _s)
    if (!sides) { this.bake(UNIT_BOX, _m, style); return }
    const g = new THREE.CylinderGeometry(0.5, 0.5, 1, sides, 1, true).toNonIndexed()
    this.bake(g, _m, style)
    g.dispose()
  }

  sphere(x: number, y: number, z: number, r: number, style: Style): void {
    const g = new THREE.SphereGeometry(r, 14, 9).toNonIndexed()
    this.bake(g, _m.makeTranslation(x, y, z), style)
    g.dispose()
  }

  /** Four corners in order round the face, wound to agree with the normal(s). */
  quad(a: P3, b: P3, c: P3, d: P3, style: Style, normals: P3 | readonly [P3, P3, P3, P3]): void {
    const each = (typeof normals[0] === 'number' ? [normals, normals, normals, normals] : normals) as readonly [P3, P3, P3, P3]
    const u = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])
    const w = new THREE.Vector3(d[0] - b[0], d[1] - b[1], d[2] - b[2])
    const face = u.cross(w)
    const mean = new THREE.Vector3()
    for (const n of each) mean.add(_v.set(n[0], n[1], n[2]))
    const corners = [a, b, c, d]
    const order = face.dot(mean) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
    this.push(order.map(i => corners[i]!), order.map(i => each[i]!), style)
  }

  /** Convex (z, y) profile extruded along x. */
  prism(profile: ReadonlyArray<readonly [z: number, y: number]>, x0: number, x1: number, style: Style): void {
    const count = profile.length
    const cz = profile.reduce((t, p) => t + p[0], 0) / count
    const cy = profile.reduce((t, p) => t + p[1], 0) / count
    for (let i = 0; i < count; i++) {
      const [z0, y0] = profile[i]!, [z1, y1] = profile[(i + 1) % count]!
      if (z0 === z1 && y0 === y1) continue
      let ny = z1 - z0, nz = -(y1 - y0)
      if (ny * ((y0 + y1) / 2 - cy) + nz * ((z0 + z1) / 2 - cz) < 0) { ny = -ny; nz = -nz }
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], style, [0, ny, nz])
      for (const [x, nx] of [[x0, -1], [x1, 1]] as const) {
        this.quad([x, cy, cz], [x, y0, z0], [x, y1, z1], [x, cy, cz], style, [nx, 0, 0])
      }
    }
  }

  /**
   * Arched shell along x with a smooth outside, from `y`. `inner` lines the
   * inside; the ends show the shell's thickness.
   */
  arch(x0: number, x1: number, y: number, halfW: number, rise: number, thick: number, outer: Style, inner: Style, segments = 20): void {
    const at = (i: number, inset: number) => {
      const a = i / segments * Math.PI
      const w = halfW - inset, r = rise - inset
      const n = _v.set(0, Math.sin(a) / r, Math.cos(a) / w).normalize()
      return { z: Math.cos(a) * w, y: y + Math.sin(a) * r, n: [0, n.y, n.z] as P3, back: [0, -n.y, -n.z] as P3 }
    }
    for (let i = 0; i < segments; i++) {
      const a = at(i, 0), b = at(i + 1, 0), c = at(i, thick), d = at(i + 1, thick)
      this.quad([x0, a.y, a.z], [x1, a.y, a.z], [x1, b.y, b.z], [x0, b.y, b.z], outer, [a.n, a.n, b.n, b.n])
      this.quad([x0, c.y, c.z], [x1, c.y, c.z], [x1, d.y, d.z], [x0, d.y, d.z], inner, [c.back, c.back, d.back, d.back])
      for (const [x, nx] of [[x0, -1], [x1, 1]] as const) {
        this.quad([x, a.y, a.z], [x, b.y, b.z], [x, d.y, d.z], [x, c.y, c.z], outer, [nx, 0, 0])
      }
    }
  }

  /** Solid arched wall, `x0` to `x1`, filling an arch. */
  archWall(x0: number, x1: number, y: number, halfW: number, rise: number, style: Style, segments = 20): void {
    const profile: Array<[number, number]> = []
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI
      profile.push([Math.cos(a) * halfW, y + Math.sin(a) * rise])
    }
    this.prism(profile, x0, x1, style)
  }

  /** Square lattice mast standing on `y`, `w0` wide at the foot and `w1` at the top. */
  lattice(x: number, y: number, z: number, h: number, w0: number, w1: number, bays: number, leg: number, style: Style): void {
    const half = (t: number) => (w0 + (w1 - w0) * t) / 2
    const corner = (i: number, t: number): P3 => {
      const r = half(t)
      return [x + (i === 0 || i === 3 ? -r : r), y + h * t, z + (i < 2 ? -r : r)]
    }
    for (let i = 0; i < 4; i++) this.beam(corner(i, 0), corner(i, 1), leg, style)
    this.detail(() => {
      for (let b = 0; b < bays; b++) {
        const t0 = b / bays, t1 = (b + 1) / bays
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4
          this.beam(corner(i, t1), corner(j, t1), leg * 0.6, style)
          this.beam(corner(i, t0), corner(j, t1), leg * 0.5, style)
          this.beam(corner(j, t0), corner(i, t1), leg * 0.5, style)
        }
      }
    })
  }

  /** Handrail along a path: two rails and posts. Detail only. */
  rail(path: readonly P3[], style: Style, height = 1.1, spacing = 3): void {
    this.detail(() => {
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i]!, b = path[i + 1]!
        for (const h of [height, height * 0.5]) this.beam([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.09, style)
        const posts = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / spacing))
        for (let p = 0; p <= posts; p++) {
          const t = p / posts
          const foot: P3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
          this.beam(foot, [foot[0], foot[1] + height, foot[2]], 0.09, style)
        }
      }
    })
  }

  /** Lamp fixture plus its night glow. */
  lamp(x: number, y: number, z: number, color: number, size = 0.6): void {
    this.box(x, y - size / 2, z, size, size, size, [color, Surface.LAMP])
    _v.set(x, y, z).applyMatrix4(this.frame)
    this.glows.push({ x: _v.x, y: _v.y, z: _v.z, color })
  }

  /** Bake into meshes at a world position. The detail layer shows within `detailM`. */
  mount(parent: THREE.Object3D, name: string, x: number, y: number, z: number, material: THREE.Material, detailM: number): THREE.Group {
    const group = new THREE.Group()
    group.name = name
    group.position.set(x, y, z)
    const base = this.base.mesh(material)
    if (base) group.add(base)
    const fine = this.fine.mesh(material)
    if (fine) {
      // LOD picks by each camera's own distance, so the pod camera is right too.
      const lod = new THREE.LOD()
      lod.addLevel(fine, 0)
      lod.addLevel(new THREE.Object3D(), detailM)
      group.add(lod)
    }
    parent.add(group)
    return group
  }

  private bake(g: THREE.BufferGeometry, m: THREE.Matrix4, style: Style): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    const world = m.clone().premultiply(this.frame)
    _n.getNormalMatrix(world)
    const { position, normal } = this.layer
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(world)
      position.push(_v.x, _v.y, _v.z)
      _v.fromBufferAttribute(n, i).applyMatrix3(_n).normalize()
      normal.push(_v.x, _v.y, _v.z)
    }
    this.paint(p.count, style)
  }

  private push(points: P3[], normals: P3[], style: Style): void {
    const { position, normal } = this.layer
    points.forEach((p, i) => {
      _v.set(p[0], p[1], p[2]).applyMatrix4(this.frame)
      position.push(_v.x, _v.y, _v.z)
      const n = normals[i]!
      _v.set(n[0], n[1], n[2]).transformDirection(this.frame)
      normal.push(_v.x, _v.y, _v.z)
    })
    this.paint(points.length, style)
  }

  private paint(count: number, style: Style): void {
    _c.setHex(style[0])
    for (let i = 0; i < count; i++) {
      this.layer.color.push(_c.r, _c.g, _c.b)
      this.layer.surface.push(style[1])
    }
  }
}
