import type { AircraftSpec } from '../../types/aircraft'
import { FA18C } from './fa18c'
import { buildAeroTables, type AeroShape } from './dragModel'
import { FA18E_HARDPOINTS } from '../hardpoints/fa18e_hardpoints'

/**
 * F/A-18E Super Hornet — a larger, heavier development of the Hornet with more
 * powerful F414 engines and a bigger wing. Shares the Hornet aero shape (reuses
 * the F/A-18C aero/control tables and station layout) with scaled mass, thrust and
 * inertia. Flown with the detailed HornetCockpit and animated stick/throttle.
 */
// Bigger, draggier airframe than the C (canted pylons, larger fixed inlets).
const FA18E_DRAG: AeroShape = {
  cd0: 0.0230, peakRatio: 2.7, m2Ratio: 2.10, oswald: 0.82,
  clMax: 1.85, alphaClMaxDeg: 30,  // Cm already relaxed in the C tables it reuses
}

export const FA18E: AircraftSpec = {
  ...FA18C,
  id: 'fa18e',
  displayName: 'F/A-18E Super Hornet',
  hardpoints: FA18E_HARDPOINTS,
  aero: {
    ...FA18C.aero,
    ...buildAeroTables(
      { alpha: FA18C.aero.alphaBreakpointsDeg, mach: FA18C.aero.machBreakpoints, CL: FA18C.aero.CL, Cm: FA18C.aero.Cm },
      FA18E_DRAG, 13.62, 46.45,
    ),
  },
  engine: {
    // 2× GE F414-GE-400: 62.3 kN dry / 97.9 kN wet each → combined totals below
    maxThrustDryN: 124600,
    maxThrustWetN: 195800,
    idleThrustN: 13500,
    spoolTimeSec: 4.2,
    sfcDry: 2.05e-5, sfcWet: 4.7e-5,
    afterburnerThrottleMin: 0.75,
    inletMaxMach: 1.55,
  },
  mass: {
    emptyMassKg: 14552, fuelCapacityKg: 6780,
    wingAreaM2: 46.45, wingspanM: 13.62, macM: 4.0,
    IxxKgM2: 47900, IyyKgM2: 194900, IzzKgM2: 252600, IxzKgM2: 3300,
  },
  // On-speed 7.4–8.8°.
  maxAoADeg: 30, approachAoADeg: 8.1, onSpeedBandDeg: 0.7, maxGPositive: 7.5, maxGNegative: -3.0,
  heatSignatureBaseKW: 48,
  rcsTableM2: [1.1, 2.0, 3.9, 2.4, 1.0, 2.4, 3.9, 2.0],
  // AN/APG-79 (ESTIMATE).
  radarRangeM: 150_000,
  pilotEyePointM: [3.8, 0, -1.3],
  cockpitFovDeg: 64,
  cmdsFlareCount: 60,
  cmdsChaffCount: 120,
}
