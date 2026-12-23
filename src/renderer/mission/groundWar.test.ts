import { describe, expect, it } from 'vitest'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { airfieldClearance, sampleTerrainHeightM, WATER_LEVEL_M } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import { groundPlacements } from './groundPlacement'
import { GROUND_WAR } from './groundWar'
import { initialSpawn, respawnPose, type MultiplayerSpawnInput } from './multiplayerSpawn'
import { DOGFIGHT, getMultiplayerScenario, MULTIPLAYER_SCENARIOS, SOLO_SCENARIOS } from './scenarios'

const units = groundPlacements(GROUND_WAR)
const teams = ['BLUE', 'RED'] as const

function separation([an, ae]: Vec3, [bn, be]: Vec3): number {
  return Math.hypot(an - bn, ae - be)
}

function slopeDeg(north: number, east: number): number {
  const sampleDistance = 10
  const half = sampleDistance / 2
  const riseNorth = sampleTerrainHeightM(north + half, east) - sampleTerrainHeightM(north - half, east)
  const riseEast = sampleTerrainHeightM(north, east + half) - sampleTerrainHeightM(north, east - half)
  return Math.atan(Math.hypot(riseNorth, riseEast) / sampleDistance) * (180 / Math.PI)
}

describe('Ground War scenario', () => {
  it('lists Ground War for multiplayer and keeps the Dogfight defaults', () => {
    expect(MULTIPLAYER_SCENARIOS).toContain(GROUND_WAR)
    expect(SOLO_SCENARIOS).not.toContain(GROUND_WAR)
    expect(getMultiplayerScenario('ground_war')).toBe(GROUND_WAR)
    expect(getMultiplayerScenario('unknown-scenario')).toBe(DOGFIGHT)
    expect(GROUND_WAR.multiplayer).toBe('versus')
    expect(GROUND_WAR.playerSpawn).toEqual(DOGFIGHT.playerSpawn)
    expect(GROUND_WAR.loseConditions).toEqual(DOGFIGHT.loseConditions)
    expect(DOGFIGHT.groundTargets).toEqual([])
  })

  it('both sides have the same units in mirrored places', () => {
    const blue = units.filter(unit => unit.team === 'BLUE')
    const red = units.filter(unit => unit.team === 'RED')
    const composition = { ural: 4, t90: 4, bmp2: 2, zsu234: 2, zu232: 1, sa8: 1, sa13: 1 }
    expect(new Set(units.map(unit => unit.id)).size).toBe(30)
    for (const force of [blue, red]) {
      expect(force).toHaveLength(15)
      expect(Object.fromEntries(Object.keys(composition).map(type => [type, force.filter(unit => unit.unitType === type).length])))
        .toEqual(composition)
      for (const unit of force) {
        const nearest = Math.min(...force.filter(other => other !== unit).map(other => separation(unit.positionNED, other.positionNED)))
        expect(nearest, unit.id).toBeGreaterThanOrEqual(80)
        expect(nearest, unit.id).toBeLessThanOrEqual(400)
      }
    }
    expect(blue.reduce((sum, unit) => sum + unit.positionNED[0], 0) / blue.length).toBe(-12000)
    expect(blue.reduce((sum, unit) => sum + unit.positionNED[1], 0) / blue.length).toBe(0)
    for (const [index, unit] of blue.entries()) {
      const mirror = red[index]!
      expect(mirror.unitType).toBe(unit.unitType)
      expect(mirror.positionNED[0] + unit.positionNED[0]).toBe(0)
      expect(mirror.positionNED[1] + unit.positionNED[1]).toBe(0)
      expect((mirror.headingDeg - unit.headingDeg + 360) % 360).toBe(180)
    }
  })

  it('no unit stands on the airfield, in water or on a steep slope', () => {
    for (const unit of units) {
      const [north, east, down] = unit.positionNED
      const height = sampleTerrainHeightM(north, east)
      expect(airfieldClearance(north, east), unit.id).toBe(1)
      expect(height, unit.id).toBeGreaterThan(WATER_LEVEL_M)
      expect(-down, unit.id).toBe(height)
      expect(slopeDeg(north, east), unit.id).toBeLessThanOrEqual(15)
    }
  })

  it('no pilot starts inside enemy air defence range', () => {
    for (const team of teams) {
      const input: MultiplayerSpawnInput = {
        kind: 'versus', team, slot: 0,
        scenarioPositionNED: GROUND_WAR.playerSpawn.positionNED!,
        scenarioVelocityNED: GROUND_WAR.playerSpawn.velocityNED!,
      }
      const starts = Array.from({ length: 16 }, (_, slot) => initialSpawn({ ...input, slot }).positionNED)
      const corners = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([back, lateral]) => {
        const random = [back!, lateral!, 0]
        let index = 0
        return respawnPose(input, [], () => random[index++ % random.length]!).positionNED
      })
      for (const unit of units.filter(unit => unit.team !== team)) {
        const spec = GROUND_TARGET_SPECS[unit.unitType]!
        const range = Math.max(spec.samEngagementRangeM ?? 0, spec.aaa?.maxEngageRangeM ?? 0)
        if (range === 0) continue
        for (const position of [...starts, ...corners]) {
          expect(separation(unit.positionNED, position), `${team} spawn against ${unit.id}`).toBeGreaterThan(range)
        }
      }
    }
  })
})
