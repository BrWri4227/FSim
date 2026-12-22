---
phase: "10"
slug: "targeting-pod-precision-weapons"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-21"
---

# Phase 10 validation strategy

Use repository Vitest from the project root. For each task run its failing example before implementation and the plan suite after the change. Run `npm run ci` after every wave and `npm run build` at phase completion. Record actual timings during execution.

## Wave 0 prerequisites

Confirm Phase 9 fixtures and Phase 8 brief availability. Create missing suites in their owning task before production changes. Extend existing tests in place. Use deterministic game fixtures and a fake renderer to check sensor draw count and cleanup.

## Per-task verification

Both tasks in each row share the suite. Run the first named regression for the tracer, then the full row for task two.

| Plan | Requirements | Automated | Manual in game |
|---|---|---|---|
| 10-01 | WPN-10 | `npx vitest run src/renderer/avionics/TargetingPod.test.ts src/renderer/input/InputManager.test.ts src/renderer/input/PilotPreferences.test.ts` | Drag, release, zoom, recenter, then leave mode and confirm ordinary mouse look and stick behavior. |
| 10-02 | WPN-10, WPN-11 | `npx vitest run src/renderer/battlefield/Marks.test.ts src/renderer/avionics/TargetingPod.test.ts src/renderer/mission/cas/Brief.test.ts` | Replay a brief after editing the display, then switch tasks and check the new prefill. |
| 10-03 | WPN-07, WPN-09 | `npx vitest run src/renderer/weapons/a10Weapons.test.ts src/renderer/weapons/laserGuidance.test.ts` | Run both fixture scenarios in cockpit and external views and compare the displayed source with the game outcome. |
| 10-04 | WPN-03, WPN-04, WPN-11 | `npx vitest run src/renderer/weapons/MaverickSeeker.test.ts src/renderer/weapons/AGMGuidance.test.ts src/renderer/cockpit/A10CDisplays.test.ts` | Cycle variants in a fixture, check picture readability and verify the prior page returns. |
| 10-05 | WPN-12 | `npx vitest run src/renderer/weapons/a10Weapons.test.ts src/renderer/data/weapons/racks.test.ts src/renderer/data/weapons/groundStores.test.ts src/renderer/scene/hardpointFit.test.ts` | Compare a partially depleted station before and after reload and inspect model clearance and no-pod feedback. |
| 10-06 | WPN-12 | `npx vitest run src/renderer/data/hardpoints/presets.test.ts src/renderer/ui/LoadoutScreen.test.ts` | Preview two presets, close without applying, reopen, apply one and confirm the flight inventory matches. |

## Executed checks

- The Phase 8 briefing fixtures and Phase 9 weapons fixtures are present. Every test file in the per-task map resolved and ran.
- The focused audit passed all 332 tests across the 15 listed Vitest files on 2026-12-22. It covered all six rows in the per-task map.
- Final CI at `fa9c44b` passed typecheck, lint, and 1,915 tests across 161 files, with one existing skip. The production build passed. See [10-VERIFICATION.md](10-VERIFICATION.md).

## Simulator acceptance

| Plan | Status | Evidence and remaining checks |
|---|---|---|
| 10-01 | Pending | Check drag, release, zoom and recenter in flight. Confirm input returns to ordinary mouse-look and stick behavior, then check Electron key handling and physical gamepad timing. |
| 10-02 | Pending | Check control labels, briefing replay after editing the code, fresh-task prefill, and kneeboard readability. |
| 10-03 | Pending | Compare the game cues and fixture outcomes in cockpit and external views. Check HUD readability in bright and dark scenes. |
| 10-04 | Partial | In dusk Free Flight, the D and H presentations appeared on the left, the right RWR stayed visible, and the prior left page returned. The full three-variant fixture and bright/dark readability checks remain pending. |
| 10-05 | Partial | The Air-to-air preset showed four game rounds and `NO POD FITTED` in flight. Inspect live model clearance and compare an in-flight partially depleted rack before and after reload. Automated fit and inventory tests passed. |
| 10-06 | Observed | The browser showed all four role presets. Previewing Bombs and Tank killer and closing preview retained Mixed CAS. Applying Air-to-air cleared the differences, the flight showed the expected total, and returning to loadout preserved the station counts. Automated regression also covers disposing and reopening the menu with an unapplied preview. |

## Sign-off

- [x] Every task has passing regression evidence.
- [ ] All six manual scenarios observed, with display checks in bright and dark scenes.
- [x] CI and build pass.
