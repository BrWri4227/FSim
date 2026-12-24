---
phase: 12-jtac-callouts-cas-debrief
plan: "16"
subsystem: persistence
tags: [cas, debrief, personal-best, logbook, localstorage, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: result.cas.score.grade and result.cas.verdictTimeSec, frozen at the first verdict (12-15)
provides:
  - "recordCasBest, CasBestEntry, CasBestResult and isCasGrade in persistence/CasBest.ts, stored under casBests"
  - "Optional casGrade on SortieRecord"
  - "casBest option on DebriefScreen, shown in place of the time-only line"
affects: [12-17, 13]

estimate:
  tokens: 30000
  tasks: 2
actuals:
  tokens: 6425
  tasks: 2
  commits: 5
plan_head_before: d15b25118c81f71fef5f066560dca3e178216e45
plan_head_after: a0df63cdf4b66b818a7025219664b3bc871e1bfb
commits: 5

tech-stack:
  added: []
  patterns:
    - "A new kind of record gets its own storage key; the old key is left as written"

key-files:
  created:
    - src/renderer/persistence/CasBest.ts
    - src/renderer/persistence/CasBest.test.ts
    - src/renderer/App.test.ts
  modified:
    - src/renderer/persistence/Logbook.ts
    - src/renderer/persistence/Logbook.test.ts
    - src/renderer/persistence/index.ts
    - src/renderer/App.ts
    - src/renderer/ui/DebriefScreen.ts
    - src/renderer/ui/CasDebriefSection.test.ts

key-decisions:
  - "CAS bests use CasGrade from CasScore.ts; persistence already imports from mission, so there is one grade type"
  - "A CAS win writes casBests only; an existing time-only record for a CAS mission stays in bests, unread and unchanged"
  - "A bad casGrade on a logbook record costs only that field; entries that are not objects are skipped"

requirements-completed: []

coverage:
  - id: D1
    description: "The CAS best is the better grade, then the faster verdict time; an equal result writes nothing"
    requirement: CAS-06
    verification:
      - kind: unit
        ref: "src/renderer/persistence/CasBest.test.ts#a better grade beats a faster time"
        status: pass
      - kind: unit
        ref: "src/renderer/persistence/CasBest.test.ts#the faster time breaks a tie and an equal run is not a new best"
        status: pass
      - kind: unit
        ref: "src/renderer/persistence/CasBest.test.ts#ignores corrupt grades and times"
        status: pass
      - kind: integration
        ref: "src/renderer/App.test.ts#a CAS win is ranked by grade at its verdict time, and the saved times stay as they were"
        status: pass
    human_judgment: false
  - id: D2
    description: "Saved times and old logbook records load and total as before"
    requirement: CAS-06
    verification:
      - kind: unit
        ref: "src/renderer/persistence/CasBest.test.ts#saved times are byte for byte the same after a CAS best is recorded"
        status: pass
      - kind: unit
        ref: "src/renderer/persistence/Logbook.test.ts#old logbook records without a grade still total"
        status: pass
      - kind: unit
        ref: "src/renderer/persistence/Logbook.test.ts#invalid optional CAS grades do not alter career totals"
        status: pass
    human_judgment: true
    rationale: "The D-16 prohibition is judgment-verified, and no test has read the pilot's real saved data"
  - id: D3
    description: "The CAS debrief shows the run's grade and time beside the best"
    requirement: CAS-06
    verification:
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#shows the grade beside the best at the verdict time, in place of the time-only line"
        status: pass
    human_judgment: true
    rationale: "Rendered into a stand-in DOM; nobody has looked at it in the game window"

duration: 3min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 16: CAS Personal Best Summary

**A CAS mission's personal best is now the best grade with the faster verdict time breaking ties, saved under its own key, and the logbook keeps each CAS sortie's grade. Other missions keep time only.**

## Performance

- **Duration:** about 3 min from the first edit to the last checks (03:20Z to 03:23Z on 2026-12-24 UTC); reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 2 of 2
- **Commits:** 5

## Behaviour as landed

| Case | Result |
|---|---|
| Solo CAS win, first one | `casBests["<scenarioId>\|<aircraft>"] = { grade, seconds }`; "First grade: A in 6:12.0" |
| Better grade, or same grade and less time | Saved; "NEW BEST GRADE A in 6:12.0 (was B in 7:02.0)" |
| Anything else | Nothing written; "This run ... Personal best ..." |
| Continue Flying, then leave | Same frozen grade and time, so nothing is written and the sortie is logged once |
| Failure, abort, ejection, death, match end, multiplayer | No best of either kind |
| Non-CAS solo win | `bests` as before |

`seconds` is `result.cas.verdictTimeSec`, not the flight time.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Recognize a better grade on the debrief (tracer) | `aed6680` (test, RED), `86bf35b` (feat) |
| 2 Career history with and without grades | `10b267c` (test, RED), `2992313` (feat), `a0df63c` (test, unused import) |

Tracer gate: the Task 1 verify command passed again after `86bf35b` (2 files, 15 passed) before Task 2.

## TDD evidence

- Task 1: 22 new tests failed on assertions against a stub. `RED_EVIDENCE_OK` on "ranks every grade above the ones below it".
- Task 2: 3 new tests failed on assertions. `RED_EVIDENCE_OK` on "invalid optional CAS grades do not alter career totals", after a one-line assertion was put first (the classifier rejected the multi-line diff as `invalid_record`).
- "old logbook records without a grade still total" passed on its first run: it guards existing behaviour and is not RED evidence. No REFACTOR commit.

## Verification

Run on 2026-12-23 at `a0df63c`.

| Step | Result |
|------|--------|
| `npm run test -- CasBest PersonalBest Logbook --reporter=verbose` (at `2992313`) | 3 files, 23 passed; all six acceptance titles among them |
| `grep -Fc "recordCasBest" src/renderer/App.ts` | 2 |
| `git diff d15b251..HEAD` for `PersonalBest.ts` | unchanged |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 188 of 189 files; 2596 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07).

## Use of the Codex draft

Taken: the logic of `CasBest.ts`, the filter in `loadLogbook`, the `casGrade` field, the routing in `App.ts`, the debrief line and several test cases. Changed: `CasGrade` replaces the draft's second type `CasBestGrade`; the logbook test now also checks that appending leaves earlier records as written; `App.test.ts` and `CasBest.test.ts` were rewritten in part, with cases for `__proto__` and `constructor` names, every grade rank and unparsable storage. Only the CAS best test was taken from the draft's `CasDebriefSection.test.ts`, rewritten; the rest of that file, and its change of `DebriefScreen` from `safe center` to `center`, were not.

## Deviations from Plan

**1. Test files outside `files_modified`.** `src/renderer/App.test.ts` (new) covers the real `enterDebrief` routing and both screen construction paths, with `DebriefScreen` and `FlightSession` mocked. `ui/CasDebriefSection.test.ts` covers the debrief line. No auto-fixes.

## Flagged assumptions

- A CAS mission finished before this change has only a time in `bests`. It is kept but no longer read or shown, and the first graded win says "First grade". An ungraded time cannot be ranked against a grade.
- The debrief shown a second time for one sortie reads "This run X   Personal best X", not "NEW BEST" again.
- A win can grade F (overall below 60) and is saved as a best until a better one.
- The next logbook write drops entries that are not objects and bad grade fields; the next CAS best write drops corrupt `casBests` entries. Valid records are rewritten as they were.

## Pending manual checks

- [ ] D-16 prohibition: with the existing saved data, confirm that best times and career totals are the same after this build.
- [ ] Fly a CAS mission twice and read the best line in the game window.
- [ ] Fly a CAS mission, press Continue Flying, leave, and confirm one logbook sortie was added.

## Known Stubs

None.

## Deferred Issues

`formatTime` can print "6:60.0" for 419.97 s. It predates this plan, which was to leave `PersonalBest.ts` unchanged; the CAS line uses it too. Logged in `deferred-items.md`.

## Threat model

T-12-09 mitigated: grade and seconds are filtered and each entry rebuilt on load, and `CasBest.ts` never touches `bests`. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-17 can start. CAS-06 stays pending because 12-17 lists it.

## Self-Check: PASSED

`CasBest.ts`, `CasBest.test.ts` and `App.test.ts` exist, the five commits are ancestors of HEAD, the six acceptance titles passed, only `PersonalBest.ts` reads or writes `bests`, and the full run had only the known `LethalHits` failure.
