import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { M61A1 } from '../weapons/m61a1'
import { F35A_HARDPOINTS } from '../hardpoints/f35a_hardpoints'

// F-35A Lightning II — 15.67 m length, 10.7 m span, 42.7 m² wing area
// 1× F135-PW-100: 125 kN dry / 191 kN AB; max speed M1.6
const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.62,-0.60,-0.57,-0.54,-0.49,-0.41,-0.34],
  [-0.24,-0.22,-0.20,-0.18,-0.16,-0.12,-0.08],
  [ 0.12, 0.13, 0.14, 0.15, 0.14, 0.11, 0.09],
  [ 0.48, 0.50, 0.52, 0.53, 0.48, 0.42, 0.37],
  [ 0.920, 0.940, 0.960, 0.970, 0.890, 0.78, 0.68],
  [ 1.220, 1.240, 1.260, 1.240, 1.120, 0.97, 0.85],
  [ 1.300, 1.280, 1.300, 1.250, 1.130, 0.99, 0.87],
  [ 1.10, 1.06, 1.06, 1.01, 0.93, 0.82, 0.72],
  [ 0.90, 0.86, 0.84, 0.80, 0.74, 0.66, 0.57],
]

// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0220, peakRatio: 2.6, m2Ratio: 2.10, oswald: 0.80,
  clMax: 1.65, alphaClMaxDeg: 30, cmScale: 0.5,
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

export const F35A: AircraftSpec = {
  id: 'f35a',
  displayName: 'F-35A Lightning II',
  nation: 'USA',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 10.7, 42.7),
    CYbeta: -0.68, Clbeta: -0.07, Cnbeta: 0.11,
    Clp: -0.44, Cmq: -7.8, Cnr: -0.14,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.240, 0.232, 0.210, 0.180, 0.140],
    CMde: [-0.145,-0.135,-0.118,-0.095,-0.070],
    CLda: [0.130, 0.124, 0.098, 0.070, 0.048],
    CNdr: [-0.046,-0.044,-0.036,-0.028,-0.020],
  },
  engine: {
    maxThrustDryN: 125000,
    maxThrustWetN: 191000,
    idleThrustN: 6000,
    spoolTimeSec: 3.5,
    sfcDry: 1.85e-5, sfcWet: 4.0e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 1.55,
  },
  mass: {
    emptyMassKg: 13154, fuelCapacityKg: 8382,
    wingAreaM2: 42.7, wingspanM: 10.7, macM: 3.4,
    IxxKgM2: 28600, IyyKgM2: 138000, IzzKgM2: 173500, IxzKgM2: 2300,
  },
  hardpoints: F35A_HARDPOINTS,
  maxAoADeg: 25, approachAoADeg: 13, maxGPositive: 9.0, maxGNegative: -3.0,
  // Fly-by-wire landing mode on gear down.
  landingLaws: { trigger: 'gear', rollScale: 0.6 },
  gunSpec: M61A1,
  // GAU-22/A in the starboard over-wing fairing, just aft of the canopy.
  gunMuzzleBodyM: [1.6, 0.75, -0.55],
  heatSignatureBaseKW: 22,
  rcsTableM2: [0.08, 0.12, 0.22, 0.14, 0.06, 0.14, 0.22, 0.12],
  // AN/APG-81 (ESTIMATE).
  radarRangeM: 225_000,
  pilotEyePointM: [3.8, 0, -1.25],
  cockpitFovDeg: 70,
  cmdsFlareCount: 72,
  cmdsChaffCount: 72,
}
