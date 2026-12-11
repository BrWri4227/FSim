import { describe, expect, it } from 'vitest'
import { getContactHull, groundContact } from './ContactHull'
import { getGroundClearance } from './PlaceholderMeshes'
import { quatFromEulerZYX } from '../utils/MathUtils'

const ROSTER = ['f15c', 'f16c', 'fa18c', 'fa18e', 'mig29', 'su27', 'su35', 'f22', 'f35a', 'su57']
const level: [number, number, number, number] = [1, 0, 0, 0]
const att = (pitchDeg: number, rollDeg = 0) =>
  quatFromEulerZYX(0, pitchDeg * Math.PI / 180, rollDeg * Math.PI / 180)

describe('contact hull', () => {
  for (const id of ROSTER) {
    it(`${id}: level clearance matches the model table, gear down and up`, () => {
      const hull = getContactHull(id)
      const down = groundContact(hull, level, 1, false)
      expect(down.clearanceM).toBeCloseTo(getGroundClearance(id, true), 1)
      expect(down.onWheels).toBe(true)
      expect(groundContact(hull, level, 0, false).clearanceM).toBeCloseTo(getGroundClearance(id, false), 1)
      expect(groundContact(hull, level, 1, true).clearanceM).toBeCloseTo(getGroundClearance(id, false), 1)
    })

    it(`${id}: over-rotating puts the tail, not the wheels, on the runway`, () => {
      const hull = getContactHull(id)
      const tail = groundContact(hull, att(18), 1, false)
      expect(tail.onWheels).toBe(false)
      // The origin rises to keep the tail above ground instead of sinking it.
      expect(tail.clearanceM).toBeGreaterThan(groundContact(hull, att(5), 1, false).clearanceM)
    })
  }

  it('a deep bank lands on the wingtip', () => {
    const hull = getContactHull('f16c')
    expect(groundContact(hull, att(0, 40), 1, false).onWheels).toBe(false)
  })

  it('half-extended gear holds the jet between stowed and down', () => {
    const hull = getContactHull('f16c')
    const half = groundContact(hull, level, 0.5, false).clearanceM
    expect(half).toBeGreaterThanOrEqual(getGroundClearance('f16c', false) - 0.01)
    expect(half).toBeLessThan(getGroundClearance('f16c', true))
  })
})
