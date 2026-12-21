/**
 * Where a tasking's brief is on the ground, as the HUD and the map view show it.
 * Every position and identifier here comes from the CasBrief.
 *
 * Axis convention, shared with Brief.ts and the simulator: a point is metres
 * from the airbase, `north` then `east` (NED x and y). On the map north is up
 * and east is right, so screen x grows with east and screen y grows as north
 * falls. Bearings are degrees clockwise from north.
 */
import { briefLines, type CasBrief, type MapPoint } from '../mission/cas/Brief'

export interface BriefNavigation {
  jtac: string
  /** Line 6 as briefed, for example "FS 468 625". */
  grid: string
  target: MapPoint & { radiusM: number }
}

export function briefNavigation(brief: CasBrief): BriefNavigation {
  const grid = briefLines(brief).find(line => line.number === 6)!.value
  const { north, east, radiusM } = brief.target
  return { jtac: brief.jtac, grid, target: { north, east, radiusM } }
}

/** The HUD's standing reminder of where Line 6 is. */
export function targetHudLine(nav: BriefNavigation): string {
  return `TGT GRID ${nav.grid}`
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

/** A view that just fits `points`, leaving `padPx` around them for labels. */
export function fitView(points: readonly MapPoint[], width: number, height: number, padPx: number): MapView {
  const norths = points.map(p => p.north)
  const easts = points.map(p => p.east)
  const [south, north] = [Math.min(...norths), Math.max(...norths)]
  const [west, east] = [Math.min(...easts), Math.max(...easts)]
  const scale = Math.max((east - west) / (width - 2 * padPx), (north - south) / (height - 2 * padPx), 1)
  return mapView({ north: (north + south) / 2, east: (east + west) / 2 }, scale, width, height)
}

/** The view that frames the whole tasking. */
export function taskingView(nav: BriefNavigation, width: number, height: number): MapView {
  const { north, east } = nav.target
  const reach = 2000
  return fitView([{ north: north - reach, east: east - reach }, { north: north + reach, east: east + reach }],
    width, height, 34)
}

const TARGET = '#ff6a5a'

export function drawBriefMap(ctx: CanvasRenderingContext2D, view: MapView, nav: BriefNavigation): void {
  const at = view.toScreen(nav.target)
  const radius = Math.max(4, nav.target.radiusM / view.metresPerPx)
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = TARGET
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.font = 'bold 11px monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(`TGT ${nav.grid}`, at.x + radius + 4, at.y - 4)
  ctx.restore()
}
