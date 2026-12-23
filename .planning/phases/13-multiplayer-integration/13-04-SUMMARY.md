---
phase: 13-multiplayer-integration
plan: "04"
subsystem: multiplayer
tags: [ground-war, placement, terrain, scenario]
provides:
  - Ground War with 15 mirrored units per team
  - Deterministic placement and stable ground IDs for opening and phase spawns
  - Server-owned ground units on host and guest clients
affects: [13-06, 13-07, 13-11, 13-14]
actuals:
  tokens: 7512
  tasks: 2
  commits: 3
plan_head_before: 9c9384c2b86445e4f2ae625b9dbcd61aae03e47b
plan_head_after: dcf191bbfc921f7bca219dc214dd5ce4403ed0f2
tech-stack:
  added: []
  patterns: [scenario-frame ground placements]
key-files:
  created:
    - src/renderer/mission/groundPlacement.ts
    - src/renderer/mission/groundPlacement.test.ts
    - src/renderer/mission/groundWar.ts
    - src/renderer/mission/groundWar.test.ts
    - src/renderer/network/GroundWar.integration.test.ts
  modified:
    - src/renderer/mission/scenarios.ts
    - src/renderer/mission/ScenarioSpawner.ts
    - src/renderer/entities/GroundTarget.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
key-decisions: []
requirements-completed: [MP-03]
coverage:
  - id: D1
    description: Both teams and a late joiner build the same 30 Ground War units.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#both sides see the same units in the same places whichever line they start from"
        status: pass
    human_judgment: false
  - id: D2
    description: Session units report armour-adjusted loss while preserving their health pending server confirmation.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a session unit reports its loss but keeps its health"
        status: pass
    human_judgment: false
  - id: D3
    description: Mirrored forces stand on suitable terrain clear of opponent start and respawn areas.
    requirement: MP-03
    verification:
      - kind: unit
        ref: "src/renderer/mission/groundWar.test.ts#no unit stands on the airfield, in water or on a steep slope"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/groundWar.test.ts#no pilot starts inside enemy air defence range"
        status: pass
    human_judgment: false
duration: 6min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 04 — Shared Ground War battlefield

The Ground War scenario gives each team 15 mirrored units. The host, guests, and late joiners build the same units from the scenario origin, with matching IDs, sides, positions, and headings. Session ground damage awaits server confirmation, and air defence remains dormant until its authority is implemented.

## Verification

- The original live-client test failed with `expected [] to have a length of 30 but got +0`. GSD accepted that failure before the scenario was added.
- All 25 shared placement, solo placement, and ground battlefield tests passed. The Dogfight definition has no changes in the plan diff.
- All 22 fairness, terrain, and spawn tests passed. The initial mirrored layout passed the terrain and spacing checks, so individual units needed no relocation.
- The final mission, network, battlefield, entity, and FlightSession regression run passed 425 tests in 48 files. Type checking passed.

## Task commits

1. Live-client placement reproduction and shared Ground War in `06b9e99` and `2de818c`.
2. Mirroring, terrain, and spawn-envelope coverage in `dcf191b`.

## Self-Check: PASSED

All ten listed files exist, and the three task commits are reachable from the current branch.
