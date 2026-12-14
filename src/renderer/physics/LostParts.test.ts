/**
 * Flying on what is left: a jet that loses a wing, an engine or its fins keeps
 * flying (badly) instead of the sortie ending on the spot, and the flight
 * model reflects what went missing.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { getAircraftById } from '../data/aircraft/catalog'
import { neutralControls } from '../input/neutralControls'
import { applyHit } from '../systems/DamageModel'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { encodeDamageParts, applyDamageParts, defaultDamageState } from '../types/damage'
import type { LoadedStore } from '../types/weapons'
import type { ControlInputs } from '../types/aircraft'

const DT = 1 / 60

function jet(id: string, speedMS: number, altM = 3000, stores: LoadedStore[] = []): PlayerAircraft {
  const a = new PlayerAircraft(getAircraftById(id)!, stores, new THREE.Scene(), true, false)
  a.state.positionNED = [0, 0, -altM]
  a.state.velocityNED = [speedMS, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  a.state.sv = [0, 0, -altM, speedMS, 0, 0, 1, 0, 0, 0, 0, 0, 0]
  a.state.onGround = false
  return a
}

function fly(a: PlayerAircraft, sec: number, controls: (a: PlayerAircraft) => Partial<ControlInputs>): void {
  for (let i = 0; i < Math.round(sec * 60); i++) a.update(DT, neutralControls(controls(a)), [])
}

/** Hold the wings level with full opposite aileron whenever the jet rolls left. */
const counterLeftRoll = (a: PlayerAircraft): Partial<ControlInputs> =>
  ({ throttle: 0.9, roll: a.state.rollDeg < 0 ? 1 : 0 })

describe('one wing gone', () => {
  it('rolls the jet toward the missing wing, and the pilot is still in it', () => {
    const a = jet('f15c', 150)
    fly(a, 1, () => ({ throttle: 0.8 }))
    applyHit(a.damage, 'WING_LEFT', 1)
    fly(a, 2, () => ({ throttle: 0.8 }))
    expect(a.state.rollDeg).toBeLessThan(-30)
    expect(a.state.ejected).toBe(false)
    expect(a.damage.structuralFailure).toBe(false)
  })

  it('can be held level fast and lightly loaded, but not slow', () => {
    const fast = jet('f15c', 280)
    fly(fast, 1, () => ({ throttle: 0.9 }))
    applyHit(fast.damage, 'WING_LEFT', 1)
    let worstFast = 0
    fly(fast, 6, a => { worstFast = Math.max(worstFast, Math.abs(a.state.rollDeg)); return counterLeftRoll(a) })
    expect(worstFast).toBeLessThan(20)

    const slow = jet('f15c', 130)
    fly(slow, 1, () => ({ throttle: 0.9 }))
    applyHit(slow.damage, 'WING_LEFT', 1)
    let worstSlow = 0
    fly(slow, 3, a => { worstSlow = Math.max(worstSlow, Math.abs(a.state.rollDeg)); return counterLeftRoll(a) })
    expect(worstSlow).toBeGreaterThan(60)
  })

  it('takes the stores on that wing with it and leaves the fuselage stations', () => {
    const spec = getAircraftById('f15c')!
    const mk = (hardpointId: string): LoadedStore => {
      const m = MISSILE_SPECS['aim120b']!
      return { hardpointId, weaponId: 'aim120b', category: m.category, massKg: m.massKg, dragPenalty: getStoreDragPenalty(m), remainingRounds: 1 }
    }
    // E2 hangs under the left wing (y = -2.5 m), E4 on the fuselage (y = -1.05 m).
    expect(spec.hardpoints.find(h => h.id === 'E2')!.posBodyM[1]).toBeLessThan(-2)
    const a = jet('f15c', 250, 3000, [mk('E2'), mk('E4'), mk('W2')])
    a.applyIncomingHit('WING_LEFT', 1)
    const rounds = (id: string) => a.state.loadedStores.find(s => s.hardpointId === id)!.remainingRounds
    expect(rounds('E2')).toBe(0)
    expect(rounds('E4')).toBe(1)
    expect(rounds('W2')).toBe(1)
  })
})

describe('one engine out on a twin', () => {
  function headingChange(dead: boolean): { dHdg: number; beta: number } {
    const a = jet('f15c', 110)
    fly(a, 1, () => ({ throttle: 1 }))
    if (dead) applyHit(a.damage, 'ENGINE', 0.86, false, 0)   // left engine
    const h0 = a.state.headingDeg
    fly(a, 5, () => ({ throttle: 1 }))
    let d = a.state.headingDeg - h0
    if (d > 180) d -= 360
    if (d < -180) d += 360
    return { dHdg: d, beta: a.state.betaDeg }
  }

  it('yaws the nose toward the dead engine with power on', () => {
    const intact = headingChange(false)
    const leftOut = headingChange(true)
    expect(leftOut.dHdg).toBeLessThan(intact.dHdg - 2)
    expect(Math.abs(leftOut.beta)).toBeGreaterThan(Math.abs(intact.beta) + 1)
  })

  it('still flies on the good engine', () => {
    const a = jet('f15c', 200)
    applyHit(a.damage, 'ENGINE', 0.86, false, 0)
    fly(a, 10, () => ({ throttle: 1 }))
    expect(a.damage.engineFailed).toBe(false)
    expect(a.damage.engines[1]!.failed).toBe(false)
    expect(a.state.ejected).toBe(false)
    expect(a.getEngineThrustN()).toBeGreaterThan(0)
  })
})

describe('single-engine jet, engine shot out', () => {
  it('becomes a glider rather than a kill', () => {
    const a = jet('f16c', 220, 6000)
    applyHit(a.damage, 'ENGINE', 1)
    expect(a.damage.engineFailed).toBe(true)
    fly(a, 5, () => ({ throttle: 1 }))
    expect(a.state.ejected).toBe(false)
    expect(a.damage.structuralFailure).toBe(false)
  })
})

describe('respawn', () => {
  it('a fresh jet comes back with every part', () => {
    const a = jet('f15c', 250)
    applyHit(a.damage, 'WING_RIGHT', 1)
    applyHit(a.damage, 'TAIL', 1)
    applyHit(a.damage, 'ENGINE', 0.9, false, 1)
    a.respawn()
    expect(a.damage.wingRightLost).toBe(false)
    expect(a.damage.tailLost).toBe(false)
    expect(a.damage.engineCount).toBe(2)
    expect(a.damage.engines.every(e => !e.failed && e.output === 1)).toBe(true)
  })
})

describe('network lost-parts bitmask', () => {
  it('round-trips wings, fins and each engine', () => {
    const d = defaultDamageState(2)
    applyHit(d, 'WING_LEFT', 1)
    applyHit(d, 'TAIL', 1)
    applyHit(d, 'ENGINE', 0.86, false, 1)
    const copy = defaultDamageState(2)
    applyDamageParts(copy, encodeDamageParts(d))
    expect(copy.wingLeftLost).toBe(true)
    expect(copy.wingRightLost).toBe(false)
    expect(copy.tailLost).toBe(true)
    expect(copy.engines[1]!.failed).toBe(true)
    expect(copy.engines[1]!.onFire).toBe(true)
    expect(copy.engines[0]!.failed).toBe(false)
    expect(copy.engineFailed).toBe(false)
    applyDamageParts(copy, 0)
    expect(copy.wingLeftLost || copy.tailLost || copy.onFire).toBe(false)
  })
})
