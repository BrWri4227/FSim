import { describe, expect, it } from 'vitest'
import { FA18C } from '../../data/aircraft/fa18c'
import { FA18E } from '../../data/aircraft/fa18e'
import { aoaCue, drawLandingAids } from './LandingAids'
import type { AircraftState } from '../../types/aircraft'

const HORNETS = [FA18C, FA18E]

describe('AoA indexer', () => {
  it.each(HORNETS)('$id reads on-speed from 7.4 to 8.8 degrees only', spec => {
    const cue = (deg: number) => aoaCue(deg, spec.approachAoADeg, spec.onSpeedBandDeg)
    expect(cue(8.1)).toEqual({ slow: false, onSpeed: true, fast: false })
    expect(cue(7.5)).toEqual({ slow: false, onSpeed: true, fast: false })
    expect(cue(8.7)).toEqual({ slow: false, onSpeed: true, fast: false })
    // Slightly off: donut and chevron together.
    expect(cue(9.1)).toEqual({ slow: true, onSpeed: true, fast: false })
    expect(cue(7.1)).toEqual({ slow: false, onSpeed: true, fast: true })
    // Well off: chevron alone.
    expect(cue(9.5)).toEqual({ slow: true, onSpeed: false, fast: false })
    expect(cue(6.7)).toEqual({ slow: false, onSpeed: false, fast: true })
  })

  it('keeps the wider band for jets without their own', () => {
    expect(aoaCue(12.4, 11)).toEqual({ slow: false, onSpeed: true, fast: false })
    expect(aoaCue(13.5, 11)).toEqual({ slow: true, onSpeed: false, fast: false })
  })

  /** Lit chevron as drawn at screen centre (0, 0): its three points. */
  function litChevron(alphaDeg: number): Array<[number, number]> {
    let path: Array<[number, number]> = []
    let lit: Array<[number, number]> = []
    const ctx = {
      strokeStyle: '',
      beginPath: () => { path = [] },
      moveTo: (x: number, y: number) => path.push([x, y]),
      lineTo: (x: number, y: number) => path.push([x, y]),
      stroke() { if (path.length === 3 && this.strokeStyle === '#ffb000') lit = path },
      arc() {}, save() {}, restore() {}, fillText() {},
    }
    drawLandingAids(ctx as unknown as CanvasRenderingContext2D, 0, 0, 1,
      { gearDown: true, alphaDeg } as AircraftState, 1000, 11)
    return lit
  }

  it('slow lights the top chevron pointing down: lower the nose', () => {
    const [left, tip, right] = litChevron(16)
    expect(tip![1]).toBeLessThan(0)
    expect(tip![1]).toBeGreaterThan(left![1])
    expect(tip![1]).toBeGreaterThan(right![1])
  })

  it('fast lights the bottom chevron pointing up: raise the nose', () => {
    const [left, tip, right] = litChevron(6)
    expect(tip![1]).toBeGreaterThan(0)
    expect(tip![1]).toBeLessThan(left![1])
    expect(tip![1]).toBeLessThan(right![1])
  })
})
