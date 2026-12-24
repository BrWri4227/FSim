---
phase: 13-multiplayer-integration
plan: "05"
subsystem: multiplayer
tags: [rate-limit, combat-batch, missile, damage]
provides:
  - Falling jets send one immediate state and then 20 a second
  - Optional extraHits on the HIT event, sent as parts of the same air entry
affects: [13-07, 13-08, 13-15, 13-17]
actuals:
  tasks: 2
  commits: 4
plan_head_before: abaa39f
plan_head_after: a739271
tech-stack:
  added: []
  patterns: [one detonation is one batch entry]
key-files:
  created:
    - src/renderer/network/HitRate.integration.test.ts
  modified:
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/network/MultiplayerClient.test.ts
    - src/renderer/combat/CombatEvents.ts
    - src/renderer/weapons/MissileSystem.ts
    - src/renderer/network/CombatBatcher.ts
    - src/renderer/network/CombatBatcher.test.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/entities/EntityManager.combatEvents.test.ts
    - src/renderer/FlightSession.ts
    - src/renderer/network/LethalHits.integration.test.ts
key-decisions:
  - A detonation is never split over two batches; it moves whole when it does not fit an open entry
  - The victim stops applying parts once its own airframe is lost, as the shooter's side does
requirements-completed: [MP-07]
coverage:
  - id: D1
    description: Sustained fire arrives complete under the server's default message limit.
    requirement: MP-07
    verification:
      - kind: integration
        ref: "src/renderer/network/HitRate.integration.test.ts#three seconds of continuous hits all arrive under the default message limit"
        status: pass
      - kind: integration
        ref: "src/renderer/network/HitRate.integration.test.ts#a host with two firing AI stays under the default message limit"
        status: pass
    human_judgment: false
  - id: D2
    description: A missile leaves a human pilot's jet in the same damage state as an AI jet.
    requirement: MP-07
    verification:
      - kind: integration
        ref: "src/renderer/network/LethalHits.integration.test.ts#a remote player takes the same damage as an AI from the same missile"
        status: pass
    human_judgment: false
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 05 — Hit traffic and full missile damage

A falling jet no longer sends its state every tick, and one missile detonation now carries its fuselage follow-up and fragment zones to a remote player.

## Measured messages (server default limit: 150 a second)

| Traffic for 3 seconds | Busiest second, all messages | Busiest second, hit messages | Hits delivered |
|---|---|---|---|
| One pilot, 100 hits a second, with state and ping | 32 | 10 | 300 of 300 |
| Host with two firing AI, AI state included | 52 | 10 | 480 of 480 |
| Control: one message per hit | 122 | 100 | fewer than 300 |

## Deviations

- Execution was interrupted after Task 1. Task 2's failing tests are in `d2214f5`, which also holds unrelated Phase 10 and 11 edits. Its code is in `a739271`, committed from another session in the same checkout and checked here.
- `CombatBatcher.test.ts` and `EntityManager.combatEvents.test.ts` also changed; the plan did not list them.

## Task commits

1. Falling state throttle: `befa139` (test), `ca007a0` (fix).
2. Full missile damage: `d2214f5` (test), `a739271` (fix).

## Verification

Full suite: 2315 passed, 1 skipped, in 180 files. Type check, lint, build and server build passed.

## Self-Check: PASSED
