export {}

/** A session heard on the local network (see src/main/lanDiscovery.ts). */
export interface LanSession {
  name: string
  host: string
  port: number
  players: number
  maxPlayers: number
}

/** Auto-update progress, from src/main/updater.ts. */
export type UpdateStatus =
  | { state: 'idle' } | { state: 'checking' } | { state: 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string }

declare global {
  interface Window {
    /**
     * Injected by the preload script. Optional because it genuinely can be
     * absent: the renderer-only dev server (vite.renderer.config.ts) has no
     * Electron behind it, and a preload that fails to load leaves it undefined.
     * Callers must handle that rather than assume a bridge.
     */
    fsim?: {
      version: string
      /** Absent on preloads older than 0.2.3. */
      updates?: {
        getStatus: () => Promise<UpdateStatus>
        install: () => Promise<{ ok: boolean }>
        onStatus: (cb: (status: UpdateStatus) => void) => () => void
      }
      assets: {
        getAudioBaseUrls: () => Promise<{ urls: string[] }>
      }
      multiplayer: {
        setFlightActive?: (active: boolean) => void
        startHost: (port: number) => Promise<{ ok: true; hostIp: string; port: number }>
        stopHost: () => Promise<{ ok: true }>
        getLanIp: () => Promise<{ ip: string }>
        /** Sessions announcing on the local network; returns an unsubscribe. Absent on old preloads. */
        startDiscovery?: (cb: (sessions: LanSession[]) => void) => () => void
        onLobbyEvent: (cb: (evt: { message: string; timestamp: number }) => void) => () => void
      }
    }
  }
}
