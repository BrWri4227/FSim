import { InstancedMesh, Scene } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { ExplosionManager } from '../scene/ExplosionEffect'
import type { AircraftSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { v3add, v3dist, v3scale, v3sub } from '../utils/MathUtils'
import { RemoteOrdnance } from './RemoteOrdnance'

const DT = 1 / 60
/** Three ticks, the rate a state is sent at. */
const STATE_TICKS = 3
const SPEED_MS = 200

function sky() {
  const scene = new Scene()
  const ordnance = new RemoteOrdnance(scene, () => 0.5)
  const state = (gunRounds?: number, north = 0) => ({
    positionNED: [north, 0, -6000] as Vec3, velocityNED: [SPEED_MS, 0, 0] as Vec3,
    attitudeQuat: [1, 0, 0, 0] as [number, number, number, number], ...(gunRounds !== undefined && { gunRounds }),
  })
  const run = (ticks: number) => { for (let i = 0; i < ticks; i++) ordnance.update(DT) }
  return {
    scene, ordnance, state, run,
    /** A new state from a player, and the time until the next. */
    hear(gunRounds?: number, playerId = 'alpha', spec: AircraftSpec = F16C) {
      ordnance.gunState(playerId, spec, state(gunRounds))
      run(STATE_TICKS)
    },
    rounds: () => ordnance.getRounds().length,
    streaks: () => scene.children.filter(c => c instanceof InstancedMesh).map(c => (c as InstancedMesh).count),
  }
}

afterEach(() => { vi.restoreAllMocks() })

describe('RemoteOrdnance', () => {
  it('a first or lower count is a baseline and draws nothing', () => {
    const s = sky()
    s.hear(400)
    expect(s.rounds()).toBe(0)
    s.hear(0)
    expect(s.rounds()).toBe(0)
    s.hear(5)
    expect(s.rounds()).toBe(5)
  })

  it('a state without a count, or one already seen, draws nothing', () => {
    const s = sky()
    s.hear()
    s.hear(0)
    s.hear()
    expect(s.rounds()).toBe(0)
    const again = s.state(4)
    for (let tick = 0; tick < 6; tick++) {
      s.ordnance.gunState('alpha', F16C, again)
      s.run(1)
    }
    expect(s.rounds()).toBe(4)
  })

  it('draws at most 20 rounds for one state', () => {
    for (const [rise, drawn] of [[19, 19], [20, 20], [21, 20], [500, 20]] as const) {
      const s = sky()
      s.hear(0)
      s.hear(rise)
      expect(s.rounds()).toBe(drawn)
    }
  })

  it('holds at most 512 rounds, and the oldest make way', () => {
    const s = sky()
    s.hear(0)
    s.hear(20)
    const [first] = s.ordnance.getRounds()
    for (let count = 40; count <= 1000; count += 20) s.ordnance.gunState('alpha', F16C, s.state(count))
    s.run(1)
    expect(s.rounds()).toBe(512)
    expect(s.ordnance.getRounds()).not.toContain(first)
  })

  it('a player who leaves takes his rounds with him', () => {
    const s = sky()
    for (const id of ['alpha', 'bravo']) {
      s.hear(0, id)
      s.hear(5, id)
    }
    s.ordnance.removePlayer('alpha')
    expect(s.ordnance.getRounds().map(r => r.playerId)).toEqual(Array(5).fill('bravo'))
    s.hear(9, 'alpha')
    expect(s.rounds()).toBe(5)
    s.ordnance.clear()
    s.hear(9, 'bravo')
    expect(s.rounds()).toBe(0)
  })

  it('rounds leave one after another from the jet as it is drawn', () => {
    const s = sky()
    const delaySec = 0.12
    const left: number[] = []
    const known = new Set<object>()
    for (let tick = 0; tick < 24; tick++) {
      if (tick % STATE_TICKS === 0) {
        const count = Math.min(20, 5 * tick / STATE_TICKS)
        s.ordnance.gunState('alpha', F16C, s.state(count, SPEED_MS * tick * DT), delaySec)
      }
      s.run(1)
      for (const r of s.ordnance.getRounds()) {
        if (known.has(r)) continue
        known.add(r)
        const leftAt = (tick + 1) * DT - r.ageSec
        left.push(leftAt)
        const muzzle = v3add([SPEED_MS * (leftAt - delaySec), 0, -6000], F16C.gunMuzzleBodyM!)
        expect(v3dist(v3sub(r.positionNED, v3scale(r.velocityNED, r.ageSec)), muzzle)).toBeLessThan(0.5)
      }
    }
    expect(left).toHaveLength(20)
    left.sort((a, b) => a - b)
    // A 6000 rpm gun: one every hundredth of a second, with no clump at each state.
    for (let i = 1; i < left.length; i++) expect(left[i]! - left[i - 1]!).toBeCloseTo(0.01, 5)
  })

  it('a round that meets nothing is gone after its life', () => {
    const bursts = vi.spyOn(ExplosionManager.prototype, 'spawn')
    const s = sky()
    s.hear(0)
    s.hear(5)
    s.run(5 / DT)
    expect(s.rounds()).toBe(0)
    expect(bursts).not.toHaveBeenCalled()
  })

  it('draws every round, and leaves nothing in the scene', () => {
    const s = sky()
    s.ordnance.updateMeshes()
    expect(s.streaks()).toEqual([])
    for (const [id, spec] of [['alpha', F16C], ['bravo', A10C]] as const) {
      s.hear(0, id, spec)
      s.hear(5, id, spec)
    }
    s.ordnance.updateMeshes()
    // The bigger gun's rounds are drawn wider, so apart.
    expect(s.streaks()).toEqual([5, 5])
    s.ordnance.clear()
    s.ordnance.updateMeshes()
    expect(s.streaks()).toEqual([0, 0])
    s.ordnance.dispose()
    expect(s.streaks()).toEqual([])
  })
})
