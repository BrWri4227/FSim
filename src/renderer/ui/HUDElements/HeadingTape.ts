export function drawHeadingTape(ctx: CanvasRenderingContext2D, cx: number, y: number, hdgDeg: number): void {
  const w = 260, h = 24
  const x = cx - w / 2
  ctx.strokeRect(x, y, w, h)

  const pxPerDeg = w / 60  // ±30°
  // Current-heading readout box. Scale labels under it are skipped so the
  // readout never prints on top of "350" / "010".
  const boxW = 34, boxH = 15
  const prevAlign = ctx.textAlign

  ctx.textAlign = 'center'
  for (let d = Math.floor(hdgDeg - 30); d <= hdgDeg + 30; d++) {
    const dx = cx + (d - hdgDeg) * pxPerDeg
    if (dx < x || dx > x + w) continue
    const isMajor = d % 10 === 0
    ctx.beginPath()
    ctx.moveTo(dx, y + h)
    ctx.lineTo(dx, y + h - (isMajor ? 10 : 5))
    ctx.stroke()
    if (isMajor && Math.abs(dx - cx) > boxW / 2 + 12 && dx > x + 10 && dx < x + w - 10) {
      const label = ((d % 360) + 360) % 360
      ctx.fillText(`${Math.round(label / 10) * 10}`.padStart(3, '0'), dx, y + 12)
    }
  }

  // Current heading caret
  ctx.beginPath()
  ctx.moveTo(cx, y + h)
  ctx.lineTo(cx - 5, y + h - 8)
  ctx.lineTo(cx + 5, y + h - 8)
  ctx.closePath()
  ctx.fill()

  const prevFont = ctx.font
  ctx.clearRect(cx - boxW / 2, y + 1, boxW, boxH)
  ctx.strokeRect(cx - boxW / 2, y + 1, boxW, boxH)
  ctx.font = 'bold 13px monospace'
  const hdg = ((Math.round(hdgDeg) % 360) + 360) % 360
  ctx.fillText(hdg.toString().padStart(3, '0'), cx, y + 13)
  ctx.font = prevFont
  ctx.textAlign = prevAlign
}
