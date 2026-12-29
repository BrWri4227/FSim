import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CombatEventBus } from '../combat/CombatEventBus'
import { F16C } from '../data/aircraft/f16c'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import type { Vec3 } from '../types/common'
import { MAX_PATHS, pathVisible, ShotRecorder, tracePath, type ShotBody, type ShotPath, type ShotVisitor } from './ReplayShots'

const DT = 1 / 60
const HERE: Vec3 = [0, 0, -5000]

function jet(id: string, north: number): PlayerAircraft {
  const a = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  Object.defineProperty(a, 'entityId', { value: id })
  a.state.positionNED = [north, 0, -5000]
  a.state.velocityNED = [0, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a
}

/** A shooter and a target it is pointed at, recorded as the session does it. */
function duel(range: number) {
  let time = 0
  const recorder = new ShotRecorder()
  const bus = new CombatEventBus(() => time)
  const shooter = jet('player', 0)
  const target = jet('bandit', range)
  shooter.setCombatEventBus(bus, 'player')
  const hits: Vec3[] = []
  bus.on('HIT', e => { recorder.hit(e, 'player'); hits.push(e.impactNED) })
  const visit = (v: ShotVisitor): void => {
    for (const r of shooter.gun.getRounds()) v(r, 'round', 'own', r, r.tracer)
    for (const m of shooter.missiles.getMissiles()) v(m.id, 'missile', 'own', m)
  }
  const step = (n: number, before?: () => void): void => {
    for (let i = 0; i < n; i++) {
      time += DT
      before?.()
      shooter.gun.update(DT, [target])
      shooter.missiles.update(DT, shooter.state, [target])
      recorder.sample(time, shooter.state.positionNED, visit)
    }
  }
  return { recorder, shooter, target, step, hits }
}

const end = (p: ShotPath): number[] => p.points.slice(-3)

describe('recording real weapons', () => {
  it('follows gun rounds from the muzzle to where they hit', () => {
    const { recorder, shooter, step, hits } = duel(600)
    step(20, () => shooter.gun.fire(shooter.state, shooter.spec))
    step(120)

    const shots = recorder.shots()
    expect(hits.length).toBeGreaterThan(0)
    expect(shots.hits.map(h => h.position)).toEqual(hits)
    const struck = shots.paths.filter(p => p.hit)
    expect(struck).toHaveLength(hits.length)
    for (const p of struck) {
      expect(p).toMatchObject({ kind: 'round', side: 'own' })
      expect(p.points[1]).toBeLessThan(20)
      expect(hits).toContainEqual(end(p))
    }
  })

  it('follows a missile to its detonation and names it', () => {
    const { recorder, shooter, target, step } = duel(3000)
    shooter.missiles.launch('aim120b', { ...shooter.state, velocityNED: [250, 0, 0] }, 'bandit', 'player',
      [...target.state.positionNED], [0, 0, 0])
    step(60 * 15)

    const { paths, hits } = recorder.shots()
    expect(paths).toHaveLength(1)
    expect(paths[0]).toMatchObject({ kind: 'missile', side: 'own', hit: true })
    expect(hits).toHaveLength(1)
    expect(hits[0]!.label).toContain('AIM-120')
    expect(end(paths[0]!)).toEqual(hits[0]!.position)
  })
})

describe('what is kept', () => {
  const body = (north: number): ShotBody => ({ positionNED: [north, 0, -5000], velocityNED: [900, 0, 0], ageSec: 1 })
  /** One shot, seen once and then gone. */
  function flash(r: ShotRecorder, t: number, side: 'own' | 'enemy', tracer: boolean, north = 0): void {
    r.sample(t, HERE, v => v({}, 'round', side, body(north), tracer))
    r.sample(t + DT, HERE, () => {})
  }

  it("drops other people's rounds unless they are tracers, and those far away", () => {
    const r = new ShotRecorder()
    flash(r, 1, 'enemy', false)
    expect(r.shots().paths).toHaveLength(0)
    flash(r, 2, 'enemy', true)
    flash(r, 3, 'own', false)
    flash(r, 4, 'enemy', true, 50_000)
    expect(r.shots().paths.map(p => p.side)).toEqual(['enemy', 'own'])
  })

  it('takes the side of a hit from the shot that made it, and ignores bombs', () => {
    const r = new ShotRecorder()
    const hit = (weaponClass: 'AAA' | 'BOMB', targetId: string, north: number) => r.hit({
      kind: 'HIT', t: 1, shooterId: 'x', targetId, targetKind: 'AIR', weaponId: 'w', weaponClass, damage: 1, impactNED: [north, 0, -5000],
    }, 'player')
    r.sample(1, HERE, v => v('a', 'round', 'friendly', body(0)))
    hit('AAA', 'bandit', 0)
    hit('AAA', 'player', 500)
    hit('AAA', 'bandit', 900) // nothing recorded ended here
    hit('BOMB', 'bandit', 0)
    r.sample(1 + DT, HERE, () => {})
    expect(r.shots().hits.map(h => [h.side, h.position[0]])).toEqual([['friendly', 0], ['enemy', 500]])
  })

  it("marks another player's hit on the jet, but not twice when the weapon was simulated here", () => {
    const r = new ShotRecorder()
    r.hitTaken(1, HERE)
    r.sample(1, HERE, () => {})
    expect(r.shots().hits).toEqual([{ time: 1, position: HERE, side: 'enemy', label: '' }])
    r.hitTaken(2, HERE)
    r.hit({ kind: 'HIT', t: 2, shooterId: 'x', targetId: 'player', targetKind: 'AIR', weaponId: 'aim120b', weaponClass: 'MISSILE',
      damage: 1, impactNED: [5, 0, -5000] }, 'player')
    r.sample(2, HERE, () => {})
    expect(r.shots().hits).toHaveLength(2)
  })

  it('stops growing at its cap, losing the oldest', () => {
    const r = new ShotRecorder()
    for (let i = 0; i < MAX_PATHS.round + 5; i++) flash(r, i, 'own', false)
    const { paths } = r.shots()
    expect(paths).toHaveLength(MAX_PATHS.round)
    expect(paths[0]!.points[0]).toBe(5)
  })
})

describe('playing a path back', () => {
  const path: ShotPath = { kind: 'round', side: 'own', hit: false, points: [10, 0, 0, 0, 11, 100, 0, 0, 12, 200, 50, 0] }

  it('draws only what had been flown by then', () => {
    const ends: Vec3[] = []
    expect(tracePath(path, 11.5, (_, to) => ends.push(to))).toEqual([150, 25, 0])
    expect(ends).toEqual([[100, 0, 0], [150, 25, 0]])
    expect(tracePath(path, 13, () => {})).toBeNull()
  })

  it('shows it from launch until shortly after it ends', () => {
    expect([9, 10.5, 13, 15].map(t => pathVisible(path, t))).toEqual([false, true, true, false])
  })
})
