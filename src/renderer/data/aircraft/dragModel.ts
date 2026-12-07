import type { AeroTable } from '../../types/aircraft'
import { interp2D } from '../../utils/TableLookup'

/**
 * Parametric drag build-up shared by every airframe.
 *
 * The hand-written CD tables under-predicted drag-due-to-lift by ~3× (an
 * effective span efficiency of a sailplane), so every jet could sustain 9 G at
 * 15 000 ft and bled almost no energy in a hard turn. Drag is now built from the
 * airframe's own lift table with textbook relations:
 *
 *   CD = CD0(M) + K(M)·(CL − CLmd)² + separation
 *
 * - CD0(M): flat subsonic zero-lift drag, a transonic drag rise from the
 *   drag-divergence Mach to a peak just past M1.1, then a slow supersonic decline.
 * - K(M): subsonic 1/(π·e·AR) with the jet's real aspect ratio; supersonic it
 *   becomes the zero-suction value 1/CLα, read from the lift table's own slope.
 * - Separation: past ~12° AoA leading-edge suction is lost and drag climbs
 *   toward CL·tanα (lift vector tilted back), which is what makes a high-alpha
 *   pull bleed speed the way real jets do.
 */
export interface AeroShape {
  /** Subsonic clean zero-lift drag coefficient. */
  cd0: number
  /** Peak transonic CD0 (near M1.1–1.2) as a multiple of `cd0`. */
  peakRatio: number
  /** CD0 at M2.0 as a multiple of `cd0`. */
  m2Ratio: number
  /** Oswald span efficiency (subsonic, leading-edge devices scheduled). */
  oswald: number
  /** Drag-divergence Mach. Default 0.86. */
  mdd?: number
  /**
   * Low-speed maximum lift coefficient and the AoA it occurs at. Strake/LEX
   * vortex lift keeps modern fighters gaining lift well past the 15–20° where a
   * plain wing stalls, so the lift curve above 15° is rebuilt to rise to this
   * peak (keeping the source table's Mach trend). Omit to use the table as-is.
   */
  clMax?: number
  alphaClMaxDeg?: number
  /**
   * Subsonic pitch-stability scale applied to the Cm table. Fly-by-wire jets
   * are built with relaxed (near-neutral) static stability so the tail can hold
   * them at the AoA limit; the legacy tables carried the stiffness of a stable
   * 1960s airframe, so full stick topped out near 15° AoA and ~6 G at 350 kt.
   * Supersonic the aerodynamic centre moves aft and stability returns, so the
   * scale fades back to 1 by M1.2 (which is why jets turn worse supersonic).
   */
  cmScale?: number
}

/** Finer Mach grid so the transonic drag rise isn't smeared across 0.9 → 1.2. */
export const AERO_MACH = [0.0, 0.3, 0.6, 0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.4, 1.6, 2.0, 2.5]

const D2R = Math.PI / 180

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

export function zeroLiftDrag(p: AeroShape, mach: number): number {
  const mdd = p.mdd ?? 0.86
  const peakM = 1.15
  if (mach <= mdd) return p.cd0
  if (mach <= peakM) return p.cd0 * (1 + (p.peakRatio - 1) * smoothstep(mdd, peakM, mach))
  if (mach <= 2.0) {
    const t = (mach - peakM) / (2.0 - peakM)
    return p.cd0 * (p.peakRatio + (p.m2Ratio - p.peakRatio) * t)
  }
  return p.cd0 * p.m2Ratio * (1 - 0.06 * (mach - 2.0))
}

/**
 * Rebuild the lift curve above 15° AoA so it rises (sine-shaped, as vortex lift
 * builds) to `clMax` at `alphaClMaxDeg`, then falls gently. The source table's
 * Mach dependence at each AoA is kept as a ratio to its low-speed value, so lift
 * still degrades transonic/supersonic the way the original data did.
 */
function rebuildHighAlphaLift(alpha: number[], CL: number[][], p: AeroShape): void {
  if (p.clMax === undefined) return
  const i15 = alpha.indexOf(15)
  if (i15 < 0) return
  const aPk = p.alphaClMaxDeg ?? 30
  const base15 = CL[i15]!
  const cl15Low = base15[0]!
  for (let ai = i15 + 1; ai < alpha.length; ai++) {
    const a = alpha[ai]!
    const lowNew = a <= aPk
      ? cl15Low + (p.clMax - cl15Low) * Math.sin((Math.PI / 2) * (a - 15) / (aPk - 15))
      : p.clMax - 0.02 * (a - aPk)
    const row = CL[ai]!
    const rowLow = row[0]!
    CL[ai] = row.map((v, mi) => {
      const machRatio = rowLow > 0 ? v / rowLow : 1
      return +(base15[mi]! + (lowNew - cl15Low) * machRatio).toFixed(4)
    })
  }
}

interface SourceTables {
  alpha: number[]
  mach: number[]
  CL: number[][]
  Cm: number[][]
}

/**
 * Resample the airframe's CL/Cm tables onto {@link AERO_MACH} and build a
 * matching CD table. Returns the table fields of an {@link AeroTable}.
 */
export function buildAeroTables(
  src: SourceTables,
  drag: AeroShape,
  wingspanM: number,
  wingAreaM2: number,
): Pick<AeroTable, 'alphaBreakpointsDeg' | 'machBreakpoints' | 'CL' | 'CD' | 'Cm' | 'pitchGearingLinear'> {
  const alpha = src.alpha
  const mach = AERO_MACH
  const AR = (wingspanM * wingspanM) / wingAreaM2
  const k0 = 1 / (Math.PI * drag.oswald * AR)
  const i0 = alpha.indexOf(0)
  const i10 = alpha.indexOf(10)

  const CL = alpha.map(a => mach.map(m => interp2D(src.alpha, src.mach, src.CL, a, m)))
  rebuildHighAlphaLift(alpha, CL, drag)
  const cmSub = drag.cmScale ?? 1
  const Cm = alpha.map(a => mach.map(m => {
    const k = cmSub + (1 - cmSub) * smoothstep(0.9, 1.2, m)
    return +(interp2D(src.alpha, src.mach, src.Cm, a, m) * k).toFixed(4)
  }))

  const CD = alpha.map((a, ai) => mach.map((m, mi) => {
    const cl = CL[ai]![mi]!
    const clmd = i0 >= 0 ? CL[i0]![mi]! : 0
    // Supersonic zero-suction K from the table's own lift-curve slope.
    const clAlphaPerRad = (i0 >= 0 && i10 >= 0)
      ? (CL[i10]![mi]! - CL[i0]![mi]!) / (10 * D2R)
      : 4
    const kSup = Math.max(k0, 1 / Math.max(clAlphaPerRad, 1.5))
    const k = k0 + (kSup - k0) * smoothstep(0.85, 1.2, m)

    const cdi = k * (cl - clmd) * (cl - clmd)
    const aAbs = Math.abs(a)
    const sep = smoothstep(12, 28, aAbs)
    const cdTilt = 0.92 * Math.abs(cl) * Math.tan(aAbs * D2R)
    const cdLift = cdi + sep * Math.max(0, cdTilt - cdi)
    return +(zeroLiftDrag(drag, m) + cdLift).toFixed(4)
  }))

  const tables = { alphaBreakpointsDeg: alpha, machBreakpoints: mach, CL, CD, Cm }
  // Relaxed stability makes the airframe twice as responsive per degree of
  // elevator; soften the stick centre by the same factor so small inputs (and
  // the AI's altitude-hold loops) feel unchanged.
  return drag.cmScale !== undefined ? { ...tables, pitchGearingLinear: drag.cmScale } : tables
}
