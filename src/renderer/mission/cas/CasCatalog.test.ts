/**
 * The CAS catalog against the world it spawns: what the 9-line and the map say
 * has to be where the units actually are, from either start.
 */
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Scene } from 'three'
import { A10C } from '../../data/aircraft/a10c'
import { GROUND_TARGET_SPECS } from '../../data/groundTargets/catalog'
import { Forest } from '../../scene/Forest'
import { buildPreset, presetsFor } from '../../data/hardpoints/presets'
import { getAircraftById } from '../../data/aircraft/catalog'
import { A10_POD_ID } from '../../data/weapons/groundStores'
import { BOMB_SPECS } from '../../data/weapons/bombs'
import { createSeededRng } from '../../combat/rng'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { EntityManager } from '../../entities/EntityManager'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { getTerrainHeightAtNED, sampleTerrainHeightM } from '../../scene/TerrainHeight'
import type { ScenarioDescriptor } from '../../types/mission'
import { briefNavigation, drawBriefMap, taskingView } from '../../ui/BriefNavigation'
import { nedToThree } from '../../utils/MathUtils'
import { DEFAULT_LASER_CODE, stepLaserCode } from '../../battlefield/Marks'
import { scenarioRules } from '../../../shared/combat/groundRules'
import { applyPlayerSpawn, spawnPhase, spawnScenario } from '../ScenarioSpawner'
import { casMapItems } from '../../ui/CasBriefingScreen'
import type { InstancedMesh, Mesh } from 'three'
import { Matrix4, Vector3 } from 'three'
import {
  CAS_BRIEF_DEV, MULTIPLAYER_SCENARIOS, OPEN_FIELD, SCENARIO_CATALOG, STRIKE_PACKAGE, getScenarioById,
} from '../scenarios'
import { launchSortie, stubBrowser } from '../../../test/casSession'
import { casStartScenario } from '../../ui/CasBriefingScreen'
import {
  bearingDeg, briefLines, briefRestrictions, mapGrid, restrictedBearings, type CasBrief, type MapPoint,
} from './Brief'
import {
  DEPOT_RIDGE_CAS, DEPOT_RIDGE_DEFINITION, OPEN_FIELD_CAS, OPEN_FIELD_DEFINITION, TIMBER_EDGE_CAS,
  TIMBER_EDGE_DEFINITION, buildCasMission, requestedWeaponsRemark,
  type CasMissionDefinition, type CasTaskDefinition, type CasUnit,
} from './CasCatalog'
import { insideSector, weaponFamily, type WeaponFamily } from './attackRules'
import { BriefSequencer } from './BriefSequencer'
import type { RadioRequest } from '../../audio/RadioVoice'
import manifest from '../../audio/radioManifest.json'

function openField(): ScenarioDescriptor {
  const scenario = getScenarioById('cas_open_field')!
  expect(scenario.cas, 'Open Field carries no catalog mission').toBeDefined()
  return scenario
}

function world(playerSpawn: ScenarioDescriptor['playerSpawn'] = { positionNED: [0, 0, -3000], velocityNED: [150, 0, 0] }) {
  const scene = new Scene()
  const player = new PlayerAircraft(A10C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  applyPlayerSpawn(player, { ...openField(), playerSpawn })
  return { player, manager }
}

/** Open Field spawned as a session spawns it, from one of its two starts. */
function launched(start: 'air' | 'runway') {
  const scenario = openField()
  const made = world(scenario.cas!.starts[start])
  spawnScenario(scenario, made.manager, made.player)
  return made
}

const unit = (over: Partial<CasUnit> = {}): CasUnit => ({
  targetId: 't90', role: 'TARGET', group: 'armour', headingDeg: 90, offsetM: { forward: 14000, right: -1000 }, ...over,
})
const task = (over: Partial<CasTaskDefinition> = {}): CasTaskDefinition => ({ ...OPEN_FIELD_DEFINITION.tasks[0]!, ...over })
const mission = (...tasks: CasTaskDefinition[]): CasMissionDefinition => ({ ...OPEN_FIELD_DEFINITION, tasks })
const units = (...list: CasUnit[]): CasMissionDefinition => mission(task({ units: list }))

const centre = (points: readonly MapPoint[]): MapPoint => ({
  north: points.reduce((sum, p) => sum + p.north, 0) / points.length,
  east: points.reduce((sum, p) => sum + p.east, 0) / points.length,
})

describe('world coordinates and ground identities', () => {
  it('parks two neutral trucks 300 to 600 m from every briefed target on all four tasks', () => {
    const originalRosters: Record<string, string[]> = {
      armour: ['t90', 't90', 'ural', 'zu232'],
      treeline: ['t90', 't90', 'zsu234', 'manpads', 'manpads', 'ural', 'ural'],
      column: ['t90', 'ural', 'ural', 'zu232'],
      depot: ['shelter', 'ural', 'ural', 'ural', 'sa8', 'zsu234', 'zu232', 'ural', 'ural'],
    }
    for (const cas of [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS]) {
      for (const start of Object.values(cas.starts)) {
        for (const [index, task] of cas.tasks.entries()) {
          const { player, manager } = world(start)
          spawnPhase(cas.phases[index]!, manager, player, cas.id)
          const units = manager.getGroundTargets()
          const trucks = units.filter(u => u.role === 'NEUTRAL')
          const targets = units.filter(u => u.role === 'TARGET')
          const friends = units.filter(u => u.role === 'FRIENDLY')
          const threats = units.filter(u => u.role === 'THREAT')
          expect(trucks).toHaveLength(2)
          expect(units.slice(-2)).toEqual(trucks)
          expect(units.slice(0, -2).map(u => u.spec.id)).toEqual(originalRosters[task.id])
          expect(units.slice(0, -2).map(u => u.entityId)).toEqual(
            originalRosters[task.id]!.map((_, i) => `gt:${cas.id}:${task.id}:${i}`),
          )
          expect(targets.map(u => u.entityId)).toEqual(task.targetIds)
          expect(units.map(u => u.entityId)).toEqual(task.roster.map(u => u.id))
          for (const friendly of friends) {
            for (const target of targets) {
              expect(distance(pointOf(friendly.state), pointOf(target.state))).toBeGreaterThanOrEqual(300)
            }
          }
          for (const truck of trucks) {
            expect(truck.spec.id).toBe('ural')
            expect(truck.team).toBe('RED')
            expect(units.filter(u => u.groupId === truck.groupId && u.role !== 'NEUTRAL')).toEqual([])
            for (const friendly of friends) {
              expect(distance(pointOf(truck.state), pointOf(friendly.state))).toBeGreaterThanOrEqual(300)
            }
            for (const threat of threats) {
              expect(distance(pointOf(truck.state), pointOf(threat.state))).toBeGreaterThanOrEqual(200)
            }
            for (const target of targets) {
              const d = distance(pointOf(truck.state), pointOf(target.state))
              expect(d).toBeGreaterThanOrEqual(300)
              expect(d).toBeLessThanOrEqual(600)
              expect(truck.state.velocityNED).toEqual([0, 0, 0])
              const binding = task.brief.finalAttackHeadingDeg
              const initialHeading = binding?.from ?? bearingDeg(task.brief.ip, pointOf(target.state))
              const headingSpan = binding ? (binding.to - binding.from + 360) % 360 : 0
              const truckBearing = bearingDeg(pointOf(target.state), pointOf(truck.state))
              for (let offset = 0; offset <= headingSpan; offset++) {
                const lineDistance = d * Math.abs(Math.sin((truckBearing - initialHeading - offset) * Math.PI / 180))
                expect(lineDistance).toBeGreaterThanOrEqual(200)
              }
            }
          }
        }
      }
    }
  })

  it('a full bomb or cluster pattern on any target leaves both trucks undamaged', () => {
    // Exercise the game's own damage system, with each spec centred on each
    // authored target and a seeded scatter for reproducible fixtures.
    for (const cas of [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS]) {
      for (const [index] of cas.tasks.entries()) {
        const { player, manager } = world(cas.starts.air)
        spawnPhase(cas.phases[index]!, manager, player, cas.id)
        const units = manager.getGroundTargets()
        const trucks = units.filter(u => u.role === 'NEUTRAL')
        const hp = trucks.map(u => u.state.hp)
        player.bombs.setRng(createSeededRng(7))
        for (const target of units.filter(u => u.role === 'TARGET')) {
          for (const spec of Object.values(BOMB_SPECS)) {
            const [north, east, down] = target.state.positionNED
            player.bombs.drop(spec, [north, east, down - 900], [0, 0, 0], [1, 0, 0, 0])
            for (let tick = 0; tick < 600 && player.bombs.outstandingCount > 0; tick++) {
              player.bombs.update(0.05, [...units])
            }
            expect(player.bombs.outstandingCount).toBe(0)
            expect(player.bombs.duds).toBe(0)
            expect(trucks.map(u => u.state.hp)).toEqual(hp)
          }
        }
      }
    }
  })

  it.each(['air', 'runway'] as const)('stands the roster where it is authored from the %s start', start => {
    const { manager } = launched(start)
    const roster = openField().cas!.tasks[0]!.roster
    // Literal places: east of the airbase is positive, and all of these are west of it.
    expect(roster.map(u => [u.id, u.targetId, u.role, u.team, u.group, Math.round(u.positionNED[0]), Math.round(u.positionNED[1])].join(' '))).toEqual([
      'gt:cas_open_field:armour:0 t90 TARGET RED armour 14000 -1000',
      'gt:cas_open_field:armour:1 t90 TARGET RED armour 14000 -1050',
      'gt:cas_open_field:armour:2 ural TARGET RED armour 14000 -1100',
      'gt:cas_open_field:armour:3 zu232 THREAT RED aaa 14480 -1000',
      'gt:cas_open_field:armour:4 ural NEUTRAL RED parked 14000 -600',
      'gt:cas_open_field:armour:5 ural NEUTRAL RED parked 14000 -1500',
    ])
    const spawned = manager.getGroundTargets()
    expect(spawned.map(u => u.entityId)).toEqual(roster.map(u => u.id))
    for (const [index, u] of spawned.entries()) {
      const authored = roster[index]!
      expect([u.spec.id, u.role, u.team, u.groupId]).toEqual([authored.targetId, authored.role, authored.team, authored.group])
      for (const axis of [0, 1, 2] as const) expect(u.state.positionNED[axis]).toBeCloseTo(authored.positionNED[axis], 6)
      const drawn = nedToThree(authored.positionNED as [number, number, number])
      expect(u.mesh.position.x).toBeCloseTo(drawn.x, 6)
      expect(u.mesh.position.z).toBeCloseTo(drawn.z, 6)
    }
  })

  it('puts a positive right offset to the east, whichever way the jet is flying', () => {
    const built = buildCasMission(units(unit({ offsetM: { forward: 13000, right: 700 } })))
    const { player, manager } = world({ positionNED: [2000, -4000, -3000], velocityNED: [0, -150, 0] })
    spawnPhase(built.phases[0]!, manager, player, built.id)
    const [north, east] = manager.getGroundTargets()[0]!.state.positionNED
    expect([north, east]).toEqual([13000, 700])
    expect(built.tasks[0]!.roster[0]!.positionNED.slice(0, 2)).toEqual([13000, 700])
  })

  it('keeps the roster after the units are destroyed, and will not let it be edited', () => {
    const { manager, player } = launched('air')
    const roster = openField().cas!.tasks[0]!.roster
    const before = JSON.stringify(roster)
    for (const u of manager.getGroundTargets()) u.applyDamage(1e9)
    manager.update(1 / 60, player)
    expect(manager.getGroundTargets()).toHaveLength(0)
    expect(JSON.stringify(roster)).toBe(before)
    expect(Object.isFrozen(roster)).toBe(true)
    expect(roster.every(u => Object.isFrozen(u) && Object.isFrozen(u.positionNED))).toBe(true)
  })

  it('leaves units of the other missions without a role', () => {
    const { manager, player } = world()
    spawnScenario(STRIKE_PACKAGE, manager, player)
    expect(manager.getGroundTargets().map(u => u.role)).toEqual(STRIKE_PACKAGE.groundTargets.map(() => null))
  })
})

describe('the 9-line and map against the spawned units', () => {
  it('briefs the count, place and ground height of the target vehicles only', () => {
    const { manager } = launched('runway')
    const brief = openField().brief!
    const targets = manager.getGroundTargets().filter(u => u.role === 'TARGET')
    const at = centre(targets.map(u => ({ north: u.state.positionNED[0], east: u.state.positionNED[1] })))
    expect(brief.target.count).toBe(targets.length)
    expect(brief.target.north).toBeCloseTo(at.north, 0)
    expect(brief.target.east).toBeCloseTo(at.east, 0)
    expect(Math.abs(getTerrainHeightAtNED([at.north, at.east, 0]) - brief.target.elevationFt * 0.3048)).toBeLessThan(5)
    expect(briefLines(brief).map(line => line.value)).toEqual([
      'Granite', '356°, offset right', '4.1 nm', '450 ft', '3 vehicles',
      mapGrid(at), 'Red smoke', 'None nearby', 'South to IP Granite',
    ])
    expect(Math.round(bearingDeg(brief.ip, at))).toBe(356)
  })

  it('briefs friendlies from their own units, bearing from the target', () => {
    const built = buildCasMission(mission(task({
      brief: { ...OPEN_FIELD_DEFINITION.tasks[0]!.brief, friendlyZoneM: 120 },
      units: [
        unit(),
        unit({ targetId: 'ural', role: 'FRIENDLY', team: 'BLUE', offsetM: { forward: 14000, right: -100 } }),
        unit({ targetId: 'bmp2', role: 'NEUTRAL', team: 'BLUE', offsetM: { forward: 14000, right: -3000 } }),
      ],
    })))
    const { brief, targetIds } = built.tasks[0]!
    expect(targetIds).toEqual(['gt:cas_open_field:armour:0'])
    expect(brief.target.count).toBe(1)
    expect(brief.friendlies).toEqual({ north: 14000, east: -100, radiusM: 120 })
    expect(briefLines(brief)[7]!.value).toBe('East 900 m')
    expect(briefRestrictions(brief)).toEqual(['No restrictions'])
  })

  it('draws the tasking the way it lies, with no friendly zone or closed sector', () => {
    const nav = briefNavigation(openField().brief!)
    const view = taskingView(nav, 400, 420)
    const ip = view.toScreen(nav.ip)
    const target = view.toScreen(nav.target)
    // The target is north and a little west of the IP; egress runs back to the IP.
    expect(target.y).toBeLessThan(ip.y)
    expect(target.x).toBeLessThan(ip.x)
    expect(view.toScreen(nav.egress)).toEqual(ip)
    for (const p of [ip, target]) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(400)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(420)
    }
    const labels: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (made, key) => key === 'fillText'
        ? (text: string) => { labels.push(text) }
        : key in made ? made[key as string] : () => {},
    })
    drawBriefMap(ctx as unknown as CanvasRenderingContext2D, view, nav)
    expect(labels).toEqual(expect.arrayContaining(['IP Granite', 'INGRESS', 'EGRESS', `TGT ${nav.grid}`]))
    expect(labels).not.toContain('FRIENDLY')
    expect(labels).not.toContain('NO OVERFLY')
  })
})

describe('what the later screens read', () => {
  it('offers both starts, the weather and the recommended load from the one definition', () => {
    const scenario = openField()
    const cas = scenario.cas!
    expect(scenario.playerSpawn).toEqual(cas.starts.air)
    expect(cas.starts.runway).toEqual({ onRunway: true })
    expect(cas.recommended).toEqual({ aircraftId: 'a10c', preset: 'TANK_KILLER' })
    expect(presetsFor(A10C).map(p => p.id)).toContain(cas.recommended.preset)
    expect([scenario.timeOfDay, scenario.weather]).toEqual([cas.timeOfDay, cas.weather])
    expect(scenario.brief).toBe(cas.tasks[0]!.brief)
    expect(scenario.briefing).toContain(cas.situation)
    expect(scenario.briefing).toContain(cas.threats)
  })

  it('adds no card for the development tasking, and offers the CAS cards in the lobby', () => {
    expect(SCENARIO_CATALOG).not.toContain(CAS_BRIEF_DEV)
    expect(SCENARIO_CATALOG.filter(s => s.cas || s.brief).map(s => s.id)).toEqual(
      ['cas_open_field', 'cas_timber_edge', 'cas_depot_ridge'])
    expect(MULTIPLAYER_SCENARIOS.filter(s => s.cas).map(s => s.name)).toEqual(['Open Field', 'Timber Edge', 'Depot Ridge'])
    expect(MULTIPLAYER_SCENARIOS).not.toContain(CAS_BRIEF_DEV)
  })
})

describe('the server\'s copy', () => {
  it('the shared CAS task list matches the mission catalog', () => {
    for (const { id, cas } of SCENARIO_CATALOG.filter(s => s.cas)) {
      expect(scenarioRules(id).casTasks).toEqual(cas!.tasks.map(({ id, brief }) => ({
        id, mark: brief.mark === 'laser' || brief.mark === 'none' ? brief.mark : 'smoke',
      })))
    }
  })
})

describe('friendly vehicles', () => {
  const panels = (u: { mesh: import('three').Group }) =>
    u.mesh.children.filter(c => c.name === 'recognition-panel') as Mesh[]

  function depot() {
    const scenario = getScenarioById('cas_depot_ridge')!
    const made = world(scenario.cas!.starts.air)
    spawnScenario(scenario, made.manager, made.player)
    return made.manager.getGroundTargets()
  }

  it('wear their own recognition panels, which no enemy truck of the same model does', () => {
    const units = depot()
    const friends = units.filter(u => u.role === 'FRIENDLY')
    const enemies = units.filter(u => u.spec.id === 'ural' && u.role === 'TARGET')
    expect([friends.length, enemies.length]).toEqual([2, 3])
    for (const enemy of enemies) expect(panels(enemy)).toEqual([])
    for (const friend of friends) {
      expect(panels(friend).length).toBeGreaterThanOrEqual(3)
      // The truck itself is the same model; the panels are added to it.
      expect(friend.mesh.children.length - panels(friend).length).toBe(enemies[0]!.mesh.children.length)
      for (const panel of panels(friend)) expect(panel.visible).toBe(true)
    }
    const owned = units.flatMap(u => u.mesh.children.flatMap(c => {
      const mesh = c as Mesh
      return mesh.isMesh ? [mesh.geometry, mesh.material] : []
    }))
    const sharedAcross = panels(friends[0]!).filter(panel =>
      owned.filter(o => o === panel.geometry).length > 1)
    expect(sharedAcross).toEqual([])
    expect(panels(friends[0]!)[0]!.material).not.toBe(panels(friends[1]!)[0]!.material)
  })

  it('dispose of their panels with the truck', () => {
    const friend = depot().find(u => u.role === 'FRIENDLY')!
    let disposed = 0
    for (const panel of panels(friend)) {
      panel.geometry.addEventListener('dispose', () => { disposed++ })
    }
    const count = panels(friend).length
    friend.dispose()
    expect(disposed).toBe(count)
    expect(count).toBeGreaterThan(0)
  })

  it('stand inside the zone the map draws, clear of the depot', () => {
    const task = DEPOT_RIDGE_CAS.tasks[0]!
    const zone = casMapItems(task).find(item => item.layer === 'friendly')!
    expect(zone).toBeDefined()
    expect(briefNavigation(task.brief).friendlies).toMatchObject({ north: zone.north, east: zone.east })
    for (const u of depot().filter(u => u.role === 'FRIENDLY')) {
      const [north, east] = u.state.positionNED
      expect(Math.hypot(north - zone.north, east - zone.east)).toBeLessThan(zone.radiusM!)
      // Well outside the reach of a bomb that is on the depot.
      expect(Math.hypot(north - task.brief.target.north, east - task.brief.target.east)).toBeGreaterThan(400)
    }
  })

  it('are not on Open Field, on the roster or the map', () => {
    const task = openField().cas!.tasks[0]!
    expect(task.roster.filter(u => u.team === 'BLUE')).toEqual([])
    expect(casMapItems(task).map(i => i.layer)).toEqual(['ip', 'target'])
  })
})

describe('the depot restrictions', () => {
  const brief = DEPOT_RIDGE_CAS.tasks[0]!.brief
  const M_PER_FT = 0.3048

  it('are listed for the card', () => {
    expect(briefRestrictions(brief)).toEqual([
      'No overflight 060 to 120 from target, 1500 m', 'Altitude 6000 to 15000 ft',
      'Egress heading 240 to 300, advisory only',
    ])
  })

  it('Depot Ridge has a restricted sector, and every task with one gives the rule what the map draws', () => {
    expect(brief.restrictedSector).toEqual({ halfAngleDeg: 30, radiusM: 1500 })
    const closed = [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS].flatMap(cas => cas.tasks)
      .filter(task => task.brief.restrictedSector)
    expect(closed.length).toBeGreaterThan(0)
    for (const { brief: tasked } of closed) {
      const drawn = briefNavigation(tasked).restricted!
      const judged = restrictedBearings(tasked)!
      expect(drawn).toEqual(judged)
      const at = (bearing: number, rangeM: number): [number, number, number] => [
        tasked.target.north + rangeM * Math.cos(bearing * Math.PI / 180),
        tasked.target.east + rangeM * Math.sin(bearing * Math.PI / 180), 0,
      ]
      const inside = (bearing: number, rangeM = drawn.radiusM - 1) =>
        insideSector(at(bearing, rangeM), tasked.target, judged)
      expect([inside(drawn.fromDeg + 0.1), inside(drawn.toDeg - 0.1)]).toEqual([true, true])
      expect([inside(drawn.fromDeg - 0.1), inside(drawn.toDeg + 0.1)]).toEqual([false, false])
      expect(inside(drawn.fromDeg + 0.1, drawn.radiusM + 1)).toBe(false)
      // The friendlies it is drawn round are in it, and the way out is not.
      expect(insideSector([tasked.friendlies!.north, tasked.friendlies!.east, 0], tasked.target, judged)).toBe(true)
      expect(inside(bearingDeg(tasked.target, tasked.egress))).toBe(false)
    }
  })

  it('the altitude limits on the card and the task agree', () => {
    const authored = DEPOT_RIDGE_DEFINITION.tasks[0]!.brief.altitudeLimitsFt!
    expect(brief.altitudeLimitsFt).toEqual(authored)
    expect(briefNavigation(brief).altitudeLimitsFt).toEqual(authored)
    expect(briefRestrictions(brief)).toContain(`Altitude ${authored.floor} to ${authored.ceiling} ft`)
    const others = [...OPEN_FIELD_CAS.tasks, ...TIMBER_EDGE_CAS.tasks]
    expect(others.map(task => task.brief.altitudeLimitsFt)).toEqual(others.map(() => undefined))
  })

  it('clear the terrain from the air start through the target and out', () => {
    const { floor, ceiling } = brief.altitudeLimitsFt!
    const [north, east, down] = DEPOT_RIDGE_CAS.starts.air.positionNED!
    const route: MapPoint[] = [{ north, east }, brief.ip, brief.target, brief.egress]
    let highestM = 0
    for (let leg = 1; leg < route.length; leg++) {
      const from = route[leg - 1]!, to = route[leg]!
      for (let t = 0; t <= 1; t += 0.01) {
        highestM = Math.max(highestM, getTerrainHeightAtNED(
          [from.north + (to.north - from.north) * t, from.east + (to.east - from.east) * t, 0]))
      }
    }
    expect(floor * M_PER_FT - highestM).toBeGreaterThan(1000)
    expect(-down).toBeGreaterThan(floor * M_PER_FT)
    expect(-down).toBeLessThan(ceiling * M_PER_FT)
  })

  it('send the pilot out inside the egress headings, away from the friendlies', () => {
    const { from, to } = brief.egressHeadingDeg!
    const inside = (deg: number) => deg >= from && deg <= to
    expect(inside(bearingDeg(brief.target, brief.egress))).toBe(true)
    expect(inside(bearingDeg(brief.target, brief.friendlies!))).toBe(false)
  })

  it('are drawn on the map with the friendly zone', () => {
    const nav = briefNavigation(brief)
    const labels: string[] = []
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (made, key) => key === 'fillText'
        ? (text: string) => { labels.push(text) }
        : key in made ? made[key] : () => {},
    })
    drawBriefMap(ctx as unknown as CanvasRenderingContext2D, taskingView(nav, 400, 420), nav)
    expect(labels).toEqual(expect.arrayContaining(['FRIENDLY', 'NO OVERFLY', 'ALT 6000-15000 FT', 'EGRESS 240-300', 'Cobalt']))
  })

  it('keep the map labels on the canvas and off one another', () => {
    const nav = briefNavigation(brief)
    const view = taskingView(nav, 400, 420)
    const boxes: { text: string; left: number; right: number; y: number }[] = []
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (made, key) => key === 'fillText'
        ? (text: string, x: number, y: number) => {
            // 11 px bold monospace.
            const width = text.length * 6.6
            const left = x - (made.textAlign === 'right' ? width : made.textAlign === 'center' ? width / 2 : 0)
            boxes.push({ text, left, right: left + width, y })
          }
        : key in made ? made[key] : () => {},
    })
    drawBriefMap(ctx as unknown as CanvasRenderingContext2D, view, nav)
    expect(boxes.filter(b => b.left < 0 || b.right > view.width)).toEqual([])
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1)
      .filter(b => Math.abs(a.y - b.y) < 11 && a.left < b.right && b.left < a.right)
      .map(b => `${a.text} over ${b.text}`))).toEqual([])
  })

  it.each<[string, Partial<CasTaskDefinition['brief']>, RegExp]>([
    ['a floor above the ceiling', { altitudeLimitsFt: { floor: 9000, ceiling: 8000 } }, /altitude/i],
    ['a ceiling without end', { altitudeLimitsFt: { floor: 9000, ceiling: Infinity } }, /altitude/i],
    ['an egress heading that is not a number', { egressHeadingDeg: { from: Number.NaN, to: 300 } }, /finite/i],
    ['a sector with no width', { restrictedSector: { halfAngleDeg: 0, radiusM: 1500 } }, /sector/i],
    ['a sector with no reach', { restrictedSector: { halfAngleDeg: 30, radiusM: Number.NaN } }, /sector/i],
  ])('refuses %s', (_name, over, reason) => {
    const first = DEPOT_RIDGE_DEFINITION.tasks[0]!
    const definition = { ...DEPOT_RIDGE_DEFINITION, tasks: [{ ...first, brief: { ...first.brief, ...over } }] }
    expect(() => buildCasMission(definition)).toThrow(reason)
  })
})

describe('authoring faults stop the mission being built', () => {
  it('gives each task its own objective and unit ids', () => {
    const built = buildCasMission(mission(task(), task({ id: 'second' })))
    const objectives = built.phases.flatMap(p => p.objectives)
    expect(objectives.map(o => o.id)).toEqual(['cas_open_field_armour', 'cas_open_field_second'])
    const ids = built.tasks.flatMap(t => t.roster.map(u => u.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(objectives[1]!.targetIds).toEqual(built.tasks[1]!.targetIds)
  })

  it.each<[string, CasMissionDefinition, RegExp]>([
    ['an unknown unit', units(unit(), unit({ targetId: 'tank' })), /unknown unit/i],
    ['a name that only an object has', units(unit(), unit({ targetId: 'toString' })), /unknown unit/i],
    ['two tasks under one id', mission(task(), task()), /duplicate task/i],
    ['an id that cannot be part of a unit id', mission(task({ id: 'a:b' })), /colon/i],
    ['an unknown role', units(unit(), unit({ role: 'BOSS' as CasUnit['role'] })), /role/i],
    ['a target on the friendly side', units(unit({ team: 'BLUE' })), /team/i],
    ['a friendly on the enemy side', units(unit(), unit({ role: 'FRIENDLY' })), /team/i],
    ['a position that is not a number', units(unit(), unit({ offsetM: { forward: Number.NaN, right: 0 } })), /finite/i],
    ['a heading without end', units(unit({ headingDeg: Infinity })), /finite/i],
    ['an IP that is nowhere', mission(task({ brief: { ...OPEN_FIELD_DEFINITION.tasks[0]!.brief, ip: { name: 'Granite', north: Infinity, east: 0 } } })), /finite/i],
    ['friendlies with no zone', units(unit(), unit({ role: 'FRIENDLY', team: 'BLUE' })), /zone/i],
    ['threats and no targets', units(unit({ role: 'THREAT' })), /no targets/i],
    ['no units', units(), /no targets/i],
    ['no tasks', mission(), /no tasks/i],
  ])('refuses %s', (_name, definition, reason) => {
    expect(() => buildCasMission(definition)).toThrow(reason)
  })
})

/** Where the game's own tree scatter stands its trees, seen from `backM` south of `at`. */
function treesAround(at: MapPoint, radiusM: number, backM: number): MapPoint[] {
  const scene = new Scene()
  const eye = new Vector3(at.east, sampleTerrainHeightM(at.north, at.east) + 300, -(at.north - backM))
  const forest = new Forest(scene, { radiusM, shadows: false, detailM: radiusM }, eye)
  const trees: MapPoint[] = []
  const matrix = new Matrix4()
  const place = new Vector3()
  scene.traverse(object => {
    const mesh = object as InstancedMesh
    if (!mesh.isInstancedMesh) return
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      place.setFromMatrixPosition(matrix)
      const tree = { north: -place.z, east: place.x }
      if (Math.abs(tree.north - at.north) < 600 && Math.abs(tree.east - at.east) < 600) trees.push(tree)
    }
  })
  forest.dispose()
  return trees
}

const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.north - b.north, a.east - b.east)
const pointOf = (u: { positionNED: Readonly<[number, number, number]> | readonly number[] }): MapPoint =>
  ({ north: u.positionNED[0]!, east: u.positionNED[1]! })

describe('Timber Edge', () => {
  const task = () => TIMBER_EDGE_CAS.tasks[0]!
  const of = (role: string) => task().roster.filter(u => u.role === role)

  it('is the second CAS card, by day under scattered cloud with the Mixed CAS load', () => {
    const scenario = getScenarioById('cas_timber_edge')!
    expect(scenario.name).toBe('Timber Edge')
    expect([scenario.timeOfDay, scenario.weather]).toEqual(['DAY', 'SCATTERED'])
    expect(scenario.cas!.recommended).toEqual({ aircraftId: 'a10c', preset: 'MIXED_CAS' })
    expect(scenario.loseConditions).toContain('fratricide')
    expect(SCENARIO_CATALOG.indexOf(scenario)).toBe(SCENARIO_CATALOG.indexOf(openField()) + 1)
  })

  it('has two tanks to destroy, missiles and AAA to avoid, no missile vehicle and two friendly trucks', () => {
    expect(of('TARGET').map(u => u.targetId)).toEqual(['t90', 't90'])
    const threats = of('THREAT').map(u => GROUND_TARGET_SPECS[u.targetId]!)
    expect(threats.filter(s => s.id === 'manpads').length).toBeGreaterThan(0)
    expect(threats.filter(s => s.category === 'AAA').length).toBeGreaterThan(0)
    expect(threats.filter(s => s.category === 'SAM_SITE')).toEqual([])
    const friends = of('FRIENDLY')
    expect(friends.map(u => [u.targetId, u.team])).toEqual([['ural', 'BLUE'], ['ural', 'BLUE']])
    const zone = task().brief.friendlies!
    for (const friend of friends) expect(distance(pointOf(friend), zone)).toBeLessThan(zone.radiusM)
    expect(briefLines(task().brief)[7]!.value).toBe('West 700 m')
  })

  it('briefs a laser on a valid code that is not the pod default', () => {
    const { brief } = task()
    expect(brief.mark).toBe('laser')
    expect(brief.laserCode).not.toBe(DEFAULT_LASER_CODE)
    // Every digit can be reached on the pod keys.
    let code = DEFAULT_LASER_CODE
    for (const digit of [2, 3, 4] as const) {
      for (let i = 0; i < 8 && String(code)[digit - 1] !== String(brief.laserCode)[digit - 1]; i++) {
        code = stepLaserCode(code, digit)
      }
    }
    expect(code).toBe(brief.laserCode)
    const line = briefLines(brief)[6]!
    expect(line.value).toBe(`Laser, code ${brief.laserCode}`)
    expect(line.phrase).toBe(`Line 7. Mark is laser, code ${brief.laserCode}`)
    expect(line.spoken).toBe('Line seven. Mark is laser, code one fife six four.')
  })

  it('allows an attack heading that takes in the run from the IP and keeps off the friendlies', () => {
    const { brief } = task()
    const { from, to } = brief.finalAttackHeadingDeg!
    const inside = (deg: number) => ((deg - from + 360) % 360) <= ((to - from + 360) % 360)
    expect(inside(bearingDeg(brief.ip, brief.target))).toBe(true)
    expect(inside(bearingDeg(brief.target, brief.friendlies!))).toBe(false)
    expect(inside((bearingDeg(brief.target, brief.friendlies!) + 180) % 360)).toBe(false)
    expect(briefRestrictions(brief)).toEqual(['Final attack heading 330 to 030'])
  })

  it('draws the heading sector on the map, with every label on the canvas and clear of the others', () => {
    const nav = briefNavigation(task().brief)
    expect(nav.finalAttackHeadingDeg).toEqual(task().brief.finalAttackHeadingDeg)
    const view = taskingView(nav, 400, 420)
    const boxes: { text: string; left: number; right: number; y: number }[] = []
    const arcs: number[][] = []
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (made, key) => key === 'fillText'
        ? (text: string, x: number, y: number) => {
            const width = text.length * 6.6
            const left = x - (made.textAlign === 'right' ? width : made.textAlign === 'center' ? width / 2 : 0)
            boxes.push({ text, left, right: left + width, y })
          }
        : key === 'arc'
          ? (...args: number[]) => { arcs.push(args) }
          : key in made ? made[key] : () => {},
    })
    drawBriefMap(ctx as unknown as CanvasRenderingContext2D, view, nav)
    expect(boxes.map(b => b.text)).toContain('ATTACK HDG 330-030')
    // The wedge lies on the side the run comes from: bearings 150 to 210 from the target.
    const target = view.toScreen(nav.target)
    const canvasAngle = (bearing: number) => ((bearing - 90) * Math.PI) / 180
    const wedge = arcs.find(a => a[0] === target.x && a[1] === target.y &&
      Math.abs(a[3]! - canvasAngle(150)) < 1e-6 && Math.abs(a[4]! - canvasAngle(210)) < 1e-6)
    expect(wedge).toBeDefined()
    expect(boxes.filter(b => b.left < 0 || b.right > view.width)).toEqual([])
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1)
      .filter(b => Math.abs(a.y - b.y) < 11 && a.left < b.right && b.left < a.right)
      .map(b => `${a.text} over ${b.text}`))).toEqual([])
  })

  it.each([
    ['high detail, overhead', 6000, 0],
    ['low detail, from the run in', 2500, 2000],
  ])('stands the tanks on the edge of the trees at %s', (_name, radiusM, backM) => {
    const tanks = of('TARGET').map(pointOf)
    const trees = treesAround(task().brief.target, radiusM, backM)
    for (const tank of tanks) {
      const strip = trees.filter(t => Math.abs(t.east - tank.east) <= 60)
      const behind = strip.filter(t => t.north - tank.north > 10 && t.north - tank.north <= 150)
      const before = strip.filter(t => tank.north - t.north > 10 && tank.north - t.north <= 500)
      expect(behind.length).toBeGreaterThanOrEqual(8)
      expect(before.length).toBeLessThanOrEqual(5)
      // No trunk through the hull.
      expect(Math.min(...trees.map(t => distance(t, tank)))).toBeGreaterThan(5)
    }
    for (const friend of of('FRIENDLY').map(pointOf)) {
      expect(trees.filter(t => distance(t, friend) < 40).length).toBeLessThanOrEqual(1)
    }
  })

  it('keeps the air start above the ground through to the target', () => {
    const [north, east, down] = TIMBER_EDGE_CAS.starts.air.positionNED!
    const { ip, target } = task().brief
    expect(distance({ north, east }, ip)).toBeLessThan(3000)
    let highestM = 0
    for (let t = 0; t <= 1; t += 0.01) {
      highestM = Math.max(highestM, getTerrainHeightAtNED(
        [north + (target.north - north) * t, east + (target.east - east) * t, 0]))
    }
    expect(-down - highestM).toBeGreaterThan(1000)
    expect(TIMBER_EDGE_CAS.starts.runway).toEqual({ onRunway: true })
  })
})

describe('the three cards', () => {
  const cards = SCENARIO_CATALOG.filter(s => s.cas)

  it('are flown alone or as a team, with four taskings and two starts each', () => {
    expect(cards.map(s => s.name)).toEqual(['Open Field', 'Timber Edge', 'Depot Ridge'])
    expect(cards.map(s => s.cas!.tasks.length)).toEqual([1, 2, 1])
    expect(cards.map(s => s.multiplayer)).toEqual(['coop', 'coop', 'coop'])
    for (const { cas } of cards) expect(cas!.starts.runway).toEqual({ onRunway: true })
    const airStarts = cards.map(s => String(s.cas!.starts.air.positionNED))
    expect(new Set(airStarts).size).toBe(3)
  })

  it('get harder in order: the missiles, the friendlies and the restrictions', () => {
    const measured = cards.map(({ cas }) => {
      const { roster, brief } = cas!.tasks[0]!
      const threats = roster.filter(u => u.role === 'THREAT').map(u => GROUND_TARGET_SPECS[u.targetId]!)
      const missiles = threats.some(s => s.category === 'SAM_SITE') ? 'vehicle'
        : threats.some(s => s.id === 'manpads') ? 'shoulder' : 'none'
      const restrictions = briefRestrictions(brief).filter(text => text !== 'No restrictions').length
      return [missiles, roster.filter(u => u.role === 'FRIENDLY').length, restrictions]
    })
    expect(measured).toEqual([['none', 0, 0], ['shoulder', 2, 1], ['vehicle', 2, 3]])
  })
})

/** Just enough DOM for the kneeboard card. */
class CardNode {
  style = { cssText: '' }
  hidden = false
  children: CardNode[] = []
  private own = ''
  get textContent(): string { return [this.own, ...this.children.map(c => c.textContent)].join('\n') }
  set textContent(value: string) { this.own = value; this.children = [] }
  append(...nodes: CardNode[]): void { this.children.push(...nodes) }
  replaceChildren(...nodes: CardNode[]): void { this.children = nodes }
  remove(): void {}
}

describe('the requested weapons on the card', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A page with a real kneeboard on it, keeping the canvas the aircraft needs. */
  function stubPage(): void {
    const canvas = document
    stubBrowser()
    vi.stubGlobal('document', {
      ...document,
      body: new CardNode(),
      createElement: (tag: string) => tag === 'canvas' ? canvas.createElement(tag) : new CardNode(),
    })
  }

  /** Open Field with friendlies, an attack heading and a closed sector added. */
  function restricted(): ScenarioDescriptor {
    const authored = OPEN_FIELD_DEFINITION.tasks[0]!
    const cas = buildCasMission(mission(task({
      brief: {
        ...authored.brief, friendlyZoneM: 150,
        finalAttackHeadingDeg: { from: 330, to: 30 },
        restrictedSector: { halfAngleDeg: 30, radiusM: 1500 },
      },
      units: [
        ...authored.units,
        unit({ targetId: 'ural', role: 'FRIENDLY', team: 'BLUE', offsetM: { forward: 14000, right: -100 } }),
      ],
    })))
    return { ...OPEN_FIELD, cas, brief: cas.tasks[0]!.brief, phases: cas.phases }
  }

  it('Open Field shows Maverick or gun on the card before attack', async () => {
    for (const scenario of [OPEN_FIELD, restricted()]) {
      for (const start of ['air', 'runway'] as const) {
        stubPage()
        const s = await launchSortie(casStartScenario(scenario, start))
        const card = (document.body as unknown as CardNode).textContent.replace(/\n+/g, ' | ')

        expect(card).toContain('REMARKS')
        expect(card).toContain('Maverick or gun')
        for (const remark of OPEN_FIELD_DEFINITION.tasks[0]!.brief.remarks) expect(card).toContain(remark)
        expect(card.includes('Final attack heading 330 to 030')).toBe(scenario !== OPEN_FIELD)
        expect(card.includes('No overflight')).toBe(scenario !== OPEN_FIELD)
        expect(s.flight.briefing.started).toBe(false)
        vi.unstubAllGlobals()
      }
    }
  })
})

describe('requested weapons', () => {
  const ANY_BOMB: WeaponFamily[] = ['bomb', 'lgb', 'jdam', 'cluster']

  /** The families on the pylons of a mission's recommended load; the gun is left out. */
  function carried({ recommended }: CasMissionDefinition | typeof OPEN_FIELD_CAS): (WeaponFamily | null)[] {
    const spec = getAircraftById(recommended.aircraftId)!
    return buildStationLoadout(spec, buildPreset(spec, recommended.preset)).stores
      .filter(store => store.weaponId !== A10_POD_ID)
      .map(store => weaponFamily(store.weaponId))
  }

  it('each card and recommended preset agree with its requested weapons', () => {
    const cards = [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS].flatMap(cas => cas.tasks.map(t => {
      expect(carried(cas)).not.toContain(null)
      expect(carried(cas).filter(family => family && t.requestedWeapons.includes(family)), t.id).not.toEqual([])
      expect(t.brief.remarks[0]).toBe(requestedWeaponsRemark(t.requestedWeapons))
      return [t.id, [...t.requestedWeapons], t.brief.remarks[0]]
    }))
    expect(cards).toEqual([
      ['armour', ['maverick', 'gun'], 'Requested: Maverick or gun'],
      ['treeline', ['lgb', 'maverick'], 'Requested: laser-guided bomb or Maverick'],
      ['column', ['gun', ...ANY_BOMB], 'Requested: gun or any bomb'],
      ['depot', ANY_BOMB, 'Requested: any bomb'],
    ])
  })

  it('keeps the authored remarks after the request', () => {
    const definitions = [OPEN_FIELD_DEFINITION, TIMBER_EDGE_DEFINITION, DEPOT_RIDGE_DEFINITION]
    for (const [index, cas] of [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS].entries()) {
      expect(cas.tasks.map(t => t.brief.remarks.slice(1)))
        .toEqual(definitions[index]!.tasks.map(t => t.brief.remarks))
    }
  })

  const asking = (...families: string[]) =>
    mission(task({ requestedWeapons: families as unknown as CasTaskDefinition['requestedWeapons'] }))

  it.each<[string, CasMissionDefinition, RegExp]>([
    ['an empty request', asking(), /requested weapons/],
    ['an unknown family', asking('gun', 'napalm'), /unknown weapon family "napalm"/],
    ['a load with nothing that was asked for', asking('rocket'), /carries none of the requested weapons/],
    ['a preset the jet does not have',
      { ...OPEN_FIELD_DEFINITION, recommended: { aircraftId: 'a10c', preset: 'BVR' } }, /no "BVR" preset/],
    ['a jet that does not exist',
      { ...OPEN_FIELD_DEFINITION, recommended: { aircraftId: 'a10z', preset: 'TANK_KILLER' } }, /unknown aircraft "a10z"/],
  ])('refuses %s before anything is spawned', (_case, definition, message) => {
    expect(() => buildCasMission(definition)).toThrow(message)
  })
})

describe('the spoken brief', () => {
  const ROOT = resolve(__dirname, '../../../..')
  /** Both phrase files the generator reads. */
  const catalog = ['catalog.json', 'cas11.json'].flatMap(file =>
    (JSON.parse(readFileSync(resolve(ROOT, 'tools/tts', file), 'utf8')) as {
      clips: { id: string; phrase: string; spoken: string }[]
    }).clips)

  /** Every call the real sequencer puts on the air for a tasking. */
  async function readOut(brief: CasBrief): Promise<RadioRequest[]> {
    const calls: RadioRequest[] = []
    const sequencer = new BriefSequencer({
      play: async request => {
        calls.push(request)
        return 'completed'
      },
      whenIdle: async () => {},
    })
    sequencer.start(brief)
    await new Promise(done => setTimeout(done, 0))
    return calls
  }

  it('every spoken task remark resolves against the full catalog', async () => {
    const tasks = [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS].flatMap(cas => cas.tasks)
    expect(tasks).toHaveLength(4)
    for (const { brief } of tasks) {
      const calls = await readOut(brief)
      expect(calls).toHaveLength(9)
      for (const id of calls.flatMap(call => call.clips)) {
        const authored = catalog.find(clip => clip.id === id)
        const built = manifest.clips.find(clip => clip.id === id)
        expect(built, id).toMatchObject({ phrase: authored!.phrase, spoken: authored!.spoken })
        expect(existsSync(resolve(ROOT, 'src/renderer/public/sounds', manifest.directory + built!.file)), id).toBe(true)
      }
      // Remarks are on the card only. One that is ever spoken needs a clip like any line.
      for (const remark of brief.remarks) expect(calls.filter(call => call.text.includes(remark))).toEqual([])
    }
  })

  it('loses no line the phrase files list', () => {
    expect(manifest.clips.map(clip => clip.id).sort()).toEqual(catalog.map(clip => clip.id).sort())
    expect(new Set(catalog.map(clip => clip.id)).size).toBe(catalog.length)
  })
})

describe('the ordnance par', () => {
  it('every mission par uses only required targets across its tasks', () => {
    for (const cas of [OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS]) {
      for (const built of cas.tasks) {
        const required = built.roster.filter(u => u.role === 'TARGET').length
        expect(built.parUnits).toBe(Math.ceil(1.5 * required))
      }
    }
    // Timber Edge counts both its taskings.
    expect([OPEN_FIELD_CAS, TIMBER_EDGE_CAS, DEPOT_RIDGE_CAS].map(cas => cas.parUnits)).toEqual([5, 8, 6])
    for (const parUnits of [0, -1, NaN, Infinity, undefined as unknown as number]) {
      expect(() => buildCasMission(mission(task({ parUnits })))).toThrow(/par/)
    }
    const huge = task({ parUnits: Number.MAX_VALUE })
    expect(() => buildCasMission(mission(huge, { ...huge, id: 'again' }))).toThrow(/par/)
  })
})
