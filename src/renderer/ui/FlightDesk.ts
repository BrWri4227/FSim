import { plan, savePlan, places, routes, type Navigator } from '../mission/Excursion'
import { button, element } from './PilotOptions'
import { readJSON, writeJSON } from '../persistence/Storage'
import type { AircraftState } from '../types/aircraft'
import { FIELDS } from '../scene/Fields'

const rowCSS = 'display:flex;align-items:center;justify-content:space-between'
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
  constructor(id: string, private nav: Navigator, solo: boolean, switches: Record<string, () => void>) {
    this.camera = cameraProfile(id)
    this.root.hidden = true
    const top = element('div', '', rowCSS)
    top.append(element('strong', 'NAVIGATION   /   ' + id.toUpperCase()), button('CLOSE', () => this.toggle()))
    const map = this.canvas
    map.width = 400
    map.height = 300
    map.onclick = event => {
      const r = map.getBoundingClientRect()
      const north = Math.round((0.5 - (event.clientY - r.top) / r.height) * 120000)
      const east = Math.round(((event.clientX - r.left) / r.width - 0.5) * 160000)
      this.nav.route = [places.find(p => Math.hypot(p.north - north, p.east - east) < 2700) ?? { name: 'Direct', north, east }]
    }
    this.root.append(top, map, this.status, button('CLEAR', () => { nav.route = [] }))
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
  update(s: AircraftState): void {
    if (this.root.hidden) return
    const ctx = this.canvas.getContext('2d')!
    ctx.fillStyle = '#071f1b'
    ctx.fillRect(0, 0, 400, 300)
    ctx.strokeStyle = '#194238'
    ctx.beginPath()
    for (let i = 0; i <= 400; i += 50) {
      ctx.moveTo(i, 0); ctx.lineTo(i, 300)
      ctx.moveTo(0, i); ctx.lineTo(400, i)
    }
    ctx.stroke()
    const [n, e] = s.positionNED
    const x = 200 + e / 400, y = 150 - n / 400
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (const p of this.nav.route) ctx.lineTo(200 + p.east / 400, 150 - p.north / 400)
    ctx.strokeStyle = '#f9c761'
    ctx.stroke()
    for (const p of places) {
      const u = 200 + p.east / 400, v = 150 - p.north / 400
      ctx.fillStyle = FIELDS.some(f => p === f) ? '#82f8bc' : '#96b9db'
      ctx.fillRect(u - 2, v - 2, 5, 5)
      if (p.name !== 'Blue Lake') ctx.fillText(p.name, u + 5, v + (p.name === 'South Dam' ? 13 : -4))
    }
    ctx.fillStyle = '#fff'
    ctx.fillRect(x - 3, y - 3, 6, 6)
    ctx.fillText('N ↑   20 km grid', 8, 15)
    this.status.textContent = (this.nav.route[0]?.name ?? 'Click to set waypoint') + '  ·  ' +
      (s.gearDown ? 'Gear down' : 'Gear up') + '  ·  Flaps ' + s.flaps + (s.speedBrake ? '  ·  Speed brake' : '')
  }
  dispose(): void { this.root.remove() }
}
