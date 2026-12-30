import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Scenery } from './Scenery'
import { FieldScenery } from './FieldScenery'
import { Surface } from './structures/StructureKit'
import { createSeededRng } from '../combat/rng'
import { firstContact, obstacleHeightAtNED, structureHit } from './StructureColliders'
import { getTerrainHeightAtNED } from './TerrainHeight'
import { getContactHull } from './ContactHull'
import { parkingSpots, buildAirbaseLayout, fitsShelter } from './airbase/AirbaseLayout'
import { SATELLITES } from './Fields'
import { BRIDGE, DAM } from '../mission/Excursion'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { F16C } from '../data/aircraft/f16c'
import { M61A1 } from '../data/weapons/m61a1'
import { MK82 } from '../data/weapons/bombs'
import { HYDRA70_HE } from '../data/weapons/rockets'
import { HARDENED_SHELTER } from '../data/groundTargets/catalog'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { GroundTarget } from '../entities/GroundTarget'
import { GunSystem } from '../weapons/GunSystem'
import { BombSystem } from '../weapons/BombSystem'
import { RocketSystem } from '../weapons/RocketSystem'
import { MissileSystem } from '../weapons/MissileSystem'
import { RAMP_START } from '../mission/scenarios'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { neutralControls } from '../input/neutralControls'
import { quatFromEulerZYX, quatRotateVec } from '../utils/MathUtils'
import type { CombatEventDraft } from '../combat/CombatEvents'
import type { StateVec, Vec3 } from '../types/common'
import type { GunRoundState } from '../types/weapons'

const DT = 1 / 60
const ELEV = getTerrainHeightAtNED([0, 0, 0])
/** A maintenance hangar, 20 m high. HANGAR_N runs into its closed doors; the middle is open. */
const HANGAR = buildAirbaseLayout().structures.filter(s => s.kind === 'hangar')[1]!
const HANGAR_N = (HANGAR.n0 + HANGAR.n1) / 2 + 36
const LEVEL: [number, number, number, number] = [1, 0, 0, 0]

function jet(pos: Vec3, headingDeg: number, speed: number, rollDeg = 0): PlayerAircraft {
  const a = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  const h = headingDeg * Math.PI / 180
  const vel: Vec3 = [speed * Math.cos(h), speed * Math.sin(h), 0]
  const q = quatFromEulerZYX(h, 0, rollDeg * Math.PI / 180)
  a.state.sv = [...pos, ...vel, ...q, 0, 0, 0] as unknown as StateVec
  a.state.positionNED = [...pos]
  a.state.velocityNED = vel
  a.state.attitudeQuat = [q[0], q[1], q[2], q[3]]
  a.state.headingDeg = headingDeg
  a.state.onGround = false
  return a
}

function fly(a: PlayerAircraft, seconds: number, throttle = 0.5): void {
  for (let t = 0; t < seconds && !a.damage.structuralFailure; t += DT) {
    a.update(DT, neutralControls({ throttle }), [])
  }
}

describe('structure shapes', () => {
  it('stops a path at the near wall, however fast it is', () => {
    const hit = structureHit([HANGAR_N, 400, -(ELEV + 5)], [HANGAR_N, 900, -(ELEV + 5)])
    expect(Math.abs(hit!.pointNED[1] - HANGAR.e0)).toBeLessThan(1)
    expect(structureHit([HANGAR_N, 400, -(ELEV + 25)], [HANGAR_N, 900, -(ELEV + 25)])).toBeNull()
  })

  it('keeps shelters open at the door and shut at the back', () => {
    const s = buildAirbaseLayout().structures.find(x => x.kind === 'shelter')!
    const n = (s.n0 + s.n1) / 2, d = -(ELEV + 3)
    expect(structureHit([n, s.e0 - 30, d], [n, s.e1 - 2, d])).toBeNull()
    expect(structureHit([n, s.e0 - 30, d], [n, s.e1 + 5, d])!.pointNED[1]).toBeCloseTo(s.e1 - 1, 0)
    expect(structureHit([s.n0 - 10, s.e0 + 15, d], [n, s.e0 + 15, d])).not.toBeNull()
  })

  it('makes the dam and the satellite hangars solid', () => {
    expect(structureHit([DAM.north - 200, DAM.east, -40], [DAM.north + 200, DAM.east, -40])).not.toBeNull()
    for (const f of SATELLITES) {
      const d = -(f.elevation + 5)
      expect(structureHit([f.north, f.east + 100, d], [f.north, f.east + 300, d]), f.name).not.toBeNull()
    }
  })

  it('lets a jet through under the bridge and through an open hangar door', () => {
    const under: [Vec3, Vec3] = [[BRIDGE.north - 300, BRIDGE.east + 200, -45], [BRIDGE.north + 300, BRIDGE.east + 200, -45]]
    expect(structureHit(...under)).toBeNull()
    const deck: [Vec3, Vec3] = [[BRIDGE.north - 300, BRIDGE.east + 200, -77], [BRIDGE.north + 300, BRIDGE.east + 200, -77]]
    expect(structureHit(...deck)).not.toBeNull()
    const n = (HANGAR.n0 + HANGAR.n1) / 2, d = -(ELEV + 4)
    expect(structureHit([n, 400, d], [n, HANGAR.e1 - 3, d])).toBeNull()
    expect(structureHit([n, 400, d], [n, HANGAR.e1 + 20, d])).not.toBeNull()
  })

  it('matches the models that are drawn', () => {
    const scene = new THREE.Scene()
    new Scenery(scene)
    new FieldScenery(scene, 'DAY')
    scene.updateMatrixWorld(true)
    const names = ['Lake Bridge', 'South Dam', 'Ocean Platform', 'hangars', 'shelters', 'tower and operations',
      'fire station and fuel farm', 'masts', ...SATELLITES.map(f => f.name + ' buildings')]
    const rng = createSeededRng(7)
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    for (const name of names) {
      const drawn = scene.getObjectByName(name)!.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!
      const corner = drawn.geometry.getAttribute('position')
      const surface = drawn.geometry.getAttribute('surface')
      const mesh = new THREE.Mesh(drawn.geometry, material)
      mesh.matrixWorld.copy(drawn.matrixWorld)
      let wrong = 0
      const rays = 200
      for (let i = 0; i < rays; i++) {
        // Aim from 200 m out at the middle of a random triangle.
        let k = 0
        do k = Math.floor(rng() * corner.count / 3) * 3
        while (surface.getX(k) === Surface.LAMP)
        const at = new THREE.Vector3()
        for (let j = 0; j < 3; j++) at.add(new THREE.Vector3().fromBufferAttribute(corner, k + j))
        at.divideScalar(3).applyMatrix4(mesh.matrixWorld)
        const yaw = rng() * Math.PI * 2, up = 0.1 + rng() * 0.5
        const dir = new THREE.Vector3(Math.cos(yaw), -up, Math.sin(yaw)).normalize()
        const from = at.clone().addScaledVector(dir, -200), to = at.clone().addScaledVector(dir, 5)
        const seen = new THREE.Raycaster(from, dir, 0, 205).intersectObject(mesh, false)[0]?.distance ?? 205
        const hit = structureHit([-from.z, from.x, -from.y], [-to.z, to.x, -to.y])
        if (Math.abs((hit?.fraction ?? 1) * 205 - seen) > 0.7) wrong++
      }
      // Floors, paint and windsock poles are drawn but not solid, so a few differ.
      expect(wrong / rays, name).toBeLessThan(0.05)
    }
  })

  it('leaves every parking spot clear for every jet', () => {
    for (const spec of AIRCRAFT_ROSTER) {
      const hull = getContactHull(spec.id)
      for (const spot of parkingSpots()) {
        if (spot.name.startsWith('Shelter') && !fitsShelter(spec.mass.wingspanM)) continue
        const q = quatFromEulerZYX(spot.headingDeg * Math.PI / 180, 0, 0)
        const touching = hull.outline.filter(p => {
          const w = quatRotateVec([q[0], q[1], q[2], q[3]], [p[0], p[1], p[2]])
          const at: Vec3 = [spot.n + w[0], spot.e + w[1], -(ELEV + 2.5) + w[2]]
          return structureHit(at, at) !== null
        })
        expect(touching, `${spec.id} ${spot.name}`).toEqual([])
      }
    }
  })

  it('raises the ground the AI sees around a building only', () => {
    expect(Math.abs(obstacleHeightAtNED([HANGAR_N, 600, 0]) - ELEV - 20)).toBeLessThan(2)
    expect(obstacleHeightAtNED([HANGAR_N, -2000, 0])).toBe(getTerrainHeightAtNED([HANGAR_N, -2000, 0]))
  })
})

describe('jets', () => {
  it('has a sensible outline for every jet', () => {
    for (const spec of AIRCRAFT_ROSTER) {
      const { outline, reachM } = getContactHull(spec.id)
      const span = Math.max(...outline.map(p => p[1])) - Math.min(...outline.map(p => p[1]))
      expect(span, spec.id).toBeGreaterThan(8)
      expect(span, spec.id).toBeLessThan(Math.max(20, spec.mass.wingspanM + 1))
      expect(reachM, spec.id).toBeLessThan(Math.max(14, spec.mass.wingspanM * 0.65))
    }
  })

  it('is destroyed flying into a hangar, and not flying over it', () => {
    const into = jet([HANGAR_N, 450, -(ELEV + 10)], 90, 200)
    fly(into, 1)
    expect(into.damage.structuralFailure).toBe(true)
    const over = jet([HANGAR_N, 450, -(ELEV + 60)], 90, 200)
    fly(over, 1.2)
    expect(over.damage.structuralFailure).toBe(false)
  })

  it('is destroyed when only a wingtip clips the wall', () => {
    const clip = jet([HANGAR.n1 + 3, 450, -(ELEV + 10)], 90, 200)
    fly(clip, 1)
    expect(clip.damage.structuralFailure).toBe(true)
    const miss = jet([HANGAR.n1 + 12, 450, -(ELEV + 10)], 90, 200)
    fly(miss, 1)
    expect(miss.damage.structuralFailure).toBe(false)
  })

  it('stops against the wall at taxi speed', () => {
    const a = jet([HANGAR_N, 560, -(ELEV + 2)], 90, 6)
    a.state.gearDown = true
    a.state.gearPosition = 1
    a.state.onGround = true
    fly(a, 8, 0.3)
    expect(a.damage.structuralFailure).toBe(false)
    expect(a.damage.zones.FUSELAGE).toBeGreaterThan(0)
    expect(a.damage.zones.FUSELAGE).toBeLessThan(0.3)
    expect(a.state.positionNED[1]).toBeLessThan(HANGAR.e0 + 2)
  })

  it('taxis every jet out of its shelter untouched', () => {
    const door = buildAirbaseLayout().structures.find(x => x.kind === 'shelter')!.e0
    for (const spec of AIRCRAFT_ROSTER.filter(s => fitsShelter(s.mass.wingspanM))) {
      const a = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
      applyPlayerSpawn(a, RAMP_START)
      const from = a.state.positionNED[1]
      for (let i = 0; i < 60 * 60 && a.state.positionNED[1] > door - 20; i++) {
        const slow = Math.hypot(...a.state.velocityNED) < 8
        a.update(DT, neutralControls({ throttle: slow ? 0.5 : 0 }), [])
      }
      expect(from, spec.id).toBeGreaterThan(door)
      expect(a.state.positionNED[1], spec.id).toBeLessThan(door - 19)
      expect(a.damage.zones.FUSELAGE, spec.id).toBe(0)
      expect(a.damage.structuralFailure, spec.id).toBe(false)
    }
  })

  it('parks the airliner on the apron, where its wings clear everything as it taxis off', () => {
    const a = new PlayerAircraft(AIRCRAFT_ROSTER.find(s => s.id === 'b738')!, [], new THREE.Scene(), true, false)
    applyPlayerSpawn(a, RAMP_START)
    const [north, east] = a.state.positionNED
    const stand = parkingSpots().find(spot => spot.name === 'Stand 1')!
    expect([north, east]).toEqual([stand.n, stand.e])
    for (let i = 0; i < 60 * 40; i++) {
      const slow = Math.hypot(...a.state.velocityNED) < 8
      a.update(DT, neutralControls({ throttle: slow ? 0.5 : 0 }), [])
    }
    expect(a.state.positionNED[1]).toBeLessThan(east - 50)
    expect(a.damage.structuralFailure).toBe(false)
  })

  it('hits a standing enemy shelter', () => {
    const gt = new GroundTarget(HARDENED_SHELTER, new THREE.Scene(), [HANGAR_N, -1500, 0], 30)
    const d = gt.state.positionNED[2] - 4
    expect(firstContact([HANGAR_N, -1600, d], [HANGAR_N, -1400, d], gt.solids)).not.toBeNull()
    const a = jet([HANGAR_N, -1600, d], 90, 200)
    a.structureTargets = gt.solids
    fly(a, 0.7)
    expect(a.damage.structuralFailure).toBe(true)
  })
})

describe('weapons', () => {
  const start: Vec3 = [HANGAR_N, 540, -(ELEV + 8)]
  const expectWallImpact = (events: CombatEventDraft[]) => {
    const impact = events.find(e => e.kind === 'IMPACT')
    expect(impact).toBeDefined()
    const at = (impact as { impactNED: Vec3 }).impactNED
    expect(at[1]).toBeGreaterThan(HANGAR.e0 - 1)
    expect(at[1]).toBeLessThan(HANGAR.e0 + 4)
    expect(-at[2]).toBeGreaterThan(ELEV + 3)
  }

  it('gun rounds strike the wall and never reach a jet behind it', () => {
    const events: CombatEventDraft[] = []
    const gun = new GunSystem(M61A1, new THREE.Scene())
    gun.setCombatEventSink(e => { events.push(e) }, 'player')
    const hits: unknown[] = []
    gun.setOnTargetHit(t => { hits.push(t) })
    const round: GunRoundState = {
      positionNED: [...start], velocityNED: [0, 1000, 0], ageSec: 0.1, active: true, shooterEntityId: 'player', spec: M61A1,
    }
    ;(gun as unknown as { rounds: GunRoundState[] }).rounds.push(round)
    const behind = jet([HANGAR_N, 660, start[2]], 0, 0)
    for (let i = 0; i < 20; i++) gun.update(DT, [behind], [])
    expect(hits).toEqual([])
    expectWallImpact(events)
  })

  it('rockets and bombs go off on the wall', () => {
    const events: CombatEventDraft[] = []
    const rockets = new RocketSystem(new THREE.Scene())
    rockets.setCombatEventSink(e => { events.push(e) }, 'player')
    rockets.fire({ ...HYDRA70_HE, dispersionMrad: 0 }, start, [0, 200, 0], [0, 1, 0])
    for (let i = 0; i < 60; i++) rockets.update(DT, [])
    expectWallImpact(events)

    events.length = 0
    const bombs = new BombSystem(new THREE.Scene())
    bombs.setCombatEventSink(e => { events.push(e) }, 'player')
    bombs.drop(MK82, start, [0, 250, 0], LEVEL)
    for (let i = 0; i < 60; i++) bombs.update(DT, [])
    expectWallImpact(events)
  })

  it('missiles go off on the wall', () => {
    const events: CombatEventDraft[] = []
    const missiles = new MissileSystem(new THREE.Scene())
    missiles.setCombatEventSink(e => { events.push(e) })
    const shooter = jet([HANGAR_N, -100, start[2] - 6], 90, 250)
    missiles.launch('aim9m', shooter.state, 'nobody', 'player')
    // Past its arming time, in level flight just short of the wall.
    Object.assign(missiles.getMissiles()[0]!, { positionNED: [...start], velocityNED: [0, 600, 0], ageSec: 1 })
    for (let i = 0; i < 240 && !events.some(e => e.kind === 'IMPACT'); i++) {
      missiles.update(DT, shooter.state, [], shooter)
    }
    expectWallImpact(events)
  })
})
