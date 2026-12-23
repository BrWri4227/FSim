---
phase: 13-multiplayer-integration
plan: "01"
subsystem: multiplayer
tags: [websocket, protocol, damage, respawn]
requires:
  - phase: 4
    provides: Existing multiplayer flight and targeting behavior
  - phase: 5
    provides: Existing combat feedback and damage flow
provides:
  - Per-weapon hit severity limits through the real session server
  - Protocol v3 and ordered join refusals
  - Shared multiplayer integration-test client harness
  - Coverage for five-second respawn into a live match
affects: [13-03, 13-05, 13-19, 13.1]
actuals:
  tokens: 7310
  tasks: 3
  commits: 5
plan_head_before: 2f582e6c9cfbc10b15b111617f4383bb1174b66f
plan_head_after: 68ed0e94a2b8fa4c2d5570c87d71641fe3bc54a9
tech-stack:
  added: []
  patterns: [shared real-client loopback fixtures]
key-files:
  created:
    - src/test/multiplayerClients.ts
    - src/renderer/network/LethalHits.integration.test.ts
    - src/renderer/network/Respawn.integration.test.ts
  modified:
    - src/shared/network/validation.ts
    - src/shared/network/validation.test.ts
    - src/shared/network/MultiplayerTypes.ts
    - src/server/GameServer.ts
    - src/server/GameServer.test.ts
    - src/renderer/network/MultiplayerSession.integration.test.ts
    - src/renderer/FlightSession.test.ts
key-decisions: []
requirements-completed: [MP-07, MP-08, MP-06]
coverage:
  - id: D1
    description: A lethal missile hit reaches its victim at full severity.
    requirement: MP-07
    verification:
      - kind: integration
        ref: "src/renderer/network/LethalHits.integration.test.ts#a dead-centre missile hit reaches the player it struck"
        status: pass
    human_judgment: false
  - id: D2
    description: A protocol mismatch receives a version refusal before other admission checks.
    requirement: MP-08
    verification:
      - kind: integration
        ref: "src/server/GameServer.test.ts#reports version, then build, then password, then full"
        status: pass
    human_judgment: false
  - id: D3
    description: A downed pilot respawns after five seconds with their loadout and match identity.
    requirement: MP-06
    verification:
      - kind: unit
        ref: "src/renderer/FlightSession.test.ts#respawns once after five seconds with full stores"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Respawn.integration.test.ts#a downed pilot returns to the same live match with the same id and score"
        status: pass
    human_judgment: false
duration: 8min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 01 — Lethal hits, protocol v3, and respawn

The session server now delivers full-severity missile hits and refuses incompatible clients before admitting them. A downed pilot can return to the same live match after five seconds with their identity, score, and full loadout.

## Verification

- Before the fix, `a dead-centre missile hit reaches the player it struck` failed with `AssertionError: expected [] to deeply equal [ { sourceId: 'peer_1', …(4) } ]`. The expected missile hit had `severity: 1.15`. The glancing control passed, and GSD accepted the JUnit report as `RED_EVIDENCE_OK`.
- The protocol constant test failed against version 2 before the upgrade. GSD accepted the JUnit report as `RED_EVIDENCE_OK`.
- The five-second respawn tests exercise the existing production flow. The test fixes the random input used to choose the respawn pose so it can compare the player's position and velocity to the expected pose.
- All 76 hit and session checks, 73 handshake and client checks, and 12 respawn and flight session checks passed.
- The broader server, renderer network, and shared test run passed all 197 tests in 12 files. Type checking passed.

## Task commits

1. Lethal hit reproduction and fix in `389af75` and `60e2a79`.
2. Protocol v3 tests and admission changes in `5f5e7ce` and `308574b`.
3. Same-match respawn coverage in `68ed0e9`.

## Self-Check: PASSED

All ten listed files exist. The five task commits are reachable from the current branch, and the protocol constant changed once.
