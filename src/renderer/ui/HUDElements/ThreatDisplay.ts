import type { RWRState, RWRThreat } from '../../types/radar'

/**
 * Per-frame memory for the RWR display so newly-appearing emitters can strobe
 * briefly. Owned by the HUD and passed in each call (mirrors HUD.gunFunnelState).
 */
export interface RWRDisplayState {
  /** entityId → time (sec) the emitter was first seen. */
  seen: Map<string, number>
}

export function createRWRDisplayState(): RWRDisplayState {
  return { seen: new Map() }
}

const NEW_THREAT_STROBE_SEC = 1.2

/** Radial position (0..1 of ring radius) for a threat by lethality. */
function threatRadiusFrac(t: RWRThreat): number {
  if (t.type === 'MISSILE') {
    const d = t.distanceM ?? 15000
    return Math.max(0.14, Math.min(0.55, d / 40000))
  }
  if (t.type === 'SAM') return t.priority >= 4 ? 0.6 : 0.78
  if (t.type === 'TRACK') return t.priority >= 4 ? 0.62 : 0.74
  return 1 // SEARCH sits on the outer ring
}

// Real RWR display: azimuth ring with 12-o'clock = aircraft nose. Missiles flash
// at 4 Hz; a "MSL" banner appears when any missile is inbound.
export function drawThreatDisplay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rwr: RWRState,
  timeSec: number,
  displayState?: RWRDisplayState,
  r = 60,
): void {
  const hasMissile = rwr.threats.some(t => t.type === 'MISSILE')
  const flash4Hz = Math.floor(timeSec * 4) % 2 === 0

  // Track first-seen times for the new-emitter strobe.
  const live = new Set(rwr.threats.map(t => t.entityId))
  if (displayState) {
    for (const t of rwr.threats) {
      if (!displayState.seen.has(t.entityId)) displayState.seen.set(t.entityId, timeSec)
    }
    for (const id of displayState.seen.keys()) {
      if (!live.has(id)) displayState.seen.delete(id)
    }
  }

  // Highest-priority emitter gets emphasised.
  let topThreat: RWRThreat | null = null
  for (const t of rwr.threats) {
    if (t.priority >= 3 && (!topThreat || t.priority > topThreat.priority)) topThreat = t
  }

  // Symbol size follows the scope: the cockpit EW page draws it much larger.
  const k = Math.max(1, Math.min(1.8, r / 60))
  const px = (n: number) => Math.round(n * k)

  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'

  // Dark backing disc so symbols read against bright terrain and sky.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.beginPath()
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = '#00ff44'
  ctx.fillStyle = '#00ff44'
  // Outer ring and inner lethality ring.
  ctx.lineWidth = 1.5
  ctx.globalAlpha = 0.8
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.globalAlpha = 0.45
  ctx.setLineDash([3, 3])
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  // Clock ticks every 30°, longer at 3/6/9.
  ctx.globalAlpha = 0.75
  for (let deg = 30; deg < 360; deg += 30) {
    const rad = (deg - 90) * Math.PI / 180
    const len = deg % 90 === 0 ? 7 : 4
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(rad) * (r - len), cy + Math.sin(rad) * (r - len))
    ctx.lineTo(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r)
    ctx.stroke()
  }
  // Nose reference (▲ at 12 o'clock) and own-ship dot.
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.moveTo(cx, cy - r - 8)
  ctx.lineTo(cx - 5, cy - r + 1)
  ctx.lineTo(cx + 5, cy - r + 1)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2)
  ctx.fill()

  // De-conflict emitters that would overlap: step a symbol inward (then
  // outward) along its bearing until it clears every symbol already placed.
  const placed: { x: number; y: number }[] = []
  const minSep = px(22)
  const positionFor = (t: RWRThreat): { x: number; y: number } => {
    const azRad = (t.azimuthDeg - 90) * Math.PI / 180
    const at = (rf: number) => ({ x: cx + Math.cos(azRad) * r * rf, y: cy + Math.sin(azRad) * r * rf })
    const clear = (p: { x: number; y: number }) => placed.every(q => Math.hypot(p.x - q.x, p.y - q.y) >= minSep)
    const base = threatRadiusFrac(t)
    let pos = at(base)
    // Inward first (toward "closer"), never out past the rim and nose marker.
    const steps = [-0.13, -0.26, -0.39, -0.52, 0.13, 0.26]
    for (const d of steps) {
      if (clear(pos)) break
      const rf = base + d
      if (rf >= 0.12 && rf <= 0.85) pos = at(rf)
    }
    placed.push(pos)
    return pos
  }

  const colorFor = (t: RWRThreat, isTop: boolean): string =>
    t.type === 'MISSILE' ? '#ff2020'
      : t.type === 'SAM' ? (isTop ? '#ff2020' : '#ff8800')
        : t.type === 'TRACK' ? (t.priority >= 4 ? '#ff2020' : '#ff5555')
          : '#ffc040'

  // New-threat strobe lines (drawn under the symbols).
  if (displayState) {
    for (const t of rwr.threats) {
      const seenAt = displayState.seen.get(t.entityId)
      if (seenAt === undefined || timeSec - seenAt > NEW_THREAT_STROBE_SEC) continue
      const azRad = (t.azimuthDeg - 90) * Math.PI / 180
      ctx.strokeStyle = t.type === 'MISSILE' ? '#ff0000' : '#ffaa00'
      ctx.globalAlpha = 0.6 * (1 - (timeSec - seenAt) / NEW_THREAT_STROBE_SEC)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + Math.cos(azRad) * r, cy + Math.sin(azRad) * r)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
  }

  // Threat symbols
  for (const t of rwr.threats) {
    const azRad = (t.azimuthDeg - 90) * Math.PI / 180
    const { x: tx, y: ty } = positionFor(t)
    // Only one emitter carries the priority circle.
    const isTop = t === topThreat
    const color = colorFor(t, isTop)
    if (t.type === 'MISSILE' && !flash4Hz) continue

    // Bearing tick on the rim: direction reads at a glance even when the
    // symbol sits deep inside the ring.
    ctx.strokeStyle = color
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(azRad) * (r - 1), cy + Math.sin(azRad) * (r - 1))
    ctx.lineTo(cx + Math.cos(azRad) * (r + 6), cy + Math.sin(azRad) * (r + 6))
    ctx.stroke()

    ctx.fillStyle = color
    ctx.lineWidth = isTop ? 2.5 : 1.5
    if (t.type === 'MISSILE') {
      const h = px(6)
      ctx.save()
      ctx.translate(tx, ty)
      ctx.rotate(Math.PI / 4)
      ctx.strokeRect(-h, -h, 2 * h, 2 * h)
      ctx.restore()
      ctx.font = `bold ${px(12)}px monospace`
      ctx.fillText('M', tx, ty + 1)
      if (t.distanceM !== undefined) {
        ctx.font = `bold ${px(10)}px monospace`
        const km = t.distanceM >= 10000
          ? `${(t.distanceM / 1000).toFixed(0)}k`
          : `${(t.distanceM / 1000).toFixed(1)}k`
        ctx.fillText(km, tx, ty + px(15))
      }
    } else {
      // SAM, tracking radar (T) or search radar (S).
      const glyph = t.type === 'SAM' ? 'SA' : t.type === 'TRACK' ? 'T' : 'S'
      ctx.font = `bold ${px(t.type === 'SEARCH' ? 12 : 14)}px monospace`
      ctx.fillText(glyph, tx, ty + 1)
      if (t.type === 'TRACK' && t.priority >= 4) {
        // Locked on (STT): hat over the symbol.
        ctx.beginPath()
        ctx.moveTo(tx - px(7), ty - px(6))
        ctx.lineTo(tx, ty - px(11))
        ctx.lineTo(tx + px(7), ty - px(6))
        ctx.stroke()
      }
    }

    if (isTop) {
      ctx.strokeStyle = '#ffff00'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(tx, ty, px(11), 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // Missile-launch banner + bearing.
  if (hasMissile && flash4Hz) {
    const first = rwr.threats.find(t => t.type === 'MISSILE')
    ctx.font = `bold ${px(12)}px monospace`
    ctx.fillStyle = '#ff2020'
    const brg = first ? ` ${Math.round(((first.azimuthDeg % 360) + 360) % 360).toString().padStart(3, '0')}` : ''
    ctx.fillText(`◄ MSL${brg} ►`, cx, cy - r - px(16))
  }

  ctx.restore()
  ctx.fillStyle = '#00ff44'
}
