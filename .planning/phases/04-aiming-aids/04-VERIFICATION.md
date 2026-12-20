---
phase: 04-aiming-aids
verified: "2026-12-20T19:54:22+00:00"
status: human_needed
score: 7/7 automated requirement paths verified
covered_digest: v4:sha256:c4282edb13e60628f90fa151c229d023a22b9d06b13f9c42a5c8bdf91b58e512
covered_files:
  - .planning/phases/04-aiming-aids/04-01-PLAN.md
  - .planning/phases/04-aiming-aids/04-01-SUMMARY.md
  - .planning/phases/04-aiming-aids/04-02-PLAN.md
  - .planning/phases/04-aiming-aids/04-02-SUMMARY.md
  - .planning/phases/04-aiming-aids/04-03-PLAN.md
  - .planning/phases/04-aiming-aids/04-03-SUMMARY.md
  - .planning/phases/04-aiming-aids/04-04-PLAN.md
  - .planning/phases/04-aiming-aids/04-04-SUMMARY.md
  - .planning/phases/04-aiming-aids/04-05-PLAN.md
  - .planning/phases/04-aiming-aids/04-05-SUMMARY.md
  - src/renderer/FlightSession.aimingAids.test.ts
  - src/renderer/FlightSession.padlock.test.ts
  - src/renderer/FlightSession.tickOrder.test.ts
  - src/renderer/FlightSession.ts
  - src/renderer/camera/CameraManager.test.ts
  - src/renderer/camera/CameraManager.ts
  - src/renderer/cockpit/GlassHUD.ts
  - src/renderer/combat/CombatEvents.ts
  - src/renderer/entities/PlayerAircraft.ts
  - src/renderer/input/InputManager.test.ts
  - src/renderer/input/InputManager.ts
  - src/renderer/input/PilotPreferences.test.ts
  - src/renderer/input/PilotPreferences.ts
  - src/renderer/input/controlsReference.ts
  - src/renderer/mission/a10cScenarios.test.ts
  - src/renderer/persistence/Settings.test.ts
  - src/renderer/persistence/Settings.ts
  - src/renderer/ui/HUD.ts
  - src/renderer/ui/HUDElements/AimingAids.test.ts
  - src/renderer/ui/HUDElements/AimingAids.ts
  - src/renderer/ui/combatFeedback.test.ts
  - src/renderer/ui/combatFeedback.ts
  - src/renderer/weapons/AimingPicture.test.ts
  - src/renderer/weapons/AimingPicture.ts
  - src/renderer/weapons/GunSight.test.ts
  - src/renderer/weapons/GunSight.ts
human_verification:
  - test: "Projectile pipper, funnel, and range states in both views"
    expected: "Fly a crossing 1v1 with tracers visible. In cockpit and chase, put the fixed centre reticle on the pipper and hold the trigger briefly. The tracers converge on the tracked opponent rather than the current line of sight. During closure, FAR, IN, and PK are distinguishable by shape as well as color. Combined mode shows rails that fit the actual target wingspan; pipper-only hides only the rails. Switching view does not change target, range state, or solution."
    why_human: Requires visual and control acceptance in the desktop simulator.
  - test: "Auto-acquire, target/lead edge cues, and track loss"
    expected: "Approach two opponents inside visual range without cycling radar lock. The nearest opponent inside the boresight cone acquires and remains stable. Move the target off screen while the predicted lead is on screen, then reverse the geometry: the TGT direction chevron and LEAD edge indicator remain unmistakably different. Defeat or lose the active opponent. All target-dependent cues disappear immediately, the fixed centre reticle remains, and both views show `NO TRACK` briefly and then clear it."
    why_human: Requires visual and control acceptance in the desktop simulator.
  - test: "Sight-mode rebind and persistence"
    expected: "Press F3 once and hold it; the picture changes once, not repeatedly. Rebind the action to another valid free key and repeat. Restart the application and start another mission. The last selected mode returns. Restore F3 if desired."
    why_human: Requires visual and control acceptance in the desktop simulator.
  - test: "Padlock toggle, hold, cycle, and automatic break"
    expected: "With two eligible opponents, use KeyM toggle, F4 hold/release, and F5 cycle in cockpit and chase. Cycling wraps predictably and never changes radar STT or homing-projectile release track. Losing/defeating the selected target releases the camera immediately. Auto-acquire resumes when another opponent enters the boresight cone."
    why_human: Requires visual and control acceptance in the desktop simulator.
  - test: "Exact release-refusal reasons"
    expected: "In either view, produce each condition deliberately: fire without a usable lock, fire with a known target outside the selected homing projectile range, fire after exhausting compatible loadout items, and fire with master arm safe/wrong release mode. Observe exact messages `NO LOCK`, `OUT OF RANGE`, `NO STORES`, and `WRONG MODE`, one sound/message per trigger edge, no loadout item expenditure, and the same text in cockpit and chase."
    why_human: Requires visual and control acceptance in the desktop simulator.

---

# Phase 4 verification

| Requirement | Automated evidence |
| --- | --- |
| AIM-01 | A PlayerAircraft crossing fixture feeds the existing GunSight solution into shared cockpit and chase geometry. |
| AIM-02 | GunSight tier boundaries and shared cue styling are tested. |
| AIM-03 | Geometry tests distinguish both projected points and the TGT and LEAD edge glyphs. |
| AIM-04 | Visual acquisition tests cover nearest contact, stable ties, retention, loss and reacquisition. Radar is not a visual selection input. |
| AIM-05 | Input, session and camera tests cover toggle, hold, cycle, wrap and clearing in both cameras. |
| AIM-06 | Production event tests cover four refusal outcomes. The shared text tests cover expiry and missing slots. |
| AIM-07 | The geometry test checks the modeled wingspan and pipper-only suppression. Settings and session tests cover switching and persistence. |

## Automated gates

- Phase 4 focus: 96 passed in 10 suites.
- Phase 3 regression commands: 40, 27, 59, and 43 passed.
- Full CI with `VITEST_MAX_WORKERS=2`: 1,560 passed and one skipped in 139 suites.
- Electron build and server build passed.
- The final diff contains no Phase 13 network or protocol changes. Phase 3 UAT remains complete.

## Integration with Phase 5

After merging main into the PR branch, TypeScript passed, the Phase 4 focus passed 94 tests, and 36 targeted HUD, session, threat and controls tests passed. The full CI and build results above were recorded before integrating main.

## Human acceptance

The visual review requires live simulator checks for readability, control feel, aim presentation and launch feedback. All five scenarios are listed in 04-UAT.md.
