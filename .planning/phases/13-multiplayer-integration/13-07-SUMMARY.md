---
phase: 13-multiplayer-integration
plan: "07"
subsystem: multiplayer
tags: [ground-war, ground-ledger, server-authority, bombs, protocol-v3]
requires:
  - phase: 13-04
    provides: Deterministic ground placements and server-owned units in every game
  - phase: 13-06
    provides: Shared armour table and per-unit health
provides:
  - GroundLedger, the server's ground health for a live match
  - ground-manifest and ground-delta messages, the ground list of combat-batch
  - BattlefieldSync and EntityManager.applyServerGroundState
  - rawDamage and damageKind on ground HIT events from bombs and cluster bombs
affects: [13-08, 13-09, 13-10, 13-11, 13-12]
actuals:
  tokens: 9540
  tasks: 3
  commits: 6
plan_head_before: 70e65e726487cd8d856f31cc717fa30aca9b3aa4
plan_head_after: bdaec965eab892c54eadec820623f7392abf82da
tech-stack:
  added: []
  patterns: [the server confirms every change to a shared ground unit before any game applies it]
key-files:
  created:
    - src/server/GroundLedger.ts
    - src/renderer/network/BattlefieldSync.ts
    - src/renderer/network/BattlefieldSync.test.ts
    - src/renderer/network/GroundHits.integration.test.ts
  modified:
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/validation.ts
    - src/shared/combat/groundRules.ts
    - src/server/GameServer.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/network/CombatBatcher.ts
    - src/renderer/combat/CombatEvents.ts
    - src/renderer/weapons/BombSystem.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
key-decisions:
  - One ground-delta message per unit, carrying absolute health
  - The client drops queued ground changes when a new match starts, because unit ids repeat
  - The host sends the unit list on the first session tick at which the match is live, also if the match starts after his flight
requirements-completed: [MP-03, MP-05]
coverage:
  - id: D1
    description: A bombed truck becomes a wreck in every game, and the server names the pilot.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a bombed truck becomes a wreck for every player"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a confirmed loss becomes a wreck for every player"
        status: pass
    human_judgment: false
  - id: D2
    description: The server holds ground health and takes one unit list per match, from the host.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#accepts one unit list from the host and refuses the rest"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#two hits on the same truck make one kill"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a unit keeps its health until the server confirms the hit"
        status: pass
    human_judgment: false
  - id: D3
    description: Cluster bombs report each unit, and single player is unchanged.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a cluster bomb reports every unit it hit"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a bomb in single player still removes health at once"
        status: pass
    human_judgment: false
  - id: D4
    description: Confirmed changes apply in any order, and losing a unit of one's own side is not a kill.
    requirement: MP-03
    verification:
      - kind: unit
        ref: "src/renderer/network/BattlefieldSync.test.ts#a change that arrives before the unit is applied when it appears"
        status: pass
      - kind: unit
        ref: "src/renderer/network/BattlefieldSync.test.ts#applying the same change twice does nothing more"
        status: pass
      - kind: unit
        ref: "src/renderer/network/BattlefieldSync.test.ts#losing a unit of one's own side is not a kill"
        status: pass
    human_judgment: false
  - id: D5
    description: Two players' games never disagree about whether a ground unit is alive.
    requirement: MP-03
    verification: []
    human_judgment: true
    rationale: The plan marks this prohibition for review by hand, and one path below (Open issues) still breaks it.
duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 07: Server-owned ground losses Summary

**A bomb or cluster bomb on a Ground War unit is now judged by the server's ground ledger, and every game shows the same health and wreck.**

## Performance

- **Duration:** about 12 min (estimated, the start time was not recorded)
- **Completed:** 2026-12-23
- **Tasks:** 3
- **Files modified:** 15

## Accomplishments

- `GroundLedger` takes health and armour from the server's table; a unit at or below 0.000001 health is destroyed, and the first report handled gets the kill.
- The batcher sums ground hits by unit and kind, with at most 30 rounds in an entry and 32 entries in a batch.
- `BattlefieldSync` keeps up to 64 changes for units not yet spawned and never raises health.
- The protocol version stays 3.

## Task Commits

1. **Task 1: Turn one confirmed loss into a wreck in every game** - `f4b1645` (test), `068f391` (feat)
2. **Task 2: Drop a real bomb on a shared truck** - `1a30bff` (test), `275d876` (feat)
3. **Task 3: Apply confirmed losses in any order of arrival** - `0b68945` (test), `bdaec96` (feat)

## TDD evidence

Each test commit ran and failed before its implementation: task 1 with 3 of 3 timing out on "no ground change" or "no unit list", task 2 with 5 of 5 on the missing `addGround` and `replicateLocalHit` or missing wrecks, task 3 with 3 of 4 on assertions. The fourth task 3 test guards unchanged solo behaviour and passed. The RED classifier was not run (`tdd_mode` is not set). The task 1 test commit also holds the message types and inert stubs, so the tests could load.

## Verification

- Full suite: 183 files, 2336 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed.
- The tracer check for task 1 was re-run after its commit (112 tests) before task 2 started.

## Deviations from Plan

**1. [Rule 2 - Missing critical] Stale ground changes are dropped at a new match**
- **Found during:** Task 1
- **Issue:** Unit ids are the same every match, so a change still queued in the client could destroy a unit of the next one.
- **Fix:** `MultiplayerClient` clears the queue when `startedAtMs` changes. 13-11 adds the stamp on the message itself.
- **Commit:** `068f391`

**2. [Rule 1 - Bug] A wrecked unit counts as applied**
- **Found during:** Task 3
- **Issue:** A repeated change for a unit already turned into a wreck would have waited forever and used one of the 64 places.
- **Fix:** `applyServerGroundState` returns true when a wreck with that id exists.
- **Commit:** `bdaec96`

**Plan details that differ from the code**
- `BombSystem` has two ground damage calls (splash and cluster), not three. There is no proximity call.
- The game has no on-screen hit marker for ground units. The HIT event still fires at impact with the armoured loss.
- `groundRules.ts` and `CombatBatcher.test.ts` were also changed: the kind check for validation, and a test of the batching limits.

**Total deviations:** 2 auto-fixed. **Impact:** none on scope.

## Open issues

- **A pilot who goes back to the lobby mid-match and flies again sees destroyed units standing.** His first flight consumed those changes, and the new world starts at full health. 13-11 adds a snapshot at join and reconnect only, so no plan covers this path yet. It breaks the prohibition in D5 until fixed. The client could keep the match's ground state and apply it through 13-11's silent path.

## Next Phase Readiness

- 13-08: only bombs and cluster bombs report. Guns, rockets and missiles do nothing to shared units yet.
- 13-08: the code has six ground damage calls (gun, rocket, bomb splash, cluster, two missile), not the seven its plan counts.
- 13-08: the server does not yet limit damage or range, or refuse own-side hits (`friendlyGroundHits` is still unenforced).
- A late joiner sees no earlier wrecks until 13-11.
- MP-03 and MP-05 stay pending in REQUIREMENTS.md, because later plans in this phase also list them.

## Self-Check: PASSED

The four created files exist, and the six task commits are reachable from HEAD.
