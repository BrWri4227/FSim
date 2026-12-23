---
phase: 11-cas-missions
plan: "05"
subsystem: mission
tags: [cas, jtac, bda, damage-report, mission-end, radio, tts]

requires:
  - phase: 11-02
    provides: Gun RELEASE and IMPACT events and GunSystem.activeRoundCount
  - phase: 11-04
    provides: CasCalls parts, cas11.json, CasMarks and the CAS session test harness
  - phase: 08
    provides: RadioVoice and the offline generator
provides:
  - One JTAC damage report per weapon pass, spoken and on the comms line
  - A CAS win held until the last report has been heard; pilot loss overtakes it
  - A task-reported signal and task-tagged report history for re-tasking
  - Bundled speech for every report a catalog tasking can give
affects: [11-06, 11-07, 11-08, 11-09]

actuals:
  tokens: 17628    # chars/4 over added lines from eff4a36 to 5ece11e, WAV files excluded
  tasks: 3
  commits: 6       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 6
plan_head_before: eff4a36684e81df0ed4d3cff810e6728e36250e4
plan_head_after: 5ece11e22b538ecdddfd9b9da46ec8bca2f3824e

tech-stack:
  added: []
  patterns:
    - "A pass is closed by sim-time quiet plus a count of the player's weapons still out"
    - "A mission's verdict is latched by MissionTracker at once; only its presentation waits"

key-files:
  created:
    - src/renderer/mission/cas/CasBda.ts
    - src/renderer/mission/cas/CasBda.test.ts
    - src/renderer/mission/cas/CasOutcome.test.ts
    - src/test/casOpenField.ts
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/FlightSession.tickOrder.test.ts
    - src/renderer/weapons/BombSystem.ts
    - src/renderer/mission/cas/CasCalls.ts
    - src/renderer/mission/cas/CasRadio.test.ts
    - src/test/casSession.ts
    - tools/tts/cas11.json
    - tools/tts/README.md
    - src/renderer/audio/radioManifest.json
    - src/renderer/public/sounds/radio/

key-decisions:
  - "A report forced out by pilot loss or mission failure is text only, never spoken"
  - "Only damage to a briefed target is 'Damage only'; striking another enemy unit alone is 'No targets destroyed'"
  - "The debrief follows the final report by 1.5 sim seconds"
  - "Aborting while the final report plays counts as the win already latched"
  - "Playback time limits are scaled by time acceleration"

patterns-established:
  - "CasRadio.test.ts enumerates every report each catalog tasking can give and requires clips for it"

requirements-completed: []

coverage:
  - id: D1
    description: "One report per pass, five quiet seconds after the last impact and with no player weapon out, from real gun, bomb, cluster, rocket and missile paths"
    requirement: JTAC-12
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasBda.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "A win is held for its final report; a loss wins a fatal tie and overtakes a held win; abort, disposal and Continue Flying"
    requirement: CAS-04
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasOutcome.test.ts"
        status: pass
    human_judgment: true
    rationale: "The end of the mission has not been played"
  - id: D3
    description: "Open Field flown through brief, smoke, a miss, two tanks and the truck to the debrief and on, on the real radio and clips"
    requirement: CAS-01
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts#the Open Field final report"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the new clips or flown the sortie"

duration: 10min
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 05: Damage reports and the end of the mission Summary

**Axe 21 now reports each weapon pass on Open Field from confirmed deaths, and the debrief waits until the last report has been heard, while the pilot can still be lost.**

## Performance

- **Duration:** about 10 min from the first test commit (19:43 local) to the last code commit (19:53); context reading before that was not timed
- **Tasks:** 3 of 3

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 One pass, one report (tracer) | `e6cac82` | `c2430c5` |
| 2 Misses, losses and the final report | `ed20809` | `10b5380` |
| 3 Bundled speech and the whole mission | `6c5ea32` | `5ece11e` |

Tracer gate: `npm run test -- CasBda FlightSession.tickOrder` passed (11 tests) before Task 2.

## What a report says

`Axe 21: [<effect>.] <count> destroyed, <count> remaining[. From the smoke, <direction> <distance>]`

- `<effect>` appears only when the pass destroyed no target: `No effect`, `Damage only` or `No targets destroyed`.
- Nothing left reads `no targets remaining`.
- A summary (no pass behind it) has no effect and no reference, and counts all destroyed targets.
- The reference runs from the newest task wreck to the nearest survivor; roster order breaks both ties.

## Public interfaces for later plans

```ts
// mission/cas/CasBda.ts
export const PASS_QUIET_SEC = 5, END_PAUSE_SEC = 1.5, TERMINAL_PASS_SEC = 60
export const PLAYBACK_START_SEC = 20, PLAYBACK_GRACE_SEC = 2
interface CasFieldState { outstanding: number; live; wrecks }
interface CasReport {                      // frozen
  taskId; number; kind: 'pass' | 'summary'; effect: PassEffect | null
  destroyed: readonly TargetTally[]; remaining: readonly TargetTally[]
  final: boolean; atSec: number; call: CasCall }
interface CasBdaDeps {
  bus: CombatEventBus; shooterId: string; radio: BriefRadio
  onText: (start: RadioStart, lost: boolean) => void
  simRate?: () => number }
new CasBda(deps)                           // one per sortie
bda.startTask(task)                        // resets the pass and counts, keeps history
bda.update(nowSec, field)                  // tick [8]
bda.lose()                                 // flush once, as text
bda.silence(); bda.dispose()
bda.history                                // readonly CasReport[], all taskings
bda.generation                             // up by one per startTask
bda.taskReported                           // final report played, unavailable or timed out
bda.readyToEnd                             // the same, plus END_PAUSE_SEC

// mission/cas/CasCalls.ts
interface TargetTally { targetId: string; count: number }
type PassEffect = 'destroyed' | 'damaged' | 'other' | 'none'
reportSentences(effect | null, destroyed, remaining): CallSentence[]
FROM_SMOKE, NO_EFFECT, DAMAGE_ONLY, NO_TARGETS_DESTROYED, NO_TARGETS_REMAINING, DESTROYED, REMAINING
// UNIT_TYPES (module-private): t90 and ural. Count words one to six. Distances 50 to 500 m.

// weapons/BombSystem.ts
get outstandingCount(): number             // bombs plus pending clusters

// FlightSession: private casBda, casWon, casField()
// test/casOpenField.ts: openFieldSortie(options)
// test/casSession.ts: launchSortie(scenario, { stores, weapons, judged, voice }); bus, onComplete; fakeRadio().end(call, outcome)
```

Clip ids added: `jtac.from_smoke`, `no_effect`, `damage_only`, `no_targets_destroyed`, `no_targets_remaining`, `destroyed`, `remaining`, `count_1` to `count_6`, `unit_tank`, `unit_tanks`, `unit_truck`, `unit_trucks`, `m_200` to `m_500`.

### Notes by plan

- **11-06:** the tracker's `failure` branch already calls `casBda.lose()`, so a fratricide verdict flushes a text report. Hits on BLUE units are ignored by the reports. `shelter` needs a `UNIT_TYPES` entry and two clips.
- **11-07:** nothing here depends on ammunition. A dry trigger opens no pass, and history survives a rearm.
- **11-08:** wait on `taskReported` (check `generation`), then call `startTask(nextTask)`. `startBriefing` still takes `tasks[0]` for both `CasMarks` and `CasBda`. `casWon` is set only by the tracker's `success`.
- **11-09:** `CasRadio.test.ts` enumerates every report for every tasking in `SCENARIO_CATALOG`, so a new target type, more than six of one type or a wreck more than 500 m from a survivor fails it.
- **Phase 12:** when a pilot is lost and the last pass report already covers the count, no new report is made, so that last entry has `final: false`.

## Verification

Run on 2026-12-22.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation, with a constant-only `CasBda` | 5 failed on behaviour, 1 negative case passed |
| Task 2 tests before implementation | 22 new failed on behaviour; the tick-order case was added just after the first run |
| Task 3 tests before implementation | report speech, long distances and the end-to-end audibility failed for missing clips |
| `vitest run` (whole suite, at `5ece11e`) | 168 files, 2077 passed, 1 skipped |
| `npm run typecheck`, `npm run lint` | exit 0 |
| Generator | 78 clips; the 54 committed before are byte-identical; a second run was identical |
| `npm run build`, `npm run dist:win`, `verify-radio-package.cjs`, `tools/radio-smoke` | not run |

The 24 new clips are about 1.0 MB. Length, level and hash are checked. **They have not been listened to.**

### End-to-end evidence

`CasRadio.test.ts#the Open Field final report`, from the air start on the real tick, weapons, bus, tracker, result building and `RadioVoice`: nine brief lines, "Mark on the way", "Mark on top" with its correction, then

1. `Axe 21: No effect. Two tanks, one truck remaining`
2. `Axe 21: Two tanks destroyed, one truck remaining. From the smoke, west one hundred`
3. `Axe 21: One truck destroyed, no targets remaining`

each audible from committed clips, one `success` result with `canContinue`, and no further report after Continue Flying. In that test the passes are real gun bursts, but the vehicles are destroyed by applied damage so that the counts are fixed.

## Deviations from Plan

1. **[Rule 3] Files outside `files_modified`.** `CasCalls.ts` (report wording and clip ids), the TTS README, `src/test/casSession.ts` and the new `src/test/casOpenField.ts`.
2. **Loss reports are never spoken.** The plan allows text when audio cannot finish before player-down handling; a multi-clip report cannot finish in 1.5 s, and after an ejection nobody is in the jet. The text also goes out as a HUD caption, since the comms line is not drawn then.
3. **Two new calls.** `Damage only` and `No targets destroyed` (only the AAA struck) are beyond the wording approved in CONTEXT.
4. **Choices the plan left open.** The 1.5 s pause, the 60 s cap on a pass once every target is gone, the 20 s wait to get on the air, limits scaled by time acceleration, abort during the final report counting as success, and a held brief not starting once the targets are gone.
5. **Test fixes during work.** Two Task 1 expected strings gained the wreck reference in Task 2. The end-to-end helper first let the jet fly into the ground after a diving pass.

`MissionTracker`, wire files and the protocol are unchanged.

## Threat model

T-11-05: deaths are counted once per tasking and id; units off the roster are ignored; every waiting report has a sim-time limit and the radio queue is capped; callbacks after `startTask`, `silence` or `dispose` do nothing; bus listeners are removed on disposal. T-11-SC: nothing was installed.

## Known Stubs

None.

## Pending manual checks

- Listen to the reports. They are joined from single words ("two", "tanks", "destroyed"), so pacing and intonation may need work.
- Compare the spoken direction and distance with the wreck and vehicles in the scene.
- Continue from the success debrief, fly home and land.
- After death and after ejection, confirm the report caption is readable.
- At 4x time acceleration, confirm the final report is not cut off.
- Package check: build, `verify-radio-package.cjs` and `tools/radio-smoke/run.cjs`.

## Requirements

`requirements-completed: []`.

- **JTAC-12** partly: pass and terminal reports for Open Field; the other missions do not exist yet.
- **CAS-04** partly: success by target set and pilot loss; fratricide is 11-06.
- **CAS-01** partly: the first mission is complete in automated tests; two missions remain.

The plan's prohibition (no unconfirmed damage or missed shot presented as destroyed) has passing tests and stays flagged for manual review.

## Self-Check: PASSED

`CasBda.ts`, `CasBda.test.ts`, `CasOutcome.test.ts` and `casOpenField.ts` exist, and commits `e6cac82`, `c2430c5`, `ed20809`, `10b5380`, `6c5ea32` and `5ece11e` are ancestors of HEAD.
