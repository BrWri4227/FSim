import { connect, createServer, type AddressInfo, type Socket } from 'node:net'

/** Passes a connection through so that a test can cut it, as a dropped link would. */
export async function droppableLink() {
  const sockets: Socket[] = []
  let target = 0
  const proxy = createServer(from => {
    const to = connect(target, '127.0.0.1')
    for (const socket of [from, to]) socket.on('error', () => {})
    from.pipe(to).pipe(from)
    sockets.push(from, to)
  })
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve))
  const drop = () => { for (const socket of sockets.splice(0)) socket.destroy() }
  return {
    to(port: number) {
      target = port
      return (proxy.address() as AddressInfo).port
    },
    drop,
    close() {
      drop()
      proxy.close()
    },
  }
}
