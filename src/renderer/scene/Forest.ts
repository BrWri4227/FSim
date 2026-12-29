import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  airfieldClearance,
  forestDensity,
  sampleTerrainHeightM,
  smoothstep,
  SHORE_ELEV_M,
  TREELINE_M,
} from './TerrainHeight'
import { landmarkFootprint } from './structures/landmarks'
import { applyTerrainLighting } from './TerrainShading'

/**
 * Instanced trees scattered over the forest mask near the camera.
 *
 * The world is cut into fixed cells; each cell's trees are placed from a
 * global jittered grid with a hash per grid point, so a cell rebuilds to the
 * same trees every time and neighbouring cells never overlap. Cells beyond
 * mid-range carry a deterministic subset of the trees, so closing in only adds
 * trees — nothing already standing moves or pops.
 *
 * Beyond the radius the ground's own forest colouring (same mask) carries on.
 */

export interface ForestQuality {
  /** Trees drawn out to this range, m. */
  radiusM: number
  /** Trees cast shadow-map shadows. */
  shadows: boolean
  /** Cells further off than this draw their trees from a few triangles each, m. */
  detailM: number
}

const CELL_M = 2000
const SPACING_M = 20
const BUILD_BUDGET_MS = 2
/** Fraction of the radius inside which cells carry every tree. */
const NEAR_FRACTION = 0.5
/** Share of trees kept in far cells. */
const FAR_KEEP = 0.4
/** Moving this far between updates is a respawn or teleport, not flying, m. */
const JUMP_M = 4000
/** Slack on the detail range, so a cell on the edge does not flicker between models, m. */
const DETAIL_SLACK_M = 150
/** Sparse lone trees on open ground. */
const LONE_TREE_DENSITY = 0.012

function hash3(ix: number, iy: number, s: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 2147483647)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h & 0xffffff) / 0xffffff
}

// ── Tree geometry ───────────────────────────────────────────────────────────

function paint(geo: THREE.BufferGeometry, bottom: THREE.Color, top: THREE.Color): THREE.BufferGeometry {
  geo.computeBoundingBox()
  const bb = geo.boundingBox!
  const pos = geo.attributes.position as THREE.BufferAttribute
  const col = new Float32Array(pos.count * 3)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - bb.min.y) / Math.max(1e-3, bb.max.y - bb.min.y)
    c.copy(bottom).lerp(top, t)
    col[i * 3] = c.r
    col[i * 3 + 1] = c.g
    col[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return geo
}

// THREE.Color(hex) already converts sRGB hex into the linear working space.
const lin = (hex: number): THREE.Color => new THREE.Color(hex)

function stripUVs(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.deleteAttribute('uv')
  return geo.index ? geo.toNonIndexed() : geo
}

/** ~13 m conifer: trunk plus three stacked cones. */
function buildConiferGeometry(): THREE.BufferGeometry {
  const bark = lin(0x3b2c20)
  const trunk = paint(new THREE.CylinderGeometry(0.2, 0.32, 4.5, 5).translate(0, 0.75, 0), bark, bark)
  const dark = lin(0x1c2b17)
  const mid = lin(0x2a3f22)
  const light = lin(0x3b552c)
  const c1 = paint(new THREE.ConeGeometry(2.7, 6.5, 7, 1, false).translate(0, 2.4 + 3.25, 0), dark, mid)
  const c2 = paint(new THREE.ConeGeometry(2.05, 5.6, 7, 1, true).translate(0, 5.6 + 2.8, 0), dark, mid)
  const c3 = paint(new THREE.ConeGeometry(1.35, 4.8, 7, 1, true).translate(0, 8.6 + 2.4, 0), mid, light)
  return mergeGeometries([trunk, c1, c2, c3].map(stripUVs))!
}

/** ~11 m broadleaf: trunk plus two soft blobs of crown. */
function buildBroadleafGeometry(): THREE.BufferGeometry {
  const bark = lin(0x45362a)
  const trunk = paint(new THREE.CylinderGeometry(0.22, 0.36, 5.5, 5).translate(0, 1.25, 0), bark, bark)
  const blob = (r: THREE.Vector3, at: THREE.Vector3, bottom: THREE.Color, top: THREE.Color): THREE.BufferGeometry => {
    const g = new THREE.IcosahedronGeometry(1, 0)
    // Smooth, outward normals so the low-poly crown shades like a rounded mass.
    const p = g.attributes.position as THREE.BufferAttribute
    const n = g.attributes.normal as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i), p.getY(i) * 1.3 + 0.25, p.getZ(i)).normalize()
      n.setXYZ(i, v.x, v.y, v.z)
    }
    g.scale(r.x, r.y, r.z).translate(at.x, at.y, at.z)
    return paint(g, bottom, top)
  }
  const c1 = blob(new THREE.Vector3(3.6, 3.0, 3.6), new THREE.Vector3(0, 6.8, 0), lin(0x273b18), lin(0x48652b))
  const c2 = blob(new THREE.Vector3(2.5, 2.2, 2.5), new THREE.Vector3(1.0, 8.9, -0.6), lin(0x30481d), lin(0x557535))
  return mergeGeometries([trunk, c1, c2].map(stripUVs))!
}

/** Conifer seen from far off: the outline of the three tiers, no trunk. */
function buildFarConifer(): THREE.BufferGeometry {
  const cone = paint(new THREE.ConeGeometry(2.6, 11, 5, 1, true).translate(0, 2.4 + 5.5, 0), lin(0x1c2b17), lin(0x33492a))
  return stripUVs(cone)
}

/** Broadleaf seen from far off: both blobs of crown as one. */
function buildFarBroadleaf(): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(1, 0)
  const p = g.attributes.position as THREE.BufferAttribute
  const n = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i) * 1.3 + 0.25, p.getZ(i)).normalize()
    n.setXYZ(i, v.x, v.y, v.z)
  }
  return stripUVs(paint(g.scale(3.7, 3.8, 3.7).translate(0.3, 7.3, -0.2), lin(0x273b18), lin(0x50702f)))
}

/** Conifer shadow: one closed cone over all three tiers. */
function buildConiferShadow(): THREE.BufferGeometry {
  // Built by hand: ConeGeometry adds a zero-area triangle for every side.
  const sides = 5
  const rim = (i: number): number[] => {
    const a = (i / sides) * Math.PI * 2
    return [Math.sin(a) * 2.6, 2.4, Math.cos(a) * 2.6]
  }
  const v: number[] = []
  for (let i = 0; i < sides; i++) v.push(...rim(i), ...rim(i + 1), 0, 13.4, 0)
  for (let i = 1; i < sides - 1; i++) v.push(...rim(0), ...rim(i + 1), ...rim(i))
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  geo.computeVertexNormals()
  return geo
}

/** Broadleaf shadow: one closed eight-sided crown. */
function buildBroadleafShadow(): THREE.BufferGeometry {
  return stripUVs(new THREE.OctahedronGeometry(1, 0).scale(3.9, 3.7, 3.9).translate(0.2, 7.2, 0))
}

/**
 * A tree with its shadow shape stored after it in the same buffers. Only the
 * tree is drawn normally; the hooks switch the draw range over for the shadow
 * pass. Every tree near the camera is drawn into the shadow map each
 * frame, where a tree is a few texels across: casting the full ~65 triangles
 * cost several times more than the rest of the frame.
 */
interface TreeModel {
  geo: THREE.BufferGeometry
  beforeShadow: () => void
  afterShadow: () => void
}

function treeModel(tree: THREE.BufferGeometry, shadow: THREE.BufferGeometry): TreeModel {
  const black = new THREE.Color(0, 0, 0)
  const treeVerts = tree.getAttribute('position').count
  const shadowVerts = shadow.getAttribute('position').count
  // Welding shares each corner between its triangles, so the GPU shades it once.
  // The index keeps the triangle order, so the draw ranges below still hold.
  const geo = mergeVertices(mergeGeometries([tree, paint(shadow, black, black)])!)
  tree.dispose()
  shadow.dispose()
  const afterShadow = (): void => geo.setDrawRange(0, treeVerts)
  afterShadow()
  return { geo, beforeShadow: () => geo.setDrawRange(treeVerts, shadowVerts), afterShadow }
}

function useModel(mesh: THREE.InstancedMesh, model: TreeModel): void {
  mesh.geometry = model.geo
  mesh.onBeforeShadow = model.beforeShadow
  mesh.onAfterShadow = model.afterShadow
}

// ── Cells ───────────────────────────────────────────────────────────────────

interface CellSpec { key: string; ix: number; iz: number; far: boolean; dist: number }

interface CellData { conifer: number[]; coniferCol: number[]; broad: number[]; broadCol: number[] }

interface Cell { ix: number; iz: number; detailed: boolean; conifer: THREE.InstancedMesh | null; broad: THREE.InstancedMesh | null }

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)

function* buildCell(spec: CellSpec, out: { data: CellData | null }): Generator<void, void, void> {
  const data: CellData = { conifer: [], coniferCol: [], broad: [], broadCol: [] }
  const n = CELL_M / SPACING_M
  const gx0 = spec.ix * n
  const gz0 = spec.iz * n
  for (let j = 0; j < n; j++) {
    const gz = gz0 + j
    for (let i = 0; i < n; i++) {
      const gx = gx0 + i
      const r = hash3(gx, gz, 1)
      if (spec.far && hash3(gx, gz, 7) > FAR_KEEP) continue
      const x = (gx + 0.5 + (hash3(gx, gz, 2) - 0.5) * 0.9) * SPACING_M
      const z = (gz + 0.5 + (hash3(gx, gz, 3) - 0.5) * 0.9) * SPACING_M
      const N = -z
      const E = x
      const h = sampleTerrainHeightM(N, E)
      if (h < SHORE_ELEV_M + 6 || h > TREELINE_M || landmarkFootprint(N, E)) continue
      // Upper bound with a flat slope first; only pay for the slope samples
      // when this point could hold a tree.
      const fMax = Math.max(forestDensity(N, E, h, 0), LONE_TREE_DENSITY)
      if (r >= fMax) continue
      const hx = sampleTerrainHeightM(N, E + 8)
      const hz = sampleTerrainHeightM(N - 8, E)
      const ny = 1 / Math.hypot((hx - h) / 8, 1, (hz - h) / 8)
      const slope = 1 - ny
      const f = forestDensity(N, E, h, slope)
      const lone = LONE_TREE_DENSITY * (1 - smoothstep(0.3, 0.5, slope)) * airfieldClearance(N * 0.6, E * 0.5)
      if (r >= Math.max(f, lone)) continue

      const coniferChance = 0.15 + 0.8 * smoothstep(250, 1150, h) + (hash3(gx >> 4, gz >> 4, 9) - 0.5) * 0.5
      const isConifer = hash3(gx, gz, 4) < coniferChance
      const size = isConifer
        ? 0.95 + hash3(gx, gz, 5) * 0.85
        : 0.9 + hash3(gx, gz, 5) * 0.6
      // Lone trees grow a bit wider.
      const wide = f < 0.05 ? 1.2 : 1.0
      _p.set(x, h - 0.7, z)
      _q.setFromAxisAngle(_up, hash3(gx, gz, 6) * Math.PI * 2)
      _s.set(size * wide * (0.9 + hash3(gx, gz, 8) * 0.2), size, size * wide)
      _m.compose(_p, _q, _s)
      const tint = 0.78 + hash3(gx, gz, 10) * 0.4
      const warm = (hash3(gx, gz, 11) - 0.5) * 0.18
      if (isConifer) {
        data.conifer.push(..._m.elements)
        data.coniferCol.push(tint * (1 + warm * 0.5), tint, tint * (1 - warm))
      } else {
        data.broad.push(..._m.elements)
        data.broadCol.push(tint * (1 + warm), tint * (1 + warm * 0.3), tint * (1 - warm))
      }
    }
    if ((j & 3) === 3) yield
  }
  out.data = data
}

interface Job { spec: CellSpec; gen: Generator<void, void, void>; out: { data: CellData | null } }

export class Forest {
  private readonly scene: THREE.Scene
  private readonly group = new THREE.Group()
  private readonly conifer = treeModel(buildConiferGeometry(), buildConiferShadow())
  private readonly broadleaf = treeModel(buildBroadleafGeometry(), buildBroadleafShadow())
  private readonly farConifer = treeModel(buildFarConifer(), buildConiferShadow())
  private readonly farBroadleaf = treeModel(buildFarBroadleaf(), buildBroadleafShadow())
  private readonly material: THREE.MeshStandardMaterial
  /** Where the last update looked from; null until the first. */
  private lastCam: THREE.Vector3 | null = null
  private readonly cells = new Map<string, Cell>()
  private readonly jobs = new Map<string, Job>()
  private quality: ForestQuality

  constructor(scene: THREE.Scene, quality: ForestQuality, initialCamera?: THREE.Vector3) {
    this.scene = scene
    this.quality = quality
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
    })
    applyTerrainLighting(this.material, { perInstance: true, cacheKey: 'fsim-forest' })
    this.group.name = 'forest'
    scene.add(this.group)
    if (initialCamera) this.update(initialCamera, true)
  }

  /** Total tree instances currently drawn (debug readout). */
  get treeCount(): number {
    let n = 0
    for (const c of this.cells.values()) n += (c.conifer?.count ?? 0) + (c.broad?.count ?? 0)
    return n
  }

  update(cam: THREE.Vector3, immediate = false): void {
    if (this.quality.radiusM <= 0) return
    const want = this.selectCells(cam)
    const wantKeys = new Set(want.map(c => c.key))

    for (const spec of want) {
      const cell = this.cells.get(spec.key)
      if (cell) {
        this.setDetail(cell, spec.dist < this.quality.detailM + (cell.detailed ? DETAIL_SLACK_M : 0))
        continue
      }
      if (!this.jobs.has(spec.key)) {
        const out = { data: null as CellData | null }
        this.jobs.set(spec.key, { spec, gen: buildCell(spec, out), out })
      }
    }
    for (const k of this.jobs.keys()) if (!wantKeys.has(k)) this.jobs.delete(k)

    // Only a jump builds everything at once. Descending into range also finds
    // most cells missing, and building them in one frame froze the game.
    const syncAll = immediate || !this.lastCam || this.lastCam.distanceTo(cam) > JUMP_M
    this.lastCam = (this.lastCam ?? new THREE.Vector3()).copy(cam)
    const t0 = performance.now()
    const order = [...this.jobs.values()].sort((a, b) => a.spec.dist - b.spec.dist)
    for (const job of order) {
      while (syncAll || performance.now() - t0 < BUILD_BUDGET_MS) {
        if (job.gen.next().done) { this.finish(job); break }
      }
      if (!syncAll && performance.now() - t0 >= BUILD_BUDGET_MS) break
    }

    // Retire cells nobody wants — but keep an outgoing near/far variant until
    // its replacement for the same spot is ready.
    for (const [k, cell] of this.cells) {
      if (wantKeys.has(k)) continue
      const replacement = want.find(w => w.ix === cell.ix && w.iz === cell.iz)
      if (replacement && !this.cells.has(replacement.key)) continue
      this.removeCell(k, cell)
    }
  }

  private selectCells(cam: THREE.Vector3): CellSpec[] {
    const R = this.quality.radiusM
    // Range includes height, so climbing away thins the set out naturally.
    const ground = Math.max(0, sampleTerrainHeightM(-cam.z, cam.x))
    const agl = cam.y - ground
    const out: CellSpec[] = []
    const i0 = Math.floor((cam.x - R) / CELL_M)
    const i1 = Math.floor((cam.x + R) / CELL_M)
    const j0 = Math.floor((cam.z - R) / CELL_M)
    const j1 = Math.floor((cam.z + R) / CELL_M)
    for (let iz = j0; iz <= j1; iz++) {
      for (let ix = i0; ix <= i1; ix++) {
        const cx = (ix + 0.5) * CELL_M
        const cz = (iz + 0.5) * CELL_M
        const dx = Math.max(0, Math.abs(cam.x - cx) - CELL_M / 2)
        const dz = Math.max(0, Math.abs(cam.z - cz) - CELL_M / 2)
        const dist = Math.hypot(dx, dz, Math.max(0, agl))
        if (dist > R) continue
        const far = dist > R * NEAR_FRACTION
        out.push({ key: `${ix}:${iz}:${far ? 'f' : 'n'}`, ix, iz, far, dist })
      }
    }
    return out
  }

  private finish(job: Job): void {
    this.jobs.delete(job.spec.key)
    const d = job.out.data
    if (!d) return
    const detailed = job.spec.dist < this.quality.detailM
    const make = (model: TreeModel, mats: number[], cols: number[]): THREE.InstancedMesh | null => {
      const count = mats.length / 16
      if (count === 0) return null
      const mesh = new THREE.InstancedMesh(model.geo, this.material, count)
      mesh.instanceMatrix.array.set(mats)
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cols), 3)
      mesh.castShadow = this.quality.shadows
      mesh.receiveShadow = this.quality.shadows
      useModel(mesh, model)
      mesh.computeBoundingSphere()
      mesh.matrixAutoUpdate = false
      this.group.add(mesh)
      return mesh
    }
    this.cells.set(job.spec.key, {
      ix: job.spec.ix, iz: job.spec.iz, detailed,
      conifer: make(detailed ? this.conifer : this.farConifer, d.conifer, d.coniferCol),
      broad: make(detailed ? this.broadleaf : this.farBroadleaf, d.broad, d.broadCol),
    })
  }

  private setDetail(cell: Cell, detailed: boolean): void {
    if (cell.detailed === detailed) return
    cell.detailed = detailed
    if (cell.conifer) useModel(cell.conifer, detailed ? this.conifer : this.farConifer)
    if (cell.broad) useModel(cell.broad, detailed ? this.broadleaf : this.farBroadleaf)
  }

  private removeCell(key: string, cell: Cell): void {
    for (const m of [cell.conifer, cell.broad]) {
      if (!m) continue
      this.group.remove(m)
      m.dispose()
    }
    this.cells.delete(key)
  }

  dispose(): void {
    for (const [k, c] of [...this.cells]) this.removeCell(k, c)
    this.jobs.clear()
    this.scene.remove(this.group)
    for (const model of [this.conifer, this.broadleaf, this.farConifer, this.farBroadleaf]) model.geo.dispose()
    this.material.dispose()
  }
}
