import { sessionAddressLabel } from './sessionAddress'
import { describe, expect, it, vi } from 'vitest'
import {
  MultiplayerClient,
  describeClose,
  describeJoinRejection,
  resolveSessionUrl,
} from './MultiplayerClient'
import type { NetMissileState, NetPlayerState } from './MultiplayerTypes'

function mkMissile(id: string): NetMissileState {
  return { id, positionNED: [0, 0, -5000], velocityNED: [800, 0, 0], targetEntityId: 'peer_2', active: true }
}

const STATE_SEND_INTERVAL_SEC = 1 / 20

function makePlayerState(overrides: Partial<NetPlayerState> = {}): NetPlayerState {
  return {
    positionNED: [0, 0, -5000],
    velocityNED: [200, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.7,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'OFF', sttTargetId: null },
    missiles: [],
    countermeasures: { flares: [], chaffClouds: [] },
    ...overrides,
  }
}

interface SentMessage {
  type: string
  state?: NetPlayerState
}

type ClientInternals = {
  ws: { readyState: number; send: (data: string) => void }
  connected: boolean
  lastSentRadarMode: string | null
  stateSendAccumSec: number
}

function wireConnectedClient(
  profile = { aircraftId: 'f16c' },
  opts: { primedRadarMode?: string | null } = {},
): { client: MultiplayerClient; sent: SentMessage[]; internals: ClientInternals } {
  const client = new MultiplayerClient(profile)
  const sent: SentMessage[] = []
  const fakeWs = {
    readyState: 1,
    send: (data: string) => { sent.push(JSON.parse(data) as SentMessage) },
    close: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  const internals = client as unknown as ClientInternals
  internals.ws = fakeWs
  internals.connected = true
  if (opts.primedRadarMode !== undefined) {
    internals.lastSentRadarMode = opts.primedRadarMode
  }
  return { client, sent, internals }
}

describe('MultiplayerClient state throttling', () => {
  it('sends a full frame immediately after returning to flight', () => {
    const { client, sent } = wireConnectedClient()
    const state = makePlayerState({ stores: [] })
    client.queueState(state)
    client.flushStateSend(0.05)
    client.refreshNextState()
    client.queueState(state)
    client.flushStateSend(0.001)
    expect(sent).toHaveLength(2)
    expect(sent[1]?.state?.stores).toEqual([])
    expect(sent[1]?.state?.countermeasures).toEqual(state.countermeasures)
  })

  it('does not send until the 20 Hz interval elapses', () => {
    const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })
    client.queueState(makePlayerState())

    client.flushStateSend(STATE_SEND_INTERVAL_SEC * 0.5)
    expect(sent).toHaveLength(0)

    client.flushStateSend(STATE_SEND_INTERVAL_SEC * 0.5)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.type).toBe('state')
  })

  it('sends immediately on ejected or structural failure', () => {
    for (const flag of ['ejected', 'structuralFailure'] as const) {
      const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })
      client.queueState(makePlayerState({ [flag]: true }))
      client.flushStateSend(0.001)
      expect(sent).toHaveLength(1)
      expect(sent[0]?.state?.[flag]).toBe(true)
    }
  })

  it('a falling jet sends one immediate state and then the normal rate', () => {
    for (const flag of ['ejected', 'structuralFailure'] as const) {
      const { client, sent } = wireConnectedClient()
      client.queueState(makePlayerState())
      client.flushStateSend(STATE_SEND_INTERVAL_SEC)
      const falling = makePlayerState({ [flag]: true })

      client.queueState(falling)
      client.flushStateSend(1 / 60)
      expect(sent).toHaveLength(2)
      expect(sent[1]?.state?.[flag]).toBe(true)
      expect(sent[1]?.state?.countermeasures).toEqual(falling.countermeasures)

      for (let tick = 0; tick < 60; tick++) {
        client.queueState(falling)
        client.flushStateSend(1 / 60)
      }
      expect(sent).toHaveLength(22)
      expect(sent[2]?.state?.countermeasures).toBeNull()

      client.queueState(makePlayerState())
      client.flushStateSend(1 / 60)
      expect(sent).toHaveLength(23)
      expect(sent[22]?.state?.[flag]).toBe(false)
    }
  })

  it('sends immediately when radar mode changes', () => {
    const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })
    client.queueState(makePlayerState({ radar: { mode: 'RWS', sttTargetId: null } }))
    client.flushStateSend(0.001)
    expect(sent).toHaveLength(1)

    client.queueState(makePlayerState({ radar: { mode: 'RWS', sttTargetId: null } }))
    client.flushStateSend(STATE_SEND_INTERVAL_SEC * 0.5)
    expect(sent).toHaveLength(1)

    client.queueState(makePlayerState({ radar: { mode: 'STT', sttTargetId: 't1' } }))
    client.flushStateSend(0.001)
    expect(sent).toHaveLength(2)
    expect(sent[1]?.state?.radar.mode).toBe('STT')
  })

  it('sends stores on change and on a slow re-sync, not every frame', () => {
    const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })
    const two: NetPlayerState['stores'] = [['l', 'aim9x', 'IR_MISSILE'], ['r', 'aim9x', 'IR_MISSILE']]
    client.queueState(makePlayerState({ stores: two }))
    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent[0]?.state?.stores).toHaveLength(2)

    client.queueState(makePlayerState({ stores: two }))
    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent[1]?.state?.stores).toBeUndefined()

    client.queueState(makePlayerState({ stores: [two[0]!] }))
    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent[2]?.state?.stores).toHaveLength(1)

    for (let i = 0; i < 45; i++) {
      client.queueState(makePlayerState({ stores: [two[0]!] }))
      client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    }
    expect(sent.slice(3).some(m => m.state?.stores !== undefined)).toBe(true)
  })

  it('sends immediately when the missile set changes', () => {
    const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })

    client.queueState(makePlayerState({ missiles: [mkMissile('m1')] }))
    client.flushStateSend(0.001)
    expect(sent).toHaveLength(1)

    // Unchanged set, interval not elapsed → no send.
    client.queueState(makePlayerState({ missiles: [mkMissile('m1')] }))
    client.flushStateSend(0.001)
    expect(sent).toHaveLength(1)

    // Missile left the set (impact / timeout) → eager send.
    client.queueState(makePlayerState({ missiles: [] }))
    client.flushStateSend(0.001)
    expect(sent).toHaveLength(2)
  })

  it('omits the countermeasure payload until the flare/chaff set changes', () => {
    const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })
    const flare = { positionNED: [0, 0, -5000] as [number, number, number], velocityNED: [0, 0, 1] as [number, number, number], heatSignatureKW: 60, ageSec: 0 }

    client.queueState(makePlayerState())
    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent[0]?.state?.countermeasures).toBeNull()

    client.queueState(makePlayerState({ countermeasures: { flares: [flare], chaffClouds: [] } }))
    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent[1]?.state?.countermeasures?.flares).toHaveLength(1)

    client.queueState(makePlayerState({ countermeasures: { flares: [{ ...flare, ageSec: 0.05 }], chaffClouds: [] } }))
    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent[2]?.state?.countermeasures).toBeNull()
  })

  it('resets throttle accumulator after a send', () => {
    const { client, sent } = wireConnectedClient(undefined, { primedRadarMode: 'OFF' })
    client.queueState(makePlayerState())

    client.flushStateSend(STATE_SEND_INTERVAL_SEC)
    expect(sent).toHaveLength(1)

    client.flushStateSend(STATE_SEND_INTERVAL_SEC * 0.5)
    expect(sent).toHaveLength(1)

    client.flushStateSend(STATE_SEND_INTERVAL_SEC * 0.5)
    expect(sent).toHaveLength(2)
  })
})

describe('resolveSessionUrl', () => {
  it.each([6665, 6666, 6669, 10080])('rejects blocked port %i in every address form', port => {
    expect(() => resolveSessionUrl('localhost', port)).toThrow(/blocked/)
    expect(() => resolveSessionUrl(`localhost:${port}`, 45454)).toThrow(/blocked/)
    expect(() => resolveSessionUrl(`wss://localhost:${port}/game`, 45454)).toThrow(/blocked/)
  })

  it('displays exactly the endpoint used for join and probe', () => {
    expect(sessionAddressLabel('127.0.0.1:3710', 45454)).toBe('127.0.0.1:3710')
    expect(sessionAddressLabel('wss://test.example/game', 45454)).toBe('wss://test.example/game')
  })

  it('keeps secure default ports and routed endpoints intact', () => {
    expect(resolveSessionUrl('wss://example.org:443/fsim/', 45454)).toBe('wss://example.org/fsim/')
    expect(resolveSessionUrl('[::1]', 45454)).toBe('ws://[::1]:45454')
    expect(() => resolveSessionUrl('localhost', 1234.5)).toThrow(/whole number/)
  })

  it('adds ws:// and the port to a bare host', () => {
    expect(resolveSessionUrl('192.168.1.25', 8080)).toBe('ws://192.168.1.25:8080')
  })

  it('keeps an explicit host:port and does not append the default port', () => {
    expect(resolveSessionUrl('play.example.com:9000', 8080)).toBe('ws://play.example.com:9000')
  })

  it('passes through an explicit ws:// or wss:// URL', () => {
    expect(resolveSessionUrl('wss://play.example.com', 8080)).toBe('wss://play.example.com')
    expect(resolveSessionUrl('ws://10.0.0.1:1234/', 8080)).toBe('ws://10.0.0.1:1234')
  })
})

describe('describeClose', () => {
  it('prefers the reason the server actually gave', () => {
    expect(describeClose(4003, 'wrong key, mate')).toBe('wrong key, mate')
  })

  it('explains an abnormal closure, which carries no reason at all', () => {
    // 1006 is what a browser reports for the server dying, the Wi-Fi dropping,
    // or a router forgetting the NAT mapping — with an empty reason string.
    const message = describeClose(1006, '')
    expect(message).toMatch(/lost contact/i)
    expect(message.length).toBeGreaterThan(20)
  })

  it('names the specific refusals a player can act on', () => {
    expect(describeClose(1013, '')).toMatch(/full/i)
    expect(describeClose(4003, '')).toMatch(/password/i)
    expect(describeClose(4004, '')).toMatch(/does not match/i)
  })

  it('always says something, even for a code it has never seen', () => {
    expect(describeClose(4999, '').length).toBeGreaterThan(0)
  })
})

describe('a closed socket', () => {
  it.each([
    [1001, 'The host ended the session.', true],
    [1001, 'Server restarting.', false],
    [1001, '', false],
    [1006, '', false],
    [1008, 'The host ended the session.', false],
    [1011, '', false],
  ])('%i with "%s": the host quit: %s', async (code, reason, hostEnded) => {
    const sockets: EventTarget[] = []
    vi.stubGlobal('WebSocket', class extends EventTarget {
      static OPEN = 1
      readyState = 1
      send = vi.fn()
      close = vi.fn()
      constructor() { super(); sockets.push(this) }
    })
    try {
      const client = new MultiplayerClient({ aircraftId: 'f16c' })
      const heard = vi.fn()
      client.onDisconnected(heard)
      const joined = client.connect({ mode: 'join', host: '127.0.0.1', port: 45454 })
      const [ws] = sockets as [EventTarget]
      ws.dispatchEvent(new Event('open'))
      const welcome = {
        type: 'welcome', playerId: 'peer_1', peers: [], score: { kills: 0, deaths: 0, groundKills: 0 },
        config: client.getMatchConfig(), match: client.getMatchState(),
      }
      ws.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(welcome) }))
      await joined
      ws.dispatchEvent(Object.assign(new Event('close'), { code, reason, wasClean: true }))
      expect(heard.mock.calls).toEqual([[expect.objectContaining({ code, reason, hostEnded, message: describeClose(code, reason) })]])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('describeJoinRejection', () => {
  it('gives every reason a distinct, actionable line', () => {
    const messages = (['full', 'bad-password', 'version', 'build'] as const).map(r => describeJoinRejection(r))
    expect(new Set(messages).size).toBe(4)
    for (const m of messages) expect(m.length).toBeGreaterThan(10)
  })

  it('names the session build on a build mismatch', () => {
    expect(describeJoinRejection('build', '0.2.0+abc1234')).toContain('0.2.0+abc1234')
  })
})

describe('MultiplayerClient battlefield messages', () => {
  it('stamps the handover count on what only the battlefield\'s owner may send', () => {
    const { client, sent, internals } = wireConnectedClient()
    Object.assign(internals, { localPlayerId: 'peer_1', simEpoch: 3 })
    const hit = (sourceId: string) => ({ sourceId, targetId: 'peer_2', weapon: 'GUN' as const, parts: [['ENGINE', 0.1, 1] as ['ENGINE', number, number]] })

    client.sendAIState([])
    client.sendAIDeath('ai_1', null)
    client.sendGroundManifest([])
    client.sendCombatBatch({ air: [hit('peer_1'), hit('ai_1')] })
    client.sendCombatBatch({ air: [hit('peer_1')] })

    const epochs = sent.map(message => {
      const { epoch, batch } = message as SentMessage & { epoch?: number; batch?: { epoch?: number } }
      return batch ? batch.epoch : epoch
    })
    expect(epochs).toEqual([3, 3, 3, 3, undefined])
  })
})

describe('MultiplayerClient ground fire', () => {
  it('ignores ground fire from before the latest handover', async () => {
    const listeners = new Map<string, Array<(event: unknown) => void>>()
    vi.stubGlobal('WebSocket', class {
      static OPEN = 1
      readyState = 1
      addEventListener(type: string, listener: (event: unknown) => void): void {
        listeners.set(type, [...listeners.get(type) ?? [], listener])
      }
      removeEventListener(): void {}
      send(): void {}
      close(): void {}
    })
    const hear = (type: string, data?: object) => {
      for (const listener of listeners.get(type) ?? []) listener({ data: JSON.stringify(data) })
    }
    const client = new MultiplayerClient({ aircraftId: 'f16c' })
    try {
      const joined = client.connect({ mode: 'join', host: '127.0.0.1', port: 8787 })
      hear('open')
      hear('message', {
        type: 'welcome', playerId: 'peer_1', peers: [], score: { kills: 0, deaths: 0, groundKills: 0 },
        simulatorId: null, simEpoch: 2, match: { startedAtMs: 0, phase: 'LIVE' },
      })
      await joined
      const fire = (epoch: number, rounds: number) => hear('message', {
        type: 'ground-fire', epoch, missiles: [], tracks: [],
        bursts: [{ unitId: 'gt:gun', direction: [0, 0, -1], rounds }],
      })

      hear('message', { type: 'sim-changed', playerId: 'peer_2', epoch: 3, handover: true })
      fire(2, 9)
      expect(client.consumeGroundFire()).toBeNull()
      fire(3, 4)
      fire(2, 9)
      expect(client.consumeGroundFire()!.bursts.map(b => b.rounds)).toEqual([4])
    } finally {
      client.disconnect()
      vi.unstubAllGlobals()
    }
  })
})
