---
phase: "10"
slug: "targeting-pod-precision-weapons"
status: draft
nyquist_compliant: false
wave_0_complete: false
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

## Sign-off

- [ ] Every task has passing regression evidence.
- [ ] All six manual scenarios observed, with display checks in bright and dark scenes.
- [ ] CI and build pass. Record failures and pending checks in the phase verification report.
