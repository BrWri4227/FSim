import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { M61A1 } from '../weapons/m61a1'
import { F22_HARDPOINTS } from '../hardpoints/f22_hardpoints'

// F-22A Raptor — 18.92 m length, 13.56 m span, 78.04 m² wing area
// 2× F119-PW-100: 116 kN dry / 156 kN AB each; supercruise ~M1.5+
const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.68,-0.65,-0.62,-0.58,-0.52,-0.44,-0.36],
  [-0.28,-0.25,-0.22,-0.20,-0.17,-0.13,-0.09],
  [ 0.15, 0.16, 0.17, 0.18, 0.17, 0.14, 0.11],
  [ 0.54, 0.56, 0.58, 0.60, 0.55, 0.49, 0.43],
  [ 1.020, 1.040, 1.070, 1.080, 1.000, 0.88, 0.77],
  [ 1.380, 1.400, 1.430, 1.410, 1.280, 1.12, 0.98],
  [ 1.520, 1.500, 1.530, 1.480, 1.350, 1.18, 1.04],
  [ 1.32, 1.27, 1.27, 1.22, 1.13, 1.00, 0.89],
  [ 1.08, 1.04, 1.02, 0.98, 0.92, 0.83, 0.72],
]

// Lower supersonic drag than 4th gen — supercruise capability
// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0155, peakRatio: 2.2, m2Ratio: 1.75, oswald: 0.82,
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

export const F22: AircraftSpec = {
  id: 'f22',
  displayName: 'F-22A Raptor',
  nation: 'USA',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 13.56, 78.04),
    CYbeta: -0.72, Clbeta: -0.07, Cnbeta: 0.13,
    Clp: -0.42, Cmq: -8.5, Cnr: -0.16,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.310, 0.298, 0.270, 0.235, 0.185],
    CMde: [-0.180,-0.170,-0.150,-0.125,-0.095],
    CLda: [0.150, 0.142, 0.115, 0.085, 0.058],
    CNdr: [-0.048,-0.046,-0.038,-0.030,-0.022],
  },
  // Twin engines, nozzle centres 0.60 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 0.6,
  engine: {
    maxThrustDryN: 232000,
    maxThrustWetN: 312000,
    idleThrustN: 8000,
    spoolTimeSec: 3.0,
    sfcDry: 1.7e-5, sfcWet: 3.8e-5,
    afterburnerThrottleMin: 0.70,
    inletMaxMach: 2.2,
  },
  mass: {
    emptyMassKg: 19700, fuelCapacityKg: 8200,
    wingAreaM2: 78.04, wingspanM: 13.56, macM: 4.5,
    IxxKgM2: 63000, IyyKgM2: 276000, IzzKgM2: 352900, IxzKgM2: 4700,
  },
  hardpoints: F22_HARDPOINTS,
  maxAoADeg: 26, maxGPositive: 9.0, maxGNegative: -3.0,
  // Fly-by-wire landing mode on gear down.
  landingLaws: { trigger: 'gear', rollScale: 0.6 },
  thrustVectoring: 'pitch',
  gunSpec: M61A1,
  // M61A2 in the starboard wing-root fairing above the right intake.
  gunMuzzleBodyM: [1.4, 1.35, -0.55],
  heatSignatureBaseKW: 18,
  rcsTableM2: [0.05, 0.08, 0.15, 0.10, 0.04, 0.10, 0.15, 0.08],
  // AN/APG-77 (ESTIMATE).
  radarRangeM: 300_000,
  pilotEyePointM: [4.5, 0, -1.35],
  cockpitFovDeg: 66,
  cmdsFlareCount: 96,
  cmdsChaffCount: 96,
}
