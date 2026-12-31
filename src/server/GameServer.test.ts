import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { createGameServer, type GameServer } from './GameServer'
import { DEFAULT_MATCH_CONFIG, PROTOCOL_VERSION } from '../shared/network/MultiplayerTypes'
import type { AirHit } from '../shared/network/MultiplayerTypes'

const servers: GameServer[] = []

afterEach(async () => {
  while (servers.length) await servers.pop()!.close()
})

async function startServer(opts: Partial<Parameters<typeof createGameServer>[0]> = {}): Promise<GameServer> {
  const srv = await createGameServer({ port: 0, heartbeatIntervalMs: 60_000, ...opts })
  servers.push(srv)
  return srv
}

/**
 * Buffered inbox per socket.
 *
 * These tests used to call `ws.once('message')` on demand, which silently drops
 * anything that lands while no listener happens to be attached. Delivery order
 * across two *different* sockets is not guaranteed — a broadcast to A can beat
 * the direct reply to B — so whether a test passed depended on frame sizes and
 * timing. Every message is queued from the moment the socket opens instead, and
 * `nextMessage` shifts from that queue.
 */
const inboxes = new WeakMap<WebSocket, {
  queue: Record<string, unknown>[]
  waiters: ((msg: Record<string, unknown>) => void)[]
}>()

function connect(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`)
    const inbox: { queue: Record<string, unknown>[]; waiters: ((m: Record<string, unknown>) => void)[] } =
      { queue: [], waiters: [] }
    inboxes.set(ws, inbox)
    ws.on('message', raw => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>
      const waiter = inbox.waiters.shift()
      if (waiter) waiter(msg)
      else inbox.queue.push(msg)
    })
    ws.once('open', () => resolve(ws))
    ws.once('error', reject)
  })
}

function nextMessage(ws: WebSocket): Promise<Record<string, unknown>> {
  const inbox = inboxes.get(ws)!
  const buffered = inbox.queue.shift()
  if (buffered) return Promise.resolve(buffered)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for message')), 2000)
    inbox.waiters.push(msg => {
      clearTimeout(timer)
      resolve(msg)
    })
  })
}

/** Pull messages until one of `type` arrives, so unrelated broadcasts cannot desync a test. */
async function nextMessageOfType(ws: WebSocket, type: string): Promise<Record<string, unknown>> {
  for (let i = 0; i < 20; i++) {
    const msg = await nextMessage(ws)
    if (msg['type'] === type) return msg
  }
  throw new Error(`never received a "${type}" message`)
}

/** The next match state, however long the server holds the match open. */
async function nextLong(ws: WebSocket): Promise<Record<string, unknown>> {
  const inbox = inboxes.get(ws)!
  for (;;) {
    const msg = inbox.queue.shift() ?? await new Promise<Record<string, unknown>>(resolve => inbox.waiters.push(resolve))
    if (msg['type'] === 'match-state') return msg
  }
}

/** Everything that reached `ws` before the server's answer to a ping sent now. */
async function drain(ws: WebSocket): Promise<Record<string, unknown>[]> {
  const t = Math.random()
  ws.send(JSON.stringify({ type: 'ping', t }))
  const seen: Record<string, unknown>[] = []
  for (;;) {
    const msg = await nextMessage(ws)
    if (msg['type'] === 'pong' && msg['t'] === t) return seen
    seen.push(msg)
  }
}

/**
 * Nothing of `type` reaches `listener` as a result of what `sender` has sent.
 *
 * The server handles each socket's messages in order, so the sender's pong means
 * it has dealt with them, and the listener's pong follows anything it relayed.
 * That proves the absence without waiting out a timeout.
 */
async function expectNo(type: string, sender: WebSocket, listener: WebSocket): Promise<void> {
  const seen = await drain(sender)
  if (listener !== sender) seen.splice(0, Infinity, ...await drain(listener))
  expect(seen.filter(msg => msg['type'] === type)).toEqual([])
}

const PROFILE = { aircraftId: 'f16c' }

/**
 * A join frame shaped the way the real client sends one.
 *
 * The version is not optional in practice: a server that runs for months on a
 * Pi refuses a join it cannot understand rather than accepting it and letting
 * the player fly in a session where nothing lines up.
 */
function joinMsg(profile: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { type: 'join', profile, protocolVersion: PROTOCOL_VERSION, ...extra }
}

function sendHits(socket: WebSocket, ...air: AirHit[]): void {
  socket.send(JSON.stringify({ type: 'combat-batch', batch: { air } }))
}

/** A batch with an AI's hits, which carries the handover count it was sent under. */
function sendAIHits(socket: WebSocket, epoch: unknown, ...air: AirHit[]): void {
  socket.send(JSON.stringify({ type: 'combat-batch', batch: { epoch, air } }))
}

function airHit(sourceId: string, targetId: string, weapon: AirHit['weapon'] = 'GUN'): AirHit {
  return { sourceId, targetId, weapon, parts: [['ENGINE', 0.1, 1]] }
}

/** The server forwards the roster change after it has processed preceding hits. */
async function hitsBeforeRosterUpdate(socket: WebSocket, senderId: string): Promise<AirHit[]> {
  const hits: AirHit[] = []
  for (;;) {
    const message = await nextMessage(socket)
    if (message['type'] === 'peer-profile-update' && message['playerId'] === senderId) return hits
    if (message['type'] === 'combat-hits') hits.push(...message['hits'] as AirHit[])
  }
}

/** Matches DEATH_DEBOUNCE_MS in GameServer, plus slack. */
const DEATH_DEBOUNCE_WINDOW_MS = 3200

function playerState(pos: [number, number, number]): Record<string, unknown> {
  return {
    positionNED: pos,
    velocityNED: [200, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.6,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'OFF', sttTargetId: null },
    missiles: [],
    countermeasures: null,
  }
}

/**
 * The first pilot to fly runs the battlefield. Returns the handover count once
 * every listener has heard who that is.
 */
async function takeOff(socket: WebSocket, listeners: WebSocket[], position: [number, number, number] = [0, 0, -5000]) {
  socket.send(JSON.stringify({ type: 'state', state: playerState(position) }))
  const heard = await Promise.all(listeners.map(listener => nextMessageOfType(listener, 'sim-changed')))
  return heard[0]!['epoch'] as number
}

describe('GameServer', () => {
  it('keeps session traffic private until admission, including during probes', async () => {
    const srv = await startServer({ password: 'private' })
    const waiting = await connect(srv.port)
    const host = await connect(srv.port)
    const join = JSON.stringify(joinMsg(PROFILE, { password: 'private' }))
    host.send(join)
    await nextMessageOfType(host, 'welcome')
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(host, 'match-state')
    waiting.send(JSON.stringify({ type: 'query' }))
    expect((await nextMessage(waiting))['type']).toBe('server-info')
    waiting.send(join)
    expect((await nextMessage(waiting))['type']).toBe('welcome')
    host.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
    expect((await nextMessage(waiting))['type']).toBe('state')
  })

  it('welcomes a joining player and lists existing peers', async () => {
    const srv = await startServer()
    const a = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(PROFILE)))
    const welcomeA = await nextMessage(a)
    expect(welcomeA['type']).toBe('welcome')
    expect(welcomeA['peers']).toEqual([])

    const b = await connect(srv.port)
    b.send(JSON.stringify(joinMsg(PROFILE)))
    const welcomeB = await nextMessage(b)
    expect((welcomeB['peers'] as unknown[]).length).toBe(1)

    // A is told about B joining.
    const peerJoin = await nextMessage(a)
    expect(peerJoin['type']).toBe('peer-join')
    expect(srv.playerCount()).toBe(2)

    a.close(); b.close()
  })

  it('relays validated state to other peers and drops malformed state', async () => {
    const srv = await startServer()
    const a = await connect(srv.port)
    const b = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(a)
    b.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(b)
    await nextMessage(a) // peer-join for b

    b.send(JSON.stringify({ type: 'state', state: { positionNED: 'nope' } }))
    b.send(JSON.stringify({ type: 'state', state: playerState([1, 2, -3000]) }))

    const relayed = await nextMessage(a)
    expect(relayed['type']).toBe('state')
    expect((relayed['state'] as Record<string, unknown>)['positionNED']).toEqual([1, 2, -3000])

    a.close(); b.close()
  })

  it('relays a death to every client and scores it', async () => {
    const srv = await startServer()
    const victim = await connect(srv.port)
    const killer = await connect(srv.port)
    // Opposite sides: a kill claimed against a teammate is refused outright.
    victim.send(JSON.stringify(joinMsg({ ...PROFILE, team: 'RED' })))
    const victimWelcome = await nextMessage(victim)
    expect(victimWelcome['score']).toEqual({ kills: 0, deaths: 0, groundKills: 0 })
    killer.send(JSON.stringify(joinMsg({ ...PROFILE, team: 'BLUE' })))
    await nextMessage(killer)
    await nextMessage(victim) // peer-join for the killer

    // The killer's id, as the victim's client would learn it from the roster.
    const killerId = ((victimWelcome['playerId'] as string) === 'peer_1') ? 'peer_2' : 'peer_1'

    victim.send(JSON.stringify({ type: 'death', killerId }))

    // Broadcast without exceptPeerId: the victim gets it too, so both clients
    // build the scoreboard from the same stream.
    const [toVictim, toKiller] = await Promise.all([
      nextMessageOfType(victim, 'death'),
      nextMessageOfType(killer, 'death'),
    ])
    for (const msg of [toVictim, toKiller]) {
      expect(msg['type']).toBe('death')
      expect(msg['victimId']).toBe(victimWelcome['playerId'])
      expect(msg['killerId']).toBe(killerId)
      expect(msg['victimScore']).toEqual({ kills: 0, deaths: 1, groundKills: 0 })
      expect(msg['killerScore']).toEqual({ kills: 1, deaths: 0, groundKills: 0 })
    }

    victim.close(); killer.close()
  })

  it('refuses self-attributed kills and unknown killers', async () => {
    const srv = await startServer()
    const a = await connect(srv.port)
    const b = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(PROFILE)))
    const welcomeA = await nextMessage(a)
    b.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(b)
    await nextMessage(a)

    // Claiming your own id would let a client farm kills off its own deaths.
    a.send(JSON.stringify({ type: 'death', killerId: welcomeA['playerId'] }))
    const selfDeath = await nextMessageOfType(b, 'death')
    expect(selfDeath['killerId']).toBeNull()
    expect(selfDeath['killerScore']).toBeNull()
    expect(selfDeath['victimScore']).toEqual({ kills: 0, deaths: 1, groundKills: 0 })

    a.close(); b.close()
  })

  it('debounces repeated death reports from the same peer', async () => {
    const srv = await startServer()
    const a = await connect(srv.port)
    const b = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(a)
    b.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(b)
    await nextMessage(a)

    // A victim stays past the kill threshold for the whole respawn delay, so a
    // client re-reporting each tick must not inflate the score.
    a.send(JSON.stringify({ type: 'death', killerId: null }))
    a.send(JSON.stringify({ type: 'death', killerId: null }))
    a.send(JSON.stringify({ type: 'death', killerId: null }))

    const first = await nextMessageOfType(b, 'death')
    expect(first['victimScore']).toEqual({ kills: 0, deaths: 1, groundKills: 0 })
    // The debounce window swallows the other two outright.
    await expectNo('death', a, b)

    a.close(); b.close()
  })

  it('refuses a join past maxPeers, and says why before closing', async () => {
    const srv = await startServer({ maxPeers: 1 })
    const a = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(a)

    // The connection itself is accepted — capacity is decided at join, so a
    // client can be told "full" rather than having the socket refused and
    // being unable to tell a full session from one that is not running.
    const b = await connect(srv.port)
    b.send(JSON.stringify(joinMsg(PROFILE)))
    const rejected = await nextMessageOfType(b, 'join-rejected')
    expect(rejected['reason']).toBe('full')
    const closeCode = await new Promise<number>(resolve => b.once('close', resolve))
    expect(closeCode).toBe(1013)

    a.close()
  })

  it('answers a query without joining, and without taking a player slot', async () => {
    const srv = await startServer({ maxPeers: 1, name: 'Alpha', description: 'test box' })
    const player = await connect(srv.port)
    player.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(player)

    const probe = await connect(srv.port)
    probe.send(JSON.stringify({ type: 'query' }))
    const reply = await nextMessageOfType(probe, 'server-info')
    const info = reply['info'] as Record<string, unknown>
    expect(info['name']).toBe('Alpha')
    expect(info['description']).toBe('test box')
    expect(info['players']).toBe(1)
    expect(info['maxPlayers']).toBe(1)
    expect(info['requiresPassword']).toBe(false)
    expect(info['protocolVersion']).toBe(PROTOCOL_VERSION)
    await new Promise<number>(resolve => probe.once('close', resolve))

    // The probe never counted as a player, so the seat is still the joiner's.
    expect(srv.playerCount()).toBe(1)
    player.close()
  })

  it('reports a full session to a probe rather than refusing the connection', async () => {
    const srv = await startServer({ maxPeers: 1 })
    const player = await connect(srv.port)
    player.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessage(player)

    const probe = await connect(srv.port)
    probe.send(JSON.stringify({ type: 'query' }))
    const info = (await nextMessageOfType(probe, 'server-info'))['info'] as Record<string, unknown>
    expect(info['players']).toBe(1)
    expect(info['maxPlayers']).toBe(1)

    player.close()
  })

  it('never reveals the password, only that one is needed', async () => {
    const srv = await startServer({ password: 'hunter2' })
    const probe = await connect(srv.port)
    probe.send(JSON.stringify({ type: 'query' }))
    const reply = await nextMessageOfType(probe, 'server-info')
    expect((reply['info'] as Record<string, unknown>)['requiresPassword']).toBe(true)
    expect(JSON.stringify(reply)).not.toContain('hunter2')
  })

  it('refuses a wrong password and admits the right one', async () => {
    const srv = await startServer({ password: 'hunter2' })

    const wrong = await connect(srv.port)
    wrong.send(JSON.stringify(joinMsg(PROFILE, { password: 'nope' })))
    expect((await nextMessageOfType(wrong, 'join-rejected'))['reason']).toBe('bad-password')
    expect(await new Promise<number>(resolve => wrong.once('close', resolve))).toBe(4003)

    // A missing password is refused the same way as a wrong one.
    const absent = await connect(srv.port)
    absent.send(JSON.stringify(joinMsg(PROFILE)))
    expect((await nextMessageOfType(absent, 'join-rejected'))['reason']).toBe('bad-password')

    const right = await connect(srv.port)
    right.send(JSON.stringify(joinMsg(PROFILE, { password: 'hunter2' })))
    expect((await nextMessageOfType(right, 'welcome'))['playerId']).toBeTruthy()
    right.close()
  })

  it('the session protocol is version 3', () => {
    expect(PROTOCOL_VERSION).toBe(3)
  })

  it('refuses version 2 and says why', async () => {
    const srv = await startServer()
    const host = await connect(srv.port)
    host.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessageOfType(host, 'welcome')
    const stale = await connect(srv.port)
    const closed = new Promise<number>(resolve => stale.once('close', resolve))
    stale.send(JSON.stringify(joinMsg({ aircraftId: 'unknown' }, { protocolVersion: 2 })))
    expect((await nextMessageOfType(stale, 'join-rejected'))['reason']).toBe('version')
    expect(await closed).toBe(4004)
    expect(srv.playerCount()).toBe(1)
    expect(inboxes.get(host)!.queue.some(message => message['type'] === 'peer-join')).toBe(false)
  })

  it('refuses a missing, null or non-numeric version without waiting', async () => {
    const srv = await startServer()
    await Promise.all([undefined, null, '3', {}].map(async protocolVersion => {
      const client = await connect(srv.port)
      const closed = new Promise<number>(resolve => client.once('close', resolve))
      client.send(JSON.stringify(joinMsg(PROFILE, { protocolVersion })))
      expect((await nextMessageOfType(client, 'join-rejected'))['reason']).toBe('version')
      expect(await closed).toBe(4004)
    }))
  })

  it('accepts only exactly version 3', async () => {
    const srv = await startServer()
    await Promise.all([2.999, 3.001, 4].map(async protocolVersion => {
      const client = await connect(srv.port)
      client.send(JSON.stringify(joinMsg(PROFILE, { protocolVersion })))
      expect((await nextMessageOfType(client, 'join-rejected'))['reason']).toBe('version')
    }))
    const accepted = await connect(srv.port)
    accepted.send(JSON.stringify(joinMsg(PROFILE, { protocolVersion: 3 })))
    expect((await nextMessageOfType(accepted, 'welcome'))['playerId']).toBeTruthy()
  })

  it('reports version, then build, then password, then full', async () => {
    const build = '0.2.0+aaaaaaa'
    const password = 'test-room'
    const srv = await startServer({ maxPeers: 1, password })
    const host = await connect(srv.port)
    host.send(JSON.stringify(joinMsg(PROFILE, { build, password })))
    await nextMessageOfType(host, 'welcome')

    const otherBuild = '0.2.0+bbbbbbb'
    const attempts = [
      { protocolVersion: 2, build: otherBuild, password: 'wrong', reason: 'version' },
      { protocolVersion: 3, build: otherBuild, password: 'wrong', reason: 'build' },
      { protocolVersion: 3, build, password: 'wrong', reason: 'bad-password' },
      { protocolVersion: 3, build, password, reason: 'full' },
    ]
    for (const { reason, ...profileOptions } of attempts) {
      const client = await connect(srv.port)
      client.send(JSON.stringify(joinMsg(PROFILE, profileOptions)))
      expect((await nextMessageOfType(client, 'join-rejected'))['reason']).toBe(reason)
    }
  })

  it('pins the session to the first build and refuses another', async () => {
    const srv = await startServer()

    const first = await connect(srv.port)
    first.send(JSON.stringify(joinMsg(PROFILE, { build: '0.2.0+aaaaaaa' })))
    await nextMessageOfType(first, 'welcome')

    const other = await connect(srv.port)
    other.send(JSON.stringify(joinMsg(PROFILE, { build: '0.2.0+bbbbbbb' })))
    const rejected = await nextMessageOfType(other, 'join-rejected')
    expect(rejected['reason']).toBe('build')
    expect(rejected['sessionBuild']).toBe('0.2.0+aaaaaaa')
    expect(await new Promise<number>(resolve => other.once('close', resolve))).toBe(4005)

    const same = await connect(srv.port)
    same.send(JSON.stringify(joinMsg(PROFILE, { build: '0.2.0+aaaaaaa' })))
    await nextMessageOfType(same, 'welcome')
    // A build that cannot name itself (tests, browser-only renderer) is let in.
    const dev = await connect(srv.port)
    dev.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessageOfType(dev, 'welcome')

    first.close(); same.close(); dev.close()
  })

  it('unpins the build once the session empties', async () => {
    const srv = await startServer()
    const first = await connect(srv.port)
    first.send(JSON.stringify(joinMsg(PROFILE, { build: 'old' })))
    await nextMessageOfType(first, 'welcome')
    first.close()
    await new Promise(r => setTimeout(r, 100))

    const next = await connect(srv.port)
    next.send(JSON.stringify(joinMsg(PROFILE, { build: 'new' })))
    await nextMessageOfType(next, 'welcome')
    next.close()
  })

  it('closes a socket that connects and never joins', async () => {
    const srv = await startServer({ handshakeTimeoutMs: 150 })
    const idle = await connect(srv.port)
    const closeCode = await new Promise<number>(resolve => idle.once('close', resolve))
    expect(closeCode).toBe(1002)
    expect(srv.playerCount()).toBe(0)
  })

  it('a stopped server tells every player that the host ended the session', async () => {
    const srv = await startServer()
    const host = await connect(srv.port)
    const flying = await connect(srv.port)
    const silent = await connect(srv.port)
    for (const ws of [host, flying, silent]) {
      ws.send(JSON.stringify(joinMsg(PROFILE)))
      await nextMessageOfType(ws, 'welcome')
    }
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(flying, 'match-state')
    await takeOff(flying, [host])

    const ended = { code: 1001, reason: 'The host ended the session.' }
    const closed = [host, flying].map(ws => new Promise(resolve => {
      ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() }))
    }))
    // ws answers a close frame by calling close() with what it carried. Replacing
    // that shows the frame arrived, and leaves the server without an answer.
    const heard = new Promise(resolve => {
      silent.close = (code, reason) => resolve({ code, reason: String(reason) })
    })
    let stopped = false
    const stopping = srv.close().then(() => { stopped = true })

    expect(await Promise.all(closed)).toEqual([ended, ended])
    expect(await heard).toEqual(ended)
    expect(stopped).toBe(false)

    silent.terminate()
    await stopping
  })
})

/**
 * Match rules live on the server so a match ends at the same instant for
 * everyone. Each client evaluating its own win condition is exactly the bug the
 * single-player scenarios have in a LAN session, where every client fights a
 * private copy of the world and reaches its own verdict.
 */
describe('GameServer match', () => {
  const BLUE = { aircraftId: 'f16c', team: 'BLUE' as const }
  const RED = { aircraftId: 'mig29', team: 'RED' as const }

  /** Join two peers on opposite sides; returns [host, other] with their ids. */
  async function twoSides(port: number): Promise<{
    host: WebSocket; other: WebSocket; hostId: string; otherId: string
  }> {
    const host = await connect(port)
    host.send(JSON.stringify(joinMsg(BLUE)))
    const welcomeHost = await nextMessageOfType(host, 'welcome')
    const other = await connect(port)
    other.send(JSON.stringify(joinMsg(RED)))
    const welcomeOther = await nextMessageOfType(other, 'welcome')
    return {
      host,
      other,
      hostId: welcomeHost['playerId'] as string,
      otherId: welcomeOther['playerId'] as string,
    }
  }

  async function sendFlyingState(socket: WebSocket, listener: WebSocket, position: [number, number, number], ejected = false) {
    socket.send(JSON.stringify({ type: 'state', state: { ...playerState(position), ejected } }))
    await nextMessageOfType(listener, 'state')
  }

  async function chooseGroundWar(host: WebSocket, listener: WebSocket, mode: 'TDM' | 'FFA') {
    host.send(JSON.stringify({
      type: 'set-match-config',
      config: { mode, scoreLimit: 40, timeLimitSec: 1200, scenarioId: 'ground_war' },
    }))
    return (await nextMessageOfType(listener, 'match-config'))['config']
  }

  /**
   * A live Ground War with these units on the field. The BLUE host runs the
   * battlefield and the RED guest is in the air.
   */
  async function groundFire(...placed: Array<[unitType: string, team: 'BLUE' | 'RED']>) {
    const server = await startServer()
    const pilots = await twoSides(server.port)
    const { host, other } = pilots
    await chooseGroundWar(host, other, 'TDM')
    host.send(JSON.stringify({ type: 'start-match' }))
    const { startedAtMs } = (await nextMessageOfType(other, 'match-state'))['match'] as { startedAtMs: number }
    const epoch = await takeOff(host, [host, other])
    const units = placed.map(([unitType, team], index) => ({
      id: `gt:ground_war:main:${index}`, unitType, team, positionNED: [0, 0, 0], phaseId: null,
    }))
    host.send(JSON.stringify({ type: 'ground-manifest', epoch, units }))
    await sendFlyingState(other, host, [5000, 0, -2000])
    return { ...pilots, server, epoch, startedAtMs, ids: units.map(unit => unit.id) }
  }

  /** What the victim is passed of these hits. */
  async function passedOn(
    sender: WebSocket, senderId: string, profile: typeof BLUE | typeof RED, victim: WebSocket,
    epoch: unknown, ...hits: AirHit[]
  ) {
    sendAIHits(sender, epoch, ...hits)
    sender.send(JSON.stringify({ type: 'profile-update', profile }))
    return hitsBeforeRosterUpdate(victim, senderId)
  }

  it('refuses a ground unit hit from anyone but the current simulator', async () => {
    const { server, host, other, hostId, otherId, epoch, ids } = await groundFire(['sa8', 'BLUE'])
    const third = await connect(server.port)
    third.send(JSON.stringify(joinMsg(BLUE)))
    const thirdId = (await nextMessageOfType(third, 'welcome'))['playerId'] as string
    await sendFlyingState(third, other, [0, 0, -5000])
    const hit = airHit(ids[0]!, otherId, 'SAM')

    expect(await passedOn(third, thirdId, BLUE, other, epoch, hit)).toEqual([])
    for (const claimed of [epoch - 1, undefined]) {
      expect(await passedOn(host, hostId, BLUE, other, claimed, hit)).toEqual([])
    }
    // Nor may the simulator speak for a unit that is not there, or call his own fire a unit's.
    const strangers = [airHit('gt:ground_war:main:9', otherId, 'SAM'), airHit(hostId, otherId, 'SAM')]
    expect(await passedOn(host, hostId, BLUE, other, epoch, ...strangers)).toEqual([])
    expect(await passedOn(host, hostId, BLUE, other, epoch, hit)).toEqual([hit])
  })

  it('refuses a hit by a unit of the victim\'s own side', async () => {
    const { host, other, hostId, otherId, epoch, ids } = await groundFire(['sa8', 'BLUE'], ['sa8', 'RED'])
    const [enemy, own] = ids.map(id => airHit(id, otherId, 'SAM'))
    expect(await passedOn(host, hostId, BLUE, other, epoch, own!, enemy!)).toEqual([enemy])
  })

  it('accepts a ground unit hit at its reach and refuses one past it', async () => {
    const { host, other, hostId, otherId, epoch, ids } = await groundFire(['zsu234', 'BLUE'], ['ural', 'BLUE'])
    const [gun, truck] = ids.map(id => airHit(id, otherId, 'SAM'))
    // Measured over the ground: height does not count.
    await sendFlyingState(other, host, [20_500, 0, -5000])
    expect(await passedOn(host, hostId, BLUE, other, epoch, gun!)).toEqual([gun])
    await sendFlyingState(other, host, [20_501, 0, -5000])
    expect(await passedOn(host, hostId, BLUE, other, epoch, gun!)).toEqual([])
    // A truck can reach nobody.
    await sendFlyingState(other, host, [100, 0, -500])
    expect(await passedOn(host, hostId, BLUE, other, epoch, truck!)).toEqual([])
  })

  it('a missile in the air outlives its launcher', async () => {
    const { host, other, hostId, otherId, epoch, startedAtMs, ids } = await groundFire(['sa8', 'BLUE'])
    other.send(JSON.stringify({ type: 'combat-batch', batch: {
      ground: [{ targetId: ids[0], kind: 'BOMB', raw: 150, rounds: 1, startedAtMs }],
    } }))
    expect(await nextMessageOfType(other, 'ground-delta')).toMatchObject({ id: ids[0], destroyed: true })

    const hit = airHit(ids[0]!, otherId, 'SAM')
    expect(await passedOn(host, hostId, BLUE, other, epoch, hit)).toEqual([hit])
  })

  it('a ground unit is never stored as a killer', async () => {
    const { host, other, otherId, ids } = await groundFire(['sa8', 'BLUE'])
    other.send(JSON.stringify({ type: 'death', killerId: ids[0] }))
    expect(await nextMessageOfType(host, 'death'))
      .toMatchObject({ victimId: otherId, killerId: null, killerScore: null })
  })

  it('Ground War is always a team match', async () => {
    const server = await startServer()
    const { host, other } = await twoSides(server.port)
    expect(await chooseGroundWar(host, other, 'FFA')).toMatchObject({ mode: 'TDM', scenarioId: 'ground_war' })
  })

  it('automatic teams balance Ground War', async () => {
    const server = await startServer()
    const host = await connect(server.port)
    host.send(JSON.stringify(joinMsg(BLUE)))
    await nextMessageOfType(host, 'welcome')
    await chooseGroundWar(host, host, 'TDM')
    const second = await connect(server.port)
    second.send(JSON.stringify(joinMsg(BLUE, { autoTeam: true })))
    expect((await nextMessageOfType(second, 'welcome'))['assignedTeam']).toBe('RED')
    const third = await connect(server.port)
    third.send(JSON.stringify(joinMsg(RED)))
    await nextMessageOfType(third, 'welcome')
    const fourth = await connect(server.port)
    fourth.send(JSON.stringify(joinMsg(RED, { autoTeam: true })))
    expect((await nextMessageOfType(fourth, 'welcome'))['assignedTeam']).toBe('BLUE')
  })

  it('refuses hits on the shooter\'s own side in Ground War', async () => {
    const server = await startServer()
    const { host, other } = await twoSides(server.port)
    await chooseGroundWar(host, other, 'TDM')
    host.send(JSON.stringify({ type: 'start-match' }))
    const { startedAtMs } = (await nextMessageOfType(other, 'match-state'))['match'] as { startedAtMs: number }
    const epoch = await takeOff(host, [host, other])
    const units = (['BLUE', 'RED'] as const).map((team, index) => ({
      id: `gt:ground_war:main:${index}`, unitType: 'ural', team, positionNED: [1000, index * 200, 0], phaseId: null,
    }))
    const ground = units.map(unit => ({ targetId: unit.id, kind: 'BOMB', raw: 100, rounds: 1, startedAtMs }))
    host.send(JSON.stringify({ type: 'ground-manifest', epoch, units }))
    host.send(JSON.stringify({ type: 'combat-batch', batch: { ground } }))
    // The first change to arrive is the second entry: the pilot's own truck was left alone.
    expect(await nextMessageOfType(other, 'ground-delta')).toMatchObject({ id: units[1]!.id, destroyed: true })
  })

  it('a hit from the previous match is refused', async () => {
    const server = await startServer()
    const { host, other } = await twoSides(server.port)
    await chooseGroundWar(host, other, 'TDM')
    const units = [0, 1].map(index => ({
      id: `gt:ground_war:main:${index}`, unitType: 'ural', team: 'RED', positionNED: [1000, index * 200, 0], phaseId: null,
    }))
    const epoch = await takeOff(host, [host, other])
    const start = async () => {
      host.send(JSON.stringify({ type: 'start-match' }))
      const { match } = await nextMessageOfType(other, 'match-state')
      host.send(JSON.stringify({ type: 'ground-manifest', epoch, units }))
      return (match as { startedAtMs: number }).startedAtMs
    }
    const bomb = (index: number, startedAtMs?: number) => host.send(JSON.stringify({
      type: 'combat-batch', batch: { ground: [{ targetId: units[index]!.id, kind: 'BOMB', raw: 100, rounds: 1, startedAtMs }] },
    }))
    const previous = await start()
    host.send(JSON.stringify({ type: 'request-rematch' }))
    await nextMessageOfType(other, 'match-state')
    const current = await start()
    await sendFlyingState(host, other, [0, 0, -5000])
    // The old match's hit, then one that names no match at all.
    bomb(0, previous)
    bomb(0)
    bomb(1, current)
    expect(await nextMessageOfType(other, 'ground-delta'))
      .toMatchObject({ id: units[1]!.id, destroyed: true, startedAtMs: current })
  })

  it('one refused entry does not lose the others', async () => {
    const server = await startServer()
    const { host, other, hostId, otherId } = await twoSides(server.port)
    const ally = await connect(server.port)
    ally.send(JSON.stringify(joinMsg(BLUE)))
    const allyId = (await nextMessageOfType(ally, 'welcome'))['playerId'] as string
    const ejected = await connect(server.port)
    ejected.send(JSON.stringify(joinMsg(RED)))
    const ejectedId = (await nextMessageOfType(ejected, 'welcome'))['playerId'] as string
    await sendFlyingState(host, other, [0, 0, -5000])
    await sendFlyingState(other, host, [400, 0, -5000])
    await sendFlyingState(ally, host, [200, 0, -5000])
    await sendFlyingState(ejected, host, [500, 0, -5000], true)
    const accepted = airHit(hostId, otherId)

    sendHits(host, airHit(hostId, allyId), airHit(hostId, ejectedId), airHit(allyId, otherId), accepted)
    host.send(JSON.stringify({ type: 'profile-update', profile: BLUE }))
    expect(await Promise.all([other, ally, ejected].map(socket => hitsBeforeRosterUpdate(socket, hostId))))
      .toEqual([[accepted], [], []])
  })

  it('accepts a hit at exactly the longest range and refuses the next metre', async () => {
    const server = await startServer()
    const { host, other, hostId, otherId } = await twoSides(server.port)
    await sendFlyingState(host, other, [0, 0, -5000])
    for (const [weapon, distance] of [['GUN', 4500], ['MISSILE', 70500]] as const) {
      const hit = airHit(hostId, otherId, weapon)
      await sendFlyingState(other, host, [distance, 0, -5000])
      sendHits(host, hit)
      expect((await nextMessageOfType(other, 'combat-hits'))['hits']).toEqual([hit])

      await sendFlyingState(other, host, [distance + 1, 0, -5000])
      sendHits(host, hit)
      host.send(JSON.stringify({ type: 'profile-update', profile: BLUE }))
      expect(await hitsBeforeRosterUpdate(other, hostId)).toEqual([])
    }
  })

  it('nothing is sent without a hit and an empty batch is ignored', async () => {
    const server = await startServer()
    const { host, other, hostId, otherId } = await twoSides(server.port)
    await sendFlyingState(host, other, [0, 0, -5000])
    await sendFlyingState(other, host, [400, 0, -5000])
    const valid = airHit(hostId, otherId)
    sendHits(host)
    sendHits(host, valid, { ...valid, parts: [['ENGINE', 0.1, 0]] })
    host.send(JSON.stringify({ type: 'profile-update', profile: BLUE }))
    expect(await hitsBeforeRosterUpdate(other, hostId)).toEqual([])
  })

  it('limits combat batches per second independently of flight messages', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000)
    try {
      const server = await startServer()
      const { host, other, hostId, otherId } = await twoSides(server.port)
      await sendFlyingState(host, other, [0, 0, -5000])
      await sendFlyingState(other, host, [400, 0, -5000])
      const hit = airHit(hostId, otherId)
      for (let index = 0; index < 21; index++) sendHits(host, hit)
      host.send(JSON.stringify({ type: 'profile-update', profile: BLUE }))
      expect(await hitsBeforeRosterUpdate(other, hostId)).toHaveLength(20)

      now.mockReturnValue(11000)
      sendHits(host, hit)
      expect((await nextMessageOfType(other, 'combat-hits'))['hits']).toEqual([hit])
    } finally {
      now.mockRestore()
    }
  })

  // ── AI replication ─────────────────────────────────────────────────────────
  //
  // AI is simulated by the host alone and replicated to everyone else. The
  // server does not simulate, but it still tracks each AI's team and position
  // so hits involving one are range- and team-checked like any other.

  function aiEntity(id: string, team: 'BLUE' | 'RED', pos: [number, number, number]): Record<string, unknown> {
    return {
      id,
      aircraftId: 'mig29',
      team,
      label: 'Bandit',
      state: playerState(pos),
    }
  }

  it('relays AI from the host and from nobody else', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'RED', [0, 0, -5000])] }))
    const relayed = await nextMessageOfType(other, 'ai-state')
    expect((relayed['entities'] as unknown[]).length).toBe(1)

    // The non-host claiming to run AI would be spawning aircraft on everyone's
    // screen; the server drops it silently.
    other.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_evil', 'BLUE', [0, 0, -5000])] }))
    await expectNo('ai-state', other, host)

    host.close(); other.close()
  })

  it('rejects a malformed AI frame whole rather than in part', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({
      type: 'ai-state',
      epoch,
      entities: [aiEntity('ai_1', 'RED', [0, 0, -5000]), { id: 'ai_2', aircraftId: 'mig29' }],
    }))
    // Accepting the valid half would silently despawn everything after the bad
    // entry, since the frame is the complete live set.
    await expectNo('ai-state', host, other)

    host.close(); other.close()
  })

  it('a hit on an AI goes to the host alone', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)
    const observer = await connect(srv.port)
    observer.send(JSON.stringify(joinMsg(RED)))
    await nextMessageOfType(observer, 'welcome')
    const epoch = await takeOff(host, [host, other, observer])

    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'BLUE', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')
    await sendFlyingState(other, host, [100, 0, -5000])

    const hit = { ...airHit(otherId, 'ai_1'), parts: [['ENGINE', 0.9, 1]] } satisfies AirHit
    sendHits(other, hit)
    other.send(JSON.stringify({ type: 'profile-update', profile: RED }))
    expect(await Promise.all([host, observer].map(socket => hitsBeforeRosterUpdate(socket, otherId))))
      .toEqual([[hit], []])
  })

  it('refuses a hit on an AI of the shooter\'s own side', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    // A RED AI, shot at by the RED player.
    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'RED', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')
    other.send(JSON.stringify({ type: 'state', state: playerState([100, 0, -5000]) }))
    await nextMessageOfType(host, 'state')

    sendHits(other, { ...airHit(otherId, 'ai_1'), parts: [['ENGINE', 0.9, 1]] })
    other.send(JSON.stringify({ type: 'profile-update', profile: RED }))
    expect(await hitsBeforeRosterUpdate(host, otherId)).toEqual([])

    host.close(); other.close()
  })

  it('refuses a hit on an AI from impossibly far away', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'BLUE', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')
    other.send(JSON.stringify({ type: 'state', state: playerState([500_000, 0, -5000]) }))
    await nextMessageOfType(host, 'state')

    sendHits(other, { ...airHit(otherId, 'ai_1', 'MISSILE'), parts: [['ENGINE', 0.9, 1]] })
    other.send(JSON.stringify({ type: 'profile-update', profile: RED }))
    expect(await hitsBeforeRosterUpdate(host, otherId)).toEqual([])

    host.close(); other.close()
  })

  it('relays a missile hit from a host AI to the right pilot', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'BLUE', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')
    other.send(JSON.stringify({ type: 'state', state: playerState([200, 0, -5000]) }))
    await nextMessageOfType(host, 'state')

    const hit = { ...airHit('ai_1', otherId, 'MISSILE'), parts: [['WING_LEFT', 0.5, 1]] } satisfies AirHit
    sendAIHits(host, epoch, hit)
    expect((await nextMessageOfType(other, 'combat-hits'))['hits']).toEqual([hit])

    host.close(); other.close()
  })

  it("a guest cannot claim an AI's hit", async () => {
    const server = await startServer()
    const { host, other, hostId, otherId } = await twoSides(server.port)
    const epoch = await takeOff(host, [host, other])
    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'RED', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')
    await sendFlyingState(host, other, [100, 0, -5000])
    await sendFlyingState(other, host, [200, 0, -5000])
    const valid = airHit(otherId, hostId)

    sendAIHits(other, epoch, airHit('ai_1', hostId), valid)
    other.send(JSON.stringify({ type: 'profile-update', profile: RED }))
    expect(await hitsBeforeRosterUpdate(host, otherId)).toEqual([valid])
  })

  it('credits an AI kill to the shooter without moving the team score', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(host, 'match-state')
    await nextMessageOfType(other, 'match-state')

    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'BLUE', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')

    host.send(JSON.stringify({ type: 'ai-death', epoch, aiId: 'ai_1', killerId: otherId }))
    const death = await nextMessageOfType(other, 'ai-death')
    expect(death['aiId']).toBe('ai_1')
    expect(death['killerId']).toBe(otherId)
    expect(death['killerScore']).toEqual({ kills: 1, deaths: 0, groundKills: 0 })

    // The score limit is the PvP race. An AI kill must not advance it, or a
    // match could be won without meeting anyone.
    await expectNo('match-state', host, other)

    host.close(); other.close()
  })

  describe('co-op score', () => {
    async function coopMatch(scoreLimit: number, timeLimitSec: number) {
      const srv = await startServer()
      const { host, other, otherId } = await twoSides(srv.port)
      other.send(JSON.stringify({ type: 'profile-update', profile: BLUE }))
      await nextMessageOfType(host, 'peer-profile-update')
      host.send(JSON.stringify({
        type: 'set-match-config', config: { mode: 'TDM', scoreLimit, timeLimitSec, scenarioId: 'head_on_bvr' },
      }))
      await nextMessageOfType(other, 'match-config')
      host.send(JSON.stringify({ type: 'start-match' }))
      await nextMessageOfType(other, 'match-state')
      const epoch = await takeOff(host, [host, other])
      const entities = ['ai_1', 'ai_2'].map(id => aiEntity(id, 'RED', [0, 0, -5000]))
      host.send(JSON.stringify({ type: 'ai-state', epoch, entities }))
      await nextMessageOfType(other, 'ai-state')
      const bandit = (aiId: string, killerId: string | null): void =>
        host.send(JSON.stringify({ type: 'ai-death', epoch, aiId, killerId }))
      return { other, otherId, bandit }
    }

    it('counts bandits down against pilots lost, and the clock picks the leader', async () => {
      const { other, otherId, bandit } = await coopMatch(25, 1)

      bandit('ai_1', otherId)
      expect((await nextMessageOfType(other, 'match-state'))['match']).toMatchObject({ teamScores: { BLUE: 1, RED: 0 } })
      // Flown into the ground: still a bandit down.
      bandit('ai_2', null)
      expect((await nextMessageOfType(other, 'match-state'))['match']).toMatchObject({ teamScores: { BLUE: 2, RED: 0 } })
      other.send(JSON.stringify({ type: 'death', killerId: 'ai_1' }))
      expect((await nextMessageOfType(other, 'match-state'))['match']).toMatchObject({ teamScores: { BLUE: 2, RED: 1 } })

      expect((await nextMessageOfType(other, 'match-state'))['match']).toMatchObject({ phase: 'ENDED', winner: 'BLUE' })
    })

    it('ends at the score limit, for either side', async () => {
      const won = await coopMatch(2, 0)
      won.bandit('ai_1', won.otherId)
      won.bandit('ai_1', won.otherId)   // A repeat is not a second loss.
      won.bandit('ai_2', won.otherId)
      const states: unknown[] = []
      for (let i = 0; i < 3; i++) states.push((await nextMessageOfType(won.other, 'match-state'))['match'])
      expect(states).toMatchObject([
        { phase: 'LIVE', teamScores: { BLUE: 1 } }, { phase: 'LIVE', teamScores: { BLUE: 2 } },
        { phase: 'ENDED', winner: 'BLUE' },
      ])

      const lost = await coopMatch(1, 0)
      lost.other.send(JSON.stringify({ type: 'death', killerId: null }))
      await nextMessageOfType(lost.other, 'match-state')
      expect((await nextMessageOfType(lost.other, 'match-state'))['match']).toMatchObject({ phase: 'ENDED', winner: 'RED' })
    })
  })

  describe('co-op missions', () => {
    type Match = Record<string, unknown> & { startedAtMs: number; mission: Record<string, unknown> }

    async function choose(host: WebSocket, listener: WebSocket, scenarioId: string, limits = {}) {
      const config = { mode: 'TDM', scoreLimit: 25, timeLimitSec: 0, scenarioId, ...limits }
      host.send(JSON.stringify({ type: 'set-match-config', config }))
      await nextMessageOfType(listener, 'match-config')
    }

    /** The host runs the battlefield; `other` joined RED and is on BLUE by now. */
    async function mission(scenarioId: string, limits = {}) {
      const srv = await startServer()
      const pilots = await twoSides(srv.port)
      const { host, other } = pilots
      await choose(host, other, scenarioId, limits)
      host.send(JSON.stringify({ type: 'start-match' }))
      const match = (await nextMessageOfType(other, 'match-state'))['match'] as Match
      const epoch = await takeOff(host, [host, other])
      const { startedAtMs } = match
      const report = (objectiveId: string, leg = 0, at = startedAtMs): void =>
        other.send(JSON.stringify({ type: 'objective-met', startedAtMs: at, leg, objectiveId }))
      const bandits = async (...teams: Array<'BLUE' | 'RED'>) => {
        const entities = teams.map((team, i) => aiEntity(`ai_${i + 1}`, team, [0, 0, -5000]))
        host.send(JSON.stringify({ type: 'ai-state', epoch, entities }))
        await nextMessageOfType(other, 'ai-state')
      }
      const aiDown = (aiId: string): void =>
        host.send(JSON.stringify({ type: 'ai-death', epoch, aiId, killerId: null }))
      const manifest = (...phases: Array<string | null>) => {
        const units = phases.map((phaseId, i) => ({
          id: `gt:${scenarioId}:${phaseId ?? 'main'}:${i}`, unitType: 'ural', team: 'RED', positionNED: [0, 0, 0], phaseId,
        }))
        host.send(JSON.stringify({ type: 'ground-manifest', epoch, units }))
        return units
      }
      const bomb = (unit: { id: string }): void => host.send(JSON.stringify({
        type: 'combat-batch',
        batch: { ground: [{ targetId: unit.id, kind: 'BOMB', raw: 150, rounds: 1, startedAtMs }] },
      }))
      /** Match states until one passes, so a test does not count frames. */
      const until = async (socket: WebSocket, passes: (m: Match) => boolean): Promise<Match> => {
        for (;;) {
          const next = (await nextMessageOfType(socket, 'match-state'))['match'] as Match
          if (passes(next)) return next
        }
      }
      return { ...pilots, srv, match, report, bandits, aiDown, manifest, bomb, until }
    }

    it('a mission starts on its first leg and a late joiner is told where it is', async () => {
      const m = await mission('iron_hand')
      expect(m.match.mission).toMatchObject({ leg: 0, done: [], bandits: 0 })
      m.report('ih_push')
      await m.until(m.other, () => true)
      // The breather before the next leg is as long as a test waits for one message.
      await new Promise(resolve => setTimeout(resolve, 1000))
      await m.until(m.other, s => s.mission['leg'] === 1)
      for (const unit of m.manifest('sead', 'sead', 'strike')) if (unit.phaseId === 'sead') m.bomb(unit)
      await m.until(m.other, s => s.mission['groundKills'] === 2)

      const late = await connect(m.srv.port)
      late.send(JSON.stringify(joinMsg(RED)))
      const welcome = await nextMessageOfType(late, 'welcome')
      expect(welcome['match']).toMatchObject({ mission: { leg: 1, done: ['ih_push', 'ih_sams'] } })
      expect(welcome['assignedTeam']).toBe('BLUE')
      late.close(); m.host.close(); m.other.close()
    })

    it('ignores an objective from an earlier match', async () => {
      const m = await mission('iron_hand')
      m.report('ih_push', 0, m.match.startedAtMs - 1)
      await expectNo('match-state', m.other, m.host)
      m.host.close(); m.other.close()
    })

    it('counts a bandit that crashed, but not a lost wingman', async () => {
      const m = await mission('strike_package')
      await m.bandits('BLUE', 'RED')
      m.aiDown('ai_1')
      m.aiDown('ai_2')
      const next = (await nextMessageOfType(m.other, 'match-state'))['match']
      expect(next).toMatchObject({ mission: { airKills: 1, done: ['kill_cap'] }, teamScores: { BLUE: 0, RED: 0 } })
      m.host.close(); m.other.close()
    })

    it('ends the mission for everyone with the same outcome', async () => {
      const m = await mission('strike_package')
      const units = m.manifest(null, null)
      units.forEach(m.bomb)
      await m.bandits('RED')
      m.aiDown('ai_1')
      const ended = await Promise.all([m.host, m.other].map(s => m.until(s, x => x['phase'] === 'ENDED')))
      for (const end of ended) expect(end).toMatchObject({ outcome: 'success', winner: 'BLUE' })
      m.host.close(); m.other.close()
    })

    it('fails the mission when time runs out', async () => {
      const m = await mission('iron_hand', { timeLimitSec: 1 })
      const end = await m.until(m.other, s => s['phase'] === 'ENDED')
      expect(end).toMatchObject({ outcome: 'failure', winner: null })
      m.host.close(); m.other.close()
    })

    it('puts everyone on BLUE', async () => {
      const srv = await startServer()
      const { host, other, otherId } = await twoSides(srv.port)
      host.send(JSON.stringify({
        type: 'set-match-config', config: { mode: 'FFA', scoreLimit: 25, timeLimitSec: 0, scenarioId: 'iron_hand' },
      }))
      expect((await nextMessageOfType(other, 'match-config'))['config']).toMatchObject({ mode: 'TDM' })
      // The pilot who is moved is told as well.
      const moved = await nextMessageOfType(other, 'peer-profile-update')
      expect(moved).toMatchObject({ playerId: otherId, profile: { team: 'BLUE' } })

      await nextMessageOfType(host, 'peer-profile-update')
      other.send(JSON.stringify({ type: 'profile-update', profile: RED }))
      expect((await nextMessageOfType(host, 'peer-profile-update'))['profile']).toMatchObject({ team: 'BLUE' })
      expect((await nextMessageOfType(other, 'peer-profile-update'))['profile']).toMatchObject({ team: 'BLUE' })
      host.close(); other.close()
    })

    it('lost jets never end a mission', async () => {
      const m = await mission('iron_hand', { scoreLimit: 1 })
      m.other.send(JSON.stringify({ type: 'death', killerId: null }))
      await expectNo('match-state', m.other, m.host)
      m.report('ih_push')
      expect(await m.until(m.host, () => true)).toMatchObject({ phase: 'LIVE', teamScores: { BLUE: 0, RED: 0 } })
      m.host.close(); m.other.close()
    })

    it('forgets the mission back in the lobby', async () => {
      const m = await mission('iron_hand')
      m.host.send(JSON.stringify({ type: 'request-rematch' }))
      expect(await m.until(m.other, s => s['phase'] === 'LOBBY')).not.toHaveProperty('mission')
      m.host.close(); m.other.close()
    })
  })

  describe('close air support', () => {
    async function cas(limits = {}, send = true, server = {}) {
      const srv = await startServer(server)
      const pilots = await twoSides(srv.port)
      const { host, other } = pilots
      const config = { mode: 'TDM', scoreLimit: 1, timeLimitSec: 0, scenarioId: 'cas_open_field', ...limits }
      host.send(JSON.stringify({ type: 'set-match-config', config }))
      host.send(JSON.stringify({ type: 'start-match' }))
      const { startedAtMs } = (await nextMessageOfType(other, 'match-state'))['match'] as { startedAtMs: number }
      const epoch = await takeOff(host, [host, other])
      const units = (['TARGET', 'FRIENDLY'] as const).map((role, i) => ({
        id: `gt:cas_open_field:armour:${i}`, unitType: 'ural', team: role === 'TARGET' ? 'RED' : 'BLUE',
        positionNED: [0, 0, 0], phaseId: 'armour', role,
      }))
      if (send) host.send(JSON.stringify({ type: 'ground-manifest', epoch, units }))
      const bomb = (index: number) => host.send(JSON.stringify({
        type: 'combat-batch',
        batch: { ground: [{ targetId: units[index]!.id, kind: 'BOMB', raw: 150, rounds: 1, startedAtMs }] },
      }))
      const state = async () => (await nextMessageOfType(other, 'match-state'))['match']
      return { ...pilots, server: srv, bomb, state, startedAtMs }
    }

    it('a lost friendly ends the match for everyone as a failure with no winner', async () => {
      const m = await cas()
      m.bomb(1)
      const atMs = Date.now()
      const ended = (await nextLong(m.other))['match']
      expect(ended).toMatchObject({ phase: 'ENDED', outcome: 'failure', winner: null })
      expect(Date.now() - atMs).toBeGreaterThan(3500)
      m.host.close(); m.other.close()
    }, 10_000)

    const pass = (count: number, more = {}) => ({
      passId: count, taskId: 'armour', weapons: [{ weaponId: 'mk82', family: 'bomb', count, onThreat: 0, exemptWp: 0 }],
      deviations: [], wrongIds: [], friendlyIds: [], ...more,
    })
    const tell = (ws: WebSocket, startedAtMs: number, passes: object[], more = {}) =>
      ws.send(JSON.stringify({ type: 'cas-passes', startedAtMs, sortie: 1, final: false, passes, ...more }))
    const loads = (result: Record<string, unknown>) =>
      (result['passes'] as { weapons: { count: number }[] }[]).map(p => p.weapons[0]!.count)
    /** A mission that the clock ends after a second. */
    async function toTheEnd(server = {}) {
      const m = await cas({ timeLimitSec: 1 }, true, server)
      m.other.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
      await drain(m.other)
      /** Both have been told that it is over. */
      const over = () => Promise.all([m.host, m.other].map(async ws => {
        while (((await nextLong(ws))['match'] as { phase: string }).phase !== 'ENDED');
      }))
      return { ...m, over, end: () => { m.host.close(); m.other.close() } }
    }

    it('sends one result to all when every flying pilot has told his last passes', async () => {
      const m = await toTheEnd()
      tell(m.host, m.startedAtMs, [pass(1, { friendlyIds: ['gt:cas_open_field:armour:1'], playerId: m.hostId, text: 'mine' })])
      await expectNo('cas-passes', m.host, m.other)
      await m.over()
      const atMs = Date.now()
      tell(m.host, m.startedAtMs, [], { final: true })
      await expectNo('cas-result', m.host, m.other)
      tell(m.other, m.startedAtMs, [pass(2)], { final: true })
      const [first, second] = [await nextMessageOfType(m.host, 'cas-result'), await nextMessageOfType(m.other, 'cas-result')]
      expect(Date.now() - atMs).toBeLessThan(1500)
      expect(second).toEqual(first)
      const { passId: _one, ...one } = pass(1, { friendlyIds: ['gt:cas_open_field:armour:1'] })
      const { passId: _two, ...two } = pass(2)
      expect(first).toEqual({
        type: 'cas-result', startedAtMs: m.startedAtMs, outcome: 'failure', reason: 'time', passes: [one, two], lostJets: 0,
      })
      // It is out, and it is sent once.
      tell(m.other, m.startedAtMs, [pass(3)], { final: true })
      await expectNo('cas-result', m.other, m.host)
      m.end()
    }, 10_000)

    it('waits two seconds for a pilot who hangs, and not at all for one who is gone', async () => {
      const m = await toTheEnd()
      tell(m.other, m.startedAtMs, [pass(2)])
      await m.over()
      const atMs = Date.now()
      tell(m.host, m.startedAtMs, [pass(1)], { final: true })
      await new Promise(resolve => setTimeout(resolve, 1000))
      expect(loads(await nextMessageOfType(m.host, 'cas-result'))).toEqual([1, 2])
      expect(Date.now() - atMs).toBeGreaterThan(1800)
      expect(Date.now() - atMs).toBeLessThan(2600)
      m.end()

      for (const go of [(ws: WebSocket) => ws.send(JSON.stringify({ type: 'return-to-lobby' })), (ws: WebSocket) => ws.terminate()]) {
        const n = await toTheEnd()
        tell(n.other, n.startedAtMs, [pass(2)])
        await n.over()
        const goneMs = Date.now()
        tell(n.host, n.startedAtMs, [pass(1)], { final: true })
        go(n.other)
        expect(loads(await nextMessageOfType(n.host, 'cas-result'))).toEqual([1, 2])
        expect(Date.now() - goneMs).toBeLessThan(1000)
        n.end()
      }
    }, 15_000)

    it('keeps the passes and losses of a pilot whose seat has expired', async () => {
      const m = await toTheEnd({ reconnectGraceMs: 150 })
      tell(m.other, m.startedAtMs, [pass(2)])
      m.other.send(JSON.stringify({ type: 'death', killerId: null }))
      await drain(m.other)
      m.other.terminate()
      while (!String((await nextMessageOfType(m.host, 'notice'))['message']).includes('reconnect window closed'));
      expect(((await nextLong(m.host))['match'] as { phase: string }).phase).toBe('ENDED')
      const atMs = Date.now()
      tell(m.host, m.startedAtMs, [pass(1)], { final: true })
      const result = await nextMessageOfType(m.host, 'cas-result')
      expect(Date.now() - atMs).toBeLessThan(1000)
      expect(loads(result)).toEqual([1, 2])
      expect(result['lostJets']).toBe(1)
      m.host.close()
    }, 10_000)

    it('a loss during the hold counts and one after the end does not', async () => {
      const m = await toTheEnd()
      const die = (ws: WebSocket) => ws.send(JSON.stringify({ type: 'death', killerId: null }))
      const lobby = await connect(m.server.port)
      lobby.send(JSON.stringify(joinMsg(BLUE)))
      await nextMessageOfType(lobby, 'welcome')
      m.bomb(0)
      // Said twice, it is one loss; and who sits in the lobby has no jet to lose.
      die(m.other)
      die(m.other)
      die(lobby)
      expect(((await nextLong(m.host))['match'] as { phase: string; mission: object })).toMatchObject({ phase: 'LIVE', mission: { done: ['cas_open_field_armour'] } })
      await m.over()
      die(m.host)
      for (const ws of [m.host, m.other]) tell(ws, m.startedAtMs, [], { final: true })
      expect(await nextMessageOfType(m.host, 'cas-result')).toMatchObject({ outcome: 'success', lostJets: 1 })
      lobby.close()
      m.end()
    }, 10_000)

    it('refuses passes of another match, on a closed task, at an unknown unit or in a flood', async () => {
      const m = await toTheEnd()
      const [target, friendly] = ['gt:cas_open_field:armour:0', 'gt:cas_open_field:armour:1']
      tell(m.host, m.startedAtMs - 1, [pass(10)])
      for (const bad of [{ taskId: 'column' }, { wrongIds: ['ufo'] }]) tell(m.host, m.startedAtMs, [pass(11, bad)])
      await new Promise(resolve => setTimeout(resolve, 1050))
      await m.over()
      // A friendly is no neutral, and a target neither.
      for (const bad of [{ wrongIds: [friendly] }, { friendlyIds: [target] }]) tell(m.other, m.startedAtMs, [pass(12, bad)])
      for (let i = 1; i <= 8; i++) tell(m.host, m.startedAtMs, [pass(i)])
      await new Promise(resolve => setTimeout(resolve, 1000))
      expect(loads(await nextMessageOfType(m.host, 'cas-result'))).toEqual([1, 2, 3, 4])
      m.end()
    }, 10_000)

    it('forgets the passes and the result it owes when the room goes back to the lobby', async () => {
      const m = await toTheEnd()
      tell(m.host, m.startedAtMs, [pass(1)])
      await m.over()
      m.host.send(JSON.stringify({ type: 'request-rematch' }))
      tell(m.host, m.startedAtMs, [], { final: true })
      await new Promise(resolve => setTimeout(resolve, 2300))
      await expectNo('cas-result', m.host, m.other)
      m.end()
    }, 10_000)

    it('the last target is told at once and kept open for the reports', async () => {
      const m = await cas()
      m.bomb(0)
      expect(await m.state()).toMatchObject({ phase: 'LIVE', mission: { leg: 0, done: ['cas_open_field_armour'] } })
      m.host.close(); m.other.close()
    })

    it('relays a damage report with its sender and the targets the server still counts', async () => {
      const m = await cas()
      const report = { type: 'cas-report', startedAtMs: m.startedAtMs, task: 0, effect: 'none' }
      const truck = [{ targetId: 'ural', count: 1 }]
      m.host.send(JSON.stringify({
        ...report, playerId: m.otherId, remaining: [{ targetId: 't90', count: 9 }], text: 'Bandit on your six',
      }))
      expect(await nextMessageOfType(m.other, 'cas-report')).toEqual({ ...report, playerId: m.hostId, remaining: truck })
      await expectNo('cas-report', m.host, m.host)
      // The last target ends the task at once; the report on it comes later.
      m.bomb(0)
      m.host.send(JSON.stringify({ ...report, effect: 'destroyed', destroyed: truck }))
      expect(await nextMessageOfType(m.other, 'cas-report'))
        .toEqual({ ...report, effect: 'destroyed', destroyed: truck, playerId: m.hostId })
      m.host.close(); m.other.close()
    })

    it('drops a damage report that claims too much, comes too often or is not of this match', async () => {
      const m = await cas()
      const report = { type: 'cas-report', startedAtMs: m.startedAtMs, task: 0, effect: 'none' }
      const claim = { ...report, effect: 'destroyed', destroyed: [{ targetId: 'ural', count: 1 }] }
      for (const bad of [
        claim, { ...report, task: 1 }, { ...report, startedAtMs: m.startedAtMs - 1 },
      ]) {
        m.host.send(JSON.stringify(bad))
        await expectNo('cas-report', m.host, m.other)
      }
      m.bomb(0)
      // More than he destroyed, and another pilot's kill.
      m.host.send(JSON.stringify({ ...claim, destroyed: [{ targetId: 'ural', count: 2 }] }))
      await expectNo('cas-report', m.host, m.other)
      m.other.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
      m.other.send(JSON.stringify(claim))
      await expectNo('cas-report', m.other, m.host)
      await new Promise(resolve => setTimeout(resolve, 1100))
      for (let i = 0; i < 4; i++) m.host.send(JSON.stringify(report))
      const relayed = [...await drain(m.host), ...await drain(m.other)].filter(msg => msg['type'] === 'cas-report')
      expect(relayed).toHaveLength(2)
      m.host.close(); m.other.close()
    }, 10_000)

    it('relays a near miss without its sender, once in two seconds', async () => {
      const m = await cas()
      const warning = { type: 'cas-check-fire', startedAtMs: m.startedAtMs }
      for (const stale of [{ startedAtMs: m.startedAtMs - 1 }, { startedAtMs: String(m.startedAtMs) }]) {
        m.host.send(JSON.stringify({ ...warning, ...stale }))
        await expectNo('cas-check-fire', m.host, m.other)
      }
      const shoot = () => m.host.send(JSON.stringify({ ...warning, playerId: m.hostId, text: 'Pilot1 did it' }))
      const relayed = async (listener: WebSocket) => {
        await drain(m.host)
        return (await drain(listener)).filter(msg => msg['type'] === 'cas-check-fire')
      }
      shoot()
      shoot()
      expect(await relayed(m.other)).toEqual([warning])
      m.other.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
      m.other.send(JSON.stringify(warning))
      expect((await drain(m.other)).filter(msg => msg['type'] === 'cas-check-fire')).toEqual([])
      expect(await nextMessageOfType(m.host, 'cas-check-fire')).toEqual(warning)
      await new Promise(resolve => setTimeout(resolve, 2050))
      shoot()
      expect(await relayed(m.other)).toEqual([warning])
      m.host.close(); m.other.close()
    }, 10_000)

    it('tells only the shooter that he destroyed a friendly, and a late joiner nobody\'s name', async () => {
      const m = await cas()
      m.bomb(1)
      const lost = { id: expect.stringMatching(/:1$/), destroyed: true }
      expect(await nextMessageOfType(m.host, 'ground-delta'))
        .toMatchObject({ ...lost, killerId: m.hostId, killerScore: { groundKills: 0 } })
      expect(await nextMessageOfType(m.other, 'ground-delta')).toMatchObject({ ...lost, killerId: null, killerScore: null })
      const late = await connect(m.server.port)
      late.send(JSON.stringify(joinMsg(BLUE)))
      const { ground, peers } = await nextMessageOfType(late, 'welcome') as { ground: { units: unknown[] }; peers: { score: unknown }[] }
      expect(ground.units).toEqual([[lost.id, 0, true]])
      expect(peers.map(p => p.score)).toEqual([0, 0].map(groundKills => ({ kills: 0, deaths: 0, groundKills })))
      m.host.close(); m.other.close(); late.close()
    })

    it('the time limit fails a CAS mission and names no winner', async () => {
      const m = await cas({ timeLimitSec: 1 })
      expect(await m.state()).toMatchObject({ phase: 'ENDED', outcome: 'failure', winner: null })
      m.host.close(); m.other.close()
    })

    it('a time limit that runs out during the success hold keeps the success', async () => {
      const m = await cas({ timeLimitSec: 1 })
      m.bomb(0)
      await m.state()
      expect(await m.state()).toMatchObject({ phase: 'ENDED', outcome: 'success', winner: 'BLUE' })
      m.host.close(); m.other.close()
    })
  })

  it('ignores an AI death for something that was never alive', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({ type: 'ai-death', epoch, aiId: 'ai_ghost', killerId: otherId }))
    await expectNo('ai-death', host, other)

    host.close(); other.close()
  })

  it('clears the AI when the running player leaves, rather than orphaning it', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)
    const epoch = await takeOff(host, [host, other])

    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'RED', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')

    // Those aircraft lived in the host's process. A new owner never simulated
    // them, so everyone is told they are gone.
    host.close()
    const cleared = await nextMessageOfType(other, 'ai-state')
    expect(cleared['entities']).toEqual([])

    other.close()
  })

  /** The types that arrived before the sender's next roster change, which the server forwards in order. */
  async function typesBeforeRosterUpdate(socket: WebSocket, senderId: string): Promise<unknown[]> {
    const types: unknown[] = []
    for (;;) {
      const message = await nextMessage(socket)
      if (message['type'] === 'peer-profile-update' && message['playerId'] === senderId) return types
      types.push(message['type'])
    }
  }

  it('messages from an old epoch or another player change nothing', async () => {
    const server = await startServer()
    const { host, other, hostId, otherId } = await twoSides(server.port)
    await chooseGroundWar(host, other, 'TDM')
    host.send(JSON.stringify({ type: 'start-match' }))
    const { startedAtMs } = (await nextMessageOfType(other, 'match-state'))['match'] as { startedAtMs: number }
    const old = await takeOff(host, [host, other])
    await sendFlyingState(other, host, [400, 0, -5000])
    // The host goes to the lobby and comes back: the other pilot now runs the battlefield.
    host.send(JSON.stringify({ type: 'return-to-lobby' }))
    const epoch = (await nextMessageOfType(other, 'sim-changed'))['epoch'] as number
    await nextMessageOfType(host, 'sim-changed')
    await sendFlyingState(host, other, [0, 0, -5000])

    const units = [0, 1].map(index => ({
      id: `gt:ground_war:main:${index}`, unitType: 'ural', team: 'RED', positionNED: [1000, index * 200, 0], phaseId: null,
    }))
    const send = (socket: WebSocket, message: Record<string, unknown>) => socket.send(JSON.stringify(message))
    send(other, { type: 'ai-state', epoch, entities: [
      aiEntity('ai_blue', 'BLUE', [0, 0, -5000]), aiEntity('ai_red', 'RED', [0, 0, -5000]),
    ] })
    await nextMessageOfType(host, 'ai-state')

    const stale: Array<[WebSocket, unknown]> = [
      [host, epoch], [other, old], [other, undefined], [other, -1], [other, epoch + 0.5],
    ]
    for (const [socket, claimed] of stale) {
      send(socket, { type: 'ai-state', epoch: claimed, entities: [] })
      send(socket, { type: 'ai-death', epoch: claimed, aiId: 'ai_blue', killerId: hostId })
      send(socket, { type: 'ground-manifest', epoch: claimed, units: [units[0]] })
    }
    sendAIHits(host, epoch, airHit('ai_blue', otherId))
    sendAIHits(other, old, airHit('ai_red', hostId))
    send(host, { type: 'profile-update', profile: BLUE })
    send(other, { type: 'profile-update', profile: RED })
    expect(await typesBeforeRosterUpdate(other, hostId)).toEqual([])
    expect(await typesBeforeRosterUpdate(host, otherId)).toEqual([])

    // The AI are still there, and none of the stale unit lists was loaded.
    sendAIHits(other, epoch, airHit('ai_red', hostId))
    expect((await nextMessageOfType(host, 'combat-hits'))['hits']).toEqual([airHit('ai_red', hostId)])
    send(other, { type: 'ground-manifest', epoch, units: [units[1]] })
    send(host, { type: 'combat-batch', batch: {
      ground: units.map(unit => ({ targetId: unit.id, kind: 'BOMB', raw: 100, rounds: 1, startedAtMs })),
    } })
    expect(await nextMessageOfType(other, 'ground-delta')).toMatchObject({ id: units[1]!.id })
  })

  it('the host is preferred, then the longest connected pilot', async () => {
    const server = await startServer()
    // Connected in this order, so that socket order and admission order differ.
    const host = await connect(server.port)
    const late = await connect(server.port)
    const early = await connect(server.port)
    const first = await connect(server.port)
    const join = async (socket: WebSocket) => {
      socket.send(JSON.stringify(joinMsg(PROFILE)))
      return (await nextMessageOfType(socket, 'welcome'))['playerId'] as string
    }
    await join(first)
    const earlyId = await join(early)
    await join(late)
    const hostId = await join(host)
    first.close()
    expect(await nextMessageOfType(early, 'host-changed')).toMatchObject({ hostId })

    const fly = (socket: WebSocket) => socket.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
    const land = (socket: WebSocket) => socket.send(JSON.stringify({ type: 'return-to-lobby' }))
    const change = () => nextMessageOfType(early, 'sim-changed')
    /** Returns once the server has handled everything this pilot sent. */
    const handled = async (socket: WebSocket) => {
      socket.send(JSON.stringify({ type: 'ping', t: 1 }))
      await nextMessageOfType(socket, 'pong')
    }

    fly(late)
    const lateId = (await change())['playerId']
    fly(early)
    await handled(early)
    fly(host)
    await handled(host)
    expect(lateId).not.toBe(hostId)

    land(late)
    expect(await change()).toMatchObject({ playerId: hostId, handover: true })
    fly(late)
    await handled(late)
    land(host)
    expect(await change()).toMatchObject({ playerId: earlyId, handover: true })
  })

  it('running the battlefield gives no room rights', async () => {
    const server = await startServer()
    const { host, other, otherId } = await twoSides(server.port)
    await takeOff(host, [host, other])
    await sendFlyingState(other, host, [400, 0, -5000])
    host.send(JSON.stringify({ type: 'return-to-lobby' }))
    expect(await nextMessageOfType(other, 'sim-changed')).toMatchObject({ playerId: otherId, handover: true })

    /** What the room was told before the server answered this pilot's ping. */
    const answered = async () => {
      other.send(JSON.stringify({ type: 'ping', t: 1 }))
      const types: unknown[] = []
      for (;;) {
        const { type } = await nextMessage(other)
        if (type === 'pong') return types.filter(t => t === 'match-config' || t === 'match-state')
        types.push(type)
      }
    }
    const config = { mode: 'TDM', scoreLimit: 2, timeLimitSec: 60 }
    other.send(JSON.stringify({ type: 'set-match-config', config }))
    other.send(JSON.stringify({ type: 'start-match' }))
    expect(await answered()).toEqual([])

    host.send(JSON.stringify({ type: 'start-match' }))
    expect((await nextMessageOfType(other, 'match-state'))['match']).toMatchObject({ phase: 'LIVE' })
    other.send(JSON.stringify({ type: 'request-rematch' }))
    expect(await answered()).toEqual([])
  })

  it('a hit on an AI goes to the player who runs it', async () => {
    const server = await startServer()
    const { host, other } = await twoSides(server.port)
    const shooter = await connect(server.port)
    shooter.send(JSON.stringify(joinMsg(RED)))
    const shooterId = (await nextMessageOfType(shooter, 'welcome'))['playerId'] as string
    // The host never takes off, so the next pilot to fly runs the battlefield.
    const epoch = await takeOff(other, [host, other, shooter])
    other.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'BLUE', [0, 0, -5000])] }))
    await nextMessageOfType(shooter, 'ai-state')
    await sendFlyingState(shooter, other, [100, 0, -5000])

    const hit = airHit(shooterId, 'ai_1')
    sendHits(shooter, hit)
    shooter.send(JSON.stringify({ type: 'profile-update', profile: RED }))
    expect(await Promise.all([other, host].map(socket => hitsBeforeRosterUpdate(socket, shooterId))))
      .toEqual([[hit], []])
  })

  it('an old epoch does not lose the player\'s own hits', async () => {
    const server = await startServer()
    const { host, other, hostId, otherId } = await twoSides(server.port)
    const epoch = await takeOff(host, [host, other])
    await sendFlyingState(other, host, [400, 0, -5000])
    host.send(JSON.stringify({ type: 'ai-state', epoch, entities: [aiEntity('ai_1', 'BLUE', [0, 0, -5000])] }))
    await nextMessageOfType(other, 'ai-state')

    const [fromAI, own] = [airHit('ai_1', otherId), airHit(hostId, otherId)]
    for (const claimed of [epoch - 1, undefined]) {
      sendAIHits(host, claimed, fromAI, own)
      host.send(JSON.stringify({ type: 'profile-update', profile: BLUE }))
      expect(await hitsBeforeRosterUpdate(other, hostId)).toEqual([own])
    }
    sendAIHits(host, epoch, fromAI, own)
    expect((await nextMessageOfType(other, 'combat-hits'))['hits']).toEqual([fromAI, own])
  })

  it('names the first joined peer as host and ships the rules in the welcome', async () => {
    const srv = await startServer()
    const a = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(BLUE)))
    const welcome = await nextMessageOfType(a, 'welcome')

    expect(welcome['hostId']).toBe(welcome['playerId'])
    expect(welcome['config']).toEqual(DEFAULT_MATCH_CONFIG)
    expect(welcome['match']).toMatchObject({ phase: 'LOBBY', winner: null })

    a.close()
  })

  it('takes config only from the host', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)

    // A non-host asking for a two-kill match must be ignored outright.
    other.send(JSON.stringify({
      type: 'set-match-config',
      config: { mode: 'TDM', scoreLimit: 2, timeLimitSec: 60 },
    }))
    host.send(JSON.stringify({
      type: 'set-match-config',
      config: { mode: 'TDM', scoreLimit: 7, timeLimitSec: 60 },
    }))

    const applied = await nextMessageOfType(other, 'match-config')
    expect((applied['config'] as Record<string, unknown>)['scoreLimit']).toBe(7)

    host.close(); other.close()
  })

  it('rejects a malformed config', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)

    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'SIEGE', scoreLimit: 5, timeLimitSec: 60 } }))
    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: -1, timeLimitSec: 60 } }))
    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 9, timeLimitSec: 60 } }))

    const applied = await nextMessageOfType(other, 'match-config')
    expect((applied['config'] as Record<string, unknown>)['scoreLimit']).toBe(9)

    host.close(); other.close()
  })

  it('goes LIVE for everyone when the host starts', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)

    host.send(JSON.stringify({ type: 'start-match' }))
    const [toHost, toOther] = await Promise.all([
      nextMessageOfType(host, 'match-state'),
      nextMessageOfType(other, 'match-state'),
    ])
    for (const msg of [toHost, toOther]) {
      expect((msg['match'] as Record<string, unknown>)['phase']).toBe('LIVE')
    }

    host.close(); other.close()
  })

  it('ignores start-match from a non-host', async () => {
    const srv = await startServer()
    const { host, other } = await twoSides(srv.port)

    other.send(JSON.stringify({ type: 'start-match' }))
    await expectNo('match-state', other, host)

    host.close(); other.close()
  })

  it('accumulates team score and ends the match on the score limit', async () => {
    const srv = await startServer()
    const { host, other, hostId } = await twoSides(srv.port)

    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 1, timeLimitSec: 0 } }))
    await nextMessageOfType(other, 'match-config')
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(other, 'match-state')

    // The RED pilot reports being shot down by the BLUE host.
    other.send(JSON.stringify({ type: 'death', killerId: hostId }))

    // One kill hits the limit, so the very next state both clients see is ENDED.
    const ended = await nextMessageOfType(other, 'match-state').then(async m => {
      let msg = m
      while ((msg['match'] as Record<string, unknown>)['phase'] !== 'ENDED') {
        msg = await nextMessageOfType(other, 'match-state')
      }
      return msg
    })
    const state = ended['match'] as Record<string, unknown>
    expect(state['winner']).toBe('BLUE')
    expect(state['teamScores']).toEqual({ BLUE: 1, RED: 0 })

    host.close(); other.close()
  })

  it('ends on the time limit with whoever leads', async () => {
    const srv = await startServer()
    const { host, other, hostId } = await twoSides(srv.port)

    // A score limit high enough that only the clock can end this.
    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 99, timeLimitSec: 1 } }))
    await nextMessageOfType(other, 'match-config')
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(other, 'match-state')

    other.send(JSON.stringify({ type: 'death', killerId: hostId }))

    let msg = await nextMessageOfType(other, 'match-state')
    while ((msg['match'] as Record<string, unknown>)['phase'] !== 'ENDED') {
      msg = await nextMessageOfType(other, 'match-state')
    }
    expect((msg['match'] as Record<string, unknown>)['winner']).toBe('BLUE')

    host.close(); other.close()
  })

  it('resets scores and returns to the lobby on rematch', async () => {
    const srv = await startServer()
    const { host, other, hostId } = await twoSides(srv.port)

    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 1, timeLimitSec: 0 } }))
    await nextMessageOfType(other, 'match-config')
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(other, 'match-state')
    other.send(JSON.stringify({ type: 'death', killerId: hostId }))

    let msg = await nextMessageOfType(other, 'match-state')
    while ((msg['match'] as Record<string, unknown>)['phase'] !== 'ENDED') {
      msg = await nextMessageOfType(other, 'match-state')
    }

    host.send(JSON.stringify({ type: 'request-rematch' }))
    msg = await nextMessageOfType(other, 'match-state')
    while ((msg['match'] as Record<string, unknown>)['phase'] !== 'LOBBY') {
      msg = await nextMessageOfType(other, 'match-state')
    }
    const state = msg['match'] as Record<string, unknown>
    expect(state['teamScores']).toEqual({ BLUE: 0, RED: 0 })
    expect(state['winner']).toBeNull()

    host.close(); other.close()
  })

  it('refuses to credit a kill claimed against a teammate', async () => {
    // Deaths are client-authoritative. Without a same-side check a client could
    // hand its own team a free point just by claiming its wingman shot it down.
    const srv = await startServer()
    const host = await connect(srv.port)
    host.send(JSON.stringify(joinMsg(BLUE)))
    const welcomeHost = await nextMessageOfType(host, 'welcome')
    const ally = await connect(srv.port)
    ally.send(JSON.stringify(joinMsg(BLUE)))
    await nextMessageOfType(ally, 'welcome')

    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 5, timeLimitSec: 0 } }))
    await nextMessageOfType(ally, 'match-config')
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(ally, 'match-state')

    ally.send(JSON.stringify({ type: 'death', killerId: welcomeHost['playerId'] }))

    // The death is real — it still counts against the victim — but it has no
    // killer, so no team score moves and no match-state broadcast follows.
    const death = await nextMessageOfType(ally, 'death')
    expect(death['killerId']).toBeNull()
    expect(death['killerScore']).toBeNull()
    expect(death['victimScore']).toEqual({ kills: 0, deaths: 1, groundKills: 0 })
    await expectNo('match-state', ally, ally)

    host.close(); ally.close()
  })

  describe('free-for-all', () => {
    async function sameTeamPair(port: number, limit: number): Promise<{
      host: WebSocket; ally: WebSocket; hostId: string; allyId: string
    }> {
      const host = await connect(port)
      host.send(JSON.stringify(joinMsg(BLUE)))
      const wh = await nextMessageOfType(host, 'welcome')
      const ally = await connect(port)
      ally.send(JSON.stringify(joinMsg(BLUE)))
      const wa = await nextMessageOfType(ally, 'welcome')
      host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'FFA', scoreLimit: limit, timeLimitSec: 0 } }))
      await nextMessageOfType(ally, 'match-config')
      host.send(JSON.stringify({ type: 'start-match' }))
      await nextMessageOfType(ally, 'match-state')
      return { host, ally, hostId: wh['playerId'] as string, allyId: wa['playerId'] as string }
    }

    it('lets pilots who share a team value shoot each other', async () => {
      const srv = await startServer()
      const { host, ally, hostId, allyId } = await sameTeamPair(srv.port, 5)
      host.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
      ally.send(JSON.stringify({ type: 'state', state: playerState([300, 0, -5000]) }))
      await nextMessageOfType(ally, 'state')
      await nextMessageOfType(host, 'state')
      const hit = { ...airHit(hostId, allyId), parts: [['ENGINE', 0.5, 1]] } satisfies AirHit
      sendHits(host, hit)
      expect((await nextMessageOfType(ally, 'combat-hits'))['hits']).toEqual([hit])
      host.close(); ally.close()
    })

    it('credits the kill and ends on the first pilot to the score limit', async () => {
      const srv = await startServer()
      const { host, ally, hostId } = await sameTeamPair(srv.port, 1)
      ally.send(JSON.stringify({ type: 'death', killerId: hostId }))
      const death = await nextMessageOfType(ally, 'death')
      expect(death['killerId']).toBe(hostId)

      let msg = await nextMessageOfType(ally, 'match-state')
      while ((msg['match'] as Record<string, unknown>)['phase'] !== 'ENDED') {
        msg = await nextMessageOfType(ally, 'match-state')
      }
      const state = msg['match'] as Record<string, unknown>
      expect(state['winnerId']).toBe(hostId)
      expect(state['winner']).toBeNull()
      expect(state['teamScores']).toEqual({ BLUE: 0, RED: 0 })
      host.close(); ally.close()
    })

    it('ends a timed match with the top pilot, or a draw on a tie', async () => {
      const srv = await startServer()
      const host = await connect(srv.port)
      host.send(JSON.stringify(joinMsg(BLUE)))
      const wh = await nextMessageOfType(host, 'welcome')
      const other = await connect(srv.port)
      other.send(JSON.stringify(joinMsg(RED)))
      await nextMessageOfType(other, 'welcome')
      host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'FFA', scoreLimit: 99, timeLimitSec: 1 } }))
      await nextMessageOfType(other, 'match-config')
      host.send(JSON.stringify({ type: 'start-match' }))
      await nextMessageOfType(other, 'match-state')
      other.send(JSON.stringify({ type: 'death', killerId: wh['playerId'] }))

      let msg = await nextMessageOfType(other, 'match-state')
      while ((msg['match'] as Record<string, unknown>)['phase'] !== 'ENDED') {
        msg = await nextMessageOfType(other, 'match-state')
      }
      expect((msg['match'] as Record<string, unknown>)['winnerId']).toBe(wh['playerId'])
      host.close(); other.close()
    })
  })

  it('stops scoring once the match has ended', async () => {
    const srv = await startServer()
    const { host, other, hostId } = await twoSides(srv.port)

    host.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 1, timeLimitSec: 0 } }))
    await nextMessageOfType(other, 'match-config')
    host.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(other, 'match-state')

    other.send(JSON.stringify({ type: 'death', killerId: hostId }))
    let msg = await nextMessageOfType(other, 'match-state')
    while ((msg['match'] as Record<string, unknown>)['phase'] !== 'ENDED') {
      msg = await nextMessageOfType(other, 'match-state')
    }

    // A late kill after the buzzer must not move the personal tallies either,
    // or the end-of-match board disagrees with the score that won it.
    const later = Date.now() + DEATH_DEBOUNCE_WINDOW_MS
    const now = vi.spyOn(Date, 'now').mockImplementation(() => later)
    let lateDeath: Record<string, unknown>
    try {
      other.send(JSON.stringify({ type: 'death', killerId: hostId }))
      lateDeath = await nextMessageOfType(other, 'death')
    } finally {
      now.mockRestore()
    }
    expect(lateDeath['killerScore']).toEqual({ kills: 1, deaths: 0, groundKills: 0 })
    expect(lateDeath['victimScore']).toEqual({ kills: 0, deaths: 1, groundKills: 0 })

    host.close(); other.close()
  })

  it('promotes a new host when the current one leaves', async () => {
    const srv = await startServer()
    const { host, other, otherId } = await twoSides(srv.port)

    host.close()
    const changed = await nextMessageOfType(other, 'host-changed')
    expect(changed['hostId']).toBe(otherId)

    // And the new host's rules are now taken.
    other.send(JSON.stringify({ type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 3, timeLimitSec: 0 } }))
    const applied = await nextMessageOfType(other, 'match-config')
    expect((applied['config'] as Record<string, unknown>)['scoreLimit']).toBe(3)

    other.close()
  })
})

describe('GameServer — reconnect grace period', () => {
  async function liveMatch(srv: GameServer) {
    const a = await connect(srv.port)
    a.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessageOfType(a, 'welcome')
    const b = await connect(srv.port)
    b.send(JSON.stringify(joinMsg(PROFILE)))
    const wb = await nextMessageOfType(b, 'welcome')
    a.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(b, 'match-state')
    return { a, b, bId: wb['playerId'] as string, bToken: wb['resumeToken'] as string }
  }

  async function notice(ws: WebSocket, text: string): Promise<string> {
    for (let i = 0; i < 20; i++) {
      const msg = await nextMessageOfType(ws, 'notice')
      if (String(msg['message']).includes(text)) return String(msg['message'])
    }
    throw new Error(`no notice containing "${text}"`)
  }

  it('restores one identity, once, inside the window', async () => {
    const srv = await startServer({ reconnectGraceMs: 5_000 })
    const { a, b, bId, bToken } = await liveMatch(srv)
    b.terminate()
    expect(await notice(a, 'Seat held')).toContain(bId)

    const back = await connect(srv.port)
    back.send(JSON.stringify(joinMsg(PROFILE, { resumeToken: bToken })))
    const welcome = await nextMessageOfType(back, 'welcome')
    expect(welcome['playerId']).toBe(bId)
    expect(welcome['resumed']).toBe(true)
    expect(await notice(a, 'reconnected')).toContain(bId)

    // The token is spent: a second socket presenting it is a new pilot.
    const copy = await connect(srv.port)
    copy.send(JSON.stringify(joinMsg(PROFILE, { resumeToken: bToken })))
    const second = await nextMessageOfType(copy, 'welcome')
    expect(second['playerId']).not.toBe(bId)
    expect(second['resumed']).toBe(false)
    a.close(); back.close(); copy.close()
  })

  it('a returning pilot keeps his ground kills', async () => {
    const srv = await startServer({ reconnectGraceMs: 5_000 })
    const host = await connect(srv.port)
    host.send(JSON.stringify(joinMsg({ ...PROFILE, team: 'BLUE' })))
    await nextMessageOfType(host, 'welcome')
    const pilot = await connect(srv.port)
    pilot.send(JSON.stringify(joinMsg({ ...PROFILE, team: 'RED' })))
    const { playerId, resumeToken } = await nextMessageOfType(pilot, 'welcome')
    const epoch = await takeOff(host, [host, pilot])
    host.send(JSON.stringify({
      type: 'set-match-config', config: { mode: 'TDM', scoreLimit: 40, timeLimitSec: 0, scenarioId: 'ground_war' },
    }))
    host.send(JSON.stringify({ type: 'start-match' }))
    const { startedAtMs } = (await nextMessageOfType(pilot, 'match-state'))['match'] as { startedAtMs: number }
    const unit = { id: 'gt:ground_war:main:0', unitType: 'ural', team: 'BLUE', positionNED: [0, 0, 0], phaseId: null }
    // A second unit keeps BLUE in the match after the first is gone.
    host.send(JSON.stringify({ type: 'ground-manifest', epoch, units: [unit, { ...unit, id: 'gt:ground_war:main:1' }] }))
    // The host hears the state only after the server has handled the unit list.
    host.send(JSON.stringify({ type: 'ping', t: 1 }))
    await nextMessageOfType(host, 'pong')
    pilot.send(JSON.stringify({ type: 'state', state: playerState([0, 0, -5000]) }))
    pilot.send(JSON.stringify({
      type: 'combat-batch', batch: { ground: [{ targetId: unit.id, kind: 'BOMB', raw: 100, rounds: 1, startedAtMs }] },
    }))
    expect((await nextMessageOfType(host, 'ground-delta'))['killerScore'])
      .toEqual({ kills: 0, deaths: 0, groundKills: 1 })

    pilot.terminate()
    await notice(host, 'Seat held')
    const back = await connect(srv.port)
    back.send(JSON.stringify(joinMsg({ ...PROFILE, team: 'RED' }, { resumeToken })))
    const welcome = await nextMessageOfType(back, 'welcome')
    expect(welcome['playerId']).toBe(playerId)
    expect(welcome['score']).toEqual({ kills: 0, deaths: 0, groundKills: 1 })
    host.close(); back.close()
  })

  it('the welcome carries the ground state only when a match has a unit list', async () => {
    const srv = await startServer()
    const join = async () => {
      const socket = await connect(srv.port)
      socket.send(JSON.stringify(joinMsg(PROFILE)))
      return { socket, welcome: await nextMessageOfType(socket, 'welcome') }
    }
    const host = await join()
    expect(host.welcome).not.toHaveProperty('ground')
    // A live match in a scenario with no ground units sends no list, so there is no state either.
    host.socket.send(JSON.stringify({ type: 'start-match' }))
    await nextMessageOfType(host.socket, 'match-state')
    const late = await join()
    expect(late.welcome).not.toHaveProperty('ground')
    host.socket.close(); late.socket.close()
  })

  it('tells everyone when the window closes and forgets the seat', async () => {
    const srv = await startServer({ reconnectGraceMs: 150 })
    const { a, b, bId, bToken } = await liveMatch(srv)
    b.terminate()
    await notice(a, 'Seat held')
    expect(await notice(a, 'reconnect window closed')).toContain(bId)

    const late = await connect(srv.port)
    late.send(JSON.stringify(joinMsg(PROFILE, { resumeToken: bToken })))
    const welcome = await nextMessageOfType(late, 'welcome')
    expect(welcome['resumed']).toBe(false)
    expect(welcome['playerId']).not.toBe(bId)
    a.close(); late.close()
  })
})

describe('weapon-fx', () => {
  const release = (id: string, north = 0) =>
    ({ id, weaponId: 'mk82', positionNED: [north, 0, -5000], velocityNED: [200, 0, 0] })
  const impact = (id: string) => ({ id, weaponId: 'mk82', positionNED: [9000, 0, 0] })

  /** Two pilots, the sender in the air unless told otherwise. */
  async function pilots(airborne = true) {
    const server = await startServer()
    const [sender, other] = [await connect(server.port), await connect(server.port)]
    sender.send(JSON.stringify(joinMsg(PROFILE)))
    const id = (await nextMessageOfType(sender, 'welcome'))['playerId'] as string
    other.send(JSON.stringify(joinMsg(PROFILE)))
    await nextMessageOfType(other, 'welcome')
    const state = (over: object = {}) => sender.send(JSON.stringify({ type: 'state', state: { ...playerState([0, 0, -5000]), ...over } }))
    if (airborne) state()
    return {
      sender, other, id, state,
      send: (fx: object) => sender.send(JSON.stringify({ type: 'weapon-fx', ...fx })),
      /** What the other pilot was passed on of everything sent so far. */
      async relayed() {
        await drain(sender)
        return (await drain(other)).filter(m => m['type'] === 'weapon-fx')
      },
    }
  }

  it('relays a release within 500 m of the jet and drops one beyond it', async () => {
    const p = await pilots()
    p.send({ playerId: 'peer_x', release: [release('near', 500), release('far', 501)] })
    p.send({ release: [release('far', 501)] })
    p.send({ release: [release('far', 501)], impact: [impact('b1')] })
    expect(await p.relayed()).toEqual([
      { type: 'weapon-fx', playerId: p.id, release: [release('near', 500)] },
      { type: 'weapon-fx', playerId: p.id, impact: [impact('b1')] },
    ])
    expect((await drain(p.sender)).filter(m => m['type'] === 'weapon-fx')).toEqual([])
  })

  it('drops the 21st weapon message of a second', async () => {
    const p = await pilots()
    for (let i = 1; i <= 21; i++) p.send({ impact: [impact(`b${i}`)] })
    expect((await p.relayed()).map(m => (m['impact'] as Array<{ id: string }>)[0]!.id))
      .toEqual(Array.from({ length: 20 }, (_, i) => `b${i + 1}`))
    expect(p.sender.readyState).toBe(WebSocket.OPEN)
    // His other messages still count.
    p.state()
    await nextMessageOfType(p.other, 'state')
  })

  it('an impact is relayed for a pilot who is down, a release only for one who flies', async () => {
    const p = await pilots(false)
    p.send({ release: [release('b1')], impact: [impact('b2')] })
    p.state({ ejected: true })
    p.send({ impact: [impact('b3')] })
    expect(await p.relayed()).toEqual([
      { type: 'weapon-fx', playerId: p.id, impact: [impact('b2')] },
      { type: 'weapon-fx', playerId: p.id, impact: [impact('b3')] },
    ])
  })

  it('weapons of an earlier match are dropped, and unmarked ones pass', async () => {
    const p = await pilots()
    p.send({ startedAtMs: 1, impact: [impact('b1')] })
    p.send({ startedAtMs: 0, impact: [impact('b2')] })
    p.send({ impact: [impact('b3')] })
    expect(await p.relayed()).toEqual([
      { type: 'weapon-fx', playerId: p.id, impact: [impact('b2')] },
      { type: 'weapon-fx', playerId: p.id, impact: [impact('b3')] },
    ])
  })

  it('a broken weapon message is refused whole', async () => {
    const p = await pilots()
    p.send({ release: [release('b1'), { ...release('b2'), weaponId: 'nuke' }], impact: [impact('b3')] })
    p.send({})
    expect(await p.relayed()).toEqual([])
  })
})
