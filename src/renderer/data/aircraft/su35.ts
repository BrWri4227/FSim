import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { GSH301 } from '../weapons/gsh301'
import { SU35_HARDPOINTS } from '../hardpoints/su35_hardpoints'

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.66,-0.64,-0.61,-0.58,-0.53,-0.45,-0.38],
  [-0.27,-0.24,-0.22,-0.20,-0.18,-0.14,-0.10],
  [ 0.14, 0.15, 0.16, 0.17, 0.16, 0.13, 0.10],
  [ 0.56, 0.58, 0.60, 0.61, 0.56, 0.50, 0.44],
  [ 1.000, 1.020, 1.051, 1.061, 0.979, 0.86, 0.75],
  [ 1.353, 1.374, 1.415, 1.384, 1.251, 1.09, 0.95],
  [ 1.479, 1.459, 1.489, 1.438, 1.306, 1.14, 1.00],
  [ 1.28, 1.23, 1.23, 1.18, 1.09, 0.97, 0.86],
  [ 1.06, 1.02, 1.00, 0.96, 0.90, 0.81, 0.70],
]
// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0190, peakRatio: 2.6, m2Ratio: 1.80, oswald: 0.82,
  clMax: 1.75, alphaClMaxDeg: 30, cmScale: 0.5,
}
const Cm: number[][] = [
  [ 0.03, 0.03, 0.03, 0.04, 0.04, 0.03, 0.02],
  [ 0.01, 0.01, 0.01, 0.02, 0.02, 0.01, 0.01],
  [ 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
  [-0.01,-0.01,-0.01,-0.02,-0.02,-0.01,-0.01],
  [-0.03,-0.03,-0.03,-0.04,-0.04,-0.03,-0.02],
  [-0.05,-0.05,-0.05,-0.06,-0.06,-0.05,-0.04],
  [-0.07,-0.07,-0.07,-0.08,-0.08,-0.07,-0.06],
  [-0.09,-0.09,-0.09,-0.10,-0.10,-0.09,-0.08],
  [-0.11,-0.11,-0.11,-0.12,-0.12,-0.11,-0.10],
]

export const SU35: AircraftSpec = {
  id: 'su35',
  displayName: 'Su-35S Flanker-E',
  nation: 'RUS',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 14.75, 62.0),
    CYbeta: -0.78, Clbeta: -0.08, Cnbeta: 0.14,
    Clp: -0.37, Cmq: -7.0, Cnr: -0.17,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.294, 0.282, 0.255, 0.222, 0.174],
    CMde: [-0.170,-0.160,-0.140,-0.120,-0.090],
    CLda: [0.133, 0.126, 0.102, 0.074, 0.049],
    CNdr: [-0.044,-0.042,-0.036,-0.028,-0.020],
  },
  // Twin engines, nozzle centres 1.16 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 1.16,
  engine: {
    // 2× Saturn AL-41F1S: 86.3 kN dry / 142.2 kN wet each → combined totals below
    maxThrustDryN: 172600,
    maxThrustWetN: 284400,
    idleThrustN: 18000,
    spoolTimeSec: 3.0,
    sfcDry: 1.75e-5, sfcWet: 3.9e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 2.2,
  },
  mass: {
    emptyMassKg: 18400, fuelCapacityKg: 11500,
    wingAreaM2: 62.0, wingspanM: 14.75, macM: 4.7,
    IxxKgM2: 75700, IyyKgM2: 375300, IzzKgM2: 469700, IxzKgM2: 6400,
  },
  hardpoints: SU35_HARDPOINTS,
  maxAoADeg: 30, maxGPositive: 9.0, maxGNegative: -3.0,
  // Fly-by-wire landing mode on gear down.
  landingLaws: { trigger: 'gear', rollScale: 0.6 },
  thrustVectoring: '3d',
  gunSpec: GSH301,
  // GSh-301 in the starboard LERX root, right of the canopy.
  gunMuzzleBodyM: [2.6, 1.3, -0.5],
  heatSignatureBaseKW: 75,
  rcsTableM2: [4.0, 7.0, 14.0, 8.0, 3.5, 8.0, 14.0, 7.0],
  // N035 Irbis-E, in a normal wide search (ESTIMATE).
  radarRangeM: 200_000,
  pilotEyePointM: [4.2, 0, -1.5],
  cockpitFovDeg: 62,
  cmdsFlareCount: 128,
  cmdsChaffCount: 128,
}
