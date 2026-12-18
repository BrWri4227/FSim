# Phase 4: Aiming Aids - Pattern Map

**Mapped:** 2026-12-17
**Files analyzed:** 15 planned/new or modified files
**Analogs found:** 14 / 15

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `src/renderer/weapons/AimingPicture.ts` | service/model | transform + event-driven state | `src/renderer/weapons/GunSight.ts` | role-match |
| `src/renderer/weapons/GunSight.ts` | service | request-response/transform | itself | exact |
| `src/renderer/ui/HUDElements/AimingAids.ts` | utility/component | transform/render adapter | `src/renderer/ui/HUDElements/TargetGeometry.ts` | role-match |
| `src/renderer/ui/HUDElements/AimingPicture.test.ts` | test | transform | `src/renderer/ui/HUDElements/angleProject.test.ts` | role-match |
| `src/renderer/weapons/AimingPicture.test.ts` | test | event-driven state | `src/renderer/ui/HUDElements/TargetGeometry.test.ts` | role-match |
| `src/renderer/cockpit/GlassHUD.ts` | component | request-response/render | existing file | exact |
| `src/renderer/ui/HUD.ts` | component | request-response/render | existing file | exact |
| `src/renderer/input/InputManager.ts` | controller/utility | event-driven input | existing file | exact |
| `src/renderer/input/neutralControls.ts` | utility/config | transform/defaulting | existing file | exact |
| `src/renderer/input/PilotPreferences.ts` | config/store | CRUD/persistence | existing file | exact |
| `src/renderer/persistence/Settings.ts` | config/store | CRUD/persistence | existing file | exact |
| `src/renderer/camera/CameraManager.ts` | service | request-response | existing file | exact |
| `src/renderer/FlightSession.ts` | controller | event-driven tick | existing file | exact |
| `src/renderer/entities/PlayerAircraft.ts` | service/controller | request-response/event-driven | existing release boundary | exact |
| `src/renderer/ui/combatFeedback.ts` | component/adapter | event-driven | existing file | exact |

## Pattern Assignments

### `src/renderer/weapons/AimingPicture.ts` (service/model, transform + event-driven)

**Analog:** `src/renderer/weapons/GunSight.ts` (tracked; lines 29-89).

Preserve a render-neutral state boundary. `GunSight.update(dt, own, enemies, gun, lockedId, selectedId)` selects an explicit locked/selected target first (lines 39-51, 78-81), then computes the canonical lead with `solveGunLead` (lines 54-64). The new picture should own acquisition identity, validity/loss transition, sight mode, target/lead points, tier, wingspan, and `NO TRACK` timing, but must not call canvas or camera APIs. Reuse the existing selector constants and semantics (`ACQUIRE_RANGE_M = 2000`, `ACQUIRE_CONE_DEG = 30`, lines 7-9, 83-88) and stable explicit-target precedence.

**Core excerpt** (copy the ownership shape, not a second solver):
```ts
const target = gun ? this.pickTarget(own, enemies, gun, lockedId, selectedId) : null
if (!gun || !target) {
  this.solution = null
  this.targetId = null
  return
}
const lead = solveGunLead({ /* explicit simulation state */ })
this.solution = lead ? { ...lead, target, tier: gunTier(lead, gun) } : null
```

**Do not copy:** renderer-side target selection or a second projectile calculation. `GunSight.solution` is the single source read by both HUDs.

### `src/renderer/weapons/GunSight.ts` (service, request-response/transform)

**Analog:** existing implementation, lines 14-26 and 39-65.

Retain `GunTier = 'FAR' | 'IN' | 'PK'` and `gunTier()` thresholds (lines 14-26). Keep `solveGunLead` inputs identical to live projectile math (lines 55-63); only expose/extend state for the shared picture. Tests should pin tier boundaries and target-loss clearing without changing the solver contract.

### `src/renderer/ui/HUDElements/AimingAids.ts` (utility/component, transform/render adapter)

**Analog:** `src/renderer/ui/HUDElements/TargetGeometry.ts` (lines 1-7, 36-79) and `src/renderer/ui/HUDElements/angleProject.ts` (lines 21-31, 56-59).

Follow the pure-helper convention: explicit vectors/angles in, plain cue geometry out, no Canvas or Three dependency. `TargetGeometry` documents frame-agnostic NED math and returns deterministic records; `angleProject` supplies the cockpit body-angle projection. Aiming helpers should return pipper/rails, target-box, target-direction arrow, and distinct off-screen lead-edge indicator, with tier/mode determining style only at the adapter boundary.

**Cockpit projection excerpt** (`GlassHUD.ts:271-276`):
```ts
const a = boresightAngles(s.positionNED, s.attitudeQuat, lead.aimPointNED)
if (!a.ahead) return
const inView = P.inFov(a.azDeg, a.elDeg, 0.5)
const { x, y } = inView ? P.toPx(a.azDeg, a.elDeg) : P.clampToEdge(a.azDeg, a.elDeg)
```

**Funnel excerpt** (`GlassHUD.ts:288-303`):
```ts
const span = Math.max(4, lead.target.spec.mass.wingspanM)
const halfPx = (rangeM: number) => Math.atan2(span / 2, rangeM) * (180 / Math.PI) * P.pxPerDegH
```
Use modeled wingspan; pipper-only mode suppresses rails, not the canonical lead.

### `src/renderer/cockpit/GlassHUD.ts` and `src/renderer/ui/HUD.ts` (components, request-response/render)

**Analogs:** themselves. These are append-only hot spots per roadmap ownership rules; add one draw call/delegation rather than duplicate state logic.

Cockpit draws the fixed centre reticle independently (`GlassHUD.ts:166-172`), then target cues and gunsight (`174-183`), so target loss can clear all target-dependent cues while preserving the cross. Existing gunsight rendering reads `player.gunSight.solution`, checks rounds, projects `lead.aimPointNED`, colors FAR amber vs IN/PK green, and uses PK line width (`265-314`). Existing chase rendering follows the same source and uses camera projection plus target wingspan (`HUD.ts:1136-1157`). Both should consume the same `AimingPicture`; only projection/placement differs.

The current HUD’s static inhibit text is `NO LOCK` (`HUD.ts:1433-1436`); replace/augment it with the shared `slots.combat.lastRefusal.reason` mapping, without inferring release truth in the renderer.

### `src/renderer/input/InputManager.ts` and `src/renderer/input/neutralControls.ts` (controller/utility, event-driven/defaulting)

**Analogs:** existing files. InputManager reads preference keys, combines keyboard/gamepad, and computes one-shot edges (`InputManager.ts:253-287`), including `padlockEdge`. Add sight-mode, padlock hold, and cycle actions with the same held-vs-edge distinction and update previous-state fields every frame. Add every new `ControlInputs` field to `neutralControls` with `false` defaults (`neutralControls.ts:12-57`) so AI/tests remain safe.

### `src/renderer/input/PilotPreferences.ts` (config/store, CRUD/persistence)

**Analog:** existing file, lines 5-7 and 16-41.

Add rebindable actions to `defaults`, derive `Action`/`actions` from that map, and preserve `validKey` plus uniqueness validation (`restore` lines 33-37). Persist via the existing `persist()` path (line 41); no ad-hoc storage key.

### `src/renderer/persistence/Settings.ts` (config/store, CRUD/persistence)

**Analog:** existing sanitizer/save flow, lines 121-155 and 179-183.

Add sight mode to `PilotSettings` and sanitize with `oneOf(value, allowedModes, fallback)` (lines 129-143, 150-152). `loadSettings()` must always return sanitized data, and `saveSettings()` must shallow-merge then sanitize before `writeJSON` (179-183). Treat local storage as untrusted input.

### `src/renderer/camera/CameraManager.ts` and `src/renderer/FlightSession.ts` (service/controller, request-response + event-driven)

**Analogs:** existing padlock seam. `CameraManager.togglePadlock()` flips state and clears target when disabled (`157-163`); `setPadlockTarget(null)` clears both cockpit and external camera, while a valid target transforms NED to cockpit body axes and chase world space (`170-184`). Extend this for hold/cycle, always feeding the active valid aiming target and calling `setPadlockTarget(null)` on loss. Session should resolve target precedence once per tick, not make either renderer choose.

### `src/renderer/entities/PlayerAircraft.ts` (service/controller, request-response/event-driven)

**Analog:** release boundary, lines 396-490.

Keep refusal truth at the trigger boundary. `fireMissile()` delegates category-specific work, sets the inhibit timer, and calls `emitLaunchRefused` when a refusal returns (`402-421`). `launchAirToAir()` distinguishes radar release-track absence from seeker target absence (`449-465`), then emits release only after a valid target (`467-473`). Add normalized player-facing `NO LOCK`, `OUT OF RANGE`, `NO STORES`, and `WRONG MODE` classification before early returns/gates; do not make HUD infer it.

### `src/renderer/ui/combatFeedback.ts` (adapter, event-driven)

**Analog:** existing event subscription, lines 47-71.

Subscribe to `LAUNCH_REFUSED`, filter `localShooterId`, play `LAUNCH_REFUSED`, and write `{ reason, weaponId, t }` to the shared combat slot (`67-71`). Keep this as the single event-to-HUD handoff; both HUDs already share the slot object via `hudSlots.ts:1-16`.

### Tests (`AimingPicture.test.ts`, `AimingAids.test.ts`, input/settings/release tests)

**Analogs:** `TargetGeometry.test.ts`, `angleProject.test.ts`, `InputManager.test.ts`, `Settings.test.ts`, and `combatFeedback.test.ts` (all tracked). Follow the pure-function fixture style for geometry/acquisition and assert exact state transitions. Extend existing input/settings tests for edge detection, unique valid rebinds, and allow-listed mode persistence. Extend combat/player tests to assert one normalized refusal per trigger edge, including empty loadout slot and wrong-mode cases.

## Shared Patterns

### One simulation picture, two projection adapters
**Sources:** `GunSight.ts:39-65`, `GlassHUD.ts:265-314`, `HUD.ts:1136-1157`
**Apply to:** `AimingPicture.ts`, both HUDs, `AimingAids.ts`.
The solver/state is simulation-owned; cockpit uses body-axis `boresightAngles` while chase uses camera projection. Neither renderer recomputes lead, range tier, target acquisition, or wingspan.

### Fixed centre reticle and target-loss lifecycle
**Source:** `GlassHUD.ts:166-183`
**Apply to:** aiming picture and both renderers.
Draw the fixed centre reticle independently, clear target-dependent cues on loss, then show timed `NO TRACK`; release padlock through the shared camera seam.

### Sanitized persisted/rebound user state
**Sources:** `Settings.ts:121-155`, `PilotPreferences.ts:16-41`
**Apply to:** sight mode and new controls.
Allow-list modes, validate key syntax and uniqueness, and fall back safely on corrupt local data.

### Typed refusal event to shared HUD slot
**Sources:** `PlayerAircraft.ts:402-490`, `combatFeedback.ts:67-71`, `hudSlots.ts:20-26`
**Apply to:** all release refusal paths and both HUDs.
Classify at release authority, publish once, and render the slot; never infer authorization from visual cues.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `src/renderer/weapons/AimingPicture.ts` | service/model | event-driven state | No existing shared aiming-picture lifecycle exists; compose from `GunSight` and existing camera/input seams. |

## Metadata

**Analog search scope:** `src/renderer/weapons`, `src/renderer/ui`, `src/renderer/ui/HUDElements`, `src/renderer/cockpit`, `src/renderer/input`, `src/renderer/persistence`, `src/renderer/camera`, `src/renderer/entities`, `src/renderer/FlightSession.ts`
**Tracked-source gate:** all named analogs were verified with `git ls-files`; no `.gsd` mirror paths used.
**Pattern extraction date:** 2026-12-17
