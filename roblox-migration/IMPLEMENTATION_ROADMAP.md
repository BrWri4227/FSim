# FSim → Roblox Implementation Roadmap

Fourteen dependency-ordered stages. Stages 0–5 produce the **playable vertical slice**: one player, F-16C, Head-On BVR scenario, radar + AIM-120 + AIM-9X + gun + flares/chaff, two AI MiG-29s, minimal HUD, external + cockpit camera, mission end. Every stage ends with tests that must pass before moving on. Golden values referenced as "B.x" are in Appendix B of `ROBLOX_AGENT_PROMPT.md` and `data/reference_values.json`.

```
S0 Project ─► S1 Math+Data ─► S2 Flight model ─► S3 Controls+Camera+World view ─► S4 Weapons+Damage ─► S5 Radar+AI+Mission  ══► VERTICAL SLICE
                                     │                                                    │
                                     └──────────────► S6 Terrain/airbase bake            S7 HUD full ─► S8 Cockpit+Glass HUD+MFD
S5 ─► S9 Multiplayer (Match, replication, lag comp) ─► S10 Hub/menus/persistence/teleports
S4 ─► S11 Audio  ;  S3 ─► S12 Visual effects/PostFX/time-of-day/weather ;  all ─► S13 Performance ─► S14 Fidelity verification + polish
```

---

## S0 — Project initialisation
**Deliverables**: Rojo project (`default.project.json`), folder layout from ROBLOX_ARCHITECTURE §3, Remotes folder with every remote from §5 (created by a server bootstrap if not using Rojo), `Constants` module, `--!strict` everywhere, a minimal test runner module, StarterPlayer settings (`EnableMouseLockOption=false`, `CameraMode=Classic`, `DevComputerMovementMode=Scriptable`), core GUIs disabled (Backpack, PlayerList, Health, EmotesMenu as needed).
**Acceptance**: place opens with no errors; `TestRunner` prints "0 failed"; remotes exist.
**Pitfalls**: forgetting `ResetOnSpawn=false` on ScreenGuis; character physics interfering (anchor and hide the character during flight, or set `Players.CharacterAutoLoads=false` in Theatre and manage the camera manually).

## S1 — Math, frames, data
**Files**: `Shared/Math/{Quat,Vec,Frames,TableLookup}`, `Shared/Data/*` (JSON from `roblox-migration/data`), `Shared/Physics/{Atmosphere,Weather,Terrain}`.
**Requirements**: quaternion `[w,x,y,z]` helpers exactly as the original (rotateVec, conj, mul, fromEulerZYX, eulerFromQuat, normalise, slerp); `Frames.nedToWorld(n,e,d) = Vector3.new(e, -d, -n)`; `Frames.nedQuatToCFrame(pos, q)`; bilinear `interp2D` with the original's clamping/index search; ISA atmosphere; terrain function.
**Tests**: B.1 atmosphere ±0.1 %; B.2 terrain samples to 1e-6 m; quaternion round-trips (Euler → quat → Euler) for 100 random attitudes ≤ 1e-9; frame test: identity quat → CFrame LookVector = (0,0,−1); NED north velocity → world −Z.
**Pitfalls**: Luau `math.atan2` is deprecated → use `math.atan(y, x)`; 1-based arrays in tables (convert JSON arrays carefully: `CL[i][j]` with i over alpha, j over Mach).

## S2 — Flight model (headless)
**Files**: `Shared/Physics/{AeroCoefficients,ControlEffectiveness,FlapModel,MassProperties,FlightKinematics,FlightModel,FCS,GLOCModel}`, `Shared/Sim/{AircraftSim,DamageModel}`.
**Requirements**: exact port of `computeDerivativeInto`, `stepRK4`, engine dynamics, derived state, `applyFCSLimits`, control shaping, auto-rudder, ground contact, friction, touchdown, fuel; damage penalties feeding the model. Zero allocations inside the RK4 loop (module-level scratch arrays of size 13).
**Tests**: B.8 flaps, B.9 engine spool, B.10 G-LOC, B.11 all six runs for all ten aircraft within tolerance (run headless from a Studio Script at 60 Hz fixed steps, no rendering); turn-rate bands (A.6 `sustained turn ref`) using the original regression manoeuvre (55° bank, pitch 0.65, roll −0.10, throttle 1, 3048 m, 206 m/s, mass empty+½ fuel, average |dψ/dt| over steps 300–599 must lie within [0.35·min, 1.2·max]).
**Pitfalls**: sign of pitch command (`elevator = −pitch·28°`); roll positive right; NED z down (altitude = −z); the ground clamp runs *after* RK4; the gear spring only within 0.6 m of `minAlt`.

## S3 — Input, camera, world view
**Files**: `Client/InputService`, `Client/LocalFlight`, `Client/CameraController`, `Client/WorldView`, `Assets/AircraftModels/f16c` (+ LOD), temporary flat terrain or baked subset.
**Requirements**: keyboard/gamepad mapping (prompt §8), throttle integration 0.25/s, edge-detected actions; fixed-step loop; send `ClientState` at 20 Hz; cockpit camera (eye attachment, FOV, freelook), external orbit camera (distance 30, elevation 0.3, wheel 8–200), Tab toggle (or remapped key); mesh sync via `BulkMoveTo`.
**Acceptance**: fly the F-16 around the airbase at 60 FPS; roll rate and pull G match S2 numbers; camera modes work; no Roblox character interference.
**Pitfalls**: input lag from doing physics in RenderStepped after camera; Roblox default camera scripts fighting a Scriptable camera; Shift-lock stealing Shift.

## S4 — Weapons, countermeasures, damage (server-authoritative)
**Files**: `Shared/Sim/{MissileGuidance,IRSeeker,ActiveRadarSeeker,Warhead,MissileSim,GunSim,BombSim,CMDS}`, `Server/{WeaponService,DamageService,EntityService,PlayerFlightService}`, `Client/LocalWeapons`.
**Requirements**: launch requests and server missile simulation with the exact state machine; decoys server-side; gun client sim + server validation; damage authority + `DamageUpdate` to owner; forced eject; kill credit window 10 s.
**Tests**: B.12 missile runs (spawn a scripted target on the server) ±10 % time; fuse tunnelling test; lethality-1 kill; gun validation accepts in-range hits and rejects out-of-range/teammate/over-rate; NO LOCK on AIM-120 without STT.
**Pitfalls**: `maxSpeedMach` must NOT cap missile speed (original doesn't); IR missiles start locked (`locked=true`, `IR_TRACK`) and only check gimbal after 0.8 s; datalink only for `aim120b`/`aim260`.

## S5 — Radar, RWR, AI, scenarios, mission end  ⇒ VERTICAL SLICE
**Files**: `Shared/Sim/{Radar,RadarDetection,RWR,GPWS,TargetingComputer,MissionTracker,SortieStats,SpawnRules}`, `Server/{AIService,MissionService,SessionService}`, AI behaviours.
**Requirements**: client radar on replicated contacts; server mirrors radar mode/STT; AI brains and behaviours; Head-On BVR scenario spawn; mission evaluation and end delays; minimal HUD (heading, speed, altitude, G, radar B-scope, RWR ring, weapon/ammo, caution line, STT box) and debrief panel.
**Acceptance (slice)**: from spawn, radar shows two contacts by ~65 km detection (they spawn at 40 km); lock with L, fire AIM-120 (Fox Three), missile goes DATALINK → COAST/ACTIVE, kills a MiG; MiGs fire their first missile after ≥ 6 s and from > 20 km; chaff + beam can defeat their R-77 sometimes; killing both → "MISSION COMPLETE" after 2 s; dying → "MISSION FAILED" after 4 s.
**Tests**: B.3, B.5, B.6; scenario timing tests (first warning > 3 s, launch range > 20 km, ≤ 1 shot in flight per shooter, ≤ shooters fired in 30 s).

## S6 — Terrain and airbase bake
**Deliverables**: command-bar bake script (kept in repo as `tools/BakeTerrain.lua`), baked place terrain (±60 km), sea, runway/lights/buildings Model, runway spawn for Traffic Pattern.
**Acceptance**: B.2 samples visually match (spot-check heights with a raycast vs function, ±8 m); aircraft parked on the runway sits on the slab; takeoff and landing work; Traffic Pattern objectives complete with a soft landing (< 5 m/s sink, IAS < 60 kt, within the runway area).

## S7 — Full HUD (external view)
**Files**: `Client/HUD/{LineCanvas,HUD,HeadingTape,AttitudeLadder,Airspeed,Altimeter,GMeter,ThrottleBar,FuelGauge,RadarScope,ThreatDisplay,LAR,TTIPanel,GunFunnel,TargetDesignator,MissileLead,SituationalMarkers,KillFeed,Scoreboard,DamagePanel,LandingAids,MasterCaution,StatusStrip}`.
**Acceptance**: every element from the prompt §10 present with original colours/sizes scaled by `uiScale`; 30 Hz repaint; < 2 ms per repaint on a mid PC (MicroProfiler).
**Pitfalls**: creating/destroying Frames every frame (pool them); `ClipsDescendants` for scopes; rotated Frames rotate about their centre — position at segment midpoint.

## S8 — Cockpit, glass HUD, MFDs
**Deliverables**: cockpit models, animated controls, glass-HUD SurfaceGui (13° × 9° angular field, world-referenced ladder/FPM/designator), MFD SurfaceGuis with 5 pages and F1/F2 cycling (or remapped keys), cockpit "safety net" overlay.
**Acceptance**: cockpit view readable; HUD symbology aligns with the world (horizon line overlays the real horizon within 0.5°).

## S9 — Multiplayer
**Files**: `Server/{MatchService,ReplicationService}`, lag-compensation history, `Client/WorldView` interpolation, lobby panel in Theatre.
**Requirements**: TDM rules, host-only config/start/rematch, ready-up, side switch, friendly fire off, kill credit, scoreboard, respawn 5 s with scatter, match end board (MVP, rematch, shuffle, leave), AI in MP scenarios targeting nearest opposing player, link quality readout.
**Tests**: 2–4 player Studio local server test (Test → Clients and Servers): scores agree on all clients; match ends at limit; teammates cannot be locked; remote jets smooth with simulated latency (Studio network simulation: 150 ms, jitter).

## S10 — Hub place, menus, persistence, teleports
**Deliverables**: Main menu (SINGLE PLAYER / MULTIPLAYER, career line, version badge), mission select (6 cards + briefing), loadout (10 aircraft cards with role + 5 bars + blurb; presets; per-station dropdowns; environment; options; controls reference), multiplayer browser (party code create/join, public match), DataStore profile (settings + logbook ≤ 200), teleport to Theatre with TeleportData, return to Hub with result for debrief/logbook.
**Acceptance**: settings persist across sessions; logbook career line updates after a sortie; failed teleports surface an error and return to menu.

## S11 — Audio
**Deliverables**: SoundIds module; AudioController with engine, gun (spin-up/tail), IR growl, RWR modes, callout queue, explosions with distance attenuation, master volume.
**Acceptance**: each event in the prompt's audio table produces its sound; engine pitch follows throttle 0.85→1.25.

## S12 — Visual effects, PostFX, lighting, weather
**Deliverables**: afterburner, contrails, explosions, flares, chaff, trails, muzzle flash; G-effects; four time-of-day presets; four weather presets (clouds, fog/visibility, wind, turbulence, rain).
**Acceptance**: night preset shows runway lights and stars; G-LOC visuals track B.10.

## S13 — Performance
Targets: client sim + render ≤ 4 ms CPU at 10 AI + 20 missiles; server step ≤ 6 ms with 16 players + 10 AI + 30 missiles; network ≤ 40 KB/s per client. Techniques: `--!native`, scratch tables, `BulkMoveTo`, HUD 30 Hz, AI sim cull 80 km, relevance filtering, snapshot quantisation, avoid `Instance.new` in hot paths (pools for missiles/effects/GuiObjects).

## S14 — Fidelity verification & polish
Run the full acceptance suite (prompt §12), the fidelity checklist (prompt §13), side-by-side comparison videos with the original (same scenario, same inputs), fix deviations or record them in `DEVIATIONS.md`.
