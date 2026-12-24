import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import manifest from '../../audio/radioManifest.json'
import { F16C } from '../../data/aircraft/f16c'
import { EntityManager } from '../../entities/EntityManager'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { applyPlayerSpawn, spawnScenario } from '../ScenarioSpawner'
import { CAS_BRIEF_DEV } from '../scenarios'
import {
  DEV_TASKING, bearingDeg, briefLines, briefRestrictions, mapGrid, restrictedBearings, type CasBrief,
} from './Brief'
import { altitudeOutside } from './attackRules'
import { DEPOT_RIDGE_CAS, OPEN_FIELD_CAS } from './CasCatalog'

const ROOT = resolve(__dirname, '../../../..')
type CatalogClip = { id: string; speaker: string; phrase: string; spoken: string }
/** The clips the generator is given: the shared catalog and the CAS missions'. */
const catalog = {
  clips: ['catalog.json', 'cas11.json'].flatMap((file): CatalogClip[] =>
    JSON.parse(readFileSync(resolve(ROOT, 'tools/tts', file), 'utf8')).clips),
}

/** Every authored tasking. A new one belongs here so its clips are checked. */
const TASKINGS: CasBrief[] = [DEV_TASKING, OPEN_FIELD_CAS.tasks[0]!.brief, DEPOT_RIDGE_CAS.tasks[0]!.brief]

describe('the nine lines', () => {
  it('reads the development tasking in 9-line order', () => {
    expect(briefLines(DEV_TASKING).map(line => [line.number, line.label, line.text])).toEqual([
      [1, 'IP', 'Axe 21: Line 1. IP Copper'],
      [2, 'Heading', 'Axe 21: Line 2. Heading 336, offset right'],
      [3, 'Distance', 'Axe 21: Line 3. Distance 6.2 miles'],
      [4, 'Elevation', 'Axe 21: Line 4. Elevation 430 feet'],
      [5, 'Description', 'Axe 21: Line 5. Target is 4 trucks'],
      [6, 'Location', 'Axe 21: Line 6. Grid FS 468 625'],
      [7, 'Mark', 'Axe 21: Line 7. No mark, grid only'],
      [8, 'Friendlies', 'Axe 21: Line 8. Friendlies south west 900 metres'],
      [9, 'Egress', 'Axe 21: Line 9. Egress south east to IP Copper'],
    ])
  })

  it('says numbers the radio way', () => {
    const spoken = briefLines(DEV_TASKING).map(line => line.spoken)
    expect(spoken[1]).toBe('Line two. Heading three three six, offset right.')
    expect(spoken[2]).toBe('Line three. Distance six point two miles.')
    expect(spoken[5]).toBe('Line six. Grid, Foxtrot Sierra, four six eight, six two fife.')
    expect(spoken[7]).toBe('Line eight. Friendlies south west, niner hundred metres.')
    expect(briefLines(DEV_TASKING)[8]!.spoken).toBe('Line niner. Egress south east, to I P Copper.')
  })

  it('follows the authored points, so moving one changes the text', () => {
    const moved = briefLines({ ...DEV_TASKING, target: { ...DEV_TASKING.target, north: 2000, east: 9000 } })
    expect(moved[1]!.value).toBe('090°, offset right')
    expect(moved[2]!.value).toBe('4.0 nm')
    expect(moved[5]!.value).toBe('FS 590 520')
    expect(briefLines({ ...DEV_TASKING, ip: { name: 'Iron', north: 0, east: -3200 } })[1]!.value)
      .toBe('360°, offset right')
  })

  // The voice is generated ahead of time. These fail when the brief changes
  // without new clips, or the catalog changes without regenerating them.
  it.each(TASKINGS.map(t => [t.id, t] as const))('tasking %s has a generated clip saying each line', (_id, tasking) => {
    const lines = briefLines(tasking)
    expect(new Set(lines.map(line => line.clipId)).size).toBe(9)
    for (const line of lines) {
      const wanted = { id: line.clipId, speaker: 'jtac', phrase: line.phrase, spoken: line.spoken }
      expect(catalog.clips.find(clip => clip.id === line.clipId), 'catalog.json or cas11.json').toEqual(wanted)
      const clip = manifest.clips.find(c => c.id === line.clipId)
      expect(clip, `radioManifest.json lacks ${line.clipId}`).toMatchObject(wanted)
      expect(existsSync(resolve(ROOT, 'src/renderer/public/sounds', manifest.directory + clip!.file))).toBe(true)
      expect(line.text).toBe(`${tasking.jtac}: ${line.phrase}`)
    }
    // No clip is left over from an earlier version of the tasking.
    expect(catalog.clips.filter(c => c.id.startsWith(`jtac.brief_${tasking.id}_`))).toHaveLength(9)
  })
})

describe('the map-local convention', () => {
  it('reads a grid easting first, then northing', () => {
    expect(mapGrid({ north: 12500, east: -3200 })).toBe('FS 468 625')
    expect(mapGrid({ north: -3200, east: 12500 })).toBe('FS 625 468')
    expect(mapGrid({ north: 0, east: 0 })).toBe('FS 500 500')
  })

  it('rejects a point outside the square instead of briefing a wrong grid', () => {
    expect(() => mapGrid({ north: 50000, east: 0 })).toThrow()
    expect(() => mapGrid({ north: 0, east: -50001 })).toThrow()
  })

  it('measures bearings clockwise from north', () => {
    const origin = { north: 0, east: 0 }
    expect(bearingDeg(origin, { north: 1, east: 0 })).toBe(0)
    expect(bearingDeg(origin, { north: 0, east: 1 })).toBe(90)
    expect(bearingDeg(origin, { north: 0, east: -1 })).toBe(270)
  })
})

describe('card data that is not spoken', () => {
  // Four digits, the first a 1, the second 1 to 7, the last two 1 to 8.
  it.each(TASKINGS.map(t => [t.id, t] as const))('tasking %s briefs a valid laser code', (_id, tasking) => {
    expect(String(tasking.laserCode)).toMatch(/^1[1-7][1-8][1-8]$/)
  })

  it('keeps the final attack heading open to the briefed ingress and away from friendlies', () => {
    const { from, to } = DEV_TASKING.finalAttackHeadingDeg
    const ingress = bearingDeg(DEV_TASKING.ip, DEV_TASKING.target)
    const clockwise = (deg: number) => (deg - from + 360) % 360
    expect(clockwise(ingress)).toBeLessThanOrEqual(clockwise(to))
    expect(restrictedBearings(DEV_TASKING)).toEqual({ fromDeg: 195, toDeg: 255, radiusM: 1500 })
    expect(briefRestrictions(DEV_TASKING)).toEqual([
      'Final attack heading 300 to 010',
      'No overflight 195 to 255 from target, 1500 m',
    ])
    expect(DEV_TASKING.remarks).toEqual(['No known air defences', 'Trucks are parked'])
  })
})

describe('the development tasking in the world', () => {
  it('parks its trucks and friendlies where the brief says they are', () => {
    const scene = new Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    const manager = new EntityManager(scene, player)
    applyPlayerSpawn(player, CAS_BRIEF_DEV)
    spawnScenario(CAS_BRIEF_DEV, manager, player)

    const units = manager.getGroundTargets()
    const centre = (group: string) => {
      const members = units.filter(u => u.groupId === group)
      const mean = (axis: 0 | 1) => members.reduce((sum, u) => sum + u.state.positionNED[axis], 0) / members.length
      return { count: members.length, teams: new Set(members.map(u => u.team)), north: mean(0), east: mean(1) }
    }
    const targets = centre('brief_target')
    expect(targets.count).toBe(DEV_TASKING.target.count)
    expect(targets.teams).toEqual(new Set(['RED']))
    expect(targets.north).toBeCloseTo(DEV_TASKING.target.north, 3)
    expect(targets.east).toBeCloseTo(DEV_TASKING.target.east, 3)
    const friends = centre('brief_friendly')
    expect(friends.count).toBe(2)
    expect(friends.teams).toEqual(new Set(['BLUE']))
    expect(friends.north).toBeCloseTo(DEV_TASKING.friendlies.north, 3)
    expect(friends.east).toBeCloseTo(DEV_TASKING.friendlies.east, 3)
  })

  it('briefs the elevation of the ground the target stands on', () => {
    const { north, east, elevationFt } = DEV_TASKING.target
    expect(Math.abs(getTerrainHeightAtNED([north, east, 0]) - elevationFt * 0.3048)).toBeLessThan(5)
  })
})

describe('values a future tasking could carry', () => {
  const target = (change: Partial<CasBrief['target']>): CasBrief =>
    ({ ...DEV_TASKING, target: { ...DEV_TASKING.target, ...change } })

  it('speaks a count of ten or more and an elevation below sea level', () => {
    expect(briefLines(target({ count: 12 }))[4]!.spoken).toContain('Target is one two trucks')
    expect(briefLines(target({ elevationFt: -30 }))[3]!.spoken).toContain('Elevation minus three zero feet')
  })

  it('speaks friendlies ten kilometres or more away', () => {
    const { north, east } = DEV_TASKING.target
    const far: CasBrief = { ...DEV_TASKING, friendlies: { ...DEV_TASKING.friendlies, north: north - 12000, east } }
    expect(briefLines(far)[7]!.spoken).toContain('one two thousand metres')
  })

  it('refuses values it has no words for', () => {
    expect(() => briefLines(target({ count: Number.NaN }))).toThrow(/Cannot say/)
    const { north, east } = DEV_TASKING.target
    const onTop: CasBrief = { ...DEV_TASKING, friendlies: { ...DEV_TASKING.friendlies, north, east } }
    expect(() => briefLines(onTop)).toThrow(/Cannot say/)
  })
})

describe('the altitude limits on the card', () => {
  it('the restriction text gives the feet the rule reads', () => {
    const { brief } = DEPOT_RIDGE_CAS.tasks[0]!
    const [, floor, ceiling] = briefRestrictions(brief).join(' ').match(/Altitude (\d+) to (\d+) ft/)!.map(Number)
    expect({ floor, ceiling }).toEqual(brief.altitudeLimitsFt)
    const judged = [floor! - 10, floor!, ceiling!, ceiling! + 10]
      .map(ft => altitudeOutside(ft, brief.altitudeLimitsFt!, 0))
    expect(judged).toEqual(['MIN_ALTITUDE', null, null, 'MAX_ALTITUDE'])
  })
})
