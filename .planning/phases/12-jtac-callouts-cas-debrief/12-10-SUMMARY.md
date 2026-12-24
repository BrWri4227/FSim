---
phase: 12-jtac-callouts-cas-debrief
plan: "10"
subsystem: cas-mission
tags: [jtac, cas, neutral-vehicles, mission-catalog, vitest]
provides:
  - "Two parked NEUTRAL ural trucks (team RED, group parked) appended to each of the four tasks"
affects: [12-11, 12-14, 12-17]
actuals:
  tasks: 3
  commits: 2
plan_head_before: 18bf3946d84de4d9aa256289b4d271c42e6c87d6
plan_head_after: 8bc967b0b7c30bb1196bfb0a696afeb91b075de7
commits: 2
key-files:
  created: []
  modified:
    - src/renderer/mission/cas/CasCatalog.ts
key-decisions:
  - "The trucks are appended last, so every unit id from Phase 11 is unchanged"
  - "A NEUTRAL unit may be on either team; every other role keeps its one team"
requirements-completed: []
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 10: Neutral Trucks Summary

**Every CAS task now has two parked trucks that nobody briefed. Losing them changes no objective, verdict or remaining count.**

## How this plan was carried out

The Claude executor stopped on a usage limit before committing anything. Codex then wrote the implementation and tests in this worktree but could not write to Git. The orchestrator separated this plan's changes from Codex's unfinished drafts of 12-11 to 12-17, reviewed them, ran the checks below and committed them. The complete original is kept at `refs/backup/codex-12-10-to-17`.

## Accomplishments

- Each truck is 300 to 600 m from every target, 200 m or more off every allowed attack line, 300 m or more from friendlies and 200 m or more from threats, checked on spawned positions from both starts.
- Every bomb in the catalog, centred on each target, leaves both trucks undamaged.
- No friendly had to move, so line 8 and its clips are unchanged. No WAV was generated or deleted.

## Task Commits

| Tasks | Commits |
|-------|---------|
| 1 to 3 | `befbd30` (test, RED), `8bc967b` (feat) |

## TDD evidence

With the new tests on the old catalog, 16 tests failed. Two of those came from draft tests of later plans that had not yet been removed; the other 14 are this plan's and include all four new acceptance titles except the bomb pattern test, which passes without trucks. All pass at `8bc967b`.

## Verification

`ci.sh` on the content of `8bc967b`: typecheck, lint and build exit 0; 184 of 185 test files, 2459 passed, 1 failed (known), 1 skipped. The known failure is the `LethalHits` test in deferred-items.md.

## Deviations from Plan

- One RED and one GREEN commit cover all three tasks, because the work arrived as one uncommitted change.
- `CasBda.test.ts` changed as well: it counts all ground units.
- `rosterUnit` in `CasCatalog.ts` now accepts a NEUTRAL unit on either team. The plan asks for RED trucks and the old check refused them.

## Flagged assumptions and pending manual checks

- [ ] Confirm in the game that both trucks are visible on each task, and not hidden by trees at Timber Edge.

## Threat model

T-12-06 mitigated by the spacing test on spawned positions. T-12-SC: nothing installed.

## Self-Check: PASSED

Both commits are ancestors of HEAD, the four acceptance titles pass, and no file under the clip folder was deleted.
