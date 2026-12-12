import { describe, expect, it } from 'vitest'
import { MissionTracker, type MissionTickState } from './MissionTracker'
import { DEEP_STRIKE, SCENARIO_CATALOG } from './scenarios'

const BASE: MissionTickState = {
  elapsedSec: 0,
  enemyKills: 0,
  groundKills: 0,
  enemiesRemaining: 0,
  groundRemaining: 0,
  playerEjected: false,
  playerKilled: false,
  startedOnRunway: true,
}

describe('chained missions', () => {
  it('every chained scenario has unique objective ids and flattened objectives', () => {
    for (const s of SCENARIO_CATALOG.filter(sc => sc.phases)) {
      const ids = s.objectives.map(o => o.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(ids).toEqual(s.phases!.flatMap(p => p.objectives.map(o => o.id)))
      for (const o of s.objectives) {
        if (o.type === 'reach_waypoint') expect(o.waypoint).toBeDefined()
      }
    }
  })

  it('advances phase by phase and only wins after the last leg', () => {
    const t = new MissionTracker(DEEP_STRIKE, { enemies: 0, groundTargets: 0 })
    expect(t.currentPhase?.id).toBe('depart')

    // Airborne: phase 1 done, phase 2 waits for its delay.
    let e = t.evaluate({ ...BASE, elapsedSec: 10, hasBeenAirborne: true })
    expect(e.completedObjectiveIds).toContain('lr_takeoff')
    expect(e.phaseToStart).toBeNull()
    expect(e.outcome).toBeNull()
    e = t.evaluate({ ...BASE, elapsedSec: 17, hasBeenAirborne: true })
    expect(e.phaseToStart).toBe(1)
    t.startPhase(1, { enemies: 0, groundTargets: 0 }, { enemyKills: 0, groundKills: 0 })

    // Waypoint objective: far away, then inside the capture radius.
    e = t.evaluate({ ...BASE, elapsedSec: 60, hasBeenAirborne: true, playerPositionNED: [0, 0, -3000] })
    expect(e.completedObjectiveIds).not.toContain('lr_ip')
    e = t.evaluate({ ...BASE, elapsedSec: 200, hasBeenAirborne: true, playerPositionNED: [24000, -4500, -3000] })
    expect(e.completedObjectiveIds).toContain('lr_ip')
    e = t.evaluate({ ...BASE, elapsedSec: 203, hasBeenAirborne: true })
    expect(e.phaseToStart).toBe(2)
    t.startPhase(2, { enemies: 0, groundTargets: 4 }, { enemyKills: 0, groundKills: 0 })

    // Strike: 3 of 4.
    e = t.evaluate({ ...BASE, elapsedSec: 300, hasBeenAirborne: true, groundKills: 2, groundRemaining: 2 })
    expect(e.completedObjectiveIds).not.toContain('lr_depot')
    e = t.evaluate({ ...BASE, elapsedSec: 320, hasBeenAirborne: true, groundKills: 3, groundRemaining: 1 })
    expect(e.completedObjectiveIds).toContain('lr_depot')
  })

  it('a later phase only counts kills scored after it began', () => {
    const t = new MissionTracker(DEEP_STRIKE, { enemies: 0, groundTargets: 0 })
    // Jump to the egress leg with 3 ground kills and 1 stray air kill already on the board.
    t.startPhase(3, { enemies: 2, groundTargets: 0 }, { enemyKills: 1, groundKills: 3 })
    let e = t.evaluate({ ...BASE, elapsedSec: 400, enemyKills: 2, enemiesRemaining: 1 })
    expect(e.completedObjectiveIds).not.toContain('lr_migs')
    e = t.evaluate({ ...BASE, elapsedSec: 420, enemyKills: 3, enemiesRemaining: 0 })
    expect(e.completedObjectiveIds).toContain('lr_migs')
    // Earlier legs are not complete, so this is not a win.
    expect(e.outcome).toBeNull()
  })

  it('completed objectives stay completed', () => {
    const t = new MissionTracker(DEEP_STRIKE, { enemies: 0, groundTargets: 0 })
    t.startPhase(1, { enemies: 0, groundTargets: 0 }, { enemyKills: 0, groundKills: 0 })
    t.evaluate({ ...BASE, elapsedSec: 100, playerPositionNED: [25000, -4000, -3000] })
    const e = t.evaluate({ ...BASE, elapsedSec: 101, playerPositionNED: [0, 0, -3000] })
    expect(e.completedObjectiveIds).toContain('lr_ip')
  })
})
