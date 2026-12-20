/**
 * Phase 7 battlefield through the session objects:
 * - a destroyed ground unit leaves a burning wreck where it died, publishes one
 *   DESTROYED, and stops being an entity (GRND-03);
 * - scenario data places units with team, heading and group, including a
 *   layered SAM + AAA + MANPADS cluster (GRND-01, GRND-07).
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { GROUND_TARGET_SPECS, T90 } from '../data/groundTargets/catalog'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import { getTrailFields } from '../scene/TrailSmoke'
import { layeredDefence, column } from '../mission/airDefenceTemplates'
import { VALLEY_SHIELD } from '../mission/scenarios'
import { spawnPhase, spawnScenario } from '../mission/ScenarioSpawner'
import { groundUnitId } from './groundIds'

function session() {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  player.state.positionNED = [0, 0, -3000]
  const em = new EntityManager(scene, player)
  const bus = new CombatEventBus(() => 0)
  em.setCombatEventBus(bus)
  const events: CombatEvent[] = []
  bus.onAny(e => { events.push(e) })
  return { scene, player, em, events }
}

describe('ground wrecks (GRND-03)', () => {
  it('a destroyed unit becomes a burning, smoking wreck and is no longer an entity', () => {
    const { scene, player, em, events } = session()
    const tank = em.spawnGroundTarget(T90, [20_000, 0, 0], 90, 'tank_1')
    const mesh = tank.mesh
    tank.applyDamage(1000, 'AGM')
    em.update(1 / 60, player)

    expect(em.getGroundTargets()).toHaveLength(0)
    expect(events.filter(e => e.kind === 'DESTROYED')).toHaveLength(1)
    const wrecks = em.getGroundWrecks()
    expect(wrecks).toHaveLength(1)
    expect(wrecks[0]).toMatchObject({ entityId: 'tank_1', displayName: T90.displayName })
    expect(mesh.parent).toBe(scene)
    expect(mesh.visible).toBe(true)

    const f = getTrailFields(scene)
    const smokeBefore = f.smoke.liveCount
    const fireBefore = f.fire.liveCount
    for (let i = 0; i < 60; i++) em.update(1 / 60, player)
    expect(f.smoke.liveCount).toBeGreaterThan(smokeBefore)
    expect(f.fire.liveCount).toBeGreaterThan(fireBefore)
    // Still one DESTROYED: a wreck is never killed twice.
    expect(events.filter(e => e.kind === 'DESTROYED')).toHaveLength(1)

    em.dispose()
    expect(mesh.parent).toBeNull()
  })
})

describe('scenario placement (GRND-01, GRND-07)', () => {
  it('a layered defence has a radar SAM, radar and optical AAA and MANPADS, all in one group', () => {
    const units = layeredDefence({ forward: 10_000, right: 0 }, { group: 'g1' })
    const ids = units.map(u => u.targetId)
    expect(ids).toContain('sa8')
    expect(ids).toContain('zsu234')
    expect(ids).toContain('zu232')
    expect(ids).toContain('manpads')
    expect(new Set(units.map(u => u.group))).toEqual(new Set(['g1']))
    for (const u of units) expect(GROUND_TARGET_SPECS[u.targetId]).toBeDefined()
    // AAA inside the SAM's minimum range, MANPADS out on the approaches.
    const d = (u: typeof units[number]) => Math.hypot(u.offsetM.forward - 10_000, u.offsetM.right)
    const sam = GROUND_TARGET_SPECS.sa8!
    for (const u of units.filter(u => u.targetId === 'zsu234')) expect(d(u)).toBeLessThan(sam.samMinRangeM!)
    for (const u of units.filter(u => u.targetId === 'manpads')) expect(d(u)).toBeGreaterThan(1000)
  })

  it('a column puts its vehicles in a line along its heading', () => {
    const c = column({ forward: 0, right: 0 }, 90, ['t90', 'bmp2', 'ural'], 'c', 50)
    expect(c.map(u => u.offsetM.right)).toEqual([0, -50, -100])
    expect(c.every(u => u.headingDeg === 90 && u.group === 'c')).toBe(true)
  })

  it('Valley Shield spawns its battlefield with team, heading, group and stable ids', () => {
    const { player, em } = session()
    spawnScenario(VALLEY_SHIELD, em, player)
    const attack = VALLEY_SHIELD.phases!.find(p => p.id === 'attack')!
    spawnPhase(attack, em, player, VALLEY_SHIELD.id)
    const units = em.getGroundTargets()
    expect(units).toHaveLength(attack.groundTargets!.length)
    expect(units.map(u => u.entityId)).toEqual(attack.groundTargets!.map((_, i) => groundUnitId(VALLEY_SHIELD.id, 'attack', i)))
    expect(units.every(u => u.team === 'RED')).toBe(true)
    const groups = new Set(units.map(u => u.groupId))
    expect(groups).toEqual(new Set(['column', 'supply', 'shield_south', 'shield_east']))
    const cats = new Set(units.map(u => u.spec.category))
    for (const c of ['ARMOR', 'SOFT_VEHICLE', 'AAA', 'SAM_SITE']) expect(cats.has(c as never)).toBe(true)
    em.dispose()
  })
})
