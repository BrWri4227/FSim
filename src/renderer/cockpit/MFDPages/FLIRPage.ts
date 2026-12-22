import type { TargetingPodState } from '../../avionics/TargetingPod'
import type { GroundTarget } from '../../entities/GroundTarget'
import type { PodImage } from '../../scene/PodCamera'
import { keyLabel, preferences, type Action } from '../../input/PilotPreferences'

/**
 * The FLIR / TGP page: the pod camera's picture with its symbology. Until a
 * camera frame arrives the picture is blank: nothing is drawn from the target
 * list, so the page can never show what the pod cannot see.
 */
export function drawFLIRPage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pod: TargetingPodState,
  _ownPositionNED: [number, number, number],
  _groundTargets: GroundTarget[],
  _ownAttitudeQuat: [number, number, number, number],
  image: PodImage | null = null,
): void {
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

  // The camera sits outside the airframe: blocked by it or by the gimbal stops
  // there is no honest picture to show.
  if (image && pod.maskReason !== 'BODY' && pod.maskReason !== 'GIMBAL') {
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(image.canvas, 0, 0, w, h)
  }
  drawSymbology(ctx, w, h, pod)
}

/** Crosshair, track box, gimbal angles and track state. */
function drawSymbology(ctx: CanvasRenderingContext2D, w: number, h: number, pod: TargetingPodState): void {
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
  if (pod.track) {
    // The pod holds the track on boresight, so the track box sits centred.
    const b = Math.max(18, w * 0.12)
    ctx.strokeRect(w / 2 - b / 2, h / 2 - b / 2, b, b)
  }

  ctx.font = '10px monospace'
  ctx.fillStyle = sym
  ctx.textAlign = 'right'
  ctx.fillText(`AZ ${pod.gimbalAzDeg.toFixed(0).padStart(4, ' ')}°`, w - 4, 12)
  ctx.fillText(`EL -${pod.gimbalElDeg.toFixed(0).padStart(2, ' ')}°`, w - 4, 24)
  const status = pod.masked ? 'MASKED' : pod.track?.kind === 'VEHICLE' ? 'LOCK' : pod.track ? 'POINT' : null
  if (status) {
    ctx.textAlign = 'center'
    ctx.fillText(status, w / 2, h - 6)
  }
  drawPodLabels(ctx, w, h, pod)
  drawLaser(ctx, h, pod)
}

/** The laser code, lower left. */
function drawLaser(ctx: CanvasRenderingContext2D, h: number, pod: TargetingPodState): void {
  ctx.textAlign = 'left'
  ctx.font = 'bold 11px monospace'
  backed(ctx, `LSR ${pod.laserCode}`, 6, h - 22)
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
    `${key('tgpSnap')}  SNAP TO TARGET`,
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
