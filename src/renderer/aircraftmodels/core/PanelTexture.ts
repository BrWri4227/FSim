import * as THREE from 'three'

/**
 * Procedural cockpit panel skins: sub-panel seams, Dzus fasteners, switch
 * legends, knob rings and guard outlines, painted at real scale so a legend is
 * about a centimetre tall whatever the surface size.
 *
 * Canvas layout follows three.js BoxGeometry face UVs: on a +Z (pilot-facing)
 * face canvas-up is +Y; on a +Y (top) face canvas-up is forward (−Z), so
 * legends read upright from the seat in both cases.
 */

export type PanelStyle = 'console' | 'panel'

const PX_PER_M = 1100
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

/**
 * Paint a panel face `widthM` × `heightM` metres. Returns null outside a
 * browser (the node test canvas stub has no text or path API).
 */
export function createPanelTexture(
  widthM: number, heightM: number, base: THREE.Color, style: PanelStyle, seed: number, russian = false,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const scale = Math.min(PX_PER_M, MAX_PX / Math.max(widthM, heightM))
  const W = Math.max(32, Math.round(widthM * scale))
  const H = Math.max(32, Math.round(heightM * scale))
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!ctx || typeof ctx.fillText !== 'function' || typeof ctx.arc !== 'function') return null

  const rand = rng(seed)
  const mm = scale / 1000
  const words = russian ? LEGENDS_RU : LEGENDS
  const legendColor = russian ? '#f2f0e6' : '#eceee8'

  // Base paint with faint mottling so large faces don't read as flat colour.
  ctx.fillStyle = shade(base, 1)
  ctx.fillRect(0, 0, W, H)
  for (let i = 0; i < (W * H) / 900; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)'
    const s = (2 + rand() * 6) * mm
    ctx.fillRect(rand() * W, rand() * H, s, s)
  }

  const modules = style === 'console' ? consoleModules(W, H, mm, rand) : panelModules(W, H, mm, rand)
  for (const m of modules) drawModule(ctx, m, base, mm, rand, words, legendColor)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

type Rect = { x: number; y: number; w: number; h: number }

/** Console tops: full-width modules stacked fore and aft, as on real side consoles. */
function consoleModules(W: number, H: number, mm: number, rand: () => number): Rect[] {
  const out: Rect[] = []
  const gap = 4 * mm, margin = 10 * mm
  let y = margin
  while (y < H - margin - 60 * mm) {
    const h = Math.min(H - margin - y, (110 + rand() * 170) * mm)
    // Some rows split into two side-by-side modules.
    if (rand() < 0.3 && W > 200 * mm) {
      const split = W * (0.4 + rand() * 0.2)
      out.push({ x: margin, y, w: split - margin - gap / 2, h })
      out.push({ x: split + gap / 2, y, w: W - split - margin - gap / 2, h })
    } else {
      out.push({ x: margin, y, w: W - 2 * margin, h })
    }
    y += h + gap
  }
  return out
}

/** Instrument panel faces: an outer frame plus a loose grid of sub-panels. */
function panelModules(W: number, H: number, mm: number, rand: () => number): Rect[] {
  const out: Rect[] = []
  const margin = 14 * mm, gap = 6 * mm
  const cols = Math.max(1, Math.round(W / (260 * mm)))
  const rows = Math.max(1, Math.round(H / (200 * mm)))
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
  ctx: CanvasRenderingContext2D, m: Rect, base: THREE.Color, mm: number,
  rand: () => number, words: string[], legendColor: string,
): void {
  // Recessed seam: dark groove with a light lower/right bevel.
  ctx.lineWidth = 2.2 * mm
  ctx.strokeStyle = shade(base, 0.45)
  ctx.strokeRect(m.x, m.y, m.w, m.h)
  ctx.lineWidth = 0.9 * mm
  ctx.strokeStyle = shade(base, 1.35)
  ctx.beginPath()
  ctx.moveTo(m.x + m.w + 1.4 * mm, m.y)
  ctx.lineTo(m.x + m.w + 1.4 * mm, m.y + m.h + 1.4 * mm)
  ctx.lineTo(m.x, m.y + m.h + 1.4 * mm)
  ctx.stroke()

  // Dzus fasteners in each corner.
  const inset = 7 * mm, r = 3.2 * mm
  for (const [fx, fy] of [[m.x + inset, m.y + inset], [m.x + m.w - inset, m.y + inset], [m.x + inset, m.y + m.h - inset], [m.x + m.w - inset, m.y + m.h - inset]] as const) {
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

  // Module title along the top edge.
  const pick = () => words[Math.floor(rand() * words.length)]!
  ctx.fillStyle = legendColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `bold ${Math.round(8.5 * mm)}px Arial, sans-serif`
  ctx.fillText(pick(), m.x + m.w / 2, m.y + 13 * mm, m.w - 30 * mm)

  // A row or two of controls: knob rings, toggle guards and indicator boxes, each labelled.
  const inner = { x: m.x + 16 * mm, y: m.y + 26 * mm, w: m.w - 32 * mm, h: m.h - 38 * mm }
  if (inner.w < 30 * mm || inner.h < 30 * mm) return
  const rows = inner.h > 120 * mm ? 2 : 1
  const cols = Math.max(1, Math.min(4, Math.floor(inner.w / (55 * mm))))
  ctx.font = `${Math.round(6.5 * mm)}px Arial, sans-serif`
  for (let rr = 0; rr < rows; rr++) {
    for (let cc = 0; cc < cols; cc++) {
      const cx = inner.x + (cc + 0.5) * (inner.w / cols)
      const cy = inner.y + (rr + 0.45) * (inner.h / rows)
      const kind = rand()
      ctx.strokeStyle = legendColor
      ctx.lineWidth = 0.9 * mm
      if (kind < 0.4) {
        // Rotary knob: white index ring with tick marks.
        const kr = 11 * mm
        ctx.beginPath(); ctx.arc(cx, cy, kr, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke()
        for (let t = 0; t < 5; t++) {
          const a = Math.PI * 0.75 + (t / 4) * Math.PI * 1.5
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(a) * kr, cy + Math.sin(a) * kr)
          ctx.lineTo(cx + Math.cos(a) * (kr + 3 * mm), cy + Math.sin(a) * (kr + 3 * mm))
          ctx.stroke()
        }
      } else if (kind < 0.75) {
        // Toggle: guard outline with ON / OFF legends either side.
        ctx.strokeRect(cx - 6 * mm, cy - 10 * mm, 12 * mm, 20 * mm)
        ctx.fillText(words === LEGENDS_RU ? 'ВКЛ' : 'ON', cx, cy - 15 * mm)
        ctx.fillText(words === LEGENDS_RU ? 'ВЫКЛ' : 'OFF', cx, cy + 15 * mm)
      } else {
        // Indicator / push-button cap outline.
        ctx.fillStyle = shade(base, 0.55)
        ctx.fillRect(cx - 10 * mm, cy - 7 * mm, 20 * mm, 14 * mm)
        ctx.strokeRect(cx - 10 * mm, cy - 7 * mm, 20 * mm, 14 * mm)
        ctx.fillStyle = legendColor
      }
      ctx.fillText(pick(), cx, cy + (kind < 0.75 && kind >= 0.4 ? 24 : 19) * mm, inner.w / cols - 4 * mm)
    }
  }
}
