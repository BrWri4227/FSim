import { describe, expect, it } from 'vitest'
import type { NetworkInterfaceInfo } from 'os'
import { broadcastAddresses, decodeBeacon, encodeBeacon } from './lanDiscovery'

describe('beacon encoding', () => {
  it('round-trips', () => {
    const b = { name: 'Bry-PC', port: 45454, players: 2, maxPlayers: 16 }
    expect(decodeBeacon(encodeBeacon(b))).toEqual(b)
  })

  it('ignores anything that is not an FSim beacon', () => {
    expect(decodeBeacon(Buffer.from('hello'))).toBeNull()
    expect(decodeBeacon(Buffer.from(JSON.stringify({ m: 'other', name: 'x', port: 1, players: 0, maxPlayers: 1 })))).toBeNull()
    expect(decodeBeacon(Buffer.from(JSON.stringify({ m: 'fsim-lan-1', name: 'x', port: 99999, players: 0, maxPlayers: 1 })))).toBeNull()
  })
})

describe('broadcastAddresses', () => {
  it('derives each subnet broadcast and skips loopback', () => {
    const iface = (address: string, netmask: string, internal = false): NetworkInterfaceInfo =>
      ({ address, netmask, family: 'IPv4', mac: '', internal, cidr: null }) as NetworkInterfaceInfo
    const addrs = broadcastAddresses({
      'Wi-Fi': [iface('192.168.1.23', '255.255.255.0')],
      'Ethernet': [iface('10.0.5.9', '255.255.0.0')],
      lo: [iface('127.0.0.1', '255.0.0.0', true)],
    })
    expect(addrs).toContain('192.168.1.255')
    expect(addrs).toContain('10.0.255.255')
    expect(addrs).toContain('255.255.255.255')
    expect(addrs).not.toContain('127.255.255.255')
  })
})
