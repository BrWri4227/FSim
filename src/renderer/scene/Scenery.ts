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
  type StructureKind,
  RWY_HALF_LEN,
} from './airbase/AirbaseLayout'
import { StructureKit, Surface } from './structures/StructureKit'
import { StructureMaterial } from './structures/StructureMaterial'
import {
  aimWindsock, buildFireStation, buildFloodPole, buildFuelTank, buildHangar, buildOps, buildRadarAntenna,
  buildRadarMast, buildShelter, buildTower, buildWindsock,
} from './structures/airbaseBuildings'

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
  private readonly structureMat = new StructureMaterial()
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

  /**
   * Buildings are baked in clusters: few draws, but each cluster still culls
   * and drops its fine detail on its own.
   */
  private buildStructures(): void {
    const cluster = (name: string, kinds: readonly StructureKind[], detailM: number) => {
      const members = this.layout.structures.filter(s => kinds.includes(s.kind))
      const centres = members.map(rectCentre)
      const n = centres.reduce((t, c) => t + c.n, 0) / centres.length
      const e = centres.reduce((t, c) => t + c.e, 0) / centres.length
      const kit = new StructureKit()
      members.forEach((s, i) => {
        const c = centres[i]!
        kit.at(c.e - e, 0, n - c.n, () => this.model(kit, s, c))
      })
      kit.mount(this.group, name, e, this.elev, -n, this.structureMat, detailM)
      const glows = kit.glows.map(g => new THREE.Vector3(e + g.x, this.elev + g.y, g.z - n))
      if (glows.length === 0) return
      const points = this.glow(glows, 0xffffff, true, 0.8)
      const colors = points.geometry.getAttribute('color') as THREE.BufferAttribute
      const c = new THREE.Color()
      kit.glows.forEach((g, i) => { c.setHex(g.color); colors.setXYZ(i, c.r, c.g, c.b) })
      this.group.add(points)
    }
    cluster('hangars', ['hangar'], 2500)
    cluster('shelters', ['shelter'], 2500)
    cluster('tower and operations', ['tower', 'ops'], 2500)
    cluster('fire station and fuel farm', ['fireStation', 'fuelTank'], 2500)
    cluster('masts', ['radar', 'floodPole', 'windsock'], 2500)
  }

  private model(kit: StructureKit, s: Structure, { n, e, dN, dE }: ReturnType<typeof rectCentre>): void {
    switch (s.kind) {
      case 'hangar': buildHangar(kit, dN, dE, s.h); break
      case 'shelter': buildShelter(kit, dN, dE, s.h); break
      case 'tower': buildTower(kit, s.h); break
      case 'ops': buildOps(kit, dN, dE, s.h); break
      case 'fireStation': buildFireStation(kit, dN, dE, s.h); break
      case 'fuelTank': buildFuelTank(kit, dN / 2, s.h); break
      case 'floodPole': {
        // Lamps point at the middle of the apron.
        const apron = rectCentre(this.layout.floodlitAreas[0]!)
        buildFloodPole(kit, s.h, Math.atan2(apron.n - n, apron.e - e))
        break
      }
      case 'radar': {
        buildRadarMast(kit, s.h)
        const antenna = new StructureKit()
        buildRadarAntenna(antenna)
        this.radarAntenna = antenna.mount(this.group, 'radar antenna', e, this.elev + s.h + 2.4, -n, this.structureMat, Infinity)
        break
      }
      case 'windsock': {
        kit.cylinder(0, 0, 0, 0.1, 0.08, s.h, 8, [0xe4e4de, Surface.PLAIN])
        const pivot = buildWindsock(this.structureMat)
        pivot.position.set(e, this.elev + s.h - 0.2, -n)
        this.group.add(pivot)
        this.windsock = pivot
        break
      }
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
    this.structureMat.setNight(this.night)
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
      aimWindsock(this.windsock, wn, we)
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
