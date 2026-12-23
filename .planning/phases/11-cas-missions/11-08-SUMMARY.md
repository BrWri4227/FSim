---
phase: 11-cas-missions
plan: "08"
subsystem: mission
tags: [cas, retasking, laser, white-wp, jtac, voice, tree-line]

requires:
  - "11-02 9-line and CasMarks, 11-05 CasBda and held win, 11-06 friendly protection, 11-07 rearm"
  - "Phase 10: Mixed CAS load, Maverick and laser-guided bomb behaviour"
provides:
  - "Timber Edge: two taskings in one sortie, the second given in flight"
  - "Coded JTAC laser and white WP marks; attack-heading restriction on the map"
affects: [11-09]

actuals:
  tokens: 17400     # chars/4 over added lines from e7d0aec to f306aa8, WAVs excluded
  tasks: 3
  commits: 6        # measured: git rev-list --count plan_head_before..plan_head_after
commits: 6
plan_head_before: e7d0aec8785b9bf458339287724cba329cd3d022
plan_head_after: f306aa8cbccdaf3bd888bb5b13a90955bb022adb

tech-stack:
  added: []
  patterns:
    - "A CAS phase is released by its damage report and a sim pause, not by MissionPhase.delaySec"
    - "One task replacement path: startBriefing(task, inFlight) swaps every cue at once"

key-files:
  created:
    - src/renderer/mission/cas/CasRetask.ts
    - src/renderer/mission/cas/CasRetask.test.ts
    - src/renderer/public/sounds/radio/jtac.brief_timber_edge_line1..9.wav
    - src/renderer/public/sounds/radio/jtac.brief_timber_column_line1..9.wav
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/battlefield/CasMarks.ts
    - src/renderer/mission/MissionTracker.ts
    - src/renderer/mission/scenarios.ts
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/mission/cas/CasBda.ts
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/ui/BriefNavigation.ts
    - tools/tts/cas11.json

key-decisions:
  - "A weapon still out at the handoff is not reported against the second tasking"
  - "In flight the pod laser code is left alone when it already matches or a weapon is out"
  - "A run already closing when the second tasking arrives gets its mark without a visit to the new IP"
  - "The second target set is one T-90 and two trucks with a ZU-23, about 3 km east, with no friendlies"

requirements-completed: []

coverage:
  - id: D1
    description: "Timber Edge card, units, tree line, attack-heading restriction on the map, coded laser that the Maverick and GBU-12 use"
    requirement: JTAC-08
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasMarks.test.ts#the coded JTAC mark on Timber Edge"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasCatalog.test.ts#Timber Edge"
        status: pass
    human_judgment: true
    rationale: "Tree-line visibility and the map were not looked at in the running game"
  - id: D2
    description: "Report, two sim seconds, one replacement brief and spawn; cancelled by a friendly death, the pilot's loss, abort or teardown"
    requirement: CAS-07
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRetask.test.ts#the second tasking"
        status: pass
    human_judgment: true
    rationale: "CAS-07 prohibition is flagged for manual review"
  - id: D3
    description: "White WP burst and wind-drifting smoke for 60 sim seconds, with a correction from where it landed"
    requirement: JTAC-08
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasMarks.test.ts#the white WP mark"
        status: pass
    human_judgment: true
    rationale: "Appearance not checked by eye"
  - id: D4
    description: "Both taskings from either start on one load: laser, report, white WP, report, one debrief"
    requirement: CAS-03
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRetask.test.ts#the WP replacement from the %s start"
        status: pass
    human_judgment: true
    rationale: "The jet is placed by the test, not flown; targets are destroyed by direct damage, so ammunition sufficiency is not proven"
  - id: D5
    description: "Eighteen voiced brief lines"
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the clips"

duration: "not measured (split across two sessions by a usage-limit pause)"
completed: 2026-12-23
status: complete
---

# Phase 11 Plan 08: Timber Edge and in-flight re-tasking Summary

**Timber Edge is flyable: tanks on a tree line marked by a coded laser, then, after the damage report and two sim seconds, a second 9-line for a vehicle column marked with white WP, on the same jet and load.**

## What the pilot sees

- Card order: Open Field, Timber Edge, Depot Ridge.
- Leg one: IP Flint, laser code 1564, attack heading 330-030 drawn on the map, two T-90s, friendlies 700 m west, a ZSU-23-4 and two missile teams.
- When the last tank's report has played, two sim seconds later: phase banner, new brief read at once from line 1, new map, IP Amber and target steerpoints, new report.
- Leg two: white WP on a run heading in, then "Mark on top" with a correction.
- Only both sets win. A leg-one friendly still fails the mission.

## Task commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 Timber Edge and the coded laser (tracer) | `1d8f227` | `d37c14b` |
| 2 Second 9-line after the damage report | `45a5b82` | `8ba010e` |
| 3 White WP, both starts, cancellation | `dd310a3` | `f306aa8` |

Tracer gate: `npm run test -- CasMarks CasCatalog Marks MaverickSeeker laserGuidance` passed (142 tests) before Task 2.

## Public interfaces for later plans

```ts
// mission/cas/CasCatalog.ts
TIMBER_EDGE_DEFINITION, TIMBER_EDGE_CAS          // tasks: 'treeline' then 'column'
// unit ids: gt:cas_timber_edge:treeline:<i>, gt:cas_timber_edge:column:<i>

// mission/scenarios.ts
TIMBER_EDGE                                      // SCENARIO_CATALOG: OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE

// mission/cas/Brief.ts
type BriefMark = 'none' | 'red smoke' | 'white WP' | 'laser'

// mission/cas/CasRetask.ts
export const RETASK_PAUSE_SEC = 2
new CasRetask().due(nowSec, { generation, taskReported })   // boolean

// mission/MissionTracker.ts
MissionTickState.nextTaskReady?: boolean         // the only thing that releases a CAS scenario's next phase

// battlefield/CasMarks.ts
export const LASER_SEC = 60, JTAC_LASER_SOURCE = 'jtac'
CasMarksDeps.marks?: Pick<Marks, 'set'>          // needed for a laser mark
CasMarksDeps.inFlight?: boolean                  // a run already closing counts without the IP

// ui/BriefNavigation.ts
BriefNavigation.finalAttackHeadingDeg?: { from: number; to: number }

// FlightSession, private
startBriefing(task = scenario.cas?.tasks[0], inFlight = false)   // beginPhase calls it for CAS phases
endTasking(replacing = false)
casRetask: CasRetask | null

// test helpers
casSortie(scenario, { start: 'runway', ... })    // test/casOpenField.ts
launchSortie's session stub now sets casRetask: null             // test/casSession.ts
```

Clips: `jtac.brief_timber_edge_line1..9` and `jtac.brief_timber_column_line1..9`, listed in `tools/tts/cas11.json`.

For 11-09:

- A new private field on `FlightSession` that the tick reads must also be set in `launchSortie`'s stub. A missing one reads as a truthy placeholder; `casRetask` did exactly that and released the second tasking at once.
- A future tasking with a different laser code would not load it while a weapon is still out. Both Timber Edge codes are 1564, so this does not occur today.

## Verification

Run on 2026-12-22 and 2026-12-23.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation | 9 failed, 36 passed; the CasMarks suite did not load |
| Task 2 tests before implementation | 17 of 17 failed against a temporary stub |
| Task 3 tests before implementation | 6 failed, 142 passed |
| `vitest run` (whole suite, on the code committed as `f306aa8`) | 170 files, 2210 passed, 1 skipped |
| `npm run typecheck`, `npm run lint` | exit 0 |
| Existing radio clips | byte-identical; 18 added, none changed or removed |
| `npm run build`, `npm run ci` | not run (orchestrator) |

With typecheck, lint and two test shards run at once, two tests passed the 5 s limit: `scenarioEngagement` "commits one missile at a time per shooter" and `laserGuidance` "hits the spot from every release height and aim offset". Each takes about 1.3 s alone, and the whole suite run by itself passes. Neither file was changed.

The rearm, both-start and readiness cases added in Task 3 passed on first run. They are regression coverage, not RED/GREEN.

## Deviations from Plan

1. **[Rule 1] Weapons out at the handoff.** `CasBda` opened a pass on leg two for a leg-one round landing late. Only a new release opens a pass until those weapons are gone. `CasBda.ts` was not in `files_modified`.
2. **[Rule 1] Session test stub.** It lacked `casRetask` (see above).
3. **[Rule 3] Files outside `files_modified`:** `Brief.ts`, `BriefNavigation.ts` and its test, `scenarios.ts`, `CasCatalog.test.ts`, `test/casSession.ts`, `test/casOpenField.ts`, and the voice catalog, manifest, clips and `tools/tts/README.md`.
4. **Pod.** The plan says to replace the laser code. In flight it is loaded only when it differs and nothing is out, so a laser-guided bomb keeps its guidance. The pilot's own pod track is not touched.
5. **Laser on a wreck.** The spot goes off when its tank dies; the next run marks the survivor.
6. **Calls.** Laser and WP use the existing "Mark on the way" and "Mark on top" clips. No new call clips or unit words were needed.
7. **Changed expectations.** `BriefNavigation.test.ts` now expects the attack-heading wedge and label. In tests written for this plan, three expectations were wrong as first written (the map target has only north and east; an ejection needs time to reach the ground; a column puff is laid in the same step as the burst) and two imports were unused.

Wire files and the protocol are unchanged, and nothing was installed.

## Threat model

T-11-08: the pause is keyed to the report generation, the phase index moves once, `CasMarks.dispose` removes the old spot and aborts its calls, and tests cover failure, duplicate and late report endings and teardown. T-11-SC: nothing was installed.

## Known Stubs

None.

## Pending manual checks

- Listen to the 18 new clips.
- Look at the tree line at low and high detail: the tanks should be findable but backed by trees.
- Fly both taskings on one Mixed CAS load: laser then WP order, call signs, map replacement, and whether the load is enough.
- Judge the difficulty of the missile teams and ZSU-23-4.
- Look at the white WP burst and smoke against red smoke.
- CAS-07 prohibition (no lost first-task results, no flight reset): tests pass, manual review still open.

## Requirements

`requirements-completed: []`. All six are served; none is closed.

| Requirement | State |
| --- | --- |
| CAS-01 | All three missions now exist; difficulty not judged in play |
| CAS-03 | Both starts tested for Timber Edge; not flown |
| CAS-04 | Both sets needed to win, friendlies of both legs protected; in-game check open |
| CAS-07 | Built; manual review open |
| JTAC-08 | Laser with code and white WP added; appearance not checked by eye |
| JTAC-12 | Reports carry across both taskings; clips and timing not heard in play |

## Self-Check: PASSED

`CasRetask.ts` and `CasRetask.test.ts` exist, and `1d8f227`, `d37c14b`, `45a5b82`, `8ba010e`, `dd310a3` and `f306aa8` are ancestors of HEAD.
