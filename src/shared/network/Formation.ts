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
}

export function newRelay(pair: string[]): RelayStatus {
  return { gate: 0, lead: pair[0]!, pair, seconds: 0, bonus: 0, gap: 0, crossed: [] }
}

/** One server clock awards the same time and handoff to both pilots. */
export function scoreRelay(relay: RelayStatus, positions: number[][], dt: number): boolean {
  const gate = gates[relay.gate]
  if (!gate || positions.length !== 2) return false
  const [a, b] = positions as [number[], number[]]
  relay.gap = Math.round(Math.hypot(...a.map((n, i) => n - b[i]!)))
  const together = relay.gap >= 100 && relay.gap <= 900
  const leading = a[0]! >= b[0]! ? relay.pair[0] : relay.pair[1]
  if (together && leading === relay.lead) relay.seconds += dt
  positions.forEach(([n, e, d], i) => {
    if (Math.hypot(n! - gate[0], e! - gate[1], d! + relayAltitude) < gateRadius &&
        !relay.crossed.includes(relay.pair[i]!)) relay.crossed.push(relay.pair[i]!)
  })
  if (relay.crossed.length === 2) {
    if (relay.gate === 3 && together && leading === relay.lead && relay.crossed[0] === relay.lead) relay.bonus = 10
    relay.gate++
    relay.crossed = []
    if (relay.gate === 3) relay.lead = relay.pair[1]!
  }
  return relay.gate === gates.length
}

