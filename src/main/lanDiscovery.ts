/**
 * LAN session discovery over UDP broadcast.
 *
 * Joining used to mean the host reading an IP address out loud and everyone
 * else typing it. A hosting copy of the game now announces itself once a
 * second on the local subnet, and every copy sitting in the lobby lists what
 * it hears — one click to join.
 *
 * Broadcast never crosses a router, which is the point: this only ever finds
 * sessions on the same network. Internet sessions still go by address.
 */
import { isValidSessionPort } from '../shared/network/MultiplayerTypes'
import { createSocket, type Socket, type RemoteInfo } from 'dgram'
import type { NetworkInterfaceInfo } from 'os'

/** One below the default session port, so one firewall note covers both. */
export const DISCOVERY_PORT = 45453
const BEACON_INTERVAL_MS = 1000
/** A session that has not announced for this long has gone. */
export const SESSION_STALE_MS = 3500
const MAGIC = 'fsim-lan-1'

export interface Beacon {
  name: string
  port: number
  players: number
  maxPlayers: number
}

export interface DiscoveredSession extends Beacon {
  host: string
  lastSeenMs: number
}

export function encodeBeacon(b: Beacon): Buffer {
  return Buffer.from(JSON.stringify({ m: MAGIC, ...b }))
}

/** A datagram off the network is untrusted; anything malformed is ignored. */
export function decodeBeacon(buf: Buffer): Beacon | null {
  if (buf.length > 512) return null
  let o: Record<string, unknown>
  try {
    o = JSON.parse(buf.toString('utf8')) as Record<string, unknown>
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null || o['m'] !== MAGIC) return null
  const { name, port, players, maxPlayers } = o
  if (typeof name !== 'string' || name.length > 64) return null
  if (!isValidSessionPort(port)) return null
  if (typeof players !== 'number' || typeof maxPlayers !== 'number') return null
  return { name, port, players, maxPlayers }
}

/** Directed broadcast address of each LAN interface, plus the limited broadcast. */
export function broadcastAddresses(ifaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string[] {
  const out = new Set<string>(['255.255.255.255'])
  for (const items of Object.values(ifaces)) {
    for (const info of items ?? []) {
      if (info.internal || (info.family !== 'IPv4' && (info.family as unknown) !== 4)) continue
      const a = info.address.split('.').map(Number)
      const m = info.netmask.split('.').map(Number)
      if (a.length !== 4 || m.length !== 4) continue
      out.add(a.map((x, i) => (x | (~m[i]! & 255)) & 255).join('.'))
    }
  }
  return [...out]
}

/** Announce a hosted session until stopped. */
export function startBeacon(
  getBeacon: () => Beacon,
  getIfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]>,
): () => void {
  const socket: Socket = createSocket({ type: 'udp4', reuseAddr: true })
  let timer: ReturnType<typeof setInterval> | null = null
  socket.on('error', () => { /* a network without broadcast just stays undiscoverable */ })
  socket.bind(0, () => {
    socket.setBroadcast(true)
    const send = (): void => {
      const payload = encodeBeacon(getBeacon())
      for (const addr of broadcastAddresses(getIfaces())) {
        socket.send(payload, DISCOVERY_PORT, addr, () => { /* best effort */ })
      }
    }
    send()
    timer = setInterval(send, BEACON_INTERVAL_MS)
  })
  return () => {
    if (timer) clearInterval(timer)
    try { socket.close() } catch { /* already closed */ }
  }
}

/**
 * Listen for beacons. `onChange` gets the live list whenever it changes,
 * including when a session goes quiet and drops off.
 */
export function startListener(
  onChange: (sessions: DiscoveredSession[]) => void,
  now: () => number = Date.now,
): () => void {
  const sessions = new Map<string, DiscoveredSession>()
  const socket: Socket = createSocket({ type: 'udp4', reuseAddr: true })
  const publish = (): void => onChange([...sessions.values()].sort((a, b) => a.name.localeCompare(b.name)))

  socket.on('error', () => { /* port taken or no network: nothing to list */ })
  socket.on('message', (buf: Buffer, rinfo: RemoteInfo) => {
    const beacon = decodeBeacon(buf)
    if (!beacon) return
    const key = `${rinfo.address}:${beacon.port}`
    const isNew = !sessions.has(key)
    const prev = sessions.get(key)
    sessions.set(key, { ...beacon, host: rinfo.address, lastSeenMs: now() })
    if (isNew || prev?.players !== beacon.players || prev?.name !== beacon.name) publish()
  })
  socket.bind(DISCOVERY_PORT)

  const sweep = setInterval(() => {
    let changed = false
    for (const [key, s] of sessions) {
      if (now() - s.lastSeenMs > SESSION_STALE_MS) {
        sessions.delete(key)
        changed = true
      }
    }
    if (changed) publish()
  }, 1000)

  return () => {
    clearInterval(sweep)
    try { socket.close() } catch { /* already closed */ }
  }
}
