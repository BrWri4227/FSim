import type { TargetingPodState } from '../../avionics/TargetingPod'
import type { GroundTarget } from '../../entities/GroundTarget'
import { quatRotateVec } from '../../utils/MathUtils'
import type { PodImage } from '../../scene/PodCamera'
import { keyLabel, preferences, type Action } from '../../input/PilotPreferences'

/**
 * Stylized FLIR / TGP page. Renders a greyscale "camera" view based on the pod's
 * current gimbal direction with simple symbology — crosshair, locked-target box,
 * az/el readouts, and a small "FLIR" header. Not a real render-to-texture; this
 * is a 2D representation built from the locked entity's relative geometry.
 */
export function drawFLIRPage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pod: TargetingPodState,
  ownPositionNED: [number, number, number],
  groundTargets: GroundTarget[],
  ownAttitudeQuat: [number, number, number, number],
  image: PodImage | null = null,
): void {
  // The gimbal angles are body-relative, so targets must be put in the body frame
  // too; using raw NED offsets made the view swim whenever the jet moved.
  const conjQ: [number, number, number, number] = [ownAttitudeQuat[0], -ownAttitudeQuat[1], -ownAttitudeQuat[2], -ownAttitudeQuat[3]]
  // Background
  ctx.fillStyle = '#0a0a0a'
  ctx.fillRect(0, 0, w, h)

  // Power-off state
  if (!pod.active) {
    ctx.fillStyle = '#202020'
    ctx.font = 'bold 24px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('FLIR OFF', w / 2, h / 2)
    return
  }

  if (image) {
    drawCameraView(ctx, w, h, pod, image)
    return
  }

  // No camera frame yet: fall back to a symbolic view.
  // Greyscale "scene gradient" — dark sky top, lighter ground bottom
  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#1a1a1a')
  grad.addColorStop(0.5, '#3a3a3a')
  grad.addColorStop(1, '#5a5a5a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // Horizon line moves with elevation depression (positive depression = pointing down)
  const horizonY = (h * 0.5) + (pod.gimbalElDeg / 90) * (h * 0.5)
  ctx.strokeStyle = '#888'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, horizonY)
  ctx.lineTo(w, horizonY)
  ctx.stroke()

  // Render targets as bright IR blobs scaled by inverse range
  for (const gt of groundTargets) {
    if (gt.state.destroyed) continue
    const dx = gt.state.positionNED[0] - ownPositionNED[0]
    const dy = gt.state.positionNED[1] - ownPositionNED[1]
    const dz = gt.state.positionNED[2] - ownPositionNED[2]
    const range = Math.hypot(dx, dy, dz)
    if (range < 1 || range > 30000) continue
    // Map relative az/el to screen — pod boresight is at center
    const body = quatRotateVec(conjQ, [dx, dy, dz])
    const tgtAz = Math.atan2(body[1], body[0]) * 180 / Math.PI
    const tgtEl = Math.atan2(body[2], Math.hypot(body[0], body[1])) * 180 / Math.PI
    const dAz = wrapDeg(tgtAz - pod.gimbalAzDeg)
    const dEl = tgtEl - pod.gimbalElDeg
    if (Math.abs(dAz) > 30 || Math.abs(dEl) > 25) continue
    const sx = w / 2 + (dAz / 30) * (w / 2)
    const sy = h / 2 + (dEl / 25) * (h / 2)
    // Hot blob — heat scales with IR signature
    const blobR = Math.max(2, 10 - range / 3000) * (0.5 + Math.min(1, gt.spec.irSignatureKW / 30))
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(sx, sy, blobR, 0, Math.PI * 2)
    ctx.fill()
    if (pod.lockedEntityId === gt.entityId) {
      // Lock box around locked target
      ctx.strokeStyle = '#00ff44'
      ctx.lineWidth = 2
      ctx.strokeRect(sx - 14, sy - 14, 28, 28)
    }
  }

  // Crosshair
  ctx.strokeStyle = pod.tracking ? '#00ff44' : '#aaaa00'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(w / 2 - 12, h / 2)
  ctx.lineTo(w / 2 + 12, h / 2)
  ctx.moveTo(w / 2, h / 2 - 12)
  ctx.lineTo(w / 2, h / 2 + 12)
  ctx.stroke()

  ctx.font = '10px monospace'
  ctx.fillStyle = '#00ff44'
  ctx.textAlign = 'right'
  ctx.fillText(`AZ ${pod.gimbalAzDeg.toFixed(0).padStart(4, ' ')}°`, w - 4, 12)
  ctx.fillText(`EL -${pod.gimbalElDeg.toFixed(0).padStart(2, ' ')}°`, w - 4, 24)

  // Lock status
  if (pod.lockedEntityId) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#00ff44'
    ctx.fillText('LOCK', w / 2, h - 6)
  }
  drawPodLabels(ctx, w, h, pod)
}

/**
 * View name and zoom level together upper left, white on a dark backing sized
 * to them; the Help label by its key lower right; and the control hints when
 * the pilot has asked for them.
 */
function drawPodLabels(ctx: CanvasRenderingContext2D, w: number, h: number, pod: TargetingPodState): void {
  ctx.textAlign = 'left'
  ctx.font = 'bold 11px monospace'
  const view = `FLIR WHOT  ${2 ** pod.zoomIndex}X${pod.controlMode ? '  CTL' : ''}`
  backed(ctx, view, 6, 14)

  // Level with the lower right bezel key (R1), which works it on a cockpit display.
  ctx.font = '10px monospace'
  backed(ctx, 'HELP', w - ctx.measureText('HELP').width - 6, Math.round(h * 0.89))

  if (!pod.helpVisible) return
  const key = (action: Action) => keyLabel(preferences.keys[action])
  const hints = [
    `${key('podControl')}  TGP CONTROL`,
    'DRAG / R STICK  SLEW',
    `${key('podZoomIn')} / ${key('podZoomOut')}  ZOOM`,
    `${key('podRecenter')}  RECENTER`,
    `${key('tgpLock')}  LOCK   ${key('tgpUnlock')}  UNLOCK`,
    `${key('podHelp')}  HIDE HELP`,
  ]
  ctx.font = '10px monospace'
  hints.forEach((line, i) => backed(ctx, line, 6, 36 + i * 15))
}

/** White text on a translucent dark backing sized to it. */
function backed(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.fillRect(x - 4, y - 12, ctx.measureText(text).width + 8, 16)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(text, x, y)
}

/** The pod's rendered camera picture with its symbology on top. */
function drawCameraView(ctx: CanvasRenderingContext2D, w: number, h: number, pod: TargetingPodState, image: PodImage): void {
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(image.canvas, 0, 0, w, h)

  const sym = pod.tracking ? '#00ff44' : '#aaaa00'
  ctx.strokeStyle = sym
  ctx.lineWidth = 1.5
  // Crosshair with a gap in the middle so it does not hide the target.
  const c = 0.5, gap = 10, arm = 26
  ctx.beginPath()
  ctx.moveTo(w * c - arm, h * c); ctx.lineTo(w * c - gap, h * c)
  ctx.moveTo(w * c + gap, h * c); ctx.lineTo(w * c + arm, h * c)
  ctx.moveTo(w * c, h * c - arm); ctx.lineTo(w * c, h * c - gap)
  ctx.moveTo(w * c, h * c + gap); ctx.lineTo(w * c, h * c + arm)
  ctx.stroke()
  if (pod.lockedEntityId) {
    // The pod holds the locked target on boresight, so the track box sits centred.
    const b = Math.max(18, w * 0.12)
    ctx.strokeRect(w / 2 - b / 2, h / 2 - b / 2, b, b)
  }

  ctx.font = '10px monospace'
  ctx.fillStyle = sym
  ctx.textAlign = 'right'
  ctx.fillText(`AZ ${pod.gimbalAzDeg.toFixed(0).padStart(4, ' ')}°`, w - 4, 12)
  ctx.fillText(`EL -${pod.gimbalElDeg.toFixed(0).padStart(2, ' ')}°`, w - 4, 24)
  if (pod.lockedEntityId) {
    ctx.textAlign = 'center'
    ctx.fillText('LOCK', w / 2, h - 6)
  }
  drawPodLabels(ctx, w, h, pod)
}

function wrapDeg(d: number): number {
  while (d > 180) d -= 360
  while (d < -180) d += 360
  return d
}
