import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { sampleTerrainHeightM } from './TerrainHeight'
import { windNEDAt } from '../physics/WeatherState'
import type { TimeOfDayPreset } from './TimeOfDay'
import {
  buildAirbaseLayout,
  type AirbaseLayout,
  type AirfieldLight,
  type LightColor,
  type MarkingColor,
  type PavementKind,
  type Rect,
  type Structure,
  RWY_HALF_LEN,
} from './airbase/AirbaseLayout'

/**
 * The home airbase, rendered from AirbaseLayout.
 *
 * three.js axes here: +x = East, +y = up, +z = South (North is −z). Static
 * geometry is merged per material so the whole field is a few dozen draw
 * calls; lights are instanced fixtures plus an additive point sprite per light
 * that keeps a constant pixel size, so the runway reads from 10 km out at
 * night the way real lights do. A handful of things animate: the approach
 * flashers, the PAPI (coloured from the viewer's actual glide angle), the
 * rotating beacon, the radar antenna and the windsock.
 */

const NIGHT_FACTOR: Record<TimeOfDayPreset, number> = { DAY: 0, DAWN: 0.6, DUSK: 0.6, NIGHT: 1 }

const LIGHT_HEX: Record<LightColor, number> = {
  white: 0xfff2d0, red: 0xff3020, green: 0x30ff60, blue: 0x3a6bff, yellow: 0xffd040, sodium: 0xffb050,
}

const PAVEMENT_STYLE: Record<PavementKind, { color: number; top: number; offset: number }> = {
  runway: { color: 0x33343a, top: 0.03, offset: -3 },
  taxiway: { color: 0x3d3e43, top: 0.025, offset: -2 },
  apron: { color: 0x6b6c69, top: 0.02, offset: -1 },
}

const MARKING_HEX: Record<MarkingColor, number> = { white: 0xe8e8e8, yellow: 0xe8b830 }

/** Beacon: one rotation every 4 s, white and green lamps opposite. */
const BEACON_PERIOD_S = 4
const BEACON_FLASH_S = 0.25
/** Approach flashers: the "rabbit" runs twice a second. */
const STROBE_PERIOD_S = 0.5

const rectCentre = (r: Rect) => ({ n: (r.n0 + r.n1) / 2, e: (r.e0 + r.e1) / 2, dN: r.n1 - r.n0, dE: r.e1 - r.e0 })

export class Scenery {
  private group = new THREE.Group()
  private scene: THREE.Scene
  private layout: AirbaseLayout
  private elev: number
  private sprite: THREE.DataTexture
  /** Points materials whose size/opacity follow the time of day. */
  private glowMats: THREE.PointsMaterial[] = []
  private floodMat: THREE.MeshBasicMaterial | null = null
  private night = 0

  private strobePoints: THREE.Points | null = null
  private strobeCount = 0
  private papi: Array<{ light: AirfieldLight; pos: THREE.Vector3 }> = []
  private papiPoints: THREE.Points | null = null
  private papiFixtures: THREE.InstancedMesh | null = null
  private beaconPoints: THREE.Points | null = null
  private radarAntenna: THREE.Object3D | null = null
  private windsock: THREE.Object3D | null = null
  private readonly startMs = typeof performance !== 'undefined' ? performance.now() : 0

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.group.name = 'scenery'
    this.layout = buildAirbaseLayout()
    this.elev = sampleTerrainHeightM(0, 0)
    this.sprite = makeGlowSprite()
    this.buildPavement()
    this.buildMarkings()
    this.buildLights()
    this.buildStructures()
    this.buildFloodlight()
    this.setTimeOfDay('DAY')
    scene.add(this.group)
  }

  // ── Static geometry ──────────────────────────────────────────────────────

  private buildPavement(): void {
    for (const kind of ['runway', 'taxiway', 'apron'] as const) {
      const style = PAVEMENT_STYLE[kind]
      const geos: THREE.BufferGeometry[] = []
      for (const p of this.layout.pavements) {
        if (p.kind !== kind) continue
        const { n, e, dN, dE } = rectCentre(p)
        // Thin slab, body buried so no side wall shows; top just proud of the pad.
        const g = new THREE.BoxGeometry(dE, 0.5, dN)
        g.translate(e, this.elev + style.top - 0.25, -n)
        geos.push(g)
      }
      const mat = new THREE.MeshStandardMaterial({
        color: style.color, roughness: 0.9, metalness: 0.04,
        polygonOffset: true, polygonOffsetFactor: style.offset, polygonOffsetUnits: style.offset * 2,
      })
      const mesh = this.merged(geos, mat)
      if (mesh) mesh.receiveShadow = true
    }
  }

  private buildMarkings(): void {
    for (const color of ['white', 'yellow'] as const) {
      const geos: THREE.BufferGeometry[] = []
      for (const m of this.layout.markings) {
        if (m.color !== color) continue
        const { n, e, dN, dE } = rectCentre(m)
        const g = new THREE.PlaneGeometry(dE, dN)
        g.rotateX(-Math.PI / 2)
        g.translate(e, this.elev + 0.045, -n)
        geos.push(g)
      }
      const mat = new THREE.MeshStandardMaterial({
        color: MARKING_HEX[color], roughness: 0.85,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      })
      const mesh = this.merged(geos, mat)
      if (mesh) mesh.receiveShadow = true
    }
  }

  private buildLights(): void {
    // Approach lights get their own, smaller glow: dense five-light barrettes
    // otherwise bloom into one white column that hides the threshold.
    const steady = new Map<string, { color: LightColor; approach: boolean; list: AirfieldLight[] }>()
    const strobes: AirfieldLight[] = []
    for (const l of this.layout.lights) {
      if (l.kind === 'strobe') strobes.push(l)
      else if (l.kind === 'papi') this.papi.push({ light: l, pos: this.lightPos(l) })
      else {
        const approach = Math.abs(l.n) > RWY_HALF_LEN + 2
        const key = `${l.color}|${approach}`
        const group = steady.get(key) ?? { color: l.color, approach, list: [] }
        group.list.push(l)
        steady.set(key, group)
      }
    }

    const head = new THREE.BoxGeometry(0.6, 0.3, 0.6)
    const post = new THREE.CylinderGeometry(0.06, 0.06, 1, 6)
    const postMat = new THREE.MeshStandardMaterial({ color: 0x555a5e, roughness: 0.7 })
    const tall = this.layout.lights.filter(l => l.h > 0.6 && l.h < 5)
    if (tall.length > 0) {
      const posts = new THREE.InstancedMesh(post, postMat, tall.length)
      const m = new THREE.Matrix4()
      tall.forEach((l, i) => {
        const p = this.lightPos(l)
        m.makeScale(1, l.h, 1).setPosition(p.x, p.y - l.h / 2, p.z)
        posts.setMatrixAt(i, m)
      })
      this.group.add(posts)
    }

    for (const { color, approach, list } of steady.values()) {
      const mat = new THREE.MeshBasicMaterial({ color: LIGHT_HEX[color], toneMapped: false })
      const fixtures = new THREE.InstancedMesh(head, mat, list.length)
      const m = new THREE.Matrix4()
      list.forEach((l, i) => {
        const p = this.lightPos(l)
        fixtures.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z))
      })
      this.group.add(fixtures)
      this.group.add(this.glow(list.map(l => this.lightPos(l)), LIGHT_HEX[color], false, approach ? 0.55 : 1))
    }

    // Sequenced flashers: fixtures are plain housings, the flash is the glow.
    if (strobes.length > 0) {
      strobes.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
      this.strobeCount = strobes.length
      const housing = new THREE.InstancedMesh(head, postMat, strobes.length)
      const m = new THREE.Matrix4()
      strobes.forEach((l, i) => {
        const p = this.lightPos(l)
        housing.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z))
      })
      this.group.add(housing)
      this.strobePoints = this.glow(strobes.map(l => this.lightPos(l)), 0xffffff, true, 1.6)
      this.group.add(this.strobePoints)
    }

    // PAPI: per-unit colour, set every frame.
    if (this.papi.length > 0) {
      const box = new THREE.BoxGeometry(2.5, 1.2, 2.5)
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
      this.papiFixtures = new THREE.InstancedMesh(box, mat, this.papi.length)
      const m = new THREE.Matrix4()
      const c = new THREE.Color(LIGHT_HEX.red)
      this.papi.forEach(({ pos }, i) => {
        this.papiFixtures!.setMatrixAt(i, m.makeTranslation(pos.x, pos.y, pos.z))
        this.papiFixtures!.setColorAt(i, c)
      })
      this.group.add(this.papiFixtures)
      this.papiPoints = this.glow(this.papi.map(p => p.pos), 0xffffff, true, 1.3)
      this.group.add(this.papiPoints)
    }
  }

  private buildStructures(): void {
    const mats = {
      concrete: new THREE.MeshStandardMaterial({ color: 0x8f8f86, roughness: 0.85 }),
      shelter: new THREE.MeshStandardMaterial({ color: 0x7b7c6e, roughness: 0.9, side: THREE.DoubleSide }),
      metal: new THREE.MeshStandardMaterial({ color: 0x5f6b73, roughness: 0.6, metalness: 0.3 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.7, metalness: 0.2 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1d3550, roughness: 0.15, metalness: 0.6 }),
      red: new THREE.MeshStandardMaterial({ color: 0x9b2a22, roughness: 0.6 }),
      white: new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.5, metalness: 0.2 }),
      pole: new THREE.MeshStandardMaterial({ color: 0x777d80, roughness: 0.6, metalness: 0.4 }),
    }
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>()
    const add = (mat: THREE.Material, g: THREE.BufferGeometry) => {
      const list = parts.get(mat) ?? []
      list.push(g)
      parts.set(mat, list)
    }
    const box = (mat: THREE.Material, n: number, e: number, y0: number, dN: number, dE: number, h: number) => {
      const g = new THREE.BoxGeometry(dE, h, dN)
      g.translate(e, this.elev + y0 + h / 2, -n)
      add(mat, g)
    }

    for (const s of this.layout.structures) {
      const { n, e, dN, dE } = rectCentre(s)
      switch (s.kind) {
        case 'hangar': {
          const wall = s.h * 0.7
          box(mats.metal, n, e + 1, 0, dN, dE - 2, wall)
          add(mats.roof, archAlongE(s, this.elev + wall, dN / 2, s.h - wall, null))
          // Open door: a dark interior face set just inside the west wall.
          box(mats.dark, n, s.e0 + 1.2, 0, dN * 0.85, 0.3, wall * 0.9)
          break
        }
        case 'shelter':
          // Arched concrete shell, open at the door end, closed at the back.
          add(mats.shelter, archAlongE(s, this.elev, dN / 2, s.h, 1.2))
          add(mats.concrete, archEndWall(s, this.elev, dN / 2, s.h, s.e1 - 1, 1))
          // Thick headwall around the door.
          add(mats.concrete, archFrame(s, this.elev, dN / 2, s.h, s.e0, 1.5, 0.8))
          break
        case 'tower': {
          const cabH = 5
          box(mats.concrete, n, e, 0, dN, dE, 6)
          box(mats.concrete, n, e, 6, dN * 0.55, dE * 0.55, s.h - 6 - cabH - 1)
          box(mats.concrete, n, e, s.h - cabH - 1.3, dN + 2, dE + 2, 0.3)          // catwalk
          box(mats.glass, n, e, s.h - cabH - 1, dN, dE, cabH)
          box(mats.roof, n, e, s.h - 1, dN + 1, dE + 1, 0.8)
          break
        }
        case 'ops':
          box(mats.concrete, n, e, 0, dN, dE, s.h)
          box(mats.glass, n, s.e0 - 0.05, 3, dN * 0.9, 0.2, 1.6)
          box(mats.glass, n, s.e0 - 0.05, 6.5, dN * 0.9, 0.2, 1.6)
          box(mats.roof, n, e, s.h, dN + 0.6, dE + 0.6, 0.5)
          break
        case 'fireStation':
          box(mats.concrete, n, e, 0, dN, dE, s.h)
          box(mats.roof, n, e, s.h, dN + 0.6, dE + 0.6, 0.5)
          for (const k of [-1, 0, 1]) box(mats.red, n + k * dN * 0.3, s.e0 - 0.05, 0, dN * 0.24, 0.2, s.h * 0.65)
          break
        case 'fuelTank': {
          const r = dN / 2
          const g = new THREE.CylinderGeometry(r, r, s.h, 24)
          g.translate(e, this.elev + s.h / 2, -n)
          add(mats.white, g)
          const cap = new THREE.ConeGeometry(r, 1.5, 24)
          cap.translate(e, this.elev + s.h + 0.75, -n)
          add(mats.white, cap)
          break
        }
        case 'radar': {
          const g = new THREE.CylinderGeometry(0.4, 0.9, s.h, 8)
          g.translate(e, this.elev + s.h / 2, -n)
          add(mats.pole, g)
          const antenna = new THREE.Group()
          antenna.position.set(e, this.elev + s.h + 1.6, -n)
          const dish = new THREE.Mesh(new THREE.BoxGeometry(12, 3, 0.5), mats.white)
          dish.position.z = 0.8
          dish.rotation.x = -0.25
          antenna.add(dish)
          this.group.add(antenna)
          this.radarAntenna = antenna
          break
        }
        case 'floodPole': {
          const g = new THREE.CylinderGeometry(0.25, 0.35, s.h, 8)
          g.translate(e, this.elev + s.h / 2, -n)
          add(mats.pole, g)
          box(mats.pole, n, e, s.h - 0.6, 1.5, 3, 0.6)
          break
        }
        case 'windsock': {
          const g = new THREE.CylinderGeometry(0.08, 0.1, s.h, 6)
          g.translate(e, this.elev + s.h / 2, -n)
          add(mats.pole, g)
          const pivot = new THREE.Group()
          pivot.position.set(e, this.elev + s.h - 0.2, -n)
          const sockMat = new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.8, side: THREE.DoubleSide })
          const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.45, 3.5, 12, 1, true), sockMat)
          // Cone axis along +z of the pivot: wide end at the pole, narrow end downwind.
          cone.rotation.x = Math.PI / 2
          cone.position.z = 1.75
          pivot.add(cone)
          this.group.add(pivot)
          this.windsock = pivot
          break
        }
      }
    }

    for (const [mat, geos] of parts) {
      const mesh = this.merged(geos, mat)
      if (mesh) { mesh.castShadow = true; mesh.receiveShadow = true }
    }
  }

  private buildFloodlight(): void {
    const geos = this.layout.floodlitAreas.map(r => {
      const { n, e, dN, dE } = rectCentre(r)
      const g = new THREE.PlaneGeometry(dE + 40, dN + 40)
      g.rotateX(-Math.PI / 2)
      g.translate(e, this.elev + 0.06, -n)
      return g
    })
    this.floodMat = new THREE.MeshBasicMaterial({
      color: LIGHT_HEX.sodium, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
    })
    this.merged(geos, this.floodMat)

    // Rotating beacon on the tower roof.
    const tower = this.layout.structures.find(s => s.kind === 'tower')
    if (tower) {
      const { n, e } = rectCentre(tower)
      this.beaconPoints = this.glow([new THREE.Vector3(e, this.elev + tower.h + 1.2, -n)], 0xffffff, true, 2.2)
      this.group.add(this.beaconPoints)
    }
  }

  // ── Runtime ─────────────────────────────────────────────────────────────

  /** Night factor drives glow size/opacity and the apron floodlight pool. */
  setTimeOfDay(preset: TimeOfDayPreset): void {
    this.night = NIGHT_FACTOR[preset] ?? 0
    for (const m of this.glowMats) {
      const scale = (m.userData.sizeScale as number | undefined) ?? 1
      m.size = (2.5 + 3 * this.night) * scale
      m.opacity = (0.3 + 0.5 * this.night) * Math.min(1, scale)
    }
    if (this.floodMat) this.floodMat.opacity = 0.16 * this.night
  }

  /** Animate flashers, PAPI, beacon, radar and windsock. `cameraPos` in world (three) metres. */
  update(cameraPos: THREE.Vector3, timeSec?: number): void {
    const t = timeSec ?? ((typeof performance !== 'undefined' ? performance.now() : 0) - this.startMs) / 1000

    if (this.strobePoints) {
      const colors = this.strobePoints.geometry.getAttribute('color') as THREE.BufferAttribute
      // Run the sequence then a short dark gap before it repeats.
      const slot = Math.floor(((t % STROBE_PERIOD_S) / STROBE_PERIOD_S) * this.strobeCount * 1.25)
      for (let i = 0; i < this.strobeCount; i++) {
        const v = i === slot ? 1 : 0
        colors.setXYZ(i, v, v, v)
      }
      colors.needsUpdate = true
    }

    if (this.papiPoints && this.papiFixtures) {
      const colors = this.papiPoints.geometry.getAttribute('color') as THREE.BufferAttribute
      const white = new THREE.Color(LIGHT_HEX.white)
      const red = new THREE.Color(LIGHT_HEX.red)
      this.papi.forEach(({ light, pos }, i) => {
        const dx = cameraPos.x - pos.x, dz = cameraPos.z - pos.z
        const elevDeg = Math.atan2(cameraPos.y - pos.y, Math.hypot(dx, dz)) * 180 / Math.PI
        const c = elevDeg > (light.papiDeg ?? 3) ? white : red
        colors.setXYZ(i, c.r, c.g, c.b)
        this.papiFixtures!.setColorAt(i, c)
      })
      colors.needsUpdate = true
      if (this.papiFixtures.instanceColor) this.papiFixtures.instanceColor.needsUpdate = true
    }

    if (this.beaconPoints) {
      const colors = this.beaconPoints.geometry.getAttribute('color') as THREE.BufferAttribute
      const phase = t % BEACON_PERIOD_S
      const half = BEACON_PERIOD_S / 2
      if (phase < BEACON_FLASH_S) colors.setXYZ(0, 1, 0.95, 0.85)
      else if (phase >= half && phase < half + BEACON_FLASH_S) colors.setXYZ(0, 0.2, 1, 0.35)
      else colors.setXYZ(0, 0, 0, 0)
      colors.needsUpdate = true
    }

    if (this.radarAntenna) this.radarAntenna.rotation.y = (t / 4) * Math.PI * 2

    if (this.windsock) {
      const [wn, we] = windNEDAt(0)
      const speed = Math.hypot(wn, we)
      // Points downwind; full extension at ~15 kt, hanging limp in calm air.
      const lift = Math.min(1, speed / 7.7) * (Math.PI / 2 - 0.1)
      const yaw = speed > 0.05 ? Math.atan2(we, -wn) : 0  // three: x=E, z=-N; pivot +z axis toward the wind's direction
      this.windsock.rotation.set(0, 0, 0)
      this.windsock.rotateY(yaw)
      this.windsock.rotateX(Math.PI / 2 - 0.1 - lift)
    }
  }

  dispose(): void {
    this.scene.remove(this.group)
    const seen = new Set<unknown>()
    this.group.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (mesh.geometry && !seen.has(mesh.geometry)) { seen.add(mesh.geometry); mesh.geometry.dispose() }
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const m of mats) if (!seen.has(m)) { seen.add(m); m.dispose() }
    })
    this.sprite.dispose()
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private lightPos(l: AirfieldLight): THREE.Vector3 {
    // Approach lights run off the levelled pad: sit them on the real terrain.
    return new THREE.Vector3(l.e, sampleTerrainHeightM(l.n, l.e) + l.h, -l.n)
  }

  private glow(points: THREE.Vector3[], color: number, perVertex = false, sizeScale = 1): THREE.Points {
    const geo = new THREE.BufferGeometry().setFromPoints(points)
    if (perVertex) geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(points.length * 3), 3))
    const mat = new THREE.PointsMaterial({
      color, map: this.sprite, size: 3, sizeAttenuation: false,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      toneMapped: false, vertexColors: perVertex,
    })
    mat.userData.sizeScale = sizeScale
    this.glowMats.push(mat)
    const pts = new THREE.Points(geo, mat)
    pts.frustumCulled = false
    return pts
  }

  private merged(geos: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh | null {
    if (geos.length === 0) { mat.dispose(); return null }
    const flat = geos.map(g => (g.index ? g.toNonIndexed() : g))
    const merged = mergeGeometries(flat)
    for (const g of geos) g.dispose()
    for (const g of flat) g.dispose()
    if (!merged) { mat.dispose(); return null }
    const mesh = new THREE.Mesh(merged, mat)
    this.group.add(mesh)
    return mesh
  }
}

// ── Geometry builders ────────────────────────────────────────────────────────

/** Elliptical arch profile across N (u) and up (v), as a closed shape. */
function archShape(halfW: number, rise: number, thickness: number | null): THREE.Shape {
  const shape = new THREE.Shape()
  const steps = 20
  shape.moveTo(-halfW, 0)
  for (let i = 1; i <= steps; i++) {
    const a = Math.PI - (i / steps) * Math.PI
    shape.lineTo(Math.cos(a) * halfW, Math.sin(a) * rise)
  }
  if (thickness === null) {
    shape.lineTo(-halfW, 0)
    return shape
  }
  const iw = halfW - thickness, ir = rise - thickness
  shape.lineTo(iw, 0)
  for (let i = 1; i < steps; i++) {
    const a = (i / steps) * Math.PI
    shape.lineTo(Math.cos(a) * iw, Math.sin(a) * ir)
  }
  shape.lineTo(-iw, 0)
  shape.lineTo(-halfW, 0)
  return shape
}

/** Extrude an arch along E across the structure's footprint. */
function archAlongE(s: Structure, baseY: number, halfW: number, rise: number, thickness: number | null): THREE.BufferGeometry {
  const depth = s.e1 - s.e0
  const g = new THREE.ExtrudeGeometry(archShape(halfW, rise, thickness), { depth, bevelEnabled: false, curveSegments: 1 })
  // Shape (u, v) extruded along +z → rotate so +z becomes +x (East), u lies along z.
  g.rotateY(Math.PI / 2)
  g.translate(s.e0, baseY, -(s.n0 + s.n1) / 2)
  return g
}

/** Solid arch end wall `thick` metres deep starting at `eStart`. */
function archEndWall(s: Structure, baseY: number, halfW: number, rise: number, eStart: number, thick: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(archShape(halfW, rise, null), { depth: thick, bevelEnabled: false, curveSegments: 1 })
  g.rotateY(Math.PI / 2)
  g.translate(eStart, baseY, -(s.n0 + s.n1) / 2)
  return g
}

/** Thick headwall: the arch ring, `ring` metres wide, `thick` deep, at the door. */
function archFrame(s: Structure, baseY: number, halfW: number, rise: number, eStart: number, ring: number, thick: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(archShape(halfW + ring * 0.5, rise + ring * 0.5, ring), { depth: thick, bevelEnabled: false, curveSegments: 1 })
  g.rotateY(Math.PI / 2)
  g.translate(eStart - thick, baseY, -(s.n0 + s.n1) / 2)
  return g
}

/** Soft radial falloff for light glows (no canvas needed). */
export function makeGlowSprite(): THREE.DataTexture {
  const size = 32
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1
      const r = Math.hypot(dx, dy)
      const a = Math.max(0, 1 - r)
      const v = Math.round(255 * Math.pow(a, 1.6))
      const i = (y * size + x) * 4
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = v
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.needsUpdate = true
  return tex
}
