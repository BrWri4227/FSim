# Phase 4: Aiming Aids - Research

**Researched:** 2026-12-17
**Domain:** Deterministic air-to-air aiming picture, target acquisition, camera assistance, and in-game release feedback
**Confidence:** HIGH for the repository seams; MEDIUM for final cue geometry and timings, which are explicitly planner discretion.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Default to the combined lead pipper and EEGS-style funnel. Offer a pipper-only mode.
- **D-02:** Provide a rebindable in-flight sight-mode switch and persist the selected mode.
- **D-03:** Distinguish out of range, in range, and best range (PK tier) using shape and color. Use compact labels when needed for clarity.
- **D-04:** Use modeled wingspan from the tracked aircraft automatically.
- **D-05:** On active track loss, clear the target-dependent gunsight cues, keep the fixed centre reticle, and display `NO TRACK`.
- **D-06:** Display `NO TRACK` briefly after the loss of an active track. Leave the fixed centre reticle visible after the label clears.
- **D-07:** Use a distinct edge indicator for the off-screen lead point, visually distinct from the target direction arrow and the on-screen pipper.
- **D-08:** Match the cockpit gunsight information in chase view, including the selected sight mode, range state, track-loss cue, and off-screen lead indicator. Adapt their placement to the chase camera.

### the agent's Discretion

Use the roadmap requirements and existing simulator conventions to shape auto-acquire priority, padlock controls, target marker presentation, and release refusal feedback. Choose the cue geometry, brief track-loss duration, and default key or button binding during planning.

### Deferred Ideas (OUT OF SCOPE)

None.
</user_constraints>

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AIM-01 | The lead-computing gunsight pipper is visible and correct in every cockpit HUD and in external/chase view | One `GunSight` already uses the same projectile helpers as live in-game projectiles; expose its solution as the one picture consumed by both renderers. [VERIFIED: src/renderer/physics/Ballistics.ts:4-9; src/renderer/weapons/GunSight.ts:39-65] |
| AIM-02 | Player sees a aim range cue (out of range / in range / best range (PK tier)) | Preserve the solver's existing tier calculation and render the same tier in each view. [VERIFIED: src/renderer/weapons/GunSight.ts:14-26] |
| AIM-03 | A target designator box marks the opponent, with an off-screen direction arrow when it is out of view | Build both cues from the active aiming target, separately from the predicted lead point; cockpit angle projection is already pure and testable. [VERIFIED: src/renderer/ui/HUDElements/angleProject.ts:21-31; src/renderer/cockpit/GlassHUD.ts:346-374] |
| AIM-04 | Dogfight auto-acquire locks the nearest opponent in the boresight cone without manual lock cycling | Make the existing nearest-in-cone selector own an explicit active aiming target and acquisition/loss lifecycle; do not make visual auto-acquire silently alter homing-projectile release rules. [VERIFIED: src/renderer/weapons/GunSight.ts:67-89; src/renderer/entities/PlayerAircraft.ts:449-473] |
| AIM-05 | Player can padlock the camera on a target (toggle and hold), with cycling and automatic break on loss | Extend the existing toggle path with hold and cycle actions, and feed the selected valid aiming target to the camera manager. [VERIFIED: src/renderer/input/InputManager.ts:253-283; src/renderer/camera/CameraManager.ts:157-184; src/renderer/FlightSession.ts:1456-1473] |
| AIM-06 | Every refused loadout release tells the player why (NO LOCK, OUT OF RANGE, NO STORES, WRONG MODE) | Normalize each refusal at the release boundary, publish it on the existing event/slot path, and render the slot in both HUDs. [VERIFIED: src/renderer/combat/CombatEvents.ts:21-28; src/renderer/entities/PlayerAircraft.ts:396-490; src/renderer/ui/combatFeedback.ts:67-71] |
| AIM-07 | An EEGS-style funnel gunsight with wingspan ranging is available | Retain modeled wingspan from the chosen target and select funnel vs pipper-only at rendering time; never add a separate range/projectile calculation. [VERIFIED: src/renderer/ui/HUD.ts:1144-1157; src/renderer/cockpit/GlassHUD.ts:288-304] |

## Summary

The simulator already has the hard part of AIM-01/02/07: `GunSight` solves drag- and gravity-aware lead using the same projectile helpers as the projectile simulation, then classifies one solution into range tiers. The exact declared values are `export type GunTier = 'FAR' | 'IN' | 'PK'`, and the lead result contains `target` and `tier`. [VERIFIED: src/renderer/weapons/GunSight.ts:14-20] The cockpit and chase HUD already consume that solution, but they independently decide geometry, animation, and visibility. The phase should turn the solution plus target-acquisition state into one render-neutral aiming picture, then make both display surfaces faithfully draw it.

Auto-acquisition and padlock must be distinct from release authority. Current `GunSight` can choose the nearest raw opponent inside its visual cone, while radar STT and homing projectile release have their own eligibility/range rules. [VERIFIED: src/renderer/weapons/GunSight.ts:74-89; src/renderer/avionics/Radar.ts:404-429; src/renderer/entities/PlayerAircraft.ts:449-473] Keeping visual acquisition separate prevents an aiming aid from creating a radar/datalink release solution or changing projectile behavior. Padlock can follow only the active, still-valid visual target and must clear immediately when that target is no longer valid.

Release refusal is the other incomplete seam. A local event already reaches `combatFeedback` and the shared HUD slot, but its current source-of-truth values are exactly `NO_RADAR_TRACK`, `NO_SEEKER_TARGET`, and `NO_GROUND_TARGET`; empty loadout items and master-arm/mode gates can still swallow input before an event. [VERIFIED: src/renderer/combat/CombatEvents.ts:21-28; src/renderer/entities/PlayerAircraft.ts:396-421] Phase 4 should add a player-facing normalized refusal classification at that single release boundary and draw it from the shared slot in both views.

**Primary recommendation:** Add a render-neutral, Track-1-owned aiming-picture/acquisition controller around `GunSight`; have cockpit and chase render only that state, while range/refusal decisions remain in simulation and release boundaries.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|--------------|----------------|-----------|
| Projectile lead, range tier, target validity | API / Backend (local simulation) | — | It must share live simulation inputs and never depend on a camera or canvas. [VERIFIED: src/renderer/weapons/GunSight.ts:39-65] |
| Automatic visual target selection and loss transition | API / Backend (local simulation) | Browser / Client | Simulation owns a stable active target; presentation receives the resulting state. |
| Pipper, funnel, target box, arrows, `NO TRACK` and refusal text | Browser / Client | — | Cockpit canvas and external overlay have different projection/placement but consume the same picture. [VERIFIED: src/renderer/cockpit/GlassHUD.ts:265-315; src/renderer/ui/HUD.ts:1130-1344] |
| Padlock state and camera pose | Browser / Client | API / Backend | Input/session chooses a valid target; `CameraManager` transforms the target into cockpit/external camera inputs. [VERIFIED: src/renderer/camera/CameraManager.ts:170-184] |
| Persisted sight display choice | Browser / Client | Storage | Settings already sanitize and persist local pilot choices. [VERIFIED: src/renderer/persistence/Settings.ts:121-155; src/renderer/persistence/Settings.ts:179-183] |
| Release refusal truth and event emission | API / Backend (local simulation) | Browser / Client | Only the loadout-release boundary knows whether a trigger was refused; UI must not infer it. [VERIFIED: src/renderer/entities/PlayerAircraft.ts:402-490] |

## Project Constraints (from AGENTS.md)

No `AGENTS.md` was present in the supplied read-only checkout. Project-defined skill directories were also absent; no additional project skill rules apply. [VERIFIED: checkout root and `.agents/skills`/`.codex/skills` inventory, 2026-12-17]

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Existing TypeScript simulation + `GunSight`/`Ballistics` | repository code | Canonical projectile lead and target selection | The solver explicitly shares projectile math with live in-game projectiles. [VERIFIED: src/renderer/physics/Ballistics.ts:4-9] |
| Existing Canvas/Three renderer surfaces | repository code | Cockpit combiner and external/chase presentation | Both surfaces already consume player state and can render the shared picture. [VERIFIED: src/renderer/cockpit/GlassHUD.ts:111-183; src/renderer/ui/HUD.ts:490-523] |
| Vitest | `^4.1.5` | Pure simulation/input/persistence regression tests | Existing project test runner. Quote: `"test": "vitest run"`. [VERIFIED: package.json:8-17; package.json:41-42] |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Three.js | `^0.165.0` | Existing camera/world projection only | Continue using it for external-screen projection; do not add a UI framework. Quote: `"three": "^0.165.0"`. [VERIFIED: package.json:23-26] |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Shared aiming-picture model | Separate cockpit and chase solvers | Rejected: duplicated projectile/range logic can drift from the projectile simulation and violate AIM-01. [VERIFIED: src/renderer/physics/Ballistics.ts:4-9] |
| Simulation-owned visual acquisition | Making UI/camera choose targets | Rejected: renderer timing and camera framing are not authoritative for loadout item/track state. |

**Installation:** No package installation is required or recommended.

## Package Legitimacy Audit

Not applicable. This phase uses repository code and already-installed dependencies only; it introduces no external package.

## Architecture Patterns

### System Architecture Diagram

```text
Input bindings / persisted mode
            |
            v
FlightSession tick --> PlayerAircraft / aiming controller
                          |       |             |
                          |       |             +--> active-target lost --> no-target picture + timed NO TRACK
                          |       +--> GunSight --> drag-aware lead + FAR/IN/PK
                          v
                 launch boundary --> LAUNCH_REFUSED event --> combat HUD slot
                          |
                          v
             render-neutral AimingPicture (no canvas / camera)
                    |                                |
                    v                                v
          GlassHUD body-angle projection      HUD chase camera projection
          pipper/funnel/box/edge cues         same state, chase placement
                    \                                /
                     +--> CameraManager padlock target
```

### Recommended Project Structure

```text
src/renderer/
├── weapons/AimingPicture.ts            # proposed pure state/selection/loss transition; Track 1 ownership
├── weapons/GunSight.ts                 # retain canonical lead calculation
├── ui/HUDElements/AimingAids.ts        # proposed reusable drawing helpers/adapters
├── cockpit/GlassHUD.ts                 # one cockpit draw call consuming picture
├── ui/HUD.ts                           # one chase draw call consuming picture
├── input/{ControlMapping,InputManager,PilotPreferences}.ts
├── persistence/Settings.ts
└── entities/PlayerAircraft.ts          # acquisition update and canonical launch refusal emission
```

The proposed paths are planning recommendations, not claims that the new files already exist. Existing ownership confines Track 1 to `weapons/GunSystem.ts`, `persistence/Settings.ts`, `weapons/AimingPicture.ts`, and `ui/combatFeedback.ts`; HUD files are append-only hot spots. [VERIFIED: .planning/ROADMAP.md, “Track Ownership Rules”]

### Pattern 1: One projectile source, two projection adapters

**What:** `GunSight` remains the only code that calls the aim lead solver. A new pure picture structure carries the current target, aim point, tier, target wingspan, selected sight mode, active/lost status, and refusal presentation state. Each renderer only projects and draws those data.

**When to use:** Every frame in cockpit and chase view. Keep camera-space conversion outside the model: cockpit uses body-axis angles, while chase uses the active Three camera.

**Evidence:** The gun solver says it shares `stepProjectile` physics with live in-game projectiles, and cockpit uses `boresightAngles` rather than the camera. [VERIFIED: src/renderer/physics/Ballistics.ts:4-9; src/renderer/ui/HUDElements/angleProject.ts:21-31]

### Pattern 2: Explicit visual-acquisition lifecycle

**What:** Choose the nearest eligible opponent in the boresight cone only when there is no explicit/cycled valid target; retain it while valid; emit exactly one loss transition when it becomes invalid; clear target-only symbology and leave the fixed centre reticle.

**When to use:** Dogfight visual acquisition, padlock targeting, target box, funnel/pipper and `NO TRACK` timing.

**Prescriptive priority:** explicit cycle selection → padlock target while valid → current valid visual acquisition → nearest eligible boresight target. This preserves user intent and prevents frame-to-frame target hopping. The exact cone/range should reuse the existing visual selector unless planning discovers a requirement conflict. The current declared constants are exactly `const ACQUIRE_RANGE_M = 2000` and `const ACQUIRE_CONE_DEG = 30`. [VERIFIED: src/renderer/weapons/GunSight.ts:7-9]

### Pattern 3: Refusal is an event, display is a projection

**What:** At every trigger path, return one normalized player-facing refusal before writing the existing event. The UI consumes `slots.combat.lastRefusal`; it never re-derives why a release failed.

**When to use:** no available loadout item, no target/lock, target outside allowed release envelope, or a selected mode/master-arm state forbids release.

**Evidence:** `combatFeedback` already writes the latest refusal to `slots.combat.lastRefusal`; exact slot shape is `lastRefusal?: { reason: LaunchRefusal; weaponId: string; t: number }`. [VERIFIED: src/renderer/ui/hudSlots.ts:20-26; src/renderer/ui/combatFeedback.ts:67-71]

### Anti-Patterns to Avoid

- **Second lead solver in `HUD.ts` or `GlassHUD.ts`:** it will eventually disagree with live drag/gravity rounds. Use `GunSight.solution` only. [VERIFIED: src/renderer/physics/Ballistics.ts:4-9]
- **Calling `Radar.lockSTT` simply because the pipper has a visual target:** that silently changes radar/homing projectile authorization. The visual aid may be acquired without turning it into a radar homing-projectile release track. [VERIFIED: src/renderer/avionics/Radar.ts:404-429; src/renderer/entities/PlayerAircraft.ts:449-473]
- **Clearing a lost target only in a renderer:** camera, cockpit, chase, and padlock will desynchronize. Clear it in the shared acquisition picture.
- **Showing the static `NO LOCK` timer for every failure:** its current HUD text is hard-coded `NO LOCK`, so it cannot meet all four AIM-06 explanations. [VERIFIED: src/renderer/ui/HUD.ts:1433-1436]
- **Adding controls without `neutralControls`, InputManager edge tests, and preference validation:** every producer must receive a safe default. [VERIFIED: src/renderer/input/neutralControls.ts:12-58; src/renderer/input/PilotPreferences.ts:19-41]

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Projectile path prediction | A new linear/intercept pipper | `solveGunLead` through `GunSight` | It already includes target acceleration, drag, gravity, iteration and live-projectile parity. [VERIFIED: src/renderer/physics/Ballistics.ts:84-192; src/renderer/weapons/GunSight.ts:54-65] |
| Cockpit body-frame projection | Ad-hoc canvas/camera trigonometry | `boresightAngles` and `HudProjection` | Existing pure helpers encode NED/body conventions and have unit tests. [VERIFIED: src/renderer/ui/HUDElements/angleProject.ts:21-80] |
| Camera target transforms | Per-view direct camera mutation in session | `CameraManager.setPadlockTarget` | It already converts the target for both cockpit and external cameras. [VERIFIED: src/renderer/camera/CameraManager.ts:170-184] |
| Release feedback plumbing | New callback/timer chain | `CombatEventBus` → `combatFeedback` → `HudTrackSlots` | Existing typed event path handles audio and shared HUD state. [VERIFIED: src/renderer/combat/CombatEvents.ts:36-82; src/renderer/ui/combatFeedback.ts:47-92] |

**Key insight:** The feature is principally a state-consistency problem, not a new projectile motion or graphics-library problem.

## Common Pitfalls

### Pitfall 1: Different pictures in cockpit and chase

**What goes wrong:** One view uses a smoothed or separately recomputed value and the other view shows a different pipper, tier, target, or mode.

**How to avoid:** Build one frame picture from `GunSight.solution`; allow render-only smoothing only if both views consume the same raw state and tests pin the mode/tier/loss transition. Chase projection may adapt placement but must not change the simulation value.

### Pitfall 2: Auto-acquire retargets every frame

**What goes wrong:** Two nearby opponents alternate as nearest, moving the pipper, target box and camera unpredictably.

**How to avoid:** Maintain an acquisition ID with deterministic precedence and a loss transition. Cycle action sets an explicit target; do not choose by array order when ranges tie—use a stable entity-id tiebreaker [ASSUMED].

### Pitfall 3: “Track loss” still leaks target-dependent cues

**What goes wrong:** `NO TRACK` appears while a funnel, pipper, target box, edge arrow, or padlock still follows a stale target.

**How to avoid:** Clear the shared picture first, then start the brief visual timer. The fixed centre reticle is drawn independently before target-specific cockpit cues. [VERIFIED: src/renderer/cockpit/GlassHUD.ts:166-183]

### Pitfall 4: Padlock has only a toggle

**What goes wrong:** The present `padlockToggle` edge cannot express the required hold mode, and camera state can survive a target loss.

**How to avoid:** Add distinct toggle/hold/cycle controls; resolve effective enablement from them once per tick and call `setPadlockTarget(null)` on loss. Current input returns only `padlockToggle`. [VERIFIED: src/renderer/input/InputManager.ts:253-283; src/renderer/input/InputManager.ts:348-394]

### Pitfall 5: Refusal text lies or disappears

**What goes wrong:** no loadout items returns before publication, or safe/wrong mode prevents `fireMissile` from reaching the release boundary; HUD always says `NO LOCK`.

**How to avoid:** Make the refusal classifier precede early returns and gates, publish one event per trigger edge, and map source reasons into the exact AIM-06 vocabulary before rendering. Current early return is `if (!store || store.remainingRounds <= 0) return`. [VERIFIED: src/renderer/entities/PlayerAircraft.ts:402-421]

## Code Examples

### Canonical update/render split

```ts
// Proposed structure; names are planning-level, not an existing API.
// Simulation tick: create/update one picture from the existing GunSight result.
const picture = aimingAids.update(simulationInputs)

// Renderer: project/draw only; no ballistic solve and no target selection.
drawAimingAids(projector, picture)
```

The non-negotiable source pattern is already present: `GunSight.update(...)` calls `solveGunLead(...)` and stores `this.solution`; HUDs read `player.gunSight.solution`. [VERIFIED: src/renderer/weapons/GunSight.ts:39-65; src/renderer/ui/HUD.ts:1130-1147; src/renderer/cockpit/GlassHUD.ts:265-276]

### Existing projection boundary

```ts
// Cockpit: body-axis/HUD texture projection, no active camera dependency.
const angles = boresightAngles(ownPosition, ownAttitude, worldPoint)
const pixel = projection.toPx(angles.azDeg, angles.elDeg)
```

This is a summarized use of the existing helper; its exact projection is `return { x: this.cx + azDeg * this.pxPerDegH, y: this.cy - elDeg * this.pxPerDegV }`. [VERIFIED: src/renderer/ui/HUDElements/angleProject.ts:56-59]

## State of the Art

| Existing condition | Phase-4 target condition | Impact |
|--------------------|--------------------------|--------|
| Aim lead exists but cockpit and chase implement their own presentation details | One simulation-owned picture drives both views | AIM-01/02/07 can be verified without visual physics drift. |
| Cockpit target box is STT-only | Visual acquisition can drive target designation and loss state | Meets dogfight readability without conflating visual target with radar authority. [VERIFIED: src/renderer/cockpit/GlassHUD.ts:174-183] |
| Padlock is toggle-only and resolves radar lock/cursor | Toggle + hold + cycling resolve the shared valid aiming target and break on loss | Meets AIM-05. [VERIFIED: src/renderer/FlightSession.ts:960-962; src/renderer/FlightSession.ts:1456-1473] |
| Refusals have technical codes and a static `NO LOCK` fallback | One normalized display reason per trigger refusal | Meets AIM-06. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Equal-range auto-acquire candidates should break ties by stable entity id. | Common Pitfalls | Minor cue ordering difference; add/adjust the deterministic test if product chooses another tie-break. |
| A2 | Visual auto-acquire should not set radar STT or grant a homing-projectile release solution. | Architecture Patterns | Product may explicitly want auto-STT; if so, plan must add radar validity/range behavior and homing projectile regression tests. |
| A3 | A single proposed `AimingPicture` module can represent all rendering needs without a second renderer-specific model. | Architecture Patterns | If both renderers need materially different state, split adapter data but retain one projectile/acquisition source. |
| A4 | Default bindings and brief `NO TRACK` duration are planner discretion and need human UX verification. | User Constraints | Keyboard conflicts/readability could require adjustment. |

## Open Questions

1. **Should visual auto-acquire create radar STT or only a visual aiming target?**
   - What we know: current lead selection works from raw opponents, while STT is the radar/homing projectile path. [VERIFIED: src/renderer/weapons/GunSight.ts:67-89; src/renderer/avionics/Radar.ts:404-429]
   - What's unclear: the phrase “locks automatically” does not specify radar authority.
   - Recommendation: plan visual-only acquisition first; retain existing manual radar lock and release authorization unless a human explicitly chooses auto-STT.

2. **Which default keys/buttons should own sight switch, padlock hold, and target cycle?**
   - What we know: current padlock is keyboard-only on `KeyM`; the standard controller map has no free buttons. Quote: `padlock: 'KeyM'`. [VERIFIED: src/renderer/input/ControlMapping.ts:91-93; src/renderer/input/ControlMapping.ts:125-153]
   - Recommendation: choose keyboard defaults during planning, make them rebindable, and do not over-allocate the standard gamepad map without a human binding decision.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|-------------|-----------|---------|----------|
| Node.js | Typecheck and Vitest | ✓ | `v22.20.0` | — |
| npm | Test/build commands | ✓ | `11.12.1` | — |
| Existing node_modules in supplied checkout | Existing test suite | ✓ | present in checkout inventory | `npm ci` only if a future executor lacks dependencies |

**Missing dependencies with no fallback:** None identified.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest `^4.1.5` [VERIFIED: package.json:41-42] |
| Config file | `vitest.config.ts` [VERIFIED: vitest.config.ts:1-11] |
| Quick run command | `npm run test -- --runInBand` is **not** appropriate for Vitest; use `npx vitest run <test-files>` [ASSUMED: CLI filter syntax should be confirmed in the executor environment] |
| Full suite command | `npm run ci` [VERIFIED: package.json:12-17] |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AIM-01 | Same `GunSight` solution projects to both render adapters; crossing target produces lead | unit + rendering-adapter | `npx vitest run src/renderer/weapons/GunSight.test.ts src/renderer/ui/HUDElements/AimingAids.test.ts` | ❌ Wave 0 |
| AIM-02 | Tier boundaries produce distinct out/in/high-Pk presentation state | unit | `npx vitest run src/renderer/weapons/GunSight.test.ts` | ❌ Wave 0 |
| AIM-03 | on-screen box; off-screen target arrow; independent off-screen lead indicator | unit + canvas-spy adapter | `npx vitest run src/renderer/ui/HUDElements/AimingAids.test.ts` | ❌ Wave 0 |
| AIM-04 | nearest eligible boresight candidate selected; precedence and loss are deterministic | unit | `npx vitest run src/renderer/weapons/AimingPicture.test.ts` | ❌ Wave 0 |
| AIM-05 | toggle/hold/cycle input edges and target-loss release reach CameraManager | unit/integration | `npx vitest run src/renderer/input/InputManager.test.ts src/renderer/camera/CameraManager.test.ts` | Input file ✅; camera coverage needs check/Wave 0 |
| AIM-06 | each normalized refusal is emitted once and written to the HUD slot | unit/tracer | `npx vitest run src/renderer/ui/combatFeedback.test.ts src/renderer/entities/PlayerAircraft.test.ts` | feedback ✅; release-classifier coverage ❌ Wave 0 |
| AIM-07 | mode persistence/sanitization, funnel uses selected aircraft wingspan, pipper-only hides rails | unit | `npx vitest run src/renderer/persistence/Settings.test.ts src/renderer/ui/HUDElements/AimingAids.test.ts` | Settings ✅; aiming adapter ❌ Wave 0 |

### Sampling Rate

- **Per task commit:** focused Vitest files plus `npm run typecheck`.
- **Per wave merge:** `npm run ci`.
- **Phase gate:** full suite green, then desktop manual scenario in cockpit and chase view.

### Wave 0 Gaps

- [ ] `src/renderer/weapons/AimingPicture.test.ts` — acquisition priority, stable loss transition, no stale target state (AIM-03/04/05).
- [ ] `src/renderer/ui/HUDElements/AimingAids.test.ts` — shared-picture rendering contract, mode, tier, on-/off-screen cue distinction (AIM-01/02/03/07).
- [ ] Add release-boundary tests that assert exact normalized AIM-06 outcomes, including empty loadout slot and master-arm/wrong-mode gate.
- [ ] Extend `InputManager.test.ts` and `Settings.test.ts` for new rebind/persistence fields.
- [ ] Manual desktop checklist: verify the displayed pipper against actual tracers in cockpit and chase, loss/`NO TRACK`, edge-indicator distinction, padlock toggle/hold/cycle/break, and all four refusal messages. Canvas pixels alone cannot establish flight readability.

## Security Domain

Security enforcement is enabled. Quote: `"security_enforcement": true`. [VERIFIED: .planning/config.json]

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No | Local single-player UI state; no new identity boundary. |
| V3 Session Management | No | No session/wire change is in Phase 4 scope. |
| V4 Access Control | No | No privileged operation is added. |
| V5 Input Validation | Yes | Sanitize persisted sight-mode values and validate rebinding through existing preference restore/`validKey` path. [VERIFIED: src/renderer/persistence/Settings.ts:121-152; src/renderer/input/PilotPreferences.ts:16-41] |
| V6 Cryptography | No | No cryptographic material or protocol is added. |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Corrupt/hand-edited local settings create invalid mode | Tampering | Add allow-list sanitation with a safe default, following `oneOf` in Settings. [VERIFIED: src/renderer/persistence/Settings.ts:121-152] |
| Invalid rebind prevents controls or collides with a reserved action | Denial of service | Preserve existing `validKey` and uniqueness validation. [VERIFIED: src/renderer/input/PilotPreferences.ts:16-37] |
| UI state falsely authorizes a loadout item | Elevation of privilege / Tampering | Keep range/mode/loadout item decision in PlayerAircraft release boundary; renderers only display event state. [VERIFIED: src/renderer/entities/PlayerAircraft.ts:402-490] |

## Sources

### Primary (HIGH confidence)

- [Repository source: Ballistics](../../../../.codex/worktrees/phase-2-plan/FSim/src/renderer/physics/Ballistics.ts) — live projectile parity and gun-lead behavior.
- [Repository source: GunSight](../../../../.codex/worktrees/phase-2-plan/FSim/src/renderer/weapons/GunSight.ts) — lead solution, tiers, and current auto-selection.
- [Repository source: PlayerAircraft](../../../../.codex/worktrees/phase-2-plan/FSim/src/renderer/entities/PlayerAircraft.ts) — tick order, radar update, gunsight update, and release-refusal seam.
- [Repository source: GlassHUD / HUD](../../../../.codex/worktrees/phase-2-plan/FSim/src/renderer/cockpit/GlassHUD.ts) — existing cockpit/chase drawing seams.
- [Repository planning: CONTEXT and REQUIREMENTS](../../../../.codex/worktrees/phase-2-plan/FSim/.planning/phases/04-aiming-aids/04-CONTEXT.md) — locked user decisions and requirement boundary.

### Secondary (MEDIUM confidence)

- None. This research is repository implementation research; no external library/API claim is needed.

### Tertiary (LOW confidence)

- Assumptions A1–A4 above; they require planner/human confirmation where they affect UX or authority.

## Metadata

**Confidence breakdown:**

- Standard stack: HIGH — no dependency change; existing solver, renderers, persistence, inputs, and tests were read this session.
- Architecture: HIGH — current data/control paths were traced in source.
- Pitfalls: HIGH for identified existing early-return/static-message seams; MEDIUM for visual ergonomics and binding choices.

**Research date:** 2026-12-17
**Valid until:** 2027-01-16 for repository seam analysis; refresh after Phase 3 or target/radar refactors land.
