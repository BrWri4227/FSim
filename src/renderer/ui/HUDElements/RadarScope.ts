import type { DataLinkContact, RadarState } from '../../types/radar'
import type { Vec3, Quat } from '../../types/common'
import { mToNm } from '../../utils/Units'
import { v3dist } from '../../utils/MathUtils'
import { scanAngles, scanCentreElDeg } from '../../avionics/RadarDetection'
import { computeRelativeKinematics } from './TargetGeometry'

const MS_TO_KTS = 1.94384

/** Dynamic launch zone for the selected missile against the current target. */
export interface RadarDLZ {
  rMinM: number
  rNeM: number
  rMaxM: number
  rangeM: number
}

/** Range and azimuth on the scope. With an attitude, azimuth is in the level scan frame, like the sweep line. */
export function computeTrackBScope(
  trackPos: Vec3,
  ownPos: Vec3,
  ownAttitudeQuat?: Quat,
): { rangeM: number; azDeg: number } {
  const rangeM = v3dist(trackPos, ownPos)
  let azDeg: number
  if (ownAttitudeQuat) {
    const wd: Vec3 = [
      trackPos[0] - ownPos[0],
      trackPos[1] - ownPos[1],
      trackPos[2] - ownPos[2],
    ]
    azDeg = scanAngles(ownAttitudeQuat, wd).azDeg
  } else {
    const dx = trackPos[1] - ownPos[1]
    const dy = trackPos[0] - ownPos[0]
    azDeg = Math.atan2(dx, dy) * (180 / Math.PI)
  }
  return { rangeM, azDeg }
}

const green = '#62ffa6'
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const signed = (v: number) => (Math.round(v) >= 0 ? '+' : '') + Math.round(v)

export function drawRadarScope(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radar: RadarState,
  ownPos: Vec3,
  ownAttitudeQuat?: Quat,
  ownVelNED?: Vec3,
  dlz?: RadarDLZ,
  /** Tracks a missile in flight is taking datalink from — tagged "M" so the pilot sees which are supported. */
  guidedIds?: ReadonlySet<string>,
  picture: readonly DataLinkContact[] = [],
  detailed = false,
): void {
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 1
  ctx.font = 'bold 11px monospace'
  ctx.fillStyle = '#031914'
  ctx.fillRect(x, y, w, 18)
  ctx.fillStyle = green
  ctx.fillText(radar.mode, x + 6, y + 9)
  ctx.textAlign = 'right'
  ctx.fillText(`${Math.round(mToNm(radar.rangeModeM))} NM`, x + w - 6, y + 9)
  ctx.textAlign = 'center'
  if (radar.mode === 'OFF') {
    ctx.fillText('RADAR OFF', x + w / 2, y + h / 2)
    ctx.restore()
    return
  }

  const ground = radar.mode === 'GMTI'
  const el = radar.elevationBarDeg + (ownAttitudeQuat ? scanCentreElDeg(ownAttitudeQuat) : 0)
  const scan = ground ? '' : `B${radar.barIndex + 1} EL${signed(el)}  `
  ctx.fillStyle = '#a2cfbb'
  ctx.font = '10px monospace'
  ctx.fillText(`${scan}${radar.tracks.length}T`, x + w / 2, y + 9)

  const left = x + 21, right = x + w - 17
  const top = y + 23, bottom = y + h - (detailed ? 53 : 38)
  const azX = (az: number) => left + (az + 60) / 120 * (right - left)
  const rngY = (m: number) => bottom - m / radar.rangeModeM * (bottom - top)
  const line = (ax: number, ay: number, bx: number, by: number) => {
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.stroke()
  }
  ctx.strokeStyle = '#438c72'
  ctx.strokeRect(left, top, right - left, bottom - top)
  ctx.fillStyle = '#a2cfbb'
  for (let i = 1; i < 4; i++) {
    const r = i * radar.rangeModeM / 4
    ctx.strokeStyle = '#225747'
    line(left, rngY(r), right, rngY(r))
    ctx.fillText(String(Math.round(mToNm(r))), x + 10, rngY(r))
  }
  for (let az = -60; az <= 60; az += 15) {
    const px = azX(az)
    ctx.strokeStyle = az === 0 ? '#408769' : '#225747'
    if (az % 30 === 0) {
      if (Math.abs(az) < 60) line(px, top, px, bottom)
      ctx.fillText(az === 0 ? '0' : signed(az), px, bottom + 8)
    }
    ctx.strokeStyle = '#80b69d'
    line(px, bottom, px, bottom - (az % 30 ? 3 : 5))
  }
  if (!ground) {
    const sweep = azX(clamp(radar.azimuthDeg, -60, 60))
    ctx.strokeStyle = '#63ffa888'
    line(sweep, top, sweep, bottom)
    ctx.fillStyle = green
    ctx.fillRect(sweep - 3, top - 2, 6, 3)
    const bars = radar.scanBarsElDeg
    const hi = Math.max(...bars), lo = Math.min(...bars)
    const fraction = hi > lo ? clamp((hi - radar.elevationBarDeg) / (hi - lo), 0, 1) : 0.5
    ctx.fillRect(left - 4, top + fraction * (bottom - top - 6), 2, 6)
  }
  if (dlz && dlz.rMaxM > dlz.rMinM && dlz.rMinM <= radar.rangeModeM) {
    const sx = right + 6
    const zoneY = (m: number) => rngY(clamp(m, 0, radar.rangeModeM))
    const min = zoneY(dlz.rMinM), max = zoneY(dlz.rMaxM)
    ctx.strokeStyle = green
    line(sx, max, sx, min)
    for (const py of [min, max]) line(sx - 3, py, sx + 2, py)
    ctx.fillStyle = green
    const ne = zoneY(clamp(dlz.rNeM, dlz.rMinM, dlz.rMaxM))
    ctx.fillRect(sx - 2, ne, 4, min - ne)
    const py = zoneY(dlz.rangeM)
    ctx.fillStyle = dlz.rangeM >= dlz.rMinM && dlz.rangeM <= dlz.rMaxM ? '#ffffff' : '#ffb649'
    ctx.beginPath()
    ctx.moveTo(sx + 2, py)
    ctx.lineTo(sx + 8, py - 4)
    ctx.lineTo(sx + 8, py + 4)
    ctx.fill()
  }

  const ids = new Map(picture.map(c => [c.entityId, c.classification]))
  const tracks = radar.tracks.map(t => {
    const { rangeM, azDeg } = computeTrackBScope(t.positionNED, ownPos, ownAttitudeQuat)
    const priority = t.entityId === radar.sttTargetId ? 2 : t.entityId === radar.selectedTrackId ? 1 : 0
    const outside = Math.abs(azDeg) > 60 || rangeM > radar.rangeModeM
    const px = clamp(azX(azDeg), left + 5, right - 5)
    const py = clamp(rngY(rangeM), top + 5, bottom - 5)
    const id = ground ? 'UNKNOWN' : ids.get(t.entityId) ?? 'UNKNOWN'
    const color = id === 'FRIENDLY' ? '#55e6ff' : id === 'HOSTILE' ? '#ff716a' : green
    const focus = priority === 2 ? '#ffffff' : priority === 1 ? '#ffe15a' : color
    return { t, rangeM, azDeg, priority, outside, px, py, id, color, focus }
  }).filter(p => !p.outside || p.priority).sort((a, b) => b.priority - a.priority)

  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top, right - left, bottom - top)
  ctx.clip()
  for (const { t, priority, outside, px, py, color } of tracks) {
    if (outside) continue
    if (priority === 2) {
      ctx.strokeStyle = '#ffffff60'
      line(px, top, px, bottom)
    }
    if (ground) continue
    const [n, e, d] = t.positionNED
    const [vn, ve, vd] = t.velocityNED
    const lead = computeTrackBScope([n + vn * 12, e + ve * 12, d + vd * 12], ownPos, ownAttitudeQuat)
    const dx = azX(lead.azDeg) - px, dy = rngY(lead.rangeM) - py
    const scale = 22 / Math.max(22, Math.hypot(dx, dy))
    ctx.strokeStyle = color + '99'
    line(px, py, px + dx * scale, py + dy * scale)
  }
  ctx.restore()

  // Paint the lock last so a nearby return can't obscure its outline.
  for (let i = tracks.length - 1; i >= 0; i--) {
    const { t, priority, outside, px, py, id, color, focus, azDeg } = tracks[i]!
    ctx.lineWidth = 1.5
    if (outside) {
      const dx = Math.abs(azDeg) > 60 ? Math.sign(azDeg) : 0
      const dy = dx ? 0 : -1
      ctx.fillStyle = focus
      ctx.beginPath()
      ctx.moveTo(px + 5 * dx, py + 5 * dy)
      ctx.lineTo(px - 4 * dx + 5 * dy, py - 4 * dy - 5 * dx)
      ctx.lineTo(px - 4 * dx - 5 * dy, py - 4 * dy + 5 * dx)
      ctx.fill()
      continue
    }
    const memory = t.confidence < 0.6
    ctx.globalAlpha = Math.max(0.45, Math.min(1, t.confidence + 0.15))
    ctx.strokeStyle = ctx.fillStyle = color
    if (memory) ctx.setLineDash([2, 2])
    ctx.beginPath()
    if (ground) {
      ctx.moveTo(px - 5, py + 3)
      ctx.lineTo(px, py - 4)
      ctx.lineTo(px + 5, py + 3)
    } else if (id === 'FRIENDLY') {
      ctx.arc(px, py, 4, 0, Math.PI * 2)
    } else if (id === 'HOSTILE') {
      ctx.moveTo(px, py - 5)
      ctx.lineTo(px + 5, py)
      ctx.lineTo(px, py + 5)
      ctx.lineTo(px - 5, py)
      ctx.closePath()
    } else {
      ctx.rect(px - 3, py - 3, 6, 6)
    }
    if (!ground && t.confidence >= 0.95) ctx.fill()
    else ctx.stroke()
    if (memory) ctx.setLineDash([])
    ctx.globalAlpha = 1
    ctx.strokeStyle = focus
    if (priority === 2) ctx.strokeRect(px - 7, py - 7, 14, 14)
    if (priority === 1) {
      for (const dx of [-1, 1]) {
        line(px + dx * 8, py - 7, px + dx * 8, py + 7)
        for (const dy of [-7, 7]) line(px + dx * 8, py + dy, px + dx * 4, py + dy)
      }
    }
  }

  // Reserve every symbol first. Move labels to a free side or omit them.
  const occupied = tracks.map(({ px, py, priority }) => {
    const pad = priority ? 10 : 6
    return { l: px - pad, r: px + pad, t: py - pad, b: py + pad }
  })
  ctx.font = 'bold 10px monospace'
  ctx.textAlign = 'left'
  for (const { t, px, py, focus, rangeM, outside } of tracks) {
    if (outside) continue
    const support = guidedIds?.has(t.entityId) ? 'M' : ''
    const tag = ground ? Math.round(mToNm(rangeM)) : Math.round(-t.positionNED[2] * 3.28084 / 1000)
    const label = support + tag
    const width = 7 * label.length
    for (const [l, mid] of [[px + 11, py], [px - width - 11, py],
      [px - width / 2, py - 17], [px - width / 2, py + 17]] as const) {
      const r = l + width, topY = mid - 6, b = mid + 6
      if (l < left || r > right || topY < top || b > bottom) continue
      if (occupied.some(o => l < o.r && r > o.l && topY < o.b && b > o.t)) continue
      ctx.fillStyle = focus
      ctx.fillText(label, l, mid)
      occupied.push({ l, r, t: topY, b })
      break
    }
  }

  const active = tracks[0]
  const row = bottom + 26
  ctx.fillStyle = '#031914'
  ctx.fillRect(x, bottom + 15, w, h - (bottom + 15 - y))
  ctx.textAlign = 'center'
  if (active?.priority) {
    const { t, priority, rangeM, focus, outside } = active
    const k = computeRelativeKinematics(ownPos, ownVelNED ?? [0, 0, 0], t.positionNED, t.velocityNED)
    const status = priority === 2 ? 'LOCK' : 'SEL'
    const flag = outside ? ' OUT' : t.confidence < 0.6 ? ' MEM' : ''
    const alt = ground ? '' : `  ${(-t.positionNED[2] * 3.28084 / 1000).toFixed(1)}K`
    const vc = ownVelNED ? `  Vc${signed(k.closureMps * MS_TO_KTS)}` : ''
    ctx.fillStyle = focus
    ctx.font = 'bold 11px monospace'
    ctx.fillText(`${status}${flag}  ${mToNm(rangeM).toFixed(1)}NM${alt}${vc}`, x + w / 2, row, w - 8)
    if (detailed) {
      const [vn, ve] = t.velocityNED
      const course = (Math.round(Math.atan2(ve, vn) * 180 / Math.PI) + 360) % 360
      const trk = Math.hypot(vn, ve) > 1 ? String(course).padStart(3, '0') : '---'
      const aspect = k.targetSpeedMps > 1 ? Math.round(k.aspectDeg) + k.aspectSide : '---'
      ctx.fillStyle = '#a2cfbb'
      ctx.fillText(`TRK ${trk}  ${Math.round(k.targetSpeedMps * MS_TO_KTS)}KT  ASP ${aspect}`, x + w / 2, row + 15, w - 8)
    }
  } else {
    ctx.fillStyle = '#a2cfbb'
    ctx.fillText(tracks.length ? 'T: SELECT   L: LOCK' : 'NO CONTACTS IN VIEW', x + w / 2, row)
  }
  ctx.restore()
}
