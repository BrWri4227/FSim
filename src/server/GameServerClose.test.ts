import { connect } from 'node:net'
import { expect, it } from 'vitest'
import { startTestSession } from '../test/sessionServer'

it('closes without waiting for a player whose connection has stalled', async () => {
  const server = await startTestSession()
  // Joins by hand and then reads nothing, so it never answers the goodbye.
  const stalled = connect(server.port, '127.0.0.1')
  stalled.on('error', () => { /* cut off by the server */ })
  stalled.write([
    'GET / HTTP/1.1', 'Host: localhost', 'Upgrade: websocket', 'Connection: Upgrade',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13', '', '',
  ].join('\r\n'))
  await new Promise(resolve => stalled.once('data', resolve))
  stalled.pause()

  const startedMs = performance.now()
  await server.close()
  expect(performance.now() - startedMs).toBeLessThan(5000)
  stalled.destroy()
}, 40_000)
