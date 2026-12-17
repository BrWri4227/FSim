/**
 * The rng seam: a seeded source is reproducible, the default source follows
 * Math.random at call time (so existing spies keep working), and
 * MissileSystem's chaff roll draws from whatever source it is given.
 *
 * Each test builds its own system, target and chaff; nothing is shared.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createSeededRng, defaultRng, type Rng } from './rng'
import { MissileSystem } from '../weapons/MissileSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import type { AircraftState } from '../types/aircraft'

afterEach(() => vi.restoreAllMocks())

describe('createSeededRng', () => {
  it('the same seed gives the same first 5 values', () => {
    const a = createSeededRng(1)
    const b = createSeededRng(1)
    const first = Array.from({ length: 5 }, () => a())
    const second = Array.from({ length: 5 }, () => b())
    expect(second).toEqual(first)
  })

  it('different seeds give different sequences', () => {
    const a = createSeededRng(1)
    const b = createSeededRng(2)
    const first = Array.from({ length: 5 }, () => a())
    const second = Array.from({ length: 5 }, () => b())
    expect(second).not.toEqual(first)
  })

  it('every value is in [0, 1)', () => {
    for (const seed of [0, 1, 42, 0xffffffff, -7]) {
      const r = createSeededRng(seed)
      for (let i = 0; i < 2000; i++) {
        const v = r()
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThan(1)
      }
    }
  })
})

describe('defaultRng', () => {
  it('follows a Math.random spy set after import', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.25)
    expect(defaultRng()).toBe(0.25)
    spy.mockReturnValue(0.75)
    expect(defaultRng()).toBe(0.75)
    expect(spy).toHaveBeenCalledTimes(2)
  })
})

describe('MissileSystem chaff roll through the rng seam', () => {
  /**
   * An active-radar shot from the north at a target beaming east, so its
   * radial speed is near zero and the chaff roll has a real chance each tick.
   * Once the seeker is ACTIVE, a fresh cloud is dropped 50 m behind the target
   * every 10 ticks, keeping one inside the resolution cell (the setup of
   * countermeasures.test.ts, turned to the beam). Returns the tick the seeker
   * committed to the chaff, or -1 if it never did.
   */
  function chaffTick(rng: Rng | null, ticks = 120): number {
    const scene = new THREE.Scene()
    const target = new PlayerAircraft(F16C, [], scene, true, false)
    target.state.positionNED = [0, 0, -6000]
    target.state.velocityNED = [0, 250, 0]
    target.state.attitudeQuat = [Math.SQRT1_2, 0, 0, Math.SQRT1_2] // heading east
    const sys = new MissileSystem(scene)
    if (rng) sys.setRng(rng)
    const shooter: AircraftState = { ...target.state, positionNED: [2500, 0, -6000], velocityNED: [-250, 0, 0], attitudeQuat: [0, 0, 0, 1] }
    sys.launch('r77', shooter, 'player', 'bandit',
      [...target.state.positionNED] as [number, number, number],
      [...target.state.velocityNED] as [number, number, number])
    const step = (): void => {
      target.state.positionNED = [0, target.state.positionNED[1] + 250 / 60, -6000]
      sys.update(1 / 60, shooter, [], target as never, id => id === 'player' ? target.state : undefined)
    }
    for (let i = 0; i < 300 && sys.getMissiles()[0]?.guidanceMode !== 'ACTIVE'; i++) step()
    expect(sys.getMissiles()[0]?.guidanceMode).toBe('ACTIVE')
    for (let i = 0; i < ticks; i++) {
      if (i % 10 === 0) {
        target.cmds.chaffClouds.push({
          positionNED: [0, target.state.positionNED[1] - 50, -6000],
          velocityNED: [0, 0, 0],
          rcsM2: 500,
          ageSec: 0,
        })
      }
      step()
      if (sys.getMissiles()[0]?.decoy?.kind === 'CHAFF') return i
    }
    return -1
  }

  it('two runs with the same seed give the same seduction outcome', () => {
    const first = chaffTick(createSeededRng(1))
    const second = chaffTick(createSeededRng(1))
    // The geometry really does seduce, so the outcome being compared is a
    // committed decoy on a specific tick, not two identical misses.
    expect(first).toBeGreaterThanOrEqual(0)
    expect(second).toBe(first)
    expect(chaffTick(createSeededRng(2))).toBe(chaffTick(createSeededRng(2)))
  })

  it('the roll draws from the injected source, not Math.random', () => {
    // seductionP is at most dt * 3.2 ≈ 0.053, so a source stuck at 0 always
    // seduces on the first roll and one stuck near 1 never does.
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
    expect(chaffTick(() => 0.999999)).toBe(-1)
    spy.mockReturnValue(0.999999)
    expect(chaffTick(() => 0)).toBeGreaterThanOrEqual(0)
  })

  it('without setRng the roll still follows a Math.random spy', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    expect(chaffTick(null)).toBeGreaterThanOrEqual(0)
  })
})
