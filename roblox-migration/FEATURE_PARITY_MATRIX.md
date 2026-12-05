# FSim → Roblox Feature Parity Matrix

Fidelity categories: **A** directly reproducible · **B** adaptable (different implementation, same experience) · **C** limited (Roblox restriction forces a visible compromise) · **D** unsupported (needs an alternative).
Priority: **P0** vertical slice · **P1** core game · **P2** full parity · **P3** polish/dev tools.
Difficulty: S / M / L / XL.

## 1. Flight

| Feature | Original implementation | Roblox implementation | Cat | Diff | Pri | Acceptance criteria |
|---|---|---|---|---|---|---|
| 6-DOF RK4 rigid body, NED, 60 Hz | `FlightModel.stepRK4` | Luau port in `Shared/Physics/FlightModel`, client accumulator | A | L | P0 | Appendix B.11 runs reproduced within ±5 % (speeds/alts) and ±3° (angles). |
| Table aero (CL/CD/Cm α×Mach) + post-stall blend | `AeroCoefficients.ts` | Port | A | M | P0 | Unit test: coefficients at 6 sample (α, Mach) points equal original to 1e-9 (incl. α = 45°, 90°). |
| Lateral derivatives + damping gains | same | Port | A | S | P0 | Same as above for Cl/Cn/CY. |
| Control effectiveness (Mach-scheduled) | `ControlEffectiveness.ts` | Port | A | S | P0 | interp1D at Mach 0.7 matches. |
| ISA atmosphere + thrust lapse | `Atmosphere.ts` | Port | A | S | P0 | Appendix B.1 values ±0.1 %. |
| Engine spool + AB light-off hold | `updateEngineDynamics` | Port | A | S | P0 | Appendix B.9 samples ±1 %. |
| Mass properties, CG shift, inertia | `MassProperties.ts` | Port | A | S | P1 | Mass with BVR preset matches A.5 summary. |
| Fuel burn, flame-out on empty | `Aircraft.integrate` | Port | A | S | P1 | Fuel after 20 s at 0.6 throttle matches B.11 runs (±2 %). |
| Carefree FCS (AoA ceiling, G limiter, lateral trim) | `FCS.ts` | Port | A | S | P0 | Peak G under full aft stick within ±0.3 G of B.11. |
| Control shaping (keyboard τ 0.008 s, analog τ/rate caps) | `shapeFlightControls` | Port | A | S | P0 | Roll angle at 1 s matches B.11 ±5°. |
| Auto-rudder turn coordinator | `PlayerAircraft.applyAutoRudder` | Port, option toggle | A | S | P1 | β stays < 2° in a 60° bank turn with option on. |
| Low-speed pitch assist, thrust vectoring (2-D/3-D) | `computeDerivativeInto` | Port | A | S | P1 | Moment terms equal the formulas for given q̄/T/commands (unit test); low-speed post-stall behaviour compared side by side with the original (not measured during analysis). |
| Gear spring-damper ground reaction, attitude backstop | same | Port | A | M | P0 | Parked jet with brakes held stays put and level; takeoff IAS timeline matches B.11 ±10 %. |
| Ground friction, brakes, belly slide | `Aircraft.integrate` | Port | A | S | P0 | Per-tick longitudinal speed loss from friction equals (μroll + μbrake)·g·DT and lateral loss μlat·g·DT exactly (unit test, before thrust/aero). |
| Touchdown sink, gear collapse, crash damage | same | Port; server re-validates | A | S | P1 | 6 m/s sink gear-down → collapse; 10 m/s → destroyed. |
| Flaps 3 positions with blow-back | `FlapModel.ts` | Port | A | S | P1 | Appendix B.8 ±1e-6. |
| Speed brake, gear drag | integrate | Port | A | S | P1 | Drag increments 0.12 / 0.05 CD. |
| Wind (2-layer, interpolated) + turbulence | `WeatherState.ts`, `TurbulenceNoise.ts` | Port | A | S | P2 | Wind vector at 5 km for BROKEN preset matches original. |
| Analytic terrain + runway pad flattening | `Terrain.sampleTerrainHeightM` | Port (gameplay) + baked Roblox Terrain (visual) | B | L | P0 | B.2 samples exact; rendered terrain within ±8 m of function over the baked region; runway visually flush. |
| Sea surface floor at 3 m | `getTerrainHeightAtNED` | Port; Roblox water or ocean Part at y = 3 | B | S | P1 | Aircraft cannot go below 3 m + clearance. |

## 2. Physiology

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| G-LOC oxygen-debt model, AGSM, fatigue, redout | `GLOCModel.ts` | Port | A | S | P2 | Appendix B.10 phases at the same timestamps (±0.5 s). |
| Control lockout during G-LOC, ramp in recovery | `PlayerAircraft.applyGLOC` | Port | A | S | P2 | Inputs zero for 9 s after GLOC. |
| Greyout/blackout/redout visuals | GLSL pass | `ColorCorrectionEffect` (saturation/brightness/tint) + full-screen vignette `ImageLabel` with radial gradient whose size/transparency follow blackout; red tinted overlay for redout | B | M | P2 | Visual: tunnel closes to ~10 % radius at blackout 1; fully black at G-LOC. |
| Cockpit G head-shake | CockpitCamera | Port (camera offset noise) | A | S | P3 | Visible above 4 G. |

## 3. Weapons

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| Missile kinematics (thrust, drag, gravity, Euler) | `MissileSystem.update` | Server `MissileSim` | A | M | P0 | Appendix B.12 timelines ±10 % on speed and time-to-impact. |
| APN guidance, ARH predicted intercept, loft/dive, G clamp | `MissileGuidance.ts` | Port | A | M | P0 | Same as above. |
| ARH state machine incl. ACTIVE/COAST oscillation quirk, datalink only with launcher STT | MissileSystem | Port exactly | A | M | P0 | Mode sequence pattern in B.12 reproduced. |
| AIM-120/AIM-260 require STT to launch ("NO LOCK") | PlayerAircraft | Server check + `LaunchResult` | A | S | P0 | Trigger without lock → "NO LOCK" for 1.6 s, no missile. |
| IR gimbal loss → COAST | MissileSystem | Port | A | S | P0 | Off-boresight > gimbal after 0.8 s → COAST. |
| Flare seduction (irradiance pick, aspect heat, latch 1.8 s) | IRSeeker + MissileSystem | Server port | A | M | P1 | Monte-Carlo test: AIM-9X vs F-16 tail-on with a flare pair inside FOV → seduction rate per tick ≈ min(1,4dt)·0.18. |
| Chaff seduction (beam factor, ECCM, latch 2.5 s) | MissileSystem | Server port | A | M | P1 | Beaming target (radial 0) with fresh chaff: P per tick = min(1, 3.2 dt)·(1−ECCM). |
| Doppler notch, seeker SNR, RCS by aspect | ActiveRadarSeeker | Port | A | S | P1 | Appendix B.4 lock ranges ±1 %. |
| Swept proximity fuse, lethality, zone, secondary fragments | Warhead + MissileSystem | Port | A | S | P0 | Head-on 1200 m/s closure miss-distance 5 m detonates (no tunnelling). |
| Missile ground-target damage, terrain impact splash, battery expiry | MissileSystem | Port | A | S | P1 | AGM-65 kills T-90 (60 HP) in one hit. |
| Guns (rounds, drag, gravity, swept 5 m sphere, zones, 0.22 severity) | GunSystem | Client sim + server validation | B | M | P0 | Every client-detected hit on a legal target within 4.5 km is accepted by the server; hits at 5 km, on teammates, above RPM/60 per second or with no ammo are rejected. |
| Muzzle flash, tracers | GunSystem visuals | `ParticleEmitter`/`Beam` pooled | B | S | P1 | Visible flash 40 ms per shot. |
| Bombs (Mk-82, GBU-12 LGB) | BombSystem | Port to server; expose via loadout only if the developer opts in | A | S | P3 | Bomb detonates on first entering its lethal radius of a ground target (3-D), damage = damageAtCenter·(1 − d/R) — note this makes proximity detonations near the edge weak, exactly as the original; ground impact splash ×0.85. |
| AGM-65 Maverick | MissileSystem | Port | A | S | P3 | Lock ≤ 12 km in 30° cone. |
| AIM-260 JATM (WIP) | uncommitted data | Include data; flag WIP | A | S | P2 | Appears in per-station dropdown only. |
| Damage zones, penalties, fire, engine failure, destruction | DamageModel | Server port, client mirror | A | S | P0 | Unit tests: lethality-1 missile hit destroys; 4 gun hits to the cockpit (4 × 0.22 = 0.88 > 0.80) cause structural failure → forced eject. |
| Hit feedback (dealt marker/sound, taken red vignette/thump, kill SPLASH) | HUD + Audio | Port | A | S | P1 | All three cues appear on the matching events. |

## 4. Avionics

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| Radar RWS/TWS/STT/GMTI, bar scan, radar-equation range, 8 tracks, confidence decay | Radar.ts | Client port for local player; AI radar on server | A | M | P0 | Detect a MiG-29 head-on at ≤ 65.3 km (B.3), not at 70 km. |
| Air ⇄ ground toggle, select next, lock, unlock | Radar.ts + input | Port | A | S | P0 | Keys R/T/L/U behave identically. |
| RWR (passive, priorities, SAM, missiles) | RWR.ts | Client port using replicated radar states + missiles | A | M | P1 | AI bandit that has locked you shows a red "T" and plays the lock tone. |
| CMDS (pairs, cooldowns, decay) | CMDS.ts | Server authoritative; client shows counts | A | S | P0 | Holding Z drops 2 flares every 0.5 s until empty. |
| GPWS | GPWS.ts | Client port | A | S | P1 | Callouts at 500/200 ft with 3 s/1.5 s cooldowns. |
| Targeting pod (toggle/lock/unlock, FLIR page) | TargetingPod + FLIRPage | Port; FLIR page as stylised top-down/forward render in LineCanvas | B | M | P3 | Lock nearest ground target within 90° of boresight. |
| AWACS picture + BRA callout | AWACS.ts + speech synthesis | Port logic; voice via concatenated clips | C | M | P2 | "Bandit, BRA 012 for 21, angels 16" plays once per new hostile using digit clips. |
| HMS (head-look cursor only) | HMS.ts | Port (no lock, as original) | A | S | P3 | — |
| Datalink MFD page, EW page, Stores page, Radar page | MFDPages | SurfaceGui LineCanvas | B | M | P2 | F1/F2 cycle pages. |

## 5. AI & missions

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| AI flying the same flight model | AIAircraft | Server AIService | A | M | P0 | Identical control outputs to the formulas for given states (unit test per behaviour); altitude trace in FLY_STRAIGHT compared with the original if available. |
| AI brain: defensive override (IR break/flares, radar beam+dive/chaff) | AIBrain, EvadeMissile | Port | A | M | P1 | Bandit beams and chaffs when an AMRAAM is inbound inside 16 km. |
| BVR engage (envelope, 1 in flight, 12 s spacing, crank) | BVREngage | Port | A | M | P0 | B.5 envelope; scenario test: first launch > 3 s and > 20 km; ≤ 1 shot per shooter in first 30 s. |
| WVR engage (IR < 3.5 km, gun < 1.2 km, energy rules) | WVREngage | Port | A | M | P1 | Bandit fires an IR missile when you are 3 km in front of it. |
| Wingmen + radio commands 1–4 | EntityManager, CoverLeader, FollowBehind | Port (solo sessions) | A | M | P2 | Command switches behaviour within one tick. |
| SAM sites (SA-10, vertical R-77 launch, 1 airborne, reload 8 s) | EntityManager | Server port | A | S | P1 | Strike Package: SA-10 engages inside 50 km. |
| Spawn fire delay 6 s | spawnRules | Port | A | S | P0 | No launch in the first 6 s. |
| AI sim cull 80 km / mesh cull 120 km / LOD 5 km | EntityManager, Aircraft | Port | A | S | P2 | — |
| Six scenarios, spawn offsets relative to player heading | scenarios + ScenarioSpawner | Port | A | S | P0 | Head-On BVR bandits appear 40 km ahead, ±1.5 km lateral. |
| Mission tracker objectives/win/lose/time limit, end delays | MissionTracker, FlightSession | Server port | A | S | P0 | Killing both MiGs → success after 2 s. |
| Ground target placement (original floats them at player altitude) | ScenarioSpawner | **Developer decision** — default: place on terrain (fix) and log the deviation | B | S | P1 | Ground targets sit on the ground. |
| Hostile AI target selection in MP | AI target only the host's local player | Server AI pick nearest opposing-team player (or player who damaged it last) | B | M | P1 | Every player in a co-op scenario can be engaged. |
| Debrief + sortie stats + logbook career | DebriefScreen, SortieStats, Logbook | Server tracks stats; DataStore logbook | B | M | P1 | Debrief shows combat/envelope/landing/career sections with correct numbers. |

## 6. Camera, controls, UI

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| Cockpit camera (eye point, FOV per aircraft, mouse freelook ±80°/±40°, recentre) | CockpitCamera | Scriptable camera; `Camera.FieldOfView` = vertical FOV (original uses vertical FOV in three.js — same convention) | A | M | P0 | Right-drag freelook; release recentres with rate 12/s. |
| External chase/orbit camera (distance 8–200 via wheel, right-drag orbit) | ExternalCamera | Scriptable camera | A | S | P0 | Default 30 m behind, elevation 0.3 rad. |
| Look-back (hold J) and padlock (M) | Camera* | Port | A | S | P1 | Padlock follows radar STT/selected track only. |
| Keyboard bindings | ControlMapping | ContextActionService/UserInputService; **remaps required** for Roblox-reserved keys (Esc, possibly Tab, F9/F10/F11/F12, backtick); see prompt §Controls | C | S | P0 | All actions reachable; conflicts documented. |
| Gamepad (standard mapping, deadzone 0.12, expo 0.35, throttle on right stick Y) | GamepadManager | `Enum.KeyCode.Thumbstick1/2`, `ButtonR2/L2` analog via `InputObject.Position.Z` | A | M | P1 | Same layout as README table. |
| HUD (external view full overlay) | Canvas 2D | LineCanvas on ScreenGui | B | XL | P0 (core subset) / P2 (all) | Every element in the analysis §12 list present; positions scale with `uiScale`. |
| Glass HUD combiner | CanvasTexture plane | SurfaceGui on a transparent Part at the combiner | B | L | P1 | Readable in cockpit view, world-referenced ladder correct ±0.5°. |
| MFDs (5 pages) | CanvasTexture | SurfaceGui | B | L | P2 | — |
| Gun funnel (drag-aware lead, tiers, pulses) | HUD.drawGunFunnel | Port with LineCanvas | B | L | P1 | Pipper on target + in PK tier → rounds hit (manual test). |
| Target designator, LAR bar, DLZ staple, missile lead diamond, TTI panel, shoot cue | HUD | Port | B | L | P1 | B.6 Rmin/Rne/Rmax drawn at correct positions. |
| Menus: main, mission select, loadout (cards with bars, presets, per-station, environment, options, controls) | DOM | ScreenGui (Hub place) | B | L | P0 (basic) / P1 | Choices persist to DataStore. |
| Pause menu | DOM | ScreenGui; solo freezes server sim | B | M | P1 | Solo: AI/missiles freeze. MP: banner "session still live". |
| Respawn overlay (5 s, standings), match end board (MVP, rematch, shuffle, leave), scoreboard (hold N), kill feed | DOM + canvas | ScreenGui | B | M | P1 | — |
| Debug overlay F12 | DebugOverlay | Studio-only admin panel | B | M | P3 | Only for whitelisted UserIds. |

## 7. Rendering & audio

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| 300 km procedural terrain with vertex-colour bands | Terrain.ts | Baked Roblox Terrain over ±60 km (materials: Sand / Grass / LeafyGrass / Rock / Slate / Snow by elevation & slope) + distant skirt | C | L | P1 | Visual style matches bands; snowline ≈ 1650 m. |
| Sea plane | Mesh | Terrain water or large Part (y = 3) | B | S | P1 | — |
| Airbase (runway 5 km × 60 m, markings, edge/threshold/approach/PAPI lights, hangar, tower, dish) | Scenery.ts | Parts + Neon lights + `PointLight`s at night | A | M | P0 | Runway centreline at N/E = 0, along −Z/+Z. |
| Sky gradient shader, sun, stars, clouds amount | Sky.ts | `Atmosphere`, `Sky` (StarCount, SunAngularSize), `Lighting.ClockTime`; cloud cover → `Workspace.Terrain.Clouds` (Cover/Density) | C | M | P2 | Four time-of-day presets visually distinct. |
| Billboard clouds, rain | WeatherVisuals | `Clouds` object + rain `ParticleEmitter` attached to camera | B | S | P2 | — |
| Fog (exp², 3.5/visibility) | FogExp2 | `Atmosphere.Density`/`Haze` tuned so 50 % contrast at visibility/2 (approximation) | C | S | P2 | Distant terrain fades by visibility distance. |
| Bloom, ACES tone mapping, log depth | three.js | `BloomEffect`; Roblox has its own tone mapping | C | S | P3 | — |
| Shadows quality presets | renderer | Roblox graphics quality (user-controlled); `Lighting.GlobalShadows` | C | S | P3 | — |
| Procedural aircraft models (10) + LOD + gear anim + flap visibility + store meshes + damage tint + fire | PlaceholderMeshes, aircraftmodels | Export procedural meshes to FBX/OBJ from three.js → import as MeshParts; or rebuild with Parts; gear/flap as separate Models toggled/tweened; tint via `Color`/`Highlight` | B | XL | P1 | Each aircraft recognisable at 200 m; LOD at 5 km. |
| Afterburner plume/glow, contrails, rocket trails, explosions, flares, chaff | scene/*Effect | `ParticleEmitter`, `Beam`, `Trail`, `PointLight` | B | M | P1 | Explosion lifetime 2.2 s; contrails above 7500 m. |
| Cockpit interiors (9 detailed + placeholder; animated stick/throttle/pedals) | aircraftmodels/*Cockpit, FA18Cockpit | Export/rebuild; welded to camera rig; stick pivots via `Motor6D`/CFrame | B | L | P2 | Stick deflects with input. |
| Engine sound pitch/volume by throttle | AudioManager | `Sound.PlaybackSpeed` 0.85→1.25, `Volume` 0.15→0.6 | A | S | P1 | — |
| Gun loop + spin-up + tail | AudioManager | Looped Sound with PlaybackSpeed ramp 0.82/0.74 → 1; tail one-shot | A | S | P1 | — |
| IR growl (cold/hot, strength) | AudioManager | Two looped Sounds; PlaybackSpeed 0.88+0.58·s (cold) / 1.04 (locked) | A | S | P1 | — |
| RWR tones (track/lock/launch loops, search ping) | AudioManager | Looped Sounds by mode | A | S | P1 | — |
| Voice callouts via Web Speech (Fox Two/Three, Pitbull, Shoot, Splash, Missile launch, Engine fire, Flameout, Bingo, Fuel low, Altitude, Flight controls, Pull up, Chaff, Flares) | speechSynthesis + some WAVs | Recorded/licensed voice clips (some exist; see ASSET_MIGRATION) | C | M | P1 | Every callout audible with a clip. |
| Synthesized fallbacks (tones, oscillator engine, FM growl) | Web Audio | Pre-rendered WAV/OGG files | C | S | P2 | — |
| Distance-attenuated explosions | playExplosionAt | Positional 3D `Sound` in an Attachment, RollOffMaxDistance 4000 | A | S | P2 | Silent beyond 4 km. |

## 8. Multiplayer & platform

| Feature | Original | Roblox | Cat | Diff | Pri | Acceptance |
|---|---|---|---|---|---|---|
| Team deathmatch (BLUE/RED), score limit 25, time limit 12 min, phases | GameServer | MatchService | A | M | P1 | Match ends at 25 team kills or 12:00 (leader wins, tie = draw). |
| Host-only rules (config, start, rematch) | GameServer | First player in server = host; reassigned on leave | A | S | P1 | Non-host cannot start. |
| Ready-up, side select, callsign, aircraft select in lobby | MultiplayerLobbyScreen | Lobby ScreenGui in Theatre (pre-match) | B | M | P1 | — |
| Friendly fire off (server-enforced) | GameServer | WeaponService/DamageService team checks | A | S | P0 | Teammate cannot be locked or damaged. |
| Kill credit within 10 s window; AI kills count personal only | FlightSession + GameServer | DamageService tracks last damager per victim | A | S | P1 | Terrain death 11 s after last hit gives no killer. |
| Respawn after 5 s with scatter ±3 km, random heading, 250 m/s | FlightSession | PlayerFlightService | A | S | P1 | — |
| Interpolation / adaptive delay / extrapolation | NetworkAircraft | Port | A | M | P1 | Remote jets smooth at 20 Hz with 150 ms jitter. |
| Link quality readout (RTT, stall) | HUD | `Player:GetNetworkPing()` + snapshot age | B | S | P3 | — |
| Server probe/query, saved addresses, LAN IP, port, password, protocol version, headless Pi server, Electron host | GameServer/standalone/main | **Not applicable** → Roblox server list, party codes (ReserveServer + MemoryStore), private servers, friends join | D | M | P2 | Players can create a code and friends can join it. |
| AI replication from host client | FlightSession.publishAI | Server-native AI (better) | B | — | P1 | — |
| Single-player pause freezing the world | FlightSession | Solo reserved server freezes server step loop | B | S | P1 | — |
| Settings + logbook in localStorage | persistence | DataStore (per-user profile) | B | M | P1 | Settings survive rejoin; logbook capped at 200. |
| Desktop packaging (Electron, installers) | electron-builder | Not applicable | D | — | — | — |

## 9. Explicit non-goals (do not add)
No monetisation, no unlocks/progression beyond the original's logbook, no new aircraft/weapons beyond the data set (AIM-260 included only because it is present in the working tree), no new game modes. FFA appears in the protocol (`mode: 'TDM' | 'FFA'`) but the server never implements FFA rules — keep the enum, implement TDM only (documented deviation: none, matches original).
