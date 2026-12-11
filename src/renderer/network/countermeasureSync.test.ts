import { describe, expect, it } from 'vitest'
import { reconcileAged } from './countermeasureSync'

type F = { positionNED: [number, number, number]; velocityNED: [number, number, number]; ageSec: number; heat: number }
const flare = (age: number, x = 0, heat = 1): F => ({ positionNED: [x, 0, 0], velocityNED: [0, 0, 0], ageSec: age, heat })
const create = (n: F): F => ({ ...n, positionNED: [...n.positionNED], velocityNED: [...n.velocityNED] })
const update = (t: F, n: F) => { t.heat = n.heat }

describe('reconcileAged', () => {
  it('keeps the same objects across a re-sync', () => {
    const a = flare(1.0), b = flare(0.4)
    const out = reconcileAged([a, b], [flare(1.05, 2, 0.5), flare(0.45, 1, 0.8)], create, update)
    expect(out[0]).toBe(a)
    expect(out[1]).toBe(b)
    expect(a.heat).toBe(0.5)
  })

  it('keeps the local position unless it has drifted far', () => {
    const a = flare(1.0, 0)
    reconcileAged([a], [flare(1.0, 10)], create, update)
    expect(a.positionNED[0]).toBe(0)
    reconcileAged([a], [flare(1.0, 100)], create, update)
    expect(a.positionNED[0]).toBe(100)
  })

  it('adds newly dispensed items and drops expired ones', () => {
    const old = flare(4.5), mid = flare(1.0)
    const out = reconcileAged([old, mid], [flare(1.0), flare(0.05)], create, update)
    expect(out).toHaveLength(2)
    expect(out[0]).toBe(mid)
    expect(out).not.toContain(old)
    expect(out[1]!.ageSec).toBe(0.05)
  })

  it('matches a pair dispensed together to two distinct objects', () => {
    const a = flare(0.5), b = flare(0.5)
    const out = reconcileAged([a, b], [flare(0.5), flare(0.5)], create, update)
    expect(new Set(out).size).toBe(2)
    expect(out).toContain(a)
    expect(out).toContain(b)
  })
})
