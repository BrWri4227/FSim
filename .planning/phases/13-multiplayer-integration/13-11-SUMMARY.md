---
phase: 13-multiplayer-integration
plan: "11"
subsystem: multiplayer
tags: [ground-war, late-join, snapshot, rematch, match-stamp]
requires:
  - phase: 13-10
    provides: BattlefieldSync.sync returns confirmed losses; FlightSession announces them
provides:
  - GroundLedger.snapshot and the ground state in the welcome message
  - MultiplayerClient.getGroundSnapshot, kept current for the match in progress
  - BattlefieldSync.restore and EntityManager.restoreGroundState (silent)
  - startedAtMs on ground-delta and on ground hit entries, unique per match
  - EntityManager.clearGroundUnits and respawnSharedGroundTargets
affects: [13-12, 13-18, 13-19, 13.1]
actuals:
  tokens: 12300
  tasks: 2
  commits: 9
commits: 9
plan_head_before: 697ad767e937d30d5e9b110881a465bd6b8583c7
plan_head_after: dade1866b885e7bf2d494896ebd38a09d5c2240f
tech-stack:
  added: []
  patterns:
    - history is applied through restore, news through sync
    - per-match client state is dropped when startedAtMs changes
key-files:
  created:
    - src/test/groundGame.ts
  modified:
    - src/server/GameServer.ts
    - src/server/GroundLedger.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/network/BattlefieldSync.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/mission/ScenarioSpawner.ts
    - src/renderer/FlightSession.ts
    - src/shared/network/MultiplayerTypes.ts
key-decisions:
  - "The client keeps the current match's ground state (welcome snapshot plus later deltas), so a pilot who flies again on the same connection needs no new request message"
  - "A new session is seeded from that state once; a flight that stays up gets its news from the deltas"
  - "The server refuses a ground hit with a missing stamp as well as a wrong one"
  - "Match start stamps are strictly increasing, since changes are told apart by them"
  - "A flight that stays up across a rematch keeps its own sortie ground-kill count for the debrief and logbook"
requirements-completed: []
coverage:
  - id: D1
    description: A late joiner sees wrecks and true health with no feed line, sound, call or count.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a late joiner sees wrecks and damage without any announcement"
        status: pass
      - kind: unit
        ref: "src/renderer/network/BattlefieldSync.test.ts#snapshot and delta give the same field in any order"
        status: pass
    human_judgment: false
  - id: D2
    description: A pilot who reconnects, or flies again from the lobby, sees the current field.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a reconnecting pilot sees the current field"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a pilot who flies again from the lobby sees the current field"
        status: pass
    human_judgment: false
  - id: D3
    description: The next match starts with every unit alive, and changes and hits from the previous one do nothing.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a rematch starts with every unit alive and no points"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a change from the previous match is ignored"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#a hit from the previous match is refused"
        status: pass
    human_judgment: false
  - id: D4
    description: Every client reads zero pilot scores as soon as the new match starts.
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundWar.integration.test.ts#a rematch clears every pilot's score on every client"
        status: pass
    human_judgment: false
  - id: D5
    description: Old wrecks look burnt out, and the reset field looks right, in a running game.
    verification: []
    human_judgment: true
    rationale: "Tested headless with real clients; not seen in a running game."
duration: 11min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 11: Join late, start clean Summary

**A pilot who joins, reconnects or flies again mid-match now gets the true ground field without announcements, and the next match starts with every unit standing and every score at zero.**

## Performance

- **Duration:** about 11 min
- **Started:** 2026-12-23T17:08:55Z
- **Completed:** 2026-12-23T17:19:16Z
- **Tasks:** 2, plus two additions from the orchestrator
- **Files modified:** 15 source and test files, plus deferred-items.md

## Accomplishments

- The welcome carries every unit below full health. Old losses appear as burnt-out wrecks and count for nothing.
- Every ground change and hit names its match. The server and the client drop those from another one.
- A flight that stays up across a rematch gets its units back, and the host sends the unit list once more.

## Task Commits

1. **Task 1: Join late and see the true battlefield** - `1ffad35` (test), `d050aca` (feat)
2. **Addition 1: a pilot who flies again from the lobby** - `794f94f` (test), `482de1c` (fix)
3. **Task 2: Start the next match with a clean field** - `b21d685` (test), `eee1e14` (feat)
4. **Addition 2: clear scores at a rematch** - `38974f0` (test), `670f1b4` (fix)
5. **Unique match stamps** - `dade186` (fix)

## TDD evidence

Each new acceptance test failed before its implementation, on its assertion or, for `snapshot` and `restore`, because the method did not exist. The GameServer test "the welcome carries the ground state only when a match has a unit list" passed at once: it guards the two cases that send nothing. The RED classifier was not run (`tdd_mode` is not set). The tracer check for Task 1 was re-run after its commit (44 tests) before going on.

`eee1e14` on its own leaves one assertion of the rematch test failing (pilot ground kills), which `670f1b4` fixes.

## Verification

- Full suite: 187 files, 2375 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed.

## Deviations from Plan

**Added by the orchestrator (both under MP-03)**
- A pilot who flies again from the lobby sees the current field: "a pilot who flies again from the lobby sees the current field". (`482de1c`)
- Scores read 0 on every client after a rematch: "a rematch clears every pilot's score on every client". The deferred item is marked resolved. (`670f1b4`)

**Auto-fixed**

**1. [Rule 1 - Bug] Two matches could share a start stamp**
- **Found during:** Task 2. "a hit from the previous match is refused" failed in about one full run in two.
- **Issue:** `Date.now()` for two matches started within a millisecond is equal, so a hit from the first was accepted in the second.
- **Fix:** each stamp is at least one above the last. (`dade186`)

**2. [Rule 1 - Bug] The rematch test drained the host's own changes**
- Its helper consumed the queue that the host's flight reads. The test now sends the hits and waits for the flights. (`dade186`)

**3. [Rule 3 - Blocking] Files and existing tests outside the plan's text**
- `FlightSession.ts` also changed in Task 1, since it builds `BattlefieldSync`. `ScenarioSpawner.ts` gained `respawnSharedGroundTargets`.
- The `game()` harness moved from `GroundScore.integration.test.ts` to `src/test/groundGame.ts`, so both suites use it.
- Two older tests that send raw ground hits now include the stamp. The plan expected older tests to stay unchanged; that holds for those that send through the client. Assertions are unchanged.

---

**Total deviations:** 3 auto-fixed (2 bugs, 1 blocking), 2 additions.
**Impact on plan:** no protocol bump; `PROTOCOL_VERSION` stays 3.

## Issues Encountered

None beyond the deviations.

## Next Phase Readiness

- Anything that sends a raw `combat-batch` with ground entries must include `startedAtMs`.
- State a client keeps for one match must be cleared when `startedAtMs` changes (13-12, 13-18).
- `respawnSharedGroundTargets` restores the first phase's units only. Ground War has no phases; co-op CAS in 13.1 will need to handle it.
- A bomb still falling when the next match starts, in a flight that stayed up through the rematch, would be stamped with the new match.
- Older than this plan and not changed: a pilot who stays on the end screen into the next match keeps the screen up and his weapons safe.

## Self-Check: PASSED

`src/test/groundGame.ts` exists, the nine commits are reachable from HEAD and all acceptance titles pass.
