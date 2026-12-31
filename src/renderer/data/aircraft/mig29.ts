import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { GSH301 } from '../weapons/gsh301'
import { MIG29_HARDPOINTS } from '../hardpoints/mig29_hardpoints'

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.63,-0.61,-0.58,-0.55,-0.50,-0.42,-0.35],
  [-0.24,-0.21,-0.19,-0.17,-0.15,-0.11,-0.07],
  [ 0.11, 0.12, 0.13, 0.14, 0.13, 0.10, 0.07],
  [ 0.51, 0.53, 0.55, 0.56, 0.51, 0.45, 0.39],
  [ 0.938, 0.959, 0.989, 1.000, 0.918, 0.80, 0.70],
  [ 1.281, 1.302, 1.333, 1.302, 1.169, 1.01, 0.88],
  [ 1.377, 1.357, 1.377, 1.326, 1.193, 1.04, 0.91],
  [ 1.18, 1.13, 1.13, 1.08, 0.99, 0.88, 0.77],
  [ 0.96, 0.92, 0.90, 0.86, 0.80, 0.71, 0.61],
]
// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0200, peakRatio: 2.5, m2Ratio: 1.85, oswald: 0.80,
  clMax: 1.7, alphaClMaxDeg: 30, cmScale: 0.6,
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

export const MIG29: AircraftSpec = {
  id: 'mig29',
  displayName: 'MiG-29A Fulcrum',
  nation: 'RUS',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 11.36, 38.06),
    CYbeta: -0.68, Clbeta: -0.07, Cnbeta: 0.11,
    Clp: -0.43, Cmq: -7.9, Cnr: -0.14,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.246, 0.237, 0.216, 0.186, 0.144],
    CMde: [-0.140,-0.130,-0.115,-0.095,-0.070],
    CLda: [0.133, 0.126, 0.098, 0.070, 0.046],
    CNdr: [-0.046,-0.044,-0.036,-0.028,-0.020],
  },
  // Twin engines, nozzle centres 1.00 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 1.0,
  engine: {
    // 2× Klimov RD-33 Ser.3: 49.4 kN dry / 81.4 kN wet each → combined totals below
    maxThrustDryN: 98800,
    maxThrustWetN: 162800,
    idleThrustN: 12000,
    spoolTimeSec: 4.0,
    sfcDry: 2.0e-5, sfcWet: 4.4e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 2.2,
  },
  mass: {
    emptyMassKg: 10900, fuelCapacityKg: 3500,
    wingAreaM2: 38.06, wingspanM: 11.36, macM: 3.74,
    IxxKgM2: 23500, IyyKgM2: 123000, IzzKgM2: 152600, IxzKgM2: 2100,
  },
  hardpoints: MIG29_HARDPOINTS,
  maxAoADeg: 28, maxGPositive: 9.0, maxGNegative: -3.0,
  gunSpec: GSH301,
  // GSh-301 in the port LERX root, left of the windscreen.
  gunMuzzleBodyM: [2.4, -0.85, -0.45],
  heatSignatureBaseKW: 50,
  rcsTableM2: [5.0, 8.0, 14.0, 8.5, 3.5, 8.5, 14.0, 8.0],
  // N019 (ESTIMATE).
  radarRangeM: 80_000,
  pilotEyePointM: [3.6, 0, -1.3],
  cockpitFovDeg: 62,
  cmdsFlareCount: 60,
  cmdsChaffCount: 60,
}
