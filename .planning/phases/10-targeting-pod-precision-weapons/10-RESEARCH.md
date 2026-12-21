# Phase 10: Targeting Pod & Precision Weapons - Research

**Researched:** 2026-12-21
**Domain:** Sensor rendering, input modes, air-to-ground guidance and stores management in a Three.js 0.165 + TypeScript flight game
**Confidence:** HIGH for what the current code does; MEDIUM for the proposed designs; LOW for masses and tuning numbers marked `[ASSUMED]`

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Pod handling**
- **D-01:** The player slews the pod freely over the ground, and a key also snaps it to the 9-line target or the next visible target. The snap must not reveal targets the pod cannot see.
- **D-02:** A key toggles a pod control mode. While it is on, the mouse or the gamepad right stick slews the pod, and the right stick's normal yaw and throttle inputs pause. The jet keeps flying on the other controls.
- **D-03:** Lock holds the vehicle under the crosshair if there is one, otherwise that point on the ground. Either kind of track can be lased and used as a weapon target.
- **D-04:** When terrain or the jet's own body blocks the view, the pod shows `MASKED`, the laser stops, and the pod keeps pointing at the last spot. The track resumes when the view clears.

**Maverick employment**
- **D-05:** The seeker follows the pod's track automatically when there is one. Otherwise it looks along boresight and the player points the jet. There is no source switch and no manual seeker slew.
- **D-06:** The seeker locks by itself once its target is inside range and seeker limits, and the Maverick page and HUD show `LOCK`. Until then launch is refused with a stated reason.
- **D-07:** The A-10 carries three variants: AGM-65D (infrared picture, anti-tank), AGM-65H (TV picture, anti-tank, needs daylight) and AGM-65E (laser, larger warhead).
- **D-08:** Selecting a Maverick switches the left MFD to the Maverick page with the seeker picture. Deselecting it restores the previous page. RWR stays on the right.

**Laser and guided bombs**
- **D-09:** A key turns the laser on and off. If it is off while a GBU-12 is falling, it fires by itself for about the last 10 seconds. The player must keep the pod on target.
- **D-10:** The laser code is prefilled from the 9-line. Buttons on the pod page step its digits in flight. Mavericks and bombs follow the pod's code; there are no per-weapon codes.
- **D-11:** On a code mismatch with the JTAC spot, show `NO SPOT` and the code in amber. The weapon does not lock.
- **D-12:** If the laser spot disappears, a falling GBU-12 stops steering and coasts on its current path. If the spot returns in its view in time, it steers again. It does not fly to the last known spot.
- **D-13:** A JDAM uses the 9-line target steerpoint by default. If the player designates a point with the pod, it uses that point instead. The HUD shows which source is loaded.

**Loadout and presets**
- **D-14:** The A-10 gets four role presets in place of Dogfight / Balanced / BVR: Tank killer (Mavericks, gun), Bombs (Mk-82, GBU-12, JDAM), Mixed CAS (some of each plus WP rockets) and Air-to-air (AIM-9s and gun). Other jets keep their presets.
- **D-15:** The pod is a removable store on an outer wing station, fitted by default in the CAS presets. Without it the FLIR page shows `NO POD FITTED`.
- **D-16:** Stations carry racks where realistic: triple racks of Mk-82s on suitable stations, up to 3 Mavericks on two inner stations, and 2 AIM-9s on the outer rail. Every round, and the rack, counts for weight and drag. — **Reversibility:** costly — stores are keyed one per hardpoint across release, mass, drag, jettison, models and saved loadouts.
- **D-17:** Each station lists only what it can carry. A running total shows weight against the maximum, and Fly is blocked with the reason when it is exceeded.

**Player-facing text:** `MASKED`, `LOCK`, `NO SPOT`, `NO POD FITTED`, `NO MAVERICK LOADED`.

**Approved interface decisions (verbatim)**
- **Cockpit readability.** Keep the view name and zoom level together in the upper-left corner. Use white text on a translucent dark backing sized to the labels. Hide control hints initially. A tap on Help shows them until another tap hides them.
- **Cockpit camera controls.** Click and drag right to look right. Releasing the mouse leaves the view in place and frees the cursor. Right-stick deflection controls pan speed, with an immediate stop on release. Each wheel notch or controller zoom-button press moves one fixed zoom level. Recenter faces forward and preserves zoom.
- **Preset menu.** Highlight a preset to preview it beside the list. Show the full preset and label differences from the equipped loadout as Added, Removed, or Replaced. Only Apply changes the equipped loadout. After Apply, stay in the menu, mark the preset Equipped, and clear the change labels. Closing immediately discards an unapplied preview.

**Scope of the interface decisions**
- **D-18:** The "Cockpit camera controls" rules above (drag, variable-speed right stick with immediate stop, stepped zoom, recenter) apply to the targeting pod picture while pod control mode (D-02) is on. "Recenter faces forward" means the pod returns to boresight and keeps its zoom. Outside pod control mode, mouse look and the right stick's yaw and throttle stay as they are today. No cockpit camera changes in this phase.

### Claude's Discretion
- Pod zoom steps, picture modes and symbology.
- Maverick range, seeker limits and quick follow-up shots.
- Guided bombs reuse the existing CCRP consent and auto-release cue. The JDAM is the 500 lb GBU-38.
- Key and gamepad bindings, checked for conflicts and remappable like the existing ones.
- Exact preset contents, rack placement and per-station limits, within the published 16,000 lb external total. Per-station limits are not public.
- Pod behaviour for the other jets, which have no pod store today. Default: they keep their built-in pod.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.

Phase boundary (from CONTEXT): JTAC marks as mission content are JTAC-08 in Phase 11; this phase builds the coded laser-spot model. Wrong-ordnance and wrong-target callouts are Phase 12. Multiplayer replication is Phase 13.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description (REQUIREMENTS.md) | Research support |
|----|-------------------------------|------------------|
| WPN-03 | Lock and launch AGM-65 Mavericks using a seeker view (TV/IR), slaved to the pod or boresight | Pattern 1 (SensorCamera), Pattern 6 (seeker), D-08 MFD rule, Finding F1 |
| WPN-04 | AGM-65E locks a laser spot whose code matches | Pattern 4 (Marks) |
| WPN-07 | GBU-12 guides onto a matching laser spot | Finding F2 (current steering misses), Pattern 4, validated steering law |
| WPN-09 | JDAM-class GPS bombs onto 9-line coordinates | Pattern 8 (tasking seam), Pattern 9 (JDAM), Finding F3 |
| WPN-10 | Pod view lets the player designate, track and lase with a settable code | Patterns 1, 2, 3, 4 |
| WPN-11 | Pod and Maverick codes must match the JTAC code to lock; prefilled from the 9-line | Patterns 4 and 8 |
| WPN-12 | 11-station A-10 loadout, station limits, CAS presets, AIM-9 + gun | Patterns 5 and 7, Finding F1 |
</phase_requirements>

## Summary

The pieces for this phase exist but most are stubs or are wired the wrong way for it. The pod has a gimbal and a vehicle lock but no player slew, ground-point track, laser or code. The sensor camera renders one view. GBU-12 and Maverick release pick a target from a nose cone and ignore the pod. Stores are one round per station. No new packages are needed.

Three existing defects block the phase success criteria and must be planned as their own tasks, early. **F1:** an A-10 carrying any AIM-9 cannot select Mavericks or bombs. **F2:** the current laser-bomb steering misses by 286 to 1125 m even when designated exactly on the free-fall impact point. **F3:** CCIP, CCRP and TD-box symbology is drawn only in the chase view, never in the cockpit view. F1 and F2 were reproduced by running the code; F3 is from reading it.

**Primary recommendation:** build in four vertical slices (pod; laser and bombs; Maverick; loadout), fixing F1 in the first one, F2 and F3 in the second, and keeping one `LoadedStore` per hardpoint with a round count for racks.

## Blocking findings in current code

**F1. A-10 cannot select air-to-ground stores while AIM-9s are loaded.**
`src/renderer/entities/PlayerAircraft.ts:640-643`:
```ts
if (this.radar.state.mode === 'GMTI' && ground.size > 0) return [...ground]
// With no air-to-air missiles left there is nothing to keep separate.
if (air.size === 0) return [...gun, ...ground]
return [...air, ...gun]
```
The A-10 has no radar, and the GMTI toggle is intercepted (`FlightSession.ts:976-977`). Probe run this session: A-10 with `aim9x, agm65, mk82, aim9x`, cycling six times, gave `AIM9X,GUN,AIM9X,GUN,AIM9X,GUN`. [VERIFIED: probe run + PlayerAircraft.ts:630-644]
Fix: when `!hasOnboardRadar(this.spec)`, return `[...air, ...gun, ...ground]`. Leave radar jets unchanged.

**F2. GBU-12 steering overshoots badly.**
`src/renderer/weapons/BombSystem.ts:130-135` uses `const cap = 60`, `const k = 0.6` and accelerates along the full line of sight (`k * dz / dist * speed * 0.4` vertical), which adds forward speed. Probe run this session (GBU-12, level release, aim point = free-fall impact point): miss 286 m from 1500 m, 760 m from 3000 m, 1125 m from 5000 m, all long. [VERIFIED: probe run]
Fix: replace with the steering law in Code Examples (all probe cases under 3.1 m).

**F3. No attack cues in the cockpit view.**
`src/renderer/ui/HUD.ts:466-494` returns early for the cockpit view; `drawAttackCues` is called only at `HUD.ts:750` and `drawTGPMarker` at `:752`. Nothing under `cockpit/` or `aircraftmodels/` references `computeAttackCues`, `ccrp` or `gunCross`. [VERIFIED: codebase read + grep; not observed in the running game]
Effect: D-13 "HUD shows the source" and the CCRP consent cue are invisible from the cockpit. Draw CCIP/CCRP/source and seeker `LOCK` on the glass HUD (`cockpit/GlassHUD.ts`, an append-only hot spot), reusing `computeAttackCues`.

**Also found (fix inside the relevant task):**
- `reloadWeapons()` sets every store to `remainingRounds = 1` (`PlayerAircraft.ts:756`), which already breaks 7-round rocket pods after respawn or debug reload and would break racks. [VERIFIED]
- `netStores` category list omits `'ROCKET_POD'` (`data/weapons/netStores.ts:5-7`: `'IR_MISSILE', 'ARH_MISSILE', 'AGM_MISSILE', 'LGB', 'BOMB', 'GUN_POD', 'FUEL_TANK', 'EMPTY'`), so peers discard rocket pods. [VERIFIED]
- `HardpointDef.maxStoreKg` is declared (`types/aircraft.ts:90`) but nothing enforces it. [VERIFIED: grep]
- The FLIR page fallback draws every ground target as a blob (`cockpit/MFDPages/FLIRPage.ts:62`), which reveals masked targets. Do not use it for a fitted pod. [VERIFIED]

## Architectural Responsibility Map

All client-side; "tier" is the game layer.

| Capability | Primary layer | Secondary | Rationale |
|------------|---------------|-----------|-----------|
| Pod gimbal, track, masking | `avionics/TargetingPod` (sim) | `battlefield/TerrainLOS` | Deterministic, testable without WebGL |
| Sensor pictures | `scene/` camera | `cockpit/MFDPages` | Rendering only; no game rules |
| Laser spot and codes | `battlefield/Marks` (sim) | pod, weapons | Phase 11 JTAC writes into the same model |
| Seeker lock | new pure module in `weapons/` | `AGMGuidance` | Weapon rule, not UI |
| Pod control input | `input/InputManager` | `FlightSession` (mouse, wheel), `camera/` | InputManager owns keys and pad; it has no mouse handling today |
| Racks, pod store, weight | `data/` + `physics/MassProperties` | `LoadoutScreen` | One store builder used by UI, tests and debug |
| Preset preview menu | `ui/LoadoutScreen` | pure diff function | UI only |

## Project Constraints (from CLAUDE.md)

- `.claude/CLAUDE.md` covers vexp context use: one `run_pipeline` per task, `verify_done` before calling a multi-file task complete, then run the named tests. The vexp daemon is not running for this repo, so use native search. vexp is local only.
- No `.claude/skills` or `.agents/skills` directory.
- ROADMAP track rules apply (`.planning/ROADMAP.md:41-45`):
  - **Track 1 owns** `weapons/MissileSystem.ts`, `persistence/Settings.ts`, `weapons/AimingPicture.ts`, `ui/combatFeedback.ts`, and `launchAirToAir` inside `PlayerAircraft.ts`.
  - **Phase 13 owns** the wire files (`MultiplayerTypes`, `validation`, `serialization`, `GameServer`, `MultiplayerClient`). Do not edit them.
  - Append-only: `WEAPON_IDS`, `ui/HUD.ts`, `cockpit/GlassHUD.ts`, `AudioEvent`, `FlightSession` session block.
- This phase needs two small Track 1 edits: passing the laser spot at `MissileSystem.ts:345`, and decrementing rounds in `launchAirToAir` (`PlayerAircraft.ts:597`) for the 2x AIM-9 rail. Make each a minimal, separate commit and call it out.
- Another session shares this checkout, and Phase 8 is executing in `.claude/worktrees/phase-8-jtac-impl` (HEAD `09b5a7e` at research time).

## Standard Stack

No new libraries. Use what is installed.

| Tool | Version | Use |
|------|---------|-----|
| three | 0.165.0 | Sensor render, store models, `readRenderTargetPixelsAsync` |
| vitest | 4.1.12 | Unit and prototype-harness tests (`environment: 'node'`) |
| Node / npm | 22.20.0 / 11.12.1 | Toolchain |

**Installation:** none.

## Package Legitimacy Audit

This phase installs no external packages. Nothing to audit.

## Architecture Patterns

### Data flow

```
keys / pad ----> InputManager.getControls (pod mode: pad yaw/throttle held, slew emitted)
mouse/wheel ---> FlightSession ----------------------+
                                                     v
CasTaskingSource (9-line code, target) --> TargetingPod: LOS dir -> vehicle or terrain point
                                                     |        -> masked? (terrain | gimbal | body)
                                                     v
                                             Marks.set('pod', spot | null)
                        Phase 11 JTAC -----> Marks.set('jtac:..', spot)
                                                     |
                        +----------------------------+-----------------------+
                        v                            v                       v
              GBU-12 BombSystem            Maverick seeker lock        HUD / FLIR / MAV pages
              (query each tick;            D/H: pod point or           (MASKED, LOCK, NO SPOT)
               none -> coast)              boresight; E: visibleLaser
                        |                            |
JDAM: fixed point at release (pod point, else 9-line) MissileSystem -> AGMGuidance
                                                     
SensorCamera: views on screen -> pick ONE per frame -> render -> async readback -> that view's canvas
```

### Where the new code goes

```
src/renderer/
├── avionics/TargetingPod.ts      # extend: track, mask, zoom, laser, code
├── battlefield/Marks.ts          # new: coded laser spots
├── battlefield/raycastTerrain.ts # new: line of sight -> ground point
├── battlefield/podMask.ts        # new: own-body blockage (pure)
├── weapons/MaverickSeeker.ts     # new: pure lock rule
├── weapons/laserGuidance.ts      # new: bomb steering law
├── scene/PodCamera.ts            # generalise to one SensorCamera
├── mission/cas/TaskingData.ts    # new: Phase 8 seam
└── data/weapons/{pods,racks,buildStore}.ts  # new
```

### Pattern 1: One sensor camera, one extra scene pass per frame

Current state (`scene/PodCamera.ts`): `SIZE = 256` (:8), `WIDE_FOV_DEG = 12` (:10), one camera `(WIDE_FOV_DEG, 1, 8, 80000)` (:36), one render target (:37). `render` (:60-84) skips drawing while `readPending`, so there is at most one readback in flight. `drawScene` (:129-156) heats target materials, scales fog and turns off shadow auto-update. `toWhiteHot` (:189) is a CPU loop. Eye is body `[0, 0, 2.5]` (:91). Called once at `FlightSession.ts:2098-2102`. [VERIFIED]

Do this:
1. Keep **one** render target, one pixel buffer, one `readPending`. Give each view its own canvas and `ImageData`.
2. Pass a view request: `{ id: 'POD' | 'MAV', eyeNED, dirNED, fovDeg, picture: 'IR' | 'TV' }`.
3. Alternate among the views that are **actually visible**. Cost stays at today's one pass; two visible views each update at half rate. The HUD shows the pod overlay whenever the pod is on (chase view), so pod and seeker will alternate there.
4. AGM-65E: no render pass. Draw 2D laser symbology only.
5. IR (D): today's white-hot path. TV (H): plain luminance, no emissive heat, no fog scaling, less gain. Refuse at `'NIGHT'` (`scene/TimeOfDay.ts:10`: `'DAWN' | 'DAY' | 'DUSK' | 'NIGHT'`). Treat DAWN and DUSK as usable [ASSUMED].
6. Replace the auto-framing FOV in `aim` (:117-123) with player zoom levels, for example 12, 6, 3, 1.5 degrees [ASSUMED]. Move the eye to the pod's station when the pod is a store.

**Log depth buffer:** built-in materials handle it. Do the TV/IR look on the CPU as today. A new `ShaderMaterial` would need the `logdepthbuf` shader chunks (see `AfterburnerEffect.ts`, `ParticleField.ts`) or it clips.

**LOD limit:** terrain detail is refined around the main camera, so a narrow pod view sees coarse distant tiles and the drawn mesh can differ from the analytic height used for masking. Check this by eye early.

### Pattern 2: Pod control mode input

Current state [VERIFIED]:
- `InputManager.ts:218-231`: with a pad, `roll = pad.leftX`, `yaw = pad.rightX`, `this.throttle + pad.rightY * throttleRate * dt`; held keys override.
- Pod edges at `:262-264` and `:284-286`; `tgpUnlock` is keyboard only.
- `InputManager` has no mouse handling. Mouse owners: `CockpitCamera` (window, button 2 drag, `CockpitCamera.ts:62`), `ExternalCamera.ts:33-36` (button 2 drag + window wheel), `EjectionCamera.ts:31-34`, and `FlightSession.ts:391-392` (canvas wheel = throttle when `preferences.wheelThrottle`; left click = MFD bezel).
- `CameraManager.ts:42-43` calls `setActive` per camera.

Do this:
1. New `ControlInputs` fields: `podControlToggle`, `podSlewX`, `podSlewY`, `podZoomStep`, `podRecenter`, `tgpSnap`, `laserToggle`. Add them to `input/neutralControls.ts`.
2. In pod mode, inside `if (pad)`: set `yaw = 0` before the keyboard override, skip the throttle integration, emit slew from `rightX/rightY`. Keyboard yaw and throttle keep working. No easing on release (D-18).
3. Scale slew rate with FOV (about one field of view per second [ASSUMED]). Today's `SLEW_RATE_DEG_S = 60` (`TargetingPod.ts:22`) is unusable at 1.5 degrees.
4. Mouse: while in pod mode call `setActive(false)` on the cockpit and external cameras. Drag right increases `gimbalAzDeg`; drag down increases `gimbalElDeg` (positive is down). **Do not copy the `CockpitCamera` sign**: `:72` is `this.yaw - dx * ...` with positive yaw looking right, so dragging right there looks left.
5. No pointer lock. Releasing leaves the pod where it is. A press that hits a bezel stays a bezel press. Release the drag on blur.
6. Wheel: in pod mode, zoom one level per notch (accumulate to 100 px as `onThrottleWheel` does) and do not step the throttle.
7. Exit pod mode on pod off, pod lost, ejection, or pause.

**Keys.** All 26 letters and 10 digits are used or reserved. Free and accepted by `validKey` (`PilotPreferences.ts:17`): F6-F10, PageUp, PageDown, arrows, ControlRight, numpad keys. `Insert`, `Home`, `End`, `Enter` pass `validKey` but are hard-wired in `FlightSession.onKeyDown` (`:583`). Do not use them. [VERIFIED]

| Action | Default key | Pad |
|--------|-------------|-----|
| Pod power (`tgpToggle`, exists) | `KeyP` | L3 tap |
| Lock / unlock (`tgpLock`, exists) | `KeyO` | R3 tap |
| Unlock (`tgpUnlock`, exists) | `KeyK` | none |
| Pod control mode | `F6` | hold L3 0.5 s (same hold pattern as `JETTISON_HOLD_SEC`) |
| Snap | `F7` | D-pad left, in pod mode |
| Laser | `F8` | D-pad right, in pod mode |
| Recenter | `F9` | hold R3, in pod mode |
| Zoom in / out | `PageUp` / `PageDown` | D-pad up / down, in pod mode |

All pad buttons are already bound (`ControlMapping.ts:130-134` says "no free buttons left"; D-pad and L3/R3 at `:164-169`), so the pad layout above is contextual: while pod mode is on, D-pad presses must not also reach the radar actions. Pad bindings are not remappable today; only keys are. The pad choices are a proposal [ASSUMED].

**Critical preferences trap.** `PilotPreferences.restore` (`:45-48`) applies saved keys **only if no two actions collide**. Otherwise all the player's bindings are silently dropped. The relocation loop (`:36`) covers only `'sightMode', 'padlockHold', 'visualTargetCycle'`. Add every new action to that list, or a player who already uses F6-F9 loses every binding. Test this.

Also add new actions to `controlsReference.ts` (`controlsReference.test.ts:5` requires each exactly once) and `actionLabels`. Phase 8 plans 08-02 and 08-03 add bindings to the same files; re-check free keys after Phase 8 lands.

### Pattern 3: Ground-point track and masking

Current state: `lockClosest` uses a cone with no line-of-sight test; `cycleTarget` (`TargetingPod.ts:99-115`) walks all live targets by distance; `lookPointNED` (:124-135) returns a locked target or a point `5000` m down the gimbal; `PlayerAircraft.ts:354` calls `lockClosest(..., 90)`. There is no terrain raycast anywhere. [VERIFIED]

Do this:
1. `raycastTerrain(origin, dirNED, heightAt, maxRangeM)`: march, then bisect. Use `getTerrainHeightAtNED` (includes the water floor).
2. Track type: `{ kind: 'VEHICLE' | 'POINT', entityId?, pointNED, masked }`. `tgpLock` toggles: locked to unlocked, else lock the vehicle within a small angle of the crosshair (scaled by FOV, line of sight required), else the terrain point.
3. Unlocked behaviour: body-fixed boresight after power-on or recenter; after the first slew, hold the line of sight stabilised in NED so the picture does not swing with every bank. Convert to body angles for gimbal limits.
4. Masked = terrain blocks, **or** gimbal limit exceeded (`MAX_AZ_DEG = 150`, `clampEl` `-10..90`, `TargetingPod.ts:20-21,176-177`), **or** own body blocks. While masked keep aiming at the last seen point, not the hidden vehicle's live position.
5. Terrain test: `hasTerrainLOS` (`TerrainLOS.ts:33-57`, defaults `stepM` 60, `clearanceM` 2, `END_SKIP_M = 40`) with `LosCache` 0.2 s (:64-87). Pitfall: with a ground point as `to`, 40 m from the end a 2 degree line is only 1.4 m up, under the 2 m clearance, so it reads as masked. Raise the end point about 2 m or pass a smaller clearance.
6. Own body: geometric test from the pod's station against a few boxes (fuselage, wings) in body axes. The pod camera draws layer 0 only, so your own exterior never appears in the picture and cannot be used for masking.
7. Snap (D-01): 9-line target first if visible, then cycle only visible vehicles (range, gimbal, body, terrain). If none, do nothing and say so. Delete the 90 degree cone and `cycleTarget`'s all-targets walk.

### Pattern 4: Coded laser spots

Current state: `AirToGroundRelease.ts:99-109` designates the LGB once, from a `0.7071` cone; `BombInstance.designatedNED` is fixed at `drop` (`BombSystem.ts:69,86`). [VERIFIED]

Proposed model (new names):
```ts
// battlefield/Marks.ts  (Phase 11 adds SMOKE | WP | COORD)
interface LaserMark { sourceId: string; code: number; positionNED: Vec3 }
set(sourceId: string, mark: Omit<LaserMark, 'sourceId'> | null): void
visibleLaser(q: { code: number; positionNED: Vec3; axisNED: Vec3; halfFovDeg: number; maxRangeM: number }): LaserMark | null
hasOtherCode(q): boolean   // drives the amber NO SPOT state
```
Rules:
- The pod publishes `'pod'` only while laser on, tracked and unmasked. Publish **before** `missiles.update` / `bombs.update`: today the pod updates at `PlayerAircraft.ts:345-359`, after weapons at `:339-343`. Move it up.
- `PlayerAircraft` receives a `Marks` (default: its own); `FlightSession` shares it at the insertion point marked at `:939` / `:1009`.
- GBU-12 queries every tick with the pod's **current** code (D-10, D-12). No spot: zero steering. Spot back: steer again. Remove release-time cone designation.
- Auto-lase (D-09): laser off, unmasked track, and any GBU-12 in flight with `predictBombImpact(...).timeSec <= 10` (`BombBallistics.ts:44`). Run the prediction a few times a second with a coarse `dt`, not every tick.
- Codes: four digits 1111-1788, first digit 1, second 1-7, last two 1-8 [CITED: forum.dcs.world/topic/211574-valid-laser-codes, LOW; sources disagree on the second digit]. Default `1688` [ASSUMED]. Digit stepping goes on FLIR page side keys: `pressBezelKey` (`CockpitController.ts:279-288`) handles only the `T` row, `B1` and `B5`, so the L keys are free. Bezels are clickable only with the cockpit visible, so also show the code on the HUD.

### Pattern 5: Racks with one store per hardpoint

Keep `Record<hardpointId, string>` selections and one `LoadedStore` per station. `remainingRounds` already counts rocket-pod rounds (`fireRocket`, `PlayerAircraft.ts:474-483`), and the stores page, HUD and weapon labels already sum by `weaponId`.

```ts
// proposed additions to LoadedStore
rack?: { id: string; capacity: number; rackMassKg: number; rackDragPenalty: number; roundMassKg: number; roundDragPenalty: number }
detached?: true   // jettisoned or lost with the wing
```

Every place that assumes one round per station:

| Place (src/renderer) | Today | Change |
|---|---|---|
| `PlayerAircraft.ts:566` `releaseAirToGround` | `remainingRounds = 0` | decrement |
| `PlayerAircraft.ts:597` `launchAirToAir` (Track 1) | `remainingRounds = 0` | decrement |
| `PlayerAircraft.ts:756` `reloadWeapons` | `= 1` for all | restore capacity, clear `detached` |
| `physics/MassProperties.ts:19,30,89` | whole `massKg`/`dragPenalty` iff rounds > 0 | `storeMassKg(s)` / `storeDrag(s)`: detached 0; rack = rack + rounds; else as today. Without this an empty rack weighs nothing |
| `entities/Aircraft.ts:611-625`, `:644-655` jettison, lost wing | rounds = 0, drop one mesh | also set `detached` |
| `Aircraft.ts:146,284-295` | one mesh per hardpoint id | rack group with N child rounds |
| `Aircraft.ts:969-975` | whole mesh visible iff rounds > 0 | hide child rounds one by one; keep empty rack |
| `scene/hardpointFit.test.ts` | checks a single store | include rack offsets and ground clearance |
| `ui/LoadoutScreen.ts:37,478-486,742` | `WEAPON_OPTIONS` `count`, `remainingRounds: wSpec.rounds` | rack entries, built by `buildStore` |
| `App.ts:21-36` `storesForPreset` | missiles only, 1 round | unaffected (A-10 is not in multiplayer) |
| `data/weapons/netStores.ts:14-19` | one tuple per station | unchanged; peers draw one round |
| Weapon selection (`getSelectedMissileStore`) | first store with that id | take the station with most rounds, alternating sides, to limit roll asymmetry [ASSUMED design] |

Saved loadouts: the value stays a string per station (`persistence/Settings.ts:112-118` accepts strings up to 100 characters), so a rack is a key such as `mk82x3` and `Settings.ts` needs no change. Rack keys are **not** weapon ids and stay out of `WEAPON_IDS`.

New weapon ids `agm65d`, `agm65h`, `agm65e`, `gbu38`: append to `WEAPON_IDS` (`shared/registry/ids.ts:43-47`: `'aim9x', 'aim120b', 'aim260', 'r73', 'r77', 'agm65', 'aim9m', 'mk82', 'gbu12', 'cbu87', 'hydra70_he', 'hydra70_wp'`) **and** the missile or bomb catalog in the same commit, because `rosterCompleteness.test.ts` requires the two sets to match. Keep `agm65`. On the A-10, map a saved `agm65` to `agm65d`. `MaverickPage.ts:5,8-12` counts only `'agm65'`; count all four.

Wire safety: `MultiplayerTypes.ts:319,322` is `NetStore = [string, string, string]`, `MAX_NET_STORES = 24`; `validation.ts` rejects strings over 32 and rejects the whole state for a bad stores list (:217, :239). New ids and racks are compatible with one tuple per station. The A-10 is excluded from multiplayer anyway (`data/aircraft/catalog.ts:26`). No wire edits. [VERIFIED]

Masses (tuning values): `agm65` 210 kg, AIM-9X 85.3 kg, Mk-82 241 kg, GBU-12 275 kg are in code [VERIFIED: agm65.ts:8, aim9x.ts:8, bombs.ts:57,68]. AGM-65E 285 kg [CITED: .planning/research/STACK.md, sources conflict]. GBU-38 253.6 kg, GPS CEP 5 m [CITED: en.wikipedia.org/wiki/Joint_Direct_Attack_Munition]. LITENING pod 208 kg [CITED: en.wikipedia.org/wiki/LITENING]. Triple bomb rack 45 kg, triple Maverick launcher 210 kg, dual AIM-9 rail 25 kg [ASSUMED].

### Pattern 6: Station plan and limits

Station limits (`a10c_hardpoints.ts:22-32`): `W1`/`E1` 150 (`IR_MISSILE`), `W2`/`E2` 600, `W3`/`W4`/`E3`/`E4` 1000, `CL-L`/`CL`/`CL-R` 900. +y is right, so `W*` is the right wing. [VERIFIED]

| Item | Station | Check |
|---|---|---|
| Pod | `W2` (right outboard of the A-G stations) [ASSUMED mapping] | add the pod category to its `compatibleTypes` |
| 3x Maverick | `W3`, `E3` [ASSUMED mapping] | D: 3x210+210 = 840 fits 1000. E: 3x285+210 = 1065 does **not**, so D-17 hides it; offer 2x E |
| 3x Mk-82 | `W3 W4 E3 E4` | 768 kg fits 1000; not 600 |
| 2x AIM-9 | `E1`, `W1` | about 196 kg exceeds 150. **Raise `W1`/`E1` `maxStoreKg` to 250** |

External total: 7,260 kg (16,000 lb) [CITED: .planning/research/STACK.md]. Count pod and racks. There is no such field on `AircraftSpec`; add one. Show the running total, disable Fly (button text is `LAUNCH MISSION`, `LoadoutScreen.ts:724`) with the reason, and re-check inside the launch handler. Enforce `maxStoreKg` in the station option list.

### Pattern 7: Pod store, presets and menu

**Pod (D-15).** `a10c.ts:131` is `sensors: { radar: false, targetingPod: true }`; `CockpitController.ts:78` derives pod-fitted from it. [VERIFIED]
- Define the pod like fuel tanks: its own catalog (`data/weapons/pods.ts`), id `tgp` [proposed], **not** in `WEAPON_IDS`.
- Add a `'TARGETING_POD'` category to `WeaponCategory` (`types/aircraft.ts:70-79`), `netStores` `CATEGORIES`, and `buildStoreMesh`.
- `hasTargetingPod(spec, stores)`: for a spec whose pod is a store (add a sensor flag such as `targetingPodStore: true` on the A-10 only), require an attached pod store; otherwise keep the built-in behaviour. Other jets do not change.
- Gate on it: `tgpToggle`, HUD FLIR overlay (`HUD.ts:601-616`), sensor render, FLIR page, laser. Jettisoned or lost with the wing means `NO POD FITTED` immediately.
- `cockpit/A10CDisplays.test.ts` assumes a built-in pod; give its fixtures a pod store.

**Presets (D-14).** `presets.ts:16` is `'DOGFIGHT' | 'BALANCED' | 'BVR'`; the lobby imports these and `Settings.ts:145` validates them. Add a **separate** A-10 list (`TANK_KILLER`, `BOMBS`, `MIXED_CAS`, `AIR_TO_AIR`) and a `presetsFor(spec)` helper. Shared types stay unchanged, so the lobby and `Settings.ts` are untouched. `presets.test.ts:85` ("same load in every preset" for the A-10) must be rewritten; `:15` and `:54` run over the whole roster, so check them.

Suggested contents [ASSUMED]:

| Preset | E1 | E2 | E3 | E4 | CL-L/CL/CL-R | W4 | W3 | W2 | W1 |
|---|---|---|---|---|---|---|---|---|---|
| Tank killer | AIM-9 x2 | - | AGM-65D x3 | - | - | - | AGM-65D x3 | pod | - |
| Bombs | AIM-9 x2 | - | Mk-82 x3 | GBU-12 | GBU-38 / - / GBU-38 | GBU-12 | Mk-82 x3 | pod | - |
| Mixed CAS (default) | AIM-9 x2 | WP rockets | AGM-65D x2 | Mk-82 x3 | GBU-38 / - / - | GBU-12 | AGM-65E x2 | pod | - |
| Air-to-air | AIM-9 x2 | - | - | - | - | - | - | - | AIM-9 x2 |

D-14 says Tank killer is "Mavericks, gun"; the AIM-9 and pod in it follow D-15 and self-defence. Confirm.

**Menu.** Highlight previews only; a pure `diffLoadout(equipped, preview)` returns Added / Removed / Replaced per station; only Apply writes; mark Equipped; closing drops the preview. Today preset buttons apply at once (`LoadoutScreen.ts:370-393`), and the screen rebuilds its `innerHTML` on changes, so keep preview state in a class field. Station dropdown editing stays.

### Pattern 8: Phase 8 seam

```ts
// mission/cas/TaskingData.ts (proposed; owned by Phase 10)
interface CasTaskingSource { laserCode(): number | null; targetNED(): Vec3 | null }
```
`null` means: use the default code, and pod designation only. Phase 8's brief adapts into it; tests inject a fake. `FlightSession` passes it to the pod and JDAM.

**Flag:** no Phase 8 plan or context file contains "laser" (grep count 0 in all 7 files). The nine-line model needs a laser code, or D-10 / WPN-11 has no source. Ask the Phase 8 session to add it, or add one field after Phase 8 lands. A JTAC laser spot is Phase 11, so D-11 mismatch is testable here only with an injected mark.

### Pattern 9: Maverick, JDAM, MFD

**Seeker** (pure function): inputs are variant, eye, pod track or boresight, targets, range, 30 degree gimbal, line of sight, time of day, laser query. D/H: lock the pod track (vehicle or point); with no track, lock a vehicle within a few degrees of boresight. E: lock only `visibleLaser(code)`. Max range about 12 km (today `AGM_MAX_RANGE_M = 12000`, `AirToGroundRelease.ts:29`), minimum about 900 m [ASSUMED]. Quick follow-up: the next round re-runs the same rule, no extra state.

- Point shots: `updateAGMGuidance` (`AGMGuidance.ts:19-39`) drops a missing target to `COAST` toward `lastKnownTargetPos`, so `launch(id, state, '', 'player', point, [0,0,0], hp)` should fly to the point. Read, not run: write this test first.
- E in flight: give `updateAGMGuidance` the live spot; on loss hold the last point. The E round may coast to the last point; D-12 applies to GBU-12 only.
- Refusals: `LAUNCH_REFUSAL` (`CombatEvents.ts:22-30`) has `NO_LOCK, OUT_OF_RANGE, NO_STORES, WRONG_MODE, NO_RADAR_TRACK, NO_SEEKER_TARGET, NO_GROUND_TARGET`. Add `NO_SPOT` and `TOO_DARK`, map text in `AimingAids.ts:98-105`, and stop `PlayerAircraft.ts:564` collapsing every refusal to `NO_LOCK`.

**JDAM:** `gbu38` in `BOMB_SPECS` with a `guidance: 'GPS'` field; point fixed at release: pod track if the pod is designating, else 9-line target; HUD shows `POD` or `9-LINE`; refuse with neither. Reuse the steering law and CCRP consent (`PlayerAircraft.ts:491-522`). `AttackCues.ts:93` is `if (bomb && !bomb.laserGuided)`, and `:535` routes only `'BOMB'` to consent; include LGB and GPS bombs. `ccrpTarget()` (:468-471) returns only the pod point; it needs the source rule.

**MFD (D-08).** A-10 policy is `exclusive: true` with `pages: ['STORES', 'EW', 'FLIR', 'MAVERICK', 'DATALINK']`, left `'STORES'`, right `'EW'` (`CockpitController.ts:71-78`). On the edge where the selection becomes a Maverick: save the left page, set `MAVERICK`. If the right face already shows `MAVERICK`, set the right back to `EW` first (D-08: RWR stays right). On deselect: restore only if the left still shows `MAVERICK`; if the saved page is now on the right, use `STORES`. Put this in a small pure state holder and test it.

### Other jets (they share release code)

Only the A-10 and F-16C have AGM or LGB stations. [VERIFIED: hardpoint files read for both]

| Change | F-16C effect | Recommendation |
|---|---|---|
| LGB cone designation removed | GBU-12 no longer self-aims; needs pod lase (auto-lase covers last 10 s) | Accept, one code path |
| Maverick needs seeker `LOCK` | Cone launch replaced by pod track or boresight | Accept; `agm65` behaves like D |
| New lock/snap semantics | Lock toggles at crosshair; no 90 degree cone, no cycle-all | Accept for all jets (keyboard and pad as above) |
| F2 guidance fix | GBU-12 now hits | Accept |
| Rounds decrement | None without racks | - |

`AirToGroundRelease.test.ts` pins the cone behaviour and must be updated.

### Anti-patterns
- Two render targets or two passes per frame.
- Duplicate `hardpointId` entries for rack rounds: `storeMeshes` is a map and would leak meshes.
- Letting weapons read the pod's track directly for laser guidance. Always go through `Marks`.
- Adding rack or pod ids to `WEAPON_IDS`.
- Editing wire files.

## Don't Hand-Roll

| Problem | Don't build | Use instead |
|---|---|---|
| Terrain masking | New ray test | `hasTerrainLOS` + `LosCache` |
| Time to impact | New integrator | `predictBombImpact`, `bombAcceleration` |
| Release cue | New consent flow | `consentCcrp` / `stepCcrp`, `ccrpSolution` |
| Seeker picture | New renderer | Generalised `PodCamera` |
| Pad hold detection | New timers | The jettison hold pattern in `InputManager` |

## Persisted state

| Item | Action |
|---|---|
| `loadoutByAircraft['a10c']` with `agm65` or one round per station | Still loads; map `agm65` to `agm65d` |
| Saved key bindings | See the preferences trap in Pattern 2 |
| `lastLoadoutPreset` | Unchanged; A-10 preset ids are not written there |

## Common Pitfalls

1. **Saved bindings wiped** by a colliding new default. Extend the relocation list and test with F6-F9 occupied.
2. **Empty rack weighs nothing** because mass and drag are gated on rounds > 0.
3. **Laser one tick stale** or bombs never guiding, because the pod updates after weapons.
4. **False `MASKED` on ground points** from the 2 m clearance.
5. **Snap or symbology revealing hidden targets** (FLIR fallback blobs, `cycleTarget`, locked-vehicle live position).
6. **Cockpit view untested.** Check every new cue from the cockpit, not only the chase view (F3).
7. **Drag direction copied from `CockpitCamera`.**
8. **Wheel also stepping throttle** in pod mode.
9. **LGB test designates its own impact point and passes by luck.** Test offsets of 0, +/-150 m, +/-500 m and lateral, at several altitudes.

## Code Examples

### Bomb steering law (validated in a probe this session)

Zero-effort-miss steering, lateral to the flight path. Time-to-go from the vertical fall. `N = 3`, `cap = 30` m/s2 and `N = 4`, `cap = 40` both gave misses under 3.1 m over releases at 1500, 3000 and 5000 m with aim offsets up to 500 m, and also when steering only in the last 10 s from 50 m off. A version that used range / closing speed as time-to-go failed by kilometres from 3000 m and up. Probe was level flight, no wind, static target.

```ts
// Proposed weapons/laserGuidance.ts. Uses bombAcceleration (BombBallistics.ts:19-28).
export function steerAccel(spec: BombSpec, p: Vec3, v: Vec3, t: Vec3, N = 3, cap = 30): Vec3 {
  const r: Vec3 = [t[0] - p[0], t[1] - p[1], t[2] - p[2]]   // NED, r[2] > 0 means target below
  const speed = Math.hypot(v[0], v[1], v[2])
  if (r[2] <= 0 || speed < 1) return [0, 0, 0]
  const a = bombAcceleration(spec, p, v)
  const az = Math.max(1, a[2])
  const tgo = Math.max(0.5, (-v[2] + Math.sqrt(v[2] * v[2] + 2 * az * r[2])) / az)
  const zem: Vec3 = [0, 1, 2].map(i => r[i]! - v[i]! * tgo - 0.5 * a[i]! * tgo * tgo) as Vec3
  const u: Vec3 = [v[0] / speed, v[1] / speed, v[2] / speed]
  const along = zem[0] * u[0] + zem[1] * u[1] + zem[2] * u[2]
  const c: Vec3 = [0, 1, 2].map(i => N * (zem[i]! - along * u[i]!) / (tgo * tgo)) as Vec3
  const m = Math.hypot(c[0], c[1], c[2])
  return m > cap ? [c[0] * cap / m, c[1] * cap / m, c[2] * cap / m] : c
}
```
Keep the 60 s safety timeout in mind (`BombSystem.ts:221-226`); high releases must not exceed it.

### Pad handling in pod mode

```ts
// Proposed change inside InputManager.getControls, around lines 218-231.
if (pad) {
  roll = pad.leftX
  pitch = this.gpAxis.invertPitch ? pad.leftY : -pad.leftY
  if (podMode) {
    yaw = 0
    podSlewX = pad.rightX
    podSlewY = -pad.rightY            // push up looks up [ASSUMED convention]
  } else {
    yaw = pad.rightX
    this.throttle = clamp(this.throttle + pad.rightY * this.gpAxis.throttleRate * dt, 0, 1)
  }
  // existing keyboard overrides follow unchanged
}
```

## Suggested plan slices (MVP, each playable)

1. **Find and designate:** F1 fix, point track, raycast, masking, pod control mode and bindings, sensor zoom.
2. **Lase and bomb:** `Marks`, code entry, tasking seam, F2 fix, GBU-12 live spot, auto-lase, JDAM, F3 cockpit cues.
3. **Maverick:** ids and variants, seeker rule, SensorCamera second view, MFD switch, refusals.
4. **Loadout:** store builder, racks, pod as store, weight and limits, presets and preview menu.

Slice 4 touches the most shared files. Put the `storeMassKg` / `buildStore` groundwork before slice 3 if Maverick triples are wanted in its playtest.

## State of the Art

Nothing external changes the approach. `readRenderTargetPixelsAsync` in r165 allocates its own pixel buffer per call, so one in-flight read with a shared CPU buffer remains correct.

## Assumptions Log

| # | Claim | Risk if wrong |
|---|-------|---------------|
| A1 | Default laser code 1688; digit ranges | Cosmetic; wrong codes accepted |
| A2 | Rack masses 45 / 210 / 25 kg | Weight totals and station fit shift |
| A3 | Station mapping: pod `W2`, triple Maverick `W3`/`E3` | Realism only |
| A4 | Preset contents table | User may want different loads |
| A5 | TV usable at DAWN and DUSK | D-07 "daylight" reading |
| A6 | Zoom levels, slew rate, Maverick min/max range | Feel; tune in play |
| A7 | Contextual pad layout and F6-F9 / PageUp / PageDown | User preference; Phase 8 may take a key |
| A8 | NED-stabilised free slew after first input | Feel |
| A9 | Stick up looks up | May need an invert option |
| A10 | `raise W1/E1 to 250 kg` is acceptable | D-17 limits |

## Open Questions

1. **Laser code in the Phase 8 brief.** Absent from the plans. Recommendation: ask Phase 8 to add it; ship the default meanwhile.
2. **When exactly is `NO SPOT` amber?** Recommendation: a laser weapon or the seeker is selected and no matching spot is in view; amber when a spot with a different code is present.
3. **Which mouse button slews the pod?** "Click and drag" suggests left. Recommendation: accept left or right; a bezel hit wins.
4. **Pad layout** (hold L3, contextual D-pad). Confirm, and whether pad bindings must become remappable. Recommendation: no, out of scope.
5. **Do new pod semantics apply to other jets?** Recommendation: yes.
6. **May snap include friendly vehicles?** Recommendation: 9-line target, then visible RED only; manual lock can take anything.
7. **TD-box slewing without the pod** (09-SUMMARY mentions it for Phase 10). No Phase 10 decision or requirement asks for it. Recommendation: out of scope.

No `10-UI-SPEC.md` existed when this was written. Another session may add one; the planner should check.

## Environment Availability

| Dependency | Required by | Available | Version |
|---|---|---|---|
| Node | build, tests | yes | 22.20.0 |
| npm | scripts | yes | 11.12.1 |
| three | rendering | yes | 0.165.0 |
| vitest | tests | yes | 4.1.12 |

No external services. No missing dependencies.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.12 |
| Config file | `vitest.config.ts` (node environment, `src/**/*.test.ts`, setup `src/test/canvasStub.ts`) |
| Quick run command | `npx vitest run <changed test files>` |
| Full suite command | `npm run ci` (typecheck, lint, test), then `npm run build` |
| Baseline | `npx vitest run`: 147 files, 1615 passed, 1 skipped, 29 s (typecheck and lint not run) |

### Phase Requirements to Test Map
Test file names under `src/renderer/`.

| Req | Behaviour | Type | Command (`npx vitest run ...`) | Exists? |
|-----|-----------|------|--------------------------------|---------|
| WPN-10 | raycast hits terrain; lock vehicle vs point; mask by terrain, gimbal, body; resume; snap never picks hidden | unit | `avionics/TargetingPod.test.ts` | no |
| WPN-10 | pod mode holds pad yaw/throttle; keys still work | unit | `input/InputManager` tests | extend |
| WPN-10 | new defaults never wipe saved bindings | unit | `input/PilotPreferences.test.ts` | extend |
| WPN-10 | at most one sensor pass per frame, views alternate | unit, fake renderer | `scene/SensorCamera.test.ts` | no |
| WPN-03 | lock by variant, range, gimbal, daylight; point shot reaches the point | unit | `weapons/MaverickSeeker.test.ts`, `weapons/AGMGuidance.test.ts` | partly |
| WPN-03 | MFD switch and restore under exclusive policy | unit | `cockpit/A10CDisplays.test.ts` | extend |
| WPN-04, -11 | code match, mismatch, prefill, digit stepping | unit | `battlefield/Marks.test.ts` | no |
| WPN-07 | hits within 6 m across offsets and altitudes; coasts on loss; reacquires; auto-lase at 10 s | unit | `weapons/laserGuidance.test.ts` | no |
| WPN-09 | JDAM hits 9-line point; pod overrides; refused with neither | unit | `weapons/a10Weapons.test.ts` | extend |
| WPN-12 | F1: ground stores selectable with AIM-9s | unit | `weapons/a10Weapons.test.ts` | extend |
| WPN-12 | station limits, total weight, presets, diff, rack release/mass/jettison/reload | unit | `data/hardpoints/presets.test.ts`, `data/weapons/racks.test.ts` | partly |
| WPN-12 | one net tuple per station; rack model clearance | unit | `data/weapons/groundStores.test.ts`, `scene/hardpointFit.test.ts` | extend |

Manual only (in the running game): picture readability for IR and TV, drag and stick feel, distant terrain detail at narrow FOV, cockpit-view cues, preset menu flow.

### Sampling Rate
- **Per task commit:** the touched test files.
- **Per wave merge:** `npm run ci`.
- **Phase gate:** `npm run ci` and `npm run build` green before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `avionics/TargetingPod.test.ts`
- [ ] `battlefield/Marks.test.ts`
- [ ] `weapons/laserGuidance.test.ts`
- [ ] `weapons/MaverickSeeker.test.ts`
- [ ] `data/weapons/racks.test.ts`
- [ ] `scene/SensorCamera.test.ts`

## Security Domain

Local game; ASVS level 1.

| ASVS Category | Applies | Control |
|---|---|---|
| V2 Authentication | no | - |
| V3 Session | no | - |
| V4 Access control | no | - |
| V5 Input validation | yes | Catalog lookup for saved loadout and net store strings |
| V6 Cryptography | no | - |

| Threat | STRIDE | Mitigation |
|---|---|---|
| Edited `localStorage` loadout: unknown key, `__proto__`, over-weight | Tampering | `Object.hasOwn` lookup for rack/pod/weapon keys (`getLoadoutStore` indexes `MISSILE_SPECS[weaponId]` directly, `groundStores.ts:26-28`); re-check limits at launch |
| Malformed peer store tuples | Tampering | Existing length validation; `isWeaponCategory` filter in `NetworkAircraft.ts:95-105` |
| Stored strings reaching `innerHTML` | Tampering | Render names from the catalog, never the saved string |

## Sources

### Primary (HIGH)
- Source files cited by path and line above, read this session.
- Probe tests run this session from the session scratchpad (weapon cycling, current and proposed bomb steering). Not committed.

### Secondary (MEDIUM)
- `.planning/research/STACK.md`, `PITFALLS.md`, `ARCHITECTURE.md`, `FEATURES.md`.
- https://en.wikipedia.org/wiki/Joint_Direct_Attack_Munition
- https://en.wikipedia.org/wiki/LITENING

### Tertiary (LOW)
- https://forum.dcs.world/topic/211574-valid-laser-codes/

## Metadata

**Confidence breakdown:**
- Current behaviour: HIGH, read or run.
- Architecture: MEDIUM, proposed designs not yet built.
- Guidance law: MEDIUM-HIGH, probe-tested for level releases only.
- Masses, tuning, bindings: LOW.

**Research date:** 2026-12-21
**Valid until:** Phase 8 lands (re-check key bindings, `FlightSession.ts` line numbers and the brief model), otherwise about 30 days.
