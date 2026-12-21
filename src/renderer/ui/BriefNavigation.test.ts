import { describe, expect, it } from 'vitest'
import { DEV_TASKING, briefLines, type CasBrief } from '../mission/cas/Brief'
import { briefNavigation, drawBriefMap, mapView, targetHudLine, taskingView } from './BriefNavigation'

/**
 * Deliberately lopsided: every point has a different north and east, and they
 * straddle the airbase, so a swapped or mirrored axis cannot pass by accident.
 */
const ASYMMETRIC: CasBrief = {
  ...DEV_TASKING,
  target: { ...DEV_TASKING.target, north: 9100, east: -2300 },
}

/** Records the text a map draw puts on the canvas. */
function recorder() {
  const texts: Array<{ text: string; x: number; y: number }> = []
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (store, key: string) => key in store ? store[key]
      : key === 'fillText' ? (text: string, x: number, y: number) => texts.push({ text, x, y })
      : key === 'measureText' ? (text: string) => ({ width: text.length * 6 })
      : () => {},
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts }
}

describe('line 6 on the HUD and the map', () => {
  it('shows the briefed grid in both, before anything has been said', () => {
    const nav = briefNavigation(ASYMMETRIC)
    const line6 = briefLines(ASYMMETRIC)[5]!.value
    expect(line6).toBe('FS 477 591')
    expect(targetHudLine(nav)).toBe(`TGT GRID ${line6}`)
    const { ctx, texts } = recorder()
    drawBriefMap(ctx, taskingView(nav, 400, 420), nav)
    expect(texts.map(t => t.text)).toContain(`TGT ${line6}`)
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
})
