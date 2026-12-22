---
phase: 10-targeting-pod-precision-weapons
plan: "06"
subsystem: loadout
tags: [presets, racks, solo, lobby]
requires:
  - phase: 10-05
    provides: Game station rules, mounted inventory, and loadout validation
provides:
  - Four A-10 game presets with explicit preview and apply
  - Shared validation and store construction for solo and lobby launches
affects: [phase-13]
plan_head_before: b21b200
plan_head_after: 664d78c
key-files:
  created:
    - src/renderer/ui/LoadoutScreen.test.ts
  modified:
    - src/renderer/App.ts
    - src/renderer/data/hardpoints/presets.ts
    - src/renderer/data/hardpoints/presets.test.ts
    - src/renderer/persistence/Settings.ts
    - src/renderer/ui/LoadoutScreen.ts
    - src/renderer/ui/MultiplayerLobbyScreen.ts
requirements-completed: [WPN-12]
completed: 2026-12-22
---

# Phase 10 Plan 06 — Preset preview and launch validation

The A-10 loadout menu offers Tank killer, Bombs, Mixed CAS, and Air-to-air. Each preview shows all 11 game stations and marks additions, removals, and replacements relative to the equipped loadout. Apply equips the preview as one selection and clears its differences. Closing a preview discards its changes.

Station options and the launch button use the same validator as the lobby. Invalid saved stations report their reason and block launch until corrected. The preflight summary shows the combined mass against the A-10's game limit. Rack counts survive launch and save. The lobby consumes the validated stores directly. The roadmap schedules live A-10 lobby entry in Phase 13.

## Verification

- The new preset regression initially failed because the role presets were absent. The new screen regressions initially failed because the presets were absent and an invalid saved station could launch.
- The three focused suites passed all 35 tests.
- `VITEST_MAX_WORKERS=2 npm run ci` passed with 161 test files, 1,911 tests passed, and one existing skip. `npm run build` passed.
- In Free Flight, previewed Bombs and Tank killer, closed the preview without changing the equipped preset, then applied Air-to-air. The cockpit HUD showed four rounds and the FLIR page showed `NO POD FITTED`. Returning to loadout preserved the equipped station counts. A subsequent Tank killer launch showed both configured game racks, the two seeker presentations, and restoration of the stores page while the right RWR display remained visible.

## Commits

- `2713bdc` added preview and Apply for existing presets.
- `664d78c` added the four A-10 presets, station filtering, and shared launch validation.
