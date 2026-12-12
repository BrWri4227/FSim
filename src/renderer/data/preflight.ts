/**
 * Preflight configuration — the things a pilot sets on the ground that are not
 * which missile hangs where: how much gas to take, how to split the dispenser
 * between flares and chaff, which countermeasure program is armed for the
 * first engagement, and when the jet should call bingo.
 *
 * Each one is a trade the sim already models: fuel is mass, the dispenser has a
 * fixed number of cartridge slots, and a bingo call is only useful if it fits
 * the mission's distances.
 */
import type { AircraftSpec } from '../types/aircraft'
import { CMDS_PROGRAMS, type CMDSMode } from '../avionics/CMDSProgrammer'

export interface PreflightConfig {
  /** Internal fuel at engine start, as a fraction of capacity. */
  fuelFraction: number
  /**
   * Share of the dispenser loaded with flares; the rest is chaff. Null keeps
   * each airframe's stock split (most are even, the Hornets favour chaff).
   */
  flareShare: number | null
  /** Total fuel (internal + external) at which the jet calls bingo, as a fraction of internal capacity. */
  bingoFraction: number
  /** Index into {@link CMDS_PROGRAMS} armed at start. */
  cmdsProgram: number
  cmdsMode: CMDSMode
}

export const MIN_FUEL_FRACTION = 0.3

export const BINGO_FRACTIONS: readonly number[] = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4]

export const DEFAULT_PREFLIGHT: PreflightConfig = {
  fuelFraction: 1,
  flareShare: null,
  bingoFraction: 0.2,
  cmdsProgram: 0,
  cmdsMode: 'MAN',
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Settings come from hand-editable storage: coerce rather than trust. */
export function sanitizePreflight(raw: unknown): PreflightConfig {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof PreflightConfig, unknown>>
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback
  const bingo = num(o.bingoFraction, DEFAULT_PREFLIGHT.bingoFraction)
  return {
    fuelFraction: clamp(num(o.fuelFraction, DEFAULT_PREFLIGHT.fuelFraction), MIN_FUEL_FRACTION, 1),
    flareShare: typeof o.flareShare === 'number' && Number.isFinite(o.flareShare) ? clamp(o.flareShare, 0, 1) : null,
    // Snap to the offered steps so the select always has a matching option.
    bingoFraction: BINGO_FRACTIONS.reduce((best, f) => Math.abs(f - bingo) < Math.abs(best - bingo) ? f : best),
    cmdsProgram: clamp(Math.round(num(o.cmdsProgram, 0)), 0, CMDS_PROGRAMS.length - 1),
    cmdsMode: o.cmdsMode === 'SEMI' ? 'SEMI' : 'MAN',
  }
}

/**
 * Split the dispenser between flares and chaff.
 *
 * The airframe's spec gives a stock flare and chaff count; their sum is the
 * number of cartridge slots, and that total is what the pilot divides up.
 * Flares go in pairs (one per side), so the flare count is kept even.
 */
export function splitCountermeasures(spec: AircraftSpec, flareShare: number | null): { flares: number; chaff: number } {
  const stockFlares = spec.cmdsFlareCount ?? 120
  const stockChaff = spec.cmdsChaffCount ?? 120
  if (flareShare === null) return { flares: stockFlares, chaff: stockChaff }
  const total = stockFlares + stockChaff
  const flares = Math.round((total * clamp(flareShare, 0, 1)) / 2) * 2
  return { flares, chaff: total - flares }
}

/** Default flare share for an airframe: whatever its stock load is. */
export function stockFlareShare(spec: AircraftSpec): number {
  const f = spec.cmdsFlareCount ?? 120
  const c = spec.cmdsChaffCount ?? 120
  return f / Math.max(1, f + c)
}
