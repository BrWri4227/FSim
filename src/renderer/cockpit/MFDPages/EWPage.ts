import type { RWRState } from '../../types/radar'
import { drawThreatDisplay, createRWRDisplayState, type RWRDisplayState } from '../../ui/HUDElements/ThreatDisplay'

const rwrDisplayState: RWRDisplayState = createRWRDisplayState()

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
  ctx.fillStyle = '#110000'
  ctx.fillRect(0, 0, w, h)
  ctx.font = '11px monospace'
  ctx.fillStyle = '#ff4444'
  ctx.fillText('EW / RWR', 4, 14)

  // Shared HUD threat ring — nose/tail ref, lethality radius, priority highlight.
  // Fill the page: at the HUD default radius the ring used under half the screen.
  drawThreatDisplay(ctx, w / 2, h / 2 + 6, rwr, timeSec, rwrDisplayState, Math.min(w, h) / 2 - 34)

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
