import { app, BrowserWindow, ipcMain } from 'electron'
import electronUpdater from 'electron-updater'

/**
 * Auto-update from GitHub Releases (the `publish` block in package.json).
 *
 * New versions download in the background; the main menu shows progress and a
 * RESTART TO UPDATE button. Nothing restarts the app on its own, because a
 * restart mid-sortie or mid-match would drop a multiplayer session. If the
 * player never presses the button, the update installs when they quit.
 *
 * Windows only. macOS (Squirrel.Mac) refuses to update an unsigned app, and the
 * mac builds are unsigned, so there it would only ever report an error.
 */

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string }

const CHECK_INTERVAL_MS = 30 * 60 * 1000

let status: UpdateStatus = { state: 'idle' }

function publish(next: UpdateStatus): void {
  status = next
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('update:status', status)
}

export function updatesSupported(): boolean {
  return app.isPackaged && process.platform === 'win32'
}

export function initUpdater(): void {
  ipcMain.handle('update:get-status', () => status)
  ipcMain.handle('update:install', () => {
    if (status.state !== 'ready') return { ok: false }
    // isSilent=false shows the installer's progress; isForceRunAfter relaunches.
    autoUpdater().quitAndInstall(false, true)
    return { ok: true }
  })

  if (!updatesSupported()) return

  const updater = autoUpdater()
  // Testing hook: point a packaged build at a local folder of release files
  // (`FSIM_UPDATE_FEED=http://127.0.0.1:8765/`) instead of GitHub.
  const feed = process.env['FSIM_UPDATE_FEED']
  if (feed) updater.setFeedURL({ provider: 'generic', url: feed })
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true

  let pendingVersion = ''
  updater.on('checking-for-update', () => {
    // Don't hide a finished download behind a later re-check.
    if (status.state !== 'ready') publish({ state: 'checking' })
  })
  updater.on('update-not-available', () => {
    if (status.state !== 'ready') publish({ state: 'none' })
  })
  updater.on('update-available', info => {
    pendingVersion = info.version
    publish({ state: 'downloading', version: info.version, percent: 0 })
  })
  updater.on('download-progress', p => {
    publish({ state: 'downloading', version: pendingVersion, percent: Math.round(p.percent) })
  })
  updater.on('update-downloaded', info => {
    publish({ state: 'ready', version: info.version })
  })
  updater.on('error', err => {
    // Offline is the common case; it must not look like the game is broken.
    if (status.state !== 'ready') publish({ state: 'error', message: err?.message ?? String(err) })
  })

  const check = (): void => { void updater.checkForUpdates().catch(() => { /* reported via 'error' */ }) }
  check()
  setInterval(check, CHECK_INTERVAL_MS)
}

/** electron-updater is CommonJS; under ESM its exports arrive on the default. */
function autoUpdater(): typeof electronUpdater.autoUpdater {
  return electronUpdater.autoUpdater
}
