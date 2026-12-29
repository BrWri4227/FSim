import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { arch, lerpTable, loft, strip } from './CockpitGeometry'
import {
  createDial, createGearLamps, createScreen,
  type CockpitReadings, type DialKind, type Instrument, type ScreenKind,
} from './Instruments'
import { createPanelTexture, planPanel, type PanelRect, type PanelStyle } from './PanelTexture'
import { skyReflection } from './SkyReflection'

/*
 * Cockpit space: x right, y up from the floor, z aft, metres. The pilot's eye
 * is at (0, 1.55, 0.42), see CockpitSimAdapter. Panel items give their centre
 * as [x, y]; panelMount finds the depth.
 */

export interface DisplaySpec {
  name: string
  position: [number, number]
  size: [number, number]
  /** Bezel keys round the glass. */
  buttons?: boolean
}
export interface GaugeSpec { kind: DialKind; position: [number, number]; radius?: number }
export interface ScreenSpec { kind: ScreenKind; position: [number, number]; size: [number, number] }
/** The box of keys under the head-up display, with its own readout. */
export interface KeypadSpec { position: [number, number]; size: [number, number]; keys: boolean }

/**
 * What the pilot sees of the canopy frame:
 * - `bubble`: nothing ahead, a bow behind the seat (F-16)
 * - `onepiece`: no bow at all (F-22)
 * - `bow`: an arch where the windscreen meets the canopy
 * - `thinbow`: the same arch, slimmer and inside a one-piece canopy (F-35)
 * - `framed`: the arch plus the two posts of a flat centre windscreen (A-10)
 */
export type CanopyStyle = 'bubble' | 'onepiece' | 'bow' | 'thinbow' | 'framed'
export type CockpitPaint = 'grey' | 'black' | 'turquoise'

export interface DetailedCockpitConfig {
  name: string
  displays: DisplaySpec[]
  gauges?: GaugeSpec[]
  screens?: ScreenSpec[]
  keypad?: KeypadSpec | null
  /** One wide display across the panel in place of `displays`: its width and height. */
  panoramic?: [number, number] | null
  sideStick?: boolean
  dualThrottle?: boolean
  /** Cyrillic legends, metric dials. */
  russianStyle?: boolean
  paint?: CockpitPaint
  canopy?: CanopyStyle
  canopyHeight?: number
  mirrors?: boolean
  /** Head-up display hardware: two posts and a bar, a thin rim, or none. */
  hud?: 'posts' | 'rim' | 'none'
  /** Centre column between the pilot's knees. */
  pedestal?: boolean
  masterArm?: [number, number]
  gear?: [number, number]
  /** Leave the console tops bare for a subclass to fill. */
  bareConsoles?: boolean
  tubWidth?: number
  tubLength?: number
  panelWidth?: number
  panelHeight?: number
  panelPosition?: [number, number, number]
  panelRotationX?: number
}

const PAINT: Record<CockpitPaint, { cockpit: number; panel: number }> = {
  grey: { cockpit: 0x4a4f52, panel: 0x2a2e31 },
  black: { cockpit: 0x2e3235, panel: 0x1d2022 },
  // Soviet-school cockpits are painted turquoise rather than western grey.
  turquoise: { cockpit: 0x3a6b67, panel: 0x2b5b57 },
}

/** Canopy sill along the cockpit, from the windscreen base to behind the seat. */
const SILL_X = [[-1.45, 0.60], [-0.95, 0.655], [-0.42, 0.68], [0.5, 0.69], [1.0, 0.67], [1.55, 0.62]] as const
const SILL_Y = [[-1.45, 1.29], [-0.86, 1.315], [-0.2, 1.10], [0.2, 1.06], [0.6, 1.06], [1.55, 1.16]] as const
/** Pilot-side edge of the glareshield. It overhangs the panel, so nothing above y = 1.32 there can be seen. */
const LIP_Z = -0.80
const LIP_Y = 1.375

export class DetailedCockpit extends THREE.Group {
  protected readonly materials = {
    cockpit: new THREE.MeshStandardMaterial({ color: 0x4a4f52, roughness: 0.82, metalness: 0.08, side: THREE.DoubleSide }),
    panel: new THREE.MeshStandardMaterial({ color: 0x2a2e31, roughness: 0.9, metalness: 0.05 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x050a08, roughness: 0.7 }),
    screenFrame: new THREE.MeshStandardMaterial({ color: 0x1d2022, roughness: 0.72, metalness: 0.15 }),
    button: new THREE.MeshStandardMaterial({ color: 0x3f4344, roughness: 0.8 }),
    redButton: new THREE.MeshStandardMaterial({ color: 0x8c1717, roughness: 0.65 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x26292a, roughness: 0.9 }),
    cushion: new THREE.MeshStandardMaterial({ color: 0x30352a, roughness: 1 }),
    harness: new THREE.MeshStandardMaterial({ color: 0x5c5a48, roughness: 1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x5d6264, roughness: 0.5, metalness: 0.5 }),
    pointer: new THREE.MeshStandardMaterial({ color: 0xd8dcd4, roughness: 0.7 }),
    warning: new THREE.MeshStandardMaterial({ color: 0xd9a400, roughness: 0.6 }),
    /** Painted canopy frame and sills: dark and matte so it doesn't flare in the forward view. */
    frame: new THREE.MeshStandardMaterial({ color: 0x2b2f32, roughness: 0.68, metalness: 0.2, side: THREE.DoubleSide }),
    /** Rubberised black on stick and throttle grips. */
    grip: new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.88, metalness: 0.05 }),
    /** Flat-black anti-glare finish on the glareshield. */
    antiGlare: new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.96, metalness: 0.02, side: THREE.DoubleSide }),
    /** A faint dark tint: any lighter and the cockpit lamps turn it into a glowing pane at night. */
    hudGlass: new THREE.MeshStandardMaterial({ color: 0x07120d, transparent: true, opacity: 0.08, roughness: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    /** Reflects only the sky: a mirror that also caught the cockpit lamps flared white across the view. */
    mirror: new THREE.MeshBasicMaterial({ color: 0xc4ccd2, envMap: skyReflection() }),
  }

  protected readonly config: Required<DetailedCockpitConfig>
  private readonly instruments: Instrument[] = []
  /** Fixed parts gathered by material and joined into one mesh each: a cockpit is hundreds of knobs. */
  private readonly fixed = new Map<THREE.Material, THREE.BufferGeometry[]>()

  constructor(config: DetailedCockpitConfig) {
    super()
    this.config = {
      gauges: [], screens: [], keypad: null, panoramic: null,
      sideStick: false, dualThrottle: true, russianStyle: false, paint: 'grey',
      canopy: 'bow', canopyHeight: 0.92, mirrors: false, hud: 'posts', pedestal: false,
      masterArm: [-0.5, 0.95], gear: [-0.5, 0.72], bareConsoles: false,
      tubWidth: 1.3, tubLength: 2.9,
      panelWidth: 1.2, panelHeight: 0.71, panelPosition: [0, 0.99, -0.91], panelRotationX: -0.11,
      ...config,
    }
    this.name = this.config.name
    const paint = PAINT[this.config.paint]
    this.materials.cockpit.color.set(paint.cockpit)
    this.materials.panel.color.set(paint.panel)

    this.createShell()
    this.createGlareshield()
    this.createSeat()
    this.createMainInstrumentPanel()
    this.createConsole(-1)
    this.createConsole(1)
    this.createControlStick()
    this.createThrottle()
    this.createRudderPedals()
    this.createHUD()
    this.createCanopyFrame()
    this.joinFixedParts()
  }

  /** Move every needle, ball and secondary display to the aircraft's current state. */
  updateInstruments(readings: CockpitReadings): void {
    for (const i of this.instruments) i.update(readings)
  }

  // ── Building blocks ────────────────────────────────────────────────────────

  /** Per-jet seed so two aircraft don't share identical panel artwork. */
  private skinSeed(): number {
    let h = 2166136261
    for (const ch of this.config.name) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
    return h >>> 0
  }

  /** Add a part that never moves. */
  private fix(geometry: THREE.BufferGeometry, material: THREE.Material, position?: THREE.Vector3, rotation?: THREE.Euler | THREE.Quaternion): void {
    const q = rotation instanceof THREE.Euler ? new THREE.Quaternion().setFromEuler(rotation) : rotation ?? new THREE.Quaternion()
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    g.applyMatrix4(new THREE.Matrix4().compose(position ?? new THREE.Vector3(), q, new THREE.Vector3(1, 1, 1)))
    const list = this.fixed.get(material)
    if (list) list.push(g); else this.fixed.set(material, [g])
  }

  private joinFixedParts(): void {
    for (const [material, parts] of this.fixed) {
      const mesh = new THREE.Mesh(mergeGeometries(parts), material)
      mesh.name = 'FixedParts'
      mesh.castShadow = mesh.receiveShadow = true
      this.add(mesh)
      for (const p of parts) p.dispose()
    }
    this.fixed.clear()
  }

  /** A padded or cast box: `r` is the edge radius. */
  private block(w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, r = 0.01, rotation?: THREE.Euler): void {
    this.fix(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), material, new THREE.Vector3(x, y, z), rotation)
  }

  /** Add a part the sim moves; CockpitSimAdapter collects these by name. */
  private moving(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rotation = new THREE.Euler()): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    mesh.position.set(x, y, z)
    mesh.rotation.copy(rotation)
    mesh.castShadow = mesh.receiveShadow = true
    this.add(mesh)
    return mesh
  }

  private panelTilt(): THREE.Euler { return new THREE.Euler(this.config.panelRotationX, 0, 0) }

  /** Half the instrument panel's depth (its box is 0.11 m deep). */
  private static readonly PANEL_HALF_DEPTH = 0.055
  /** Centre position for an item `depth` deep mounted flush on the pilot-facing side of the main panel at height `y`. */
  protected panelMount(x: number, y: number, depth: number): THREE.Vector3 {
    const [, py, pz] = this.config.panelPosition, t = this.config.panelRotationX, h = DetailedCockpit.PANEL_HALF_DEPTH
    const sin = Math.sin(t), cos = Math.cos(t)
    const ly = (y - py + h * sin) / cos
    const faceY = py + ly * cos - h * sin, faceZ = pz + ly * sin + h * cos
    // Out along the panel normal (0, -sin, cos) by half the item's depth, plus 2 mm clearance.
    const off = depth / 2 + 0.002
    return new THREE.Vector3(x, faceY - sin * off, faceZ + cos * off)
  }

  /**
   * A painted, populated panel face `w` x `h` centred at `at`, looking along
   * the +Z of `q`: artwork on the surface and a real control on each legend.
   */
  private panelFace(w: number, h: number, at: THREE.Vector3, q: THREE.Quaternion, style: PanelStyle, salt: number, keepOut: PanelRect[] = []): void {
    const plan = planPanel(w, h, style, this.skinSeed() + salt, keepOut)
    const base = this.materials.panel
    const tex = createPanelTexture(plan, base.color, this.config.russianStyle)
    if (tex) {
      const skin = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: base.roughness, metalness: base.metalness }))
      skin.name = 'Panel legend'
      skin.position.copy(at)
      skin.quaternion.copy(q)
      skin.receiveShadow = true
      this.add(skin)
    }
    const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, turn = new THREE.Euler()): void => {
      this.fix(g, m, new THREE.Vector3(x, y, z).applyQuaternion(q).add(at), q.clone().multiply(new THREE.Quaternion().setFromEuler(turn)))
    }
    const facing = new THREE.Euler(Math.PI / 2, 0, 0)
    plan.modules.forEach((m, mi) => m.controls.forEach((c, i) => {
      const x = c.x - w / 2, y = h / 2 - c.y
      if (c.kind === 'knob') {
        const a = ((mi * 7 + i * 3) % 9 - 4) * 0.5
        put(new THREE.CylinderGeometry(0.0085, 0.0105, 0.016, 12), this.materials.grip, x, y, 0.008, facing)
        put(new THREE.BoxGeometry(0.0025, 0.009, 0.002), this.materials.pointer, x - Math.sin(a) * 0.004, y + Math.cos(a) * 0.004, 0.0165, new THREE.Euler(0, 0, a))
      } else if (c.kind === 'toggle') {
        const up = (mi + i) % 3 === 0 ? 0.42 : -0.42
        put(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 10), this.materials.metal, x, y, 0.0025, facing)
        put(new THREE.CylinderGeometry(0.004, 0.0028, 0.024, 8), this.materials.metal, x, y + up * 0.012, 0.014, new THREE.Euler(Math.PI / 2 - up, 0, 0))
      } else {
        put(new RoundedBoxGeometry(0.028, 0.018, 0.01, 1, 0.002), (mi * 5 + i) % 13 === 0 ? this.materials.redButton : this.materials.button, x, y, 0.005)
      }
    }))
  }

  /** Canopy sill at station `z` on one side. */
  protected sill(side: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(side * lerpTable(SILL_X, z) * this.config.tubWidth / 1.3, lerpTable(SILL_Y, z), z)
  }

  // ── Shell ──────────────────────────────────────────────────────────────────

  /** Floor, walls curving up to the sills, the rail along each sill and the deck behind the seat. */
  private createShell(): void {
    const { tubWidth: w } = this.config
    const m = this.materials
    this.block(w, 0.1, 2.9, 0, 0.05, 0.1, m.cockpit, 0.005)
    this.block(w + 0.1, 1.25, 0.08, 0, 0.62, -1.42, m.cockpit, 0.005)
    this.block(w + 0.1, 1.1, 0.08, 0, 0.55, 1.5, m.cockpit, 0.005)

    const stations = Array.from({ length: 31 }, (_, i) => -1.45 + i * 0.1)
    for (const side of [-1, 1]) {
      const at = (z: number, dx: number, dy: number): THREE.Vector3 => {
        const s = this.sill(side, z)
        return new THREE.Vector3(s.x + side * dx, s.y + dy, z)
      }
      this.fix(loft(stations.map(z => [
        new THREE.Vector3(side * w * 0.47, 0.08, z), new THREE.Vector3(side * w * 0.51, 0.4, z),
        new THREE.Vector3(side * w * 0.53, 0.75, z), at(z, 0.015, -0.12), at(z, 0, -0.03),
      ])), m.cockpit)
      // Rounded rail, carried down outside so no gap opens when the head leans over it.
      this.fix(loft(stations.map(z => [
        at(z, 0.005, -0.07), at(z, -0.028, -0.045), at(z, -0.032, -0.012), at(z, -0.015, 0.008),
        at(z, 0.02, 0.012), at(z, 0.055, -0.005), at(z, 0.085, -0.05), at(z, 0.1, -0.25),
      ])), m.frame)

      // Equipment panels on the wall between console and sill, and a grab handle on the sill.
      const inward = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -side * Math.PI / 2, 0))
      const wallX = side * (w * 0.53 - 0.015)
      for (const [z, len] of [[-0.42, 0.42], [0.1, 0.5]] as const) {
        this.block(0.03, 0.2, len, wallX, 0.85, z, m.panel, 0.006)
        this.panelFace(len - 0.02, 0.18, new THREE.Vector3(wallX - side * 0.0165, 0.85, z), inward, 'panel', 30 + side * 3 + Math.round(z * 10))
      }
      const grab = [-0.3, -0.27, -0.13, -0.1].map((z, i) => at(z, -0.03, i === 0 || i === 3 ? -0.03 : 0.025))
      this.fix(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(grab), 16, 0.008, 8), m.metal)
    }

    const deck = [0.98, 1.1, 1.25, 1.4, 1.55]
    this.fix(this.crossDeck(deck, z => lerpTable(SILL_Y, z) + 0.02, 3), m.cockpit)
    this.block(0.62, 0.05, 0.36, 0, 1.13, 1.28, m.panel, 0.012, new THREE.Euler(-0.1, 0, 0))
    for (let i = 0; i < 6; i++) this.block(0.05, 0.012, 0.26, -0.2 + i * 0.08, 1.16, 1.28, m.frame, 0.004, new THREE.Euler(-0.1, 0, 0))
  }

  /** A surface from sill to sill, `midY` high on the centreline; a higher `power` keeps it flat further out. */
  private crossDeck(zs: readonly number[], midY: (z: number) => number, power: number): THREE.BufferGeometry {
    return loft(zs.map(z => Array.from({ length: 25 }, (_, i) => {
      const u = i / 12 - 1
      const edge = this.sill(Math.sign(u) || 1, z)
      const mid = midY(z)
      return new THREE.Vector3(Math.abs(edge.x) * u, edge.y + (mid - edge.y) * (1 - Math.abs(u) ** power), z)
    })))
  }

  /** The glareshield's top surface, about the point it is hung from. Shared with subclasses for wear decals. */
  protected glareshieldSurface(): { geometry: THREE.BufferGeometry; position: THREE.Vector3 } {
    const position = new THREE.Vector3(0, LIP_Y, LIP_Z - 0.21)
    // Falls away ahead, so the sight line to the bottom of the head-up display stays clear.
    const geometry = this.crossDeck([LIP_Z, -0.9, -1.0, -1.1, -1.2, -1.3, -1.45], z => LIP_Y + (z - LIP_Z) * 0.055, 6)
    geometry.translate(-position.x, -position.y, -position.z)
    return { geometry, position }
  }

  /** Flat-black hood from sill to sill over the instrument panel, with a rolled lip toward the pilot. */
  private createGlareshield(): void {
    const { geometry, position } = this.glareshieldSurface()
    const hood = new THREE.Mesh(geometry, this.materials.antiGlare)
    // Canopy.ts finds this by name to lay the canopy frame's shadow on it.
    hood.name = 'Glareshield'
    hood.position.copy(position)
    hood.castShadow = hood.receiveShadow = true
    this.add(hood)

    const edge = Array.from({ length: 25 }, (_, i) => {
      const u = i / 12 - 1, s = this.sill(Math.sign(u) || 1, LIP_Z)
      return new THREE.Vector3(Math.abs(s.x) * u, s.y + (LIP_Y - s.y) * (1 - Math.abs(u) ** 6) - 0.012, LIP_Z)
    })
    this.fix(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 48, 0.014, 8), this.materials.antiGlare)
    // Closes the space beside the panel so no daylight shows round its edges.
    this.block(this.config.tubWidth + 0.06, 0.74, 0.04, 0, 0.96, -0.95, this.materials.antiGlare, 0.004, this.panelTilt())
  }

  private createSeat(): void {
    const m = this.materials
    this.block(0.56, 0.16, 0.66, 0, 0.3, 0.46, m.seat, 0.03, new THREE.Euler(-0.08, 0, 0))
    this.block(0.46, 0.1, 0.56, 0, 0.42, 0.44, m.cushion, 0.045, new THREE.Euler(-0.08, 0, 0))
    for (const side of [-1, 1]) {
      this.block(0.05, 0.26, 0.6, side * 0.275, 0.42, 0.48, m.seat, 0.02, new THREE.Euler(-0.08, 0, 0))
      this.block(0.055, 0.98, 0.07, side * 0.27, 0.85, 0.96, m.metal, 0.012, new THREE.Euler(-0.17, 0, 0))
      this.block(0.055, 0.56, 0.02, side * 0.115, 1.0, 0.74, m.harness, 0.008, new THREE.Euler(-0.2, 0, side * 0.1))
      this.block(0.07, 0.05, 0.03, side * 0.14, 0.76, 0.69, m.metal, 0.008, new THREE.Euler(-0.2, 0, 0))
      // Side bolsters either side of the headrest.
      this.block(0.08, 0.2, 0.12, side * 0.185, 1.3, 1.02, m.seat, 0.025, new THREE.Euler(-0.15, 0, -side * 0.12))
    }
    this.block(0.5, 0.9, 0.14, 0, 0.82, 0.9, m.seat, 0.04, new THREE.Euler(-0.18, 0, 0))
    this.block(0.4, 0.62, 0.08, 0, 0.8, 0.8, m.cushion, 0.035, new THREE.Euler(-0.18, 0, 0))
    // Narrow and below eye height: the tail shows over it when checking six.
    this.block(0.46, 0.17, 0.2, 0, 1.24, 1.05, m.seat, 0.03, new THREE.Euler(-0.15, 0, 0))
    this.block(0.25, 0.23, 0.11, 0, 1.36, 0.98, m.cushion, 0.045, new THREE.Euler(-0.12, 0, 0))
    // Ejection handle: the striped loop between the pilot's legs.
    const loop = [[-0.06, 0.44], [-0.05, 0.53], [0, 0.56], [0.05, 0.53], [0.06, 0.44]].map(([x, y]) => new THREE.Vector3(x, y, 0.14))
    this.fix(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop), 20, 0.012, 8), m.warning)
  }

  // ── Panel ──────────────────────────────────────────────────────────────────

  private createMainInstrumentPanel(): void {
    const { panelWidth: w, panelHeight: h, panelPosition: [x, y, z], russianStyle } = this.config
    const m = this.materials, tilt = this.panelTilt()
    this.fix(new THREE.BoxGeometry(w, h, 0.11), m.panel, new THREE.Vector3(x, y, z), tilt)

    const top = y + h / 2
    const keepOut: PanelRect[] = []
    const reserve = ([cx, cy]: readonly [number, number], iw: number, ih: number): void => {
      keepOut.push({ x: cx - iw / 2 + w / 2, y: top - cy - ih / 2, w: iw, h: ih })
    }

    if (this.config.panoramic) { this.createPanoramicDisplay(this.config.panoramic); reserve([0, PANORAMIC_Y], this.config.panoramic[0] + 0.08, this.config.panoramic[1] + 0.08) }
    for (const d of this.config.displays) { this.createDisplay(d); reserve(d.position, d.size[0] + 0.1, d.size[1] + 0.1) }
    for (const g of this.config.gauges) {
      const r = g.radius ?? 0.055
      this.mountInstrument(createDial(g.kind, r, russianStyle, m.screenFrame), g.position, 0)
      reserve(g.position, r * 2.4, r * 2.4)
    }
    for (const s of this.config.screens) {
      const [sw, sh] = s.size
      this.fix(new RoundedBoxGeometry(sw + 0.036, sh + 0.036, 0.03, 2, 0.008), m.screenFrame, this.panelMount(s.position[0], s.position[1], 0.03), tilt)
      this.mountInstrument(createScreen(s.kind, sw, sh, russianStyle), s.position, 0.031)
      reserve(s.position, sw + 0.05, sh + 0.05)
    }
    if (this.config.keypad) { this.createKeypad(this.config.keypad); reserve(this.config.keypad.position, this.config.keypad.size[0] + 0.02, this.config.keypad.size[1] + 0.02) }
    this.createMasterArm(this.config.masterArm)
    reserve(this.config.masterArm, 0.09, 0.1)
    this.createGearPanel(this.config.gear)
    reserve(this.config.gear, 0.13, 0.12)

    this.panelFace(w, h, this.panelMount(0, y, 0), new THREE.Quaternion().setFromEuler(tilt), 'panel', 7, keepOut)

    // Below the panel, over the pilot's shins, and the centre column.
    this.block(w * 0.96, 0.5, 0.1, 0, 0.42, -1.12, m.panel, 0.01, new THREE.Euler(-0.3, 0, 0))
    if (this.config.pedestal) {
      const lean = new THREE.Euler(-0.42, 0, 0)
      this.block(0.27, 0.56, 0.16, 0, 0.46, -0.83, m.panel, 0.01, lean)
      const q = new THREE.Quaternion().setFromEuler(lean)
      this.panelFace(0.25, 0.52, new THREE.Vector3(0, 0, 0.0815).applyQuaternion(q).add(new THREE.Vector3(0, 0.46, -0.83)), q, 'panel', 17)
    }
  }

  private mountInstrument(instrument: Instrument, [x, y]: readonly [number, number], proud: number): void {
    const { object } = instrument
    object.position.copy(this.panelMount(x, y, proud * 2))
    object.rotation.copy(this.panelTilt())
    this.add(object)
    this.instruments.push(instrument)
  }

  /** A multifunction display. The adapter finds its glass by the group's name and binds a page to it. */
  private createDisplay(spec: DisplaySpec): void {
    const m = this.materials
    const [w, h] = spec.size
    const at = this.panelMount(spec.position[0], spec.position[1], 0.05), tilt = this.panelTilt()
    const q = new THREE.Quaternion().setFromEuler(tilt)
    const rim = spec.buttons === false ? 0.036 : 0.085
    this.fix(new RoundedBoxGeometry(w + rim, h + rim, 0.05, 2, 0.01), m.screenFrame, at, tilt)
    if (spec.buttons !== false) {
      const key = (x: number, y: number): void => {
        this.fix(new RoundedBoxGeometry(0.02, 0.02, 0.012, 1, 0.003), m.button, new THREE.Vector3(x, y, 0.029).applyQuaternion(q).add(at), tilt)
      }
      for (let i = 0; i < 5; i++) {
        const f = -0.4 + i * 0.2
        key(f * w, h / 2 + 0.022); key(f * w, -h / 2 - 0.022)
        key(-w / 2 - 0.022, f * h); key(w / 2 + 0.022, f * h)
      }
    }
    const group = new THREE.Group()
    group.name = spec.name
    group.position.copy(at)
    group.rotation.copy(tilt)
    group.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), m.screen))
    this.add(group)
  }

  /** One sheet of glass; the adapter splits it into the two pages, under a status bar. */
  private createPanoramicDisplay([w, h]: readonly [number, number]): void {
    const at = this.panelMount(0, PANORAMIC_Y, 0.05), tilt = this.panelTilt()
    this.fix(new RoundedBoxGeometry(w + 0.05, h + 0.05, 0.05, 2, 0.014), this.materials.screenFrame, at, tilt)
    const bar = 0.045
    const group = new THREE.Group()
    group.name = 'PanoramicCockpitDisplay'
    group.position.copy(new THREE.Vector3(0, -bar / 2, 0).applyEuler(tilt).add(at))
    group.rotation.copy(tilt)
    group.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h - bar), this.materials.screen))
    this.add(group)
    this.mountInstrument(createScreen('strip', w, bar, this.config.russianStyle), [0, PANORAMIC_Y + h / 2 - bar / 2], 0.053)
  }

  private createKeypad({ position, size: [w, h], keys }: KeypadSpec): void {
    const m = this.materials, tilt = this.panelTilt()
    const q = new THREE.Quaternion().setFromEuler(tilt)
    const at = this.panelMount(position[0], position[1], 0.06)
    this.fix(new RoundedBoxGeometry(w, h, 0.06, 2, 0.01), m.screenFrame, at, tilt)
    const screenH = keys ? h * 0.3 : h - 0.03
    const screenY = keys ? h / 2 - screenH / 2 - 0.014 : 0
    this.mountInstrument(createScreen('keypad', w - 0.04, screenH, this.config.russianStyle), [position[0], position[1] + screenY], 0.0615)
    if (!keys) return
    const cols = Math.max(3, Math.round((w - 0.03) / 0.044)), rows = Math.max(2, Math.floor((h - screenH - 0.03) / 0.034))
    const gridTop = screenY - screenH / 2 - 0.012, stepY = (gridTop + h / 2 - 0.008) / rows
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const local = new THREE.Vector3((c - (cols - 1) / 2) * (w - 0.03) / cols, gridTop - (r + 0.5) * stepY, 0.034)
        this.fix(new RoundedBoxGeometry(0.03, Math.min(0.024, stepY * 0.8), 0.012, 1, 0.003), m.button, local.applyQuaternion(q).add(at), tilt)
      }
    }
  }

  /** Guarded red switch on its own plate. */
  private createMasterArm([x, y]: readonly [number, number]): void {
    const m = this.materials, tilt = this.panelTilt()
    const at = this.panelMount(x, y, 0.012), out = new THREE.Vector3(0, 0, 1).applyEuler(tilt)
    this.fix(new RoundedBoxGeometry(0.07, 0.085, 0.012, 1, 0.003), m.screenFrame, at, tilt)
    this.fix(new RoundedBoxGeometry(0.024, 0.046, 0.022, 1, 0.004), m.redButton, at.clone().addScaledVector(out, 0.016), tilt)
  }

  /** Landing-gear handle beside its three lamps. */
  private createGearPanel([x, y]: readonly [number, number]): void {
    const m = this.materials, tilt = this.panelTilt(), out = new THREE.Vector3(0, 0, 1).applyEuler(tilt)
    const plate = this.panelMount(x, y, 0.01)
    this.fix(new RoundedBoxGeometry(0.115, 0.1, 0.01, 1, 0.003), m.screenFrame, plate, tilt)
    const lever = plate.clone().addScaledVector(out, 0.03).add(new THREE.Vector3(-0.032, 0, 0))
    this.fix(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 8), m.metal, lever, new THREE.Euler(Math.PI / 2, 0, 0))
    this.fix(new THREE.CylinderGeometry(0.017, 0.017, 0.014, 20), m.redButton, lever.clone().addScaledVector(out, 0.028), new THREE.Euler(0, 0, Math.PI / 2))
    this.mountInstrument(createGearLamps(0.021), [x + 0.024, y], 0.012)
  }

  // ── Consoles and controls ──────────────────────────────────────────────────

  private createConsole(side: -1 | 1): void {
    const x = side * this.config.tubWidth * 0.415, tilt = new THREE.Euler(0.02, 0, side * -0.05)
    this.fix(new THREE.BoxGeometry(0.31, 0.23, 1.75), this.materials.panel, new THREE.Vector3(x, 0.52, 0.12), tilt)
    if (this.config.bareConsoles) return
    // Face up, with the top of the artwork forward so legends read from the seat.
    const q = new THREE.Quaternion().setFromEuler(tilt).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)))
    const at = new THREE.Vector3(0, 0.1165, 0).applyEuler(tilt).add(new THREE.Vector3(x, 0.52, 0.12))
    // Leave room for the throttle quadrant, or for a side stick's mount.
    const keepOut: PanelRect[] = side < 0 ? [{ x: 0, y: 0.5, w: 0.31, h: 0.62 }]
      : this.config.sideStick ? [{ x: 0, y: 0.52, w: 0.31, h: 0.36 }] : []
    this.panelFace(0.31, 1.75, at, q, 'console', side < 0 ? 11 : 13, keepOut)
  }

  private createControlStick(): void {
    const m = this.materials
    const side = this.config.sideStick
    // A side stick is a stub on the right console; a centre stick rises from the floor.
    const x = side ? 0.53 : 0, z = side ? -0.06 : -0.2, foot = side ? 0.64 : 0.34, gripY = side ? 0.80 : 0.88
    const shaft = gripY - foot - 0.03
    this.moving('ControlStickShaft', new THREE.CylinderGeometry(0.016, 0.022, shaft, 14), m.metal, x, foot + shaft / 2, z)
    this.moving('StickPart', new THREE.CylinderGeometry(0.024, 0.06, 0.07, 18), m.grip, x, foot + 0.03, z)
    this.moving('ControlStickGrip', new THREE.CapsuleGeometry(0.028, 0.1, 6, 14), m.grip, x, gripY, z - 0.005, new THREE.Euler(0.16, 0, 0))
    this.moving('StickPart', new RoundedBoxGeometry(0.064, 0.052, 0.062, 2, 0.02), m.grip, x, gripY + 0.082, z - 0.018, new THREE.Euler(0.28, 0, 0))
    this.moving('StickPart', new RoundedBoxGeometry(0.07, 0.014, 0.05, 2, 0.006), m.grip, x, gripY - 0.055, z)
    this.moving('StickHatSwitch', new THREE.CylinderGeometry(0.009, 0.012, 0.016, 10), m.button, x - 0.014, gripY + 0.112, z - 0.022, new THREE.Euler(0.28, 0, 0))
    this.moving('StickPart', new THREE.CylinderGeometry(0.007, 0.007, 0.012, 10), m.redButton, x + 0.018, gripY + 0.111, z - 0.016, new THREE.Euler(0.28, 0, 0))
    this.moving('StickTrigger', new RoundedBoxGeometry(0.013, 0.04, 0.016, 1, 0.005), m.redButton, x, gripY + 0.035, z - 0.045, new THREE.Euler(0.2, 0, 0))
  }

  private createThrottle(): void {
    const m = this.materials
    this.block(0.17, 0.06, 0.5, -0.53, 0.655, 0.05, m.screenFrame, 0.015)
    const twin = this.config.dualThrottle
    for (const dx of twin ? [-0.036, 0.036] : [0]) {
      this.fix(new RoundedBoxGeometry(0.014, 0.008, 0.42, 1, 0.003), m.grip, new THREE.Vector3(-0.53 + dx, 0.686, 0.05))
      this.moving('ThrottleLever', new RoundedBoxGeometry(0.018, 0.17, 0.03, 1, 0.005), m.metal, -0.53 + dx, 0.77, 0.05)
      this.moving('ThrottleGrip', new RoundedBoxGeometry(twin ? 0.066 : 0.1, 0.06, 0.12, 3, 0.024), m.grip, -0.53 + dx, 0.87, 0.04, new THREE.Euler(-0.12, 0, 0))
      this.moving('ThrottlePart', new THREE.CylinderGeometry(0.008, 0.01, 0.012, 10), m.button, -0.53 + dx, 0.902, 0.0)
    }
    this.moving('ThrottlePart', new THREE.CylinderGeometry(0.008, 0.008, 0.014, 10), m.redButton, twin ? -0.459 : -0.476, 0.872, 0.03, new THREE.Euler(0, 0, Math.PI / 2))
  }

  private createRudderPedals(): void {
    const m = this.materials
    for (const side of [-1, 1]) {
      this.moving('RudderPedalArm', new RoundedBoxGeometry(0.035, 0.035, 0.46, 1, 0.01), m.metal, side * 0.22, 0.23, -0.78, new THREE.Euler(-0.2, 0, 0))
      this.moving('RudderPedal', new RoundedBoxGeometry(0.17, 0.2, 0.03, 2, 0.012), m.metal, side * 0.22, 0.35, -0.97, new THREE.Euler(-0.38, 0, 0))
    }
  }

  /**
   * Head-up display hardware. The symbology is a separate plane the sim hangs
   * on the boresight; this is the frame round it, kept outside that picture.
   */
  private createHUD(): void {
    if (this.config.hud === 'none') return
    const m = this.materials
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 0.31), m.hudGlass)
    glass.name = 'HUDCombinerGlass'
    glass.position.set(0, 1.55, -0.95)
    glass.rotation.x = -0.08
    this.add(glass)
    // Projector housing, sunk into the glareshield.
    this.fix(loft([[-1.24, 0.2, 1.345], [-1.2, 0.24, 1.372], [-1.0, 0.31, 1.382], [-0.9, 0.31, 1.378]].map(([z, x, y]) =>
      [[-1, -0.06], [-0.94, 0], [0.94, 0], [1, -0.06]].map(([u, d]) => new THREE.Vector3(u! * x!, y! + d!, z!)))), m.antiGlare)

    const rim = this.config.hud === 'rim'
    const w = 0.335, bottom = 1.37, top = 1.708, r = rim ? 0.075 : 0.03
    const path: THREE.Vector3[] = [new THREE.Vector3(-w, bottom, -0.95)]
    for (const side of [-1, 1]) {
      for (let i = 0; i <= 6; i++) {
        const a = side < 0 ? Math.PI - i / 6 * Math.PI / 2 : Math.PI / 2 - i / 6 * Math.PI / 2
        path.push(new THREE.Vector3(side * (w - r) + Math.cos(a) * r, top - r + Math.sin(a) * r, -0.95))
      }
    }
    path.push(new THREE.Vector3(w, bottom, -0.95))
    this.fix(strip(path, rim ? 0.02 : 0.045, rim ? 0.007 : 0.014, new THREE.Vector3(0, 0, 1)), m.frame)
  }

  // ── Canopy ─────────────────────────────────────────────────────────────────

  private bow(z: number, height: number, rake: number, width: number, thick: number): THREE.Vector3[] {
    const foot = this.sill(1, z)
    const path = arch(z, foot.x, foot.y - 0.02, height, rake)
    this.fix(strip(path, width, thick, new THREE.Vector3(0, 0, 1)), this.materials.frame)
    return path
  }

  private createCanopyFrame(): void {
    const { canopy, canopyHeight: h, mirrors } = this.config
    if (canopy !== 'onepiece' && canopy !== 'thinbow') this.bow(1.02, h - 0.08, 0.05, 0.07, 0.03)
    if (canopy === 'bubble' || canopy === 'onepiece') return

    const front = canopy === 'thinbow' ? this.bow(-0.42, h, 0.12, 0.04, 0.02) : this.bow(-0.6, h - 0.05, 0.14, 0.06, 0.028)
    if (canopy === 'framed') {
      for (const side of [-1, 1]) {
        const head = front.reduce((a, b) => Math.abs(b.x - side * 0.38) < Math.abs(a.x - side * 0.38) ? b : a)
        const foot = new THREE.Vector3(side * 0.46, 1.33, -1.4)
        this.fix(strip([foot, foot.clone().lerp(head, 0.5), head], 0.035, 0.022, new THREE.Vector3(1, 0, 0)), this.materials.frame)
      }
    }
    if (mirrors) {
      const eye = new THREE.Vector3(0, 1.55, 0.42)
      for (const i of [6, 18, 30]) {
        const p = front[i]!
        const at = p.clone().lerp(eye, 0.05)
        // Halfway between the eye and straight aft, so the reflection is of what is behind the jet.
        const look = eye.clone().sub(at).normalize().add(new THREE.Vector3(0, 0, 1)).normalize()
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), look)
        this.fix(new RoundedBoxGeometry(0.15, 0.06, 0.02, 2, 0.01), this.materials.frame, at, q)
        this.fix(new THREE.PlaneGeometry(0.135, 0.046), this.materials.mirror, new THREE.Vector3(0, 0, 0.0115).applyQuaternion(q).add(at), q)
      }
    }
  }
}

const PANORAMIC_Y = 1.07
