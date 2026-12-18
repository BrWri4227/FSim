---
phase: 04
slug: aiming-aids
status: planned
nyquist_compliant: true
wave_0_complete: false
ui_gate: nonblocking
ui_spec: none
---

# Phase 4 Validation

## Nyquist task coverage

Every behavior-producing task starts with a failing focused test and carries an automated command. Missing suites are created by the leading tracer that first needs them; no production task is left with a manual-only gate.

| Plan / task | Requirements / decisions | Test created or extended | Targeted verification |
| --- | --- | --- | --- |
| 04-01 T1 | AIM-01, AIM-02, AIM-03, AIM-07; D-01, D-03, D-04 | `src/renderer/ui/HUDElements/AimingAids.test.ts` | `npx vitest run src/renderer/ui/HUDElements/AimingAids.test.ts src/renderer/physics/Ballistics.test.ts` |
| 04-01 T2 | AIM-02, AIM-04 | `src/renderer/weapons/AimingPicture.test.ts`, `src/renderer/weapons/GunSight.test.ts` | `npx vitest run src/renderer/weapons/AimingPicture.test.ts src/renderer/weapons/GunSight.test.ts src/renderer/physics/Ballistics.test.ts` |
| 04-02 T1 | AIM-01, AIM-02, AIM-03, AIM-07; D-07, D-08 | `src/renderer/ui/HUDElements/AimingAids.test.ts` | `npx vitest run src/renderer/ui/HUDElements/AimingAids.test.ts src/renderer/weapons/AimingPicture.test.ts` |
| 04-02 T2 | D-05, D-06, D-08 | `src/renderer/weapons/AimingPicture.test.ts`, `src/renderer/ui/HUDElements/AimingAids.test.ts` | `npx vitest run src/renderer/weapons/AimingPicture.test.ts src/renderer/ui/HUDElements/AimingAids.test.ts` |
| 04-03 T1 | AIM-07; D-01, D-02 | `src/renderer/FlightSession.aimingAids.test.ts` | `npx vitest run src/renderer/FlightSession.aimingAids.test.ts src/renderer/weapons/AimingPicture.test.ts` |
| 04-03 T2 | D-01, D-02 | `src/renderer/persistence/Settings.test.ts` | `npx vitest run src/renderer/persistence/Settings.test.ts` |
| 04-03 T3 | D-02 | `src/renderer/input/PilotPreferences.test.ts`, `src/renderer/input/InputManager.test.ts` | `npx vitest run src/renderer/input/PilotPreferences.test.ts src/renderer/input/InputManager.test.ts` |
| 04-04 T1 | AIM-04, AIM-05 | `src/renderer/FlightSession.padlock.test.ts` | `npx vitest run src/renderer/FlightSession.padlock.test.ts src/renderer/input/InputManager.test.ts` |
| 04-04 T2 | AIM-04, AIM-05; D-05 | `src/renderer/camera/CameraManager.test.ts`, `src/renderer/weapons/AimingPicture.test.ts` | `npx vitest run src/renderer/weapons/AimingPicture.test.ts src/renderer/camera/CameraManager.test.ts src/renderer/FlightSession.padlock.test.ts src/renderer/input/InputManager.test.ts` |
| 04-05 T1 | AIM-06 | `src/renderer/ui/combatFeedback.test.ts` | `npx vitest run src/renderer/ui/combatFeedback.test.ts src/renderer/weapons/AirToGroundRelease.test.ts` |
| 04-05 T2 | AIM-06 | `src/renderer/ui/HUDElements/AimingAids.test.ts`, `src/renderer/ui/combatFeedback.test.ts` | Focused Phase 4 command followed by inherited Phase 3 regressions and release commands in `04-05-PLAN.md` |

## Requirement evidence map

| Requirement | Automated evidence | Simulator evidence |
| --- | --- | --- |
| AIM-01 | One `GunSight` solution is passed through AimingPicture and both renderer adapters; a crossing target pins non-boresight lead against Projectile motion. | UAT 1 compares pipper with actual tracer stream in cockpit and chase. |
| AIM-02 | GunSight boundary cases and adapter style records distinguish FAR, IN, and PK by shape and color. | UAT 1 observes all three states during closure. |
| AIM-03 | Pure geometry tests distinguish on-screen target box, target-direction chevron, and lead-edge indicator. | UAT 2 drives the opponent and lead point independently off screen. |
| AIM-04 | Stable nearest-in-cone acquisition, tie-breaking, retention, loss, and radar non-mutation are exercised. | UAT 2 verifies acquisition without manual radar cycling. |
| AIM-05 | Input/session/camera tests cover toggle, hold, cycle, wrap, and same-frame break in both view transforms. | UAT 4 exercises KeyM/F4/F5 and destroys/loses the target. |
| AIM-06 | The PlayerAircraft/CombatEventBus/combatFeedback production harness asserts one exact normalized reason for each refusal and no release/loadout item spend. | UAT 5 produces NO LOCK, OUT OF RANGE, NO STORES, and WRONG MODE in both views. |
| AIM-07 | Mode, persistence, sanitizer, wingspan rails, and pipper-only suppression are covered. | UAT 1 and UAT 3 check funnel fit and restart persistence. |

## Sampling and release gates

- Per task: run the task's focused Vitest command and `npm run typecheck` where production interfaces change.
- Per plan: run the combined focused command in the plan's `<verification>` block.
- Final plan: run the complete Phase 4 focused set, then reuse all four Phase 3 `prior_verify_commands` verbatim.
- Release: run `npm run ci`, `npm run build`, and `npm run build:server` after every Phase 4 implementation plan has landed.
- Boundary: the final diff must not contain `src/shared/network/MultiplayerTypes.ts`, network `validation.ts`/`serialization.ts`, `src/server/GameServer.ts`, `src/renderer/network/MultiplayerClient.ts`, or a `PROTOCOL_VERSION` change. Those remain Phase 13 work.
- Phase 3 preservation: `.planning/phases/03-dogfight-ai-difficulty-tiers/03-UAT.md` remains `status: complete` with 3 passed, 0 issues. Phase 4 execution must not edit or reopen it.

## Simulator UAT scenarios

These are Phase 4 checks. Record their results in a new Phase 4 UAT artifact after automated release gates pass; do not append them to Phase 3 UAT.

### 1. Projectile pipper, funnel, and range states in both views

Fly a crossing 1v1 with tracers visible. In cockpit and chase, put the fixed centre reticle on the pipper and hold the trigger briefly. The tracers converge on the tracked opponent rather than the current line of sight. During closure, FAR, IN, and PK are distinguishable by shape as well as color. Combined mode shows rails that fit the actual target wingspan; pipper-only hides only the rails. Switching view does not change target, range state, or solution.

### 2. Auto-acquire, target/lead edge cues, and track loss

Approach two opponents inside visual range without cycling radar lock. The nearest opponent inside the boresight cone acquires and remains stable. Move the target off screen while the predicted lead is on screen, then reverse the geometry: the TGT direction chevron and LEAD edge indicator remain unmistakably different. Defeat or lose the active opponent. All target-dependent cues disappear immediately, the fixed centre reticle remains, and both views show `NO TRACK` briefly and then clear it.

### 3. Sight-mode rebind and persistence

Press F3 once and hold it; the picture changes once, not repeatedly. Rebind the action to another valid free key and repeat. Restart the application and start another mission. The last selected mode returns. Restore F3 if desired.

### 4. Padlock toggle, hold, cycle, and automatic break

With two eligible opponents, use KeyM toggle, F4 hold/release, and F5 cycle in cockpit and chase. Cycling wraps predictably and never changes radar STT or homing-projectile release track. Losing/defeating the selected target releases the camera immediately. Auto-acquire resumes when another opponent enters the boresight cone.

### 5. Exact release-refusal reasons

In either view, produce each condition deliberately: fire without a usable lock, fire with a known target outside the selected homing projectile range, fire after exhausting compatible loadout items, and fire with master arm safe/wrong release mode. Observe exact messages `NO LOCK`, `OUT OF RANGE`, `NO STORES`, and `WRONG MODE`, one sound/message per trigger edge, no loadout item expenditure, and the same text in cockpit and chase.

## Nonblocking UI safety gate

No `UI-SPEC.md` was produced for this phase. The UI gate is therefore nonblocking: automated geometry/state tests remain authoritative for correctness, while UAT records readability against sky/terrain, cue overlap, and control ergonomics. A visual issue found in UAT becomes a Phase 4 gap; it does not erase passing simulation/authority regressions.

## Multi-source coverage audit

| SOURCE | ID | Feature / constraint | Plan | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| GOAL | — | Find, track, and tag a close-range opponent with cues that agree with real projectile motion | 04-01..04-05 | COVERED | Canonical solver, two renderers, acquisition/camera controls, refusal feedback, release/UAT. |
| REQ | AIM-01 | Correct pipper in every cockpit and chase | 04-01, 04-02 | COVERED | One GunSight solution, two projection adapters. |
| REQ | AIM-02 | FAR / IN / high-Pk range cue | 04-01, 04-02 | COVERED | Boundary tests plus shape/color parity. |
| REQ | AIM-03 | Target box and off-screen direction arrow | 04-01, 04-02 | COVERED | Shared target cue and distinct edge geometry. |
| REQ | AIM-04 | Nearest boresight auto-acquire | 04-01, 04-04 | COVERED | Stable visual selection, deterministic tiebreak, no radar mutation. |
| REQ | AIM-05 | Padlock toggle/hold/cycle/break | 04-04 | COVERED | Input, session, camera, loss lifecycle. |
| REQ | AIM-06 | Four exact refusal reasons | 04-05 | COVERED | Authoritative classifier, event slot, both HUDs. |
| REQ | AIM-07 | EEGS-style wingspan funnel | 04-01, 04-03 | COVERED | Combined default, pipper-only, modeled wingspan, persistence. |
| CONTEXT | D-01 | Combined default plus pipper-only | 04-01, 04-03 | COVERED | Picture mode and reachable persisted switch. |
| CONTEXT | D-02 | Rebindable in-flight switch, persisted | 04-03 | COVERED | F3 default through preferences/input/settings/session. |
| CONTEXT | D-03 | Shape and color range states | 04-01 | COVERED | Pure adapter contract and thresholds. |
| CONTEXT | D-04 | Automatic modeled wingspan | 04-01 | COVERED | `target.spec.mass.wingspanM` only. |
| CONTEXT | D-05 | Clear target cues, keep fixed centre reticle, show NO TRACK | 04-02, 04-04 | COVERED | Atomic loss plus camera break. |
| CONTEXT | D-06 | Brief NO TRACK then fixed centre reticle only | 04-02 | COVERED | 1.2 seconds of simulation time. |
| CONTEXT | D-07 | Distinct off-screen lead indicator | 04-02 | COVERED | Separate labelled silhouette from target arrow. |
| CONTEXT | D-08 | Chase matches cockpit information | 04-02 | COVERED | Same picture, view-specific projection only. |
| RESEARCH | — | One projectile source, two projection adapters | 04-01, 04-02 | COVERED | GunSight alone calls solveGunLead. |
| RESEARCH | — | Explicit stable visual-acquisition lifecycle | 04-01, 04-04 | COVERED | Priority, retention, cycle, loss. |
| RESEARCH | — | Visual acquisition must not create radar/homing projectile authority | 04-01, 04-04 | COVERED | Prohibition plus radar-state regression. |
| RESEARCH | — | Sanitized persisted/rebound state | 04-03, 04-04 | COVERED | oneOf, validKey, uniqueness, edge/hold tests. |
| RESEARCH | — | Typed refusal event to shared HUD slot | 04-05 | COVERED | Existing bus/slot seam retained. |
| RESEARCH | — | No package installation | 04-01..04-05 | COVERED | Every plan forbids installs absent legitimacy gate. |
| RESEARCH | — | Manual desktop readability checklist | 04-VALIDATION | COVERED | Five simulator UAT scenarios plus nonblocking UI gate. |

All GOAL, REQ, RESEARCH, and CONTEXT items are covered. There are no deferred ideas and no source-audit gap.
