import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import { F16C } from '../data/aircraft/f16c'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { DEV_TASKING, bearingDeg, briefLines, type CasBrief, type MapPoint } from '../mission/cas/Brief'
import { Navigator } from '../mission/Excursion'
import { applyPlayerSpawn, spawnScenario } from '../mission/ScenarioSpawner'
import { TIMBER_EDGE_CAS } from '../mission/cas/CasCatalog'
import { CAS_BRIEF_DEV } from '../mission/scenarios'
import {
  briefNavigation, briefSteerpoints, drawBriefMap, mapView, targetHudLine, taskingView, unloadSteerpoints,
} from './BriefNavigation'

/**
 * Deliberately lopsided: every point has a different north and east, and they
 * straddle the airbase, so a swapped or mirrored axis cannot pass by accident.
 */
const ASYMMETRIC: CasBrief = {
  ...DEV_TASKING,
  ip: { name: 'Iron', north: -1200, east: 2600 },
  target: { ...DEV_TASKING.target, north: 9100, east: -2300 },
  friendlies: { north: 8200, east: -3400, radiusM: 150 },
  egress: { name: 'Zinc', north: 1000, east: 4100 },
}

type Call = { method: string; args: number[]; text: string; colour: string }

/** Records what a map draw puts on the canvas. */
function recorder() {
  const calls: Call[] = []
  const state: Record<string, unknown> = {}
  const ctx = new Proxy(state, {
    get: (store, key: string) => key in store ? store[key] : (...args: unknown[]) => {
      calls.push({
        method: key, args: args.filter((a): a is number => typeof a === 'number'),
        text: typeof args[0] === 'string' ? args[0] : '', colour: String(store.fillStyle),
      })
    },
  })
  const texts = () => calls.filter(c => c.method === 'fillText')
  const label = (text: string) => texts().find(c => c.text === text)!
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, texts, label }
}

describe('line 6 on the HUD and the map', () => {
  it('shows the briefed grid in both, before anything has been said', () => {
    const nav = briefNavigation(ASYMMETRIC)
    const line6 = briefLines(ASYMMETRIC)[5]!.value
    expect(line6).toBe('FS 477 591')
    expect(targetHudLine(nav)).toBe(`TGT GRID ${line6}`)
    const { ctx, label } = recorder()
    drawBriefMap(ctx, taskingView(nav, 400, 420), nav)
    expect(label(`TGT ${line6}`)).toBeDefined()
  })
})

describe('the map view', () => {
  it('draws north up and east to the right', () => {
    const view = mapView({ north: 0, east: 0 }, 400, 400, 300)
    expect(view.toScreen({ north: 0, east: 0 })).toEqual({ x: 200, y: 150 })
    expect(view.toScreen({ north: 8000, east: -4000 })).toEqual({ x: 190, y: 130 })
  })

  it('turns a click back into the point under it', () => {
    const view = taskingView(briefNavigation(ASYMMETRIC), 400, 420)
    const point = { north: 7300, east: -1100 }
    const { x, y } = view.toScreen(point)
    expect(view.toWorld(x, y).north).toBeCloseTo(point.north, 6)
    expect(view.toWorld(x, y).east).toBeCloseTo(point.east, 6)
  })

  it('frames every point of the tasking on the canvas', () => {
    const nav = briefNavigation(ASYMMETRIC)
    const view = taskingView(nav, 400, 420)
    for (const point of [nav.ip, nav.target, nav.friendlies!, nav.egress]) {
      const { x, y } = view.toScreen(point)
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(400)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(420)
    }
  })
})

describe('the map cues', () => {
  const nav = briefNavigation(ASYMMETRIC)
  const view = taskingView(nav, 400, 420)
  const drawn = recorder()
  drawBriefMap(drawn.ctx, view, nav)
  const screen = (point: MapPoint) => view.toScreen(point)
  const near = (call: Call, at: { x: number; y: number }) =>
    Math.hypot(call.args[0]! - at.x, call.args[1]! - at.y) < 0.01

  it('labels every cue the tasking has', () => {
    expect(drawn.texts().map(c => c.text).sort()).toEqual([
      'ATTACK HDG 300-010', 'EGRESS', 'FRIENDLY', 'INGRESS', 'IP Iron', 'NO OVERFLY', 'OFFSET RIGHT', 'TGT FS 477 591',
      'Zinc',
    ])
  })

  it('puts the ingress line from the IP to the target', () => {
    const at = drawn.calls.findIndex((c, i) => c.method === 'moveTo' && near(c, screen(nav.ip)) &&
      drawn.calls[i + 1]?.method === 'lineTo' && near(drawn.calls[i + 1]!, screen(nav.target)))
    expect(at).toBeGreaterThan(-1)
  })

  it('draws the egress from the target to the egress point', () => {
    const at = drawn.calls.findIndex(c => c.method === 'quadraticCurveTo')
    expect(near(drawn.calls[at - 1]!, screen(nav.target))).toBe(true)
    const end = screen(nav.egress)
    expect(drawn.calls[at]!.args.slice(2)).toEqual([end.x, end.y])
  })

  it('circles the target and the friendlies where the brief puts them', () => {
    const circles = drawn.calls.filter(c => c.method === 'arc')
    expect(circles.some(c => near(c, screen(nav.friendlies!)))).toBe(true)
    expect(circles.filter(c => near(c, screen(nav.target)))).toHaveLength(3) // sector, attack headings and area
    // Friendlies are south west of the target: left of it and below it on screen.
    expect(screen(nav.friendlies!).x).toBeLessThan(screen(nav.target).x)
    expect(screen(nav.friendlies!).y).toBeGreaterThan(screen(nav.target).y)
  })

  it('opens the restricted sector towards the friendlies', () => {
    const sector = drawn.calls.find(c => c.method === 'arc' && near(c, screen(nav.target)) && c.args.length === 5)!
    const [, , radius, from, to] = sector.args
    expect(radius).toBeCloseTo(nav.restricted!.radiusM / view.metresPerPx, 6)
    // Canvas angles start at east and turn towards south; bearings start at north.
    const canvas = ((bearingDeg(nav.target, nav.friendlies!) - 90) * Math.PI) / 180
    expect(canvas).toBeGreaterThan(from!)
    expect(canvas).toBeLessThan(to!)
  })

  it('puts the offset side and the way out to the right of the run in', () => {
    // The run in is north west, so its right is north east: above the line.
    const ip = screen(nav.ip)
    const target = screen(nav.target)
    const side = (p: { x: number; y: number }) =>
      (target.x - ip.x) * (p.y - ip.y) - (target.y - ip.y) * (p.x - ip.x)
    const offset = drawn.label('OFFSET RIGHT').args
    expect(side({ x: offset[0]!, y: offset[1]! })).toBeGreaterThan(0)
    const egress = drawn.label('EGRESS').args
    expect(side({ x: egress[0]!, y: egress[1]! })).toBeGreaterThan(0)
  })

  it('names the run in and the way out on opposite sides of it, whichever side the offset is', () => {
    for (const { brief } of TIMBER_EDGE_CAS.tasks) {
      const cues = briefNavigation(brief)
      const map = taskingView(cues, 400, 420)
      const out = recorder()
      drawBriefMap(out.ctx, map, cues)
      const runInX = map.toScreen(cues.target).x // Both run in due north.
      const side = (text: string) => Math.sign(out.label(text).args[0]! - runInX)
      expect(side('INGRESS'), brief.id).toBe(-side('EGRESS'))
    }
  })

  it('draws only the run in and the target on the theatre map', () => {
    const wide = recorder()
    drawBriefMap(wide.ctx, mapView({ north: 0, east: 0 }, 400, 400, 300), nav, false)
    expect(wide.texts().map(c => c.text)).toEqual(['TGT'])
    expect(wide.calls.filter(c => c.method === 'arc')).toHaveLength(1)
    expect(wide.calls.some(c => c.method === 'quadraticCurveTo')).toBe(false)
  })
})

describe('steerpoints', () => {
  const nav = briefNavigation(ASYMMETRIC)
  const motion = (north: number, east: number) =>
    ({ positionNED: [north, east, -1500] as [number, number, number], velocityNED: [0, 0, 0] as [number, number, number], headingDeg: 0 })

  it('loads the IP then the target', () => {
    expect(briefSteerpoints(nav).map(p => [p.name, p.north, p.east])).toEqual([
      ['IP Iron', -1200, 2600],
      ['TGT', 9100, -2300],
    ])
  })

  it('moves on from the IP and holds the target after the jet passes over it', () => {
    const navigator = new Navigator()
    navigator.route = briefSteerpoints(nav)
    navigator.step(motion(-1200, 2600), 3000, 0.1)
    expect(navigator.route.map(p => p.name)).toEqual(['TGT'])
    navigator.step(motion(9100, -2300), 3000, 0.1)
    expect(navigator.route.map(p => p.name)).toEqual(['TGT'])
    expect(navigator.lines(motion(9100, -3300), 3000)[0]).toMatch(/^TGT {2}090° {2}/)
  })

  it('takes only its own steerpoints off the route', () => {
    const navigator = new Navigator()
    const points = briefSteerpoints(nav)
    const mine = { name: 'Direct', north: 5, east: 6 }
    navigator.route = [...points, mine]
    unloadSteerpoints(navigator, points)
    expect(navigator.route).toEqual([mine])
  })
})

describe('the development tasking in the world', () => {
  it('points the cues and steerpoints at the units the game actually spawns', () => {
    const scene = new Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    const manager = new EntityManager(scene, player)
    applyPlayerSpawn(player, CAS_BRIEF_DEV)
    spawnScenario(CAS_BRIEF_DEV, manager, player)
    const centre = (group: string): MapPoint => {
      const units = manager.getGroundTargets().filter(u => u.groupId === group)
      const mean = (axis: 0 | 1) => units.reduce((sum, u) => sum + u.state.positionNED[axis], 0) / units.length
      return { north: mean(0), east: mean(1) }
    }
    const nav = briefNavigation(DEV_TASKING)
    const steerpoint = briefSteerpoints(nav)[1]!
    for (const [cue, spawned] of [
      [nav.target, centre('brief_target')], [steerpoint, centre('brief_target')], [nav.friendlies!, centre('brief_friendly')],
    ] as const) {
      expect(cue.north).toBeCloseTo(spawned.north, 3)
      expect(cue.east).toBeCloseTo(spawned.east, 3)
    }
  })
})
