/**
 * Solid buildings: what jets and weapons can hit besides the ground.
 *
 * The shapes come from the builders that draw the structures (ColliderKit), so
 * openings stay open: a jet can be parked in a shelter or flown under the
 * bridge. Every test is swept along the path of one step, so a fast round
 * cannot skip a thin wall.
 *
 * Points are NED like the rest of the simulation; solids are in scenery axes
 * (x east, y up, z south).
 */
import type { Vec3 } from '../types/common'
import { BRIDGE, DAM, RIG } from '../mission/Excursion'
import { buildAirbaseLayout, type Structure } from './airbase/AirbaseLayout'
import { ColliderKit, type Bounds, type Solid } from './ColliderKit'
import { SATELLITES } from './Fields'
import {
  buildFireStation, buildFloodPole, buildFuelTank, buildHangar, buildOps, buildRadarMast, buildShelter, buildTower,
} from './structures/airbaseBuildings'
import { buildBridge, buildDam, buildRig } from './structures/landmarks'
import { buildCarrier } from './structures/carrier'
import { CARRIER } from './Carrier'
import { getTerrainHeightAtNED, sampleTerrainHeightM } from './TerrainHeight'

export type { Solid }

interface Building { bounds: Bounds; solids: Solid[] }
/** Everything in one place, so a path far from it is dismissed with one check. */
interface Area { bounds: Bounds; buildings: Building[] }

/** How far around a structure (m) the AI treats its roof as the ground. */
const AVOID_MARGIN_M = 150

// ── The world's structures ─────────────────────────────────────────────────

function building(north: number, east: number, elev: number, build: (kit: ColliderKit) => void): Building {
  const kit = new ColliderKit()
  kit.at(east, elev, -north, () => build(kit))
  return { bounds: around(kit.solids), solids: kit.solids }
}

function around(parts: ReadonlyArray<{ bounds: Bounds }>): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const { bounds } of parts) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, bounds.min[i]!)
      max[i] = Math.max(max[i]!, bounds.max[i]!)
    }
  }
  return { min, max }
}

const area = (buildings: Building[]): Area => ({ bounds: around(buildings), buildings })

/** Same calls as Scenery.model. */
function homeBuilding(kit: ColliderKit, s: Structure, apron: { n: number; e: number }): void {
  const dN = s.n1 - s.n0, dE = s.e1 - s.e0
  switch (s.kind) {
    case 'hangar': buildHangar(kit, dN, dE, s.h); break
    case 'shelter': buildShelter(kit, dN, dE, s.h); break
    case 'tower': buildTower(kit, s.h); break
    case 'ops': buildOps(kit, dN, dE, s.h); break
    case 'fireStation': buildFireStation(kit, dN, dE, s.h); break
    case 'fuelTank': buildFuelTank(kit, dN / 2, s.h); break
    case 'radar': buildRadarMast(kit, s.h); break
    case 'floodPole':
      buildFloodPole(kit, s.h, Math.atan2(apron.n - (s.n0 + s.n1) / 2, apron.e - (s.e0 + s.e1) / 2))
      break
    case 'windsock': break
  }
}

function homeArea(): Area {
  const layout = buildAirbaseLayout()
  const elev = sampleTerrainHeightM(0, 0)
  const lit = layout.floodlitAreas[0]!
  const apron = { n: (lit.n0 + lit.n1) / 2, e: (lit.e0 + lit.e1) / 2 }
  return area(layout.structures
    .filter(s => s.kind !== 'windsock')
    .map(s => building((s.n0 + s.n1) / 2, (s.e0 + s.e1) / 2, elev, kit => homeBuilding(kit, s, apron))))
}

/** Same buildings as FieldScenery.buildings. */
function satelliteArea(north: number, east: number, elev: number): Area {
  const put = (x: number, z: number, build: (kit: ColliderKit) => void) => building(north - z, east + x, elev, build)
  return area([
    ...[-150, -75, 0, 75, 150].map(z => put(212, z, kit => buildHangar(kit, 56, 53, 14))),
    put(130, -285, kit => buildTower(kit, 30)),
    ...[200, 226].map(x => put(x, -290, kit => buildFuelTank(kit, 7, 9))),
  ])
}

let areasCache: Area[] | null = null
function areas(): Area[] {
  return areasCache ??= [
    homeArea(),
    ...SATELLITES.map(f => satelliteArea(f.north, f.east, f.elevation)),
    area([building(BRIDGE.north, BRIDGE.east, 0, buildBridge)]),
    area([building(DAM.north, DAM.east, 0, buildDam)]),
    area([building(RIG.north, RIG.east, 0, buildRig)]),
    area([building(CARRIER.north, CARRIER.east, 0, buildCarrier)]),
  ]
}

/** A closed, arched shelter like the enemy's: `heading` is the way it faces. */
export function shelterSolids(
  positionNED: Vec3, headingDeg: number, lengthM: number, widthM: number, heightM: number,
): Solid[] {
  const kit = new ColliderKit()
  const yaw = (90 - headingDeg) * Math.PI / 180
  kit.at(positionNED[1], -positionNED[2], -positionNED[0], () => {
    kit.archWall(-lengthM / 2, lengthM / 2, 0, widthM / 2, heightM, [0, 0])
  }, yaw)
  return kit.solids
}

// ── Queries ────────────────────────────────────────────────────────────────

/** Could the straight path a→b (NED) touch these bounds? */
function mayTouch({ min, max }: Bounds, a: Vec3, b: Vec3): boolean {
  return Math.max(a[1], b[1]) >= min[0] && Math.min(a[1], b[1]) <= max[0] &&
    Math.min(a[2], b[2]) <= -min[1] && Math.max(a[2], b[2]) >= -max[1] &&
    Math.min(a[0], b[0]) <= -min[2] && Math.max(a[0], b[0]) >= -max[2]
}

/** Fraction of a→b at which it enters the solid, or null if it misses. */
function enter({ planes }: Solid, a: Vec3, b: Vec3): number | null {
  let t0 = 0, t1 = 1
  for (let i = 0; i < planes.length; i += 4) {
    const x = planes[i]!, y = planes[i + 1]!, z = planes[i + 2]!, d = planes[i + 3]!
    const from = x * a[1] - y * a[2] - z * a[0] - d
    const to = x * b[1] - y * b[2] - z * b[0] - d
    if (from > 0) {
      if (to > 0) return null
      t0 = Math.max(t0, from / (from - to))
    } else if (to > 0) {
      t1 = Math.min(t1, from / (from - to))
    }
    if (t0 > t1) return null
  }
  return t0
}

/** How far along a→b (0..1) the path first touches one of `solids`, or null. */
export function firstContact(a: Vec3, b: Vec3, solids: readonly Solid[]): number | null {
  let best: number | null = null
  for (const solid of solids) {
    if (!mayTouch(solid.bounds, a, b)) continue
    const t = enter(solid, a, b)
    if (t !== null && (best === null || t < best)) best = t
  }
  return best
}

/** Where a→b first meets a structure: the point, and the fraction of the path to it. */
export function structureHit(a: Vec3, b: Vec3): { pointNED: Vec3; fraction: number } | null {
  let t: number | null = null
  for (const place of areas()) {
    if (!mayTouch(place.bounds, a, b)) continue
    for (const { bounds, solids } of place.buildings) {
      if (!mayTouch(bounds, a, b)) continue
      const hit = firstContact(a, b, solids)
      if (hit !== null && (t === null || hit < t)) t = hit
    }
  }
  if (t === null) return null
  return {
    pointNED: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    fraction: t,
  }
}

/** Structures within `radiusM` of a point, out of the world's own and `extra`. */
export function solidsNear(p: Vec3, radiusM: number, extra: readonly Solid[] = []): Solid[] {
  const lo: Vec3 = [p[0] - radiusM, p[1] - radiusM, p[2] - radiusM]
  const hi: Vec3 = [p[0] + radiusM, p[1] + radiusM, p[2] + radiusM]
  const near = (o: { bounds: Bounds }) => mayTouch(o.bounds, lo, hi)
  const out = extra.filter(near)
  for (const place of areas()) {
    if (!near(place)) continue
    for (const b of place.buildings) if (near(b)) out.push(...b.solids.filter(near))
  }
  return out
}

/** Terrain height, or the roof of any structure close by: what the AI must stay above. */
export function obstacleHeightAtNED(p: readonly [number, number, number]): number {
  let h = getTerrainHeightAtNED(p)
  const x = p[1], z = -p[0], r = AVOID_MARGIN_M
  const higher = ({ bounds: { min, max } }: { bounds: Bounds }) =>
    max[1] > h && x > min[0] - r && x < max[0] + r && z > min[2] - r && z < max[2] + r
  for (const place of areas()) {
    if (!higher(place)) continue
    for (const b of place.buildings) {
      if (!higher(b)) continue
      for (const s of b.solids) if (higher(s)) h = s.bounds.max[1]
    }
  }
  return h
}
