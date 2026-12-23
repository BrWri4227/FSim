---
phase: 13-multiplayer-integration
plan: "03"
subsystem: multiplayer
tags: [combat-batch, protocol, ai, validation]
requires:
  - phase: 13-01
    provides: Protocol v3 and per-weapon hit severity limits
provides:
  - Batched combat hits for multiplayer pilots and host-simulated AI
  - Shape validation, deferred overflow, and a dedicated combat message limit
  - Lifecycle flush before respawn, lobby return, and disposal
affects: [13-04, 13-05, 13-07, 13-12]
actuals:
  tokens: 13980
  tasks: 3
  commits: 6
plan_head_before: 360ae98fce1e0ddd396260a286df32e2a70435f1
plan_head_after: 265865ebe63e7ff9fe53b32c26c6cfb882d30377
tech-stack:
  added: []
  patterns: [simulation-time hit batching, recipient-scoped relay]
key-files:
  created:
    - src/renderer/network/CombatBatcher.ts
    - src/renderer/network/CombatBatcher.test.ts
  modified:
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/validation.ts
    - src/shared/network/validation.test.ts
    - src/server/GameServer.ts
    - src/server/GameServer.test.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/network/MultiplayerSession.integration.test.ts
    - src/renderer/network/LethalHits.integration.test.ts
    - src/renderer/FlightSession.ts
    - src/renderer/FlightSession.test.ts
key-decisions: []
requirements-completed: [MP-07]
coverage:
  - id: D1
    description: A burst crosses the wire as one batch and applies each hit at its original severity.
    requirement: MP-07
    verification:
      - kind: integration
        ref: "src/renderer/network/MultiplayerSession.integration.test.ts#ten rounds in a tenth of a second travel as one message and land as ten hits"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.test.ts#applies each repeated hit with its original damage and notifies once per air entry"
        status: pass
    human_judgment: false
  - id: D2
    description: Combat messages observe the timing, size, range, and admission limits.
    requirement: MP-07
    verification:
      - kind: unit
        ref: "src/renderer/network/CombatBatcher.test.ts#a batch leaves at 100 ms and includes that tick's hits"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#limits combat batches per second independently of flight messages"
        status: pass
    human_judgment: false
  - id: D3
    description: Only the simulation host speaks for an AI, and a hit on an AI goes only to that host.
    verification:
      - kind: integration
        ref: "src/server/GameServer.test.ts#a guest cannot claim an AI's hit"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#a hit on an AI goes to the host alone"
        status: pass
    human_judgment: false
duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 03 — Grouped multiplayer hits

Players and host-simulated AI share one combat message. The sender groups identical hits without rounding severity. The receiver applies the repeats individually and shows one damage notification per air entry.

The batch interval is 100 ms. A frame holds at most 32 air entries, eight parts per entry, and 30 repeats per part. Overflow waits for the next interval. The server accepts up to 20 combat batches per peer per second, validates the whole frame, and routes each eligible entry to the peer responsible for damage. Protocol v3 remains the session version.

## Verification

- GSD accepted three failing tests before implementation. Waiting hits were never sent before death, the sender emitted 31 repeats instead of deferring one, and an AI burst submitted by the host never reached its victim through the new message.
- Player burst, recipient-only delivery, lethal missile, and flight lifecycle tests passed all 38 checks. Batch timing, range, admission, and rate-limit suites passed all 106 checks.
- The final server, network, shared, FlightSession, and EntityManager run passed 311 tests in 26 files. The 13-test FlightSession rerun confirmed that incoming AI fire retains the AI ID for local attribution. Type checking passed.
- A source search confirmed that the client and server no longer send or receive the old single-hit message.

## Task commits

1. Player bursts and lifecycle flush in `e16a63f` and `d9657e2`.
2. Batch limits and overflow in `ec29ac2` and `e1e232d`.
3. AI routing and single-hit removal in `6c1f76e` and `265865e`.

## Self-Check: PASSED

All 12 listed files exist, and the six task commits are reachable from the current branch.
