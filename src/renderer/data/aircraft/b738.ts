import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { B738_HARDPOINTS } from '../hardpoints/b738_hardpoints'

/**
 * Boeing 737-800, the just-for-fun airliner.
 *
 * It flies on the same physics as the fighters, with public type data where
 * there is some (PUBLISHED) and tuned guesses elsewhere (ESTIMATE): long
 * slender swept wing, 2.5 g limit, slow roll, slow engines.
 */

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

// CL[alpha_idx][mach_idx]. ESTIMATE: slope 0.095/deg (AR 10, 25 deg sweep),
// zero-lift angle about -2.5 deg, clean CL max about 1.45 near 15 deg.
const CL: number[][] = [
  [-0.72, -0.73, -0.80, -0.60, -0.45, -0.35, -0.28],
  [-0.24, -0.24, -0.27, -0.20, -0.15, -0.12, -0.09],
  [ 0.24,  0.24,  0.27,  0.20,  0.15,  0.12,  0.09],
  [ 0.71,  0.72,  0.79,  0.60,  0.45,  0.35,  0.27],
  [ 1.16,  1.17,  1.20,  0.86,  0.72,  0.57,  0.45],
  [ 1.45,  1.44,  1.34,  0.92,  0.82,  0.68,  0.55],
  [ 1.25,  1.23,  1.15,  0.84,  0.74,  0.62,  0.50],
  [ 1.02,  1.00,  0.95,  0.74,  0.66,  0.55,  0.44],
  [ 0.90,  0.88,  0.84,  0.66,  0.58,  0.48,  0.39],
]

// ESTIMATE: clean transport, supercritical-era wing whose drag rises past Mach 0.79.
const DRAG: AeroShape = { cd0: 0.0195, peakRatio: 5, m2Ratio: 4, oswald: 0.8, mdd: 0.77 }

// Cm[alpha_idx][mach_idx]. ESTIMATE: conventional, comfortably stable.
const Cm: number[][] = [
  [ 0.080,  0.080,  0.080,  0.085,  0.085,  0.07,  0.06],
  [ 0.040,  0.040,  0.040,  0.042,  0.042,  0.035, 0.03],
  [ 0.000,  0.000,  0.000,  0.000,  0.000,  0.000, 0.00],
  [-0.040, -0.040, -0.040, -0.042, -0.042, -0.035,-0.03],
  [-0.080, -0.080, -0.080, -0.085, -0.085, -0.07, -0.06],
  [-0.120, -0.120, -0.120, -0.125, -0.125, -0.10, -0.09],
  [-0.150, -0.150, -0.150, -0.155, -0.155, -0.13, -0.11],
  [-0.170, -0.170, -0.170, -0.175, -0.175, -0.15, -0.13],
  [-0.180, -0.180, -0.180, -0.185, -0.185, -0.16, -0.14],
]

export const B738: AircraftSpec = {
  id: 'b738',
  displayName: 'Boeing 737-800',
  nation: 'USA',
  novelty: true,
  aero: {
    // Span 35.79 m with winglets and wing area 124.6 m2: PUBLISHED.
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 35.79, 124.6),
    CYbeta: -0.9, Clbeta: -0.08, Cnbeta: 0.16,
    Clp: -0.50, Cmq: -12.0, Cnr: -0.24,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.22, 0.21, 0.19, 0.15, 0.10],
    CMde: [-0.32, -0.31, -0.27, -0.20, -0.14],
    CLda: [0.085, 0.080, 0.070, 0.050, 0.035],
    CNdr: [-0.060, -0.058, -0.050, -0.040, -0.028],
  },
  // Engines 4.83 m off the centreline: PUBLISHED.
  engineCount: 2,
  engineLateralArmM: 4.83,
  engineClass: 'HIGH_BYPASS_TURBOFAN',
  engine: {
    // 2 x CFM56-7B26, 117 kN (26,300 lbf) each: PUBLISHED. Taken as 90 percent installed.
    maxThrustDryN: 210000,
    maxThrustWetN: 210000,
    idleThrustN: 12000,
    spoolTimeSec: 6.5,
    sfcDry: 1.07e-5, sfcWet: 1.07e-5,
    afterburnerThrottleMin: 1,
    inletMaxMach: 0.9,
  },
  mass: {
    // Empty 41,413 kg and 20,894 kg of fuel: PUBLISHED. Mean chord 3.96 m.
    emptyMassKg: 41413, fuelCapacityKg: 20894,
    wingAreaM2: 124.6, wingspanM: 35.79,
    macM: 3.96,
    // ESTIMATE, from radii of gyration usual for a twin-engine transport.
    IxxKgM2: 1200000, IyyKgM2: 2400000, IzzKgM2: 3500000, IxzKgM2: 80000,
  },
  hardpoints: B738_HARDPOINTS,
  maxAoADeg: 14,
  approachAoADeg: 8,
  // Transport category limits: PUBLISHED.
  maxGPositive: 2.5, maxGNegative: -1.0,
  // 189 seats, no cannon.
  gunSpec: null,
  hitVolume: { shape: 'SPHERE', radiusM: 11 },
  damageResilience: 2,
  separatedEngines: true,
  airStartSpeedMS: 220,
  heatSignatureBaseKW: 45,
  // ESTIMATE: nothing about it is hidden.
  rcsTableM2: [25, 40, 90, 45, 30, 45, 90, 40],
  // Middle of the flight deck, 3.1 m behind the nose.
  pilotEyePointM: [15.2, 0, -1.35],
  cockpitFovDeg: 68,
  cmdsFlareCount: 60,
  cmdsChaffCount: 60,
}
