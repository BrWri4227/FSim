import { createGameServer, type GameServer } from '../server/GameServer'
import { isValidSessionPort } from '../shared/network/MultiplayerTypes'

/** The OS may allocate an ephemeral port which browser WebSockets cannot use. */
export async function startTestSession(
  opts: Partial<Parameters<typeof createGameServer>[0]> = {},
): Promise<GameServer> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const server = await createGameServer({ heartbeatIntervalMs: 60_000, ...opts, host: '127.0.0.1', port: 0 })
    if (isValidSessionPort(server.port)) return server
    await server.close()
  }
  throw new Error('No browser-compatible ephemeral port was allocated')
}
