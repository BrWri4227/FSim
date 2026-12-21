import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { armouredDamage, gunGroundDamageKind, gunRoundGroundDamage, missileGroundDamageKind } from './DamageTable'
import { GroundTarget } from '../entities/GroundTarget'
import { BMP2, SA8, T90, URAL, ZSU234 } from '../data/groundTargets/catalog'
import { AGM65 } from '../data/weapons/agm65'
import { MK82 } from '../data/weapons/bombs'
import { R73 } from '../data/weapons/r73'
import { M61A1 } from '../data/weapons/m61a1'
import type { GroundTargetSpec } from '../types/groundTarget'

const unit = (spec: GroundTargetSpec) => new GroundTarget(spec, new THREE.Scene(), [0, 0, 0])
/** Damage of a direct Maverick hit, as MissileSystem computes it (lethality 1). */
const MAVERICK_DIRECT = AGM65.lethalRadiusM * 4

describe('weapon-vs-armour table (GRND-02)', () => {
  it('small-calibre HEI barely scratches a tank: well over a thousand rounds', () => {
    const per = armouredDamage(gunRoundGroundDamage(M61A1.roundDiameterM), gunGroundDamageKind(M61A1.roundDiameterM), 'HEAVY')
    expect(gunGroundDamageKind(M61A1.roundDiameterM)).toBe('GUN_HEI')
    expect(T90.hpMax / per).toBeGreaterThan(1000)
    // The same rounds do real work on a truck.
    expect(URAL.hpMax / gunRoundGroundDamage(M61A1.roundDiameterM)).toBeLessThan(20)
  })

  it('30 mm API kills light armour in a short burst and a tank only with a long one', () => {
    const kind = gunGroundDamageKind(0.03)
    expect(kind).toBe('GUN_API')
    const raw = gunRoundGroundDamage(0.03)
    expect(BMP2.hpMax / armouredDamage(raw, kind, 'LIGHT')).toBeLessThan(25)
    const tankRounds = T90.hpMax / armouredDamage(raw, kind, 'HEAVY')
    expect(tankRounds).toBeGreaterThan(50)
    expect(tankRounds).toBeLessThan(150)
  })

  it.each([T90, BMP2, SA8, ZSU234])('one direct Maverick kills a %s', spec => {
    const u = unit(spec)
    u.applyDamage(MAVERICK_DIRECT, missileGroundDamageKind(AGM65.category))
    expect(u.state.destroyed).toBe(true)
  })

  it('a near-miss Maverick (30% lethality) does not kill a tank', () => {
    const u = unit(T90)
    u.applyDamage(MAVERICK_DIRECT * 0.3, 'AGM')
    expect(u.state.destroyed).toBe(false)
  })

  it('bombs fall off with distance: a direct hit kills a tank, a 70% radius miss only a truck', () => {
    const at = (frac: number) => MK82.damageAtCenter * (1 - frac)
    const tankDirect = unit(T90)
    tankDirect.applyDamage(at(0.1), 'BOMB')
    expect(tankDirect.state.destroyed).toBe(true)
    const tankFar = unit(T90)
    tankFar.applyDamage(at(0.7), 'BOMB')
    expect(tankFar.state.destroyed).toBe(false)
    const truckFar = unit(URAL)
    truckFar.applyDamage(at(0.7), 'BOMB')
    expect(truckFar.state.destroyed).toBe(true)
  })

  it('an air-to-air warhead is nearly useless against a tank', () => {
    const u = unit(T90)
    u.applyDamage(R73.lethalRadiusM * 4, missileGroundDamageKind(R73.category))
    expect(u.state.hp).toBeGreaterThan(T90.hpMax * 0.8)
  })

  it('reports the hp actually removed, capped at what was left', () => {
    const u = unit(URAL)
    expect(u.applyDamage(1000, 'BOMB')).toBe(URAL.hpMax)
    expect(u.applyDamage(10, 'BOMB')).toBe(0)
  })
})
