import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { M61A1 } from '../weapons/m61a1'
import { FA18C_HARDPOINTS } from '../hardpoints/fa18c_hardpoints'

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.62,-0.60,-0.57,-0.54,-0.49,-0.41,-0.34],
  [-0.24,-0.21,-0.19,-0.17,-0.15,-0.11,-0.07],
  [ 0.11, 0.12, 0.13, 0.14, 0.13, 0.10, 0.08],
  [ 0.52, 0.54, 0.56, 0.57, 0.52, 0.46, 0.40],
  [ 0.969, 0.989, 1.020, 1.030, 0.949, 0.82, 0.72],
  [ 1.333, 1.353, 1.384, 1.353, 1.210, 1.05, 0.92],
  [ 1.428, 1.408, 1.428, 1.377, 1.244, 1.08, 0.95],
  [ 1.20, 1.15, 1.15, 1.10, 1.01, 0.90, 0.80],
  [ 0.98, 0.94, 0.92, 0.88, 0.82, 0.73, 0.63],
]
// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0210, peakRatio: 2.6, m2Ratio: 2.00, oswald: 0.82,
  clMax: 1.85, alphaClMaxDeg: 30, cmScale: 0.55,
}
const Cm: number[][] = [
  [ 0.05, 0.05, 0.05, 0.06, 0.06, 0.05, 0.04],
  [ 0.02, 0.02, 0.02, 0.03, 0.03, 0.02, 0.01],
  [ 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
  [-0.02,-0.02,-0.02,-0.03,-0.03,-0.02,-0.01],
  [-0.05,-0.05,-0.05,-0.06,-0.06,-0.05,-0.04],
  [-0.07,-0.07,-0.07,-0.08,-0.08,-0.07,-0.06],
  [-0.09,-0.09,-0.09,-0.10,-0.10,-0.09,-0.08],
  [-0.11,-0.11,-0.11,-0.12,-0.12,-0.11,-0.10],
  [-0.13,-0.13,-0.13,-0.14,-0.14,-0.13,-0.12],
]

export const FA18C: AircraftSpec = {
  id: 'fa18c',
  displayName: 'F/A-18C Hornet',
  nation: 'USA',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 11.43, 37.16),
    CYbeta: -0.72, Clbeta: -0.09, Cnbeta: 0.13,
    Clp: -0.42, Cmq: -7.8, Cnr: -0.16,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.276, 0.264, 0.240, 0.210, 0.162],
    CMde: [-0.155,-0.145,-0.125,-0.105,-0.080],
    CLda: [0.147, 0.140, 0.112, 0.084, 0.056],
    CNdr: [-0.048,-0.046,-0.038,-0.030,-0.022],
  },
  // Twin engines, nozzle centres 0.52 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 0.52,
  engine: {
    // 2× GE F404-GE-402: 57.8 kN dry / 78.7 kN wet each → combined totals below
    maxThrustDryN: 97900,
    maxThrustWetN: 158400,
    idleThrustN: 12000,
    spoolTimeSec: 4.5,
    sfcDry: 2.1e-5, sfcWet: 4.8e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 1.75,
  },
  mass: {
    emptyMassKg: 10433, fuelCapacityKg: 4925,
    wingAreaM2: 37.16, wingspanM: 11.43, macM: 3.51,
    IxxKgM2: 24300, IyyKgM2: 121700, IzzKgM2: 152100, IxzKgM2: 2100,
  },
  hardpoints: FA18C_HARDPOINTS,
  // On-speed 7.4–8.8°.
  maxAoADeg: 30, approachAoADeg: 8.1, onSpeedBandDeg: 0.7, maxGPositive: 7.5, maxGNegative: -3.0,
  // Powered-approach (PA) laws come in with the flaps, not the gear. The E inherits this.
  landingLaws: { trigger: 'flaps', rollScale: 0.7 },
  gunSpec: M61A1,
  // M61A1 on top of the nose, ahead of the windscreen, on the centreline.
  gunMuzzleBodyM: [5.2, 0.0, -0.4],
  heatSignatureBaseKW: 40,
  rcsTableM2: [1.0, 1.8, 3.5, 2.2, 0.9, 2.2, 3.5, 1.8],
  // AN/APG-73 (ESTIMATE).
  radarRangeM: 110_000,
  pilotEyePointM: [3.8, 0, -1.3],
  cockpitFovDeg: 64,
  cmdsFlareCount: 60,
  cmdsChaffCount: 120,
}
