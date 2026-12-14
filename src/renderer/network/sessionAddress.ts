import { isValidSessionPort, sessionPortError } from './MultiplayerTypes'

/** Full URLs own their path and port. A bare address uses the port field unless explicitly supplied. */
export function resolveSessionUrl(host: string, port: number): string {
  const input = host.trim()
  const full = /^wss?:\/\//i.test(input)
  const invalid = 'Enter a host, host:port or ws:// or wss:// address.'
  if (!input || /\s/.test(input) || (!full && /[/?#]/.test(input))) throw new Error(invalid)
  const embedded = /:\d+$/.test(input)
  if (!full && !embedded && !isValidSessionPort(port)) throw new Error(sessionPortError(port))
  let url: URL
  try {
    url = new URL(full ? input : `ws://${input}${embedded ? '' : ':' + port}`)
  } catch {
    throw new Error(invalid)
  }
  if (url.username || url.password || input.includes('#')) throw new Error(invalid)
  // Standard web ports are valid for a reverse proxy, even though the game
  // itself only hosts on unprivileged ports.
  if (url.port && !isValidSessionPort(Number(url.port))) throw new Error(sessionPortError(Number(url.port)))
  return url.pathname === '/' && !url.search ? url.origin : url.href
}

export function sessionAddressLabel(host: string, port: number): string {
  return resolveSessionUrl(host, port).replace(/^ws:\/\//, '')
}
