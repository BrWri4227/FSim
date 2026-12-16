---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
# External Integrations

**Analysis Date:** 2026-12-16

## APIs & External Services

**GitHub (release distribution and auto-update):**
- Update feed: GitHub Releases for owner `BrWri4227`, repo `FSim`, `releaseType: release` (`package.json` `build.publish`)
  - Client: `electron-updater` 6.8.11 via `src/main/updater.ts`
  - Auth: none for reads. Publishing is handled by `scripts/publish-release.cjs`; its credential mechanism was not confirmed during analysis.
- Release publishing: `scripts/publish-release.cjs`, invoked by `npm run release:win` (upload mechanism not confirmed)
- CI artifacts: `.github/workflows/ci.yml` uploads `FSim-mac` and `FSim-win` artifacts via `actions/upload-artifact@v4`

**Update dev override:**
- `FSIM_UPDATE_FEED` env var points the updater at a generic HTTP feed (for example a local folder served on `127.0.0.1`) instead of GitHub. Read in `src/main/updater.ts`.

**No other third-party APIs detected:** no analytics, telemetry, payment, mapping, or AI service SDKs were found in `src/`.

## Multiplayer Networking

This is the only networked feature. It is peer-to-peer via a relay, not a hosted cloud service.

**WebSocket relay (`ws`):**
- Server: `src/server/GameServer.ts` (`WebSocketServer` from `ws`), default port `45454` (`DEFAULT_SESSION_PORT` in `src/shared/network/MultiplayerTypes.ts`), valid range 1024-65535, minus browser-blocked ports
- Protocol: plain `ws://` JSON messages. `PROTOCOL_VERSION = 2`. Compatibility check via `buildsCompatible` in `src/shared/network/MultiplayerTypes.ts`.
- Inbound validation: `src/shared/network/validation.ts`
- Serialization: `src/shared/network/serialization.ts`
- Client: `src/renderer/network/MultiplayerClient.ts`
- Address parsing: `src/renderer/network/sessionAddress.ts` (accepts `host`, `host:port`, `ws://`, `wss://`)
- Probe: `src/renderer/network/probeServer.ts` sends a `query` and reads `server-info` without joining
- Compression: `permessage-deflate` on the snapshot stream (`docs/dedicated-server.md`)
- Heartbeat: ping/pong, unresponsive sockets terminated; handshake timeout on sockets that never join; per-peer inbound rate limit; `maxPeers` cap

**Hosting modes:**
- In-app host: `src/main/index.ts` calls `createGameServer` (from `src/server/GameServer.ts`) inside the Electron main process
- Headless dedicated server: `src/server/standalone.ts`, configured by flags or the env vars `FSIM_PORT`, `FSIM_HOST`, `FSIM_MAX_PEERS`, `FSIM_NAME`, `FSIM_DESCRIPTION`, `FSIM_PASSWORD`. Documented in `docs/dedicated-server.md`.
- Deployment to Raspberry Pi: `scripts/deploy-pi.sh` (rsync over SSH, installs `fsim-server@.service` systemd template unit)

**Auth for sessions:**
- Optional shared password. Compared in plaintext against the join message field in `src/server/GameServer.ts` (around line 485). The password is never broadcast; only `requiresPassword` is sent (`src/shared/network/MultiplayerTypes.ts`).
- No TLS termination is built in. `wss://` works only if a reverse proxy in front of the server provides it (`docs/dedicated-server.md` mentions a per-session TLS route).

**LAN discovery (UDP broadcast):**
- `src/main/lanDiscovery.ts` uses Node `dgram` on UDP port `45453` (`DISCOVERY_PORT`, one below the session port)
- Beacons are sent every 1000 ms to `255.255.255.255` and per-interface broadcast addresses; sessions go stale after 3500 ms (`SESSION_STALE_MS`)
- Beacon magic: `fsim-lan-1`
- Local IP selection: `src/main/lanIp.ts` (prefers physical Ethernet and Wi-Fi interfaces, skips VPN tunnels such as utun, tun, tap)
- Discovered sessions are pushed to the renderer on the `mp:lan-sessions` IPC channel (`src/main/index.ts`)

## Data Storage

**Databases:**
- None. No database client, ORM, or SQL/NoSQL driver is present.

**Local persistence (renderer):**
- `localStorage`, accessed through `src/renderer/persistence/Storage.ts`
- Keys namespaced `fsim.v1.<name>`
- Modules: `src/renderer/persistence/Settings.ts`, `src/renderer/persistence/Logbook.ts`, `src/renderer/persistence/PersonalBest.ts`
- Pilot preferences: `src/renderer/input/PilotPreferences.ts`

**Server state:**
- In-memory only. Restarting a dedicated server or host drops the session (`docs/dedicated-server.md`).

**File Storage:**
- Local filesystem only, for bundled assets: `src/renderer/public/sounds/*.wav`, unpacked from asar in packaged builds
- Sound generation: `scripts/generate-sounds.cjs`, icon generation: `scripts/generate-icon.cjs`

**Caching:**
- None detected beyond in-process objects and the Electron/Chromium HTTP cache.

## Authentication & Identity

**Auth provider:**
- None. There are no user accounts. Pilot identity is a local profile (name and preferences) stored in `localStorage` and sent to the session host in multiplayer messages (`profile-update` type exists in `src/shared/network/MultiplayerTypes.ts`).

## Electron IPC Surface

Bridge defined in `src/preload/index.ts`, exposed as `window.fsim` through `contextBridge.exposeInMainWorld`:
- `fsim.update.getStatus` - `ipcRenderer.invoke('update:get-status')`
- `fsim.update.install` - `ipcRenderer.invoke('update:install')`
- `fsim.update` status events - listens on `update:status`
- LAN session list - `mp:lan-sessions` push from main

Handlers registered in `src/main/index.ts` and `src/main/updater.ts`.

## Monitoring & Observability

**Error Tracking:**
- None detected. No Sentry, Bugsnag, or similar SDK.

**Logs:**
- Dedicated server: `console.log` with ISO timestamps (`src/server/standalone.ts`), and `onEvent` callbacks from `GameServer.ts`. Intended to be captured by systemd journal.
- Lobby events in the app are surfaced through `emitLobbyEvent` in `src/main/index.ts`.

## CI/CD & Deployment

**Hosting:**
- Desktop distribution via GitHub Releases (Windows NSIS installer, macOS DMG and ZIP)
- Dedicated servers on user-operated hosts (VPS or Raspberry Pi)

**CI Pipeline:**
- GitHub Actions, `.github/workflows/ci.yml`
  - `test` job: matrix of `ubuntu-latest`, `macos-latest`, `windows-latest`. Runs `npm ci` then `npm run ci` (typecheck, lint, test).
  - `dist-mac` job (macOS): `npm run build`, `npm run dist:mac`, uploads DMG and ZIP
  - `dist-win` job (Windows): `npm run build`, `npm run dist:win`, uploads EXE
  - Triggers: push to `main` or `master`, and all pull requests
- Node version: `lts/*` via `actions/setup-node@v4`
- Code signing: disabled for macOS (`CSC_IDENTITY_AUTO_DISCOVERY: false`) and for Windows (`--config.win.signAndEditExecutable=false` in `dist:win`)

## Environment Configuration

**Required env vars:**
- None for normal development or CI builds.

**Optional env vars:**
- `ELECTRON_RENDERER_URL` (set by electron-vite in dev)
- `FSIM_UPDATE_FEED` (update testing)
- `FSIM_PORT`, `FSIM_HOST`, `FSIM_MAX_PEERS`, `FSIM_NAME`, `FSIM_DESCRIPTION`, `FSIM_PASSWORD` (dedicated server)

**Secrets location:**
- No application secrets are required at runtime. The dedicated server password is supplied through `FSIM_PASSWORD`, and `docs/dedicated-server.md` says the systemd unit reads it from a root-only file.
- Release publishing credentials are not stored in the repository (checked for tracked files only; no `.env` or `.npmrc` tracked).

## Webhooks & Callbacks

**Incoming:**
- None over HTTP. The dedicated server accepts WebSocket connections on its session port only.
- UDP beacons received on port `45453` (LAN discovery)

**Outgoing:**
- WebSocket connections from clients to the chosen session address (`ws://` or `wss://`)
- UDP broadcast beacons from hosts to the local network
- Auto-update check and download to GitHub Releases
- Renderer may connect to `ws:`, `wss:`, `127.0.0.1` and `localhost` per the CSP in `src/renderer/index.html`

## Security Notes

- Session passwords are compared in plaintext, and the transport is unencrypted unless fronted by TLS. Treat session passwords as low-value.
- The CSP restricts `connect-src` to the listed hosts and schemes, and `script-src` to `'self'`.

---

*Integration audit: 2026-12-16*
