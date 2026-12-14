export const gates = [
  [-5000, 350], [-800, -550], [3500, 200], [8000, 950], [12500, 100], [17000, -600],
] as const
export const relayAltitude = 1150
export const gateRadius = 650

export interface RelayStatus {
  gate: number
  lead: string
  pair: string[]
  seconds: number
  bonus: number
  gap: number
  crossed: string[]
  waiting?: boolean
}

export function newRelay(pair: string[]): RelayStatus {
  return { gate: 0, lead: pair[0]!, pair, seconds: 0, bonus: 0, gap: 0, crossed: [] }
}

type Position = readonly [number, number, number]
export interface RelaySample {
  position: Position
  receivedAt: number
}

// Timing history belongs to one match on the relay, never to a client snapshot.
const MAX_AGE_MS = 500
export class RelayScorer {
  private previous: RelaySample[] = []
  private lastTick = 0

  constructor(readonly status: RelayStatus) {}

  tick(samples: readonly (RelaySample | null)[], now: number): boolean {
    const relay = this.status
    const gate = gates[relay.gate]
    const [a, b] = samples
    if (!gate || !a || !b || now - a.receivedAt > MAX_AGE_MS || now - b.receivedAt > MAX_AGE_MS) {
      this.previous = []
      relay.waiting = true
      return false
    }

    relay.waiting = false
    const [an, ae, ad] = a.position
    const [bn, be, bd] = b.position
    relay.gap = Math.round(Math.hypot(an - bn, ae - be, ad - bd))
    const together = relay.gap >= 100 && relay.gap <= 900
    const leading = an === bn ? null : relay.pair[an > bn ? 0 : 1]
    const elapsed = now - this.lastTick
    const previous = this.previous
    this.previous = [a, b]
    this.lastTick = now
    if (!previous.length || elapsed <= 0 || elapsed > MAX_AGE_MS) return false

    // All legs run north. A fresh timestamp alone does not mean a parked
    // aircraft moved. A pilot past a missed gate must turn back to the course.
    const crossedBefore = relay.crossed.length
    const moving = this.previous.map(({ position, receivedAt }, i) => {
      const before = previous[i]!
      const [n, e, d] = position
      const forward = receivedAt > before.receivedAt && n > before.position[0]
      const distance = Math.hypot(n - gate[0], e - gate[1], d + relayAltitude)
      const id = relay.pair[i]!
      if (forward && distance < gateRadius && !relay.crossed.includes(id)) relay.crossed.push(id)
      return forward && (relay.crossed.includes(id) || distance < Math.hypot(
        before.position[0] - gate[0], before.position[1] - gate[1], before.position[2] + relayAltitude,
      ))
    })
    const scoring = together && leading === relay.lead && moving.every(Boolean)
    if (scoring) relay.seconds += elapsed / 1000
    if (relay.crossed.length === 2) {
      // If both entered during this tick, array order says nothing about who led.
      if (relay.gate === 3 && scoring && (!crossedBefore || relay.crossed[0] === relay.lead)) relay.bonus = 10
      relay.gate++
      relay.crossed = []
      if (relay.gate === 3) relay.lead = relay.pair[1]!
    }
    return relay.gate === gates.length
  }
}
