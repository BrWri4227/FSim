import type { AircraftSpec } from '../types/aircraft'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { handlingSummary, measureHandling } from '../data/aircraft/handling'

/**
 * Handling card for the selected airframe (roadmap item 20): measured roll,
 * turn and approach numbers, plus a preview of the standard turn drawn against
 * the rest of the roster so players can compare before choosing.
 */
export function handlingCard(spec: AircraftSpec): HTMLElement {
  const wrap = document.createElement('div')
  wrap.style.cssText = 'border:1px solid #226644;padding:12px 14px;margin-top:12px;display:flex;gap:16px;flex-wrap:wrap;align-items:center;background:#07140d'
  const m = measureHandling(spec)
  const roster = AIRCRAFT_ROSTER.map(measureHandling)

  const text = document.createElement('div')
  text.style.cssText = 'flex:1;min-width:220px;font:11px/1.7 monospace;color:#9fdcb7'
  const title = document.createElement('div')
  title.textContent = `HANDLING · ${spec.displayName}`
  title.style.cssText = 'color:#aaffcc;letter-spacing:2px;margin-bottom:4px'
  const lines = document.createElement('pre')
  lines.style.cssText = 'margin:0;font:inherit'
  lines.textContent = [
    `Roll to 90°       ${m.rollTo90Sec.toFixed(2)} s   (350 kt, full roll)`,
    `Standard turn     ${m.turnRateDegS.toFixed(1)} °/s  (400 kt, 10,000 ft)`,
    `Approach          ${Math.round(m.approachKts)} kt at ${m.approachAoADeg.toFixed(1)}° AoA`,
  ].join('\n')
  const summary = document.createElement('div')
  summary.textContent = handlingSummary(m, roster)
  summary.style.cssText = 'color:#e6ffb0;margin-top:6px'
  text.append(title, lines, summary)

  wrap.append(text, turnPreview(spec, roster))
  return wrap
}

/** Top-down 10-second turn: this aircraft bright, the rest of the roster faint. */
function turnPreview(spec: AircraftSpec, roster: ReturnType<typeof measureHandling>[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 220
  canvas.height = 150
  canvas.title = 'Same 10-second turn for every aircraft. Brighter line is your selection.'
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const all = roster.flatMap(r => r.turnTrack)
  const maxN = Math.max(...all.map(p => p[0]), 1)
  const maxE = Math.max(...all.map(p => Math.abs(p[1])), 1)
  const scale = Math.min((canvas.width - 20) / (2 * maxE), (canvas.height - 20) / maxN)
  const toXY = ([n, e]: [number, number]): [number, number] =>
    [canvas.width / 2 + e * scale, canvas.height - 10 - n * scale]
  ctx.fillStyle = '#041009'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const draw = (track: Array<[number, number]>, color: string, width: number) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    track.forEach((p, i) => {
      const [x, y] = toXY(p)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
  }
  const mine = measureHandling(spec)
  for (const r of roster) if (r !== mine) draw(r.turnTrack, '#1f5a3d', 1)
  draw(mine.turnTrack, '#5dff9e', 2.5)
  ctx.fillStyle = '#7fbf9a'
  ctx.font = '10px monospace'
  ctx.fillText('10 s turn, top view', 6, 13)
  return canvas
}
