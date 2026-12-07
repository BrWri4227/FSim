export interface AttitudeIndicatorOptions {
  /**
   * When set, only rungs within this many degrees of the current pitch are
   * drawn, fading out toward the edge of the window. Used by the chase view so
   * the ladder stays a compact cue around the boresight instead of a full-height
   * lattice painted over the aircraft.
   */
  windowDeg?: number
}

/** Alpha multiplier for a rung `distDeg` away from current pitch. */
function windowAlpha(distDeg: number, windowDeg: number | undefined): number {
  if (windowDeg === undefined) return 1
  if (distDeg >= windowDeg) return 0
  const fadeStart = windowDeg * 0.55
  if (distDeg <= fadeStart) return 1
  return 1 - (distDeg - fadeStart) / (windowDeg - fadeStart)
}

export function drawAttitudeIndicator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pitchDeg: number,
  rollDeg: number,
  pxPerDeg = 6,
  opts: AttitudeIndicatorOptions = {},
): void {
  const { windowDeg } = opts
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(-rollDeg * Math.PI / 180)

  // Pitch ladder
  for (let p = -40; p <= 40; p += 5) {
    if (p === 0) continue
    const fade = windowAlpha(Math.abs(p - pitchDeg), windowDeg)
    if (fade <= 0) continue
    const y = (p - pitchDeg) * pxPerDeg
    const len = p % 10 === 0 ? 35 : 18
    ctx.globalAlpha = 0.7 * fade
    ctx.beginPath()
    ctx.moveTo(-len, -y)
    ctx.lineTo(-5,   -y)
    ctx.moveTo(5,    -y)
    ctx.lineTo(len,  -y)
    ctx.stroke()
    if (p % 10 === 0) {
      ctx.globalAlpha = 0.9 * fade
      ctx.fillText(`${Math.abs(p)}`, len + 3, -y + 4)
      ctx.fillText(`${Math.abs(p)}`, -len - 20, -y + 4)
    }
  }

  // Horizon line
  const horizonFade = windowAlpha(Math.abs(pitchDeg), windowDeg)
  if (horizonFade > 0) {
    ctx.globalAlpha = horizonFade
    ctx.lineWidth = 2
    ctx.beginPath()
    const horizY = pitchDeg * pxPerDeg
    ctx.moveTo(-60, horizY)
    ctx.lineTo(-10, horizY)
    ctx.moveTo(10,  horizY)
    ctx.lineTo(60,  horizY)
    ctx.stroke()
    ctx.lineWidth = 1.5
  }
  ctx.globalAlpha = 1

  ctx.restore()
}
