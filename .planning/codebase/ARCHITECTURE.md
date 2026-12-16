---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
<!-- refreshed: 2026-12-16 -->
# Architecture

**Analysis Date:** 2026-12-16

## System Overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│                    Electron main process (Node)                       │
│  `src/main/index.ts`  window, IPC handlers, LAN host/discovery        │
│  `src/main/lanDiscovery.ts`  `src/main/lanIp.ts`  `src/main/updater.ts`│
└───────────┬───────────────────────────────┬──────────────────────────┘
            │ contextBridge (`window.fsim`)  │ hosts in-process server
            ▼                               ▼
┌──────────────────────────────┐   ┌──────────────────────────────────┐
│ Preload (CJS, sandboxed)     │   │ Game server (WebSocket, `ws`)    │
│ `src/preload/index.ts`       │   │ `src/server/GameServer.ts`       │
└───────────┬──────────────────┘   │ headless entry:                  │
            │                      │ `src/server/standalone.ts`       │
            ▼                      └───────────────┬──────────────────┘
┌──────────────────────────────────────────────────┴──────────────────┐
│ Renderer (browser context, Three.js)                                  │
│  `src/renderer/main.ts` → `App` (`src/renderer/App.ts`) state machine │
│  ┌────────────┐ ┌──────────────┐ ┌──────────────┐ ┌────────────────┐ │
│  │ ui/ menus  │ │ FlightSession│ │ network/     │ │ persistence/   │ │
│  │ + HUD      │ │ (sim loop)   │ │ MultiplayerClient│ Settings/Logbook│ │
│  └────────────┘ └──────┬───────┘ └──────┬───────┘ └────────────────┘ │
│                        ▼                ▼                            │
│   entities/ · physics/ · avionics/ · weapons/ · ai/ · systems/        │
│                        ▼                                              │
│   scene/ · camera/ · cockpit/ · aircraftmodels/ · postfx/ · audio/    │
└──────────────────────────────────────────────────────────────────────┘
            ▲
            │ shared pure modules (no Electron/DOM imports)
┌───────────┴──────────────────────────────────────────────────────────┐
│ `src/shared/network/` — wire types, serialization, validation,        │
│ formation relay logic. Used by renderer and server.                   │
└──────────────────────────────────────────────────────────────────────┘
```

## Pattern Overview

**Overall:** Layered Electron desktop app. A thin main process hosts windows, IPC, and an optional LAN game server. A single-page renderer runs a fixed-timestep flight simulation on Three.js with class-based subsystems wired together by one orchestrating session object.

**Key Characteristics:**
- Electron security model: `contextIsolation: true` and `sandbox: true` in `src/main/index.ts`; renderer reaches main only through the `window.fsim` API exposed in `src/preload/index.ts`.
- Preload is built as CommonJS with a `.cjs` extension (`electron.vite.config.ts`), because sandboxed preloads must be CJS.
- Simulation is deterministic-ish and fixed-step: `FIXED_DT = 1 / 60` in `src/renderer/FlightSession.ts` (line 81); `loop` accumulates real frame time and calls `tick(FIXED_DT)` repeatedly, driven by `requestAnimationFrame`.
- Physics, avionics, weapons, and AI are plain TypeScript classes with no rendering dependencies, so they are unit-tested with Vitest (`*.test.ts` alongside sources).
- Multiplayer is server-authoritative: match state lives in `src/server/GameServer.ts`; clients send quantized player state (`src/shared/network/serialization.ts`) and render remote entities via interpolation.
- Build/version pinning: `electron.vite.config.ts` injects `__APP_VERSION__` and a git-hash build string; multiplayer sessions require compatible builds (`buildsCompatible` in `src/shared/network/MultiplayerTypes.ts`).

## Layers

**Main process (Electron host):**
- Purpose: window lifecycle, IPC handlers, LAN session hosting, LAN discovery beacons, auto-update checks.
- Location: `src/main/`
- Contains: `index.ts` (window + `ipcMain.handle` registrations, e.g. `mp:start-host`, `mp:discovery-start`, `assets:get-audio-base-urls`), `lanDiscovery.ts` (UDP-style beacon/listener with `setInterval`), `lanIp.ts`, `updater.ts` (`electron-updater`,
periodic check).
- Depends on: `src/server/GameServer.ts`, `src/shared/network/MultiplayerTypes.ts`.
- Used by: renderer, only via preload bridge.

**Preload bridge:**
- Purpose: expose a narrow, typed `window.fsim` object (version, updates, assets, multiplayer controls).
- Location: `src/preload/index.ts`
- Depends on: `electron` (`contextBridge`, `ipcRenderer`).
- Used by: `src/renderer/` through `window.fsim`; typed in `src/renderer/types/globals.d.ts`.

**Game server (multiplayer host):**
- Purpose: authoritative match state, join/leave validation, relay of player state, hits, and match config.
- Location: `src/server/GameServer.ts` (`createGameServer`), `src/server/standalone.ts` (headless entry, `npm run server`).
- Depends on: `ws`, `src/shared/network/*`.
- Used by: main process (LAN host) and standalone dedicated server (`docs/dedicated-server.md`).

**Shared network layer:**
- Purpose: code that must agree byte-for-byte between client and server.
- Location: `src/shared/network/`
- Contains: `MultiplayerTypes.ts` (protocol version, ports, message types), `serialization.ts`, `validation.ts`, `Formation.ts`.
- Depends on: nothing platform-specific.
- Used by: `src/renderer/network/`, `src/server/`, `src/main/`.

**Renderer application shell:**
- Purpose: screen flow and top-level state machine.
- Location: `src/renderer/App.ts`, `src/renderer/main.ts`
- Contains: `App` with `AppState = 'MAIN_MENU' | 'MISSION_SELECT' | 'LOADOUT' | 'LOBBY' | 'FLIGHT' | 'DEBRIEF'`. Each state owns a screen object from `src/renderer/ui/`; `FlightSession` is created on entering `FLIGHT`.
- Depends on: `ui/`, `FlightSession`, `mission/`, `data/`, `persistence/`, `network/`.

**Flight session (orchestrator):**
- Purpose: owns one sortie: builds scene, player, entities, input, HUD, audio, post-FX, and advances them each tick.
- Location: `src/renderer/FlightSession.ts` (about 2100 lines; the largest coordinator).
- Depends on: nearly every renderer subsystem listed below.
- Used by: `App`.

**Simulation domain (no rendering):**
- `src/renderer/physics/`: `FlightModel.ts` (6-DOF core), `AeroCoefficients.ts`, `Atmosphere.ts`, `LandingGear.ts`, `GroundImpact.ts`, `GLOCModel.ts`, `WeatherState.ts`, `MassProperties.ts`.
- `src/renderer/avionics/`: `FCS.ts` (flight control system), `Autopilot.ts`, `Radar.ts`, `RWR.ts`, `CMDS.ts`/`CMDSProgrammer.ts` (countermeasures), `GPWS.ts`, `TargetingPod.ts`, `AWACS.ts`.
- `src/renderer/weapons/`: `MissileSystem.ts`, `MissileGuidance.ts`, `MissileKinematics.ts`, `GunSystem.ts`, `Warhead.ts`, `IRSeeker.ts`, `ActiveRadarSeeker.ts`.
- `src/renderer/systems/`: `DamageModel.ts`, `OverGModel.ts`.
- `src/renderer/data/`: static catalogs (aircraft specs, hardpoints, weapons, afterburner profiles). Pure data plus helpers; no runtime state.

**Entities and AI:**
- `src/renderer/entities/`: `PlayerAircraft.ts` (local pilot), `Aircraft.ts` (base), `NetworkAircraft.ts` (remote, interpolated), `GroundTarget.ts`, `EntityManager.ts` (owns all aircraft, bandits, wingmen, kills, team logic).
- `src/renderer/ai/`: `AIBrain.ts` selects behaviours; `AIAircraft.ts` wraps an AI pilot; `behaviors/*.ts` (e.g. `BVREngage.ts`, `WVREngage.ts`, `Formation.ts`, `Takeoff.ts`, `EvadeMissile.ts`) are composable steering behaviours; `TerrainAvoidance.ts` is shared.

**Presentation (rendering and feedback):**
- `src/renderer/scene/`: `SceneManager.ts` (Three.js scene and renderer), `Terrain.ts`, `Sky.ts`, `Scenery.ts`, `airbase/AirbaseLayout.ts`, particle/trail effects.
- `src/renderer/camera/`: `CameraManager.ts` selects among `CockpitCamera`, `ExternalCamera`, `ChaseFrame`, `EjectionCamera`.
- `src/renderer/cockpit/`: `CockpitController.ts`, `GlassHUD.ts`, `MFDRenderer.ts` with `MFDPages/`, `Canopy.ts`, `PilotBody.ts`.
- `src/renderer/aircraftmodels/`: per-type `*Exterior.ts` and `*Cockpit.ts` built on `core/AirframeKit.ts` and `core/DetailedCockpit.ts`.
- `src/renderer/ui/`: 2D DOM screens (menus, lobby, loadout, debrief, `HUD.ts` with `HUDElements/`).
- `src/renderer/audio/`: `AudioManager.ts` plus `AircraftAudio.ts`, `FlightSounds.ts`, `ImpactSound.ts`.
- `src/renderer/postfx/`: `PostFXManager.ts`, `GEffectPass.ts`.

**Input, mission, network client, persistence:**
- `src/renderer/input/`: `InputManager.ts` (keyboard/mouse), `GamepadManager.ts`, `ControlMapping.ts`, `PilotPreferences.ts`.
- `src/renderer/mission/`: `scenarios.ts` (descriptors such as `DEFAULT_SCENARIO`, `FREE_FLIGHT`, `LEARN`), `MissionTracker.ts`, `Approach.ts`, `Practice.ts`, `Replay.ts`, `SortieStats.ts`, `spawnRules.ts`.
- `src/renderer/network/`: `MultiplayerClient.ts` (WebSocket client), `MultiplayerTypes.ts` (client-side types), `interpolationDelay.ts`, `probeServer.ts`, `countermeasureSync.ts`.
- `src/renderer/persistence/`: `Settings.ts`, `Logbook.ts`, `PersonalBest.ts`, backed by `Storage.ts`.

## Data Flow

### Primary Request Path (single-player sortie tick)

1. Browser frame callback `loop` schedules `requestAnimationFrame` and accumulates elapsed time (`src/renderer/FlightSession.ts`, around lines 852 and 892).
2. Each fixed step calls `tick(FIXED_DT)` (`src/renderer/FlightSession.ts` line 898). Input is sampled from `src/renderer/input/InputManager.ts`.
3. Controls pass through avionics: `src/renderer/avionics/FCS.ts` and `Autopilot.ts` produce surface commands.
4. `src/renderer/physics/FlightModel.ts` integrates state using `AeroCoefficients.ts`, `Atmosphere.ts`, and `LandingGear.ts`. Ground contact goes through `GroundImpact.ts`.
5. `EntityManager.ts` advances AI aircraft (`ai/AIBrain.ts` and behaviours), missiles (`weapons/MissileSystem.ts`), and guns, and resolves hits through `systems/DamageModel.ts`.
6. Presentation syncs: `scene/SceneManager.ts` renders the Three.js scene, `camera/CameraManager.ts` updates the view, `ui/HUD.ts` refreshes DOM overlays, `audio/AudioManager.ts` plays cues.

### Multiplayer Flow

1. Host starts a session: renderer calls `window.fsim.multiplayer.startHost(port)`, handled by `ipcMain.handle('mp:start-host')` in `src/main/index.ts`, which calls `createGameServer` (`src/server/GameServer.ts`).
2. LAN peers are found via `src/main/lanDiscovery.ts` beacons; the lobby (`ui/MultiplayerLobbyScreen.ts`) lists them.
3. Clients connect through `src/renderer/network/MultiplayerClient.ts`. Server validates protocol and build compatibility (`src/shared/network/validation.ts`).
4. Player state is quantized (`src/shared/network/serialization.ts`) and relayed. Remote aircraft are `NetworkAircraft` entities interpolated with `network/interpolationDelay.ts`.
5. Hits and kills are reported back, and `FlightSession` maps match state into the scoreboard and `MatchEndScreen.ts`.

### Screen Flow

`App.start()` shows `MainMenuScreen` → `MissionSelectScreen` → `LoadoutScreen` → (`FlightSession` or `MultiplayerLobbyScreen`) → `DebriefScreen`. Debrief returns to the lobby when `inMultiplayer` is true (`src/renderer/App.ts`).

**State Management:**
- Session state is held as fields on `FlightSession` and `EntityManager`; no global store.
- Persistent user data goes through `src/renderer/persistence/*` into browser storage via `Storage.ts`.
- Lobby context survives the debrief round trip via `LobbyRestoreBundle` in `App`.

## Key Abstractions

**FlightSession:**
- Purpose: per-sortie composition root and tick driver.
- Examples: `src/renderer/FlightSession.ts`, tested by `src/renderer/FlightSession.test.ts`.
- Pattern: large orchestrator that wires subsystems; new per-tick logic is usually added here or in a subsystem it calls.

**Aircraft spec and handling data:**
- Purpose: static description of each fighter (mass, drag, thrust, handling).
- Examples: `src/renderer/data/aircraft/catalog.ts` (`AIRCRAFT_ROSTER`, `getAircraftById`), `src/renderer/data/aircraft/f15c.ts`, `handling.ts`, `dragModel.ts`.
- Pattern: data modules export plain objects; `catalog.ts` is the single lookup.

**Weapon and store catalogs:**
- Examples: `src/renderer/data/weapons/catalog.ts` (`MISSILE_SPECS`, `getStoreDragPenalty`), `src/renderer/data/hardpoints/presets.ts` (`buildPreset`).
- Pattern: id-keyed records converted into `LoadedStore` objects in `App.ts` (`storesForPreset`).

**Behaviour objects (AI):**
- Examples: `src/renderer/ai/behaviors/*.ts`.
- Pattern: each behaviour computes control commands for one AI aircraft per tick; `AIBrain` chooses which runs.

**Network protocol messages:**
- Examples: `src/shared/network/MultiplayerTypes.ts` (`ServerMessage`, `MatchState`, `NetPlayerState`, `HitEvent`).
- Pattern: discriminated unions, versioned by `PROTOCOL_VERSION`.

## Entry Points

**Electron main:**
- Location: `src/main/index.ts` (built to `dist-electron/main/index.js`, the `main` field in `package.json`).
- Triggers: Electron app launch.
- Responsibilities: create `BrowserWindow` (sandboxed, context-isolated), register IPC, start LAN discovery and updater.

**Renderer:**
- Location: `src/renderer/main.ts` (creates `App` and calls `start()`), HTML at `src/renderer/index.html`.
- Triggers: window load.
- Responsibilities: screen state machine in `App.ts`.

**Dedicated server:**
- Location: `src/server/standalone.ts` (run via `npm run server`, which compiles with `tsconfig.server.json`).
- Triggers: manual launch on a host machine.
- Responsibilities: run `GameServer` without Electron.

**Tooling entry points:**
- `src/renderer/debug/modelViewer.ts`, `missileViewer.ts`, `envViewer.ts` with matching `*.html` files: standalone debug pages for models, missiles, and environment.

## Architectural Constraints

- **Threading:** Single-threaded renderer event loop; no Web Workers are used. Main process runs timers (`setInterval`) in `src/main/lanDiscovery.ts` and `src/main/updater.ts`.
- **Global state:** Module-level singletons and mutable config include `lanServer`, `lanSessions`, and related variables in `src/main/index.ts`. Renderer has `FIXED_DT` as a module constant in `src/renderer/FlightSession.ts`.
- **Circular imports:** Not audited in depth. `FlightSession.ts` is a high-fan-in hub; keep new imports from `entities/` or `ui/` back into `FlightSession` out.
- **Shared-code boundary:** Files under `src/shared/` must not import `electron`, `three`, or DOM APIs, because the server builds them with `tsconfig.server.json`.
- **Sandbox:** Preload must stay CommonJS (`.cjs`). An ESM preload silently fails to expose `window.fsim`.
- **Timing:** Simulation time is fixed at 60 Hz; anything tied to wall-clock time in physics or AI breaks replay and tests.

## Anti-Patterns

### Growing `FlightSession` as a catch-all

**What happens:** `src/renderer/FlightSession.ts` (about 2100 lines) already coordinates scene, input, multiplayer, audio, HUD, and mission rules in one class.
**Why it's wrong:** Every new mechanic adds more coupling, and the tick method becomes hard to test in isolation.
**Do this instead:** Put the logic in a focused module (for example `mission/`, `systems/`, or `avionics/`) with a pure function or class, and call it from `tick` in `src/renderer/FlightSession.ts`.

### Importing renderer or Electron code into shared modules

**What happens:** A helper in `src/shared/network/` pulls in `three` or `electron`.
**Why it's wrong:** The dedicated server compiles `src/shared/` without a renderer, and the build breaks or bloats.
**Do this instead:** Keep shared code pure; put renderer-only conversions in `src/renderer/network/`.

### Non-CJS preload

**What happens:** Changing the preload output to ESM (`.js` or `.mjs`).
**Why it's wrong:** Sandboxed windows silently lose `window.fsim`.
**Do this instead:** Keep the `output: { format: 'cjs', entryFileNames: '[name].cjs' }` setting in `electron.vite.config.ts`.

## Error Handling

**Strategy:** Errors at the IPC and network boundary are converted to player-readable messages. Simulation code generally returns values rather than throwing.

**Patterns:**
- `describeHostError` in `src/main/index.ts` maps socket error codes (`EADDRINUSE`, `EACCES`, `EADDRNOTAVAIL`) to actionable text, which is shown in the lobby.
- Server validation returns rejection reasons (`JoinRejectionReason` in `src/shared/network/MultiplayerTypes.ts`) instead of closing sockets silently.

## Cross-Cutting Concerns

**Logging:** Lobby-facing events go through `emitLobbyEvent` in `src/main/index.ts` to renderer windows. Other logging is not centralized; no logger module was found.
**Validation:** Network message validation in `src/shared/network/validation.ts`; setting and port validation via `isValidSessionPort` in `src/shared/network/MultiplayerTypes.ts`.
**Authentication:** Not applicable. Multiplayer uses protocol and build-version compatibility checks, not user accounts.

---

*Architecture analysis: 2026-12-16*
