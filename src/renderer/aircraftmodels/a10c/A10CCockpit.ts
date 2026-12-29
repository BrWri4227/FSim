import * as THREE from 'three'
import { DetailedCockpit } from '../core/DetailedCockpit'
import { RWR_COUNTS_H, RWR_COUNTS_MESH, RWR_COUNTS_W, RWR_SCOPE_MESH } from '../../cockpit/RWRDisplay'
import { RWR_SCOPE_H, RWR_SCOPE_W } from '../../cockpit/MFDPages/EWPage'

/**
 * A-10C interior, built on the shared DetailedCockpit tub, seat, stick, dual
 * throttles, HUD frame and canopy bows (so the pilot's eye lines up with the
 * same EYE offset every other cockpit uses, and with the A-10C exterior's
 * eye point at z = -4.4 m, y = +1.4 m).
 *
 * What is specific to the A-10C:
 * - two paired MFDs (`LeftMFD`, `RightMFD`) with twenty on-screen bezel keys
 *   each, five per edge, named `<face>_OSB_<edge><n>` with an invisible, larger
 *   hit pad on top so the keys can be clicked at default zoom;
 * - live dials in a column outboard of each MFD and in pairs above them;
 * - named switch groups on both side consoles, with the countermeasures group
 *   (`CMSPGroup`, switches only: the counts are a readout, not a control) and
 *   the dedicated RWR (`RWRBay`) between the two faces: a scope and, under it,
 *   the flare and chaff counts, both drawn by `cockpit/RWRDisplay`;
 * - light surface wear: scuffs and edge wear on the main panel, consoles and
 *   glareshield. The display glass is never covered.
 *
 * Proportions and panel layout are by eye from the type's general arrangement,
 * not from a drawing; they make no claim of fidelity beyond the layout.
 */

/** Visible screen size of one MFD, metres. */
export const A10C_MFD_SIZE_M: [number, number] = [0.28, 0.28]
/** MFD centre, panel coordinates: x offset from centreline, y height. */
const MFD_X = 0.31
const MFD_Y = 0.95

/** Bezel key positions along an edge, as a fraction of the edge length (see MFDRenderer.tabCenterFraction). */
const KEY_FRACTION = [0.1, 0.3, 0.5, 0.7, 0.9]
/** Dedicated RWR: bay width (clear of the MFD frames at 0.12 m) and the width of the scope and counts faces. */
const RWR_BAY_W_M = 0.22
const RWR_SCOPE_WIDTH_M = 0.20
const RWR_FACE_W_M = 0.12
const BUTTON_M = 0.024
/** Side of the invisible click pad over each key, metres. */
const PAD_M = 0.044

export type BezelEdge = 'T' | 'B' | 'L' | 'R'
export type MfdSide = 'left' | 'right'

/** Every key id on one face: T1..T5, B1..B5, L1..L5, R1..R5. */
export const BEZEL_KEYS: readonly string[] = (['T', 'B', 'L', 'R'] as const).flatMap(e => [1, 2, 3, 4, 5].map(n => `${e}${n}`))

export class A10CCockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'A-10C Cockpit',
      // MFD faces are built below (named keys and click pads).
      displays: [],
      gauges: [
        { kind: 'airspeed', position: [-0.565, 1.1], radius: 0.043 }, { kind: 'aoa', position: [-0.565, 0.97], radius: 0.043 }, { kind: 'gmeter', position: [-0.565, 0.84], radius: 0.043 },
        { kind: 'rpm', position: [0.565, 1.1], radius: 0.043 }, { kind: 'temp', position: [0.565, 0.97], radius: 0.043 }, { kind: 'fuel', position: [0.565, 0.84], radius: 0.043 },
        { kind: 'attitude', position: [-0.3, 1.235], radius: 0.06 }, { kind: 'altimeter', position: [-0.45, 1.235], radius: 0.055 },
        { kind: 'compass', position: [0.3, 1.235], radius: 0.06 }, { kind: 'vvi', position: [0.45, 1.235], radius: 0.055 },
      ],
      keypad: { position: [0, 1.235], size: [0.3, 0.14], keys: true },
      masterArm: [0, 0.71], gear: [-0.5, 0.69],
      canopy: 'framed',
      canopyHeight: 0.98,
      // The generic control grid is replaced by the named groups below.
      bareConsoles: true,
    })
    this.createMfdFace('LeftMFD', 'left', -MFD_X)
    this.createMfdFace('RightMFD', 'right', MFD_X)
    this.createMfdLegends()
    this.createRwrBay()
    this.createConsoleGroups()
    this.createWear()
  }

  /** One MFD: frame, screen plane (bound to the renderer by the sim adapter), and 20 named bezel keys. */
  private createMfdFace(name: string, side: MfdSide, x: number): void {
    const [w, h] = A10C_MFD_SIZE_M
    const group = new THREE.Group()
    group.name = name
    group.position.copy(this.panelMount(x, MFD_Y, 0.065))
    group.rotation.x = this.config.panelRotationX
    group.add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.065), this.materials.screenFrame))
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.materials.screen)
    screen.position.z = 0.036
    group.add(screen)

    const padMat = new THREE.MeshBasicMaterial({ visible: false })
    for (const edge of ['T', 'B', 'L', 'R'] as const) {
      KEY_FRACTION.forEach((f, i) => {
        // T and B run left to right, L and R run bottom to top, matching the tab row on the canvas.
        const along = edge === 'T' || edge === 'B' ? -w / 2 + f * w : -h / 2 + f * h
        const px = edge === 'T' || edge === 'B' ? along : (edge === 'L' ? -w / 2 - 0.032 : w / 2 + 0.032)
        const py = edge === 'L' || edge === 'R' ? along : (edge === 'T' ? h / 2 + 0.032 : -h / 2 - 0.032)
        const key = `${edge}${i + 1}`
        const button = new THREE.Mesh(new THREE.BoxGeometry(BUTTON_M, BUTTON_M, 0.025), this.materials.button)
        button.name = `${name}_OSB_${key}`
        button.position.set(px, py, 0.045)
        const pad = new THREE.Mesh(new THREE.BoxGeometry(PAD_M, PAD_M, 0.02), padMat)
        pad.name = `${name}_PAD_${key}`
        pad.position.set(px, py, 0.05)
        pad.userData = { mfd: side, osb: key }
        group.add(button, pad)
      })
    }
    this.add(group)
  }

  /** Engraved MFD labels under each face, crisp and clear of the glass. */
  private createMfdLegends(): void {
    const [, h] = A10C_MFD_SIZE_M
    for (const [text, x] of [['L MFD', -MFD_X], ['R MFD', MFD_X]] as const) {
      this.addLegend(this, `${text} legend`, text, this.panelMount(x, MFD_Y - h / 2 - 0.09, 0.004), 0.1, 0.022)
    }
  }

  /**
   * The dedicated RWR, between the two MFDs and clear of both frames and click
   * pads. Its scope (`rwr_scope`) and counts readout (`rwr_counts`) are plain
   * basic-material planes the cockpit controller binds canvases to; neither has
   * a bezel key or a click pad, so nothing here can be pressed.
   */
  private createRwrBay(): void {
    const group = new THREE.Group()
    group.name = 'RWRBay'
    group.position.copy(this.panelMount(0, MFD_Y, 0.02))
    group.rotation.x = this.config.panelRotationX
    group.add(new THREE.Mesh(new THREE.BoxGeometry(RWR_BAY_W_M, 0.32, 0.02), this.materials.screenFrame))

    const face = (name: string, widthM: number, heightM: number, y: number): void => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(widthM, heightM),
        new THREE.MeshBasicMaterial({ color: 0x001a0d, side: THREE.DoubleSide }),
      )
      mesh.name = name
      mesh.position.set(0, y, 0.012)
      group.add(mesh)
    }
    face(RWR_SCOPE_MESH, RWR_SCOPE_WIDTH_M, RWR_SCOPE_WIDTH_M * RWR_SCOPE_H / RWR_SCOPE_W, 0.056)
    face(RWR_COUNTS_MESH, RWR_FACE_W_M, RWR_FACE_W_M * RWR_COUNTS_H / RWR_COUNTS_W, -0.09)
    this.add(group)
    this.addLegend(this, 'RWR legend', 'RWR', this.panelMount(0, MFD_Y - 0.18, 0.004), 0.06, 0.02)
  }

  /** Orientation of a side console's top face (the console box is tilted, see DetailedCockpit.createConsole). */
  private consoleTilt(side: -1 | 1): THREE.Quaternion {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(0.02, 0, side * -0.05))
  }

  /** A point on a console's top face: `z` along the console in cockpit coordinates, `up` metres above the surface. */
  private consolePoint(side: -1 | 1, z: number, up: number): THREE.Vector3 {
    const x = side * this.config.tubWidth * 0.415
    // The console box is 0.23 m deep (so its top face is 0.115 m above its centre) and centred at z = 0.12.
    return new THREE.Vector3(0, 0.115 + up, z - 0.12).applyQuaternion(this.consoleTilt(side)).add(new THREE.Vector3(x, 0.52, 0.12))
  }

  /** Six named switch groups, three per side console, laid along the console tops. */
  private createConsoleGroups(): void {
    // The throttle quadrant fills the left console from z = -0.2 to 0.3.
    const groups: [string, string, -1 | 1, number][] = [
      ['EngineStartGroup', 'ENGINE', -1, -0.45],
      ['FuelGroup', 'FUEL', -1, 0.46],
      ['LightingGroup', 'LIGHTS', -1, 0.77],
      ['CMSPGroup', 'CMSP', 1, -0.45],
      ['ArmamentGroup', 'ARM', 1, -0.12],
      ['CommGroup', 'COMM', 1, 0.21],
    ]
    for (const [name, legend, side, z] of groups) this.createSwitchGroup(name, legend, side, z)
  }

  /** A recessed plate with a legend, a row of toggles and a row of push keys. */
  private createSwitchGroup(name: string, legend: string, side: -1 | 1, z: number): void {
    const group = new THREE.Group()
    group.name = name
    group.position.copy(this.consolePoint(side, z, 0.006))
    group.quaternion.copy(this.consoleTilt(side))
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, 0.28), this.materials.screenFrame)
    plate.name = `${name}Plate`
    group.add(plate)
    for (let i = 0; i < 4; i++) {
      const lx = -0.09 + i * 0.06
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 12), this.materials.metal)
      base.name = 'ToggleSwitchBase'
      base.position.set(lx, 0.012, -0.07)
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 0.012), this.materials.metal)
      lever.name = 'ToggleSwitchLever'
      lever.position.set(lx, 0.032, -0.07)
      lever.rotation.x = i % 2 === 0 ? 0.35 : -0.35
      const key = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.016, 0.03), (i + (side > 0 ? 1 : 0)) % 4 === 0 ? this.materials.redButton : this.materials.button)
      key.name = 'ConsoleButton'
      key.position.set(lx, 0.014, 0.02)
      group.add(base, lever, key)
    }
    this.addLegend(group, `${name} legend`, legend, new THREE.Vector3(0, 0.0075, 0.105), 0.2, 0.03, true)
    this.add(group)
  }

  /**
   * A printed legend plate. Skipped where there is no 2D canvas (node tests),
   * the same way the panel skins are. `flat` lays it on a horizontal surface
   * with the text reading from the pilot's seat.
   */
  private addLegend(parent: THREE.Object3D, name: string, text: string, at: THREE.Vector3, widthM: number, heightM: number, flat = false): void {
    const tex = paintLegend(text, widthM, heightM)
    if (!tex) return
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(widthM, heightM),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }),
    )
    plate.name = name
    plate.position.copy(at)
    plate.rotation.x = flat ? -Math.PI / 2 : this.config.panelRotationX
    parent.add(plate)
  }

  /**
   * Light wear: faint scuffs and bare-edge highlights on the main panel,
   * console tops and glareshield. Painted as translucent decals a few
   * millimetres off the paint, never over a display.
   */
  private createWear(): void {
    const [, py] = this.config.panelPosition
    const t = this.config.panelRotationX, ph = this.config.panelHeight
    this.addWear('PanelWear', this.config.panelWidth * 0.98, ph * 0.98, this.panelMount(0, py, 0.004), new THREE.Quaternion().setFromEuler(new THREE.Euler(t, 0, 0)), 1)

    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
    for (const side of [-1, 1] as const) {
      const q = this.consoleTilt(side).clone().multiply(flat)
      this.addWear(side < 0 ? 'LeftConsoleWear' : 'RightConsoleWear', 0.3, 1.72, this.consolePoint(side, 0.12, 0.003), q, 2 + side)
    }
    // The glareshield is curved, so its wear follows the same surface a few millimetres up.
    const shield = this.glareshieldSurface()
    shield.position.y += 0.003
    this.addWear('GlareshieldWear', this.config.tubWidth, 0.6, shield.position, new THREE.Quaternion(), 5, shield.geometry)
  }

  private addWear(name: string, widthM: number, heightM: number, at: THREE.Vector3, rotation: THREE.Quaternion, salt: number, surface?: THREE.BufferGeometry): void {
    const tex = paintWear(widthM, heightM, salt)
    if (!tex) return
    const mesh = new THREE.Mesh(
      surface ?? new THREE.PlaneGeometry(widthM, heightM),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }),
    )
    mesh.name = name
    mesh.position.copy(at)
    mesh.quaternion.copy(rotation)
    this.add(mesh)
  }
}

/** Deterministic PRNG (same generator as the panel skins) so wear is identical each launch. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvasFor(widthM: number, heightM: number, pxPerM: number): { ctx: CanvasRenderingContext2D; W: number; H: number } | null {
  if (typeof document === 'undefined') return null
  const W = Math.max(32, Math.min(1024, Math.round(widthM * pxPerM)))
  const H = Math.max(32, Math.min(1024, Math.round(heightM * pxPerM)))
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!ctx || typeof ctx.fillText !== 'function' || typeof ctx.arc !== 'function' || typeof ctx.stroke !== 'function') return null
  return { ctx, W, H }
}

/** Crisp white-on-transparent legend. Null where there is no 2D canvas. */
function paintLegend(text: string, widthM: number, heightM: number): THREE.CanvasTexture | null {
  const c = canvasFor(widthM, heightM, 1000)
  if (!c) return null
  const { ctx, W, H } = c
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#e8ebe4'
  ctx.font = `bold ${Math.round(H * 0.7)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, W / 2, H / 2)
  const tex = new THREE.CanvasTexture(c.ctx.canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Faint scratches, smudges and bare edges on a transparent ground. Null where there is no 2D canvas. */
function paintWear(widthM: number, heightM: number, seed: number): THREE.CanvasTexture | null {
  const c = canvasFor(widthM, heightM, 500)
  if (!c) return null
  const { ctx, W, H } = c
  const rand = rng(0xa10c + seed * 7919)
  ctx.clearRect(0, 0, W, H)
  // Scratches: short, thin, mostly light, very low alpha.
  for (let i = 0; i < 70; i++) {
    const x = rand() * W, y = rand() * H, len = 6 + rand() * 30, a = rand() * Math.PI
    ctx.strokeStyle = rand() < 0.7 ? `rgba(220,224,218,${0.05 + rand() * 0.09})` : `rgba(0,0,0,${0.08 + rand() * 0.1})`
    ctx.lineWidth = 0.6 + rand() * 0.8
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
    ctx.stroke()
  }
  // Bare-metal highlights along the edges, where hands and sleeves rub.
  ctx.fillStyle = 'rgba(205,210,205,0.07)'
  ctx.fillRect(0, 0, W, 2)
  ctx.fillRect(0, H - 2, W, 2)
  ctx.fillRect(0, 0, 2, H)
  ctx.fillRect(W - 2, 0, 2, H)
  // A few soft smudges.
  for (let i = 0; i < 6; i++) {
    const x = rand() * W, y = rand() * H, r = 12 + rand() * 30
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(0,0,0,0.07)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const tex = new THREE.CanvasTexture(c.ctx.canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
