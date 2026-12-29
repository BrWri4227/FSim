import { plan, savePlan, places, routes, type Navigator, type Point } from '../mission/Excursion'
import { button, element } from './PilotOptions'
import { readJSON, writeJSON } from '../persistence/Storage'
import type { AircraftState } from '../types/aircraft'
import { FIELDS } from '../scene/Fields'
import { drawBriefMap, mapView, nearestPoint, taskingView, type BriefNavigation, type MapView } from './BriefNavigation'

const rowCSS = 'display:flex;align-items:center;justify-content:space-between'
/** The whole theatre: 160 by 120 km centred on the airbase. */
const THEATRE = mapView({ north: 0, east: 0 }, 400, 400, 300)
export function cameraProfile(id: string) {
  const values = readJSON<Record<string, number>>('camera.' + id, {})
  const num = (key: string, min: number, max: number, fallback: number) => {
    const v = values?.[key]
    return typeof v === 'number' && v >= min && v <= max ? v : fallback
  }
  return { height: num('height', -8, 10, 0), forward: num('forward', -12, 12, 0), zoom: num('zoom', 75, 200, 100) }
}

export class FlightDesk {
  readonly root = element('div', '', 'position:fixed;right:2vw;top:5vh;z-index:7000;width:min(390px,90vw);max-height:85vh;overflow:auto;background:#031510f5;color:#baffcd;padding:14px;border:1px solid #358263;font:13px monospace')
  private readonly canvas = element('canvas', '', 'width:100%;cursor:crosshair')
  private readonly landing = button('REPLAY LANDING', () => {})
  offerLanding(play: () => void): void {
    this.landing.hidden = false
    this.landing.onclick = play
  }
  private readonly status = element('p')
  readonly camera: ReturnType<typeof cameraProfile>
  cinematic = false
  rate = 1
  private view: MapView = THEATRE
  private tasking: BriefNavigation | null = null
  private taskingPoints: readonly Point[] = []
  private framed = false
  private readonly frame = button('', () => this.setFramed(!this.framed))
  private readonly reload = button('IP > TGT STEERPOINTS', () => {})
  constructor(id: string, private nav: Navigator, solo: boolean, switches: Record<string, () => void>) {
    this.camera = cameraProfile(id)
    this.root.hidden = true
    const top = element('div', '', rowCSS)
    top.append(element('strong', 'NAVIGATION   /   ' + id.toUpperCase()), button('CLOSE', () => this.toggle()))
    const map = this.canvas
    this.setView(THEATRE)
    map.onclick = event => {
      const r = map.getBoundingClientRect()
      const at = this.view.toWorld((event.clientX - r.left) / r.width * this.view.width,
        (event.clientY - r.top) / r.height * this.view.height)
      const north = Math.round(at.north), east = Math.round(at.east)
      this.nav.route = [nearestPoint(this.view, [...this.taskingPoints, ...places], { north, east }) ?? { name: 'Direct', north, east }]
    }
    this.frame.hidden = this.reload.hidden = true
    this.root.append(top, map, this.status, button('CLEAR', () => { nav.route = [] }), this.frame, this.reload)
    for (const route of ['Coastal crossing', 'Mountain circuit'] as const) {
      this.root.append(button(route, () => { nav.route = [...routes[route]] }))
    }
    this.root.append(element('h4', 'VIEW  /  SEAT'))
    for (const [key, title, min, max] of [
      ['height', 'Seat height (cm)', -8, 10], ['forward', 'Seat forward (cm)', -12, 12],
      ['zoom', 'Zoom (%)', 75, 200], ['lighting', 'Lights (%)', 0, 150],
    ] as const) {
      const row = element('label', '', rowCSS)
      const text = element('span')
      const input = element('input')
      input.type = 'range'
      input.style.accentColor = '#6ae4ac'
      input.min = String(min)
      input.max = String(max)
      input.value = String(key === 'lighting' ? plan.lighting : this.camera[key])
      text.textContent = title + '  ' + input.value
      input.oninput = () => {
        if (key === 'lighting') { plan.lighting = +input.value; savePlan() }
        else { this.camera[key] = +input.value; writeJSON('camera.' + id, this.camera) }
        text.textContent = title + '  ' + input.value
      }
      row.append(text, input)
      this.root.append(row)
    }
    this.root.append(button('TOGGLE HUD', () => { this.cinematic = !this.cinematic; this.toggle() }))
    if (solo) {
      const rate = button('TIME 1x', () => {
        this.rate = this.rate === 4 ? 1 : this.rate * 2
        rate.textContent = 'TIME ' + this.rate + 'x'
      })
      this.landing.hidden = true
      this.root.append(rate, this.landing)
    }
    for (const [label, fn] of Object.entries(switches)) this.root.append(button(label, fn))
    document.body.append(this.root)
  }

  toggle(): void { this.root.hidden = !this.root.hidden }

  /**
   * Draw a tasking's brief on the map, framed on it; null returns to the
   * theatre. `points` are its steerpoints, which a click on the map can pick, and
   * `loadSteerpoints` puts them back on the route.
   */
  setTasking(
    tasking: BriefNavigation | null, points: readonly Point[] = [], loadSteerpoints: () => void = () => {},
  ): void {
    this.tasking = tasking
    this.taskingPoints = points
    this.reload.onclick = loadSteerpoints
    this.frame.hidden = this.reload.hidden = !tasking
    this.setFramed(!!tasking)
  }

  private setFramed(framed: boolean): void {
    this.framed = framed && !!this.tasking
    this.frame.textContent = this.framed ? 'SHOW THEATRE' : 'SHOW TASKING'
    this.setView(this.framed ? taskingView(this.tasking!, 400, 420) : THEATRE)
  }

  private setView(view: MapView): void {
    this.view = view
    this.canvas.width = view.width
    this.canvas.height = view.height
  }
  update(s: AircraftState): void {
    if (this.root.hidden) return
    const ctx = this.canvas.getContext('2d')!
    const view = this.view
    ctx.fillStyle = '#071f1b'
    ctx.fillRect(0, 0, view.width, view.height)
    ctx.strokeStyle = '#194238'
    ctx.beginPath()
    // Lines every 20 km on the theatre map, every kilometre on a tasking.
    const stepM = this.framed ? 1000 : 20000
    const corner = view.toWorld(0, view.height)
    for (let east = Math.ceil(corner.east / stepM) * stepM; ; east += stepM) {
      const { x: gx } = view.toScreen({ north: 0, east })
      if (gx > view.width) break
      ctx.moveTo(gx, 0); ctx.lineTo(gx, view.height)
    }
    for (let north = Math.ceil(corner.north / stepM) * stepM; ; north += stepM) {
      const { y: gy } = view.toScreen({ north, east: 0 })
      if (gy < 0) break
      ctx.moveTo(0, gy); ctx.lineTo(view.width, gy)
    }
    ctx.stroke()
    const [n, e] = s.positionNED
    const own = view.toScreen({ north: n, east: e })
    // Held at the edge when the jet is outside the framed area.
    const x = Math.min(view.width - 4, Math.max(4, own.x)), y = Math.min(view.height - 4, Math.max(4, own.y))
    ctx.beginPath()
    ctx.moveTo(own.x, own.y)
    for (const p of this.nav.route) {
      const q = view.toScreen(p)
      ctx.lineTo(q.x, q.y)
    }
    ctx.strokeStyle = '#f9c761'
    ctx.stroke()
    for (const p of places) {
      const { x: u, y: v } = view.toScreen(p)
      ctx.fillStyle = FIELDS.some(f => p === f) ? '#82f8bc' : '#96b9db'
      ctx.fillRect(u - 2, v - 2, 5, 5)
      if (p.name !== 'Blue Lake') ctx.fillText(p.name, u + 5, v + (p.name === 'South Dam' ? 13 : -4))
    }
    if (this.tasking) drawBriefMap(ctx, view, this.tasking, this.framed)
    ctx.fillStyle = '#fff'
    ctx.fillRect(x - 3, y - 3, 6, 6)
    ctx.fillText('N ↑   ' + stepM / 1000 + ' km grid', 8, 15)
    this.status.textContent = (this.nav.route[0]?.name ?? 'Click to set waypoint') + '  ·  ' +
      (s.gearDown ? 'Gear down' : 'Gear up') + '  ·  Flaps ' + s.flaps + (s.speedBrake ? '  ·  Speed brake' : '') +
      (s.parkingBrake ? '  ·  Parking brake' : '')
  }
  dispose(): void { this.root.remove() }
}
