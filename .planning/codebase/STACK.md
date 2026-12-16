---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
# Technology Stack

**Analysis Date:** 2026-12-16

## Languages

**Primary:**
- TypeScript 5.9.3 (lockfile; `^5.4.5` in `package.json`) - all application code: `src/main/`, `src/preload/`, `src/renderer/`, `src/server/`, `src/shared/`
- Strict mode is on, with `noUncheckedIndexedAccess` (`tsconfig.json`, `tsconfig.server.json`)

**Secondary:**
- JavaScript (CommonJS `.cjs`) - build and release helpers: `scripts/after-pack.cjs`, `scripts/generate-icon.cjs`, `scripts/generate-sounds.cjs`, `scripts/publish-release.cjs`, and the preload bundle output `dist-electron/preload/index.cjs`
- Bash - Raspberry Pi deploy script `scripts/deploy-pi.sh`
- HTML - renderer entry `src/renderer/index.html`, plus debug viewers `src/renderer/debug/*.html`
- GLSL - shader strings embedded in `src/renderer/postfx/GEffectPass.ts` and scene modules

## Runtime

**Environments:**
- Electron 42.11.18 (desktop shell; main process runs Node, renderer runs Chromium). Declared in `package.json` as `^42.0.0`.
- Node.js 18+ is required for development (`README.md`). CI uses `lts/*` (`.github/workflows/ci.yml`).
- Node.js 18+ is the minimum for the headless dedicated server (`docs/dedicated-server.md`).

**Package Manager:**
- npm (lockfile `package-lock.json`, lockfileVersion present; CI uses `npm ci`)
- Lockfile: present

**Module format:**
- `package.json` sets `"type": "module"`. Main and renderer code is ESM.
- The preload script is emitted as CommonJS with a `.cjs` extension, required because the BrowserWindow uses `sandbox: true` (`electron.vite.config.ts`).
- The dedicated server is compiled to CommonJS (`tsconfig.server.json`, `module: CommonJS`), and `dist-server/package.json` is written as `{"type":"commonjs"}` by the `build:server` script.

## Frameworks

**Core:**
- Electron 42.11.18 - desktop app shell, main process, IPC, and `contextBridge` preload (`src/main/index.ts`, `src/preload/index.ts`)
- Three.js 0.165.0 - 3D rendering of terrain, aircraft, sky, and effects (`src/renderer/scene/`, `src/renderer/aircraftmodels/`). Add-ons are imported from `three/examples/jsm/` (`EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`, `OrbitControls`, `BufferGeometryUtils`). Vite splits `three` into its own chunk (`electron.vite.config.ts`, `manualChunks`).
- ws 8.23.2 - WebSocket server for multiplayer sessions (`src/server/GameServer.ts`)
- electron-updater 6.8.11 - in-app auto-update (`src/main/updater.ts`)

**Testing:**
- Vitest 4.1.12 - unit and integration tests, `environment: 'node'`, `include: ['src/**/*.test.ts']` (`vitest.config.ts`)
- Canvas stub for renderer construction in tests: `src/test/canvasStub.ts` (setup file)
- Test server helper: `src/test/sessionServer.ts`

**Build/Dev:**
- electron-vite 2.3.0 - build and dev server for main, preload, and renderer (`electron.vite.config.ts`, `vite.renderer.config.ts`)
- Vite 5.4.21 - underlying bundler (`package.json` declares `^5.3.1`). Renderer root is `src/renderer`, with alias `@` to `src/renderer`.
- TypeScript 5.9.3 - `tsc --noEmit` typecheck (`npm run typecheck`), and `tsc -p tsconfig.server.json` for the server build
- electron-builder 24.13.3 - packaging: NSIS on Windows, DMG and ZIP on macOS (`package.json` `build` block)
- rcedit ^4.0.1 - Windows executable resource editing (listed in devDependencies)
- ESLint 10.17.0 with `@typescript-eslint` 8.x - lint (`eslint.config.mjs`, `npm run lint` scans `src`)
- @electron-toolkit/preload ^3.0.0 - devDependency for preload helpers

## Key Dependencies

**Critical:**
- `three` 0.165.0 - the entire 3D scene, camera, and material system. Pinned to a minor release line in `package.json` as `^0.165.0`, and `@types/three` 0.165.0 must match.
- `electron` 42.11.18 - runtime. `sandbox: true` on the BrowserWindow is a load-bearing setting (see the CJS preload note above).
- `ws` 8.23.2 - the only network transport for multiplayer. The renderer uses the browser `WebSocket`, and the server uses `ws`. Also `@types/ws` ^8.18.1.
- `electron-updater` 6.8.11 - update feed defaults to GitHub releases for `BrWri4227/FSim` (`build.publish` in `package.json`). Dev override: env `FSIM_UPDATE_FEED`.

**Infrastructure:**
- `electron-builder` 24.13.3 - produces `release/` artifacts (`FSim-Setup-${version}.exe`, DMG, ZIP). `build.asar: true`, `asarUnpack` includes `dist-electron/renderer/sounds/**`.
- `vitest` 4.1.12 - test runner used by `npm test` and `npm run ci`
- Node built-ins used directly in the main process: `dgram` (LAN discovery broadcasts, `src/main/lanDiscovery.ts`), `os` (interface enumeration, `src/main/lanIp.ts`), `http`, `node:crypto`, `path`, `fs`, `url`, `child_process` (`git rev-parse` at build time, `electron.vite.config.ts`)

**Dev-only tooling referenced in scripts:**
- `rsync` and `ssh` - used by `scripts/deploy-pi.sh`
- `scripts/publish-release.cjs` - release publishing helper run by `npm run release:win`; its exact upload mechanism was not confirmed during analysis

## Build Output

- `dist-electron/main/index.js` - main process (`package.json` `main`)
- `dist-electron/preload/index.cjs` - preload (CJS)
- `dist-electron/renderer/` - renderer bundle, with `sounds/` unpacked from asar
- `dist/` - included in packaging `files`
- `dist-server/` - dedicated server output from `npm run build:server` (`tsconfig.server.json`, `outDir: dist-server`)
- `release/` - electron-builder output directory

## Scripts

Defined in `package.json`:
- `npm run dev` - `electron-vite dev`
- `npm run build` - `electron-vite build`
- `npm run preview` - `electron-vite preview`
- `npm run typecheck` - `tsc --noEmit` for `tsconfig.json` and `tsconfig.node.json`
- `npm run lint` - `eslint src`
- `npm test` - `vitest run`
- `npm run ci` - typecheck, lint, test
- `npm run build:server` - compiles the headless server to `dist-server/`
- `npm run server` - builds and runs `dist-server/server/standalone.js`
- `npm run dist` / `dist:win` / `dist:mac` - electron-builder packaging
- `npm run release:win` - ci, build, dist:win, then `scripts/publish-release.cjs`

Note: `tsconfig.json` includes only `src/renderer/**/*` and `src/shared/**/*`. Main-process and server code is covered by `tsconfig.node.json` and `tsconfig.server.json`.

## Configuration

**Environment variables (names only; values are not recorded here):**
- `ELECTRON_RENDERER_URL` - dev renderer URL, read in `src/main/index.ts` (set by electron-vite in dev)
- `FSIM_UPDATE_FEED` - overrides the auto-update feed with a generic URL, read in `src/main/updater.ts`
- `FSIM_PORT`, `FSIM_HOST`, `FSIM_MAX_PEERS`, `FSIM_NAME`, `FSIM_DESCRIPTION`, `FSIM_PASSWORD` - dedicated server settings, read in `src/server/standalone.ts`
- `CSC_IDENTITY_AUTO_DISCOVERY` - set to `false` in the macOS CI job to skip code-signing discovery (`.github/workflows/ci.yml`)

**Build-time defines (injected by `electron.vite.config.ts`):**
- `__APP_VERSION__` - from `package.json` `version` (currently `0.2.4`), injected into preload
- `__APP_BUILD__` - `<version>+<short git hash>[.dirty]`, injected into renderer. Falls back to the version alone when git is unavailable.
- `src/renderer/buildInfo.ts` and `src/shared/network/MultiplayerTypes.ts` (`UNKNOWN_BUILD = 'dev'`, `PROTOCOL_VERSION = 2`) consume these values

**Renderer persistence:**
- `localStorage` via `src/renderer/persistence/Storage.ts`, with every key namespaced under `fsim.v1.`. Modules: `Settings.ts`, `Logbook.ts`, `PersonalBest.ts`.

**Config files:**
- `package.json` - manifest, scripts, electron-builder config
- `tsconfig.json`, `tsconfig.node.json`, `tsconfig.server.json` - TypeScript configs
- `electron.vite.config.ts` - main, preload, renderer build config
- `vite.renderer.config.ts` - renderer Vite config
- `vitest.config.ts` - test config
- `eslint.config.mjs` - lint config
- `.gitattributes`, `.gitignore`

**Environment files:**
- No `.env` file is tracked. Existence of local `.env*` files was not checked for contents, per policy.

## Platform Requirements

**Development:**
- Node.js 18+ and npm
- macOS, Windows, or Linux (CI runs all three for test and typecheck)
- Packaging for a given platform must run on that OS (README)

**Production:**
- Windows: NSIS installer, `build/icon.ico`, auto-update via GitHub releases
- macOS: unsigned DMG and ZIP for x64 and arm64 (`hardenedRuntime: false`, `identity: null`); auto-update is disabled because Squirrel.Mac refuses unsigned apps (`src/main/updater.ts`)
- Linux: no packaging target configured
- Dedicated server: Node.js 18+ with `dist-server/` and `node_modules/ws`. Runs under systemd via the template unit described in `docs/dedicated-server.md` and `scripts/deploy-pi.sh`.

## Notable Constraints

- The renderer CSP (`src/renderer/index.html`) allows `connect-src` to `ws:`, `wss:`, `http://127.0.0.1:*`, and `http://localhost:*`. Any new outbound host needs a CSP update.
- Sounds are loaded via `fetch` and `XMLHttpRequest` in `src/renderer/audio/AudioManager.ts`, under both `http://` (dev) and `file://` (packaged) origins.

---

*Stack analysis: 2026-12-16*
