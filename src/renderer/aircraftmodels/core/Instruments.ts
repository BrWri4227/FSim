import * as THREE from 'three'

/** What the cockpit's own instruments can read, sampled once a frame. */
export interface CockpitReadings {
  iasKts: number
  mach: number
  altitudeFt: number
  vviFpm: number
  g: number
  alphaDeg: number
  headingDeg: number
  pitchDeg: number
  rollDeg: number
  /** Engine speed, percent. Follows the spooled thrust, not the lever. */
  rpmPct: number
  afterburner: boolean
  fuelKg: number
  fuelCapacityKg: number
  /** 0 = up, 1 = down and locked. */
  gearPosition: number
  flaps: number
  speedBrake: boolean
  weapon: string
  gunRounds: number
  flares: number
  chaff: number
}

export type DialKind =
  | 'airspeed' | 'altimeter' | 'vvi' | 'gmeter' | 'aoa' | 'mach' | 'rpm' | 'temp' | 'fuel' | 'attitude' | 'compass'
export type ScreenKind = 'keypad' | 'nav' | 'engine' | 'flight' | 'strip'

export interface Instrument {
  readonly object: THREE.Object3D
  update(r: CockpitReadings): void
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const DEG = Math.PI / 180
const KT_TO_KMH = 1.852
const FT_TO_M = 0.3048

/** A 2D canvas, or null where there is none (node tests) so callers can fall back to plain paint. */
function canvas2d(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
  return ctx && typeof ctx.fillText === 'function' && typeof ctx.arc === 'function' ? ctx : null
}

function textureOf(ctx: CanvasRenderingContext2D): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(ctx.canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

// ── Dials ────────────────────────────────────────────────────────────────────

/** Angles are clockwise from twelve o'clock, degrees. */
interface Scale {
  legend: string
  min: number
  max: number
  from: number
  to: number
  major: number
  minor: number
  /** Divide the printed numbers by this. */
  printPer?: number
  red?: number
  /** Second, shorter hand: its own full-turn value. */
  shortHandPer?: number
  read: (r: CockpitReadings) => number
}

function scaleFor(kind: DialKind, metric: boolean): Scale {
  switch (kind) {
    case 'airspeed': return metric
      ? { legend: 'км/ч', min: 0, max: 1600, from: 0, to: 330, major: 200, minor: 50, printPer: 100, read: r => r.iasKts * KT_TO_KMH }
      : { legend: 'KIAS', min: 0, max: 900, from: 0, to: 330, major: 100, minor: 50, printPer: 100, read: r => r.iasKts }
    // One turn of the long hand is 1000; the short hand turns once in 10 000.
    case 'altimeter': return metric
      ? { legend: 'M', min: 0, max: 1000, from: 0, to: 360, major: 100, minor: 50, printPer: 100, shortHandPer: 10000, read: r => r.altitudeFt * FT_TO_M }
      : { legend: 'ALT', min: 0, max: 1000, from: 0, to: 360, major: 100, minor: 50, printPer: 100, shortHandPer: 10000, read: r => r.altitudeFt }
    case 'vvi': return metric
      ? { legend: 'м/с', min: -200, max: 200, from: 115, to: 425, major: 50, minor: 25, read: r => r.vviFpm / 196.85 }
      : { legend: 'VVI', min: -20000, max: 20000, from: 115, to: 425, major: 5000, minor: 2500, printPer: 1000, read: r => r.vviFpm }
    case 'gmeter': return { legend: 'G', min: -4, max: 10, from: 215, to: 510, major: 2, minor: 1, red: 9, read: r => r.g }
    case 'aoa': return { legend: metric ? 'α' : 'AOA', min: -10, max: 40, from: 215, to: 505, major: 10, minor: 5, red: 30, read: r => r.alphaDeg }
    case 'mach': return { legend: 'M', min: 0, max: 2.5, from: 215, to: 505, major: 0.5, minor: 0.1, read: r => r.mach }
    case 'rpm': return { legend: metric ? 'об %' : 'RPM', min: 0, max: 110, from: 200, to: 500, major: 20, minor: 10, red: 103, read: r => r.rpmPct }
    // Turbine temperature tracks engine speed, with a step for the afterburner.
    case 'temp': return { legend: metric ? '°C' : 'FTIT', min: 0, max: 1200, from: 200, to: 500, major: 200, minor: 100, printPer: 100, red: 1050, read: r => 250 + r.rpmPct * 6.6 + (r.afterburner ? 70 : 0) }
    case 'fuel': return { legend: metric ? 'ТОПЛ' : 'FUEL', min: 0, max: 100, from: 215, to: 505, major: 25, minor: 5, read: r => 100 * r.fuelKg / Math.max(1, r.fuelCapacityKg) }
    default: throw new Error(`no scale for ${kind}`)
  }
}

const FACE_PX = 256

function paintScale(s: Scale): THREE.CanvasTexture | null {
  const c = canvas2d(FACE_PX, FACE_PX)
  if (!c) return null
  const mid = FACE_PX / 2
  c.fillStyle = '#0b0d0e'
  c.fillRect(0, 0, FACE_PX, FACE_PX)
  c.translate(mid, mid)
  const at = (v: number): number => (s.from + (s.to - s.from) * (v - s.min) / (s.max - s.min)) * DEG
  const tick = (v: number, length: number, width: number): void => {
    const a = at(v)
    c.strokeStyle = s.red !== undefined && v >= s.red ? '#ff4a3a' : '#eef0ea'
    c.lineWidth = width
    c.beginPath()
    c.moveTo(Math.sin(a) * 118, -Math.cos(a) * 118)
    c.lineTo(Math.sin(a) * (118 - length), -Math.cos(a) * (118 - length))
    c.stroke()
  }
  if (s.red !== undefined) {
    c.strokeStyle = '#ff4a3a'
    c.lineWidth = 7
    c.beginPath()
    c.arc(0, 0, 118, at(s.red) - Math.PI / 2, at(s.max) - Math.PI / 2)
    c.stroke()
  }
  const steps = Math.round((s.max - s.min) / s.minor)
  for (let i = 0; i <= steps; i++) tick(s.min + i * s.minor, 13, 3)
  c.fillStyle = '#eef0ea'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold 31px Arial, sans-serif'
  const majors = Math.round((s.max - s.min) / s.major)
  const fullTurn = s.to - s.from >= 360
  for (let i = 0; i <= majors; i++) {
    const v = s.min + i * s.major, a = at(v)
    tick(v, 24, 6)
    if (fullTurn && i === majors) continue
    c.fillText(String(Math.abs(Math.round(v / (s.printPer ?? 1) * 10) / 10)), Math.sin(a) * 77, -Math.cos(a) * 77)
  }
  c.font = 'bold 23px Arial, sans-serif'
  c.fillStyle = '#aeb6ae'
  c.fillText(s.legend, 0, 38)
  return textureOf(c)
}

/** Self-lit so the instruments read at night the way integral lighting does. */
function faceMaterial(map: THREE.Texture | null, fallback: number): THREE.MeshStandardMaterial {
  return map
    ? new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.75 })
    : new THREE.MeshStandardMaterial({ color: fallback, emissive: fallback, emissiveIntensity: 0.4, roughness: 0.75 })
}

const NEEDLE = new THREE.MeshStandardMaterial({ color: 0xf6f7f2, emissive: 0xf6f7f2, emissiveIntensity: 0.4, roughness: 0.7 })
const HUB = new THREE.MeshStandardMaterial({ color: 0x141617, roughness: 0.6 })
const AMBER = new THREE.MeshStandardMaterial({ color: 0xffa31a, emissive: 0xffa31a, emissiveIntensity: 0.4, roughness: 0.6 })

/** A tapered hand pointing at twelve, pivoting on its own origin. */
function hand(length: number, width: number): THREE.Mesh {
  const g = new THREE.BufferGeometry()
  const w = width / 2, tail = -length * 0.22
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w, tail, 0, w, tail, 0, w, length * 0.8, 0, -w, length * 0.8, 0, 0, length, 0], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4])
  return new THREE.Mesh(g, NEEDLE)
}

/**
 * One round instrument of radius `r`, facing +Z with its back at z = 0. The
 * numbers are painted once; only the hands (or ball, or card) move.
 */
export function createDial(kind: DialKind, r: number, metric: boolean, bezel: THREE.Material): Instrument {
  const group = new THREE.Group()
  group.name = `Dial_${kind}`
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.13, 8, 32), bezel)
  ring.position.z = 0.006
  group.add(ring)
  const face = (map: THREE.Texture | null, fallback: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(r, 36), faceMaterial(map, fallback))
    mesh.position.z = 0.004
    return mesh
  }

  if (kind === 'attitude') {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r * 0.95, 32, 24), faceMaterial(paintBall(), 0x3a6ea5))
    // Pitch about the ball's own axis, then roll about the line of sight.
    ball.rotation.order = 'ZXY'
    // Flattened, so a deep ball still sits in a shallow case.
    const socket = new THREE.Group()
    socket.scale.z = 0.35
    socket.add(ball)
    const wings = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.95, r * 0.07), AMBER)
    const dot = new THREE.Mesh(new THREE.CircleGeometry(r * 0.08, 12), AMBER)
    wings.position.z = dot.position.z = r * 0.36
    group.add(socket, wings, dot)
    return { object: group, update: s => { ball.rotation.x = s.pitchDeg * DEG; ball.rotation.z = s.rollDeg * DEG } }
  }

  if (kind === 'compass') {
    const card = face(paintCompass(), 0x101315)
    const lubber = new THREE.Mesh(new THREE.ConeGeometry(r * 0.09, r * 0.2, 3), AMBER)
    lubber.position.set(0, r * 0.86, 0.008)
    lubber.rotation.z = Math.PI
    const jet = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.07, r * 0.5), AMBER)
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.36, r * 0.07), AMBER)
    jet.position.z = wing.position.z = 0.007
    group.add(card, lubber, jet, wing)
    return { object: group, update: s => { card.rotation.z = s.headingDeg * DEG } }
  }

  const scale = scaleFor(kind, metric)
  const long = hand(r * 0.86, r * 0.1)
  long.position.z = 0.009
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.13, r * 0.13, 0.006, 16), HUB)
  hub.rotation.x = Math.PI / 2
  hub.position.z = 0.01
  group.add(face(paintScale(scale), 0x0b0d0e), long, hub)
  const short = scale.shortHandPer ? hand(r * 0.55, r * 0.15) : null
  if (short) {
    short.position.z = 0.007
    group.add(short)
  }
  return {
    object: group,
    update: s => {
      const v = scale.read(s)
      const shown = scale.shortHandPer ? ((v % scale.max) + scale.max) % scale.max : clamp(v, scale.min, scale.max)
      long.rotation.z = -(scale.from + (scale.to - scale.from) * (shown - scale.min) / (scale.max - scale.min)) * DEG
      if (short) short.rotation.z = -(v / scale.shortHandPer!) * 2 * Math.PI
    },
  }
}

/** Attitude ball: sky over ground with pitch lines. The map wraps so u = 0.25 faces the pilot. */
function paintBall(): THREE.CanvasTexture | null {
  const c = canvas2d(512, 256)
  if (!c) return null
  c.fillStyle = '#3f79b8'
  c.fillRect(0, 0, 512, 128)
  c.fillStyle = '#5b3f28'
  c.fillRect(0, 128, 512, 128)
  c.fillStyle = '#f4f4ee'
  c.fillRect(0, 126, 512, 4)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold 13px Arial, sans-serif'
  for (let deg = -80; deg <= 80; deg += 10) {
    if (deg === 0) continue
    const y = 128 - deg / 90 * 128
    const half = deg % 30 === 0 ? 30 : 16
    c.fillRect(128 - half, y - 1, half * 2, 2)
    if (deg % 30 === 0) { c.fillText(String(Math.abs(deg)), 128 - half - 11, y); c.fillText(String(Math.abs(deg)), 128 + half + 11, y) }
  }
  return textureOf(c)
}

function paintCompass(): THREE.CanvasTexture | null {
  const c = canvas2d(FACE_PX, FACE_PX)
  if (!c) return null
  c.fillStyle = '#0d1012'
  c.fillRect(0, 0, FACE_PX, FACE_PX)
  c.translate(FACE_PX / 2, FACE_PX / 2)
  c.strokeStyle = c.fillStyle = '#eef0ea'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold 25px Arial, sans-serif'
  for (let d = 0; d < 360; d += 10) {
    c.save()
    c.rotate(d * DEG)
    const major = d % 30 === 0
    c.lineWidth = major ? 5 : 3
    c.beginPath()
    c.moveTo(0, -120)
    c.lineTo(0, major ? -98 : -108)
    c.stroke()
    if (major) c.fillText(d % 90 === 0 ? 'NESW'[d / 90]! : String(d / 10), 0, -80)
    c.restore()
  }
  return textureOf(c)
}

// ── Screens ──────────────────────────────────────────────────────────────────

const GREEN = '#3dff7c'
const CYAN = '#62d8ff'
const WHITE = '#eef2ee'
const DIM = '#5b6a66'
const WARN = '#ffb000'
/** Backing pixels per metre of glass. */
const SCREEN_PX_PER_M = 1150
/** Secondary screens change slowly; redrawing them every frame would be wasted upload. */
const SCREEN_INTERVAL_MS = 120

type Draw = (c: CanvasRenderingContext2D, w: number, h: number, r: CockpitReadings, metric: boolean) => void

/**
 * A small secondary display `w` x `h` metres, facing +Z. Not an MFD: it has no
 * pages and nothing on it can be selected.
 */
export function createScreen(kind: ScreenKind, w: number, h: number, metric: boolean): Instrument {
  const ctx = canvas2d(Math.round(w * SCREEN_PX_PER_M), Math.round(h * SCREEN_PX_PER_M))
  const texture = ctx ? textureOf(ctx) : null
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial(texture ? { map: texture } : { color: 0x050a08 }),
  )
  mesh.name = `Screen_${kind}`
  let drawnAt = -Infinity
  return {
    object: mesh,
    update: r => {
      const now = performance.now()
      if (!ctx || !texture || now - drawnAt < SCREEN_INTERVAL_MS) return
      drawnAt = now
      const { width, height } = ctx.canvas
      ctx.fillStyle = '#040807'
      ctx.fillRect(0, 0, width, height)
      ctx.textBaseline = 'middle'
      SCREENS[kind](ctx, width, height, r, metric)
      texture.needsUpdate = true
    },
  }
}

const font = (px: number): string => `bold ${Math.max(8, Math.round(px))}px monospace`
const speedText = (r: CockpitReadings, metric: boolean): string => String(Math.round(r.iasKts * (metric ? KT_TO_KMH : 1)))
const altText = (r: CockpitReadings, metric: boolean): string => String(Math.round(r.altitudeFt * (metric ? FT_TO_M : 1)))
const heading = (r: CockpitReadings): string => String(Math.round(r.headingDeg + 360) % 360).padStart(3, '0')
const fuelText = (r: CockpitReadings, metric: boolean): string => metric ? `${Math.round(r.fuelKg)}` : `${Math.round(r.fuelKg * 2.2046 / 10) * 10}`
const lowFuel = (r: CockpitReadings): boolean => r.fuelKg < r.fuelCapacityKg * 0.15
const gearText = (r: CockpitReadings): string => r.gearPosition <= 0.01 ? 'UP' : r.gearPosition >= 0.99 ? 'DN' : '--'

const SCREENS: Record<ScreenKind, Draw> = {
  /** Up-front controller: weapon, heading and what is left to spend. */
  keypad(c, w, h, r) {
    const wide = w > h * 3
    const lines = wide
      ? [`${r.weapon}  HDG ${heading(r)}`]
      : [r.weapon, `HDG ${heading(r)}`, `GUN ${r.gunRounds}`, `F${r.flares} C${r.chaff}`]
    const step = h / lines.length
    c.font = font(Math.min(step * 0.72, w / 8.5))
    c.textAlign = 'left'
    c.fillStyle = GREEN
    lines.forEach((t, i) => c.fillText(t, w * 0.05, step * (i + 0.5), w * 0.9))
  },

  /** Heading-up compass rose with speed and height in the corners. */
  nav(c, w, h, r, metric) {
    const cx = w / 2, cy = h * 0.55, R = Math.min(w, h) * 0.37
    c.save()
    c.translate(cx, cy)
    c.strokeStyle = DIM
    c.lineWidth = Math.max(1, R * 0.015)
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke()
    c.beginPath(); c.arc(0, 0, R * 0.5, 0, Math.PI * 2); c.stroke()
    c.rotate(-r.headingDeg * DEG)
    c.strokeStyle = c.fillStyle = WHITE
    c.lineWidth = Math.max(1, R * 0.02)
    c.font = font(R * 0.2)
    c.textAlign = 'center'
    for (let d = 0; d < 360; d += 10) {
      c.save()
      c.rotate(d * DEG)
      c.beginPath(); c.moveTo(0, -R); c.lineTo(0, -R * (d % 30 === 0 ? 0.88 : 0.94)); c.stroke()
      if (d % 30 === 0) c.fillText(d % 90 === 0 ? 'NESW'[d / 90]! : String(d / 10), 0, -R * 0.74)
      c.restore()
    }
    c.restore()
    c.strokeStyle = CYAN
    c.lineWidth = Math.max(2, R * 0.04)
    c.beginPath()
    c.moveTo(cx, cy - R * 0.2); c.lineTo(cx, cy + R * 0.2)
    c.moveTo(cx - R * 0.16, cy); c.lineTo(cx + R * 0.16, cy)
    c.stroke()
    c.fillStyle = GREEN
    c.font = font(h * 0.075)
    c.textAlign = 'center'
    c.fillText(heading(r), cx, h * 0.07)
    c.textAlign = 'left'
    c.fillText(speedText(r, metric), w * 0.03, h * 0.07)
    c.textAlign = 'right'
    c.fillText(altText(r, metric), w * 0.97, h * 0.07)
  },

  /** Engine and fuel block, with gear, flaps and speed brake below. */
  engine(c, w, h, r, metric) {
    const rows: [string, string, number, boolean][] = [
      ['RPM', `${Math.round(r.rpmPct)}`, r.rpmPct / 110, r.rpmPct > 103],
      [r.afterburner ? 'A/B' : 'TMP', `${Math.round(250 + r.rpmPct * 6.6 + (r.afterburner ? 70 : 0))}`, (250 + r.rpmPct * 6.6) / 1200, false],
      ['FUEL', fuelText(r, metric), r.fuelKg / Math.max(1, r.fuelCapacityKg), lowFuel(r)],
    ]
    const step = h / 4
    c.font = font(Math.min(step * 0.55, w / 15))
    rows.forEach(([name, value, fill, warn], i) => {
      const y = step * (i + 0.5)
      c.textAlign = 'left'
      c.fillStyle = WHITE
      c.fillText(name, w * 0.03, y)
      c.strokeStyle = DIM
      c.lineWidth = 2
      c.strokeRect(w * 0.27, y - step * 0.22, w * 0.42, step * 0.44)
      c.fillStyle = warn ? WARN : GREEN
      c.fillRect(w * 0.27, y - step * 0.22, w * 0.42 * clamp(fill, 0, 1), step * 0.44)
      c.textAlign = 'right'
      c.fillText(value, w * 0.97, y)
    })
    c.textAlign = 'left'
    c.fillStyle = CYAN
    c.fillText(`GEAR ${gearText(r)}`, w * 0.03, step * 3.5)
    c.fillText(`FLAP ${r.flaps}`, w * 0.42, step * 3.5)
    if (r.speedBrake) { c.textAlign = 'right'; c.fillStyle = WARN; c.fillText('BRK', w * 0.97, step * 3.5) }
  },

  /** Attitude picture with speed and height: the standby display. */
  flight(c, w, h, r, metric) {
    const cx = w / 2, cy = h / 2, perDeg = h / 50
    c.save()
    c.beginPath(); c.rect(0, 0, w, h); c.clip()
    c.translate(cx, cy)
    c.rotate(-r.rollDeg * DEG)
    const y = r.pitchDeg * perDeg, far = (w + h) * 5
    c.fillStyle = '#1d4f86'; c.fillRect(-far, y - far, far * 2, far)
    c.fillStyle = '#4a3420'; c.fillRect(-far, y, far * 2, far)
    c.strokeStyle = WHITE
    c.lineWidth = Math.max(1, h * 0.008)
    for (let d = -90; d <= 90; d += 10) {
      const half = d === 0 ? far : w * 0.09, ly = y - d * perDeg
      c.beginPath(); c.moveTo(-half, ly); c.lineTo(half, ly); c.stroke()
    }
    c.restore()
    c.strokeStyle = WARN
    c.lineWidth = Math.max(2, h * 0.018)
    c.beginPath()
    c.moveTo(cx - w * 0.2, cy); c.lineTo(cx - w * 0.07, cy); c.lineTo(cx, cy + h * 0.05)
    c.lineTo(cx + w * 0.07, cy); c.lineTo(cx + w * 0.2, cy)
    c.stroke()
    c.font = font(h * 0.1)
    const box = (text: string, x: number, align: CanvasTextAlign): void => {
      const bw = w * 0.235
      c.fillStyle = 'rgba(0,0,0,0.75)'
      c.fillRect(align === 'left' ? x : x - bw, cy - h * 0.07, bw, h * 0.14)
      c.fillStyle = GREEN
      c.textAlign = align
      c.fillText(text, align === 'left' ? x + 3 : x - 3, cy, bw - 6)
    }
    box(speedText(r, metric), 0, 'left')
    box(altText(r, metric), w, 'right')
  },

  /** One-line status bar along the top of a panoramic display. */
  strip(c, w, h, r, metric) {
    const cells: [string, boolean][] = [
      [`ENG ${Math.round(r.rpmPct)}%`, false], [`FUEL ${fuelText(r, metric)}`, lowFuel(r)], [`GEAR ${gearText(r)}`, false],
      [`HDG ${heading(r)}`, false], [r.weapon, false], [`GUN ${r.gunRounds}`, r.gunRounds <= 0], [`F${r.flares} C${r.chaff}`, r.flares <= 0],
    ]
    c.font = font(Math.min(h * 0.6, w / 75))
    c.textAlign = 'center'
    const step = w / cells.length
    cells.forEach(([text, warn], i) => {
      c.fillStyle = warn ? WARN : CYAN
      c.fillText(text, step * (i + 0.5), h / 2, step * 0.94)
      if (i > 0) { c.fillStyle = DIM; c.fillRect(step * i, h * 0.15, 1, h * 0.7) }
    })
  },
}

/** Three landing-gear lamps: dark when up, red while travelling, green when locked. */
export function createGearLamps(spacing: number): Instrument {
  const group = new THREE.Group()
  group.name = 'GearLamps'
  const lamp = new THREE.MeshStandardMaterial({ color: 0x15201a, emissive: 0x000000, emissiveIntensity: 0.9, roughness: 0.4 })
  for (const [x, y] of [[0, 0.7], [-1, -0.4], [1, -0.4]] as const) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.008, 12), lamp)
    mesh.rotation.x = Math.PI / 2
    mesh.position.set(x * spacing, y * spacing, 0.004)
    group.add(mesh)
  }
  return {
    object: group,
    update: r => { lamp.emissive.setHex(r.gearPosition <= 0.01 ? 0x000000 : r.gearPosition >= 0.99 ? 0x18ff50 : 0xff2a18) },
  }
}
