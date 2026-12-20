/**
 * Page body for equipment that is not on the aircraft (no pod, no Maverick).
 * The page stays selectable so the pilot sees why it is empty rather than
 * finding the button dead.
 */
export function drawUnavailablePage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  message: string,
): void {
  ctx.fillStyle = '#0a0a0a'
  ctx.fillRect(0, 0, w, h)
  ctx.font = '11px monospace'
  ctx.fillStyle = '#888888'
  ctx.textAlign = 'left'
  ctx.fillText(title, 4, 14)
  ctx.font = 'bold 15px monospace'
  ctx.fillStyle = '#ffb000'
  ctx.textAlign = 'center'
  ctx.fillText(message, w / 2, h / 2)
  ctx.textAlign = 'left'
}
