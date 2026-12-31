import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { M61A1 } from '../weapons/m61a1'
import { F15C_HARDPOINTS } from '../hardpoints/f15c_hardpoints'

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.60,-0.58,-0.55,-0.52,-0.48,-0.40,-0.33],
  [-0.22,-0.20,-0.18,-0.16,-0.14,-0.10,-0.07],
  [ 0.10, 0.11, 0.12, 0.13, 0.12, 0.09, 0.07],
  [ 0.48, 0.50, 0.52, 0.53, 0.48, 0.42, 0.36],
  [ 0.898, 0.918, 0.938, 0.949, 0.867, 0.76, 0.65],
  [ 1.210, 1.230, 1.251, 1.230, 1.107, 0.96, 0.83],
  [ 1.306, 1.285, 1.306, 1.244, 1.122, 0.98, 0.86],
  [ 1.12, 1.08, 1.08, 1.02, 0.94, 0.83, 0.73],
  [ 0.92, 0.88, 0.86, 0.82, 0.76, 0.68, 0.58],
]
// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0210, peakRatio: 2.5, m2Ratio: 1.80, oswald: 0.78,
  clMax: 1.45, alphaClMaxDeg: 30, cmScale: 0.65,
}
const Cm: number[][] = [
  [ 0.04, 0.04, 0.04, 0.05, 0.05, 0.04, 0.03],
  [ 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.01],
  [ 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
  [-0.02,-0.02,-0.02,-0.02,-0.02,-0.02,-0.01],
  [-0.04,-0.04,-0.04,-0.05,-0.05,-0.04,-0.03],
  [-0.06,-0.06,-0.06,-0.07,-0.07,-0.06,-0.05],
  [-0.08,-0.08,-0.08,-0.09,-0.09,-0.08,-0.07],
  [-0.10,-0.10,-0.10,-0.11,-0.11,-0.10,-0.09],
  [-0.12,-0.12,-0.12,-0.13,-0.13,-0.12,-0.11],
]

export const F15C: AircraftSpec = {
  id: 'f15c',
  displayName: 'F-15C Eagle',
  nation: 'USA',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 13.05, 56.5),
    CYbeta: -0.75, Clbeta: -0.06, Cnbeta: 0.14,
    Clp: -0.40, Cmq: -7.5, Cnr: -0.18,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.270, 0.258, 0.234, 0.204, 0.156],
    CMde: [-0.160,-0.150,-0.130,-0.110,-0.080],
    CLda: [0.123, 0.116, 0.091, 0.063, 0.042],
    CNdr: [-0.044,-0.042,-0.036,-0.028,-0.020],
  },
  // Twin engines, nozzle centres 0.66 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 0.66,
  engine: {
    // 2× F100-PW-220E: 79.2 kN dry / 106.0 kN wet each → combined totals below
    maxThrustDryN: 129400,
    maxThrustWetN: 211400,
    idleThrustN: 14000,
    spoolTimeSec: 3.5,
    sfcDry: 1.9e-5, sfcWet: 4.2e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 2.45,
  },
  mass: {
    emptyMassKg: 12700, fuelCapacityKg: 6103,
    wingAreaM2: 56.5, wingspanM: 13.05, macM: 4.3,
    IxxKgM2: 38600, IyyKgM2: 192700, IzzKgM2: 240900, IxzKgM2: 3300,
  },
  hardpoints: F15C_HARDPOINTS,
  maxAoADeg: 28, maxGPositive: 9.0, maxGNegative: -3.0,
  gunSpec: M61A1,
  // M61A1 in the starboard wing-root fairing above the intake.
  gunMuzzleBodyM: [1.3, 1.05, -0.5],
  heatSignatureBaseKW: 55,
  rcsTableM2: [5.0, 8.0, 15.0, 9.0, 4.0, 9.0, 15.0, 8.0],
  // AN/APG-63(V)1 (ESTIMATE).
  radarRangeM: 160_000,
  pilotEyePointM: [4.0, 0, -1.4],
  cockpitFovDeg: 62,
  cmdsFlareCount: 120,
  cmdsChaffCount: 120,
}
