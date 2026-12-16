---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
# Codebase Structure

**Analysis Date:** 2026-12-16

## Directory Layout

```
youthful-mendel-291aa7/  (FSim repo root)
├── src/
│   ├── main/            # Electron main process: window, IPC, LAN host/discovery, updater
│   ├── preload/         # Sandboxed preload bridge (window.fsim)
│   ├── renderer/        # Game client: App shell, FlightSession, all sim/scene/UI code (~400 files)
│   ├── server/          # Multiplayer GameServer (ws) + standalone headless entry
│   ├── shared/network/  # Protocol types, serialization, validation (client + server)
│   └── test/            # Shared test helpers (canvasStub, sessionServer)
├── scripts/             # Build/release helpers (.cjs/.sh): icon, sounds, pack, publish, Pi deploy
├── build/               # App icons (icon.ico, icon.png) for electron-builder
├── docs/                # Design notes, audits, dedicated-server guide, roadmap
├── .github/workflows/   # CI (ci.yml)
├── .claude/             # Claude Code project config and worktrees (not app code)
├── .planning/           # GSD planning artifacts (codebase maps live here)
├── electron.vite.config.ts  # Build config for main, preload, renderer
├── vite.renderer.config.ts  # Renderer Vite config
├── vitest.config.ts         # Test runner config
├── tsconfig.json / tsconfig.node.json / tsconfig.server.json
├── eslint.config.mjs
└── package.json             # Scripts, deps, electron-builder config
```

## Directory Purposes

**`src/main/`:**
- Purpose: Electron main-process code.
- Contains: `index.ts` (entry, `BrowserWindow`, `ipcMain.handle` registrations), `lanDiscovery.ts` (+ `lanDiscovery.test.ts`), `lanIp.ts` (+ `lanIp.test.ts`), `updater.ts`.
- Key files: `src/main/index.ts`.

**`src/preload/`:**
- Purpose: Context-bridge script exposing `window.fsim`.
- Contains: `index.ts` only. Built to `.cjs`.

**`src/server/`:**
- Purpose: Authoritative multiplayer server.
- Contains: `GameServer.ts` (+ `GameServer.test.ts`), `standalone.ts` (headless entry).

**`src/shared/network/`:**
- Purpose: Code shared by client, server, and main. Must stay free of Electron, DOM, and Three.js imports.
- Contains: `MultiplayerTypes.ts`, `serialization.ts`, `validation.ts`, `Formation.ts` (each with a `.test.ts`).

**`src/test/`:**
- Purpose: Test support.
- Contains: `canvasStub.ts` (canvas mock for jsdom-less tests), `sessionServer.ts` (in-process server for integration tests).

**`src/renderer/`:**
- Purpose: The game client. Subdirectories are grouped by domain; each domain is listed below.
- Top-level files: `main.ts` (bootstrap), `App.ts` (screen state machine), `FlightSession.ts` (sortie orchestrator, with `FlightSession.test.ts`), `buildInfo.ts`, `index.html`.

Renderer subdirectories:

| Directory | Purpose | Representative files |
|-----------|---------|----------------------|
| `src/renderer/ai/` | Enemy and wingman AI brains and behaviours | `AIBrain.ts`, `AIAircraft.ts`, `TerrainAvoidance.ts`, `behaviors/BVREngage.ts`, `behaviors/Formation.ts` |
| `src/renderer/aircraftmodels/` | Per-type 3D exteriors and cockpits | `core/AirframeKit.ts`, `core/DetailedCockpit.ts`, `f15c/F15CExterior.ts`, `su57/Su57Cockpit.ts` |
| `src/renderer/audio/` | Web Audio playback and sound design | `AudioManager.ts`, `AircraftAudio.ts`, `FlightSounds.ts`, `ImpactSound.ts` |
| `src/renderer/avionics/` | Cockpit systems: FCS, autopilot, radar, RWR, countermeasures | `FCS.ts`, `Autopilot.ts`, `Radar.ts`, `RWR.ts`, `CMDS.ts`, `CMDSProgrammer.ts`, `GPWS.ts`, `TargetingPod.ts`, `AWACS.ts` |
| `src/renderer/camera/` | Camera rigs | `CameraManager.ts`, `CockpitCamera.ts`, `ExternalCamera.ts`, `ChaseFrame.ts`, `EjectionCamera.ts`, `CameraLayers.ts` |
| `src/renderer/cockpit/` | Cockpit instruments and MFD pages | `CockpitController.ts`, `GlassHUD.ts`, `MFDRenderer.ts`, `MFDPages/*.ts` |
| `src/renderer/data/` | Static catalogs and tuning data | `aircraft/catalog.ts`, `aircraft/f15c.ts` … `su57.ts`, `hardpoints/*.ts`, `weapons/*.ts`, `groundTargets/catalog.ts`, `afterburnerProfiles.ts`, `preflight.ts` |
| `src/renderer/debug/` | Debug overlays and standalone viewers | `DebugOverlay.ts`, `modelViewer.ts` + `model-viewer.html`, `missileViewer.ts` + `missile-viewer.html`, `envViewer.ts` + `env-viewer.html` |
| `src/renderer/entities/` | Aircraft and world objects | `EntityManager.ts`, `PlayerAircraft.ts`, `Aircraft.ts`, `NetworkAircraft.ts`, `GroundTarget.ts`, `FirstPersonAirframe.ts` |
| `src/renderer/input/` | Keyboard, mouse, gamepad, bindings | `InputManager.ts`, `GamepadManager.ts`, `ControlMapping.ts`, `PilotPreferences.ts`, `controlsReference.ts` |
| `src/renderer/mission/` | Scenarios, mission rules, replay, stats | `scenarios.ts`, `MissionTracker.ts`, `Approach.ts`, `Practice.ts`, `Excursion.ts`, `Replay.ts`, `SortieStats.ts`, `spawnRules.ts`, `multiplayerSpawn.ts` |
| `src/renderer/network/` | Multiplayer client | `MultiplayerClient.ts`, `MultiplayerTypes.ts`, `interpolationDelay.ts`, `probeServer.ts`, `sessionAddress.ts`, `countermeasureSync.ts` |
| `src/renderer/persistence/` | Saved settings, logbook, personal bests | `Settings.ts`, `Logbook.ts`, `PersonalBest.ts`, `Storage.ts`, `index.ts` |
| `src/renderer/physics/` | Flight dynamics, ground, weather | `FlightModel.ts`, `AeroCoefficients.ts`, `Atmosphere.ts`, `LandingGear.ts`, `GroundImpact.ts`, `GLOCModel.ts`, `WeatherState.ts`, `WeatherPresets.ts`, `MassProperties.ts` |
| `src/renderer/postfx/` | Post-processing | `PostFXManager.ts`, `GEffectPass.ts` |
| `src/renderer/public/` | Static assets served by Vite | `sounds/*.wav` (+ `README.md`, `CREDITS.md`) |
| `src/renderer/scene/` | Three.js world: terrain, sky, scenery, effects | `SceneManager.ts`, `Terrain.ts`, `Sky.ts`, `Scenery.ts`, `Fields.ts`, `FieldScenery.ts`, `airbase/AirbaseLayout.ts`, `ParticleField.ts`, `TrailSmoke.ts`, `WeatherVisuals.ts` |
| `src/renderer/systems/` | Damage and g-load models | `DamageModel.ts`, `OverGModel.ts` |
| `src/renderer/types/` | Shared renderer type definitions | `aircraft.ts`, `weapons.ts`, `mission.ts`, `radar.ts`, `ir.ts`, `damage.ts`, `globals.d.ts` |
| `src/renderer/ui/` | DOM screens and HUD | `MainMenuScreen.ts`, `MissionSelectScreen.ts`, `LoadoutScreen.ts`, `MultiplayerLobbyScreen.ts`, `DebriefScreen.ts`, `MatchEndScreen.ts`, `PauseMenu.ts`, `HUD.ts`, `HUDElements/*.ts` |
| `src/renderer/utils/` | Math, units, table lookup | `MathUtils.ts`, `Units.ts`, `TableLookup.ts` |
| `src/renderer/weapons/` | Guns, missiles, seekers, warheads | `MissileSystem.ts`, `MissileGuidance.ts`, `MissileKinematics.ts`, `GunSystem.ts`, `IRSeeker.ts`, `ActiveRadarSeeker.ts`, `Warhead.ts`, `NearMiss.ts` |

**`scripts/`:**
- Purpose: Build and release tooling. Run manually or from npm scripts.
- Contains: `after-pack.cjs` (electron-builder hook), `generate-icon.cjs`, `generate-sounds.cjs`, `publish-release.cjs`, `deploy-pi.sh`.

**`docs/`:**
- Purpose: Project documentation.
- Contains: `dedicated-server.md`, `gameplay-roadmap.md`, `flight-experience-checklist.md`, `planning/*.md` (release and product audits), `audit-9b97f49/` (stability audit with CSV and image).

## Key File Locations

**Entry Points:**
- `src/main/index.ts`: Electron main process.
- `src/renderer/main.ts`: Renderer bootstrap (`new App().start()`).
- `src/renderer/index.html`: Renderer HTML shell.
- `src/server/standalone.ts`: Headless dedicated server.

**Configuration:**
- `package.json`: Scripts (`dev`, `build`, `test`, `typecheck`, `lint`, `server`, `dist:win`) and electron-builder config.
- `electron.vite.config.ts`: Three-target build (main, preload as CJS, renderer), injects `__APP_VERSION__` and git build string.
- `vitest.config.ts`: Test configuration.
- `tsconfig.json`: Renderer and general typecheck. `tsconfig.node.json`: Node-side config. `tsconfig.server.json`: Server build (`npm run build:server`).
- `eslint.config.mjs`: Lint rules for `src`.

**Core Logic:**
- `src/renderer/FlightSession.ts`: Sortie tick loop and wiring.
- `src/renderer/App.ts`: Screen state machine.
- `src/renderer/physics/FlightModel.ts`: 6-DOF flight model.
- `src/renderer/entities/EntityManager.ts`: All aircraft, bandits, wingmen, and kill attribution.
- `src/server/GameServer.ts`: Multiplayer authority.
- `src/shared/network/MultiplayerTypes.ts`: Protocol version, ports, message types.

**Testing:**
- Unit tests are co-located as `*.test.ts` next to their source (for example `src/renderer/physics/FlightModel.test.ts`, `src/renderer/avionics/Autopilot.test.ts`, `src/server/GameServer.test.ts`).
- Integration test: `src/renderer/network/MultiplayerSession.integration.test.ts`.
- Test helpers: `src/test/canvasStub.ts`, `src/test/sessionServer.ts`.

## Naming Conventions

**Files:**
- PascalCase for classes and modules that export a class: `FlightSession.ts`, `EntityManager.ts`, `AIBrain.ts`, `MissileSystem.ts`.
- camelCase for function-oriented modules, utilities, and data helpers: `lanIp.ts`, `lanDiscovery.ts`, `afterburnerProfiles.ts`, `interpolationDelay.ts`, `multiplayerSpawn.ts`.
- Test files: `<SourceName>.test.ts` with the same base name, for example `FlightControlLaws.test.ts`. Some test files add a suffix, such as `TerrainAvoidance.scramble.test.ts` and `FCS.landing.test.ts`, and the integration test uses `*.integration.test.ts`.
- Aircraft-specific folders use lowercase names matching the type id: `f15c/`, `su27/`, `fa18/`, `f22a-raptor/`, `mig29a/`.
- HTML debug pages use kebab-case: `model-viewer.html`, `env-viewer.html`.

**Directories:**
- Lowercase, single-word domain names: `physics`, `weapons`, `avionics`, `network`.
- Exception: `aircraftmodels/` and `MFDPages/` (PascalCase inside `cockpit/`).

**Identifiers:**
- Classes and types: PascalCase. Constants: `SCREAMING_SNAKE_CASE` (`FIXED_DT`, `DEFAULT_SESSION_PORT`, `LAN_MAX_PLAYERS`). Aircraft and weapon ids are short lowercase strings in catalogs (`f15c`, `aim120b`).

## Where to Add New Code

**New aircraft type:**
- Data: `src/renderer/data/aircraft/<type>.ts`, register in `src/renderer/data/aircraft/catalog.ts`.
- Hardpoints: `src/renderer/data/hardpoints/<type>_hardpoints.ts`, add to `presets.ts`.
- Models: `src/renderer/aircraftmodels/<family>/<Type>Exterior.ts` and `<Type>Cockpit.ts`, built on `src/renderer/aircraftmodels/core/AirframeKit.ts`.
- Tests: co-located `*.test.ts`, plus `src/renderer/data/aircraft/handling.test.ts`-style checks.

**New weapon or missile:**
- Spec: `src/renderer/data/weapons/<name>.ts`, register in `src/renderer/data/weapons/catalog.ts`.
- Behaviour: `src/renderer/weapons/` (seekers, guidance, warhead). Keep the physics in `weapons/` and not in `FlightSession.ts`.

**New physics or flight-model logic:**
- Implementation: `src/renderer/physics/<Name>.ts`, with a `<Name>.test.ts` beside it. Call it from `FlightModel.ts` or `FlightSession.ts`.

**New avionics system:**
- Implementation: `src/renderer/avionics/<Name>.ts`. Wire it into `FlightSession.ts`.

**New AI behaviour:**
- Implementation: `src/renderer/ai/behaviors/<Name>.ts`, selected in `src/renderer/ai/AIBrain.ts`.

**New screen or menu:**
- Implementation: `src/renderer/ui/<Name>Screen.ts`. Add the state in `AppState` and transitions in `src/renderer/App.ts`.

**New HUD element:**
- Implementation: `src/renderer/ui/HUDElements/<Name>.ts`, mounted from `src/renderer/ui/HUD.ts`.

**New mission or scenario:**
- Descriptor: `src/renderer/mission/scenarios.ts`. Spawn rules: `src/renderer/mission/spawnRules.ts`.

**New multiplayer message or field:**
- Protocol type: `src/shared/network/MultiplayerTypes.ts`. Serialization: `src/shared/network/serialization.ts`. Validation: `src/shared/network/validation.ts`.
- Bump `PROTOCOL_VERSION` in `MultiplayerTypes.ts` if older builds cannot read the change.
- Client: `src/renderer/network/MultiplayerClient.ts`. Server: `src/server/GameServer.ts`.

**New IPC call (renderer to main):**
- Register with `ipcMain.handle` in `src/main/index.ts`, expose in `src/preload/index.ts`, and type in `src/renderer/types/globals.d.ts`.

**New persisted setting:**
- Add to `src/renderer/persistence/Settings.ts` with a test in `Settings.test.ts`.

**Utilities:**
- Math and unit conversion: `src/renderer/utils/MathUtils.ts`, `src/renderer/utils/Units.ts`.
- Lookup tables: `src/renderer/utils/TableLookup.ts`.

## Special Directories

**`src/renderer/public/`:**
- Purpose: Static assets copied by Vite. Sounds are loaded through `assets:get-audio-base-urls` (`src/main/index.ts`). The build unpacks `dist-electron/renderer/sounds/**` from asar (`package.json` `asarUnpack`).
- Generated: Partly. `scripts/generate-sounds.cjs` produces the WAV files.
- Committed: Yes.

**`build/`:**
- Purpose: Application icons for electron-builder.
- Generated: `scripts/generate-icon.cjs` can regenerate them.
- Committed: Yes.

**`dist/`, `dist-electron/`, `dist-server/`, `release/`:**
- Purpose: Build outputs (renderer, main and preload, server, installers).
- Generated: Yes. Created by `npm run build`, `npm run build:server`, and `npm run dist:*`.
- Committed: No (listed in `.gitignore`).

**`node_modules/`:**
- Purpose: npm dependencies.
- Generated: Yes.
- Committed: No.

**`.claude/worktrees/`:**
- Purpose: Git worktrees for parallel Claude Code sessions. Not application code; excluded from mapping.
- Committed: No.

---

*Structure analysis: 2026-12-16*
