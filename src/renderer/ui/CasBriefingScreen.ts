/**
 * The page between a CAS mission card and the loadout: what the mission is,
 * what to take, where it is, and whether to start airborne or on the runway.
 * All mission text goes through textContent or canvas text.
 */
import { element } from './PilotOptions'
import { casLaunchIssue, storeLabel } from './LoadoutScreen'
import { MAP_COLOURS, briefNavigation, fitView, type MapView } from './BriefNavigation'
import { getAircraftById } from '../data/aircraft/catalog'
import { buildPreset, presetsFor } from '../data/hardpoints/presets'
import { recommendedPicks } from '../mission/recommendations'
import type { CasMission, CasTask } from '../mission/cas/CasCatalog'
import { briefRestrictions, type CasBrief, type MapPoint } from '../mission/cas/Brief'
import { WEATHER_PRESET_LABELS } from '../physics/WeatherPresets'
import { TIME_OF_DAY } from '../scene/TimeOfDay'
import type { ScenarioDescriptor } from '../types/mission'
import type { AircraftSpec } from '../types/aircraft'

export type CasStart = 'air' | 'runway'

export const CAS_START_LABELS: Record<CasStart, string> = { air: 'AIR START NEAR IP', runway: 'RUNWAY START' }

/** The mission as flown from the chosen start. The authored start is copied, never shared. */
export function casStartScenario(scenario: ScenarioDescriptor, start: CasStart): ScenarioDescriptor {
  return { ...scenario, playerSpawn: structuredClone(scenario.cas!.starts[start]) }
}

/** The jet and stations a mission advertises. */
export function recommendedLoadout(mission: CasMission): { spec: AircraftSpec; stations: Record<string, string> } {
  const spec = getAircraftById(mission.recommended.aircraftId)!
  return { spec, stations: buildPreset(spec, mission.recommended.preset) }
}

export interface CasMapItem extends MapPoint {
  layer: 'ip' | 'target' | 'friendly'
  index: number
  label: string
  radiusM?: number
}

/** What the briefing map plots for a task: the same projection the flight uses. */
export function casMapItems(task: CasTask | null | undefined): CasMapItem[] {
  if (!task) return []
  const nav = briefNavigation(task.brief)
  const items: CasMapItem[] = [
    { layer: 'ip', index: 0, label: `IP ${nav.ip.name}`, north: nav.ip.north, east: nav.ip.east },
    { layer: 'target', index: 0, label: `TGT ${nav.grid}`, ...nav.target },
  ]
  if (nav.friendlies) items.push({ layer: 'friendly', index: 0, label: 'FRIENDLY', ...nav.friendlies })
  return items
}

const LAYERS: readonly CasMapItem['layer'][] = ['ip', 'target', 'friendly']
const CHAR_W = 7
const LABEL_H = 14
const MARKER_PX = 5

export interface CasLabel {
  item: CasMapItem
  /** Where the point really is; the mark is drawn here whatever the label does. */
  anchor: { x: number; y: number }
  x: number
  y: number
  width: number
  height: number
  /** The label moved from beside its mark, so a line joins them. */
  leader: boolean
}

interface Box { x: number; y: number; width: number; height: number }

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * A label for each item, placed so none covers another or a mark. IP first,
 * then target, then friendlies, each by index, so ties fall the same way every time.
 */
export function placeCasLabels(items: readonly CasMapItem[], view: MapView): CasLabel[] {
  const ordered = [...items].sort((a, b) => LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer) || a.index - b.index)
  const anchors = ordered.map(item => view.toScreen(item))
  const taken: Box[] = anchors.map(({ x, y }) =>
    ({ x: x - MARKER_PX, y: y - MARKER_PX, width: 2 * MARKER_PX, height: 2 * MARKER_PX }))

  return ordered.map((item, i) => {
    const anchor = anchors[i]!
    const width = item.label.length * CHAR_W
    const size = { width, height: LABEL_H }
    const right = anchor.x + 9
    const left = anchor.x - 9 - width
    const centre = anchor.x - width / 2
    const beside = anchor.y - LABEL_H / 2
    const inside = (box: Box): boolean =>
      box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height

    const spots: [number, number][] = [
      [right, beside], [left, beside], [centre, anchor.y - 9 - LABEL_H], [centre, anchor.y + 9],
    ]
    for (let step = LABEL_H + 2; step < view.height; step += LABEL_H + 2) {
      spots.push([right, beside + step], [right, beside - step], [left, beside + step], [left, beside - step])
    }
    const free = spots.findIndex(([x, y]) => {
      const box = { x, y, ...size }
      return inside(box) && !taken.some(other => overlaps(box, other))
    })
    // A label too long to fit anywhere is kept on the canvas beside its mark.
    const [x, y] = free >= 0 ? spots[free]!
      : [Math.max(0, Math.min(right, view.width - width)), beside]
    taken.push({ x, y, ...size })
    return { item, anchor, x, y, ...size, leader: free !== 0 }
  })
}

const MAP_W = 360
const MAP_H = 320
const MAP_PAD = 56

const LAYER_COLOURS: Record<CasMapItem['layer'], string> = {
  ip: MAP_COLOURS.ingress,
  target: MAP_COLOURS.target,
  friendly: MAP_COLOURS.friendly,
}

function drawMap(ctx: CanvasRenderingContext2D, items: readonly CasMapItem[], view: MapView): void {
  ctx.fillStyle = '#04120f'
  ctx.fillRect(0, 0, view.width, view.height)
  ctx.font = 'bold 11px monospace'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#88bb88'
  ctx.fillText('NORTH UP', 8, 12)

  const ip = items.find(item => item.layer === 'ip')
  const target = items.find(item => item.layer === 'target')
  if (ip && target) {
    const from = view.toScreen(ip)
    const to = view.toScreen(target)
    ctx.strokeStyle = MAP_COLOURS.ingress
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
  }
  for (const { item, anchor: at, x, y, width, height, leader } of placeCasLabels(items, view)) {
    const colour = LAYER_COLOURS[item.layer]
    ctx.strokeStyle = colour
    ctx.lineWidth = 2
    if (item.layer === 'ip') ctx.strokeRect(at.x - 5, at.y - 5, 10, 10)
    else {
      ctx.beginPath()
      ctx.arc(at.x, at.y, Math.max(5, (item.radiusM ?? 0) / view.metresPerPx), 0, Math.PI * 2)
      ctx.stroke()
    }
    if (leader) {
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(at.x, at.y)
      ctx.lineTo(Math.max(x, Math.min(at.x, x + width)), Math.max(y, Math.min(at.y, y + height)))
      ctx.stroke()
    }
    ctx.fillStyle = colour
    ctx.fillText(item.label, x, y + height / 2)
  }
}

export class CasBriefingScreen {
  private el: HTMLDivElement
  private start: CasStart

  constructor(
    scenario: ScenarioDescriptor,
    private readonly options: {
      start: CasStart
      onContinue: (start: CasStart) => void
      onBack: () => void
    },
  ) {
    const mission = scenario.cas!
    this.start = options.start

    this.el = element('div', '',
      'position:fixed;inset:0;background:#0a0f0a;color:#00ff88;font-family:monospace;' +
      'overflow-y:auto;overflow-x:hidden;z-index:8000')
    const content = element('div', '',
      'display:flex;flex-direction:column;align-items:center;gap:clamp(10px,1.6vh,16px);width:100%;' +
      'max-width:760px;min-height:100dvh;padding:40px 16px 24px;box-sizing:border-box;margin:0 auto')
    this.el.appendChild(content)

    content.append(
      element('h1', 'FSIM — MISSION BRIEFING',
        'letter-spacing:clamp(2px,0.5vw,4px);font-size:clamp(16px,2.5vw,22px);margin:0;text-align:center'),
      element('h2', mission.name.toUpperCase(), 'font-size:14px;color:#aaffcc;margin:0'),
      this.menuButton('← CHANGE MISSION', () => options.onBack()),
      this.section('SITUATION', mission.situation),
      this.section('THREATS', mission.threats),
      this.section('WEATHER', `${WEATHER_PRESET_LABELS[mission.weather]} · ${TIME_OF_DAY[mission.timeOfDay].label}`),
      ...this.restrictionSections(mission.tasks[0]?.brief),
      this.section('REMARKS', ...mission.tasks[0]?.brief.remarks ?? []),
      this.recommendedSection(mission),
      this.startSection(),
      this.mapSection(mission.tasks[0]),
    )
    const issue = casLaunchIssue(scenario)
    if (issue) {
      const why = element('div', issue, 'font-size:12px;color:#ffc76a')
      why.setAttribute('role', 'alert')
      content.appendChild(why)
    }
    const go = this.menuButton('CONTINUE TO LOADOUT', () => {
      if (!issue) this.options.onContinue(this.start)
    })
    go.disabled = issue !== null
    go.style.cssText =
      'padding:14px clamp(24px,6vw,48px);font:bold clamp(14px,2vw,16px) monospace;background:#0a2a0a;' +
      'color:#00ff88;border:2px solid #00ff88;cursor:pointer;letter-spacing:3px;margin-bottom:8px'
    content.appendChild(go)

    document.addEventListener('keydown', this.onKeyDown)
    document.body.appendChild(this.el)
    go.focus({ preventScroll: true })
  }

  dispose(): void {
    document.removeEventListener('keydown', this.onKeyDown)
    document.body.removeChild(this.el)
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    this.options.onBack()
  }

  private menuButton(label: string, click: () => void): HTMLButtonElement {
    const node = element('button', label,
      'padding:8px 16px;font:11px monospace;background:#0a150a;color:#88bb88;border:1px solid #226644;' +
      'cursor:pointer;letter-spacing:1px')
    node.onclick = click
    return node
  }

  private section(title: string, ...lines: string[]): HTMLDivElement {
    const box = element('div', '', 'border:1px solid #226644;padding:10px 12px;width:100%;box-sizing:border-box')
    box.appendChild(element('div', title, 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:6px'))
    for (const line of lines) {
      box.appendChild(element('div', line, 'font-size:12px;color:#88bb88;line-height:1.6'))
    }
    return box
  }

  /** What the first tasking rules out, when it rules out anything. */
  private restrictionSections(brief: CasBrief | undefined): HTMLDivElement[] {
    const limits = brief && (brief.finalAttackHeadingDeg || brief.restrictedSector ||
      brief.altitudeLimitsFt || brief.egressHeadingDeg)
    return limits ? [this.section('RESTRICTIONS', ...briefRestrictions(brief))] : []
  }

  private recommendedSection(mission: CasMission): HTMLDivElement {
    const { spec, stations } = recommendedLoadout(mission)
    const preset = presetsFor(spec).find(option => option.id === mission.recommended.preset)!
    const stores = Object.entries(stations)
      .filter(([, choice]) => choice !== 'none')
      .map(([station, choice]) => `${station} ${storeLabel(choice)}`)
    return this.section('RECOMMENDED',
      `${spec.displayName}, ${preset.label}`, preset.hint, stores.join('  ·  '),
      ...recommendedPicks(mission).slice(1).map(pick => `Or ${pick.label}. ${pick.reason}`),
      'Any jet can fly. Change the aircraft or stores on the loadout screen.')
  }

  private startSection(): HTMLDivElement {
    const box = this.section('START')
    const row = element('div', '', 'display:flex;gap:8px;flex-wrap:wrap')
    const toggles: [CasStart, HTMLButtonElement][] = []
    const show = (): void => {
      for (const [start, toggle] of toggles) {
        const on = start === this.start
        toggle.setAttribute('aria-pressed', String(on))
        toggle.style.borderColor = on ? '#00ff88' : '#226644'
        toggle.style.color = on ? '#00ff88' : '#88bb88'
        toggle.style.background = on ? '#0f2a1a' : '#0a150a'
      }
    }
    for (const start of ['air', 'runway'] as const) {
      const toggle = this.menuButton(CAS_START_LABELS[start], () => {
        this.start = start
        show()
      })
      toggles.push([start, toggle])
      row.appendChild(toggle)
    }
    show()
    box.appendChild(row)
    return box
  }

  private mapSection(task: CasTask | undefined): HTMLDivElement {
    const box = this.section('MAP')
    const items = casMapItems(task)
    if (items.length === 0) {
      box.appendChild(element('div', 'No map data.', 'font-size:12px;color:#88bb88'))
      return box
    }
    const canvas = element('canvas', '', 'display:block;max-width:100%;height:auto;margin:0 auto 6px')
    canvas.width = MAP_W
    canvas.height = MAP_H
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', `Briefing map: ${items.map(item => item.label).join(', ')}`)
    const ctx = canvas.getContext('2d')
    if (ctx) drawMap(ctx, items, fitView(items, MAP_W, MAP_H, MAP_PAD))
    box.appendChild(canvas)
    return box
  }
}
