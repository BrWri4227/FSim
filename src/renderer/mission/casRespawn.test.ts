import { describe, expect, it } from 'vitest'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { casRespawn, RESPAWN_MARGIN_M, type CasRespawnInput } from './casRespawn'
import { bearingDeg, distanceM, type MapPoint } from './cas/Brief'
import type { CasMission, CasRosterUnit, CasTask } from './cas/CasCatalog'
import { DEPOT_RIDGE, OPEN_FIELD, TIMBER_EDGE } from './scenarios'

const MISSIONS = [OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE].map(s => s.cas!)
const SLOTS = Array.from({ length: 16 }, (_, slot) => slot)
const A10_SPEED_MS = 170

const respawn = (mission: CasMission, index: number, slot: number, part: Partial<CasRespawnInput> = {}) => casRespawn({
  task: mission.tasks[index]!, earlierTasks: mission.tasks.slice(0, index), slot,
  airStart: mission.starts.air, specSpeedMS: A10_SPEED_MS, ...part,
})
const TASKS = MISSIONS.flatMap(mission => mission.tasks.map((task, index) => ({ mission, task, index })))
const at = ([north, east]: readonly number[]): MapPoint => ({ north: north!, east: east! })
const reachM = ({ targetId }: CasRosterUnit) => {
  const { samEngagementRangeM, aaa } = GROUND_TARGET_SPECS[targetId]!
  return Math.max(samEngagementRangeM ?? 0, aaa?.maxEngageRangeM ?? 0)
}

/** Open Field's tasking on a plain map: the IP at the origin, the target north, one defence this far north. */
function plainTask(defenceNorth: number | null): CasTask {
  const task = OPEN_FIELD.cas!.tasks[0]!
  const gun = task.roster.find(u => reachM(u) > 0)!
  return {
    ...task,
    brief: { ...task.brief, ip: { name: 'Zero', north: 0, east: 0 }, target: { ...task.brief.target, north: 8000, east: 0 } },
    roster: defenceNorth === null ? [] : [{ ...gun, positionNED: [defenceNorth, 0, 0] }],
  }
}
const GUN_REACH_M = reachM(OPEN_FIELD.cas!.tasks[0]!.roster.find(u => reachM(u) > 0)!)

describe('where a CAS pilot comes back', () => {
  it('every CAS respawn point is out of reach of every air defence', () => {
    expect(TASKS).toHaveLength(4)
    for (const { mission, task, index } of TASKS) {
      const points = SLOTS.map(slot => at(respawn(mission, index, slot).positionNED))
      const defences = mission.tasks.slice(0, index + 1).flatMap(t => t.roster).filter(u => reachM(u) > 0)
      expect(defences.length).toBeGreaterThan(0)
      points.forEach((point, slot) => {
        for (const unit of defences) {
          expect(distanceM(point, at(unit.positionNED)), `${task.id} ${slot} ${unit.targetId}`)
            .toBeGreaterThanOrEqual(reachM(unit) + 2000)
        }
        expect(distanceM(point, task.brief.ip), `${task.id} ${slot}`).toBeLessThanOrEqual(slot < 4 ? 4500 : 7000)
        for (const other of points.slice(0, slot)) expect(distanceM(point, other)).toBeGreaterThanOrEqual(800 - 1e-6)
      })
    }
  })

  it('two kilometres beyond the firing range is allowed and one metre less is not', () => {
    const edge = GUN_REACH_M + RESPAWN_MARGIN_M
    expect(RESPAWN_MARGIN_M).toBe(2000)
    const north = (defenceNorth: number) => {
      const [n, e] = casRespawn({
        task: plainTask(defenceNorth), earlierTasks: [], slot: 0, airStart: OPEN_FIELD.cas!.starts.air, specSpeedMS: 170,
      }).positionNED
      expect(e).toBeCloseTo(0, 6)
      return n
    }
    expect(north(edge)).toBeCloseTo(0, 6)
    expect(north(edge - 1)).toBeCloseTo(-100, 6)
  })

  it('with no air defence in reach the point is the IP itself, spread by slot', () => {
    const task = plainTask(null)
    const points = [0, 1, 2].map(slot => respawn(OPEN_FIELD.cas!, 0, slot, { task }).positionNED)
    expect(points.map(([n, e]) => [Math.round(n) + 0, Math.round(e) + 0])).toEqual([[0, 0], [0, 800], [0, -800]])
  })

  it('the defences of earlier taskings count as well', () => {
    const task = plainTask(null)
    const [north] = respawn(OPEN_FIELD.cas!, 0, 0, { task, earlierTasks: [plainTask(GUN_REACH_M)] }).positionNED
    expect(north).toBeCloseTo(-2000, 6)
  })

  it('a respawned pilot faces the target near the IP', () => {
    for (const { mission, task, index } of TASKS) {
      const [n0, e0, d0] = mission.starts.air.positionNED!
      const startAglM = -d0 - getTerrainHeightAtNED([n0, e0, 0])
      for (const slot of SLOTS) {
        const { positionNED, velocityNED, attitudeQuat } = respawn(mission, index, slot)
        const course = (Math.atan2(velocityNED[1], velocityNED[0]) * 180 / Math.PI + 360) % 360
        expect(course).toBeCloseTo(bearingDeg(at(positionNED), task.brief.target), 6)
        expect(2 * Math.atan2(attitudeQuat[3], attitudeQuat[0]) * 180 / Math.PI).toBeCloseTo(course > 180 ? course - 360 : course, 6)
        expect([attitudeQuat[1], attitudeQuat[2], velocityNED[2]]).toEqual([0, 0, 0])
        expect(Math.hypot(...velocityNED)).toBeCloseTo(150, 6)
        const aglM = -positionNED[2] - getTerrainHeightAtNED(positionNED)
        expect(aglM).toBeGreaterThanOrEqual(startAglM + slot * 100 - 1e-6)
        expect(-positionNED[2]).toBeGreaterThanOrEqual(-d0 + slot * 100 - 1e-6)
        // Hands off, he clears the ground all the way in.
        for (let ahead = 0; ahead < distanceM(at(positionNED), task.brief.target); ahead += 100) {
          const rad = course * Math.PI / 180
          const ground = getTerrainHeightAtNED([positionNED[0] + Math.cos(rad) * ahead, positionNED[1] + Math.sin(rad) * ahead, 0])
          expect(-positionNED[2] - ground, `${task.id} ${slot} ${ahead}`).toBeGreaterThan(300)
        }
      }
    }
    expect(Math.hypot(...respawn(DEPOT_RIDGE.cas!, 0, 0, { specSpeedMS: 120 }).velocityNED)).toBeCloseTo(120, 6)
  })
})
