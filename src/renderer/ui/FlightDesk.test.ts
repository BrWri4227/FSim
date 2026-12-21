import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { places, type Navigator, type Point } from '../mission/Excursion'
import { DEV_TASKING } from '../mission/cas/Brief'
import { briefNavigation, briefSteerpoints, taskingView } from './BriefNavigation'
import { FlightDesk } from './FlightDesk'

/** Just enough DOM to build the panel and click its map. */
class FakeElement {
  style: Record<string, string> = {}
  hidden = false
  textContent = ''
  width = 0
  height = 0
  onclick: ((event: { clientX: number; clientY: number }) => void) | null = null
  children: unknown[] = []
  append(...nodes: unknown[]): void { this.children.push(...nodes) }
  remove(): void {}
  /** Shown at half size and away from the corner, so the scaling is exercised. */
  getBoundingClientRect() { return { left: 40, top: 30, width: this.width / 2, height: this.height / 2 } }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => new FakeElement(), body: new FakeElement() })
})
afterEach(() => vi.unstubAllGlobals())

function desk() {
  const nav = { route: [] as Point[] }
  const panel = new FlightDesk('a10c', nav as unknown as Navigator, true, {})
  const map = (panel.root as unknown as FakeElement).children[1] as FakeElement
  const click = (x: number, y: number) => map.onclick!({ clientX: 40 + x / 2, clientY: 30 + y / 2 })
  return { nav, panel, map, click }
}

describe('clicking the map', () => {
  const tasking = briefNavigation(DEV_TASKING)
  const points = briefSteerpoints(tasking)

  it('picks the IP and the target on the tasking view, not the airfield nearby', () => {
    const { nav, panel, map, click } = desk()
    panel.setTasking(tasking, points)
    const view = taskingView(tasking, map.width, map.height)
    for (const point of points) {
      const at = view.toScreen(point)
      click(at.x + 3, at.y - 3)
      expect(nav.route).toEqual([point])
      expect(nav.route[0]).toBe(point)
    }
  })

  it('sets a direct waypoint away from any point', () => {
    const { nav, panel, map, click } = desk()
    panel.setTasking(tasking, points)
    const at = taskingView(tasking, map.width, map.height).toScreen({ north: 8000, east: 1500 })
    click(at.x, at.y)
    expect(nav.route[0]!.name).toBe('Direct')
    expect(Math.abs(nav.route[0]!.north - 8000)).toBeLessThan(40)
    expect(Math.abs(nav.route[0]!.east - 1500)).toBeLessThan(40)
  })

  it('still picks an airfield on the theatre map, and forgets a finished tasking', () => {
    const { nav, panel, click } = desk()
    panel.setTasking(tasking, points)
    panel.setTasking(null)
    const home = places[0]!
    click(200 + home.east / 400, 150 - home.north / 400)
    expect(nav.route[0]).toBe(home)
  })
})
