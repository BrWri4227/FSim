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

const brainSubjects = new Map<string, string>()

vi.mock('../ai/AIBrain', async () => {
  const { neutralControls } = await import('../input/neutralControls')
  return {
    runAIBrain: (self: Aircraft, subject: Aircraft) => {
      brainSubjects.set(self.entityId, subject.entityId)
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
})
