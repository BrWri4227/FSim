/**
 * Random source for gameplay decision rolls (wing pick, flare and chaff
 * seduction). Injectable so a test or a replay can make the rolls reproducible.
 *
 * Identity and visual-only randomness (ids, debris, flicker) stays on the
 * platform source; only rolls that change an outcome go through an Rng.
 *
 * No imports: render-free and server-runnable.
 */

/** Returns a value in [0, 1), like Math.random. */
export type Rng = () => number

/**
 * The platform source, looked up on every call. It must not capture a
 * reference to Math.random: tests that `vi.spyOn(Math, 'random')` after this
 * module loads still control every roll.
 */
export const defaultRng: Rng = () => Math.random()

/**
 * Deterministic 32-bit generator (mulberry32). The same seed gives the same
 * sequence on every platform; values are in [0, 1).
 */
export function createSeededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
