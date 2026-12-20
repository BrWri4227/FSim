import type { RWRState } from '../../types/radar'
import { drawThreatDisplay, createRWRDisplayState, type RWRDisplayState } from '../../ui/HUDElements/ThreatDisplay'

/**
 * One memory of first-seen emitters for every RWR picture in the cockpit (the EW
 * page on either MFD and the dedicated scope), so a new emitter strobes on all
 * of them together and a page opened later does not start its own strobe.
 */
const rwrDisplayState: RWRDisplayState = createRWRDisplayState()

/** Pixel box the RWR picture is drawn in: the EW page body under the page-tab strip. */
export const RWR_SCOPE_W = 256
export const RWR_SCOPE_H = 242

/** Colour of a count that has run out (matches the amber used for MFD notices). */
export const CM_EMPTY_COLOR = '#ffb000'

/** Amber when `count` is empty, the display's own `normal` colour otherwise. */
export function countColor(count: number, normal: string): string {
  return count <= 0 ? CM_EMPTY_COLOR : normal
}

/** Player-facing count text, for example `FLARE 0`. */
export function countText(kind: 'FLARE' | 'CHAFF', count: number): string {
  return `${kind} ${Math.max(0, Math.floor(count))}`
}

/**
 * The RWR picture itself: backing and the threat ring. The EW page on each MFD and
 * the dedicated cockpit scope both call this with the same box, so one RWR state
 * gives the same picture on every surface.
 */
export function drawRWRScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rwr: RWRState,
  timeSec: number,
): void {
  ctx.fillStyle = '#110000'
  ctx.fillRect(0, 0, w, h)
  // Shared HUD threat ring — nose/tail ref, lethality radius, priority highlight.
  // Fill the page: at the HUD default radius the ring used under half the screen.
  drawThreatDisplay(ctx, w / 2, h / 2 + 6, rwr, timeSec, rwrDisplayState, Math.min(w, h) / 2 - 34)
}

/**
 * Flare and chaff counts as a display-only readout (the dedicated scope's
 * companion). An empty supply turns amber; a supply with stock keeps `normal`.
 */
export function drawCountermeasureReadout(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  flareCount: number,
  chaffCount: number,
  normal = '#00ff44',
): void {
  ctx.fillStyle = '#050805'
  ctx.fillRect(0, 0, w, h)
  ctx.font = 'bold 38px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = countColor(flareCount, normal)
  ctx.fillText(countText('FLARE', flareCount), w / 2, h * 0.3)
  ctx.fillStyle = countColor(chaffCount, normal)
  ctx.fillText(countText('CHAFF', chaffCount), w / 2, h * 0.72)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

export function drawEWPage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rwr: RWRState,
  flareCount: number,
  chaffCount: number,
  timeSec = 0,
  cmdsStatus: { program: string; mode: string } | null = null,
): void {
  drawRWRScope(ctx, w, h, rwr, timeSec)
  ctx.font = '11px monospace'
  ctx.fillStyle = '#ff4444'
  ctx.fillText('EW / RWR', 4, 14)

  // CMDS status
  ctx.fillStyle = '#ff4444'
  ctx.font = '11px monospace'
  ctx.fillText(`FLR: ${flareCount}`, 4, h - 16)
  ctx.fillText(`CHF: ${chaffCount}`, 4, h - 4)
  if (cmdsStatus) {
    ctx.textAlign = 'right'
    ctx.fillText(cmdsStatus.program, w - 4, h - 16)
    ctx.fillStyle = cmdsStatus.mode === 'SEMI' ? '#ffaa00' : '#ff4444'
    ctx.fillText(cmdsStatus.mode, w - 4, h - 4)
    ctx.textAlign = 'left'
  }
}
