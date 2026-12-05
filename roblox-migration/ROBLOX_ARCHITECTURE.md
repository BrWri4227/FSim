# FSim → Roblox: Target Architecture

This document maps every FSim system onto a Roblox-native architecture. It is the design reference behind [`ROBLOX_AGENT_PROMPT.md`](ROBLOX_AGENT_PROMPT.md), which is the self-contained build brief.

---

## 1. Guiding decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | **The flight model is a custom Luau port, not Roblox physics.** Aircraft are anchored models moved by `PivotTo`/`BulkMoveTo` from a 13-element RK4 state integrated at a fixed 60 Hz. | The original's feel lives in its RK4 + table aero + FCS + gear spring. Roblox's `VectorForce`/`AlignOrientation` solver would not reproduce it, and anchored parts avoid network-ownership jitter. |
| D2 | **Simulation stays in SI metres in the original NED frame.** Conversion to Roblox space happens only at the render/replication boundary. | Lets every formula, constant and table be ported verbatim and lets the golden reference values be compared directly. |
| D3 | **1 stud = 1 metre** (`Constants.METERS_PER_STUD = 1`). | Aircraft are 15–22 m long; engagements are 1–60 km. A 1:1 scale keeps radar/missile maths readable. Float32 precision at 60 000 studs (~4 mm) is acceptable; see §6 for the floating-origin fallback. |
| D4 | **Player aircraft: client-simulated, server-validated.** The owning client integrates its own jet (zero input latency, exactly like the original) and streams state at 20 Hz; the server sanity-checks it. | Identical to the original's model and the only way to keep 60 Hz responsive flight on Roblox. |
| D5 | **AI, missiles, SAMs, ground targets, damage, scoring and match state are server-authoritative.** | Roblox gives us a real authoritative server, removing the original's "host client simulates AI" and "victim reports its own death" compromises, which were exploitable. Gameplay rules stay identical. |
| D6 | **Guns: shooter-client hit detection, server validation** (range, rate, ammo, aim cone, team, lag-compensated position). | 100 rounds/s per M61 are too many to replicate; the original already credits the shooter. |
| D7 | **Sessions map to Roblox servers.** Single-player missions run in a reserved server containing one player; multiplayer runs in a shared (public or reserved/party-code) server. | Roblox has no "single-player offline" mode; a solo reserved server reproduces it, including true pause. |
| D8 | **HUD is a vector UI built from pooled GuiObjects** (rotated thin Frames as line segments, TextLabels, ImageLabels for circles/arcs), redrawn at 30 Hz like the original. The cockpit glass HUD and MFDs use the same renderer on `SurfaceGui`s. | Roblox has no 2D canvas. A shared "LineCanvas" abstraction keeps the original draw code structure portable. |
| D9 | **Audio is file-only.** Every synthesized sound and every Web-Speech voice callout becomes an uploaded `Sound`. | Roblox has no oscillator or text-to-speech API. |

---

## 2. Place / experience layout

```
Experience "FSim"
├── Place: Hub (start place)      — main menu, mission select, loadout, multiplayer lobby browser, logbook
└── Place: Theatre (flight place) — terrain + airbase; runs one session (solo mission or MP match)
```

Teleport flow: Hub → (single player) `TeleportService:ReserveServer(theatrePlaceId)` → teleport the one player with TeleportData `{mode="solo", scenarioId, aircraftId, loadout, options}`. Hub → (multiplayer) create/join a reserved server by party code (code ↔ access code in `MemoryStoreService` sorted map with TTL) or join the public matchmaking pool. A **one-place fallback** (menus and flight in the same place, solo missions isolated per player) is documented in the roadmap for teams that do not want teleports during development; Studio Play-testing uses that fallback automatically (`RunService:IsStudio()`).

---

## 3. DataModel hierarchy (Theatre place; Hub reuses Shared + UI)

```
ReplicatedStorage
└── FSim
    ├── Shared                       (ModuleScripts used by client AND server)
    │   ├── Constants                G0, DT=1/60, METERS_PER_STUD, protocol version, limits
    │   ├── Types                    (Luau type definitions: AircraftSpec, AircraftState, ControlInputs, …)
    │   ├── Math
    │   │   ├── Vec3                 tuple-free vector helpers on Vector3 (or plain arrays for hot paths)
    │   │   ├── Quat                 [w,x,y,z] quaternion ops: mul, conj, rotateVec, fromEulerZYX, eulerFromQuat, slerp, normalise
    │   │   ├── Frames               NED ⇄ Roblox world, NED quat ⇄ CFrame
    │   │   └── TableLookup          interp1D, interp2D (exact port)
    │   ├── Data                     (JSON-decoded data; never edited by hand)
    │   │   ├── Aircraft             10 specs + identity cards + presets + clearances
    │   │   ├── Weapons              missiles, guns, bombs, LAUNCHER_DATALINK_MISSILES
    │   │   ├── GroundTargets
    │   │   ├── Scenarios
    │   │   └── Environment          time-of-day, weather presets, G-LOC defaults
    │   ├── Physics
    │   │   ├── Atmosphere           ISA + thrust lapse
    │   │   ├── Weather              WeatherState + presets + windNEDAt + turbulence clock
    │   │   ├── AeroCoefficients
    │   │   ├── ControlEffectiveness
    │   │   ├── FlapModel
    │   │   ├── MassProperties
    │   │   ├── FlightKinematics
    │   │   ├── FlightModel          computeDerivative, stepRK4, engine dynamics, derived state
    │   │   ├── FCS                  applyFCSLimits, control shaping, auto-rudder
    │   │   ├── GLOCModel
    │   │   ├── Ballistics           drag k, stepProjectile, solveGunLead
    │   │   └── Terrain              sampleTerrainHeightM, getTerrainHeightAtNED, getAGLM, runway spawn
    │   ├── Sim
    │   │   ├── AircraftSim          state + integrate() + touchdown/friction/fuel (no rendering)
    │   │   ├── DamageModel
    │   │   ├── Radar, RadarDetection, RWR, CMDS, GPWS, TargetingPod, AWACS (pure logic)
    │   │   ├── MissileGuidance, IRSeeker, ActiveRadarSeeker, Warhead, MissileSim
    │   │   ├── GunSim                (round integration + swept hit test)
    │   │   ├── BombSim
    │   │   ├── TargetingComputer     LAR, missile lead, TTI, shoot cue, relative kinematics
    │   │   └── MissionTracker, SortieStats, SpawnRules
    │   └── Net
    │       ├── Protocol             message names, enums, team helpers, match defaults
    │       ├── Validation           port of shared/network/validation.ts + Roblox-specific checks
    │       └── Quantize             rounding helpers for state snapshots
    ├── Remotes                      (Folder of RemoteEvent / UnreliableRemoteEvent / RemoteFunction, see §5)
    └── Assets
        ├── AircraftModels           10 Models (exterior) + 10 LOD Models, PrimaryPart = CG reference
        ├── CockpitModels            9 cockpit interiors (+ placeholder)
        ├── Stores                   missile/bomb/tank meshes by category
        ├── Effects                  afterburner, contrail, explosion, flare, chaff, muzzle flash, rocket trail templates
        └── GroundTargets            SA-10, T-90, frigate, shelter models

ServerScriptService
└── FSimServer
    ├── Bootstrap (Script)           reads TeleportData / server mode, starts services in order
    ├── SessionService               solo vs MP, scenario selection, pause (solo), mission end, teleport back
    ├── PlayerFlightService          spawn/respawn, receive + validate client state, owner tracking, lag-comp history
    ├── EntityService                server registry of all aircraft (players proxies, AI, wingmen), ground targets
    ├── AIService                    AIAircraft sims + AIBrain + behaviours at 60 Hz (server-side flight model)
    ├── WeaponService                MissileSim for every missile, gun-hit validation, bombs, SAM launches, decoys
    ├── DamageService                authoritative DamageState per aircraft, hit application, deaths, kill credit
    ├── MatchService                 port of GameServer match logic: phases, team scores, limits, host role → server
    ├── MissionService               MissionTracker evaluation for solo scenarios
    ├── ReplicationService           20 Hz snapshots of AI/missiles/remote players to clients (UnreliableRemoteEvent)
    └── PersistenceService           DataStore: settings + logbook (session-locked profile)

ServerStorage
└── FSimServerOnly                   (nothing critical; optional bake data, server-side config)

StarterPlayer
├── StarterPlayerScripts
│   └── FSimClient (LocalScript)     bootstrap → ClientController
│       ├── ClientController         flight-phase state machine on the client
│       ├── InputService             keyboard/gamepad/mouse → ControlInputs (edge detection, throttle integration)
│       ├── LocalFlight              owns the player's AircraftSim, 60 Hz accumulator loop, sends state
│       ├── LocalWeapons             gun rounds + local hit detection, launch requests, CMDS dispense requests
│       ├── Avionics                 radar/RWR/HMS/GPWS/TGP/AWACS running on the client for the local player
│       ├── WorldView                renders all aircraft/missiles/effects; interpolation of remote entities
│       ├── CameraController         cockpit / external / padlock / look-back (Scriptable camera)
│       ├── Cockpit                  interior model attach, stick/throttle animation, glass HUD + MFD SurfaceGuis
│       ├── HUD                      ScreenGui vector HUD (LineCanvas)
│       ├── PostFX                   G-effects, bloom, fog, time-of-day lighting
│       ├── AudioController          engine/gun/growl/RWR loops + callout queue
│       └── Menus                    pause, respawn overlay, match end, debrief (hub has the rest)
└── StarterCharacterScripts           (empty; character is hidden/anchored during flight)

StarterGui
└── (built at runtime by client modules; ResetOnSpawn = false on all ScreenGuis)

Lighting       Atmosphere, Sky, BloomEffect, ColorCorrectionEffect(s), SunRaysEffect; settings driven by TimeOfDay
SoundService   SoundGroups: Master, Engine, Weapons, Warnings, Voice, World
Workspace      Terrain (pre-baked), Airbase model, FSimWorld folder (runtime aircraft/missiles/effects), Camera
```

Script types: everything is a ModuleScript except one `Script` (server bootstrap) and one `LocalScript` (client bootstrap). Use `--!strict` on all modules and `--!native` on hot physics modules (FlightModel, AeroCoefficients, TableLookup, MissileSim, Ballistics).

---

## 4. System-by-system mapping

| Original system | Roblox implementation | Runs on | Module(s) | Notes |
|---|---|---|---|---|
| App state machine (`App.ts`) | Hub menu flow + teleport; Theatre `SessionService` | Both | Hub UI, SessionService, ClientController | MAIN_MENU/MISSION_SELECT/LOADOUT/LOBBY in Hub; FLIGHT/DEBRIEF in Theatre. |
| Fixed-step loop (`FlightSession.loop`) | `RunService.PreSimulation` (client) and `RunService.Heartbeat` (server) with a 1/60 accumulator, clamp frame dt to 0.1 | Both | LocalFlight, AIService, WeaponService | Same order of operations as the original `tick()`. |
| RK4 flight model | Exact port | Client (player), server (AI, validation) | Shared/Physics/* | Pre-allocate scratch tables; no per-step allocation. |
| Terrain heightfield | Analytic function ported; visual Terrain pre-baked in Studio from the same function | Both | Shared/Physics/Terrain | Ground contact uses the function, never raycasts → exact parity. |
| Weather / wind / turbulence | Port; weather chosen by scenario/loadout and replicated in session config | Both | Shared/Physics/Weather | Turbulence clock is per-simulation; keep deterministic. |
| Damage model | Port; authoritative on server; client receives its own DamageState updates for flight penalties and HUD | Server (+client mirror) | DamageModel, DamageService | |
| Guns | Client simulates rounds + swept hits; sends `GunHit` claims; server validates & applies | Client + server | GunSim, LocalWeapons, WeaponService | Remote clients see tracer visuals via replicated "firing" flag. |
| Missiles | Server `MissileSim` for all missiles; client requests launch; clients render replicated missiles; launching client also shows an immediately-spawned predicted visual | Server | MissileSim, WeaponService, WorldView | Seekers need target state, decoys and the launcher's STT track, all available on the server. |
| Countermeasures | Client presses → `Dispense` request; server validates cooldown/stock and spawns decoys in its MissileSim world; replicates for visuals | Server | CMDS, WeaponService | Keeps flare/chaff seduction server-side with the missile. |
| Radar / RWR / HMS / GPWS / TGP / AWACS | Port as client-side avionics for the local player using replicated contacts; server keeps a mirror of each player's radar mode + STT id (needed for AIM-120 datalink and remote RWR) | Client (+ server mirror) | Avionics/* | RWR needs every hostile's radar mode/STT id — replicated in snapshots. |
| AI + wingmen + SAMs | Server-side `AIAircraft` with the same flight model and brains | Server | AIService | In MP, hostile AI target the nearest opposing player instead of "the local player" (see parity matrix). |
| Mission tracker | Server | Server | MissionService | |
| Match server (`GameServer.ts`) | `MatchService` | Server | MatchService | Host role kept only for lobby rules (first player to join); Roblox server is the authority. |
| Remote interpolation | Port of snapshot buffer + adaptive delay + slerp | Client | WorldView | Use `os.clock()` timestamps. |
| HUD canvas | `LineCanvas` vector renderer on ScreenGui | Client | HUD/* | Throttle full repaint to 30 Hz; recycle GuiObjects. |
| Glass HUD / MFD | `SurfaceGui` on cockpit parts using the same LineCanvas | Client | Cockpit/* | `SurfaceGui.LightInfluence = 0`, `AlwaysOnTop` false. |
| Post FX | `ColorCorrectionEffect` (greyout), full-screen vignette ImageLabel (blackout), red tint layer (redout), `BloomEffect` | Client | PostFX | |
| Audio | `Sound` objects + `PlaybackSpeed` + `Volume` tweening | Client | AudioController | Voice callouts are uploaded clips. |
| Persistence | `DataStoreService` (`UpdateAsync`, session lock) | Server | PersistenceService | Settings + logbook ≤ 200 entries. |
| Server browser / IP join / password / headless Pi server | Roblox matchmaking + party codes + private servers | Hub | LobbyService (Hub) | Original transport is replaced (category D). |

---

## 5. Networking contract

All remotes live in `ReplicatedStorage.FSim.Remotes`. Payloads are plain tables of numbers/strings/booleans (no Instances). Every inbound remote is validated on the server with the rules in §5.3 before use.

### 5.1 Client → Server

| Remote | Type | Payload | Rate / rules |
|---|---|---|---|
| `ClientState` | UnreliableRemoteEvent | `{seq, t, pos={n,e,d}, vel={n,e,d}, quat={w,x,y,z}, throttle, gearDown, flaps, speedBrake, radarMode, sttTargetId?, datalinkTrackId?, firingGun, ejected}` (`datalinkTrackId` = radar `getSttTargetId()`, i.e. STT target or first track; for remote RWR a human counts as "tracking" someone only when `radarMode == STT and sttTargetId == them`, exactly as the original) | 20 Hz (+ immediate on eject/radar-mode change). Quantised: pos/vel 2 dp, quat 5 dp. |
| `RequestLaunch` | RemoteEvent | `{weaponId, hardpointId, targetId?}` | Server checks store present + rounds + datalink lock rule + 0.25 s min spacing. |
| `GunHits` | RemoteEvent | `{shots=[{targetId, zone, roundIndex, tClient}]}` batched every 0.1 s | Server validates (§5.3). |
| `Dispense` | RemoteEvent | `{kind="FLARE"|"CHAFF"}` | Server enforces 0.5 s / 0.25 s cooldown and stock. |
| `GroundImpact` | RemoteEvent | `{sinkMS, gearDown, posNED}` | Server recomputes from its own state; used for crash/gear collapse. |
| `Eject` | RemoteEvent | `{voluntary=true}` | |
| `RadarState` | (inside ClientState) | | Server mirrors for datalink + remote RWR. |
| `WingmanCommand` | RemoteEvent | `{cmd="ENGAGE"|"COVER"|"RTB"|"REJOIN"}` | Solo only. |
| `TgpCommand` | RemoteEvent | `{op="TOGGLE"|"LOCK"|"UNLOCK"}` | Server needs designation for LGBs (if enabled). |
| `PauseRequest` | RemoteEvent | `{paused}` | Solo only; server freezes its step loop. |
| `LobbyAction` | RemoteEvent | `{op="READY"|"SET_TEAM"|"SET_AIRCRAFT"|"SET_CALLSIGN"|"SET_CONFIG"|"START"|"REMATCH"|"LEAVE", value?}` | Host-only ops checked against `MatchService.hostUserId`. |
| `AbortMission` | RemoteEvent | `{}` | Ends sortie → debrief. |

### 5.2 Server → Client

| Remote | Type | Payload | Rate |
|---|---|---|---|
| `WorldSnapshot` | UnreliableRemoteEvent | `{t, aircraft=[{id, kind="PLAYER"|"AI", aircraftId, team, label, pos, vel, quat, throttle, radarMode, sttTargetId, ejected, destroyed}], missiles=[{id, weaponId, shooterId, targetId, pos, vel, mode}], decoys=[{id, kind, pos, vel, heat|rcs, age}]}` | 20 Hz; relevance filter: drop entities > 150 km from the receiving player. Keep each packet < 900 bytes by splitting into multiple calls if needed (UnreliableRemoteEvent payload limit ~1 KB — verify). |
| `DamageUpdate` | RemoteEvent | `{zones={…}, onFire, engineFailed, structuralFailure}` | On change, to owner only. |
| `HitFeedback` | RemoteEvent | `{dealt=true|false, weapon, zone, severity}` | On event (drives hit marker / hit flash / sounds). |
| `KillFeed` | RemoteEvent | `{killerId?, killerName?, victimId, victimName, ownKill, ownDeath}` | On event, broadcast. |
| `Scoreboard` | RemoteEvent | `{rows=[{userId, name, aircraft, kills, deaths, team}]}` | On change. |
| `MatchState` | RemoteEvent | `{phase, startedAt, teamScores={BLUE,RED}, winner?, config={mode, scoreLimit, timeLimitSec, scenarioId}}` | On change. |
| `LaunchResult` | RemoteEvent | `{ok, reason?="NO_LOCK"|"EMPTY"|"COOLDOWN", missileId?}` | Reply to RequestLaunch (drives "NO LOCK" advisory). |
| `MissionEvent` | RemoteEvent | `{type="OBJECTIVE"|"END", outcome?, result?}` | |
| `Respawn` | RemoteEvent | `{pos, vel, quat, delaySec}` | MP. |
| `SessionConfig` | RemoteEvent | `{scenarioId, timeOfDay, weather, mode}` | On join. |
| `ServerCorrection` | RemoteEvent | `{pos, vel, quat, reason}` | When validation rejects client state (teleport / speed hack). |

### 5.3 Validation rules (server)
- State: finite numbers; |pos| within world bounds (±150 000 m N/E, altitude −10…30 000 m); speed ≤ 1 100 m/s; per-update position delta ≤ (speed_prev + speed_new)/2 · Δt · 1.5 + 50 m; acceleration ≤ 25 g; quaternion length 1 ± 0.05; reject or correct (`ServerCorrection`) on violation; strike counter → kick at repeated violations.
- Gun hit: weapon has a gun, ammo budget (server counts `firingGun` time × RPM / 60), range from shooter to target's **lag-compensated** position (server history buffer, rewind by the shooter's measured one-way latency + interpolation delay, clamp 0–400 ms) ≤ 4 000 + 500 m, target within 15° of the shooter's nose, not same team, target alive, ≤ RPM/60 hits per second; severity is fixed server-side (0.22) — clients never send severity.
- Launch: store present and loaded, nation-agnostic (original allows any missile on any airframe), AIM-120/AIM-260 need the server-mirrored STT target to exist and be a live hostile.
- Lobby ops: host-only checks, config bounds (score 1…500, time 0…7200 s, scenario id known).
- Rate limits: per-remote token buckets (e.g. ClientState 30/s, GunHits 15/s, Dispense 10/s, others 5/s).

### 5.4 Interpolation and latency
Remote aircraft (other players and AI) on each client use the original's snapshot buffer (24 snapshots), adaptive render delay `clamp(meanGap + 2·MAD, 100, 400)` ms (default 120 ms until 4 gaps measured), linear position/velocity lerp, quaternion slerp, extrapolation ≤ 400 ms. The local player's own jet is never interpolated. Server-side lag compensation keeps a 1 s ring buffer of each player's validated states for gun-hit rewinds and for missile seekers (missiles use the *latest* state, as the original's shooter-side simulation effectively did).

---

## 6. Coordinates, scale and precision

- Conversion (sim NED metres → Roblox studs): `world = Vector3.new(E, −D, −N) * (1 / METERS_PER_STUD)` — identical to the original Three.js mapping (x = East, y = Up, z = South). Roblox's default camera looks down −Z, so "north" is −Z exactly as in Three.js.
- Orientation: build a `CFrame` from the NED quaternion by rotating the body basis vectors: `fwd = R(q)·(1,0,0)`, `right = R(q)·(0,1,0)`, `down = R(q)·(0,0,1)`; convert each with `(E, −D, −N)`; then `CFrame.fromMatrix(pos, rightRbx, upRbx = −downRbx, backRbx = −fwdRbx)`. Models are authored nose toward −Z (Roblox LookVector), so no extra bias is needed.
- Terrain: Roblox `Terrain` voxels are 4 studs; bake the analytic heightfield into Terrain over the playable region (recommend ±60 km around the airbase, 8-stud sampling, materials by elevation/slope band) once in Studio and save it in the place. Outside the baked region render a low-detail sea/ground skirt. Gameplay collision uses the analytic function everywhere, so there are no invisible-wall differences.
- Precision: at |coord| ≤ 65 536 studs float32 resolution is ≤ 7.8 mm. If cockpit jitter is visible far from the origin, enable the documented **floating origin** option: keep a `WorldOrigin` (NED) on each client, render everything relative to it, and re-centre when the camera is > 20 km away (shift is a client-only render concern; the sim is unaffected because it is in doubles).
- Render distance: aircraft beyond Roblox's visible distance are represented by HUD markers (the original already draws markers to 120 km). LOD model swap at 5 km; hide meshes beyond 120 km (original constants).

---

## 7. Client frame order (Theatre place)

`RunService:BindToRenderStep("FSimInput", Enum.RenderPriority.Input.Value, …)` polls input. In `RunService.PreSimulation` (or `Stepped` fallback) the client accumulator runs `LocalFlight.tick(1/60)` (identical order to the original `tick`, minus server-owned parts). `BindToRenderStep("FSimCamera", Camera.Value + 1)` updates the camera after sim; then mesh sync (`workspace:BulkMoveTo` for all moved parts in one call), HUD (30 Hz), cockpit SurfaceGuis (30 Hz), PostFX, audio.

Server: `RunService.Heartbeat` accumulator at 60 Hz runs AI → missiles/decoys/bombs → SAMs → damage resolution → mission/match evaluation; replication at 20 Hz.

---

## 8. State ownership summary

| State | Owner | Mirror |
|---|---|---|
| Local player's 13-state, controls, fuel, flaps/gear, engine | Owning client | Server (validated copy + history) |
| Damage zones, structural failure, eject/death, respawn | Server | Owning client (penalties, HUD), all clients (destroyed flag) |
| Store inventory (missiles remaining), gun ammo, CMDS stock | Server | Owning client (HUD, optimistic) |
| Missiles, decoys, bombs | Server | All clients (visual) |
| AI aircraft | Server | All clients (interpolated) |
| Radar tracks / RWR / LAR (for local display) | Owning client | Server mirrors radar mode + STT id only |
| Match / mission state, scores | Server | All clients |
| Settings, logbook | DataStore via server | Hub/Theatre UI |

---

## 9. Studio workflow

Recommended: **Rojo 7 + Wally (optional) + selene/stylua + Git**, with `default.project.json` mapping `src/shared → ReplicatedStorage.FSim.Shared`, `src/server → ServerScriptService.FSimServer`, `src/client → StarterPlayer.StarterPlayerScripts.FSimClient`, `assets/*.rbxm → ReplicatedStorage.FSim.Assets`, `data/*.json → ReplicatedStorage.FSim.Shared.Data` (Rojo maps `.json` to ModuleScripts returning the decoded table). Terrain, lighting and uploaded asset IDs live in the place file.

Alternative without Rojo: create the hierarchy manually in Studio, paste each ModuleScript, paste each JSON file into a ModuleScript as `return game:GetService("HttpService"):JSONDecode([==[ … ]==])`, and keep a text export of every script in version control by hand.

Testing: a `Shared/Tests` folder with plain Luau test modules (or TestEZ / Jest-Lua via Rojo) runnable from the command bar or a `Script` in Studio; golden values from `data/reference_values.json` are the oracle.
