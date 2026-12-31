import { InstancedMesh, Scene } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { ExplosionManager } from '../scene/ExplosionEffect'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { AircraftSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { v3add, v3dist, v3scale, v3sub } from '../utils/MathUtils'
import type { NetWeaponImpact, NetWeaponRelease } from './MultiplayerTypes'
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

describe('RemoteOrdnance bombs and rockets', () => {
  const DELAY_SEC = 0.12
  const TERRAIN: Vec3 = [0, 20_000, 0]
  const ground = getTerrainHeightAtNED(TERRAIN)
  const IMPACT: Vec3 = [700, TERRAIN[1], -getTerrainHeightAtNED([700, TERRAIN[1], 0])]

  /** Mk-82s and rockets of other players over open ground, with the bursts they make. */
  function range() {
    const spawn = vi.spyOn(ExplosionManager.prototype, 'spawn').mockImplementation(() => {})
    const scene = new Scene()
    const ordnance = new RemoteOrdnance(scene, () => 0.5)
    const run = (seconds: number) => { for (let i = Math.round(seconds / DT); i > 0; i--) ordnance.update(DT) }
    return {
      scene, ordnance, run,
      release: (id: string, heightM = 1000, over: Partial<NetWeaponRelease> = {}, playerId = 'alpha') => ordnance.weaponFx(playerId, {
        release: [{
          id, weaponId: 'mk82', positionNED: [0, TERRAIN[1], -(ground + heightM)], velocityNED: [SPEED_MS, 0, 0], ageSec: 0, ...over,
        }],
      }, DELAY_SEC),
      impact: (id: string, over: Partial<NetWeaponImpact> = {}, playerId = 'alpha') => ordnance.weaponFx(playerId, {
        impact: [{ id, weaponId: 'mk82', positionNED: IMPACT, ageSec: 0, ...over }],
      }, DELAY_SEC),
      copies: () => ordnance.getCopies().map(c => c.releaseId),
      marks: () => ordnance['systems']?.rockets.getMarks() ?? [],
      bursts: () => spawn.mock.calls.map(([p, family]) => ({ at: [-p.z, p.x, -p.y] as Vec3, family })),
    }
  }

  it('one burst at the shooter\'s reported point, wherever the copy is', () => {
    // The copy still high up, and one that landed long before.
    for (const [heightM, flownSec] of [[2000, 6], [150, 12]] as const) {
      const r = range()
      r.release('b1', heightM)
      r.run(flownSec)
      expect(r.copies()).toHaveLength(heightM === 2000 ? 1 : 0)
      expect(r.bursts()).toEqual([])
      r.impact('b1')
      r.impact('b1')
      r.run(1)
      expect(r.copies()).toEqual([])
      expect(r.bursts().map(b => b.family)).toEqual(['bomb'])
      expect(v3dist(r.bursts()[0]!.at, IMPACT)).toBeLessThan(0.1)
      r.run(20)
      expect(r.bursts()).toHaveLength(1)
      vi.restoreAllMocks()
    }
  })

  it('a copy whose impact never arrives goes at the ground without a burst', () => {
    const r = range()
    r.release('b1', 300)
    r.release('r1', 300, { weaponId: 'hydra70_he' })
    r.run(5)
    expect(r.copies()).toHaveLength(2)
    r.run(10)
    expect(r.copies()).toEqual([])
    expect(r.bursts()).toEqual([])
  })

  it('an impact without its release still bursts, and the late release draws nothing', () => {
    const r = range()
    r.impact('b1')
    r.run(1)
    expect(r.bursts().map(b => b.family)).toEqual(['bomb'])
    r.release('b1')
    r.run(1)
    expect(r.copies()).toEqual([])
    // Another player's bomb of the same number is another bomb.
    r.release('b1', 1000, {}, 'bravo')
    r.run(1)
    expect(r.copies()).toHaveLength(1)
  })

  it('a bomb that hit before its fuze armed only thuds in, a moment later it bursts', () => {
    for (const [flightSec, family] of [[3.9, 'cannon'], [4.1, 'bomb']] as const) {
      const r = range()
      // Its own message was slower than the bomb's fall allows for; the ages make up for it.
      r.release('b1', 1000, { ageSec: 0.05 })
      r.run(flightSec + 0.05)
      r.impact('b1', { ageSec: 0.1 })
      r.run(1)
      expect(r.bursts().map(b => b.family)).toEqual([family])
      vi.restoreAllMocks()
    }
  })

  it('a store leaves the jet as it is drawn, and bursts as much later', () => {
    // Heard at once, late in its message, and later than the jet is drawn.
    for (const ageSec of [0, 0.1, 0.2]) {
      const r = range()
      r.release('b1', 1000, { ageSec })
      let tick = 0
      while (r.copies().length === 0) {
        r.run(DT)
        tick++
      }
      const sinceLeftSec = tick * DT + ageSec - DELAY_SEC
      expect(sinceLeftSec).toBeLessThan(Math.max(0, ageSec - DELAY_SEC) + 1.01 * DT)
      expect(r.ordnance.getCopies()[0]!.positionNED[0]).toBeCloseTo(SPEED_MS * sinceLeftSec, 5)
      r.run(2)
      r.impact('b1')
      r.run(DELAY_SEC - DT)
      expect(r.bursts()).toEqual([])
      r.run(2 * DT)
      expect(r.bursts()).toHaveLength(1)
      vi.restoreAllMocks()
    }
  })

  it('holds at most 64 stores of a player, and the oldest make way', () => {
    const r = range()
    r.release('b0', 1000, {}, 'bravo')
    for (let i = 0; i < 65; i++) r.release(`b${i}`)
    r.run(1)
    expect(r.copies()).toHaveLength(65)
    expect(r.copies()).not.toContain('alpha|b0')
    expect(r.copies()).toContain('bravo|b0')
  })

  it('weapons it does not fly are ignored', () => {
    const r = range()
    r.release('m1', 1000, { weaponId: 'agm65' })
    r.impact('m1', { weaponId: 'agm65' })
    r.run(1)
    expect(r.copies()).toEqual([])
    expect(r.bursts()).toEqual([])
  })

  it('a player who leaves takes his smoke and his bomblets with him', () => {
    const r = range()
    for (const id of ['alpha', 'bravo']) {
      r.release('c1', 600, { weaponId: 'cbu87' }, id)
      r.impact('w1', { weaponId: 'hydra70_wp' }, id)
    }
    // The dispensers open 150 m down, and the bomblets take a few seconds more.
    r.run(7)
    expect(r.copies()).toEqual([])
    expect(r.bursts()).toEqual([])
    expect(r.marks()).toHaveLength(2)
    r.ordnance.removePlayer('alpha')
    expect(r.marks()).toHaveLength(1)
    r.run(10)
    // One carpet: a couple of dozen of its bursts are drawn.
    expect(r.bursts()).toHaveLength(26)
    r.ordnance.clear()
    expect(r.marks()).toEqual([])
  })

  it('a player who leaves takes his bombs and his late bursts with him', () => {
    const r = range()
    for (const id of ['alpha', 'bravo']) {
      r.release('b1', 1000, {}, id)
      r.release('b2', 1000, {}, id)
    }
    r.run(1)
    for (const id of ['alpha', 'bravo']) r.impact('b2', {}, id)
    r.ordnance.removePlayer('alpha')
    expect(r.copies()).toEqual(['bravo|b1', 'bravo|b2'])
    r.run(1)
    expect(r.bursts()).toHaveLength(1)
    r.ordnance.updateMeshes()
    const drawn = r.scene.children.length
    r.ordnance.dispose()
    expect(r.copies()).toEqual([])
    // His one bomb, and the rockets' glare. The smoke belongs to the scene.
    expect(r.scene.children).toHaveLength(drawn - 2)
  })
})
