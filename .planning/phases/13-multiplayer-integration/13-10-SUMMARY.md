---
phase: 13-multiplayer-integration
plan: "10"
subsystem: multiplayer
tags: [ground-war, kill-feed, scoreboard, match-end, canvas]
requires:
  - phase: 13-09
    provides: NetScore.groundKills, ground-delta with killerId and killerScore
provides:
  - BattlefieldSync.sync returns each new confirmed loss once (GroundLoss)
  - EntityManager.standingGroundUnit
  - Kill line and confirmation for ground kills
  - ScoreboardRow.groundKills, sortStandings and a G column in Ground War
affects: [13-11, 13-19]
actuals:
  tokens: 6400
  tasks: 2
  commits: 5
commits: 5
plan_head_before: 21334d79836554c09c4ce139c4405d2f20b76d8d
plan_head_after: cbfad9ce78632a139ec458026687f6335a95212c
tech-stack:
  added: []
  patterns: [a loss is news only if the unit was standing when the server's word arrived]
key-files:
  created:
    - src/renderer/ui/HUDElements/Scoreboard.test.ts
  modified:
    - src/renderer/network/BattlefieldSync.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
    - src/renderer/ui/HUD.ts
    - src/renderer/ui/HUDElements/Scoreboard.ts
    - src/renderer/ui/MatchEndScreen.ts
key-decisions:
  - "Ground kills count in the standings order only where the scenario has ground scoring"
  - "Standings rows are listed in join order (peer number), so ties rank the same on every screen"
  - "A pilot who destroys a unit of his own side gets the feed line without highlight or confirmation"
  - "A long callsign cuts the aircraft name down to its designation on the held board"
requirements-completed: [MP-05]
coverage:
  - id: D1
    description: One confirmed ground kill gives one feed line in every game, and only the pilot who made it gets the confirmation.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#every player sees one feed line for a ground kill"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#only the pilot who made the kill gets the confirmation"
        status: pass
    human_judgment: false
  - id: D2
    description: The debrief's ground kill number counts the local pilot's confirmed kills only.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundScore.integration.test.ts#the debrief counts only the pilot's own confirmed ground kills"
        status: pass
    human_judgment: false
  - id: D3
    description: The held board and the end-of-match table show a ground kill column in Ground War and order equal air kills by ground kills, then deaths.
    requirement: MP-05
    verification:
      - kind: unit
        ref: "src/renderer/ui/HUDElements/Scoreboard.test.ts#the board shows ground kills in Ground War and is unchanged elsewhere"
        status: pass
      - kind: unit
        ref: "src/renderer/ui/HUDElements/Scoreboard.test.ts#equal air kills are ordered by ground kills and then by deaths"
        status: pass
      - kind: unit
        ref: "src/renderer/ui/HUDElements/Scoreboard.test.ts#columns do not overlap at the longest callsign"
        status: pass
    human_judgment: false
  - id: D4
    description: The new column and the end-of-match table look right on screen.
    verification: []
    human_judgment: true
    rationale: "Tested with a recording canvas and a fake DOM; not seen in a running game."
duration: 6min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 10: Who destroyed what Summary

**Each confirmed ground kill now appears once in every pilot's kill feed, and the held board and end-of-match table carry a ground kill column in Ground War.**

## Performance

- **Duration:** about 6 min from the first edit (reading not counted)
- **Completed:** 2026-12-23T17:04Z
- **Tasks:** 2
- **Files modified:** 10 source and test files

## Accomplishments

- The pilot who made the kill gets the same highlight, splash call, sound and replay mark as for an aircraft. All three kinds of kill now go through one `confirmKill`.
- `sortStandings` orders the held board, the end-of-match table and `pickMVP`. A pilot with ground kills only can be MVP in Ground War.
- The pilot text on the held board is width-limited, so it never runs into the number columns.

## Task Commits

1. **Task 1: Read a ground kill in the feed on every machine** - `908fb82` (test), `c5b7f51` (feat)
2. **Task 2: Show ground kills on the board and the end-of-match table** - `dd68dd2` (test), `e4bfb34` (feat)
3. **Test harness follow-up** - `cbfad9c` (test)

## TDD evidence

Task 1: the BattlefieldSync test and the two feed tests failed on their assertions (no returned losses, no feed line, no confirmation). "the debrief counts only the pilot's own confirmed ground kills" passed at once: server-held units only die by the server's word, which already names the killer, so no code change was needed. Task 2: all three tests failed (no G column, no `sortStandings`, overlap at the long callsign). The RED classifier was not run (`tdd_mode` is not set). The tracer check for Task 1 was re-run after its commit (28 tests) before Task 2 started.

## Verification

- Full suite: 187 files, 2365 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed.

## Deviations from Plan

**1. [Rule 3 - Blocking] Two files outside the plan's list**
- `EntityManager.standingGroundUnit` gives the sync the unit's name and side. `HUD.setScoreboard` takes the ground scoring flag to the board. (`c5b7f51`, `e4bfb34`)

**2. [Rule 3 - Blocking] Existing test harness lacked the confirmation's collaborators**
- Five tests in `GroundHits.integration.test.ts` threw on a kill because their session had no radio, audio or replay. Stubs added; assertions unchanged. `plainWorld` in `BattlefieldSync.test.ts` gained `standingGroundUnit`. (`cbfad9c`)

## Issues Encountered

None.

## Next Phase Readiness

- **13-11:** ground state sent to a late or returning pilot must not be announced. Passing it through `BattlefieldSync.sync` with units standing would give one feed line per old loss, and a splash call for his own. Ignore the returned losses for that snapshot.
- The respawn card still orders pilots by air kills and deaths only.
- The end-of-match table still groups by team in free-for-all, as before.
- A loss with no killer reads "<unit>  went down", the same as an aircraft.

## Self-Check: PASSED

The new test file exists, the five task commits are reachable from HEAD and the six acceptance titles pass.
