import { describe, expect, it } from 'vitest'
import { seekerLockRangeM } from './ActiveRadarSeeker'
import { AIM120B } from '../data/weapons/aim120b'
import { R77 } from '../data/weapons/r77'
import { F16C } from '../data/aircraft/f16c'
import { F22 } from '../data/aircraft/f22'
import { SU27 } from '../data/aircraft/su27'

/**
 * Active seekers used to reach their lock threshold on an F-16 head-on only
 * inside ~2 km, because the radar equation scored a single pulse. These pin
 * the calibrated ranges so a future tweak cannot silently drop them back.
 */
describe('active radar seeker lock range', () => {
  const headOn = (rcsTable: number[]): number => rcsTable[0]!

  it('locks a fighter head-on near its own activation range', () => {
    for (const m of [AIM120B, R77]) {
      const seeker = m.arSeeker!
      const range = seekerLockRangeM(seeker, headOn(F16C.rcsTableM2))
      expect(range, m.id).toBeGreaterThan(seeker.terminalActivationRangeM * 0.75)
      expect(range, m.id).toBeLessThan(seeker.terminalActivationRangeM * 1.5)
    }
  })

  it('sees a big target further and a stealthy one much closer', () => {
    const seeker = AIM120B.arSeeker!
    const f16 = seekerLockRangeM(seeker, headOn(F16C.rcsTableM2))
    expect(seekerLockRangeM(seeker, headOn(SU27.rcsTableM2))).toBeGreaterThan(f16 * 1.4)
    expect(seekerLockRangeM(seeker, headOn(F22.rcsTableM2))).toBeLessThan(f16 * 0.5)
  })
})
