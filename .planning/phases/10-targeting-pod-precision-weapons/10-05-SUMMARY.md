---
phase: 10-targeting-pod-precision-weapons
plan: "05"
subsystem: loadout
tags: [a10c, stations, inventory, game-racks, targeting-pod]
requires:
  - phase: 10-04
    provides: Game Maverick variants and selectable cockpit equipment
provides:
  - Shared station validation, count parsing, and loadout totals
  - Removable A-10 pod with cockpit and input availability tied to equipped inventory
  - Rack and rocket pod inventory tracked through release, depletion, reload, jettison, rendering, and renderer snapshots
affects: [10-06, 13]
tech-stack:
  added: []
  patterns:
    - Each virtual station owns one inventory record
    - Legacy station IDs remain valid and rack choices keep their count in the saved string
key-files:
  created:
    - src/renderer/data/weapons/stationLoadout.ts
    - src/renderer/data/weapons/racks.ts
    - src/renderer/data/weapons/racks.test.ts
  modified:
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/entities/Aircraft.ts
    - src/renderer/entities/NetworkAircraft.ts
    - src/renderer/physics/MassProperties.ts
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/data/weapons/netStores.ts
    - src/renderer/scene/PlaceholderMeshes.ts
key-decisions:
  - "Use fictional A-10 station, rack and total mass limits for game balance."
  - "Use optional renderer store count records within the existing three-string snapshot format."
requirements-completed: []
actuals:
  tokens: 15198
  tasks: 2
  commits: 4
  plan_head_before: 030123f8ee67c689d67f34ce203c0233497ff802
  plan_head_after: a03428c82f0cdb96fe796d416e5dfa36bd60b465
duration: 14 min
completed: 2026-12-22
status: complete
---

# Phase 10 Plan 05 — Station inventory and racks

The A-10 game stations share one fitting and weight validator. Firing spends one round per release, and empty racks and rocket casings keep their game mass and drag until jettison. Reload restores the equipped count and available pod controls follow the equipped aircraft.

## Changes

- Legacy saves made with one ID per station still resolve to a single store. Rack selections keep an explicit count in the same saved string slot. Plan 10-06 integrates this contract with the preset menus and launch path.
- The A-10 allows an intentionally empty loadout. Its FLIR page reports `NO POD FITTED` and disables pod controls when the removable pod is absent. Existing fighter loadout behavior is preserved.
- Round meshes disappear as they are expended. Attached adapters and rocket casings stay visible. A game-only fit test checks rendered ground clearance for the new equipment.
- Renderer snapshots carry partial counts and empty attached racks through an optional tuple. Older clients can still read the ordinary store tuple. A-10 lobby eligibility and shared multiplayer schema remain under Phase 13 ownership.

## Verification

- The two RED regressions demonstrated that a clean A-10 accepted pod input and that the station builder rejected a requested three-round rack.
- The four planned suites passed 149 tests. Coverage includes loadout totals, malformed IDs and counts, radar versus radarless selection, release, jettison, reload, and renderer peer inventory.
- Full `VITEST_MAX_WORKERS=2 npm run ci` passed typecheck, lint and 1,908 tests in 160 files, with one existing skip. A concurrent run had timed out in an existing AI scenario test, which passed on the full retry.
- Live simulator checks for model clearance, depleted racks and no-pod feedback remain pending. The automated fit, cockpit and flight regressions passed.

## Deviations from Plan

- Aircraft, network receiver, mass properties, cockpit controller and mesh code also changed because they own station visibility, peer state, active weight and installed equipment.
- Older renderers display a mount as a single store. Current renderers reconstruct exact rack counts using the optional data. The live A-10 multiplayer roster is deferred to Phase 13.

## Commits

- `f381674` Require an equipped pod for player inputs
- `154021b` Validate game stations and require an equipped pod
- `08495d9` Describe mounted game rack accounting
- `a03428c` Retain and synchronize game rack inventory

## Self-Check: PASSED

The source, tests, and four measured implementation commits are present on the Phase 10 branch.
