---
phase: 12-jtac-callouts-cas-debrief
plan: "14"
subsystem: cas-mission
tags: [jtac, cas, debrief, replay, attack-assessor, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: PassRecord and the debrief block (12-04), deviation kinds (12-06 to 12-12), parked neutral trucks (12-10), the correction inside the report (12-13)
provides:
  - "CAS DEBRIEF block: required targets destroyed and remaining, weapons used, and one row per pass with weapons, mistakes, report and VIEW"
  - "casSummaryLines, passTitle and DEVIATION_LABELS in ui/CasDebriefSection.ts"
  - "CasDebrief.tasks and CasTask.name"
affects: [12-15, 12-16, 12-17, 13]

estimate:
  tokens: 36000
  tasks: 3
actuals:
  tokens: 5572
  tasks: 3
  commits: 6
plan_head_before: 9bf6b0bf2783d59258c6fd485df4aefaec8fea3b
plan_head_after: de910b0f2f0b35017e0e61153068223908a54048
commits: 6

tech-stack:
  added: []
  patterns:
    - "The debrief counts required targets in the radio's words (tallySentence)"

key-files:
  created: []
  modified:
    - src/renderer/ui/CasDebriefSection.ts
    - src/renderer/ui/CasDebriefSection.test.ts
    - src/renderer/ui/DebriefScreen.ts
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/AttackAssessor.test.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/mission/cas/CasCalls.ts

key-decisions:
  - "A pass row names its tasking only when two taskings were flown; the name is the phase's (Attack, New tasking)"
  - "Gun rounds after a rearm are counted down from the takeoff load"
  - "The debrief overlay uses 'safe center', so a long debrief can be scrolled to its top"

requirements-completed: []

coverage:
  - id: D1
    description: "Required targets destroyed and remaining, never the neutral lookalikes, and total weapons used"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#Open Field counts the required ural and excludes both neutral urals"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#neutral truck destruction leaves required totals unchanged even after despawn"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every pass is kept in order across a rearm, a re-task and a death in mid-pass"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a rearm does not lose or invent gun rounds"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#death in mid-pass still files that pass"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#keeps the first task's passes after a re-task"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#lists every pass in order with weapons, mistakes and the spoken report"
        status: pass
    human_judgment: false
  - id: D3
    description: "VIEW opens the replay at each pass's first release, and there is none without a recording"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#opens the replay at the first release of the pass"
        status: pass
    human_judgment: true
    rationale: "The replay viewer is mocked; nobody has watched it open from a pass row"
  - id: D4
    description: "The block reads at small window sizes"
    requirement: CAS-05
    verification:
      - kind: automated_ui
        ref: "headless Chrome render of DebriefScreen with eight synthetic passes at 800x600 and 500x500"
        status: pass
    human_judgment: true
    rationale: "Rendered outside the game with made-up data; the plan asks for a check in the game at phase end"

duration: 10min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 14: Debrief Timeline and Replay Links Summary

**The CAS debrief now says which required vehicles are destroyed and left, what was used, and walks the sortie pass by pass with a VIEW button at each first release.**

## Performance

- **Duration:** about 10 min from 02:51:40Z to the full gate at about 03:01Z; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Commits:** 6

## Accomplishments

- The block is titled CAS DEBRIEF, above COMBAT. It opens with "Destroyed: ...", "Remaining: ..." and "Weapons used: ...", with "(n on air defences)" where that applies.
- Each row: pass number, tasking when there were two, time since the recording began, weapons, mistakes or "No mistakes", and the report text or "No report".
- VIEW calls `viewReplay(recording, undefined, { marks, startTime })` with the pass's first release. A recording needs two frames or more.
- Mistake labels now read as the plan words them.
- Fixed: rounds fired on the first tick after a rearm were missing from the pass.
- A long debrief could not be scrolled to its top. In the render, plain centring put the title 366 to 500 px above the reachable area.
- `FlightSession.ts` is unchanged: `FlightResult.cas` was already filled for every outcome.

## For later plans

- `CasDebrief.tasks` (`{ id, name }[]`, the taskings flown) is a required field, and `CasTask` has `name`.
- `casDebriefRows(cas, recordingStartSec)` and `casDebriefSection(cas, recording?, marks?)`.
- 12-15: grade lines go between the CAS DEBRIEF heading and `casSummaryLines`.
- `tallySentence` is exported from `CasCalls.ts`.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Target totals (tracer) | `71392a1` (test, RED), `b35ac7b` (feat) |
| 2 Every pass retained | `f14ddaa` (test, RED), `e1bacf3` (fix) |
| 3 Timeline and VIEW | `8fbe697` (test, RED), `de910b0` (feat) |

Tracer gate: the Task 1 verify command passed again after `b35ac7b` (4 files, 222 passed) before Task 2.

## TDD evidence

- Task 1: `RED_EVIDENCE_OK` on the rendered "Open Field counts the required ural..." (no "Destroyed" line).
- Task 2: `RED_EVIDENCE_OK` on "a rearm does not lose or invent gun rounds" (29 recorded, 30 fired). The first record was rejected (`invalid_record`, multi-line array diff). The assertion was flattened and the record remade with the fix temporarily out, after the RED commit and before the fix commit.
- Task 3: `RED_EVIDENCE_OK` on "opens the replay at the first release of the pass". The RED commit's version of the two sortie tests had no real replay recorder; with the recorder added, the test was run again against the unimplemented source and failed on the missing buttons.
- Passed on first run, so regression coverage: both assessor totals tests, the death test and the re-task test.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- CasDebriefSection AttackAssessor CasCatalog CasOutcome` (after `b35ac7b`) | 4 files, 222 passed |
| `npm run test -- AttackAssessor CasRearm CasRetask CasOutcome` (before `e1bacf3`) | 4 files, 210 passed |
| `npm run test -- CasDebriefSection AttackAssessor CasRearm CasRetask CasOutcome` (before `de910b0`) | 5 files, 221 passed |
| `grep` for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` in `CasDebriefSection.ts` | none |
| `ci.sh` at `de910b0`: typecheck, lint, build | exit 0 |
| `ci.sh` at `de910b0`: `vitest run` | 185 of 186 files; 2549 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION`, Track 1 file or `FlightSession.ts` changed.

## Use of the Codex draft

Taken: the names `DEVIATION_LABELS`, `passTitle` and `casSummaryLines`, the time taken from the recording's first frame, the VIEW wiring and the block width. Changed: target names come from the radio's tally words and not a second name map; the tasking is named from the catalog and not by capitalising its id; no friendly fallback label, since `FRIENDLY_DAMAGED` is a landed kind. Its `toMatchObject` weakening was not taken: the `toEqual` gained the report text. All tests are new. Grade, verdict time and best-score code was left for 12-15 and 12-16.

## Changed expectations in landed tests

- "CAS PASSES" is now "CAS DEBRIEF" (the plan's title).
- "Hit the wrong vehicle" is now "Wrong target" (the plan's label).
- Two tests renamed to the plan's titles: "a sortie without an attack says so" and "a mission without a CAS task has no CAS block".

## Deviations from Plan

**1. [Rule 1] The overlay could not be scrolled to its top** once the content was taller than the window. `DebriefScreen.ts` now uses `justify-content: safe center`. It affects every debrief, only when the content overflows. Committed in `de910b0`.

**2. [Rule 3] Files outside `files_modified`:** `CasCatalog.ts` (`CasTask.name`), `CasCalls.ts` (one export).

**3. Listed but not changed:** `FlightSession.ts`. The roster intersection in Task 1 also needed no code: `CasTask.targetIds` is already built from the TARGET units only.

## Flagged assumptions

- A release made after a tasking's final report belongs to no pass (12-04), so it is not in "Weapons used". COMBAT still counts gun rounds and missiles.
- The tasking is named only when two were activated, not merely declared.

## Pending manual checks

- [ ] In the game, open VIEW on the first and last pass of a long sortie.
- [ ] Read the block at the smallest window in the game. The app sets no minimum window size.

## Known Stubs

None.

## Threat model

T-12-08 mitigated: every string is set with `textContent` and the row model holds plain text. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-15 can start. CAS-05 stays pending because 12-15 and 12-17 also list it.

## Self-Check: PASSED

The six commits are ancestors of HEAD, the nine acceptance titles of the three tasks were among the passing tests of the full run, and that run had only the known `LethalHits` failure.
