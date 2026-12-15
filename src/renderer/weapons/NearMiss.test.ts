import { afterEach, describe, expect, it } from 'vitest'
import { reportNearMiss, setNearMissListener, type NearMissEvent } from './NearMiss'

let heard: NearMissEvent[] = []
function listenAt(p: [number, number, number] | null): void {
  heard = []
  setNearMissListener({ position: () => p, onNearMiss: e => { heard.push(e) } })
}
afterEach(() => setNearMissListener(null))

describe('near misses', () => {
  it('reports a round that passes close, once it has gone by', () => {
    listenAt([0, 0, 0])
    // Still closing at the end of the tick: no verdict yet.
    expect(reportNearMiss('round', [-40, 10, 0], [-5, 10, 0], 1)).toBe(false)
    // Passed abeam 10 m to the right.
    expect(reportNearMiss('round', [-5, 10, 0], [30, 10, 0], 1)).toBe(true)
    expect(heard).toHaveLength(1)
    expect(heard[0]!.kind).toBe('round')
    expect(heard[0]!.distanceM).toBeCloseTo(10)
    expect(heard[0]!.pointNED).toEqual([0, 10, 0])
  })

  it('ignores rounds that pass wide and rounds still leaving the gun', () => {
    listenAt([0, 0, 0])
    expect(reportNearMiss('round', [-30, 60, 0], [30, 60, 0], 1)).toBe(false)
    expect(reportNearMiss('round', [-5, 3, 0], [30, 3, 0], 0.05)).toBe(false)
    expect(heard).toHaveLength(0)
  })

  it('reports a missile passing within its wider radius, and a fused miss where it stands', () => {
    listenAt([0, 0, 0])
    expect(reportNearMiss('missile', [-20, 60, 0], [40, 60, 0], 3)).toBe(true)
    expect(reportNearMiss('missile', [0, 50, -20], [0, 50, -20], 3)).toBe(true)
    expect(heard.map(h => h.kind)).toEqual(['missile', 'missile'])
    // A missile just off the rail is the pilot's own.
    expect(reportNearMiss('missile', [-20, 10, 0], [40, 10, 0], 0.3)).toBe(false)
  })

  it('stays silent with no listener or while the listener is out of the jet', () => {
    expect(reportNearMiss('round', [-5, 3, 0], [30, 3, 0], 1)).toBe(false)
    listenAt(null)
    expect(reportNearMiss('round', [-5, 3, 0], [30, 3, 0], 1)).toBe(false)
    expect(heard).toHaveLength(0)
  })
})
