import * as THREE from 'three'
import {
  airfieldClearance,
  forestDensity,
  sampleTerrainHeightCoarseM,
  sampleTerrainHeightM,
  smoothstep,
  SHORE_ELEV_M,
  SNOWLINE_M,
  TREELINE_M,
  WATER_LEVEL_M,
} from './TerrainHeight'
import {
  acquireTerrainShading,
  applyTerrainLighting,
  GROUND_ALBEDO_GLSL,
  GROUND_ALBEDO_PARS,
  releaseTerrainShading,
} from './TerrainShading'
import { noise } from './TerrainNoise'

// The analytic surface lives in TerrainHeight; most callers import it from here.
export {
  sampleTerrainHeightM,
  getTerrainHeightAtNED,
  getAGLM,
  getRunwaySpawnNED,
} from './TerrainHeight'

/**
 * Terrain rendering: a quadtree of fixed-resolution tiles that follows the
 * camera. Tiles near the camera are small (fine vertex spacing), distant ones
 * large, so detail lands where it can be seen and the world has no edge.
 * Skirts hang off every tile edge to hide cracks where two LODs meet.
 *
 * three.js axes: +x = east, +y = up, +z = south (NED north = -z).
 */

const ROOT_SIZE_M = 64000
const MIN_TILE_M = 2000
const TILE_SEGS = 64
/** A tile splits while the camera is closer than SPLIT_K × its size. */
const SPLIT_K = 1.6
/** Haze is total past HAZE_FULL_RANGE_M (140 km); nothing beyond is visible. */
const VIEW_RADIUS_M = 145000
const MAX_CACHED_TILES = 320
/** Moving this far between updates is a respawn or teleport, not flying, m. */
const JUMP_M = 4000
/** Wall-clock budget per frame for incremental tile builds, ms. */
const BUILD_BUDGET_MS = 2.5

const GRID_VERTS = (TILE_SEGS + 1) * (TILE_SEGS + 1)
const SKIRT_VERTS = 4 * (TILE_SEGS + 1)
const TILE_VERTS = GRID_VERTS + SKIRT_VERTS

interface TileSpec {
  key: string
  size: number
  /** tile centre, three.js world */
  cx: number
  cz: number
}

interface TileOut { geo: THREE.BufferGeometry | null; wet: boolean }
const newTileOut = (): TileOut => ({ geo: null, wet: false })

interface Tile {
  mesh: THREE.Mesh
  /** Bounds of the tile where it stands, or null when all of it is dry land. */
  sea: THREE.Box3 | null
  lastUsed: number
}

let sharedIndex: THREE.BufferAttribute | null = null

function getSharedIndex(): THREE.BufferAttribute {
  if (sharedIndex) return sharedIndex
  const S = TILE_SEGS
  const idx: number[] = []
  const v = (i: number, j: number): number => j * (S + 1) + i
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1)
      idx.push(a, c, b, b, c, d)
    }
  }
  // Skirts: edges in order N (j=0), S (j=S), W (i=0), E (i=S). Both windings
  // so they hide the crack from either side.
  const edges: Array<(k: number) => number> = [
    k => v(k, 0), k => v(k, S), k => v(0, k), k => v(S, k),
  ]
  for (let e = 0; e < 4; e++) {
    const base = GRID_VERTS + e * (S + 1)
    for (let k = 0; k < S; k++) {
      const t0 = edges[e]!(k), t1 = edges[e]!(k + 1)
      const s0 = base + k, s1 = base + k + 1
      idx.push(t0, s0, t1, t1, s0, s1)
      idx.push(t0, t1, s0, t1, s1, s0)
    }
  }
  sharedIndex = new THREE.BufferAttribute(new Uint32Array(idx), 1)
  return sharedIndex
}

// ── Palette (linear) ────────────────────────────────────────────────────────

// THREE.Color(hex) already converts sRGB hex into the linear working space.
const lin = (hex: number): THREE.Color => new THREE.Color(hex)
const PAL = {
  deep: lin(0x16262c),
  shallowFloor: lin(0x6a7257),
  sand: lin(0xa89878),
  meadow: lin(0x55663a),
  grass: lin(0x4a5d31),
  dryGrass: lin(0x77734c),
  forest: lin(0x2e3f23),
  conifer: lin(0x27361f),
  scrub: lin(0x545b3e),
  rock: lin(0x68625a),
  darkRock: lin(0x4a4741),
  highRock: lin(0x88837b),
  snow: lin(0xeef1f4),
}

const tmpC = new THREE.Color()

/**
 * Albedo + masks for one ground vertex. Writes rgb into `col` at `k`, and
 * field / forest masks into `mask` at `m`.
 */
function shadeVertex(
  N: number, E: number, h: number, ny: number,
  col: Float32Array, k: number, mask: Float32Array, m: number,
): void {
  const slope = 1 - Math.max(0, Math.min(1, ny))
  // Low-frequency jitter so elevation bands don't read as contour lines.
  const jit = noise(N / 2300 + 4.4, E / 2300 - 1.7)
  const c = tmpC
  let field = 0
  let forest = 0

  if (h < WATER_LEVEL_M - 1) {
    // Sea floor: visible through the shallows only.
    c.copy(PAL.shallowFloor).lerp(PAL.deep, smoothstep(0, 60, WATER_LEVEL_M - h))
  } else if (h < SHORE_ELEV_M + 10 + jit * 6) {
    c.copy(PAL.sand)
  } else {
    const e = h + jit * 120
    c.copy(PAL.meadow)
    c.lerp(PAL.grass, smoothstep(80, 420, e))
    c.lerp(PAL.dryGrass, smoothstep(0.2, 0.8, jit) * 0.35 * (1 - smoothstep(600, 1100, e)))
    c.lerp(PAL.scrub, smoothstep(TREELINE_M - 500, TREELINE_M, e))
    c.lerp(PAL.highRock, smoothstep(TREELINE_M + 100, TREELINE_M + 700, e))

    forest = forestDensity(N, E, h, slope)
    // Conifers take over with height.
    tmpForest.copy(PAL.forest).lerp(PAL.conifer, smoothstep(500, 1300, e))
    c.lerp(tmpForest, smoothstep(0, 0.6, forest) * 0.88)

    // Steep faces are bare rock regardless of height.
    const rockAmt = smoothstep(0.3, 0.62, slope)
    tmpRock.copy(PAL.rock).lerp(PAL.darkRock, smoothstep(0.5, 0.85, slope))
    c.lerp(tmpRock, rockAmt * 0.9)

    // Snow where it can settle.
    const snowAmt = smoothstep(SNOWLINE_M - 250, SNOWLINE_M + 350, h + jit * 220) *
      (1 - smoothstep(0.38, 0.62, slope))
    c.lerp(PAL.snow, snowAmt)

    // Farmland on flat, open lowland.
    field = (1 - smoothstep(250, 520, h)) * (1 - smoothstep(0.03, 0.09, slope)) *
      (1 - smoothstep(0.35, 0.75, forest)) * smoothstep(SHORE_ELEV_M + 12, SHORE_ELEV_M + 40, h) *
      airfieldClearance(N * 0.9, E * 0.8)
  }

  col[k] = c.r
  col[k + 1] = c.g
  col[k + 2] = c.b
  mask[m] = field
  mask[m + 1] = forest
}
const tmpForest = new THREE.Color()
const tmpRock = new THREE.Color()

/**
 * Generator that builds one tile's geometry, yielding between rows so the
 * work can be spread across frames.
 */
function* buildTileGeometry(spec: TileSpec, out: TileOut): Generator<void, void, void> {
  const S = TILE_SEGS
  const step = spec.size / S
  const half = spec.size / 2
  const W = S + 3 // heights carry a one-sample border for normals
  const hts = new Float32Array(W * W)
  // Big far tiles (≥ 500 m between vertices) can't show the fine octaves.
  const sample = step >= 500 ? sampleTerrainHeightCoarseM : sampleTerrainHeightM

  for (let j = 0; j < W; j++) {
    const z = spec.cz - half + (j - 1) * step
    for (let i = 0; i < W; i++) {
      const x = spec.cx - half + (i - 1) * step
      hts[j * W + i] = sample(-z, x)
    }
    if ((j & 7) === 7) yield
  }

  const pos = new Float32Array(TILE_VERTS * 3)
  const nrm = new Float32Array(TILE_VERTS * 3)
  const col = new Float32Array(TILE_VERTS * 3)
  const mask = new Float32Array(TILE_VERTS * 2)

  let minY = Infinity
  let maxY = -Infinity
  for (let j = 0; j <= S; j++) {
    for (let i = 0; i <= S; i++) {
      const vi = j * (S + 1) + i
      const h = hts[(j + 1) * W + (i + 1)]!
      const lx = -half + i * step
      const lz = -half + j * step
      pos[vi * 3] = lx
      pos[vi * 3 + 1] = h
      pos[vi * 3 + 2] = lz
      if (h < minY) minY = h
      if (h > maxY) maxY = h

      const dhdx = (hts[(j + 1) * W + (i + 2)]! - hts[(j + 1) * W + i]!) / (2 * step)
      const dhdz = (hts[(j + 2) * W + (i + 1)]! - hts[j * W + (i + 1)]!) / (2 * step)
      const inv = 1 / Math.hypot(dhdx, 1, dhdz)
      const ny = inv
      nrm[vi * 3] = -dhdx * inv
      nrm[vi * 3 + 1] = ny
      nrm[vi * 3 + 2] = -dhdz * inv

      shadeVertex(-(spec.cz + lz), spec.cx + lx, h, ny, col, vi * 3, mask, vi * 2)
    }
    if ((j & 7) === 7) yield
  }

  // Skirts: copy each edge vertex, dropped by a depth that scales with the tile.
  const drop = Math.max(20, step * 1.5)
  const edgeIndex: Array<(k: number) => number> = [
    k => k, k => S * (S + 1) + k, k => k * (S + 1), k => k * (S + 1) + S,
  ]
  for (let e = 0; e < 4; e++) {
    for (let k = 0; k <= S; k++) {
      const src = edgeIndex[e]!(k)
      const dst = GRID_VERTS + e * (S + 1) + k
      pos[dst * 3] = pos[src * 3]!
      pos[dst * 3 + 1] = pos[src * 3 + 1]! - drop
      pos[dst * 3 + 2] = pos[src * 3 + 2]!
      for (let c = 0; c < 3; c++) {
        nrm[dst * 3 + c] = nrm[src * 3 + c]!
        col[dst * 3 + c] = col[src * 3 + c]!
      }
      mask[dst * 2] = mask[src * 2]!
      mask[dst * 2 + 1] = mask[src * 2 + 1]!
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setIndex(getSharedIndex())
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 2))
  geo.boundingBox = new THREE.Box3(
    new THREE.Vector3(-half, minY - drop, -half),
    new THREE.Vector3(half, maxY, half),
  )
  geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere())
  out.geo = geo
  out.wet = minY < WATER_LEVEL_M
}

const _frustum = new THREE.Frustum()
const _viewProjection = new THREE.Matrix4()

interface BuildJob {
  spec: TileSpec
  gen: Generator<void, void, void>
  out: TileOut
}

export class Terrain {
  private readonly scene: THREE.Scene
  private readonly group = new THREE.Group()
  private readonly material: THREE.MeshStandardMaterial
  private readonly water: THREE.Mesh
  private readonly waterNormal: THREE.Texture
  private readonly tiles = new Map<string, Tile>()
  private readonly jobs = new Map<string, BuildJob>()
  private visibleKeys = new Set<string>()
  private frame = 0
  private readonly lastCam = new THREE.Vector3()
  private readonly startMs = performance.now()

  constructor(scene: THREE.Scene, initialCamera?: THREE.Vector3) {
    this.scene = scene
    acquireTerrainShading()

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    })
    applyTerrainLighting(this.material, {
      cacheKey: 'fsim-terrain-ground',
      albedoPars: GROUND_ALBEDO_PARS,
      albedoGLSL: GROUND_ALBEDO_GLSL,
      vertexPars: 'attribute vec2 aMask;\nvarying vec2 vTerrMask;',
      vertexBody: 'vTerrMask = aMask;',
    })

    this.group.name = 'terrain'
    scene.add(this.group)

    // ── Sea ─────────────────────────────────────────────────────────────────
    // Slightly translucent so the sandy floor tints the shallows; a rippled
    // normal map catches the sun as glitter.
    this.waterNormal = buildWaterNormalTexture()
    const waterGeo = new THREE.PlaneGeometry(2 * VIEW_RADIUS_M, 2 * VIEW_RADIUS_M)
    waterGeo.rotateX(-Math.PI / 2)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x1f4f66,
      roughness: 0.22,
      metalness: 0.0,
      normalMap: this.waterNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      transparent: true,
      opacity: 0.86,
      depthWrite: true,
    })
    this.water = new THREE.Mesh(waterGeo, waterMat)
    this.water.position.y = WATER_LEVEL_M
    this.water.receiveShadow = true
    this.water.renderOrder = 1
    scene.add(this.water)

    this.prime(initialCamera ?? new THREE.Vector3(0, 400, 0))
  }

  /** Build every tile needed at `cameraPos` right now (start-up / teleport). */
  prime(cameraPos: THREE.Vector3): void {
    const want = this.selectTiles(cameraPos)
    for (const spec of want) this.ensureBuiltNow(spec)
    this.showSet(want)
    this.lastCam.copy(cameraPos)
  }

  /** Keep tiles, sea and LOD in step with the camera. */
  update(cameraPos: THREE.Vector3): void {
    this.frame++
    this.updateWater(cameraPos)

    const want = this.selectTiles(cameraPos)
    let missing = 0
    for (const spec of want) {
      if (!this.tiles.has(spec.key)) {
        missing++
        if (!this.jobs.has(spec.key)) {
          const out = newTileOut()
          this.jobs.set(spec.key, { spec, gen: buildTileGeometry(spec, out), out })
        }
      }
    }

    // A jump (respawn, viewer teleport) leaves most of the view missing; build
    // it in one go instead of showing the old place for seconds.
    const jumped = this.lastCam.distanceTo(cameraPos) > JUMP_M
    this.lastCam.copy(cameraPos)
    if (jumped && missing > want.length * 0.5) {
      for (const spec of want) this.ensureBuiltNow(spec)
      missing = 0
    } else {
      this.runJobs(want)
      missing = want.reduce((n, s) => n + (this.tiles.has(s.key) ? 0 : 1), 0)
    }

    // Swap atomically once the new set is complete, so there are never holes.
    if (missing === 0) this.showSet(want)
    this.evict()
  }

  /** Quadtree selection of the leaf tiles for this camera position. */
  private selectTiles(cam: THREE.Vector3): TileSpec[] {
    const out: TileSpec[] = []
    const groundY = Math.max(WATER_LEVEL_M, sampleTerrainHeightM(-cam.z, cam.x))
    const agl = Math.max(0, cam.y - groundY)

    const visit = (size: number, cx: number, cz: number): void => {
      const half = size / 2
      const dx = Math.max(0, Math.abs(cam.x - cx) - half)
      const dz = Math.max(0, Math.abs(cam.z - cz) - half)
      const dist = Math.hypot(dx, dz, agl)
      if (size > MIN_TILE_M && dist < size * SPLIT_K) {
        const q = size / 4
        visit(size / 2, cx - q, cz - q)
        visit(size / 2, cx + q, cz - q)
        visit(size / 2, cx - q, cz + q)
        visit(size / 2, cx + q, cz + q)
      } else {
        out.push({ key: `${size}:${cx}:${cz}`, size, cx, cz })
      }
    }

    const r = ROOT_SIZE_M
    const i0 = Math.floor((cam.x - VIEW_RADIUS_M) / r)
    const i1 = Math.floor((cam.x + VIEW_RADIUS_M) / r)
    const j0 = Math.floor((cam.z - VIEW_RADIUS_M) / r)
    const j1 = Math.floor((cam.z + VIEW_RADIUS_M) / r)
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const cx = (i + 0.5) * r
        const cz = (j + 0.5) * r
        const dx = Math.max(0, Math.abs(cam.x - cx) - r / 2)
        const dz = Math.max(0, Math.abs(cam.z - cz) - r / 2)
        if (Math.hypot(dx, dz) > VIEW_RADIUS_M) continue
        visit(r, cx, cz)
      }
    }
    return out
  }

  private runJobs(want: TileSpec[]): void {
    if (this.jobs.size === 0) return
    // Nearest (smallest) tiles first — they matter most.
    const order = want.filter(s => this.jobs.has(s.key)).sort((a, b) => a.size - b.size)
    const t0 = performance.now()
    for (const spec of order) {
      const job = this.jobs.get(spec.key)!
      while (performance.now() - t0 < BUILD_BUDGET_MS) {
        if (job.gen.next().done) {
          this.finishJob(job)
          break
        }
      }
      if (performance.now() - t0 >= BUILD_BUDGET_MS) break
    }
    // Drop jobs nobody wants any more. Leftovers no longer hold anything up.
    if (this.jobs.size > order.length) {
      const wanted = new Set(want.map(s => s.key))
      for (const k of this.jobs.keys()) if (!wanted.has(k)) this.jobs.delete(k)
    }
  }

  private ensureBuiltNow(spec: TileSpec): void {
    if (this.tiles.has(spec.key)) return
    let job = this.jobs.get(spec.key)
    if (!job) {
      const out = newTileOut()
      job = { spec, gen: buildTileGeometry(spec, out), out }
    }
    while (!job.gen.next().done) { /* run to completion */ }
    this.finishJob(job)
  }

  private finishJob(job: BuildJob): void {
    this.jobs.delete(job.spec.key)
    if (!job.out.geo) return
    const mesh = new THREE.Mesh(job.out.geo, this.material)
    mesh.position.set(job.spec.cx, 0, job.spec.cz)
    mesh.receiveShadow = true
    mesh.visible = false
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    this.group.add(mesh)
    this.tiles.set(job.spec.key, { mesh, sea: job.out.wet ? job.out.geo.boundingBox!.clone().translate(mesh.position) : null, lastUsed: this.frame })
  }

  private showSet(want: TileSpec[]): void {
    const next = new Set<string>()
    for (const s of want) {
      next.add(s.key)
      const t = this.tiles.get(s.key)
      if (t) { t.mesh.visible = true; t.lastUsed = this.frame }
    }
    for (const k of this.visibleKeys) {
      if (!next.has(k)) {
        const t = this.tiles.get(k)
        if (t) t.mesh.visible = false
      }
    }
    this.visibleKeys = next
  }

  private evict(): void {
    if (this.tiles.size <= MAX_CACHED_TILES) return
    const idle = [...this.tiles.entries()]
      .filter(([k]) => !this.visibleKeys.has(k))
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed)
    for (let i = 0; i < idle.length && this.tiles.size > MAX_CACHED_TILES; i++) {
      const [k, t] = idle[i]!
      this.group.remove(t.mesh)
      t.mesh.geometry.dispose()
      this.tiles.delete(k)
    }
  }

  private updateWater(cam: THREE.Vector3): void {
    // Snap the plane to the camera; keep the ripple texture fixed to the world.
    this.water.position.x = cam.x
    this.water.position.z = cam.z
    const tex = this.waterNormal
    const tile = WATER_TILE_M
    const t = (performance.now() - this.startMs) / 1000
    tex.offset.set(
      (cam.x / tile + t * 0.004) % 1,
      (-cam.z / tile + t * 0.0025) % 1,
    )
  }

  /**
   * Hide the sea when no tile in view reaches down to it. Under dry land every
   * pixel of it was shaded and then covered.
   */
  cullWater(camera: THREE.Camera): void {
    camera.updateMatrixWorld()
    _frustum.setFromProjectionMatrix(_viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    let seen = false
    for (const key of this.visibleKeys) {
      const sea = this.tiles.get(key)?.sea
      if (sea && _frustum.intersectsBox(sea)) { seen = true; break }
    }
    this.water.visible = seen
  }

  showWater(): void { this.water.visible = true }

  /** Number of tiles drawn (for debug readouts). */
  get visibleTileCount(): number {
    return this.visibleKeys.size
  }

  dispose(): void {
    this.scene.remove(this.group)
    this.scene.remove(this.water)
    for (const t of this.tiles.values()) t.mesh.geometry.dispose()
    this.tiles.clear()
    this.jobs.clear()
    this.material.dispose()
    ;(this.water.material as THREE.Material).dispose()
    this.water.geometry.dispose()
    this.waterNormal.dispose()
    releaseTerrainShading()
  }
}

// ── Water ripple normal map ─────────────────────────────────────────────────

const WATER_TILE_M = 220

function buildWaterNormalTexture(): THREE.Texture {
  const SIZE = 256
  // Sum of periodic waves → seamless height field → normals.
  const waves: Array<[number, number, number, number]> = []
  let seed = 77
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return ((seed >>> 8) & 0xffff) / 0xffff
  }
  for (let i = 0; i < 24; i++) {
    const kx = Math.round((rand() - 0.5) * (6 + i * 1.6))
    const ky = Math.round((rand() - 0.5) * (6 + i * 1.6))
    if (kx === 0 && ky === 0) continue
    waves.push([kx, ky, 1 / Math.hypot(kx, ky), rand() * Math.PI * 2])
  }
  const height = (x: number, y: number): number => {
    let h = 0
    for (const [kx, ky, amp, ph] of waves) h += amp * Math.sin(2 * Math.PI * (kx * x + ky * y) / SIZE + ph)
    return h
  }
  const hs = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) hs[y * SIZE + x] = height(x, y)
  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = hs[y * SIZE + ((x + 1) % SIZE)]! - hs[y * SIZE + ((x - 1 + SIZE) % SIZE)]!
      const dy = hs[((y + 1) % SIZE) * SIZE + x]! - hs[((y - 1 + SIZE) % SIZE) * SIZE + x]!
      const nx = -dx * 2.2, ny = -dy * 2.2, nz = 1
      const l = Math.hypot(nx, ny, nz)
      const k = (y * SIZE + x) * 4
      data[k] = Math.round((nx / l * 0.5 + 0.5) * 255)
      data[k + 1] = Math.round((ny / l * 0.5 + 0.5) * 255)
      data[k + 2] = Math.round((nz / l * 0.5 + 0.5) * 255)
      data[k + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.repeat.set((2 * VIEW_RADIUS_M) / WATER_TILE_M, (2 * VIEW_RADIUS_M) / WATER_TILE_M)
  tex.needsUpdate = true
  return tex
}
