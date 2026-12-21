import type { AircraftSpec } from '../../types/aircraft'
import { buildAeroTables, type AeroShape } from './dragModel'
import { A10C_HARDPOINTS } from '../hardpoints/a10c_hardpoints'
import { GAU8 } from '../weapons/gau8'

/**
 * A-10C Thunderbolt II.
 *
 * Provenance. Each figure below is one of three kinds, marked in its comment:
 *  - PUBLISHED: a number from public aircraft data (USAF fact sheet, the
 *    manufacturer's and the type's reference tables). The performance envelope
 *    test (data/aircraft/envelopes.ts) checks the simulated jet against these.
 *  - DERIVED: computed from published figures with the relation in the comment.
 *  - ESTIMATE: no public figure was available; chosen to give plausible
 *    behaviour and tuned against the PUBLISHED checks. Never presented as data.
 *
 * Straight, thick, cambered wing with no leading-edge devices: the lift curve
 * is a modest slope that tops out near 1.5 around 16 degrees and falls away
 * after, rather than the strake-fed plateau of the fighters. Drag-divergence
 * starts early (thick wing), which is what caps level speed near Mach 0.58.
 */

const ALPHA = [-10, -5, 0, 5, 10, 15, 20, 25, 30]
const MACH  = [0.0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0]

// CL[alpha_idx][mach_idx]. ESTIMATE: slope 0.083/deg (Helmbold, AR 6.5, no
// sweep, with a 1.1 body factor), zero-lift angle about -2.7 deg (cambered
// section), CL max about 1.50 at 17 deg.
const CL: number[][] = [
  [-0.60, -0.61, -0.65, -0.55, -0.45, -0.35, -0.28],
  [-0.19, -0.19, -0.21, -0.18, -0.15, -0.12, -0.09],
  [ 0.22,  0.22,  0.24,  0.20,  0.16,  0.12,  0.09],
  [ 0.63,  0.64,  0.68,  0.58,  0.46,  0.35,  0.27],
  [ 1.04,  1.05,  1.11,  0.96,  0.76,  0.58,  0.45],
  [ 1.43,  1.44,  1.46,  1.02,  0.84,  0.68,  0.55],
  [ 1.38,  1.36,  1.30,  0.92,  0.76,  0.62,  0.50],
  [ 1.14,  1.12,  1.04,  0.80,  0.66,  0.55,  0.44],
  [ 0.98,  0.96,  0.90,  0.70,  0.58,  0.48,  0.39],
]

// Drag is built from the lift table (see dragModel.ts).
// ESTIMATE: CD0 0.038 (equivalent flat-plate area about 1.8 m2: bulky nacelles,
// pylon stubs, gun bay), Oswald 0.82, drag divergence at M0.56. CD0 is the knob
// tuned against the published level-speed figure.
const DRAG: AeroShape = {
  cd0: 0.038, peakRatio: 2.4, m2Ratio: 1.8, oswald: 0.82, mdd: 0.56,
}

// Cm[alpha_idx][mach_idx]. ESTIMATE: conventional stable airframe (no relaxed
// stability, no fly-by-wire), static margin near 10 percent.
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

/**
 * Gross-mass to load-factor table. PUBLISHED anchor: +7.33 g symmetric limit at
 * the air-to-surface design gross weight (31,000 lb, 14,100 kg). DERIVED: above
 * that weight the limit follows constant structural load (n x W = constant),
 * 4.49 g at the 23,000 kg (51,000 lb) maximum takeoff weight. The flight
 * manual's own intermediate figures are not available here; this rule is the
 * standard approximation and is labelled as such in the envelope test.
 */
const DESIGN_GROSS_KG = 14100
const DESIGN_G = 7.33
const loadLimit = (massKg: number) => ({ massKg, positiveG: +(DESIGN_G * DESIGN_GROSS_KG / massKg).toFixed(2) })

export const A10C: AircraftSpec = {
  id: 'a10c',
  displayName: 'A-10C Thunderbolt II',
  nation: 'USA',
  aero: {
    // Wing area 47.01 m2 (506 ft2) and span 17.53 m (57 ft 6 in): PUBLISHED.
    ...buildAeroTables({ alpha: ALPHA, mach: MACH, CL, Cm }, DRAG, 17.53, 47.01),
    // ESTIMATE: twin fins and end plates make the A-10 directionally stiff, and
    // the broad straight wing damps roll heavily.
    CYbeta: -0.85, Clbeta: -0.07, Cnbeta: 0.16,
    Clp: -0.50, Cmq: -9.0, Cnr: -0.22,
  },
  controlEffectiveness: {
    machBreakpoints: [0.0, 0.5, 0.9, 1.2, 2.0],
    // ESTIMATE: large elevator and ailerons; the A-10's control power is
    // reversible-manual backed by hydraulics, so it does not fade with Mach
    // the way a supersonic tail does.
    CLde: [0.22, 0.21, 0.19, 0.15, 0.10],
    CMde: [-0.30, -0.29, -0.26, -0.20, -0.14],
    CLda: [0.12, 0.115, 0.105, 0.075, 0.05],
    CNdr: [-0.060, -0.058, -0.050, -0.040, -0.028],
  },
  // Two high-mounted aft-fuselage nacelles, centres about 1.4 m off the centreline (ESTIMATE).
  engineCount: 2,
  engineLateralArmM: 1.4,
  engineClass: 'HIGH_BYPASS_TURBOFAN',
  engine: {
    // 2 x GE TF34-GE-100A, 40.3 kN (9,065 lbf) each at sea-level static:
    // PUBLISHED, 80.6 kN for the pair. Installed thrust is taken as 89 percent
    // of that, 72 kN (ESTIMATE: inlet, bleed and accessory losses, tuned with
    // CD0 so the published level speed and climb rate both hold). No
    // afterburner: wet thrust equals dry, and afterburnerThrottleMin of 1 marks
    // it as absent.
    maxThrustDryN: 72000,
    maxThrustWetN: 72000,
    idleThrustN: 5200,
    // The TF34 is a slow-spooling large fan: about 7 s idle to military (ESTIMATE).
    spoolTimeSec: 7.0,
    // About 0.37 lb/lbf/h at cruise (PUBLISHED), 1.05e-5 kg/(N s).
    sfcDry: 1.05e-5, sfcWet: 1.05e-5,
    afterburnerThrottleMin: 1,
    inletMaxMach: 0.9,
  },
  mass: {
    // Empty 24,959 lb (11,321 kg) and 11,000 lb (4,990 kg) of internal fuel: PUBLISHED.
    emptyMassKg: 11321, fuelCapacityKg: 4990,
    wingAreaM2: 47.01, wingspanM: 17.53,
    // ESTIMATE: derived from the planform, mean geometric chord S/b = 2.68 m.
    macM: 2.8,
    // ESTIMATE: radius of gyration about 2.0 m in roll (nacelles and wing mass
    // spread wide), 3.3 m in pitch, 3.7 m in yaw, from the 13.8 t combat mass.
    IxxKgM2: 50000, IyyKgM2: 150000, IzzKgM2: 190000, IxzKgM2: 2500,
  },
  hardpoints: A10C_HARDPOINTS,
  // No search radar: the radar never runs, and missions and menus word their
  // text for the jet. The targeting pod is carried, so the FLIR page draws it.
  sensors: { radar: false, targetingPod: true },
  // Placard AoA just short of CL max: the A-10 stalls, mildly, near 17 degrees (ESTIMATE).
  maxAoADeg: 16,
  approachAoADeg: 11,
  // +7.33 g at or below the air-to-surface design weight; falls with gross mass.
  maxGPositive: DESIGN_G, maxGNegative: -3.0,
  loadFactorLimits: [
    { massKg: DESIGN_GROSS_KG, positiveG: DESIGN_G },
    loadLimit(16000), loadLimit(18000), loadLimit(20000), loadLimit(23000),
  ],
  // GAU-8/A Avenger in the nose, firing from the bottom barrel on the centreline.
  gunSpec: GAU8,
  // Titanium cockpit tub, redundant manual-reversion flight controls,
  // self-sealing foam-filled tanks, engines in separate nacelles (A10-06).
  damageResilience: 2.2,
  separatedEngines: true,
  gunMuzzleBodyM: [7.3, 0, 0.45],
  // ESTIMATE: very large engines, hot exhaust masked by the tail, but the
  // fan-bypass flow runs cool. Low IR signature for a jet of its size.
  // About 330 kt true, a comfortable cruise (cruise speed 300 kn is PUBLISHED;
  // 170 m/s at 5 000 m is Mach 0.53, inside the 0.58 level-speed limit).
  airStartSpeedMS: 170,
  heatSignatureBaseKW: 22,
  // ESTIMATE: no stealth shaping, big straight wing and twin tails: large side
  // and rear returns. Eight points, nose first, clockwise.
  rcsTableM2: [8, 14, 30, 16, 10, 16, 30, 14],
  // Pilot eye about 2.8 m behind the nose, 1.4 m above the CG, on the centreline (ESTIMATE).
  pilotEyePointM: [4.4, 0, -1.4],
  cockpitFovDeg: 68,
  // ESTIMATE: a typical ALE-40/ALE-47 load, more chaff than flares.
  cmdsFlareCount: 120,
  cmdsChaffCount: 240,
}
