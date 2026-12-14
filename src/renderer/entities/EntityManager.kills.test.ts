/**
 * Kill credit and bandit teardown.
 *
 * Every bandit death used to be announced as the player's kill — wingman kills,
 * terrain, and on a multiplayer host the kills of other peers — and despawning
 * removed only the airframe mesh, leaving the LOD model, contrail and any
 * in-flight missiles frozen in the sky.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from './EntityManager'
import { PlayerAircraft } from './PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { getAircraftExplosions } from '../scene/AircraftExplosion'
import { MIG29 } from '../data/aircraft/mig29'

const DT = 1 / 60
/** Beyond the AI sim-cull range, so a long dt advances the clock without flying it. */
const FAR_AWAY: [number, number, number] = [150_000, 0, -5000]

function setup() {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const em = new EntityManager(scene, player)
  const announced: string[] = []
  em.onEnemyDestroyed = name => announced.push(name)
  return { scene, player, em, announced }
}

describe('EntityManager kill credit', () => {
  it('credits the player for a bandit their weapons hit', () => {
    const { player, em, announced } = setup()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    em.recordHit(ai.entityId, LOCAL_PLAYER_SOURCE_ID)
    ai.damage.structuralFailure = true
    em.update(DT, player)

    expect(em.killCount).toBe(1)
    expect(em.enemiesDestroyed).toBe(1)
    expect(announced).toEqual([MIG29.displayName])
  })

  it('does not credit the player for a bandit nobody shot (terrain, stall)', () => {
    const { player, em, announced } = setup()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    ai.damage.structuralFailure = true
    em.update(DT, player)

    expect(em.killCount).toBe(0)
    expect(em.enemiesDestroyed).toBe(1)
    expect(announced).toEqual([])
  })

  it("does not credit the player for a wingman's or a peer's kill", () => {
    const { player, em, announced } = setup()
    const a = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    const b = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [FAR_AWAY[0], 3000, -5000], [200, 0, 0])
    em.recordHit(a.entityId, LOCAL_PLAYER_SOURCE_ID)
    em.recordHit(a.entityId, 'wingman_entity')        // the wingman finished it
    em.applyHitToAI(b.entityId, 'FUSELAGE', 0.1, 'peer_2')
    a.damage.structuralFailure = true
    b.damage.structuralFailure = true
    em.update(DT, player)

    expect(em.killCount).toBe(0)
    expect(em.enemiesDestroyed).toBe(2)
    expect(announced).toEqual([])
  })

  it('lets an old hit expire so terrain keeps its own kills', () => {
    const { player, em } = setup()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    em.recordHit(ai.entityId, LOCAL_PLAYER_SOURCE_ID)
    em.update(11, player)                              // culled: clock only
    ai.damage.structuralFailure = true
    em.update(DT, player)

    expect(em.killCount).toBe(0)
    expect(em.enemiesDestroyed).toBe(1)
  })
})

describe('EntityManager bandit teardown', () => {
  it('removes everything the bandit added to the scene', () => {
    const { scene, player, em } = setup()
    // The explosion's shared particle pools exist before the bandit does, and
    // its debris and shockwave are the explosion's, not the bandit's.
    getAircraftExplosions(scene)
    const count = (): number => scene.children.filter(o => !o.name.startsWith('Explosion')).length
    const before = count()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    expect(count()).toBeGreaterThan(before)

    ai.damage.structuralFailure = true
    em.update(DT, player)
    // All that is left is its wreck, falling to the ground; nothing of the
    // live bandit (LOD model, glow, missiles) stays behind.
    expect(count()).toBe(before + 1)
    expect(scene.children.some(o => o.name === 'ExplosionDebris')).toBe(true)
    em.dispose()
    expect(count()).toBe(before)
  })

  it('keeps missiles flying after their shooter is destroyed', () => {
    const { player, em } = setup()
    // Head-on, 20 km out, closing — the shot reads as inbound on the RWR.
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [20_000, 0, -5000], [-250, 0, 0])
    expect(ai.fireBVRMissile(player)).toBe(true)
    em.update(DT, player)
    const [missile] = em.getInboundMissiles(['player'])
    expect(missile).toBeDefined()
    const startPos = [...missile!.positionNED]

    ai.damage.structuralFailure = true
    em.update(DT, player)                              // shooter despawns
    em.update(DT, player)                              // orphan keeps flying

    const after = em.getInboundMissiles(['player']).find(m => m.id === missile!.id)
    expect(after).toBeDefined()
    expect(after!.positionNED[0]).not.toBe(startPos[0])
  })
})
