---
phase: 10-targeting-pod-precision-weapons
plan: "04"
subsystem: cockpit
tags: [a10c, maverick, mfd, hud, game-eligibility]
requires:
  - phase: 10-03
    provides: Ground store selection and shared HUD attack cues
provides:
  - Three game Maverick variants with shared readiness for release, the MFD and both HUD views
  - Automatic left MFD selection and restoration with a shared camera pass
affects: [10-05, 10-06]
tech-stack:
  added: []
  patterns:
    - Compute readiness from game state and pass it to the existing release path
    - Share one asynchronous camera pipeline between the cockpit displays
key-files:
  created:
    - src/renderer/weapons/MaverickSeeker.ts
    - src/renderer/weapons/MaverickSeeker.test.ts
  modified:
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/cockpit/MFDRenderer.ts
    - src/renderer/cockpit/MFDPages/MaverickPage.ts
    - src/renderer/scene/PodCamera.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/weapons/AirToGroundRelease.ts
    - src/renderer/ui/HUDElements/AttackCues.ts
key-decisions:
  - "Use the existing game marker selection, NIGHT preset and coded scenario marks for variant readiness."
  - "Give the selected Maverick view priority for the cockpit sensor pass; the FLIR page can use its symbolic view."
requirements-completed: [WPN-03, WPN-04, WPN-11]
actuals:
  tokens: 8937
  tasks: 2
  commits: 4
  plan_head_before: 2713bdc3135df97d68c2630f9f4d17a516745858
  plan_head_after: 7f36069b8368d6052d65a2584db04950b105ea85
duration: 9 min
completed: 2026-12-22
status: complete
---

# Phase 10 Plan 04 — Maverick display and variants

The A-10C’s IR, TV and laser game variants share a single readiness result across the Maverick page, the HUDs and the release handler. Selecting a Maverick opens its camera on the left display, and deselecting it restores the prior page. The right display stays on EW during ordinary selection and variant cycling.

## Changes

- Added `agm65d`, `agm65h` and `agm65e` to the catalog. The legacy `agm65` ID still loads. All three variants reuse the existing Maverick projectile and appearance.
- The game prefers a live pod marker and otherwise uses the existing forward game acquisition. The TV mode reports `NEEDS DAYLIGHT` during the NIGHT preset. The laser mode reports `NO SPOT` with the selected code when the virtual mark does not match.
- The cockpit reuses the pod renderer’s single asynchronous readback. A display mode switch discards stale frames and disposal prevents pending readbacks from writing the canvas. The status and reticle remain available while a frame is pending.

## Verification

- Regression tests covered the tracked and fallback game markers, night refusal, preserving rounds on refusal, recovery after code correction, target loss, model reuse and repeated page restoration.
- The focused seeker, existing guidance and A-10 display suites passed all 47 tests.
- `npm run ci` passed typecheck and lint. Vitest reported 1,892 passed and one existing skip across 159 files.
- Live cockpit picture readability and variant cycling in bright and dark scenes remain for simulator acceptance.

## Deviations from Plan

The user requested simplified game-only behavior. Variant differences are display modes and game eligibility checks. The existing projectile guidance stays in place, and all three IDs share its tuning. Plans 10-05 and 10-06 provide the station inventory and preset entry points for selecting the variants on the ground.

## Commits

- `239d8d4` Describe game seeker selection
- `a593cef` Add game Maverick selection and cockpit view
- `b54e87b` Cover variant cues, release and page restoration
- `7f36069` Reuse Maverick visuals across game variants

## Self-Check: PASSED

The source, tests and all four implementation commits are present on the Phase 10 branch.
