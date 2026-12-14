import { describe, expect, it } from 'vitest'
import { gates, newRelay, relayAltitude, scoreRelay } from './Formation'

const at = (i: number, offsetN = 0, offsetE = 0): number[] =>
  [gates[i]![0] + offsetN, gates[i]![1] + offsetE, -relayAltitude]

describe('formation relay scoring', () => {
  it('awards time only while in spacing with the right pilot leading', () => {
    const relay = newRelay(['lead', 'wing'])
    scoreRelay(relay, [[0, 0, -1150], [-300, 0, -1150]], 1)
    expect(relay.seconds).toBe(1)
    scoreRelay(relay, [[0, 0, -1150], [-50, 0, -1150]], 1) // too close
    scoreRelay(relay, [[-300, 0, -1150], [0, 0, -1150]], 1) // wrong pilot ahead
    expect(relay.seconds).toBe(1)
    expect(relay.gap).toBe(300)
  })

  it('needs both pilots through a gate, swaps lead after gate three and finishes after six', () => {
    const relay = newRelay(['lead', 'wing'])
    scoreRelay(relay, [at(0), at(0, -2000)], 0.2)
    expect(relay.gate).toBe(0)
    expect(relay.crossed).toEqual(['lead'])
    let done = false
    for (let g = 0; g < gates.length; g++) {
      const leadFirst = relay.lead === 'lead'
      const positions = leadFirst ? [at(g, 200), at(g, -200)] : [at(g, -200), at(g, 200)]
      done = scoreRelay(relay, positions, 0.2)
      if (g === 2) expect(relay.lead).toBe('wing')
    }
    expect(done).toBe(true)
    expect(relay.gate).toBe(gates.length)
  })
})
