import * as THREE from 'three'

/**
 * Procedural cockpit panel skins. A face is first planned (sub-panels and the
 * controls on them, in metres), then painted: seams, Dzus fasteners, legends,
 * knob rings and guard outlines. The cockpit model stands a real knob or
 * switch on each planned control, so the legends always belong to something.
 *
 * Canvas layout follows three.js BoxGeometry face UVs: on a +Z (pilot-facing)
 * face canvas-up is +Y; on a +Y (top) face canvas-up is forward (−Z), so
 * legends read upright from the seat in both cases.
 */

export type PanelStyle = 'console' | 'panel'

const PX_PER_M = 1300
const MAX_PX = 2048

const LEGENDS = [
  'RADAR', 'ECM', 'IFF', 'TACAN', 'ILS', 'COMM 1', 'COMM 2', 'NAV', 'FUEL', 'ENG',
  'OXY', 'CMDS', 'EXT LT', 'INT LT', 'ANTI ICE', 'PITOT HT', 'APU', 'HYD', 'ELEC',
  'GEN', 'BATT', 'AUDIO', 'MODE', 'ARM', 'SAFE', 'TEST', 'ON', 'OFF', 'NORM', 'EMER',
  'HMD', 'DL', 'INS', 'GPS', 'FLCS', 'ECS', 'TEMP', 'DEFOG', 'SEAT', 'CANOPY',
]
const LEGENDS_RU = [
  'РЛС', 'СПО', 'ОПОЗН', 'НАВИГ', 'ТОПЛИВО', 'ДВИГ', 'КИСЛОРОД', 'СВЯЗЬ', 'ОСВЕЩ',
  'ОБОГРЕВ', 'ГЕНЕР', 'АККУМ', 'ГИДРО', 'ВКЛ', 'ВЫКЛ', 'АВАР', 'ПРОВЕРКА', 'РЕЖИМ',
  'ОРУЖИЕ', 'ФОНАРЬ', 'КРЕСЛО', 'АРК', 'СОИ', 'БЦВМ',
]

/** Small deterministic PRNG so each surface looks the same every launch. */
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

const shade = (c: THREE.Color, k: number): string => {
  const out = c.clone().multiplyScalar(k)
  return `#${out.getHexString()}`
}

export type ControlKind = 'knob' | 'toggle' | 'button'
/** Metres from the face's top-left corner, y down. */
export interface PanelRect { x: number; y: number; w: number; h: number }
export interface PanelControl { kind: ControlKind; x: number; y: number; legend: number; room: number }
export interface PanelModule extends PanelRect { title: number; controls: PanelControl[] }
export interface PanelPlan { w: number; h: number; modules: PanelModule[]; seed: number }

const overlaps = (a: PanelRect, b: PanelRect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Lay out a panel face `w` x `h` metres. Nothing is put where `keepOut` says a
 * display or dial sits; a sub-panel mostly behind one loses its title too.
 */
export function planPanel(w: number, h: number, style: PanelStyle, seed: number, keepOut: readonly PanelRect[] = []): PanelPlan {
  const rand = rng(seed)
  const pick = (): number => Math.floor(rand() * 1000)
  const clear = (r: PanelRect): boolean => !keepOut.some(k => overlaps(k, r))
  const modules = (style === 'console' ? consoleModules(w, h, rand) : panelModules(w, h, rand)).map((m): PanelModule => {
    const title = pick()
    const controls: PanelControl[] = []
    const inner = { x: m.x + 0.016, y: m.y + 0.026, w: m.w - 0.032, h: m.h - 0.038 }
    if (inner.w >= 0.03 && inner.h >= 0.03) {
      const rows = Math.max(1, Math.min(3, Math.floor(inner.h / 0.06)))
      const cols = Math.max(1, Math.min(5, Math.floor(inner.w / 0.055)))
      const cw = inner.w / cols, ch = inner.h / rows
      for (let r = 0; r < rows; r++) {
        // One kind per row, as real panels group like with like.
        const k = rand()
        const kind: ControlKind = k < 0.35 ? 'knob' : k < 0.75 ? 'toggle' : 'button'
        for (let c = 0; c < cols; c++) {
          const x = inner.x + (c + 0.5) * cw, y = inner.y + (r + 0.42) * ch
          const legend = pick()
          if (clear({ x: x - 0.024, y: y - 0.022, w: 0.048, h: 0.052 })) controls.push({ kind, x, y, legend, room: cw - 0.004 })
        }
      }
    }
    return { ...m, title: clear({ x: m.x + m.w / 2 - 0.03, y: m.y + 0.006, w: 0.06, h: 0.014 }) ? title : -1, controls }
  })
  return { w, h, modules, seed }
}

/**
 * Paint a planned face. Returns null outside a browser (the node test canvas
 * stub has no text or path API).
 */
export function createPanelTexture(plan: PanelPlan, base: THREE.Color, russian = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const scale = Math.min(PX_PER_M, MAX_PX / Math.max(plan.w, plan.h))
  const W = Math.max(32, Math.round(plan.w * scale))
  const H = Math.max(32, Math.round(plan.h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!ctx || typeof ctx.fillText !== 'function' || typeof ctx.arc !== 'function') return null

  const rand = rng(plan.seed ^ 0x5bd1e995)
  const mm = scale / 1000

  // Base paint with faint mottling so large faces don't read as flat colour.
  ctx.fillStyle = shade(base, 1)
  ctx.fillRect(0, 0, W, H)
  for (let i = 0; i < (W * H) / 900; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)'
    const s = (2 + rand() * 6) * mm
    ctx.fillRect(rand() * W, rand() * H, s, s)
  }
  for (const m of plan.modules) drawModule(ctx, m, base, scale, rand, russian ? LEGENDS_RU : LEGENDS, russian ? '#e6e4da' : '#dcdfd8')

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** Console tops: full-width modules stacked fore and aft, as on real side consoles. */
function consoleModules(W: number, H: number, rand: () => number): PanelRect[] {
  const out: PanelRect[] = []
  const gap = 0.004, margin = 0.01
  let y = margin
  while (y < H - margin - 0.06) {
    const h = Math.min(H - margin - y, 0.11 + rand() * 0.13)
    out.push({ x: margin, y, w: W - 2 * margin, h })
    y += h + gap
  }
  return out
}

/** Instrument panel faces: a loose grid of sub-panels. */
function panelModules(W: number, H: number, rand: () => number): PanelRect[] {
  const out: PanelRect[] = []
  const margin = 0.014, gap = 0.006
  const cols = Math.max(1, Math.round(W / 0.26))
  const rows = Math.max(1, Math.round(H / 0.2))
  const cw = (W - 2 * margin - (cols - 1) * gap) / cols
  const rh = (H - 2 * margin - (rows - 1) * gap) / rows
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Occasionally merge with the next column so the grid isn't uniform.
      const span = c < cols - 1 && rand() < 0.25 ? 2 : 1
      out.push({ x: margin + c * (cw + gap), y: margin + r * (rh + gap), w: cw * span + gap * (span - 1), h: rh })
      c += span - 1
    }
  }
  return out
}

function drawModule(
  ctx: CanvasRenderingContext2D, m: PanelModule, base: THREE.Color, scale: number,
  rand: () => number, words: string[], legendColor: string,
): void {
  const mm = scale / 1000
  const x = m.x * scale, y = m.y * scale, w = m.w * scale, h = m.h * scale
  // Recessed seam: dark groove with a light lower/right bevel.
  ctx.lineWidth = 2.2 * mm
  ctx.strokeStyle = shade(base, 0.45)
  ctx.strokeRect(x, y, w, h)
  ctx.lineWidth = 0.9 * mm
  ctx.strokeStyle = shade(base, 1.35)
  ctx.beginPath()
  ctx.moveTo(x + w + 1.4 * mm, y)
  ctx.lineTo(x + w + 1.4 * mm, y + h + 1.4 * mm)
  ctx.lineTo(x, y + h + 1.4 * mm)
  ctx.stroke()

  // Dzus fasteners in each corner.
  const inset = 7 * mm, r = 3.2 * mm
  for (const [fx, fy] of [[x + inset, y + inset], [x + w - inset, y + inset], [x + inset, y + h - inset], [x + w - inset, y + h - inset]] as const) {
    ctx.fillStyle = shade(base, 0.7)
    ctx.beginPath(); ctx.arc(fx, fy, r, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = shade(base, 0.35)
    ctx.lineWidth = 0.8 * mm
    const a = rand() * Math.PI
    ctx.beginPath()
    ctx.moveTo(fx - Math.cos(a) * r * 0.8, fy - Math.sin(a) * r * 0.8)
    ctx.lineTo(fx + Math.cos(a) * r * 0.8, fy + Math.sin(a) * r * 0.8)
    ctx.stroke()
  }

  const word = (i: number): string => words[i % words.length]!
  ctx.fillStyle = legendColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (m.title >= 0) {
    ctx.font = `bold ${Math.round(8.5 * mm)}px Arial, sans-serif`
    ctx.fillText(word(m.title), x + w / 2, y + 13 * mm, w - 30 * mm)
  }

  ctx.font = `${Math.round(6.5 * mm)}px Arial, sans-serif`
  ctx.strokeStyle = legendColor
  ctx.lineWidth = 0.9 * mm
  for (const c of m.controls) {
    const cx = c.x * scale, cy = c.y * scale
    if (c.kind === 'knob') {
      // Index ring with tick marks round the knob.
      const kr = 14 * mm
      ctx.beginPath(); ctx.arc(cx, cy, kr, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke()
      for (let t = 0; t < 7; t++) {
        const a = Math.PI * 0.75 + (t / 6) * Math.PI * 1.5
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * kr, cy + Math.sin(a) * kr)
        ctx.lineTo(cx + Math.cos(a) * (kr + 3 * mm), cy + Math.sin(a) * (kr + 3 * mm))
        ctx.stroke()
      }
    }
    ctx.fillText(word(c.legend), cx, cy + 21 * mm, c.room * scale)
  }
}
