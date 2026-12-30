import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { GSH301 } from '../weapons/gsh301'
import { SU27_HARDPOINTS } from '../hardpoints/su27_hardpoints'

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

const CL: number[][] = [
  [-0.65,-0.63,-0.60,-0.57,-0.52,-0.44,-0.37],
  [-0.26,-0.23,-0.21,-0.19,-0.17,-0.13,-0.09],
  [ 0.13, 0.14, 0.15, 0.16, 0.15, 0.12, 0.09],
  [ 0.54, 0.56, 0.58, 0.59, 0.54, 0.48, 0.42],
  [ 0.979, 1.000, 1.030, 1.040, 0.959, 0.84, 0.73],
  [ 1.333, 1.353, 1.394, 1.363, 1.230, 1.07, 0.93],
  [ 1.448, 1.428, 1.459, 1.408, 1.275, 1.11, 0.97],
  [ 1.26, 1.21, 1.21, 1.16, 1.07, 0.95, 0.84],
  [ 1.04, 1.00, 0.98, 0.94, 0.88, 0.79, 0.68],
]
// Drag is built from the lift table (see dragModel.ts).
const DRAG: AeroShape = {
  cd0: 0.0190, peakRatio: 2.5, m2Ratio: 1.80, oswald: 0.82,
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

export const SU27: AircraftSpec = {
  id: 'su27',
  displayName: 'Su-27 Flanker-B',
  nation: 'RUS',
  aero: {
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 14.7, 62.0),
    CYbeta: -0.76, Clbeta: -0.07, Cnbeta: 0.13,
    Clp: -0.38, Cmq: -7.2, Cnr: -0.16,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    CLde: [0.285, 0.273, 0.249, 0.216, 0.168],
    CMde: [-0.165,-0.155,-0.135,-0.115,-0.085],
    CLda: [0.126, 0.119, 0.095, 0.067, 0.046],
    CNdr: [-0.042,-0.040,-0.034,-0.026,-0.018],
  },
  // Twin engines, nozzle centres 1.16 m either side of the centreline (from the exterior model).
  engineCount: 2,
  engineLateralArmM: 1.16,
  engine: {
    // 2× Lyulka AL-31F: 74.5 kN dry / 122.6 kN wet each → combined totals below
    maxThrustDryN: 149000,
    maxThrustWetN: 245200,
    idleThrustN: 16000,
    spoolTimeSec: 3.5,
    sfcDry: 1.85e-5, sfcWet: 4.0e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 2.3,
  },
  mass: {
    emptyMassKg: 16380, fuelCapacityKg: 9400,
    wingAreaM2: 62.0, wingspanM: 14.7, macM: 4.7,
    IxxKgM2: 65600, IyyKgM2: 328800, IzzKgM2: 410800, IxzKgM2: 5600,
  },
  hardpoints: SU27_HARDPOINTS,
  maxAoADeg: 30, maxGPositive: 9.0, maxGNegative: -3.0,
  // Pitch is fly-by-wire with a takeoff/landing mode; roll stays mechanical with augmentation, so roll is unchanged.
  landingLaws: { trigger: 'gear', rollScale: 1 },
  gunSpec: GSH301,
  // GSh-301 in the starboard LERX root, right of the canopy.
  gunMuzzleBodyM: [2.6, 1.3, -0.5],
  heatSignatureBaseKW: 70,
  rcsTableM2: [10.0, 16.0, 25.0, 18.0, 8.0, 18.0, 25.0, 16.0],
  // N001 (ESTIMATE).
  radarRangeM: 115_000,
  pilotEyePointM: [4.2, 0, -1.5],
  cockpitFovDeg: 62,
  cmdsFlareCount: 96,
  cmdsChaffCount: 96,
}
