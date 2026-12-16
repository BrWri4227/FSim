---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
# Codebase Concerns

**Analysis Date:** 2026-12-16

## Tech Debt

**Release gate is red (`npm run ci`):**
- Issue: The project's own audit records that `npm run ci` fails because the FA-18E is missing from the turn-rate reference table. The roster entry exists in `src/renderer/data/aircraft/fa18e.ts` and `src/renderer/data/aircraft/catalog.ts`, but the turn-rate table does not cover it.
- Files: `src/renderer/data/aircraft/fa18e.ts`, `src/renderer/data/aircraft/catalog.ts`, `docs/planning/FRIENDS_RELEASE_AUDIT.md` (P0 section)
- Impact: The CI chain (`typecheck && lint && test` in `package.json`) cannot pass, so release gating is unreliable.
- Fix approach: Add FA-18E turn-rate data, then re-run `npm run ci` and keep it green.

**Lint warnings left in place:**
- Issue: The audit notes 16 unused-variable warnings, two of which are dead computations.
- Files: `src/renderer/**` (see `npm run lint` output; `eslint.config.mjs` governs rules)
- Impact: Dead code obscures real problems and adds noise to review.
- Fix approach: Remove the dead computations first, then the remaining unused bindings.

**Type-safety escapes:**
- Issue: `as any` / `@ts-ignore` appear in only a small number of files, but each one bypasses the type checker.
- Files: `src/renderer/scene/TerrainHeight.ts`, `src/renderer/weapons/MissileSystem.ts`
- Impact: Shape changes in these modules will not be caught at compile time.
- Fix approach: Replace the casts with narrow types or type guards when those modules are next touched.

**Large multi-responsibility modules:**
- Issue: Several files exceed 1,000 lines and mix concerns.
- Files: `src/renderer/ui/HUD.ts` (~2,190 lines), `src/renderer/FlightSession.ts` (~2,110), `src/renderer/audio/AudioManager.ts` (~1,290), `src/renderer/entities/Aircraft.ts` (~1,170), `src/renderer/ui/MultiplayerLobbyScreen.ts` (~1,130)
- Impact: Hard to review and test in isolation; changes have wide blast radius.
- Fix approach: Split by responsibility (HUD sub-panels already exist under `src/renderer/ui/HUDElements/`; extend that pattern). Extract session phases from `FlightSession.ts` into `src/renderer/systems/`.

**Hard-coded UI styling:**
- Issue: Many screens build DOM with inline `innerHTML` and inline `style=` strings.
- Files: `src/renderer/ui/LoadoutScreen.ts` (repeated `innerHTML` assignments around lines 276–701)
- Impact: Styling is duplicated and not themeable; the `innerHTML` pattern also makes escaping the developer's responsibility.
- Fix approach: Introduce small element-builder helpers and move repeated section headers into one function.

## Known Bugs

**Death in free flight leaves the player in an unrecoverable frozen state:**
- Symptoms: After death in Free Flight the session does not return to a usable state.
- Files: `docs/planning/FRIENDS_RELEASE_AUDIT.md` (P0 "Death in Free Flight"); session logic in `src/renderer/FlightSession.ts`
- Trigger: Be destroyed while in Free Flight mode.
- Workaround: Restart the session.

**Missiles can pass through targets:**
- Symptoms: Proximity fuse tunnels through targets; the closest-approach fallback is dead code.
- Files: `src/renderer/weapons/MissileSystem.ts` (see audit P0 "Missiles pass through targets")
- Trigger: Fire a missile at a target at high closing speed.
- Workaround: None documented.

**Gun rounds tunnel through targets:**
- Symptoms: Rounds miss targets that a continuous sweep would hit.
- Files: `src/renderer/weapons/` (gun projectile handling; audit P1 "Gun rounds tunnel through targets")
- Trigger: High-speed passes at close range.

**Single missile hit never destroys an aircraft:**
- Files: `src/renderer/weapons/MissileSystem.ts`, `src/renderer/entities/Aircraft.ts` (damage model)
- Symptoms: Damage model prevents one-shot kills, so combat outcomes are unrealistic.

**Gamepad silently disables keyboard flight control:**
- Files: `src/renderer/input/` (input device selection)
- Trigger: Connect any gamepad while using keyboard.

**AIM-120 refuses to launch without radar lock, with no feedback:**
- Files: `src/renderer/weapons/MissileSystem.ts`
- Symptoms: The launch is silently rejected; the pilot gets no message.

**Multiplayer death drops the player out of the shared flight:**
- Files: `src/server/GameServer.ts`, `src/renderer/network/MultiplayerClient.ts`
- Symptoms: The player is removed from the match view after dying rather than respawning into it.

**Inbound-missile HUD markers do not appear in multiplayer:**
- Files: `src/renderer/ui/HUD.ts`, `src/renderer/network/MultiplayerClient.ts`

**Explosions play 3–7× too fast:**
- Files: `src/renderer/audio/AudioManager.ts`, `src/renderer/scene/EjectionSequence.ts` and explosion effects under `src/renderer/scene/`

## Security Considerations

**Multiplayer password is not authentication:**
- Risk: The `password` option in the game server is documented as keeping a public port from being a public server, not as a credential. Anyone who can reach the port can attempt to join and the password is compared in the clear over `ws://`.
- Files: `src/server/GameServer.ts` (options and join handler), `src/server/standalone.ts`
- Current mitigation: Password is never sent to clients; a probe learns only that one is required.
- Recommendations: Treat sessions as public-within-LAN. Do not reuse secrets. Add TLS (`wss://`) if hosting on a routable address.

**Server binds to all interfaces by default:**
- Risk: `standalone.ts` defaults `host` to `0.0.0.0`, exposing the dedicated server on every interface.
- Files: `src/server/standalone.ts` (line ~48, `FSIM_HOST` / `--host`)
- Current mitigation: Documented as intended for an always-on host behind a forwarded port.
- Recommendations: Document the default in `docs/dedicated-server.md`; consider defaulting to `127.0.0.1` for local tests.

**Trust in client-reported state:**
- Risk: Deaths are client-authoritative, and AI state is supplied by the host. The server range- and team-checks hits but does not simulate movement, so a modified client can misreport kills and positions.
- Files: `src/server/GameServer.ts` (hit validation, `aiEntities`, death handling around line ~711)
- Current mitigation: Range limits (`AI_HIT_MAX_RANGE_M`), team checks, per-peer message rate limit (default 150 msgs/second, `msgRateLimit`).
- Recommendations: Accept this for friends-only play; for public play, validate positional deltas and death events server-side.

**LAN discovery is unauthenticated UDP broadcast:**
- Risk: Any host on the subnet can spoof beacons on UDP port 45453 and advertise fake sessions; JSON beacons are parsed without a signature.
- Files: `src/main/lanDiscovery.ts` (`DISCOVERY_PORT`, `decodeBeacon`)
- Current mitigation: Magic string check and `isValidSessionPort` validation.
- Recommendations: Validate `host` and port ranges in `decodeBeacon`; treat listed sessions as untrusted until the join handshake succeeds.

**Auto-update without verified signing:**
- Risk: The updater sets `autoDownload = true` and reads a configurable generic feed. Windows builds are produced with `signAndEditExecutable=false` (see `package.json` `dist:win`) and the macOS build has `identity: null`, so there is no code signature to verify downloads against.
- Files: `src/main/updater.ts` (lines ~52–53), `package.json` (`build`, `dist:win` scripts)
- Current mitigation: Feed is set only via configuration; the GitHub publish target is the release channel.
- Recommendations: Enable code signing and configure `publisherName` so electron-updater verifies signatures; disable `autoDownload` or require user confirmation.

**Renderer sandbox is enabled (positive):**
- `src/main/index.ts` sets `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Keep these flags; do not relax them when adding preload APIs.

**Unvalidated persisted JSON:**
- Risk: Stored values are parsed with `JSON.parse` and cast to a generic type. Corrupt or hand-edited local storage can produce wrongly shaped objects.
- Files: `src/renderer/persistence/Storage.ts` (line ~43), used by `Settings.ts`, `Logbook.ts`, `PersonalBest.ts`
- Current mitigation: Parse failures fall back to the provided default.
- Recommendations: Validate shape (not only parse success) for settings that drive gameplay values.

## Performance Bottlenecks

**Per-round Mesh allocation:**
- Problem: Each gun round allocates a Three.js `Mesh`.
- Files: `src/renderer/weapons/` (gun rounds; audit P2 "Gun rounds allocate a Three.js Mesh each")
- Cause: No pooling.
- Improvement path: Use a pooled `InstancedMesh` or a reusable mesh pool.

**Full-resolution bloom and soft shadows always on:**
- Problem: No graphics quality control; expensive post-processing runs unconditionally.
- Files: `src/renderer/postfx/`, `src/renderer/scene/` (shadow setup)
- Improvement path: Add a quality setting that scales render resolution and disables soft shadows.

**Dead-code and repeated DOM rebuilds in UI:**
- Problem: Loadout and lobby screens rebuild their full DOM on each update.
- Files: `src/renderer/ui/LoadoutScreen.ts`, `src/renderer/ui/MultiplayerLobbyScreen.ts`
- Improvement path: Update only changed nodes.

## Fragile Areas

**Hit validation and AI state on the server:**
- Files: `src/server/GameServer.ts` (`aiEntities`, hit validator, `AI_HIT_MAX_RANGE_M`)
- Why fragile: Two sources of truth (client peers and host-supplied AI state) must agree on range and team; the server comments note the AI half is only as trustworthy as the host's `ai-state` messages.
- Safe modification: Change ranges only in one place and add a test to `src/server/GameServer.test.ts` covering AI hits.
- Test coverage: `GameServer.test.ts` covers join, start-match, and reservation flows; AI hit range edges are not evidenced.

**Flight model and aircraft data tables:**
- Files: `src/renderer/physics/FlightModel.ts`, `src/renderer/data/aircraft/*.ts`, `src/renderer/data/hardpoints/*.ts`
- Why fragile: Each aircraft requires coordinated entries (drag shape, turn-rate table, hardpoints, cockpit). The FA-18E omission already broke CI.
- Safe modification: When adding an aircraft, update every table and run `npm run ci`.
- Test coverage: Gaps in per-aircraft reference tables are caught only by CI.

**Autopilot:**
- Files: `src/renderer/avionics/Autopilot.ts` (~670 lines)
- Why fragile: Recent changes added hardening; interactions with flight-model limiters are not covered by a dedicated test in `src/renderer/avionics/`.
- Safe modification: Exercise autopilot changes against the envelope test before merging.

**Multiplayer client/server protocol:**
- Files: `src/shared/network/MultiplayerTypes.ts` (protocol, `PROTOCOL_VERSION`), `src/renderer/network/MultiplayerClient.ts`, `src/server/GameServer.ts`
- Why fragile: Client and server share message type strings with no runtime schema; mismatched builds are only prevented by the build pin logic.
- Safe modification: Bump `PROTOCOL_VERSION` for any wire change and keep the pin behaviour in `GameServer.ts` intact.

## Scaling Limits

**Dedicated server session capacity:**
- Current capacity: Configurable `maxPeers`; each session runs in one process.
- Limit: Single-threaded Node process; per-peer rate limit of 150 messages per second by default.
- Scaling path: Run one process per session (already the model); add a session supervisor for multiple concurrent sessions.

**Remote entity count:**
- Current capacity: Not measured in the repository.
- Limit: Interpolation and per-frame state for every remote entity scale linearly.
- Scaling path: Profile with the debug overlays in `src/renderer/debug/` before raising player caps.

## Dependencies at Risk

**Electron 42 and electron-builder 24:**
- Risk: Major-version pairing; sandbox and preload behaviour (`.cjs` preload requirement noted in `src/main/index.ts`) changes across Electron releases.
- Impact: Packaging or preload failures on upgrade.
- Migration plan: Upgrade electron-builder alongside Electron and run `npm run dist:win` on a clean checkout.

**`three` pinned to 0.165:**
- Risk: Old release relative to current Three.js; custom shaders in `src/renderer/postfx/` depend on its internals.
- Impact: Upgrade will require shader and material changes.
- Migration plan: Upgrade in a dedicated branch with visual regression checks.

## Missing Critical Features

**Multiplayer gameplay mode:**
- Problem: The audit classifies gameplay as not ready; transport is ready.
- Blocks: Playtesting with friends beyond scripted sessions.

**Player names, scores, kill feed, and kill attribution:**
- Problem: Partially implemented on the server (`src/server/GameServer.ts` scoring) but not surfaced in the client HUD.
- Blocks: Competitive play feedback.

**Damage feedback:**
- Problem: No damage indication in HUD, MFD, or audio.
- Blocks: Pilots cannot tell when they are hit.

**Graphics and control settings:**
- Problem: No volume control, no keybind remapping, no control sensitivity, no fullscreen, window hard-coded to 1920×1080.
- Blocks: Accessibility and comfort for playtesters.

## Test Coverage Gaps

**Renderer simulation systems:**
- What's not tested: Most of `src/renderer/` has no co-located tests; only `src/renderer/persistence/`, `src/renderer/avionics/`, and a few others have `*.test.ts` files.
- Files: `src/renderer/weapons/MissileSystem.ts`, `src/renderer/physics/FlightModel.ts`, `src/renderer/entities/Aircraft.ts`
- Risk: Weapon and damage regressions (the tunnelling and one-hit bugs above) go unnoticed.
- Priority: High

**Electron main process:**
- What's not tested: `src/main/index.ts` and `src/main/updater.ts` have no tests; `lanDiscovery.test.ts` and `lanIp.test.ts` cover only helpers.
- Files: `src/main/index.ts`, `src/main/updater.ts`
- Risk: Window security flags and update-feed behaviour can change silently.
- Priority: Medium

**Multiplayer death and respawn flow:**
- What's not tested: Death in multiplayer and reconnect with resume token after death.
- Files: `src/server/GameServer.ts`, `src/renderer/network/MultiplayerClient.ts`
- Risk: Players dropped from shared flights without notice.
- Priority: High

---

*Concerns audit: 2026-12-16*
