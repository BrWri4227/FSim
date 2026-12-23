/**
 * Where a tasking's brief is on the ground: the map cues, the steerpoints and
 * the HUD reminder of Line 6. Every position and identifier here comes from the
 * CasBrief.
 *
 * Axis convention, shared with Brief.ts and the simulator: a point is metres
 * from the airbase, `north` then `east` (NED x and y). On the map north is up
 * and east is right, so screen x grows with east and screen y grows as north
 * falls. Bearings are degrees clockwise from north.
 */
import {
  briefLines, briefedBearing, restrictedBearings, type CasBrief, type MapPoint, type NamedPoint,
} from '../mission/cas/Brief'
import type { Navigator, Point } from '../mission/Excursion'

export interface BriefNavigation {
  jtac: string
  /** Line 6 as briefed, for example "FS 468 625". */
  grid: string
  ip: NamedPoint
  /** The side of the IP-to-target line the brief offsets to. */
  offset: 'left' | 'right'
  target: MapPoint & { radiusM: number }
  friendlies?: MapPoint & { radiusM: number }
  egress: NamedPoint
  /** No overflight: bearings from the target, clockwise. */
  restricted?: { fromDeg: number; toDeg: number; radiusM: number }
  altitudeLimitsFt?: CasBrief['altitudeLimitsFt']
  egressHeadingDeg?: CasBrief['egressHeadingDeg']
  finalAttackHeadingDeg?: CasBrief['finalAttackHeadingDeg']
}

export function briefNavigation(brief: CasBrief): BriefNavigation {
  const grid = briefLines(brief).find(line => line.number === 6)!.value
  const { north, east, radiusM } = brief.target
  return {
    jtac: brief.jtac,
    grid,
    ip: { ...brief.ip },
    offset: brief.offset,
    target: { north, east, radiusM },
    friendlies: brief.friendlies && { ...brief.friendlies },
    egress: { ...brief.egress },
    restricted: restrictedBearings(brief) ?? undefined,
    altitudeLimitsFt: brief.altitudeLimitsFt && { ...brief.altitudeLimitsFt },
    egressHeadingDeg: brief.egressHeadingDeg && { ...brief.egressHeadingDeg },
    finalAttackHeadingDeg: brief.finalAttackHeadingDeg && { ...brief.finalAttackHeadingDeg },
  }
}

/** The HUD's standing reminder of where Line 6 is. */
export function targetHudLine(nav: BriefNavigation): string {
  return `TGT GRID ${nav.grid}`
}

/**
 * The IP, then the target. The navigator sequences past the IP as usual and
 * holds the target, so it is still there after the first pass.
 */
export function briefSteerpoints(nav: BriefNavigation): Point[] {
  return [
    { name: `IP ${nav.ip.name}`, north: nav.ip.north, east: nav.ip.east },
    { name: 'TGT', north: nav.target.north, east: nav.target.east, hold: true },
  ]
}

/** Take a tasking's steerpoints off the route, leaving anything the pilot set. */
export function unloadSteerpoints(navigator: Navigator, points: readonly Point[]): void {
  navigator.route = navigator.route.filter(point => !points.includes(point))
}

export interface MapView {
  width: number
  height: number
  metresPerPx: number
  toScreen(point: MapPoint): { x: number; y: number }
  toWorld(x: number, y: number): MapPoint
}

/** A north-up view with `centre` in the middle of a width x height canvas. */
export function mapView(centre: MapPoint, metresPerPx: number, width: number, height: number): MapView {
  return {
    width,
    height,
    metresPerPx,
    toScreen: p => ({
      x: width / 2 + (p.east - centre.east) / metresPerPx,
      y: height / 2 - (p.north - centre.north) / metresPerPx,
    }),
    toWorld: (x, y) => ({
      north: centre.north + (height / 2 - y) * metresPerPx,
      east: centre.east + (x - width / 2) * metresPerPx,
    }),
  }
}

/** How close to a point a click has to land to pick it. */
const PICK_PX = 8

/** The point a click at `at` picks: the nearest one within a few pixels, at any map scale. */
export function nearestPoint<T extends MapPoint>(view: MapView, points: readonly T[], at: MapPoint): T | undefined {
  let best: T | undefined
  let bestM = PICK_PX * view.metresPerPx
  for (const point of points) {
    const metres = Math.hypot(point.north - at.north, point.east - at.east)
    if (metres < bestM) {
      best = point
      bestM = metres
    }
  }
  return best
}

/** A view that just fits `points`, leaving `padPx` around them for labels. */
export function fitView(points: readonly MapPoint[], width: number, height: number, padPx: number): MapView {
  const norths = points.map(p => p.north)
  const easts = points.map(p => p.east)
  const [south, north] = [Math.min(...norths), Math.max(...norths)]
  const [west, east] = [Math.min(...easts), Math.max(...easts)]
  const scale = Math.max((east - west) / (width - 2 * padPx), (north - south) / (height - 2 * padPx), 1)
  return mapView({ north: (north + south) / 2, east: (east + west) / 2 }, scale, width, height)
}

/** Metres at `deg` from `from`. */
function along(from: MapPoint, deg: number, metres: number): MapPoint {
  const rad = (deg * Math.PI) / 180
  return { north: from.north + Math.cos(rad) * metres, east: from.east + Math.sin(rad) * metres }
}

function between(a: MapPoint, b: MapPoint, t: number): MapPoint {
  return { north: a.north + (b.north - a.north) * t, east: a.east + (b.east - a.east) * t }
}

/**
 * The drawn egress is a curve bowed out to the offset side, so the way out does
 * not lie on top of the ingress when both end at the IP. `control` bends it and
 * `apex` is the point furthest out.
 */
function egressCurve(nav: BriefNavigation): { control: MapPoint; apex: MapPoint } {
  const ingress = (Math.atan2(nav.target.east - nav.ip.east, nav.target.north - nav.ip.north) * 180) / Math.PI
  const side = nav.offset === 'right' ? 90 : -90
  const middle = between(nav.target, nav.egress, 0.5)
  const bow = 0.45 * Math.hypot(nav.egress.north - nav.target.north, nav.egress.east - nav.target.east)
  return { control: along(middle, ingress + side, bow), apex: along(middle, ingress + side, bow / 2) }
}

/** The view that frames the whole tasking. */
export function taskingView(nav: BriefNavigation, width: number, height: number): MapView {
  const radiusM = nav.restricted?.radiusM ?? nav.target.radiusM
  const around = [0, 90, 180, 270].map(deg => along(nav.target, deg, radiusM))
  const friends = nav.friendlies ? [nav.friendlies] : []
  return fitView([nav.ip, nav.egress, ...friends, egressCurve(nav).apex, ...around], width, height, 34)
}

export const MAP_COLOURS = {
  target: '#ff6a5a',
  friendly: '#5ca8ff',
  ingress: '#f9c761',
  egress: '#82f8bc',
  restricted: '#ff9f43',
}

const toCanvasAngle = (bearing: number): number => ((bearing - 90) * Math.PI) / 180

/**
 * IP, ingress and offset side, target area, friendly zone, egress and the
 * restricted sector. Without `detail`, for a view too wide to read them, only
 * the run in and the target are drawn.
 */
export function drawBriefMap(
  ctx: CanvasRenderingContext2D, view: MapView, nav: BriefNavigation, detail = true,
): void {
  const ip = view.toScreen(nav.ip)
  const target = view.toScreen(nav.target)
  const friendlies = nav.friendlies && view.toScreen(nav.friendlies)
  const egress = view.toScreen(nav.egress)
  const px = (metres: number): number => metres / view.metresPerPx
  const label = (text: string, x: number, y: number, colour: string, align: CanvasTextAlign = 'left'): void => {
    ctx.fillStyle = colour
    ctx.textAlign = align
    // A dark edge keeps a label readable where it crosses a line or a fill.
    ctx.strokeStyle = '#04120f'
    ctx.lineWidth = 3
    ctx.strokeText(text, x, y)
    ctx.fillText(text, x, y)
  }
  const line = (colour: string, width: number, dash: number[] = []): void => {
    ctx.strokeStyle = colour
    ctx.lineWidth = width
    ctx.setLineDash(dash)
  }
  /** A filled arrow head at `tip`, pointing away from `from`. */
  const arrow = (from: { x: number; y: number }, tip: { x: number; y: number }, colour: string): void => {
    const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.moveTo(tip.x, tip.y)
    ctx.lineTo(tip.x - 9 * Math.cos(angle - 0.45), tip.y - 9 * Math.sin(angle - 0.45))
    ctx.lineTo(tip.x - 9 * Math.cos(angle + 0.45), tip.y - 9 * Math.sin(angle + 0.45))
    ctx.closePath()
    ctx.fill()
  }

  ctx.save()
  ctx.font = 'bold 11px monospace'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'

  if (!detail) {
    line(MAP_COLOURS.ingress, 2)
    ctx.beginPath()
    ctx.moveTo(ip.x, ip.y)
    ctx.lineTo(target.x, target.y)
    ctx.stroke()
    line(MAP_COLOURS.target, 2)
    ctx.beginPath()
    ctx.arc(target.x, target.y, 5, 0, Math.PI * 2)
    ctx.stroke()
    // On the left, clear of the place names east of the airbase.
    label('TGT', target.x - 9, target.y, MAP_COLOURS.target, 'right')
    ctx.restore()
    return
  }

  // Restricted sector, under everything else.
  if (nav.restricted) {
    const { fromDeg, toDeg, radiusM } = nav.restricted
    ctx.beginPath()
    ctx.moveTo(target.x, target.y)
    ctx.arc(target.x, target.y, px(radiusM), toCanvasAngle(fromDeg), toCanvasAngle(toDeg))
    ctx.closePath()
    ctx.fillStyle = 'rgba(255, 159, 67, 0.2)'
    ctx.fill()
    line(MAP_COLOURS.restricted, 1, [4, 3])
    ctx.stroke()
  }

  // Attack headings allowed: a wedge on the side of the target the run comes from.
  const attack = nav.finalAttackHeadingDeg
  if (attack) {
    ctx.beginPath()
    ctx.moveTo(target.x, target.y)
    ctx.arc(target.x, target.y, Math.max(px(1500), 30),
      toCanvasAngle((attack.from + 180) % 360), toCanvasAngle((attack.to + 180) % 360))
    ctx.closePath()
    line(MAP_COLOURS.restricted, 1, [4, 3])
    ctx.stroke()
    ctx.setLineDash([])
  }

  // Egress: a dashed curve back out, on the offset side.
  const { control } = egressCurve(nav)
  const bend = view.toScreen(control)
  line(MAP_COLOURS.egress, 1.5, [7, 5])
  ctx.beginPath()
  ctx.moveTo(target.x, target.y)
  ctx.quadraticCurveTo(bend.x, bend.y, egress.x, egress.y)
  ctx.stroke()
  ctx.setLineDash([])
  arrow(bend, egress, MAP_COLOURS.egress)

  // Ingress: the IP-to-target line.
  line(MAP_COLOURS.ingress, 2)
  ctx.beginPath()
  ctx.moveTo(ip.x, ip.y)
  ctx.lineTo(target.x, target.y)
  ctx.stroke()
  arrow(ip, view.toScreen(between(nav.ip, nav.target, 0.62)), MAP_COLOURS.ingress)

  // Offset side: a short arrow off the ingress line, towards that side.
  const run = Math.hypot(target.x - ip.x, target.y - ip.y) || 1
  const turn = nav.offset === 'right' ? 1 : -1
  // On a y-down screen, the right of travel (dx, dy) is (-dy, dx).
  const off = { x: (-(target.y - ip.y) / run) * turn, y: ((target.x - ip.x) / run) * turn }
  const root = view.toScreen(between(nav.ip, nav.target, 0.3))
  const tip = { x: root.x + off.x * 24, y: root.y + off.y * 24 }
  line(MAP_COLOURS.ingress, 1.5)
  ctx.beginPath()
  ctx.moveTo(root.x, root.y)
  ctx.lineTo(tip.x, tip.y)
  ctx.stroke()
  arrow(root, tip, MAP_COLOURS.ingress)

  // Friendly zone.
  const zone = nav.friendlies ? Math.max(5, px(nav.friendlies.radiusM)) : 0
  if (friendlies) {
    ctx.beginPath()
    ctx.arc(friendlies.x, friendlies.y, zone, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(92, 168, 255, 0.35)'
    ctx.fill()
    line(MAP_COLOURS.friendly, 1.5)
    ctx.stroke()
  }

  // Target area.
  const area = Math.max(5, px(nav.target.radiusM))
  line(MAP_COLOURS.target, 2)
  ctx.beginPath()
  ctx.arc(target.x, target.y, area, 0, Math.PI * 2)
  ctx.moveTo(target.x - 3, target.y)
  ctx.lineTo(target.x + 3, target.y)
  ctx.moveTo(target.x, target.y - 3)
  ctx.lineTo(target.x, target.y + 3)
  ctx.stroke()

  // IP.
  line(MAP_COLOURS.ingress, 2)
  ctx.strokeRect(ip.x - 5, ip.y - 5, 10, 10)

  // The target and the friendlies are labelled on opposite sides, so neither covers the other.
  const friendsEast = !!friendlies && friendlies.x > target.x
  label(`TGT ${nav.grid}`, target.x + (friendsEast ? -1 : 1) * (area + 5), target.y - 7, MAP_COLOURS.target,
    friendsEast ? 'right' : 'left')
  label(`IP ${nav.ip.name}`, ip.x + 9, ip.y + 4, MAP_COLOURS.ingress)
  if (nav.egress.name !== nav.ip.name) label(nav.egress.name, egress.x + 9, egress.y - 6, MAP_COLOURS.egress)
  if (friendlies) {
    label('FRIENDLY', friendlies.x + (friendsEast ? 1 : -1) * (zone + 5), friendlies.y, MAP_COLOURS.friendly,
      friendsEast ? 'left' : 'right')
  }
  const middle = view.toScreen(between(nav.ip, nav.target, 0.5))
  const out = view.toScreen(egressCurve(nav).apex)
  // On the far side of the run in from the way out, so the two names do not meet.
  const outWest = out.x < middle.x
  label('INGRESS', middle.x + (outWest ? 8 : -8), middle.y + 6, MAP_COLOURS.ingress, outWest ? 'left' : 'right')
  label(`OFFSET ${nav.offset.toUpperCase()}`, tip.x + 5, tip.y, MAP_COLOURS.ingress)
  const headings = nav.egressHeadingDeg
  label(headings ? `EGRESS ${briefedBearing(headings.from)}-${briefedBearing(headings.to)}` : 'EGRESS',
    out.x + 6, out.y, MAP_COLOURS.egress)
  if (attack) {
    label(`ATTACK HDG ${briefedBearing(attack.from)}-${briefedBearing(attack.to)}`,
      8, view.height - (nav.altitudeLimitsFt ? 24 : 10), MAP_COLOURS.restricted)
  }
  if (nav.altitudeLimitsFt) {
    // A note on the whole area, in the corner nothing else is drawn in.
    const { floor, ceiling } = nav.altitudeLimitsFt
    label(`ALT ${floor}-${ceiling} FT`, 8, view.height - 10, MAP_COLOURS.restricted)
  }
  if (nav.restricted) {
    // Below the sector's far edge, clear of the friendly zone inside it.
    const { fromDeg, toDeg, radiusM } = nav.restricted
    const spread = (toDeg - fromDeg + 360) % 360
    const rim = view.toScreen(along(nav.target, fromDeg + spread / 2, radiusM))
    label('NO OVERFLY', rim.x, rim.y + 13, MAP_COLOURS.restricted, 'center')
  }
  ctx.restore()
}
