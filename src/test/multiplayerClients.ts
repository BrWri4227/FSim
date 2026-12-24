import { afterEach } from 'vitest'
import { MultiplayerClient } from '../renderer/network/MultiplayerClient'
import type { NetPlayerState, Team } from '../shared/network/MultiplayerTypes'
import type { Vec3 } from '../renderer/types/common'
import { startTestSession } from './sessionServer'

export function multiplayerClients() {
  const servers: Awaited<ReturnType<typeof startTestSession>>[] = []
  const clients: MultiplayerClient[] = []

  afterEach(async () => {
    for (const client of clients.splice(0)) client.disconnect()
    while (servers.length) await servers.pop()!.close()
  })

  async function startServer(options?: Parameters<typeof startTestSession>[0]) {
    const server = await startTestSession(options)
    servers.push(server)
    return server
  }

  async function joinClient(
    port: number,
    callsign: string,
    aircraftId = 'f16c',
    team: Team = 'BLUE',
    options: { password?: string; autoTeam?: boolean } = {},
  ): Promise<MultiplayerClient> {
    const client = new MultiplayerClient({ aircraftId, callsign, team })
    clients.push(client)
    await client.connect({ mode: 'join', host: '127.0.0.1', port }, options.password, options.autoTeam)
    await waitFor(() => client.getLocalPlayerId() !== null, `${callsign} never received a welcome`)
    return client
  }

  return { startServer, joinClient, clients }
}

/**
 * Poll until an asynchronous network update arrives. The simulated gunfights take
 * a second on an idle machine, so the limit leaves room for a busy one.
 */
export async function waitFor(predicate: () => boolean, message: string, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`timed out: ${message}`)
}

export function playerState(positionNED: Vec3, overrides: Partial<NetPlayerState> = {}): NetPlayerState {
  return {
    positionNED,
    velocityNED: [200, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.6,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'RWS', sttTargetId: null },
    missiles: [],
    countermeasures: null,
    ...overrides,
  }
}

/** Force an immediate send regardless of the 20 Hz throttle. */
export function pushState(client: MultiplayerClient, position: Vec3, overrides?: Partial<NetPlayerState>): void {
  client.queueState(playerState(position, overrides))
  client.flushStateSend(1)
}
