# FSim — Repository Analysis

Analysis of the FSim repository (branch `main`, commit `2dc74ec`, plus the uncommitted AIM-260 work-in-progress present in the working tree on 2026-10-19). Every statement below was established by reading the implementation; file references are relative to the repository root. Where a behaviour was confirmed by *running* the original code, it says so — those runs live in [`data/reference_values.json`](data/reference_values.json).

Legend: **[V]** verified in code or by execution · **[I]** inferred · **[WIP]** present but incomplete/uncommitted.

---

## 1. What the game is

**FSim is a desktop (Electron + Three.js + TypeScript) arcade-leaning combat flight simulator: modern US vs Russian jet fighters, beyond-visual-range and within-visual-range air combat, a light air-to-ground layer, AI opponents and wingmen, and LAN/internet team multiplayer.** [V]

| Question | Answer (from code) |
|---|---|
| Genre | First-person / chase-cam combat flight sim; "arcade-fast" handling over a 6-DOF rigid-body model with table-driven aerodynamics. |
| Core loop | Pick scenario → pick aircraft + loadout preset → fly → detect with radar → lock (STT) → shoot (missile or gun) → defend (beam/notch + chaff vs radar missiles, break turn + flares vs IR missiles) → kill / die → debrief (single-player) or respawn (multiplayer). |
| What the player does | Flies the jet (pitch/roll/yaw/throttle), manages radar (air/ground, select, lock, unlock), selects and fires weapons, dispenses flares/chaff, commands wingmen, manages G (optional G-LOC), takes off/lands in the training scenario. |
| Success / failure | Single-player: scenario objectives (destroy N bandits / ground targets, take off + land) with win/lose conditions (killed, ejected, time limit). Multiplayer: team deathmatch to a score limit (default 25) or time limit (default 12 min), server-authoritative. |
| Distinctive features | Real-ish missile modelling (augmented proportional navigation, datalink midcourse, ARH "pitbull", Doppler notch, seeker SNR, flare/chaff seduction that *latches*), physiological G-LOC, per-aircraft aero tables, carefree FCS with post-stall/thrust-vectoring cobra capability, drag-aware gun funnel, LAR/DLZ cues, detailed procedural cockpits with glass HUD + MFDs. |
| Intended experience | "Friends session" dogfighting with credible BVR → merge flow; quick-to-learn keyboard flying with depth (energy, aspect, notching). See `PRODUCT_FEATURE_AUDIT.md` for the design intent (documentation, not code). |
| Technical dependencies | `three@0.165`, `ws@8` (server), Electron 42, electron-vite, Vitest. No physics engine, no external 3D/texture assets; all geometry procedural; audio = 29 WAVs synthesized by `scripts/generate-sounds.cjs` + Web Audio synthesis + Web Speech API. |

---

## 2. Repository structure and entry points

```
src/main/index.ts            Electron main: BrowserWindow, IPC (start/stop LAN host, LAN IP, audio URLs), embeds GameServer
src/preload/index.ts         window.fsim bridge (version, multiplayer.startHost/stopHost/getLanIp)
src/server/GameServer.ts     WebSocket relay/match server (shared by Electron host and headless server)
src/server/standalone.ts     Headless server CLI (--port, --max-peers, --name, FSIM_PASSWORD …)
src/shared/network/*         Wire protocol types, quantisation, validation (server + client)
src/renderer/                The game (runs in the Electron renderer)
  main.ts → App.ts           App state machine: MAIN_MENU → MISSION_SELECT → LOADOUT → FLIGHT → DEBRIEF; LOBBY for MP
  FlightSession.ts           Owns one sortie: scene, camera, input, player, entities, HUD, audio, fixed-step loop, MP sync
  physics/                   ISA atmosphere, aero coefficients, RK4 6-DOF, flaps, mass properties, G-LOC, ballistics, weather, turbulence
  entities/                  Aircraft (base), PlayerAircraft, NetworkAircraft (remote), GroundTarget, EntityManager
  ai/                        AIAircraft, AIBrain, 8 behaviours
  weapons/                   MissileSystem, MissileGuidance (APN), IRSeeker, ActiveRadarSeeker, Warhead, GunSystem, GunRound, BombSystem, RemoteMissileVisual
  avionics/                  Radar, RadarDetection, RWR, CMDS, HMS, GPWS, FCS, TargetingPod, AWACS
  camera/                    CameraManager, CockpitCamera, ExternalCamera, layers
  cockpit/                   CockpitController, FA18Cockpit (hand-built), GlassHUD, MFDRenderer + 5 MFD pages, placeholder cockpits
  aircraftmodels/            Per-type procedural exterior + cockpit builders (MeshTools loft/prism helpers)
  scene/                     SceneManager, Terrain (analytic heightfield), Sky (shader), Scenery (runway/lights/buildings), WeatherVisuals, TimeOfDay, effects (thruster, contrail, explosion, flare, chaff), PlaceholderMeshes
  postfx/                    Bloom + G-effect shader pass
  ui/                        HUD (canvas 2D), HUDElements/*, menus (MainMenu, MissionSelect, Loadout, MultiplayerLobby, Pause, Respawn, MatchEnd, Debrief)
  audio/AudioManager.ts      Web Audio: file playback + synthesis fallback + speech synthesis callouts
  persistence/               localStorage settings + logbook
  mission/                   Scenarios, ScenarioSpawner, MissionTracker, SortieStats, spawn rules
  network/                   MultiplayerClient, probe, interpolation delay
  input/                     InputManager (keyboard + gamepad), ControlMapping, GamepadManager, controlsReference
  debug/                     F12 debug overlay (spawn enemies, toggles, telemetry), 3D debug visuals
  data/                      Aircraft specs (10), hardpoints, presets, weapons, ground targets, identity cards
scripts/generate-sounds.cjs  Offline WAV synthesizer
scripts/deploy-pi.sh, docs/dedicated-server.md   Headless server deployment (Raspberry Pi / systemd)
```

Essential to gameplay: everything under `src/renderer` except `debug/`; `src/shared` and `src/server` for multiplayer. Non-essential: `out/`, `dist-*`, `release/`, `.cursor`, `.vscode`, audits, `scripts/deploy-pi.sh`.

**Initialisation sequence** [V]: `main.ts` → `new App().start()` → `MainMenuScreen`. Launch → `FlightSession` constructor: `applyWeatherPreset` → `SceneManager` (renderer, camera FOV 75°, near 0.5, far 200 000, sun/ambient/hemisphere lights, Terrain, Sky, Scenery, WeatherVisuals, time-of-day) → `CameraManager` → `InputManager` → `AudioManager.loadSounds('sounds/')` → `PlayerAircraft` → shader warm-up → `EntityManager` → `PostFXManager` → flare/chaff effects → `CockpitController` → `HUD` → debug → AWACS callout hook → `applyPlayerSpawn`. `start()` → `initMultiplayer()` (await; MP failure returns to lobby with a message) → peer spawn offset → `spawnScenario` (AI suppressed on non-host MP clients) → `MissionTracker` → `loop()`.

---

## 3. Game loop and timing [V]

`FlightSession.loop` runs on `requestAnimationFrame`:
1. Poll gamepad; handle frame actions (camera toggle, pause) even while paused.
2. If single-player paused: reset accumulator, render the frozen frame, return. (Multiplayer pause does **not** pause the sim.)
3. `dt = min((now − last)/1000, 0.1)`; accumulator += dt; while accumulator ≥ 1/60: `tick(1/60)`.
4. `render()` once per frame.

`tick(dt)` order (fixed 60 Hz): read controls → wingman commands → look-back/padlock → step shared explosion particle pool once → `player.update` (G-LOC, eject, physics, guns, missiles, bombs, TGP, CMDS, gear/flaps/speed-brake toggles, radar, RWR, HMS, GPWS) → `syncMultiplayer` → `entityManager.update` (AI brains/physics/weapons, wingmen, ground targets, SAMs) → AWACS → inbound-missile RWR threats + stats → audio → SHOOT cue edge → sortie telemetry/takeoff/landing → mission end evaluation.

`render()`: camera update (cockpit/external/padlock), HMS head direction, mesh sync (player + entities, LOD), cockpit glass HUD + MFDs, flare/chaff visuals, sky/terrain/water follow camera, sun shadow follow, G-effect post-process, canvas HUD (throttled to ~30 Hz), debug overlay.

---

## 4. Coordinate systems and units [V]

- **Simulation frame: NED** (North-East-Down), metres, SI throughout. Altitude MSL = `−positionNED[2]`. Origin = runway centre (runway runs north–south, 5 km long, 60 m wide, elevation 50 m).
- **Body frame**: +x forward (nose), +y right wing, +z down. Hardpoint, gun muzzle and pilot eye positions are body-frame metres relative to the CG reference.
- **Attitude**: quaternion `[w, x, y, z]` rotating body → NED. Euler extraction ZYX: yaw = atan2(2(wz+xy), 1−2(y²+z²)), pitch = asin(2(wy−zx)), roll = atan2(2(wx+yz), 1−2(x²+y²)); heading = (yaw+360) mod 360.
- **State vector** (13): `[pN,pE,pD, vN,vE,vD, qw,qx,qy,qz, p,q,r]` (p,q,r = body angular rates rad/s).
- **Render frame (Three.js)**: x = East, y = Up, z = South: `three = (E, −D, −N)`. Quaternion conversion: `q_three = qM · q_ned · qM⁻¹` with `qM = (x=0.5, y=0.5, z=−0.5, w=0.5)`; meshes authored nose-along +X get an extra +90° yaw bias.
- **Gravity** 9.80665 m/s² along +D. **Physics timestep** fixed 1/60 s, RK4 for aircraft, semi-implicit Euler for missiles, bombs, gun rounds and decoys.
- Display units: knots (×1.94384), feet (×3.28084), NM (/1852). Altitude tape shows radar altitude (prefix R) below 5000 ft AGL, baro (B) above.

---

## 5. Flight model [V]

Files: `physics/FlightModel.ts`, `AeroCoefficients.ts`, `ControlEffectiveness.ts`, `Atmosphere.ts`, `FlightKinematics.ts`, `MassProperties.ts`, `FlapModel.ts`, `avionics/FCS.ts`, `entities/Aircraft.ts`.

### 5.1 Per-tick pipeline (`Aircraft.integrate`)
1. `penalties = computeFlightPenalties(damage)`; `storeDrag = Σ dragPenalty of stores with rounds > 0`; `mass = empty + fuel + Σ store mass`.
2. Extra drag: gear down +0.05 CD, speed brake +0.12 CD, asymmetric wing damage drag.
3. Flap increments (`computeFlapAero`), with blow-back above placard.
4. `applyFCSLimits` (carefree AoA/G limiter) → `shapeFlightControls` (first-order lag + rate limit; binary keyboard inputs use τ = 0.008 s).
5. Ground clearance from gear state; `minAlt = terrainElev(pos) + clearance`.
6. Mass properties (CG shift, inertia scaled by mass ratio + parallel axis).
7. Engine dynamics (spool lag, AB light-off hold) → commanded thrust.
8. `stepRK4` (4 derivative evaluations) → quaternion renormalise → ground clamp → ground attitude backstop (pitch clamped −6°…+20° within 0.6 m of ground) → turbulence kick on angular rates.
9. Derived state (α, β, Mach, IAS, G, Euler, VVI), heading rate.
10. Touchdown event (sink rate captured before clamp) → gear collapse / belly damage.
11. Ground friction (rolling μ 0.025, braking +0.35, lateral 0.85; belly 0.45/0.65).
12. Fuel burn = sfc × actual thrust × dt × fuel-leak multiplier; fuel 0 → engine failed.

### 5.2 Derivative (`computeDerivativeInto`) — key formulas
- Wind-relative velocity; α = atan2(w, max(u,0.1)), β = asin(v/V).
- Surface deflections: pitch 28°, roll 27°, yaw 24° max; `elevator = −pitchCmd·28°·pitchAuthority`; roll/yaw likewise.
- Beta stabilisation: `stabilityAssist = (1 − clamp(max|roll|,|yaw|)/0.55)) · (1 − clamp(|bank|/25°))`; roll −= 0.05·β·assist, yaw −= 0.26·β·assist.
- Coefficients: CL, CD, Cm from 2-D (α × Mach) bilinear tables (α −10…30°, Mach 0…2.0); post-stall blend beyond table edge toward flat plate (CL = 0.95 sin 2α, CD = 0.10 + 1.90 sin²α, Cm = −0.45·sign) with smoothstep over (|α|−edge)/(90−edge).
- Lateral/damping: CY = CYβ·β; Cl = Clβ·β + 1.4·Clp·p̂ − 0.05·r̂; Cn = 1.3·Cnβ·β + 1.6·Cnr·r̂ − 0.03·p̂; Cm += Cmq·q̂ (p̂ = p·b/2V, q̂ = q·c/2V, r̂ = r·b/2V, V ≥ 1).
- Control deltas from Mach-scheduled 1-D tables: dCL = CLδe·δe, dCm = CMδe·δe, dCl = CLδa·δa, dCn = CNδr·δr.
- Forces (body): Fx = (−CD cosα + CL sinα)qS + T; Fy = CY qS; Fz = (−CD sinα − CL cosα)qS; gravity rotated into body.
- Moments: L = Cl qSb, M = Cm qSc + CG trim term (`m·g·(cg_z cosα − cg_x sinα)·c·0.015·clamp(q/3000)`), N = Cn qSb.
- **Gear ground reaction** (within 0.6 m of ground): weight-on-wheels `wow = clamp(1 − lift/(0.9 m g))`; M += wow(−6·Iyy·pitchErr − 5·Iyy·q), L += wow(−6·Ixx·roll − 5·Ixx·p), N += −2.5·wow·Izz·r.
- **Low-speed pitch assist** (carefree FBW): envelope = clamp(1 − q/11000)·clamp((|cmd|−0.55)/0.35)·(1 − 0.85 wow); M += (−δe/δmax)·2.4·Iyy·env.
- **Thrust vectoring** (F-22 pitch-only, Su-35/Su-57 3-D): auth = clamp(1 − q/8000), arm = 1.6·MAC, max 17°; M += −sin(pitchDefl)·T·arm·auth·0.55; N += sin(yawDefl)·T·arm·auth·0.4.
- Euler rigid-body equations with Ixz coupling; quaternion kinematics dq = ½ q ⊗ (0,p,q,r).
- Thrust: `T = engineThrust · thrustLapse(ρ) · thrustMultiplier`, lapse = max(0.06, (ρ/1.225)^0.78); 0 when fuel empty.
- Turbulence: deterministic sum of 3 sines per axis (clock advanced per step), amplitude by level (0 / 0.05 / 0.15 / 0.35 rad/s) × dt × 4, airborne only.

### 5.3 Engine [V]
Commanded thrust: two linear segments — idle→dry over throttle 0…abMin (0.75 for all aircraft), dry→wet over abMin…1. Spool first-order τ = `spoolTimeSec` (3–4.2 s). Leaving AB triggers a 0.35 s light-off hold that decays from the AB-entry thrust. Initial engine state = idle thrust. Throttle input: keyboard Shift/Ctrl ±0.25 /s; initial throttle 0.3.

### 5.4 FCS — "carefree handling" [V]
- AoA ceiling scheduled on speed: `lowSpeedFrac = clamp((250 − IAS)/160)`, ceiling = lerp(maxAoA, min(72, maxAoA·2.3), lowSpeedFrac). Within 6° of ceiling and increasing: pitch × clamp(margin/6, 0.15, 1). Beyond ceiling+15°: × 0.05.
- G limiter: within 2.5 G of maxG+ and pulling: × clamp(margin/2.5, 0.1, 1); within 2 G of maxG− and pushing: likewise.
- Lateral trim past placard AoA: roll, yaw × (1 − 0.35·clamp((α/maxAoA − 0.85)/0.5)).
- Auto-rudder (player, optional, default ON): yaw += clamp(0.04·β°) faded out by manual yaw (full override at |yaw| ≥ 0.3).
- Control shaping: analog τ pitch 0.05, roll 0.035, yaw 0.04 (×(1+0.15·α/maxAoA)), rate caps 9/12/10 per s; binary inputs τ 0.008 s, cap 50/s.

### 5.5 Flaps, gear, brakes, landing [V]
- Flaps 0/1/2: ΔCL 0/0.40/0.85, ΔCD 0/0.018/0.065, ΔCm 0/−0.006/−0.014; placard 250 kt (TO) / 210 kt (LDG); effectiveness = clamp(1 − overspeed/260, 0.1, 1).
- Gear: animated 3 s; clearance per aircraft (≈1.55 m down, 0.35–0.55 m up).
- Touchdown: gear down & sink > 5 m/s → gear collapse, fuselage +min(0.6, (sink−5)·0.15+0.2), sink > 9 → structural failure. Belly & sink > 3 → fuselage +0.5, > 6 → destroyed.
- "Landed safely" = on ground, gear intact, IAS < 60 kt, last touchdown sink < 5 m/s, within |N| < 2600 m, |E| < 130 m.

### 5.6 Measured handling [V, executed]
Roll rate ≈ 170–200 °/s; peak G from full aft stick at 250 m/s/5000 m ≈ 5–7.8 G within 4 s (F-22/Su-57 highest); level max-AB acceleration from 250 m/s reaches ≈ 312–347 m/s in 30 s; neutral-stick runway roll lifts off at ≈ 18–28 s. Full tables in Appendix B of the agent prompt.

---

## 6. Physiology — G-LOC [V]
`physics/GLOCModel.ts`. Optional (default OFF in settings). Tolerance = 4.0 base + 1.0 suit + 3.5 × AGSM effect; AGSM strain ramps 2→6 G with τ 0.6 s up / 0.4 s down; fatigue builds `strain^1.5/35` per s, recovers `(1−strain)/22` per s, penalty 55 %. Oxygen debt += min(G−tol, 4)·dt when over tolerance, else −= (tol−G+1)·0.35·dt, capped at 18. Symptoms: greyout smoothstep(2,8), blackout smoothstep(5,9), G-LOC at debt ≥ 13 → 9 s absolute incapacitation (stick neutral, no trigger/eject) then 6 s recovery (authority 0.2→1). Redout from negative G (2→5 G). Drives post-process vignette/desaturation/red wash and HUD G-meter colour + reserve bar.

---

## 7. Weapons [V]

### 7.1 Missiles (`weapons/MissileSystem.ts`, `MissileGuidance.ts`, seekers, `Warhead.ts`)
- Catalogue: AIM-9X, AIM-120B, AIM-260 **[WIP, uncommitted]**, R-73, R-77, AGM-65 (+ alias aim9m→aim9x).
- Launch: initial velocity = shooter velocity + 120 m/s along nose; position = CG + hardpoint offset; seeds LOS; IR starts `IR_TRACK`, others `INERTIAL`. AIM-120/AIM-260 require a radar STT target (else trigger refused, "NO LOCK" for 1.6 s). Target choice otherwise: STT target → HMS lock (never set in practice) → nearest hostile. AGM-65: nearest ground target within 30° cone and 12 km.
- Motion: thrust accel = maxThrust/mass during burn; drag = ½ρCdAV²/m; gravity; guidance accel; Euler integration. `maxSpeedMach` is **not** enforced in flight (measured peaks ≈ 1900–2050 m/s).
- Guidance: augmented PN `a = N·max(Vc,50)·λ̇ + (N/2)·a_t⊥`; ARH aims at a predicted intercept point (lead horizon ≤ 3 s ACTIVE, ≤ 10 s otherwise, target accel capped 90 m/s²); loft below `min(14000, 2500 + 0.12·range)` with −12 m/s² vertical bias, terminal dive +8 m/s² when > 800 m above target; clamp to maxG·g. Coast = plain PN toward last-known position.
- State machine: AIM-120/260: INERTIAL ↔ DATALINK (launcher STT track available) → ACTIVE inside `terminalActivationRangeM` → seeker check (cone FOV, 40 km cap, Doppler notch |target radial| < 50 m/s, SNR ≥ threshold) → on failure COAST; re-enters ACTIVE next tick while inside terminal range (oscillation; measured). R-77/other ARH: guides on true target position whenever outside terminal range (no lock needed). IR: gimbal check after 0.8 s; leaving gimbal → COAST permanently.
- Decoys: flares — best flare by heat/dist² inside gimbal cone, roll with probability min(1, 4dt) per tick, seduced if flare heat ≥ 1.5 × aspect-dependent target heat and random < (1 − flareRejection) → commit 1.8 s to the flare (moving with it). Chaff — ACTIVE ARH only, nearest cloud with RCS > 2 m², P = min(1, 3.2dt)·max(0.25, 1 − |targetRadial|/250)·(1 − ECCM) → commit 2.5 s.
- Fuse: swept closest-approach over the tick ≤ `proxFuseRadiusM`; lethality 1 within lethal radius, linear to 0 at 3× radius; applies only if lethality > 0.3; severity = lethality² × 1.15 to an approach-derived zone; if lethality > 0.7, 0.15·lethality to 4 secondary zones. Missile explodes on fuse regardless.
- Ground interaction after 0.6 s arming: proximity to any ground target within max(prox, 0.6·lethal) → damage `4·lethal·max(0.3, lethality)`; terrain impact → splash damage to ground targets within lethal radius; battery expiry → explode.
- Heat signature: base × (1 + 3·max(0, −aspect)) × (0.5 + 0.5·throttle), with `aspect = dot(unit(target − missile), targetForward)`. As executed this gives ×4 for a **head-on** geometry and ×1 tail-on — the opposite of the code comment (see UNKNOWN_AND_MANUAL_TASKS #15).
- RCS: 8-point table by aspect from the target's nose (rounded to 45°).

### 7.2 Guns (`GunSystem.ts`, `GunRound.ts`, `physics/Ballistics.ts`)
M61A1 (6000 rpm, 511 rds, 1030 m/s) / GSh-30-1 (1800 rpm, 150 rds, 860 m/s). Rounds spawn at the muzzle with aircraft velocity + muzzle velocity along the nose; quadratic drag (ρ = 1.1) + gravity; life 5 s or below sea level. Hit: swept segment vs 5 m sphere around each enemy; zone from offset (below → ENGINE, lateral > 2 → random wing, ahead > 3 → COCKPIT, behind → TAIL, else FUSELAGE); severity 0.22 per round; first hit only. Muzzle flash 40 ms.

### 7.3 Bombs (`BombSystem.ts`) [V, partially reachable]
Mk-82 and GBU-12 (laser-guided toward designation). Drop from the fire button when a bomb store is selected. **No UI loads bombs** (loadout dropdown lists only AIM-9X/AIM-120B/AIM-260/R-73/R-77; presets are air-to-air). Reachable only via the debug helper `loadAirToGroundStores` (adds AGM-65 ×2 and Mk-82 ×4). Note ground impact for bombs uses sea level (z ≥ −0.5), not terrain.

### 7.4 Damage model (`systems/DamageModel.ts`) [V]
Six zones 0..1: ENGINE, WING_LEFT, WING_RIGHT, FUSELAGE, TAIL, COCKPIT. Engine > 0.65 → fire, > 0.85 → engine failed. Fuselage > 0.88 or cockpit > 0.80 → structural failure. Destroyed if any of engine/fuselage/cockpit ≥ 1, or engine > 0.9 & fuselage > 0.6, or both wings ≥ 1. Penalties: roll authority 1 − 0.65(wl+wr), pitch 1 − 0.75 tail − 0.25 fuselage, thrust 1 − 0.85 engine (0 if failed), asymmetric drag 0.06|wl−wr|, fuel leak 1 + 6·engine when engine > 0.3. Player: structural failure or cockpit ≥ 1 → forced eject.

---

## 8. Avionics [V]
- **Radar** (`avionics/Radar.ts`): modes RWS → auto TWS on first contact, STT (lock), GMTI (ground); toggled air⇄ground with R. Scan ±60° az at 60°/s, 4 bars (+6, +2, −2, −6°), beam ±3° az / ±4° el. Detection range = radar equation (USA Pt 12 kW, RUS 10 kW, G 2000, 10 GHz, Pmin 1e-15, L 6) vs head-on RCS (e.g. 65 km vs 5 m², 20 km vs F-22). Max 8 tracks, confidence decays 0.1/s, dropped < 0.05; range mode 120 NM. STT tracks one target every tick regardless of beam; lost target → TWS. `getSttTargetId()` returns first track when not in STT (used by AI and missile target fallback).
- **RWR**: passive — only emitters whose radar is on, within 150 km; SEARCH (priority 1), TRACK (3), STT lock (4), SAM (3/4), MISSILE (5, from inbound missiles closing > 25 m/s or within 1500 m closing > 5 m/s). New-missile flag drives the "missile launch" voice.
- **CMDS**: flares in pairs (0.5 s cooldown, 400 kW peak decaying linearly over 4 s, ejected at 35 m/s 120° apart from aft dispensers); chaff singles (0.25 s cooldown, 25 m² decaying to 0.5 over 6 s).
- **GPWS**: < 500 ft AGL descending > 200 fpm → "pull up" (3 s cooldown); < 200 ft → urgent (1.5 s).
- **HMS**: cursor follows cockpit head look; lock never set (dead-end feature).
- **TGP**: toggle P; lock O (closest ground target within 90° of boresight); unlock K; tracks locked target; FLIR MFD page / external-view inset.
- **AWACS**: orbit model, 300 km coverage, 0.5 Hz picture → datalink MFD page; speaks "Bandit, BRA ### for ##, angels ##" once per newly detected hostile.

---

## 9. AI [V]
`ai/AIAircraft.ts`, `AIBrain.ts`, `behaviors/*`. AI fly the *same* flight model as the player (no FCS auto-rudder; FCS limiter applies). Brain: defensive override if an inbound missile has time-to-impact < 18 s within 16 km and closing > 50 m/s → IR: break toward missile, pitch 0.9, max AB, flares; RADAR: beam (90° off), descend 2500 ft below spawn alt, max AB, chaff; unknown: both. Behaviours: FLY_STRAIGHT (alt hold PD, wings level, 0.72 throttle), TURN_CONSTANTLY (45° bank orbit), FOLLOW_BEHIND (700 m), FOLLOW_IN_FRONT (500 m), WINGMAN_COVER (650 m back, 380 m right, 120 m high), AVOIDANCE (S-weave), BVR_ENGAGE (close, fire inside aspect-dependent envelope 11–32 km, one missile in flight per target, 12 s min interval, crank 35°, delegates to WVR inside 5 km), WVR_ENGAGE (lead pursuit, IR shot < 3.5 km & < 35°, gun < 1.2 km & < 8° az, energy rules). Spawn fire delay 6 s. AI auto-equipped with 4 ARH + 2 IR if missing. Hostile AI only target the local player (and wingmen via missiles); wingmen target the player's STT target or the first enemy. AI sim culled beyond 80 km, meshes hidden beyond 120 km. AI radar always "skip beam check" and auto-STT on its bandit (so the player's RWR shows a lock tone from every engaged bandit).

---

## 10. Missions [V]
Six scenarios: Traffic Pattern (runway start, takeoff+land), Free Flight, Dogfight (MP), Head-On BVR (2× MiG-29 at 40 km), CAP with Wingman (2× Su-57, 1 wingman), Strike Package (T-90 + SA-10 at 8 km, F-16 CAP, 900 s limit). Spawn offsets are relative to the player's heading; note the spawner's "right" basis vector actually points to the pilot's left (`(uE, −uN)`), so positive `right` offsets land on the left (UNKNOWN #16). Scenario enemies carry 2× R-73 on W1/E1 regardless of nation, plus 4 nation-default ARH added by `AIAircraft`. Objectives: destroy_enemies / destroy_ground (counts) / all_* / takeoff / land. Win: primary objectives complete; lose: killed, ejected, time limit. Mission end delays: success/failure 2 s, killed/ejected 4 s, abort 0.5 s. Death in a scenario without lose conditions still ends the sortie (fallback). SAM sites (SA-10) fire R-77s (one airborne at a time, 8 s reload, 50 km engage) launched vertically. **[V, likely bug]** ground targets spawn at the *player's* spawn altitude (offset `up: 0` relative to player position), so in Strike Package they float at 4000 m MSL — see UNKNOWN_AND_MANUAL_TASKS.

---

## 11. Multiplayer [V]
Server (`src/server/GameServer.ts`): JSON over WebSocket, max 16 players, 150 msg/s/peer rate limit, 64 KB message cap, handshake 10 s, heartbeat 15 s, optional password, protocol version 1. Server owns match state (LOBBY → LIVE → ENDED), team scores, personal K/D, host election (first joined; re-elected on leave), relays player state (20 Hz from clients), validates hits (range ≤ 4 km gun / 70 km missile + 500 m slack, team check, target not ejected), victim-reported deaths (3 s debounce, killer must be a live opposing peer), AI state from the host only (≤ 32 entities), AI deaths (personal credit only, not team score). Friendly fire disabled server-side. Client: interpolation buffer 24 snapshots, adaptive delay 100–400 ms (mean gap + 2 × MAD), extrapolation ≤ 400 ms, slerp attitude; countermeasure payload only on change/0.5 s resync; quantised to cm. Respawn 5 s with random scatter (±3 km, random heading, 250 m/s). Match end: board with MVP, rematch (host), shuffle team, leave.

---

## 12. Presentation [V]
- **Rendering**: Three.js WebGL, ACES tone mapping, log depth buffer, shadow map (2048/1024/off by quality), bloom (UnrealBloom), G-effect shader pass, fog exp² density 3.5/visibility.
- **World**: 300 km × 300 km procedural terrain (384² grid, vertex-coloured sand→meadow→forest→rock→snow, snowline 1650 m), sea plane at 3 m, runway with markings/edge/threshold/PAPI/approach lights, hangar + tower + radar dish. Sky dome shader with time-of-day gradient, sun, stars, cloud amount; billboard clouds (0/12/28/48) at 2.5–6 km; rain particles in moderate/severe turbulence.
- **Aircraft**: all procedural primitives (no imported models); distant LOD box model beyond 5 km; afterburner plume/glow per nozzle; contrails above 7500 m; damage tint (fire emissive); gear animation; store meshes on pylons.
- **Cockpit**: detailed procedural interiors for 9 types (F/A-18E hand-built with animated stick/throttle/pedals) + placeholder; glass HUD combiner (canvas texture, 13°×9° FOV); two MFDs cycling RADAR/EW/STORES/DATALINK/FLIR (F1/F2).
- **HUD (canvas)**: external view gets the full overlay (heading tape, ladder, airspeed/altimeter tapes, G-meter, throttle, fuel, Mach, VVI, FPM, nose reticle, master caution, weapons/CMDS, B-scope radar with DLZ, RWR ring, missile TTI panel, LAR bar, FLIR inset, gear/flaps/SB/BRK strip, wingman badge, damage panel, STT designator box + data block + shoot cue + off-boresight locator, gun funnel with range tiers, missile lead diamond, situational markers, kill feed, match score, link quality, scoreboard, hit/kill flashes). Cockpit view gets a minimal "safety net" (caution line, MISSILE banner, selected weapon).
- **Audio**: engine loop pitch 0.85→1.25 with throttle; gun loops with spin-up and tails; IR growl (cold/hot); RWR tones by mode; voice callouts via Web Speech ("Fox Two", "Fox Three", "Pitbull", "Shoot", "Splash", "Missile launch", "Bingo fuel", etc.); distance-attenuated explosions (silent beyond 4 km).

---

## 13. Persistence [V]
localStorage (`fsim:` keys via `Storage.ts`): settings (last aircraft/scenario, G-LOC, auto-rudder, invert pitch, volume, quality, time of day, weather, callsign, team, loadout preset, per-aircraft loadout, port, last host, saved servers ≤ 20) and a logbook (≤ 200 sorties) summarised into career totals (sorties, wins, kills, K/D, flight hours, missile Pk, best landing).

---

## 14. Active vs dead/incomplete code
| Item | Status |
|---|---|
| AIM-260 JATM | **[WIP]** uncommitted; data + datalink set + loadout dropdown; not in presets. |
| Bombs (Mk-82, GBU-12), AGM-65 | Implemented; only reachable via debug helper (no loadout UI). |
| HMS lock | Dead: `lockOn` never called. |
| TGP slew | `slew()` never called (no input); lock uses a 90° cone instead. |
| GMTI STT | Works for display; no weapon consumes it. |
| Frigate, Hardened Shelter targets | Defined; no scenario spawns them. |
| `engine_ab.wav`, `apu_fire.wav`, `roll_left/right.wav` | Present; not referenced by AudioManager (unused). |
| Debug overlay (F12) | Dev tool: spawn enemies by type/behaviour, invincibility, reload, inject RWR threats, launch test missile, 3-D velocity/radar/seeker cones. |
| PAPI | Static 2 red / 2 white. |
| Remote flare heat | `NetworkAircraft` ages remote flares with peak 60 kW (local uses 400 kW) — inconsistency. |

---

## 15. Test suite (behavioural specification) [V]
Vitest suites exist for flight model, turn-rate regression bands, ground/high-alpha handling, engine thrust, flaps, G-LOC, ballistics, warhead fuse, countermeasures, damage, scenarios engagement timing (first warning > 3 s, launch range > 20 km, one missile per shooter), mission tracker, sortie stats, network serialization/validation, server, client, interpolation delay, input, gamepad, presets, identity, logbook, settings, radar scope, targeting computer. These encode intended behaviour and were used to inform the acceptance tests in the agent prompt.
