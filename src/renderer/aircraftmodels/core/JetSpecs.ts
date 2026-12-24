import { F16_PAINT } from '../f16c/F16Paint'
import { spec as f15c } from '../specs/f15c'
import { spec as fa18c } from '../specs/fa18c'
import { spec as fa18e } from '../specs/fa18e'
import { spec as mig29 } from '../specs/mig29'
import { spec as su27 } from '../specs/su27'
import { spec as su35 } from '../specs/su35'
import { spec as f22 } from '../specs/f22'
import { spec as f35a } from '../specs/f35a'
import { spec as su57 } from '../specs/su57'
import { spec as a10c } from '../specs/a10c'
import type { PaintScheme } from './JetPaint'

export type DetailedJetId = 'f15c' | 'f16c' | 'fa18c' | 'fa18e' | 'mig29' | 'su27' | 'su35' | 'f22' | 'f35a' | 'su57' | 'a10c'

/** What the detailed version of a jet adds to its code-built shape. */
export interface JetSpec {
  paint: PaintScheme
  /** The cockpit is laid out round the F-16's seat; this moves it, metres up and aft. */
  seat: readonly [number, number]
  /** Width of the cockpit opening against the F-16's. */
  wide: number
  nozzle: { style: 'petals' | 'serrated' | 'smooth' | 'flat'; petals: number }
  goldGlass?: boolean
  /** False for a jet whose pilot reads everything off the helmet. */
  hud?: boolean
  /** Keep accent-coloured parts plain instead of painting them from the atlas. */
  plainAccents?: boolean
}

export const JET_SPECS: Record<DetailedJetId, JetSpec> = {
  f16c: { paint: F16_PAINT, seat: [0, 0], wide: 1, nozzle: { style: 'petals', petals: 15 }, plainAccents: true },
  f15c, fa18c, fa18e, mig29, su27, su35, f22, f35a, su57, a10c,
}

export const DETAILED_JETS = Object.keys(JET_SPECS) as DetailedJetId[]
