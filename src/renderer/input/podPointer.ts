/**
 * Mouse arithmetic for TGP control mode. The listeners live in FlightSession,
 * which knows where the pod picture is on screen.
 */

/** A drag this long crosses one field of view. */
const DRAG_PX_PER_FIELD = 400
/** A wheel event at least this large is one notch of a wheel; smaller ones add up. */
const NOTCH_MIN_PX = 50
const TRACKPAD_PX_PER_STEP = 100

/** Pod slew for a drag: right looks right, down looks down. */
export function podDragDegrees(dxPx: number, dyPx: number, fovDeg: number): { rightDeg: number; downDeg: number } {
  const perPx = fovDeg / DRAG_PX_PER_FIELD
  return { rightDeg: dxPx * perPx, downDeg: dyPx * perPx }
}

/**
 * Zoom steps from one wheel event (+ zooms in, scrolling away from you). Each
 * wheel notch is exactly one step whatever the system's scroll scaling; the
 * small deltas of a trackpad accumulate in `carryPx`.
 */
export function wheelNotches(deltaY: number, deltaMode: number, carryPx: number): { steps: number; carryPx: number } {
  const scale = deltaMode === 1 ? 100 / 3 : deltaMode === 2 ? 100 : 1
  const px = -deltaY * scale
  if (Math.abs(px) >= NOTCH_MIN_PX) return { steps: Math.sign(px), carryPx: 0 }
  const total = carryPx + px
  const steps = Math.trunc(total / TRACKPAD_PX_PER_STEP) || 0
  return { steps, carryPx: total - steps * TRACKPAD_PX_PER_STEP }
}
