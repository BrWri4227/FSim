import type { Team } from '../../network/MultiplayerTypes'

export interface ScoreboardRow {
  playerId: string
  name: string
  aircraft: string
  kills: number
  groundKills: number
  deaths: number
  isLocal: boolean
  team: Team
}

/** Row colours by side, so the board reads as two teams rather than a list. */
const TEAM_COLOR: Record<Team, string> = {
  BLUE: '#7ab8ff',
  RED: '#ff8080',
}

/**
 * By side unless it is free-for-all, then by air kills, by ground kills where
 * they score, and by fewer deaths. Pilots level on all of it keep their order.
 */
export function sortStandings(
  rows: readonly ScoreboardRow[],
  { freeForAll = false, groundScoring = false } = {},
): ScoreboardRow[] {
  return [...rows].sort((a, b) =>
    (freeForAll ? 0 : a.team.localeCompare(b.team)) ||
    b.kills - a.kills ||
    (groundScoring ? b.groundKills - a.groundKills : 0) ||
    a.deaths - b.deaths)
}

/**
 * Held-key standings overlay. Tab is the camera toggle, so this is bound to N.
 * Sorted by kills so the person winning is always at the top.
 */
export function drawScoreboard(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  rows: readonly ScoreboardRow[],
  uiScale: number,
  /** Free-for-all: one list by kills, no side markers. */
  freeForAll = false,
  /** Ground War: ground kills get a column and count in the order. */
  groundScoring = false,
): void {
  const fontPx = Math.round(12 * uiScale)
  const headerPx = Math.round(11 * uiScale)
  const lineH = Math.round(18 * uiScale)
  const panelW = Math.round(420 * uiScale)
  const pad = Math.round(12 * uiScale)
  const headerH = Math.round(28 * uiScale)
  const panelH = headerH + pad + Math.max(1, rows.length) * lineH + pad

  const x = Math.round(cx - panelW / 2)
  const y = topY

  ctx.save()
  ctx.fillStyle = 'rgba(0, 12, 6, 0.82)'
  ctx.fillRect(x, y, panelW, panelH)
  ctx.strokeStyle = '#00ff44'
  ctx.lineWidth = 1
  ctx.strokeRect(x, y, panelW, panelH)

  ctx.font = `bold ${headerPx}px monospace`
  ctx.fillStyle = '#aaffcc'
  ctx.textAlign = 'left'
  ctx.fillText('STANDINGS  (hold N)', x + pad, y + headerPx + 8)

  ctx.font = `${fontPx}px monospace`
  ctx.fillStyle = '#66aa88'
  const colK = x + panelW - pad - Math.round(90 * uiScale)
  const colG = x + panelW - pad - Math.round(45 * uiScale)
  const colD = x + panelW - pad
  // Room for the pilot, short of a three-figure count under K.
  const pilotW = colK - (x + pad) - Math.round(30 * uiScale)
  ctx.textAlign = 'left'
  ctx.fillText('PILOT', x + pad, y + headerH + fontPx)
  ctx.textAlign = 'right'
  ctx.fillText('K', colK, y + headerH + fontPx)
  if (groundScoring) ctx.fillText('G', colG, y + headerH + fontPx)
  ctx.fillText('D', colD, y + headerH + fontPx)

  // Grouped by side first, then by score, so the board reads as two teams.
  const sorted = sortStandings(rows, { freeForAll, groundScoring })
  sorted.forEach((row, i) => {
    const rowY = y + headerH + lineH + i * lineH + fontPx
    ctx.fillStyle = row.isLocal ? '#00ff44' : freeForAll ? '#cceecc' : TEAM_COLOR[row.team]
    ctx.textAlign = 'left'
    const marker = freeForAll ? `${i + 1}.` : row.team === 'BLUE' ? '◆' : '◇'
    let label = `${marker} ${row.name}  ${row.aircraft}`
    // A long callsign costs the aircraft its name, down to the designation.
    if (ctx.measureText(label).width > pilotW) label = `${marker} ${row.name}  ${row.aircraft.split(' ')[0]}`
    // The width limit squeezes callsigns in wider glyphs rather than let them run on.
    ctx.fillText(label, x + pad, rowY, pilotW)
    ctx.textAlign = 'right'
    ctx.fillText(String(row.kills), colK, rowY)
    if (groundScoring) ctx.fillText(String(row.groundKills), colG, rowY)
    ctx.fillText(String(row.deaths), colD, rowY)
  })

  if (sorted.length === 0) {
    ctx.fillStyle = '#66aa88'
    ctx.textAlign = 'left'
    ctx.fillText('waiting for players…', x + pad, y + headerH + lineH + fontPx)
  }

  ctx.restore()
}
