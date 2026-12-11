import { contextBridge, ipcRenderer } from 'electron'

/** Injected at build time from package.json — see `define` in electron.vite.config.ts. */
declare const __APP_VERSION__: string

interface LanSession { name: string; host: string; port: number; players: number; maxPlayers: number }

contextBridge.exposeInMainWorld('fsim', {
  version: __APP_VERSION__,
  assets: {
    getAudioBaseUrls: () => ipcRenderer.invoke('assets:get-audio-base-urls') as Promise<{ urls: string[] }>,
  },
  multiplayer: {
    startHost: (port: number) => ipcRenderer.invoke('mp:start-host', port) as Promise<{ ok: true; hostIp: string; port: number }>,
    stopHost: () => ipcRenderer.invoke('mp:stop-host') as Promise<{ ok: true }>,
    getLanIp: () => ipcRenderer.invoke('mp:get-lan-ip') as Promise<{ ip: string }>,
    startDiscovery: (cb: (sessions: LanSession[]) => void) => {
      const handler = (_event: unknown, sessions: LanSession[]): void => cb(sessions)
      ipcRenderer.on('mp:lan-sessions', handler)
      void (ipcRenderer.invoke('mp:discovery-start') as Promise<{ sessions: LanSession[] }>)
        .then(r => cb(r.sessions))
      return () => {
        ipcRenderer.off('mp:lan-sessions', handler)
        void ipcRenderer.invoke('mp:discovery-stop')
      }
    },
    onLobbyEvent: (cb: (evt: { message: string; timestamp: number }) => void) => {
      const handler = (_event: unknown, payload: { message: string; timestamp: number }): void => cb(payload)
      ipcRenderer.on('mp:lobby-event', handler)
      return () => ipcRenderer.off('mp:lobby-event', handler)
    },
  }
})
