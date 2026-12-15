/**
 * Wingman formation and RTB on the full flight model.
 *
 * REJOIN used to point the nose at a slot 700 m in trail with raw stick and a
 * throttle stepped every frame: from the CAP spawn it swung 2.5 km out, banged
 * the throttle 0 ↔ 1 and was still 1.8 km off a minute later. RTB flew wings
 * level on whatever heading it had, and froze when it got 80 km from the player.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EntityManager } from '../../entities/EntityManager'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { F16C } from '../../data/aircraft/f16c'
import { quatFromEulerZYX } from '../../utils/MathUtils'
import { getAGLM } from '../../scene/TerrainHeight'
import type { AIAircraft } from '../AIAircraft'
import { REJOIN_SLOT, COVER_SLOT, type FormationSlot } from './Formation'
import { HOME_BASE_NE, ORBIT_RADIUS_M } from './ReturnToBase'

const DT = 1 / 60
const V = 250
const ALT = 5000

interface Flight {
  player: PlayerAircraft
  em: EntityManager
  wm: AIAircraft
  hdgRad: number
}

function setup(wmPos: [number, number], cmd: 'REJOIN' | 'COVER' | 'RTB', wmUp = 0): Flight {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  player.state.positionNED = [0, 0, -ALT]
  player.state.velocityNED = [V, 0, 0]
  const em = new EntityManager(scene, player)
  const wm = em.spawnWingman(F16C, [], [wmPos[0], wmPos[1], -ALT - wmUp], [V, 0, 0])
  em.commandWingmen(cmd)
  return { player, em, wm, hdgRad: 0 }
}

/** Leader flown kinematically at constant speed and altitude, turning at `turnDegS`. */
function step(f: Flight, turnDegS = 0): void {
  f.hdgRad += turnDegS * DT * Math.PI / 180
  const v: [number, number, number] = [V * Math.cos(f.hdgRad), V * Math.sin(f.hdgRad), 0]
  const p = f.player.state.positionNED
  f.player.state.positionNED = [p[0] + v[0] * DT, p[1] + v[1] * DT, p[2]]
  f.player.state.velocityNED = v
  f.player.state.headingRateDegPerSec = turnDegS
  f.player.state.headingDeg = f.hdgRad * 180 / Math.PI
  const bank = Math.atan(V * turnDegS * Math.PI / 180 / 9.80665)
  f.player.state.attitudeQuat = quatFromEulerZYX(f.hdgRad, 0, bank) as [number, number, number, number]
  f.em.update(DT, f.player)
}

/** Distance from the wingman to its slot, in the leader's level track frame. */
function slotError(f: Flight, slot: FormationSlot): number {
  const lp = f.player.state.positionNED
  const fN = Math.cos(f.hdgRad), fE = Math.sin(f.hdgRad)
  const p = f.wm.state.positionNED
  return Math.hypot(
    p[0] - (lp[0] + fN * slot.forward - fE * slot.right),
    p[1] - (lp[1] + fE * slot.forward + fN * slot.right),
    p[2] - (lp[2] - slot.up),
  )
}

function separation(f: Flight): number {
  const a = f.wm.state.positionNED, b = f.player.state.positionNED
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

describe('Wingman REJOIN', () => {
  it('starts in the briefed slot off the left wing and holds it', () => {
    const f = setup([REJOIN_SLOT.forward, REJOIN_SLOT.right], 'REJOIN')
    let worst = 0, biggestThrottleStep = 0, last = f.wm.state.throttle
    for (let t = 0; t < 60; t += DT) {
      step(f)
      if (t > 1) biggestThrottleStep = Math.max(biggestThrottleStep, Math.abs(f.wm.state.throttle - last))
      last = f.wm.state.throttle
      worst = Math.max(worst, slotError(f, REJOIN_SLOT))
    }
    expect(worst).toBeLessThan(50)
    // The throttle used to slam between idle and full every few frames.
    expect(biggestThrottleStep).toBeLessThan(0.1)
  })

  it('rejoins from 3 km in trail without sailing through the slot', () => {
    const f = setup([-3000, 1000], 'REJOIN')
    let reachedAt: number | null = null, worstAfter = 0
    for (let t = 0; t < 90; t += DT) {
      step(f)
      const err = slotError(f, REJOIN_SLOT)
      if (reachedAt === null && err < 150) reachedAt = t
      if (reachedAt !== null) worstAfter = Math.max(worstAfter, err)
    }
    expect(reachedAt).not.toBeNull()
    expect(reachedAt!).toBeLessThan(70)
    expect(worstAfter).toBeLessThan(250)
    expect(slotError(f, REJOIN_SLOT)).toBeLessThan(50)
  })

  it('lets the leader catch up when ahead of its slot instead of turning back', () => {
    const f = setup([2000, 0], 'REJOIN')
    let worstTrackOffDeg = 0
    for (let t = 0; t < 90; t += DT) {
      step(f)
      const v = f.wm.state.velocityNED
      worstTrackOffDeg = Math.max(worstTrackOffDeg, Math.abs(Math.atan2(v[1], v[0]) * 180 / Math.PI))
    }
    expect(worstTrackOffDeg).toBeLessThan(30)
    expect(slotError(f, REJOIN_SLOT)).toBeLessThan(50)
  })

  it.each([3, -3])('stays in the slot through a steady %d°/s turn', turn => {
    const f = setup([REJOIN_SLOT.forward, REJOIN_SLOT.right], 'REJOIN')
    let worst = 0, minSep = Infinity
    for (let t = 0; t < 60; t += DT) {
      step(f, turn)
      worst = Math.max(worst, slotError(f, REJOIN_SLOT))
      minSep = Math.min(minSep, separation(f))
    }
    expect(worst).toBeLessThan(150)
    expect(minSep).toBeGreaterThan(150)
    expect(Math.abs(f.wm.state.altitudeM - ALT)).toBeLessThan(60)
  })

  it('holds its altitude while chasing a leader through a hard break', () => {
    const f = setup([REJOIN_SLOT.forward, REJOIN_SLOT.right], 'REJOIN')
    let lowest = Infinity
    for (let t = 0; t < 40; t += DT) {
      step(f, t < 20 ? 12 : 0)
      lowest = Math.min(lowest, f.wm.state.altitudeM)
    }
    // Past 60° of bank it used to sag nose-low and lose 2 km.
    expect(lowest).toBeGreaterThan(ALT - 200)
    expect(f.wm.damage.structuralFailure).toBe(false)
  })
})

describe('Wingman COVER', () => {
  it('keeps its high-right slot level while the leader banks into S-turns', () => {
    const f = setup([COVER_SLOT.forward, COVER_SLOT.right], 'COVER', COVER_SLOT.up)
    let worst = 0, minUp = Infinity
    for (let t = 0; t < 80; t += DT) {
      step(f, t % 40 < 20 ? 3 : -3)
      worst = Math.max(worst, slotError(f, COVER_SLOT))
      minUp = Math.min(minUp, f.player.state.positionNED[2] - f.wm.state.positionNED[2])
    }
    // On body axes a 50° bank swung the slot hundreds of metres down and across.
    expect(worst).toBeLessThan(300)
    expect(minUp).toBeGreaterThan(0)
  })
})

describe('Wingman RTB', () => {
  it('flies home, lets down and holds overhead the field', () => {
    const f = setup([40_000, 0], 'RTB')
    for (let t = 0; t < 360; t += DT) step(f)
    const p = f.wm.state.positionNED
    const dist = Math.hypot(p[0] - HOME_BASE_NE[0], p[1] - HOME_BASE_NE[1])
    expect(Math.abs(dist - ORBIT_RADIUS_M)).toBeLessThan(500)
    expect(f.wm.state.altitudeM).toBeLessThan(3000)
    expect(getAGLM(p)).toBeGreaterThan(1000)
    expect(f.wm.damage.structuralFailure).toBe(false)
  })

  it('keeps flying home when far from the player', () => {
    const f = setup([0, 0], 'RTB')
    f.player.state.positionNED = [150_000, 0, -ALT]      // player 150 km away
    const start = [...f.wm.state.positionNED]
    for (let t = 0; t < 5; t += DT) f.em.update(DT, f.player)
    expect(f.wm.simCulled).toBe(false)
    expect(Math.hypot(f.wm.state.positionNED[0] - start[0]!, f.wm.state.positionNED[1] - start[1]!)).toBeGreaterThan(500)
  })
})
