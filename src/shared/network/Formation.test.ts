import { describe, expect, it } from 'vitest'
import { gates, newRelay, relayAltitude, RelayScorer, type RelaySample } from './Formation'

function sample(north: number, receivedAt: number, east = 0): RelaySample {
  return { position: [north, east, -relayAltitude], receivedAt }
}

describe('formation relay scoring', () => {
  it('awards time for two advancing pilots with correct spacing and leader', () => {
    const scorer = new RelayScorer(newRelay(['lead', 'wing']))
    scorer.tick([sample(-9000, 0), sample(-9300, 0)], 0)
    expect(scorer.status.seconds).toBe(0)
    scorer.tick([sample(-8960, 200), sample(-9260, 200)], 200)
    expect(scorer.status.seconds).toBeCloseTo(0.2)
    scorer.tick([sample(-8920, 400), sample(-8950, 400)], 400) // too close
    scorer.tick([sample(-8890, 600), sample(-8590, 600)], 600) // wrong leader
    scorer.tick([sample(-9000, 800), sample(-9300, 800)], 800) // flying away
    expect(scorer.status.seconds).toBeCloseTo(0.2)
    expect(scorer.status.gap).toBe(300)
  })

  it('cannot score a minute of stationary snapshots or a stationary gate crossing', () => {
    const scorer = new RelayScorer(newRelay(['lead', 'wing']))
    for (let now = 0; now <= 60000; now += 200) {
      scorer.tick([sample(-5000, now), sample(-5200, now)], now)
    }
    expect(scorer.status.seconds).toBe(0)
    expect(scorer.status.gate).toBe(0)
    expect(scorer.status.crossed).toEqual([])
  })

  it('requires both pilots to move and starts a new baseline after stale or absent frames', () => {
    const scorer = new RelayScorer(newRelay(['lead', 'wing']))
    scorer.tick([sample(-7000, 0), sample(-7200, 0)], 0)
    scorer.tick([sample(-6990, 200), sample(-7200, 200)], 200)
    scorer.tick([sample(-6980, 400), sample(-7180, 200)], 400)
    scorer.tick([sample(-6970, 600), sample(-7170, 400)], 1200)
    scorer.tick([sample(-6960, 1400), sample(-7160, 1400)], 1400)
    scorer.tick([sample(-6950, 1600), null], 1600)
    expect(scorer.status.waiting).toBe(true)
    scorer.tick([sample(-6940, 1800), sample(-7140, 1800)], 1800)
    expect(scorer.status.waiting).toBe(false)
    expect(scorer.status.seconds).toBe(0)
    scorer.tick([sample(-6900, 2000), sample(-7100, 2000)], 2000)
    expect(scorer.status.seconds).toBeCloseTo(0.2)
  })

  it('requires both pilots through each gate and rewards the handoff once', () => {
    const scorer = new RelayScorer(newRelay(['lead', 'wing']))
    let now = 0
    for (const [index, [north, east]] of gates.entries()) {
      const swap = index >= 3
      expect(scorer.status.lead).toBe(swap ? 'wing' : 'lead')
      for (const distance of [800, 600, 400]) {
        now += 200
        const first = sample(north - distance, now, east)
        const second = sample(north - distance - 200, now, east)
        const finished = scorer.tick(swap ? [second, first] : [first, second], now)
        if (distance === 600) expect(scorer.status.crossed).toEqual([scorer.status.lead])
        expect(finished).toBe(index === gates.length - 1 && distance === 400)
      }
      expect(scorer.status.gate).toBe(index + 1)
    }
    expect(scorer.status.bonus).toBe(10)
  })
})
