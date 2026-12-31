import { deckHeightAt } from './Carrier'
import { HOME, SATELLITES } from './Fields'
import { erodedFbm, fbm, noise, ridgedMultifractal } from './TerrainNoise'

/**
 * The analytic world surface. Physics ground contact, GPWS, the render tiles,
 * tree placement and the shadow heightmap all read these functions, so they
 * must stay deterministic and free of three.js.
 *
 * Coordinates are NED metres: north, east (down is the caller's business).
 */

export const RUNWAY_ELEV_M = HOME.elevation
export const SHORE_ELEV_M = 8
export const WATER_LEVEL_M = 3
export const SNOWLINE_M = 2300
export const TREELINE_M = 1900
export const RUNWAY_HALF_LEN_M = HOME.half
const HOME_BASIN_INNER_M = 6000
const HOME_BASIN_OUTER_M = 20000
/** Mountain belts are held back this far from the airfield so it sits in open country. */
const MOUNTAIN_CLEAR_INNER_M = 14000
const MOUNTAIN_CLEAR_OUTER_M = 38000

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Raw (unflattened) relief. Layers, largest first:
 *  - a domain warp so nothing lines up with the axes,
 *  - a continental field (> 0 land, < 0 open ocean),
 *  - eroded lowland hills with carved valleys,
 *  - ridged-multifractal mountain belts, masked to a few regions.
 */
function naturalHeightM(N: number, E: number, coarse: boolean): number {
  const wn = N + 5200 * fbm(N / 31000 + 3.1, E / 31000 - 7.7, 3)
  const we = E + 5200 * fbm(N / 31000 - 5.4, E / 31000 + 1.9, 3)

  const continent = fbm(wn / 90000 + 11.3, we / 90000 - 2.6, 4) * 1.7 + 0.32
  // Ocean floor when the continental field goes negative; blend across the coast.
  const seaMix = smoothstep(0.0, 0.16, continent)
  const oceanFloor = -160 + continent * 300
  // Open ocean: the land layers below would all be multiplied by zero.
  if (seaMix === 0) return oceanFloor

  // Lowland: broad rolling ground with valleys cut into it.
  const hills = (erodedFbm(wn / 12000 + 0.7, we / 12000 - 3.3, coarse ? 4 : 6) * 0.5 + 0.5)
  const plains = 40 + hills * hills * 520

  // Mountain belts.
  const distHome = Math.hypot(N, E)
  const clear = smoothstep(MOUNTAIN_CLEAR_INNER_M, MOUNTAIN_CLEAR_OUTER_M, distHome)
  const belt = clear === 0 ? 0 : smoothstep(-0.08, 0.42, fbm(wn / 48000 - 8.2, we / 48000 + 4.4, 3)) * clear
  let mountains = 0
  if (belt > 0.001) {
    const r = ridgedMultifractal(wn / 17000 + 2.2, we / 17000 - 9.1, coarse ? 4 : 6)
    // Foothills rise with the belt mask; peaks need both mask and ridge.
    mountains = belt * (Math.pow(r, 1.6) * 4200 + r * 300)
  }

  // Fine relief (smallest wavelength ~350 m — the near tiles resolve ~80 m).
  const detail = coarse ? 0 : noise(wn / 1400 + 5.5, we / 1400 - 1.2) * 14 + noise(wn / 700 - 2.0, we / 700 + 8.8) * 6

  const landElev = SHORE_ELEV_M + plains + mountains + detail

  return oceanFloor + (landElev - oceanFloor) * seaMix
}

/**
 * Deterministic procedural surface elevation (m, MSL) at NED north/east.
 * May return values below zero over ocean basins — gameplay helpers clamp to
 * the waterline, the render mesh draws the true sea floor.
 */
export function sampleTerrainHeightM(northM: number, eastM: number): number {
  return heightImpl(northM, eastM, false)
}

/**
 * Same surface without the fine octaves (~0.5 of the cost) — for the
 * ~300 m-texel shadow heightmap, where they would alias anyway.
 */
export function sampleTerrainHeightCoarseM(northM: number, eastM: number): number {
  return heightImpl(northM, eastM, true)
}

function heightImpl(N: number, E: number, coarse: boolean): number {
  // ── Home basin: keep the airbase dry, gentle and predictable ───────────────
  const distHome = Math.hypot(N, E)
  // Inside the inner radius the natural relief has no weight, so it is not computed.
  let h = distHome <= HOME_BASIN_INNER_M ? 0 : naturalHeightM(N, E, coarse)
  if (distHome < HOME_BASIN_OUTER_M) {
    const t = smoothstep(HOME_BASIN_INNER_M, HOME_BASIN_OUTER_M, distHome)
    const homeElev = RUNWAY_ELEV_M + (fbm(N / 9000 + 1.3, E / 9000 + 6.1, 3) * 0.5 + 0.5) * 70
    h = homeElev + (h - homeElev) * t
  }

  // ── Flatten a generous apron around the runway ────────────────────────────
  // The render mesh must have real vertices inside the level zone, otherwise
  // the rendered surface interpolates the surrounding hills and the runway (and
  // parked aircraft) clip through it. Physics ground contact reads this same
  // function, so the analytic value and the rendered mesh must agree here.
  const PAD_HALF_N = RUNWAY_HALF_LEN_M + 900   // fully level out to here (N)
  const PAD_HALF_E = 1500                      // fully level out to here (E)
  const PAD_FEATHER_N = 2800
  const PAD_FEATHER_E = 1800
  const flatN = 1 - smoothstep(PAD_HALF_N, PAD_HALF_N + PAD_FEATHER_N, Math.abs(N))
  const flatE = 1 - smoothstep(PAD_HALF_E, PAD_HALF_E + PAD_FEATHER_E, Math.abs(E))
  const flat = flatN * flatE
  if (flat > 0) {
    h = RUNWAY_ELEV_M + (h - RUNWAY_ELEV_M) * (1 - flat)
  }

  // Reservoir. Carve a continuous basin down to the shared water mesh.
  if (Math.abs(N - 14000) < 2500 && Math.abs(E - 17500) < 2000) {
    const radius = Math.hypot((N - 14000) / 1900, (E - 17500) / 1250)
    h = -32 + (h + 32) * smoothstep(0.72, 1.3, radius)
  }
  // Same plateau for physics, shadow samples and visible terrain. Cut a
  // shallow corridor through high terrain on either end of the strip.
  for (const field of SATELLITES) {
    const e = Math.abs(E - field.east)
    if (e > 3300) continue
    const beyond = Math.abs(N - field.north) - field.half
    if (beyond > 10000) continue
    const edge = Math.hypot(e, Math.max(0, beyond))
    const feather = 2500 + noise(N / 800, E / 850) * 600
    const pad = 1 - smoothstep(910, feather, edge)
    h += (field.elevation - h) * pad
    const path = (1 - smoothstep(350, 2900, e)) * (1 - smoothstep(6500, 10000, beyond))
    h -= path * Math.max(0, h - field.elevation - Math.max(0, beyond) * 0.012)
  }
  return h
}

/** 0 on the airfield, rising to 1 clear of it. Scale local distances only,
 * so wider scenery buffers never shift the centre of a satellite field. */
export function airfieldClearance(northM: number, eastM: number, northScale = 1, eastScale = 1): number {
  for (const field of SATELLITES) {
    const d = Math.max((Math.abs(northM - field.north) - field.half) * northScale,
      Math.abs(eastM - field.east) * eastScale)
    if (d < 1200) return smoothstep(550, 1200, d)
  }
  const n = smoothstep(RUNWAY_HALF_LEN_M + 600, RUNWAY_HALF_LEN_M + 1600, Math.abs(northM) * northScale)
  // Home's west perimeter road and utility poles extend to 1169 m.
  const edge = eastM < 0 ? Math.max(1200, 700 / eastScale) : 700 / eastScale
  const e = smoothstep(edge, 1500 / eastScale, Math.abs(eastM))
  return Math.max(n, e)
}

/**
 * Forest cover 0..1 from position, elevation and slope (0 flat → 1 cliff).
 * Shared by the terrain colouring and the tree scatter so dark forest on the
 * far mesh lines up with the trees that replace it up close.
 */
export function forestDensity(northM: number, eastM: number, elevM: number, slope: number): number {
  if (elevM < SHORE_ELEV_M + 6) return 0
  // Large stands with ragged edges and clearings.
  const patches = fbm(northM / 5200 - 3.7, eastM / 5200 + 2.9, 4) +
    0.22 * fbm(northM / 850 + 9.1, eastM / 850 - 6.6, 2)
  // Forest likes the hills more than the flat valley floors (farmland there).
  const hilliness = smoothstep(60, 420, elevM)
  let f = smoothstep(-0.12 + 0.12 * (1 - hilliness), 0.2, patches + hilliness * 0.18)
  f *= 1 - smoothstep(TREELINE_M - 350, TREELINE_M, elevM)
  f *= 1 - smoothstep(0.42, 0.68, slope)
  f *= smoothstep(SHORE_ELEV_M + 6, SHORE_ELEV_M + 30, elevM)
  return f * airfieldClearance(northM, eastM)
}

/**
 * Terrain elevation (m MSL) at an NED position, clamped to the waterline so
 * gameplay treats the sea surface as the floor. Above the carrier, its deck is
 * the floor.
 */
export function getTerrainHeightAtNED(positionNED: readonly [number, number, number]): number {
  return deckHeightAt(positionNED) ?? Math.max(WATER_LEVEL_M, sampleTerrainHeightM(positionNED[0], positionNED[1]))
}

/**
 * Height above terrain (m) — positive when airborne.
 *
 * NED down is negative when airborne, so `-positionNED[2]` is altitude MSL;
 * subtracting the terrain's MSL elevation gives height above the ground.
 */
export function getAGLM(positionNED: readonly [number, number, number]): number {
  return -positionNED[2] - getTerrainHeightAtNED(positionNED)
}

/**
 * NED start point on the south threshold of the runway (which runs north along
 * the flattened pad). `clearanceM` lifts the CG so the wheels sit on the pad.
 */
export function getRunwaySpawnNED(clearanceM = 0): { positionNED: [number, number, number] } {
  const northM = -(RUNWAY_HALF_LEN_M - 150)
  const eastM = 0
  const padElevM = sampleTerrainHeightM(northM, eastM)
  return { positionNED: [northM, eastM, -(padElevM + clearanceM)] }
}
