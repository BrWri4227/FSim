import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { GSH301 } from '../weapons/gsh301'
import { SU57_HARDPOINTS } from '../hardpoints/su57_hardpoints'

// Su-57 Felon — 19.8 m length, 14.0 m span, ~78.8 m² wing area
// 2× AL-41F1 (izdeliye 117, the in-service engine): 88.3 kN dry / 147.1 kN AB
// each. Limited supercruise (~M1.2) and ~M2.0 top speed. 3D TVC.
const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.67,-0.65,-0.62,-0.59,-0.54,-0.46,-0.39],
  [-0.28,-0.25,-0.23,-0.21,-0.18,-0.14,-0.10],
  [ 0.15, 0.16, 0.17, 0.18, 0.17, 0.14, 0.11],
  [ 0.55, 0.57, 0.59, 0.60, 0.55, 0.49, 0.43],
  [ 1.010, 1.030, 1.060, 1.070, 0.990, 0.87, 0.76],
  [ 1.360, 1.380, 1.410, 1.390, 1.260, 1.10, 0.96],
  [ 1.490, 1.470, 1.500, 1.450, 1.320, 1.15, 1.01],
  [ 1.29, 1.24, 1.24, 1.19, 1.10, 0.98, 0.87],
  [ 1.07, 1.03, 1.01, 0.97, 0.91, 0.82, 0.71],
]

// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0160, peakRatio: 2.25, m2Ratio: 1.75, oswald: 0.82,
  clMax: 1.85, alphaClMaxDeg: 30, cmScale: 0.5,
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

export const SU57: AircraftSpec = {
  id: 'su57',
  displayName: 'Su-57 Felon',
  nation: 'RUS',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 14.0, 78.8),
    CYbeta: -0.76, Clbeta: -0.08, Cnbeta: 0.13,
    Clp: -0.36, Cmq: -7.2, Cnr: -0.16,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.300, 0.288, 0.260, 0.228, 0.178],
    CMde: [-0.175,-0.165,-0.145,-0.122,-0.092],
    CLda: [0.138, 0.130, 0.106, 0.078, 0.052],
    CNdr: [-0.046,-0.044,-0.036,-0.028,-0.020],
  },
  // Twin engines, nozzle centres 1.45 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 1.45,
  engine: {
    maxThrustDryN: 176600,
    maxThrustWetN: 294200,
    idleThrustN: 9500,
    spoolTimeSec: 2.8,
    sfcDry: 1.72e-5, sfcWet: 3.85e-5,
    afterburnerThrottleMin: 0.72,
    inletMaxMach: 2.0,
  },
  mass: {
    emptyMassKg: 18000, fuelCapacityKg: 10300,
    wingAreaM2: 78.8, wingspanM: 14.0, macM: 4.6,
    IxxKgM2: 65300, IyyKgM2: 303000, IzzKgM2: 383500, IxzKgM2: 5200,
  },
  hardpoints: SU57_HARDPOINTS,
  maxAoADeg: 30, maxGPositive: 9.0, maxGNegative: -3.0,
  // Fly-by-wire landing mode on gear down.
  landingLaws: { trigger: 'gear', rollScale: 0.6 },
  thrustVectoring: '3d',
  gunSpec: GSH301,
  // GSh-301 in the starboard wing-root / LEVCON fairing.
  gunMuzzleBodyM: [2.2, 1.4, -0.5],
  heatSignatureBaseKW: 28,
  rcsTableM2: [0.15, 0.25, 0.50, 0.30, 0.12, 0.30, 0.50, 0.25],
  // N036 (ESTIMATE).
  radarRangeM: 240_000,
  pilotEyePointM: [4.5, 0, -1.45],
  cockpitFovDeg: 64,
  cmdsFlareCount: 128,
  cmdsChaffCount: 128,
}
