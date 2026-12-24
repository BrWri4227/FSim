---
phase: 13-multiplayer-integration
plan: "09"
subsystem: multiplayer
tags: [ground-war, scoring, match-end, server-authority, protocol-v3]
requires:
  - phase: 13-08
    provides: GroundLedger.applyHit with damage, range and side limits, ground-delta
provides:
  - GROUND_WAR_POINTS and a worth per unit type in GROUND_UNIT_RULES
  - NetScore.groundKills, sent with welcome, peer-join, death, ai-death and ground-delta
  - GroundLedger.aliveCount and hadUnits
  - Ground War ends by cleared field, score limit or time limit
affects: [13-10, 13-11, 13-12]
actuals:
  tokens: 5300
  tasks: 2
  commits: 4
commits: 4
plan_head_before: bc6a43b2682ec1abddbf16480b1bba319e9a1a95
plan_head_after: 02b163362fb25565b6cd38d1e782c957c9c623ce
tech-stack:
  added: []
  patterns: [points are paid only on the server ledger's own alive-to-destroyed step]
key-files:
  created:
    - src/renderer/network/GroundScore.integration.test.ts
    - .planning/phases/13-multiplayer-integration/deferred-items.md
  modified:
    - src/server/GameServer.ts
    - src/server/GroundLedger.ts
    - src/shared/combat/groundRules.ts
    - src/shared/network/MultiplayerTypes.ts
    - src/renderer/network/MultiplayerClient.ts
key-decisions:
  - "Ships and hardened shelters are worth armour's 2 points; Ground War places neither"
  - "Every destroyed unit counts as a ground kill in any scenario, but team points and the cleared-field win apply to Ground War only"
  - "ground-delta carries killerScore, which is null unless that hit destroyed the unit"
requirements-completed: [MP-05]
coverage:
  - id: D1
    description: Destroyed units and shot-down aircraft add their points to the team in Ground War; Dogfight still adds one per aircraft.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#ground units and aircraft score their points in Ground War"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#Dogfight still scores one point per aircraft"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#a crash gives nobody points"
        status: pass
    human_judgment: false
  - id: D2
    description: Each pilot has a ground-kill count that survives a dropped connection.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/server/GameServer.test.ts#a returning pilot keeps his ground kills"
        status: pass
    human_judgment: false
  - id: D3
    description: A Ground War match ends by a cleared field, the score limit or the time limit, with one winner at most.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#losing the last ground unit loses the match at once"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#the match ends at the score limit and not one point below"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#one deciding kill ends the match once"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#time runs out and the side with more points wins"
        status: pass
    human_judgment: false
duration: 6min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 09: Ground kills win the match Summary

**Destroyed ground units now score for the team and the pilot, and a Ground War ends by points, by time or when one side has no units left.**

## Performance

- **Duration:** about 6 min from the first edit (reading not counted)
- **Completed:** 2026-12-23T16:55Z
- **Tasks:** 2
- **Files modified:** 10 source and test files

## Accomplishments

- Points: truck 1, armour 2, air defence 3, aircraft 3, all in `GROUND_WAR_POINTS`.
- Each pilot's score has `groundKills`, apart from air kills and deaths.
- The match state goes out once per combat batch, then the match ends if decided. Ground entries after the deciding one are ignored.
- The protocol version stays 3.

## Task Commits

1. **Task 1: Destroy a unit and score for the team** - `5e070ec` (test), `ed5a553` (feat)
2. **Task 2: End the match by points, by time or by clearing the field** - `ae9060f` (test), `02b1633` (feat)

## TDD evidence

Task 1 failed with 6 tests before the change, on missing scores and fields. Task 2 failed with 4, on the missing `hadUnits` and on matches that did not end. "time runs out and the side with more points wins" passed at once, because the time limit timer already existed and Task 1 already gave ground points. The RED classifier was not run (`tdd_mode` is not set). The tracer check for Task 1 was re-run after its commit (111 tests) before Task 2 started.

## Verification

- Full suite: 186 files, 2358 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed.

## Deviations from Plan

None. Two test details:

- The unit catalog test now also checks each unit's `worth`, and existing whole-score comparisons gained `groundKills: 0`.
- Task 2 showed that the Task 1 returning-pilot test gave BLUE one unit, so destroying it ended the match. It now loads two; its assertions are unchanged.

## Issues Encountered

- Pilot scores are not cleared on clients when a new match starts. This is older than this plan and is logged in `deferred-items.md`.

## Next Phase Readiness

- 13-10 can read `getScore(id).groundKills` for the boards and the kill feed. The score map changes on a destroying `ground-delta` and notifies the roster listeners.
- Shooting down an AI aircraft still adds no team points, as before. Ground War has no AI aircraft.
- A STANDARD scenario with ground units would count a destroyed unit of the pilot's own side as a ground kill. 13.1 co-op CAS should decide whether it wants that.

## Self-Check: PASSED

The new test file and the eight acceptance titles exist, and the four task commits are reachable from HEAD.
