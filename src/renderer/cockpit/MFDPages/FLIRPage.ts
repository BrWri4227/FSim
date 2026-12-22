import { isLasing, type TargetingPodState } from '../../avionics/TargetingPod'
import type { LaserDigit } from '../../battlefield/Marks'
import type { GroundTarget } from '../../entities/GroundTarget'
import type { PodImage } from '../../scene/PodCamera'
import { keyLabel, preferences, type Action } from '../../input/PilotPreferences'

/**
 * The left bezel keys that step the laser code, top to bottom, with the digit
 * each one steps and the height of its label as a fraction of the page.
 */
export const FLIR_CODE_KEYS: Readonly<Record<string, { digit: LaserDigit; name: string; at: number }>> = {
  L4: { digit: 2, name: '2ND', at: 0.26 },
  L3: { digit: 3, name: '3RD', at: 0.47 },
  L2: { digit: 4, name: '4TH', at: 0.68 },
}

const WHITE = '#ffffff'
const AMBER = '#ffb000'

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
  /** The page is on a display whose bezel keys can be pressed. */
  bezelKeys = false,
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
  drawSymbology(ctx, w, h, pod, bezelKeys)
}

/** Crosshair, track box, gimbal angles and track state. */
function drawSymbology(
  ctx: CanvasRenderingContext2D, w: number, h: number, pod: TargetingPodState, bezelKeys: boolean,
): void {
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
  drawPodLabels(ctx, w, h, pod, bezelKeys)
  drawLaser(ctx, h, pod, bezelKeys)
}

/**
 * Laser state and code lower left with NO SPOT beside it (both amber on a code
 * mismatch), and the code digits beside the keys that step them.
 */
function drawLaser(
  ctx: CanvasRenderingContext2D, h: number, pod: TargetingPodState, bezelKeys: boolean,
): void {
  const colour = pod.noSpot ? AMBER : WHITE
  const state = isLasing(pod) ? 'LASE' : pod.laserOn ? 'LSR ON' : 'LSR'
  ctx.textAlign = 'left'
  ctx.font = 'bold 11px monospace'
  const line = `${state} ${pod.laserCode}`
  backed(ctx, line, 6, h - 22, colour)
  if (pod.noSpot) backed(ctx, 'NO SPOT', ctx.measureText(line).width + 20, h - 22, AMBER)
  // The hints use the same side of the picture while they are up.
  if (!bezelKeys || pod.helpVisible) return
  ctx.font = '10px monospace'
  const digits = String(pod.laserCode)
  for (const { digit, name, at } of Object.values(FLIR_CODE_KEYS)) {
    backed(ctx, `${name} ${digits[digit - 1]}`, 6, Math.round(h * at) + 4, colour)
  }
}

/**
 * View name and zoom level together upper left, white on a dark backing sized
 * to them; the Help label by its key lower right; and the control hints when
 * the pilot has asked for them.
 */
function drawPodLabels(
  ctx: CanvasRenderingContext2D, w: number, h: number, pod: TargetingPodState, bezelKeys: boolean,
): void {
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
    `${key('laserToggle')}  LASER ON / OFF`,
    ...(bezelKeys ? ['L4 L3 L2  STEP CODE'] : []),
    `${key('podHelp')}  HIDE HELP`,
  ]
  ctx.font = '10px monospace'
  hints.forEach((line, i) => backed(ctx, line, 6, 36 + i * 15))
}

/** White (or amber) text on a translucent dark backing sized to it. */
function backed(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour = WHITE): void {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.fillRect(x - 4, y - 12, ctx.measureText(text).width + 8, 16)
  ctx.fillStyle = colour
  ctx.fillText(text, x, y)
}
