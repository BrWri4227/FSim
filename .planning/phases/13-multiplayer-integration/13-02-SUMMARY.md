---
phase: 13-multiplayer-integration
plan: "02"
subsystem: multiplayer
tags: [a10c, lobby, loadout, aircraft]
requires:
  - phase: "10"
    provides: Shared station builder, A-10C presets, and remote rack rendering
  - phase: 13-01
    provides: Real-client integration-test harness
provides:
  - A-10C selection in the multiplayer lobby
  - Strict store construction through the shared station builder
  - Verified A-10C snapshots, control-surface motion, and remote store rendering
affects: [13-19, 13.1]
actuals:
  tokens: 4533
  tasks: 3
  commits: 5
plan_head_before: 3c0d9876fd9120cc228628b044c3d90041dd6c89
plan_head_after: 3dc7f49fee53d789af8d33665f8e8fb25db53f09
tech-stack:
  added: []
  patterns: [shared station validation, exhaustive wire category registry]
key-files:
  created:
    - src/renderer/data/hardpoints/presetStores.ts
    - src/renderer/data/hardpoints/presetStores.test.ts
    - src/renderer/entities/NetworkAircraft.a10c.test.ts
    - src/renderer/network/A10Lobby.integration.test.ts
  modified:
    - src/renderer/data/aircraft/catalog.ts
    - src/renderer/data/aircraft/rosterCompleteness.test.ts
    - src/renderer/data/weapons/netStores.ts
    - src/renderer/data/weapons/stationLoadout.ts
    - src/renderer/mission/a10cScenarios.test.ts
key-decisions: []
requirements-completed: [MP-01]
coverage:
  - id: D1
    description: The multiplayer lobby offers the A-10C and every other aircraft on the roster.
    requirement: MP-01
    verification:
      - kind: unit
        ref: "src/renderer/data/aircraft/rosterCompleteness.test.ts#the lobby offers every aircraft on the roster, the A-10C included"
        status: pass
    human_judgment: false
  - id: D2
    description: Lobby presets keep their stores and ammunition through construction and network delivery.
    requirement: MP-01
    verification:
      - kind: unit
        ref: "src/renderer/data/hardpoints/presetStores.test.ts#every lobby preset launches exactly the stores it lists"
        status: pass
      - kind: integration
        ref: "src/renderer/network/A10Lobby.integration.test.ts#another player sees the A-10C and its stores"
        status: pass
    human_judgment: false
  - id: D3
    description: A peer's A-10C interpolates snapshots, animates controls, and renders its mounted stores.
    requirement: MP-01
    verification:
      - kind: unit
        ref: "src/renderer/entities/NetworkAircraft.a10c.test.ts#a remote A-10C draws its airframe and flies between snapshots"
        status: pass
      - kind: unit
        ref: "src/renderer/entities/NetworkAircraft.a10c.test.ts#rocket pods and bombs hang on a remote jet and disappear when spent"
        status: pass
    human_judgment: false
duration: 8min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 02 — A-10C multiplayer lobby and loadouts

Players can select the A-10C in the multiplayer lobby. The existing lobby launch uses the shared station builder, and peers receive and draw the selected stores.

## Verification

- GSD accepted both intentional failures. The original lobby roster omitted `a10c`, and the invalid-store diagnostic omitted the weapon ID. The corresponding tests passed after each fix.
- All 49 roster, scenario, and live-client tests passed. All five preset and live-client tests passed. All eight remote-aircraft, preset, and live-client tests passed.
- The final regression run passed 90 tests in nine files. Type checking passed.

## Plan adaptations

- Phase 10 had already moved loadout construction out of `App.ts` and into a station builder shared with the lobby. The strict helpers delegate to that builder. Tests confirm every fighter preset matches its previous station, store, mass, drag, and ammunition values.
- Rocket pods were already a recognized wire category, and the remote exterior worked when first exercised. The category registry is now compile-time exhaustive. An empty Hydra pod stays attached until jettison, and a spent single bomb disappears. The remote mesh test checks all three transitions.

## Task commits

1. Lobby roster and live-client loadout in `e3d8a1f` and `d3e5d3d`.
2. Preset equivalence and station diagnostics in `119903c` and `289fc37`.
3. Remote A-10C rendering and category coverage in `3dc7f49`.

## Self-Check: PASSED

All nine listed files exist, and the five task commits are reachable from the current branch.
