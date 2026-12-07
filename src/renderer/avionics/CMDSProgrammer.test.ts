import { describe, expect, it } from 'vitest'
import { CMDSProgrammer, CMDS_PROGRAMS, MWS_TRIGGER_RANGE_M } from './CMDSProgrammer'

const DT = 1 / 60

/** Run the programmer for `sec` and count releases. */
function run(p: CMDSProgrammer, sec: number, held = { flare: false, chaff: false }): { flares: number; chaff: number } {
  let flares = 0, chaff = 0
  for (let t = 0; t < sec; t += DT) {
    const r = p.update(DT, held)
    if (r.flare) flares++
    if (r.chaff) chaff++
  }
  return { flares, chaff }
}

describe('CMDSProgrammer', () => {
  it('P1 held behaves like the old hold-to-dispense: a pair every half second', () => {
    const p = new CMDSProgrammer()
    expect(run(p, 2.0, { flare: true, chaff: false }).flares).toBe(4)
  })

  it('one press of P2 runs the whole burst, then stops', () => {
    const p = new CMDSProgrammer()
    p.cycleProgram()
    expect(p.program.name).toBe('P2 BRST')
    p.update(DT, { flare: true, chaff: false }) // tap
    const after = run(p, 3.0)
    expect(1 + after.flares).toBe(CMDS_PROGRAMS[1]!.flarePairs)
    expect(p.running).toBe(false)
  })

  it('MAN mode ignores the missile warning', () => {
    const p = new CMDSProgrammer()
    p.notifyThreats([{ id: 'm1', positionNED: [3000, 0, 0], guidance: 'IR' }], [0, 0, 0])
    expect(run(p, 1)).toEqual({ flares: 0, chaff: 0 })
  })

  it('SEMI mode answers an IR shot with flares and a radar shot with chaff, once each', () => {
    const p = new CMDSProgrammer()
    p.cycleMode()
    expect(p.mode).toBe('SEMI')
    const threats = [
      { id: 'ir', positionNED: [3000, 0, 0] as [number, number, number], guidance: 'IR' as const },
      { id: 'arh', positionNED: [0, 4000, 0] as [number, number, number], guidance: 'RADAR' as const },
    ]
    p.notifyThreats(threats, [0, 0, 0])
    expect(run(p, 1)).toEqual({ flares: 1, chaff: 1 })
    // The same missiles still inbound next tick must not re-trigger.
    p.notifyThreats(threats, [0, 0, 0])
    expect(run(p, 1)).toEqual({ flares: 0, chaff: 0 })
  })

  it('SEMI mode waits until the missile is inside MWS range', () => {
    const p = new CMDSProgrammer()
    p.cycleMode()
    const far = { id: 'm', positionNED: [MWS_TRIGGER_RANGE_M + 500, 0, 0] as [number, number, number] }
    p.notifyThreats([far], [0, 0, 0])
    expect(run(p, 1)).toEqual({ flares: 0, chaff: 0 })
    p.notifyThreats([{ ...far, positionNED: [MWS_TRIGGER_RANGE_M - 500, 0, 0] }], [0, 0, 0])
    // Unknown seeker type: both halves run.
    expect(run(p, 1)).toEqual({ flares: 1, chaff: 1 })
  })
})
