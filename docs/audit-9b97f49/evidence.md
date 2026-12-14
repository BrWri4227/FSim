# Evidence and checklist coverage

[Back to decisions and findings](README.md) · Audited 14 December 2026 · FSim 0.2.3 · commit 9b97f49

This ledger separates executed checks from source-derived conclusions. **Static analysis only** applies wherever a runtime check is absent. The test harnesses were external to the project and used fresh temporary profiles. All file references are relative to the audited tree. R = src/renderer, G = src/server/GameServer.ts, C = R/network/MultiplayerClient.ts.

## Module map

```text
package.json → electron.vite.config.ts
  main → src/main/index.ts → BrowserWindow, updater, UDP discovery
             └─ in-app host → src/server/GameServer.ts ← src/server/standalone.ts
  preload → src/preload/index.ts → window.fsim (updates, assets, hosting, discovery)
  renderer → R/index.html → main.ts → App.ts → menu / missions / loadout / lobby
                                              └─ FlightSession.ts → debrief / logbook
       input → PlayerAircraft / EntityManager / AI → physics / systems / mission
       world → scene / camera / cockpit / HUD / postfx / audio
       MultiplayerClient ↔ WebSocket relay ↔ other renderers
       both endpoints use src/shared/network types, validation and serialization
```

**DEV-01–06.** Electron Vite builds main, sandbox-compatible CJS preload and renderer, injecting a version and Git build ID (electron.vite.config.ts 8–76). App owns screen transitions (R/App.ts 65–124, 215–282), the session owns world lifetime and simulation, the player owns local physics, the relay owns match state and profiles, and persistence holds defaults and career data. The shared network contract is a useful seam. The flight session constructs UI, graphics and audio directly, so the entire world cannot run as a dedicated simulation without extraction. Pure physics and mission functions already run headless. Aircraft and equipment parameters have data catalogs. Timing and limits remain spread across FlightSession, MultiplayerClient, shared validation and GameServer.

**DEV-03, X-04.** R/FlightSession.ts 54, 604–655 uses a 1/60 s accumulator and one render after all ticks. No accumulator fraction is passed to render for local interpolation. Remote interpolation is separate. The 0.1 s cap bounds catch-up to six ticks. At one callback per second this advances only about 0.1 simulated seconds. InputManager.ts 83–115 clears held keys on blur/hidden, preserving throttle. Escape pauses solo audio and simulation, while multiplayer keeps running with an explicit warning (FlightSession 405–440, R/ui/PauseMenu.ts). The OS-hidden test below differs from an ordinary Alt-Tab. No claim that every minimized window behaves identically.

## Player journey and game design

**PT-01–04, PO-01–04.** For keyboard-first friends who want short jet sorties, FSim offers quick aircraft selection, immediate airborne challenges and a chance to compare results or retry with a different airframe. Reaching and reading the cockpit, flying a recognizable mission and coming back together are the core product. Host and guest setup feels like the largest remaining barrier.

Fresh Electron profile, built main process, scripted DOM button clicks with no reading time. At 392 ms Single Player was available, 400 ms Continue to Loadout, 418 ms Launch Mission. The launch call returned at 3,151 ms. Two animation callbacks completed at 3,244 ms. This measures from the start of the harness script, excluding OS process startup and installation. The default was Head-On BVR, although Traffic Pattern appeared first. Escape exposed Resume, Restart Mission, Controls, Abort to Debrief and Volume at 80%. A separate Scramble run reached the career summary via Abort, then returned to the same aircraft selection. The main screen has two primary choices. Settings are split between loadout, lobby and pause. No separate Quit action was seen there. OS quit, every back path and a guided tutorial were not exercised.

![First Head-On BVR cockpit captured from the running Electron renderer, reduced to 840 pixels wide](flight.png)

| Feature inventory | Status at this revision | Evidence and product decision |
|---|---|---|
| Mission → aircraft → flight → debrief → retry | Working in automated runs | R/App.ts 80–114, 215–282. Keep the short loop. Add a first-flight recommendation. |
| Practice, combat and chained scenarios | Implemented, sampled | R/mission/scenarios.ts 31–106, 271–683. Twelve catalog entries, including Dogfight. Two versus and two co-op flags. Individual mission completion remains unverified. |
| Aircraft and customization | Implemented, partly exercised | Ten aircraft in README 9 and R/data/aircraft. R/ui/LoadoutScreen.ts 336–399, 664–732 includes presets, options and controls. Only the default jet was flown here. |
| Local multiplayer and direct addresses | Working on loopback | Two clients, real shared relay. LAN broadcasts across physical machines and internet routes unverified. |
| AI co-op, rematch and shuffle | Implemented, static analysis only for full loop | R/FlightSession.ts 706–720, 1242–1298 and R/ui/MatchEndScreen.ts 91–104. Host change can clear AI. Test before adding more modes. |
| Progress and settings | Partial | Local history and totals, capped at 200. No campaign progression or cross-device synchronization established. |
| Public service, authoritative simulation, resume and rebinding | Missing in reviewed paths | Standalone server is a relay. Keep matchmaking, additional aircraft and more cockpit detail outside the first private milestone. |

**PO-05–08.** Default team deathmatch ends at 25 points or 12 minutes (src/shared/network/MultiplayerTypes.ts 205–212). Rematch, shuffle and debrief stats give reasons to retry. Practice, chained missions, conditions, loadouts and aircraft provide plausible variety for five sessions. No retention cohort was observed and no separate map picker was established. Settings cover weather, time, assists, pitch inversion, post-processing, master volume, saved hosts and ports (R/persistence/Settings.ts 32–84). Prioritize HUD scale and contrast, alternative team symbols, warning captions and an easier first sortie. No comprehensive colour-vision, subtitle, per-channel mixer or difficulty control was verified.

**PT-05–11, DEV-07–08 and DEV-11.** A Node check loaded the 49 default binding values, all distinct. Other listeners include HUD I/N and session F1/F2/F12/Escape. Physical keyboard codes preserve positions while QWERTY labels can disagree with AZERTY legends. Left Ctrl and Shift apply continuous ±0.25 throttle/s, clamped to 0–1. A full travel takes four seconds. Opposed keyboard axes subtract to zero. Mouse drag changes the cockpit view (R/camera/CockpitCamera.ts 48–70). Gamepad axes have a 0.12 radial dead zone and 0.35 expo. Digital axes override analog input when nonzero. Some commands stay keyboard-only (R/input/ControlMapping.ts 121–132). Physical pad feel, unusual keyboards, ghosting and sustained manual corrections remain unverified.

The following is an isolated calculation using the actual shaping methods from R/entities/Aircraft.ts 664–701, at zero angle of attack and 60 Hz, before trim, limiters and aircraft dynamics. A 24-tick full command was followed by neutral. Thresholds describe normalized command, **not time to level the aircraft**.

| Axis | First tick | 50 ms tap | To 95% | Release to 5% |
|---|---:|---:|---:|---:|
| Pitch | 8.3% | 25% | 200 ms | 200 ms |
| Roll | 13.3% | 40% | 133 ms | 133 ms |
| Yaw | 8.3% | 25% | 200 ms | 200 ms |

The exponential filter and symmetric rate cap explain why short taps are gentler and roll responds faster. The signs use the same shaping law. The Vitest suite includes blur release, pre-banked turning, sustained pitch stability, high-alpha recovery, ground handling, takeoff, landing and envelope checks (R/input/InputManager.test.ts 138–158, R/physics/FlightModel.test.ts 63–135, GroundAndHighAlpha.test.ts 40–118, PerformanceEnvelope.test.ts). RK4 uses quaternion normalization, a ground clamp and reusable stage buffers (FlightModel.ts 341–390). Induced and store drag enter the force model at 212–217. Gravity and drag permit speed/height tradeoffs. Atmosphere.ts 14–31 extends the isothermal model above 11 km. Terrain.ts 29–46 follows the camera with tiled LOD. Unit helpers define m/s, knots, metres, feet and nautical miles in R/utils/Units.ts 1–8. No specific conversion bug confirmed. Spins, inverted recovery, extreme altitude, long-distance edges and the subjective energy cost of sustained turns remain **static analysis only** beyond existing tests.

**Additional headless flight checks.** Seven 600-step RK4 runs used the F-16C half-fuel test fixture, no damage, zero store drag and 0.65 throttle. All final vectors were finite. Maximum quaternion norm error was 4.45 × 10⁻¹⁶ or less. At 3,048 m and 206 m/s the derived speed was 344.1 kt indicated, versus ~400 kt true. A25 concerns a test comment. No corresponding HUD conversion defect was found.

| Start or input variation | Altitude after 10 s | Speed after 10 s | Specific mechanical energy change |
|---|---:|---:|---:|
| Baseline, pitch command 0.03 | 3,020 m | 197.0 m/s | −2.10 kJ/kg |
| 45° bank, pitch 0.45, roll −0.08 | 3,515 m | 160.4 m/s | −3.78 kJ/kg |
| Level start, pitch 0.55 | 3,841 m | 130.3 m/s | −4.95 kJ/kg |
| Inverted, neutral | 2,492 m | 219.2 m/s | −2.65 kJ/kg |
| 20 km high, 600 m/s | 19,703 m | 589.0 m/s | −9.44 kJ/kg |
| 10 m high, 80 m/s | 0 m | 78.4 m/s | −0.23 kJ/kg |
| 60 m/s, initial yaw rate 3 rad/s | 2,768 m | 65.9 m/s | −2.38 kJ/kg |

The climbing turn cost more energy than the baseline in this fixture. Energy uses change in gh + v²/2 with g = 9.81. These are isolated integrator checks. The low run reached the ground clamp. It excludes the full crash outcome. Inverted and yaw-rate cases establish numerical behavior only.

**PT-12–17, DEV-09–10.** This review concerns game feedback and consistency. R/weapons/GunSystem.ts 176–188 uses a swept segment against a target sphere. This covers motion between projectile samples, without proving every moving-target case. R/ui/HUD.ts 256–270, 628–631 and R/FlightSession.ts 290–315 provide differentiated hit markers, damage display and audio events. Local warning/lock feedback and countermeasure state exist. The tests did not establish equal perceived fairness, effective range, time-to-kill distributions, a dominant strategy or whether AI knowledge feels fair. Runtime deaths led to debrief. Multiplayer uses a five-second countdown, attribution and standings (FlightSession 147, 855–902). Versus spawning scores candidate positions by nearest enemy distance, while co-op uses a dispersed start (R/mission/multiplayerSpawn.ts, respawnPose). No guarantee against spawn camping or replay killcam established. AI behaviors include pursuit, avoidance and formation roles. R/weapons/IRSeeker.ts 80, MissileSystem.ts 218, 474 and Warhead.ts 57 use unseeded randomness. The relay mirrors outcomes, so deterministic lockstep is not assumed. Inject reproducible randomness for regression fixtures.

**PT-24–28.** In the captured flight the horizon, heading tape, speed, altitude and lower instruments were distinguishable, although the central green characters are small against the bright sky. R/ui/HUD.ts 6–17 and R/ui/HUDElements/AttitudeIndicator.ts 1–21 provide attitude, throttle, status and threat cues. Chase-view ladder edges fade. Engine sound follows spooled thrust (R/audio/AircraftAudio.ts 61–73). R/audio/AudioManager.ts 243–267, 444–447, 520 onward covers decode fallback, lock and pull-up events. High-alpha buffet exists. Dedicated stall alert audibility, mix balance and enemy spotting in haze remain unverified. Window starts at 1600×900 with F11 switching (src/main/index.ts 115–139). SceneManager.ts 77 caps renderer pixel ratio and HUD.ts 1979–1984 sizes the canvas in window pixels. 1280×800 and default-sized windows ran. Fullscreen transitions, high DPI and ultrawide legibility remain **static analysis only**.

## Network measurements

**Focused reproductions.** With the repo canvas stub, a real EntityManager and the remote synchronization block from FlightSession 1121–1144, feed a RED peer, then the same peer with null state, then an empty roster. Hostile counts were 1 → 1 → 0. Expected 1 → 0 → 0. In a separate NetworkAircraft test, update a stationary peer from 0.3 throttle and gear up to 0.8 and gear down. Observed 0.3 and up until a 1 m coordinate change. These tests isolate A04 and A05 from network timing.

**PT-18–22, DEV-12–19, PO-09–11.** Two Electron BrowserWindows in one process used separate storage partitions and joined the compiled GameServer bound to loopback. Both displayed the other pilot. Both readied on BLUE. Starting default TDM logged a successful start with two players. Both launched. Closing the first window left the relay running. Closing the relay returned the second client to “Not connected. The host ended the session.” A post-shutdown server log called peer_2 disconnected before join despite the prior player count. Do not infer a failed join from that shutdown line. No live score-resume, cross-machine discovery, host migration under AI load or competitive hit comparison was performed. Host errors distinguish occupied ports and permission failures (src/main/index.ts 49–64). Manual addresses and TEST are available if UDP discovery fails.

**PT-23.** Nine concurrent 60-second loopback runs each used two actual MultiplayerClient instances and a separate compiled GameServer. A local WebSocket intermediary delayed messages on the second client's link by half the target RTT plus uniform jitter of ±20% of target RTT per direction. It randomly omitted complete incoming state messages at the stated probability. The first client sent 1,200 moving snapshots per run. All trials retained two joined pilots. This models missing application updates. TCP packet loss, retransmission stalls, physical Wi-Fi and real tunnel performance were **not** reproduced.

| Target RTT | Omission | Final smoothed RTT | States received | Gaps over buffer | p95 age estimate | Provisional motion rating |
|---:|---:|---:|---:|---:|---:|---|
| 50 ms | 1% | 48 ms | 1,190 | 5 | 134 ms | Good |
| 50 ms | 3% | 57 ms | 1,169 | 12 | 134 ms | Good |
| 50 ms | 5% | 49 ms | 1,147 | 26 | 134 ms | Mixed |
| 100 ms | 1% | 96 ms | 1,190 | 5 | 169 ms | Good |
| 100 ms | 3% | 104 ms | 1,167 | 14 | 168 ms | Mixed |
| 100 ms | 5% | 105 ms | 1,143 | 25 | 169 ms | Mixed |
| 200 ms | 1% | 202 ms | 1,190 | 59 | 241 ms | Poor |
| 200 ms | 3% | 179 ms | 1,174 | 58 | 243 ms | Poor |
| 200 ms | 5% | 205 ms | 1,143 | 65 | 248 ms | Poor |

Each gap is compared to the previous delay from the actual ArrivalJitterTracker. Age estimate = time from enqueue to receipt plus that tracker’s new delay. NetworkAircraft actually timestamps at ingestion, so this estimate excludes frame scheduling. Good means at most 12 long gaps/minute and p95 under 180 ms, mixed up to 36 and under 220 ms, poor otherwise. These are audit screening thresholds. A buffer overrun can trigger extrapolation and does not prove a visible jump. The non-monotonic counts reflect adaptive delay and timing variation. No human playability scores were collected.

**Bandwidth.** The fixture from R/network/MultiplayerSession.integration.test.ts 56–70 serialized to 237 bytes as a client state and 335 bytes with sample peer ID and profile. Over 100,000 iterations Node JSON.stringify averaged roughly 0.61 and 0.83 microseconds respectively. Moving relay messages averaged 339 bytes in the trials. At 20 Hz that is roughly 4.74 kB/s up and 6.78 kB/s down per other pilot. For 16 continuously updating pilots, each receives about 102 kB/s and the server sends 1.63 MB/s aggregate before compression, headers, AI, effects and extra payloads. This illustrates quadratic fan-out, not a measured 16-player ceiling.

## Engineering inventory

**DEV-05, 32–37.** Parsed 248 non-test TypeScript files. The top ten by physical lines are below. Branch count is an AST proxy summing if, conditional expressions, case, for, for-of, while and catch nodes. It excludes logical operators and is not formal cyclomatic complexity.

| File under src | Lines | Branches | Branch rank |
|---|---:|---:|---:|
| renderer/ui/HUD.ts | 1,989 | 204 | 1 |
| renderer/FlightSession.ts | 1,547 | 139 | 3 |
| renderer/audio/AudioManager.ts | 1,123 | 167 | 2 |
| renderer/aircraftmodels/core/AirframeKit.ts | 1,092 | 128 | 5 |
| renderer/ui/MultiplayerLobbyScreen.ts | 1,088 | 117 | 6 |
| renderer/entities/Aircraft.ts | 987 | 91 | 8 |
| renderer/ui/LoadoutScreen.ts | 880 | 64 | outside top ten |
| renderer/entities/EntityManager.ts | 834 | 108 | 7 |
| server/GameServer.ts | 765 | 129 | 4 |
| renderer/mission/scenarios.ts | 704 | 2 | outside top ten |
| renderer/entities/PlayerAircraft.ts | 645 | 87 | 9 |
| renderer/weapons/MissileSystem.ts | 677 | 71 | 10 |

No cycles in the resolved relative static import/re-export graph excluding explicitly type-only declarations. Dynamic imports and aliases are outside that result. Strict mode in both main TypeScript configs. Zero explicit AnyKeyword nodes in the non-test scan, though unchecked assertions remain (A12). ESLint reported zero errors and warnings. No formatting command or TODO/FIXME/HACK markers in src and scripts. No exhaustive dead-code or commented-block proof. Debug viewers have separate HTML entry points outside the production renderer input. The lobby still uses LAN wording and README understates current capabilities. Console warnings, bounded local event history and debug telemetry exist. No integrated crash upload or player feedback channel identified.

**DEV-20–26.** Context isolation and sandbox are on, Node integration off, no webSecurity override (src/main/index.ts 115–127). src/preload/index.ts 14–48 exposes named calls and unsubscribe functions, without a generic IPC bridge. Host port has integer/range checks. No direct renderer-controlled filesystem or process invocation was found in the reviewed handlers. R/index.html 6 limits scripts to self, permits inline styles and WS/WSS and does not enable unsafe-eval. This lowers script risk while leaving A02 relevant. No chat or network eval path identified. New windows are denied, but navigation and sender checks need [Electron’s recommended protections](https://www.electronjs.org/docs/latest/tutorial/security). ASAR packaging is enabled. No explicit integrity or fuse configuration found in package.json or scripts/after-pack.cjs. DevTools auto-open on the development URL, with no explicit production disable. F12 separately toggles the game debug overlay. Binary fuse state unverified.

## Performance and stability

**PT-29–31, DEV-27–31.** A foreground sample after launch recorded 2,844 animation callbacks in 12 seconds, median 4.2 ms, p95 4.3 ms and max 87.5 ms. Callback rate is not a guarantee of displayed FPS. A second instrumented Scramble: Base Defense start counted WebGL2 array, element and instanced draw submissions. Across 491 sampled callbacks the range was 827–850, median 831, p95 836. During eight seconds of CPU sampling, 4,398 of 5,262 samples were idle. The strongest named individual nodes were Three.js renderBufferDirect (36 samples), texSubImage2D (30) and setProgram (17). Several nodes had the same name. This is CPU sampling only. The run overlapped the start of the soak. No attribution of GPU time or worst-case mass-combat FPS is justified.

Forest.ts 277–283 and Scenery.ts 153–165 use instancing. Terrain.ts 29–46, 472–480, 521–558 uses tiled LOD, a 320-tile cache target and a 256-square procedural texture. FlightModel.ts 363–381 reuses integration scratch space while allocating one result array per step. FlightSession.ts 1492–1545 tears down event handlers, effects, audio, scene and client ownership. Main uses synchronous preload path checks at startup. No routine synchronous file writes found on its game path. In-app server JSON fan-out still shares main-process time. Audio decoding is asynchronous. Asset-by-asset timings, VRAM, GC traces and audio buffer retention remain unmeasured.

**Preset verification.** A real PostFXManager with a renderer size stub at pixel ratio 1 and 1600×900 was switched through each preset, calling setSize each time. High and Medium declared 1600×900 and 800×450 respectively. Both enabled bloom and had an actual 800×450 bright target. Low disabled bloom. No bright-target dispose event fired on manager disposal. In three 0.165.0, examples/jsm/postprocessing/UnrealBloomPass.js 149–194 owns cleanup and target resizing. EffectComposer.js 220–226 disposes composer targets and copy pass only. This establishes a missed cleanup call, without attributing a GPU leak to it.

[Long-run observations and sample definitions](stability.md) · [Raw samples](stability.csv)

## Build, release and operations

**DEV-38–45, X-02.** Clean local Git clone with separate node_modules and output. Windows x64, Node 22.20.0, npm 11.12.1. Package output was created independently after the initial CI failure. The release/publish script was never invoked.

| Check | Result |
|---|---|
| npm ci --prefer-offline --fetch-retries=0 | Added 422, audited 423 in 8 s. Deprecated inflight 1.0.6, lodash.isequal 4.5.0, glob 7.2.3 and 10.5.0, rcedit 4.0.1 and tar 6.2.1. |
| npm run ci | Typecheck and lint passed. Vitest 4.1.5 ran 78 files in 26.47 s. 853 passed and three MultiplayerSession.integration tests failed to connect. |
| npm run test, unchanged clone | 78/78 files and 856/856 tests passed in 26.60 s. Tests include 15 physics, nine scene, eight entity and seven network files by directory grouping. |
| Port control | A local ws server bound 6665, 6666, 6669 and 45454 separately. Node global WebSocket returned “Received network error or non-101 status code” for the first three and connected on 45454. Compare [Fetch restricted ports](https://fetch.spec.whatwg.org/#port-blocking). |
| npm run build | Passed. Main 38.98 kB, preload 1.45 kB, Three chunk 924.77 kB, game chunk 1,144.29 kB. No build warnings printed. |
| npm run build:server | Passed. The compiled server module powered the two-window and network trials. |
| npm run dist:win | Passed with electron-builder 24.13.3 and Electron 42.0.0. NSIS FSim-Setup-0.2.3.exe 108,145,555 bytes, unpacked 385,540,445 bytes, Authenticode NotSigned. No packaging warnings. |
| Native and platform coverage | No production install script in lockfile package entries. No native rebuild was demonstrated. Windows packaging compatibility confirmed for this dependency set only. macOS x64/arm64 DMG and ZIP configured, Linux CI tests only. No local macOS/Linux execution. |

**Dependency snapshot.** npm audit reported 1 low, 21 moderate, 21 high and 2 critical (cross-spawn and tar). npm audit --omit=dev reported two high (ws and js-yaml). These are registry classifications. Reachability was not tested. npm outdated returned 14 entries. Within-range updates existed for ws 8.20.0 → 8.23.2, Electron 42.0.0 → 42.11.18, @types/ws, both typescript-eslint packages, ESLint and Vitest. Other entries were Three and its types, electron-builder, electron-vite, rcedit, TypeScript and Vite. No reference to @electron-toolkit/preload found in src or scripts. Confirm removal in CI. rcedit is used by the after-pack icon hook.

Lockfile license fields across 511 entries included MIT 395, ISC 50, Apache-2.0 26, MPL-2.0 12, BSD-2-Clause 10, BlueOak 8, BSD-3-Clause 4 and six singletons including CC-BY-4.0. Review bundled notices and attribution separately from build tools. This inventory makes no legal determination.

**DEV-39–40, PO-14–15.** The [ten backlog stories](README.md#6-proposed-backlog) specify regression expectations. Reuse Vitest’s canvas stub and existing two-client real socket fixtures. Add deterministic clock and RNG injection for flight replays. Exercise renderer startup and lobby transitions in packaged smoke tests. .github/workflows/ci.yml runs npm ci → typecheck → lint → test on Ubuntu, macOS and Windows, then packages Windows and macOS artifacts. Add server build and renderer build to the test gate, dependency review, signed artifact verification and a separate private WAN trial. README covers setup, with version drift in A22. Add a module map and troubleshooting link to docs/dedicated-server.md.

**DEV-46–47.** Non-shallow local history, 207 reachable commits across local refs. git log --all -G found no changes matching selected private-key headers, long GitHub token formats, AWS access IDs, Tailscale keys or long quoted password/token/secret assignments. git rev-list --objects --all returned no matching .env, PEM, P12, PFX, key or id_rsa paths. This is a limited pattern check. Unfetched refs, binary secrets and arbitrary credentials are outside coverage. No secrets were printed. The public sounds directory contains 31 WAVs and two Markdown files. Nine recordings have individual provenance entries. The rest require generator or source verification (A15). No blanket licensing conclusion.

**X-01, X-03, PO-12–13.** The findings table ties player symptoms to code paths and tests. Storage is renderer-origin localStorage in the Electron profile under fsim.v1.settings and fsim.v1.logbook (R/persistence/Storage.ts 10–55, Logbook.ts 10–12, 83–93). A memory-backed test returned 0.8/45454 for malformed JSON, threw on a valid JSON null and accepted volume 4 and port 9. Write failure is silent. Versioned names permit a future schema but no automatic migration was found. Windows updater uses GitHub release metadata and a packaged-Windows check. No update was installed. For feedback, let the pilot preview and export a local report with build, scenario, error code, last frame percentiles and RTT buckets. Omit addresses, passwords, callsigns, device IDs and full game state. Make sharing opt-in, with a clear delete action.

