/**
 * Wingman formation vs. engagement.
 *
 * The AI brain's second argument is the formation leader for REJOIN / COVER
 * and the target for ENGAGE. It used to receive the bandit unconditionally, so
 * REJOIN trailed the enemy and COVER sat high-right of it.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import type { Aircraft } from './Aircraft'
import type { AIAircraft } from '../ai/AIAircraft'

const brainSubjects = new Map<string, string>()
/** The behaviour each AI actually flew on its last tick (the brain's override, else its own). */
const flownBehaviors = new Map<string, string>()

vi.mock('../ai/AIBrain', async () => {
  const { neutralControls } = await import('../input/neutralControls')
  return {
    runAIBrain: (self: AIAircraft, subject: Aircraft, _dt: number, _threats: unknown, behavior?: string) => {
      brainSubjects.set(self.entityId, subject.entityId)
      flownBehaviors.set(self.entityId, behavior ?? self.behavior)
      return neutralControls({ throttle: 0.6 })
    },
  }
})

const { EntityManager } = await import('./EntityManager')
const { PlayerAircraft } = await import('./PlayerAircraft')
const { F16C } = await import('../data/aircraft/f16c')
const { MIG29 } = await import('../data/aircraft/mig29')

function setup() {
  brainSubjects.clear()
  flownBehaviors.clear()
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const em = new EntityManager(scene, player)
  const wingman = em.spawnWingman(F16C, [], [-700, -200, -5000], [250, 0, 0])
  const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [30_000, 0, -5000], [-250, 0, 0])
  return { player, em, wingman, bandit }
}

describe('EntityManager wingmen', () => {
  it('formates on the player by default, even with a bandit in the area', () => {
    const { player, em, wingman } = setup()
    em.update(1 / 60, player)
    expect(brainSubjects.get(wingman.entityId)).toBe(player.entityId)
  })

  it('keeps COVER on the player', () => {
    const { player, em, wingman } = setup()
    em.commandWingmen('COVER')
    em.update(1 / 60, player)
    expect(brainSubjects.get(wingman.entityId)).toBe(player.entityId)
  })

  it('turns on the bandit only when told to ENGAGE', () => {
    const { player, em, wingman, bandit } = setup()
    em.commandWingmen('ENGAGE')
    em.update(1 / 60, player)
    expect(brainSubjects.get(wingman.entityId)).toBe(bandit.entityId)
  })

  it('goes back to the player on REJOIN', () => {
    const { player, em, wingman } = setup()
    em.commandWingmen('ENGAGE')
    em.update(1 / 60, player)
    em.commandWingmen('REJOIN')
    em.update(1 / 60, player)
    expect(brainSubjects.get(wingman.entityId)).toBe(player.entityId)
  })

  it('holds cover on the player when told to ENGAGE with no bandit left', () => {
    const { player, em, wingman, bandit } = setup()
    bandit.state.ejected = true                     // the last bandit goes down
    em.commandWingmen('ENGAGE')
    em.update(1 / 60, player)
    // Used to run the attack profile on the player and gun its own leader.
    expect(brainSubjects.get(wingman.entityId)).toBe(player.entityId)
    expect(flownBehaviors.get(wingman.entityId)).toBe('WINGMAN_COVER')
    expect(wingman.behavior).toBe('BVR_ENGAGE')     // the standing order is kept
  })

  it('re-engages on its own when the next wave arrives', () => {
    const { player, em, wingman, bandit } = setup()
    bandit.state.ejected = true
    em.commandWingmen('ENGAGE')
    em.update(1 / 60, player)
    const next = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [25_000, 3_000, -5000], [-250, 0, 0])
    em.update(1 / 60, player)
    expect(brainSubjects.get(wingman.entityId)).toBe(next.entityId)
    expect(flownBehaviors.get(wingman.entityId)).toBe('BVR_ENGAGE')
  })

  it('engages the nearest bandit, not the first one spawned', () => {
    const { player, em, wingman } = setup()       // first bandit at 30 km
    const near = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [8_000, 0, -5000], [-250, 0, 0])
    em.commandWingmen('ENGAGE')
    em.update(1 / 60, player)
    expect(brainSubjects.get(wingman.entityId)).toBe(near.entityId)
  })
})

describe('Bandits vs wingmen', () => {
  it('goes for a wingman that is much closer than the player', () => {
    const { player, em, wingman } = setup()
    wingman.state.positionNED = [25_000, 0, -5000] // 5 km from the bandit, player 30 km
    const bandit = em.spawnEnemy(MIG29, [], 'BVR_ENGAGE', [30_000, 0, -5000], [-250, 0, 0])
    em.update(1 / 60, player)
    expect(brainSubjects.get(bandit.entityId)).toBe(wingman.entityId)
  })

  it('still prefers the player when the player is the nearer one', () => {
    const { player, em, wingman, bandit } = setup()
    wingman.state.positionNED = [-20_000, 0, -5000]
    em.update(1 / 60, player)
    expect(brainSubjects.get(bandit.entityId)).toBe(player.entityId)
  })

  it('fights the wingman once the player has ejected', () => {
    const { player, em, wingman, bandit } = setup()
    player.state.ejected = true
    em.update(1 / 60, player)
    expect(brainSubjects.get(bandit.entityId)).toBe(wingman.entityId)
  })

  it('can hit a wingman with its gun', () => {
    const { player, em, wingman, bandit } = setup()
    const gunTargets: string[][] = []
    const orig = bandit.update.bind(bandit)
    bandit.update = (controls, dt, targets = []) => {
      gunTargets.push(targets.map(t => t.entityId))
      orig(controls, dt, targets)
    }
    em.update(1 / 60, player)
    expect(gunTargets[0]).toContain(wingman.entityId)
  })
})

/** Custom geometry: player, wingmen and bandits placed in metres (N, E) at 5 km. */
function scene(player: [number, number], wingmen: Array<[number, number]>, bandits: Array<[number, number]>) {
  brainSubjects.clear()
  flownBehaviors.clear()
  const s = new THREE.Scene()
  const p = new PlayerAircraft(F16C, [], s, true, false)
  p.state.positionNED = [player[0], player[1], -5000]
  const em = new EntityManager(s, p)
  const wms = wingmen.map(([n, e]) => em.spawnWingman(F16C, [], [n, e, -5000], [250, 0, 0]))
  const bds = bandits.map(([n, e]) => em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [n, e, -5000], [-250, 0, 0]))
  return { player: p, em, wms, bds }
}

describe('Wingman target sorting', () => {
  it('takes a different bandit from the one the leader has locked', () => {
    const { player, em, wms: [wm], bds: [near, far] } = scene([0, 0], [[0, -200]], [[10_000, 0], [14_000, 2_000]])
    vi.spyOn(player.radar, 'getSttTargetId').mockReturnValue(near!.entityId)
    em.update(1 / 60, player)
    expect(wm!.targetId).toBe(far!.entityId)
  })

  it("doubles up on the leader's bandit when it is the only one", () => {
    const { player, em, wms: [wm], bds: [only] } = scene([0, 0], [[0, -200]], [[10_000, 0]])
    vi.spyOn(player.radar, 'getSttTargetId').mockReturnValue(only!.entityId)
    em.commandWingmen('ENGAGE')
    em.update(1 / 60, player)
    expect(wm!.targetId).toBe(only!.entityId)
    expect(brainSubjects.get(wm!.entityId)).toBe(only!.entityId)
  })

  it('spreads two wingmen across two bandits', () => {
    const { player, em, wms, bds } = scene([0, 0], [[0, -200], [0, 200]], [[10_000, 0], [11_000, 500]])
    em.update(1 / 60, player)
    const picks = wms.map(w => w.targetId)
    expect(new Set(picks).size).toBe(2)
    expect(picks.every(id => bds.some(b => b.entityId === id))).toBe(true)
  })

  it('turns on a bandit fighting it before a slightly nearer one that is not', () => {
    // A (9 km) is nearer the wingman than the player, so it fights the wingman;
    // B (7 km) is nearer the player, so it fights the player.
    const { player, em, wms: [wm], bds: [a, b] } = scene([-12_000, 0], [[0, 0]], [[9_000, 0], [-7_000, 0]])
    em.update(1 / 60, player)
    expect(a!.targetId).toBe(wm!.entityId)
    expect(b!.targetId).toBe(player.entityId)
    expect(wm!.targetId).toBe(a!.entityId)
  })

  it('sticks with its bandit when another drifts only a little closer', () => {
    const { player, em, wms: [wm], bds: [first, second] } = scene([0, 0], [[0, 0]], [[10_000, 0], [12_000, 0]])
    em.update(1 / 60, player)
    expect(wm!.targetId).toBe(first!.entityId)
    // Second is now 10 % nearer than first: not worth reversing the turn for.
    first!.state.positionNED = [11_000, 0, -5000]
    second!.state.positionNED = [0, 9_900, -5000]
    em.update(1 / 60, player)
    expect(wm!.targetId).toBe(first!.entityId)
  })
})

describe('Wingman losses', () => {
  it('retires a wingman whose cockpit is destroyed and calls it in with the shooter', () => {
    const { player, em, wms: [wm], bds: [bandit] } = scene([0, 0], [[0, -200]], [[10_000, 0]])
    const losses: unknown[] = []
    em.onWingmanLost = loss => losses.push(loss)
    em.recordHit(wm!.entityId, bandit!.entityId)
    wm!.damage.zones.COCKPIT = 1
    em.update(1 / 60, player)
    expect(em.getWingmen()).toHaveLength(0)
    expect(losses).toEqual([{ entityId: wm!.entityId, callsign: 'Two', displayName: F16C.displayName, ejected: false, killerName: MIG29.displayName }])
  })

  it('reports an ejection, with no killer when nothing hit it', () => {
    const { player, em, wms } = scene([0, 0], [[0, -200], [0, 200]], [])
    const losses: Array<{ callsign: string; ejected: boolean; killerName: string | null }> = []
    em.onWingmanLost = loss => losses.push(loss)
    wms[1]!.state.ejected = true
    em.update(1 / 60, player)
    expect(losses).toEqual([expect.objectContaining({ callsign: 'Three', ejected: true, killerName: null })])
    expect(em.getWingmen()).toEqual([wms[0]])
  })
})

it('sorts two visual-range threats even if both wingmen prefer the closer bandit', () => {
  const { player, em, wms, bds } = scene([0, 0], [[0, -100], [0, 100]], [[600, 0], [4200, 0], [7000, 0]])
  em.commandWingmen('ENGAGE')
  em.update(1 / 60, player)
  expect(new Set(wms.map(w => w.targetId))).toEqual(new Set([bds[0]!.entityId, bds[1]!.entityId]))
  em.commandWingmen('COVER')
  em.update(1 / 60, player)
  expect(wms.every(w => flownBehaviors.get(w.entityId) === 'WINGMAN_COVER')).toBe(true)
})
