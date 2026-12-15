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
