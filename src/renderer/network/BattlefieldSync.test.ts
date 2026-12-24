import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import type { CombatEvent } from '../combat/CombatEvents'
import { F16C } from '../data/aircraft/f16c'
import { URAL } from '../data/groundTargets/catalog'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import type { GroundTeam } from '../types/groundTarget'
import { BattlefieldSync } from './BattlefieldSync'
import type { GroundDelta, GroundSnapshotUnit } from './MultiplayerTypes'

const LOCAL = 'peer_1'

const loss = (id: string, killerId: string | null = 'peer_2'): GroundDelta =>
  ({ id, hp: 0, destroyed: true, killerId, kind: 'BOMB' })
const damage = (id: string, hp: number): GroundDelta =>
  ({ id, hp, destroyed: false, killerId: null, kind: 'BOMB' })

/** A world that holds only the units named so far. */
function plainWorld() {
  const present = new Set<string>()
  const applied: GroundDelta[] = []
  return {
    present, applied,
    restoreGroundState: (id: string) => present.has(id),
    standingGroundUnit: (id: string) =>
      present.has(id) && !applied.some(c => c.id === id && c.destroyed)
        ? { name: id, team: 'RED' as const } : undefined,
    applyServerGroundState(change: GroundDelta): boolean {
      if (!present.has(change.id)) return false
      applied.push(change)
      return true
    },
  }
}

function liveWorld() {
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  manager.setLocalTeam('BLUE')
  const deaths: Array<Extract<CombatEvent, { kind: 'DESTROYED' }>> = []
  manager.combatEvents.on('DESTROYED', e => { deaths.push(e) })
  return {
    manager, deaths,
    sync: new BattlefieldSync(manager, LOCAL_PLAYER_SOURCE_ID),
    truck(id: string, team: GroundTeam, serverOwned = true) {
      const unit = manager.spawnGroundTarget(URAL, [5000, 0, 0], 0, id)
      unit.team = team
      unit.serverOwned = serverOwned
      return unit
    },
    step: () => manager.update(1 / 60, player),
    dispose() {
      manager.dispose()
      player.dispose()
    },
  }
}

describe('BattlefieldSync', () => {
  it('a change that arrives before the unit is applied when it appears', () => {
    const world = plainWorld()
    const sync = new BattlefieldSync(world, LOCAL_PLAYER_SOURCE_ID)
    const ids = Array.from({ length: 65 }, (_, i) => `u${i}`)
    sync.sync([damage('u0', 10), ...ids.map(id => loss(id, LOCAL)), damage('u1', 20)], LOCAL)
    expect(world.applied).toEqual([])

    for (const id of ids) world.present.add(id)
    sync.sync([], LOCAL)
    sync.sync([], LOCAL)
    // The 65th unknown unit is not kept, and a later, healthier report does not undo a loss.
    expect(world.applied).toEqual(ids.slice(0, 64).map(id => loss(id, LOCAL_PLAYER_SOURCE_ID)))
  })

  it('applying the same change twice does nothing more', () => {
    const world = liveWorld()
    const unit = world.truck('gt:a', 'RED')
    try {
      world.sync.sync([damage('gt:a', 10), damage('gt:a', 10), damage('gt:a', 20)], LOCAL)
      world.step()
      expect(unit.state.hp).toBe(10)
      expect(world.manager.getGroundTargets()).toContain(unit)
      expect(world.manager.getGroundWrecks()).toHaveLength(0)

      world.sync.sync([loss('gt:a'), loss('gt:a')], LOCAL)
      world.step()
      world.sync.sync([loss('gt:a'), damage('gt:a', 10)], LOCAL)
      world.step()
      expect(world.manager.getGroundWrecks()).toHaveLength(1)
      expect(world.deaths).toHaveLength(1)
      expect(world.manager.groundKillCount).toBe(1)
      // A wreck counts as applied, so it takes no room among the units still to appear.
      expect(world.manager.applyServerGroundState(loss('gt:a'))).toBe(true)
    } finally {
      world.dispose()
    }
  })

  it('returns each new loss once, with the unit, its side and the killer', () => {
    const world = liveWorld()
    world.truck('gt:a', 'RED')
    try {
      const lost = (killerId: string) => ({ name: URAL.displayName, team: 'RED', killerId })
      expect(world.sync.sync([damage('gt:a', 10)], LOCAL)).toEqual([])
      // A repeat before the wreck is made, and another after it, say nothing more.
      expect(world.sync.sync([loss('gt:a', LOCAL), loss('gt:a', LOCAL)], LOCAL)).toEqual([lost(LOCAL)])
      expect(world.sync.sync([loss('gt:a')], LOCAL)).toEqual([])
      world.step()
      expect(world.sync.sync([loss('gt:a')], LOCAL)).toEqual([])

      // A unit that appears late is reported when it does.
      expect(world.sync.sync([loss('gt:late')], LOCAL)).toEqual([])
      world.truck('gt:late', 'RED')
      expect(world.sync.sync([], LOCAL)).toEqual([lost('peer_2')])
      expect(world.sync.sync([], LOCAL)).toEqual([])
    } finally {
      world.dispose()
    }
  })

  it('snapshot and delta give the same field in any order', () => {
    const snapshot: GroundSnapshotUnit[] = [['gt:a', 0, true], ['gt:b', 10, false], ['gt:c', 0, true]]
    // The changes that travel with it: a repeat, a later hit, and an older report of a unit since lost.
    const changes = [loss('gt:a'), damage('gt:b', 5), damage('gt:c', 10)]
    type World = ReturnType<typeof liveWorld>
    const spawn = (world: World) => { for (const id of ['gt:a', 'gt:b', 'gt:c']) world.truck(id, 'RED') }
    const orders: Record<string, (world: World) => unknown[]> = {
      'snapshot before the world': world => {
        world.sync.restore(snapshot)
        const early = world.sync.sync(changes, LOCAL)
        spawn(world)
        return [...early, ...world.sync.sync([], LOCAL)]
      },
      'snapshot after the world': world => {
        spawn(world)
        world.sync.restore(snapshot)
        return world.sync.sync([], LOCAL).concat(world.sync.sync(changes, LOCAL))
      },
      'snapshot together with the delta': world => {
        spawn(world)
        world.sync.restore(snapshot)
        return world.sync.sync(changes, LOCAL)
      },
      // Heard before the snapshot, the loss is news, and the field is still the same.
      'delta before the snapshot': world => {
        spawn(world)
        world.sync.sync(changes, LOCAL)
        world.sync.restore(snapshot)
        world.sync.sync([], LOCAL)
        return []
      },
    }
    for (const [order, run] of Object.entries(orders)) {
      const world = liveWorld()
      try {
        expect(run(world), order).toEqual([])
        world.step()
        expect(world.manager.getGroundWrecks().map(w => w.entityId).sort(), order).toEqual(['gt:a', 'gt:c'])
        expect(world.manager.getGroundTargets().map(u => [u.entityId, u.state.hp]), order).toEqual([['gt:b', 5]])
      } finally {
        world.dispose()
      }
    }
  })

  it('losing a unit of one\'s own side is not a kill', () => {
    const world = liveWorld()
    world.truck('gt:theirs', 'BLUE')
    world.truck('gt:mine', 'BLUE')
    world.truck('gt:enemy', 'RED')
    try {
      world.sync.sync([loss('gt:theirs'), loss('gt:mine', LOCAL), loss('gt:enemy', LOCAL)], LOCAL)
      world.step()
      const friendly = Object.fromEntries(world.deaths.map(e => [e.targetId, e.friendlyToLocal]))
      expect(friendly).toEqual({ 'gt:theirs': true, 'gt:mine': true, 'gt:enemy': false })
      expect(world.manager.groundKillCount).toBe(1)
      expect(world.manager.playerGroundKillCount).toBe(1)
    } finally {
      world.dispose()
    }
  })

  it('leaves a solo mission to decide which units are friendly', () => {
    const world = liveWorld()
    const unit = world.truck('gt:solo', 'BLUE', false)
    try {
      unit.applyDamage(unit.state.hp)
      world.step()
      expect(world.deaths.map(e => e.friendlyToLocal)).toEqual([false])
    } finally {
      world.dispose()
    }
  })
})
