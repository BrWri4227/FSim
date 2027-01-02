/** The unknown aircraft of an interception: a long loop off the coast, then a run for it. It never fires. */
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { Aircraft } from '../../entities/Aircraft'
import type { ControlInputs } from '../../types/aircraft'
import type { Vec3 } from '../../types/common'
import { clamp } from '../../utils/MathUtils'
import type { AIAircraft } from '../AIAircraft'
import { flyVelocity } from './FlightDirector'

/** Over open sea, north-east of the base. */
export const LOOP_CENTRE_NE: readonly [number, number] = [45_000, 40_000]
export const LOOP_RADIUS_M = 15_000
export const LOOP_ALT_M = 5500
const LOOP_TAS_MS = 190
const LOOP_CAPTURE_M = 3000

/** More than it can do down low: full power. */
const RUN_TAS_MS = 600
const RUN_AGL_M = 600
const RUN_LOOK_AHEAD_M = [0, 1500, 3000, 5000]
/** From the base: it starts to bend its course here, and goes no further out than the second. */
const RUN_BEND_M = 90_000
const RUN_LIMIT_M = 120_000

/** The point of the loop nearest to `from`, and the way round it: clockwise. */
export function loopPose([north, east]: readonly [number, number, ...number[]]): { positionNED: Vec3; velocityNED: Vec3 } {
  const [cN, cE] = LOOP_CENTRE_NE
  const r = Math.hypot(north - cN, east - cE)
  const uN = r > 1 ? (north - cN) / r : 1
  const uE = r > 1 ? (east - cE) / r : 0
  return {
    positionNED: [cN + uN * LOOP_RADIUS_M, cE + uE * LOOP_RADIUS_M, -LOOP_ALT_M],
    velocityNED: [-uE * LOOP_TAS_MS, uN * LOOP_TAS_MS, 0],
  }
}

export function unknownLoiter(self: AIAircraft, dt: number): ControlInputs {
  const [n, e] = self.state.positionNED
  const { velocityNED: [tN, tE] } = loopPose([n, e])
  const dN = n - LOOP_CENTRE_NE[0]
  const dE = e - LOOP_CENTRE_NE[1]
  const r = Math.max(Math.hypot(dN, dE), 1)
  const back = clamp((r - LOOP_RADIUS_M) / LOOP_CAPTURE_M, -1, 1) * LOOP_TAS_MS
  const vN = tN - back * dN / r
  const vE = tE - back * dE / r
  const k = LOOP_TAS_MS / Math.hypot(vN, vE)
  const vD = clamp((self.state.altitudeM - LOOP_ALT_M) * 0.05, -15, 15)
  return flyVelocity(self, [vN * k, vE * k, vD], dt, { maxBankDeg: 35, turnRateFF: LOOP_TAS_MS / LOOP_RADIUS_M })
}

/** Away from the nearest pilot, low and at full power, without leaving the map. */
export function unknownRun(self: AIAircraft, pilot: Aircraft, dt: number): ControlInputs {
  const [n, e] = self.state.positionNED
  let dirN = n - pilot.state.positionNED[0]
  let dirE = e - pilot.state.positionNED[1]
  const gap = Math.hypot(dirN, dirE)
  // Right on top of each other there is no "away": straight on.
  const [vN, vE] = self.state.velocityNED
  const scale = gap > 50 ? gap : Math.max(Math.hypot(vN, vE), 1)
  dirN = (gap > 50 ? dirN : vN) / scale
  dirE = (gap > 50 ? dirE : vE) / scale

  const fromBase = Math.max(Math.hypot(n, e), 1)
  const uN = n / fromBase
  const uE = e / fromBase
  const outward = dirN * uN + dirE * uE
  const bend = clamp((fromBase - RUN_BEND_M) / (RUN_LIMIT_M - RUN_BEND_M), 0, 1)
  if (outward > 0 && bend > 0) {
    // Round the base instead, the way it is already turning.
    const way = vE * uN - vN * uE >= 0 ? 1 : -1
    dirN += bend * (-uE * way - outward * uN)
    dirE += bend * (uN * way - outward * uE)
    const k = Math.max(Math.hypot(dirN, dirE), 0.01)
    dirN /= k
    dirE /= k
  }

  const groundM = Math.max(...RUN_LOOK_AHEAD_M.map(d => getTerrainHeightAtNED([n + dirN * d, e + dirE * d, 0])))
  const vD = clamp((self.state.altitudeM - groundM - RUN_AGL_M) * 0.06, -80, 300)
  return flyVelocity(self, [dirN * RUN_TAS_MS, dirE * RUN_TAS_MS, vD], dt, { maxBankDeg: 65 })
}
