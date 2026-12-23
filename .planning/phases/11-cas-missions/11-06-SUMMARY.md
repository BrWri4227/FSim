---
phase: 11-cas-missions
plan: "06"
subsystem: mission
tags: [cas, depot, fratricide, check-fire, coordinates-only, radio, map]

requires:
  - "11-02 friendly ground guard in combatFeedback"
  - "11-03 CasCatalog, mark 'none', world-anchored phases"
  - "11-05 CasBda, held CAS win"
provides:
  - "Depot Ridge (card cas_depot_ridge): defended depot, coordinates only, two parked friendly trucks, altitude and egress restrictions"
  - "Fratricide lose condition, judged ahead of any win or next task"
  - "Voiced check-fire for a damaged friendly; orange recognition panels"
  - "CasBrief altitude limits and egress heading, on briefing, kneeboard and map"
affects: [11-07, 11-08]

actuals:
  tokens: 12768     # chars/4 over added lines from 1e36a73 to 8f65aa7, WAV excluded
  tasks: 3
  commits: 9        # measured: git rev-list --count plan_head_before..plan_head_after
commits: 9
plan_head_before: 1e36a7373849bd2d2903ba173df6882b9bff2f14
plan_head_after: d80218f5c85804dfef6c393b2ab33486d201aa94

tech-stack:
  added: []
  patterns:
    - "A unit is a friendly by its roster role FRIENDLY (buildCasMission holds role and team to each other)"
    - "Friendly ids accumulate across tasks and are never cleared within a sortie"

key-files:
  created:
    - src/test/casDepot.ts
  modified:
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/mission/cas/CasBda.ts
    - src/renderer/mission/cas/CasCalls.ts
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/mission/MissionTracker.ts
    - src/renderer/mission/ScenarioSpawner.ts
    - src/renderer/mission/scenarios.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/entities/GroundTarget.ts
    - src/renderer/FlightSession.ts
    - src/renderer/ui/BriefNavigation.ts
    - src/renderer/ui/CasBriefingScreen.ts
    - src/renderer/types/mission.ts
    - src/test/casOpenField.ts
    - tools/tts/cas11.json
    - tools/tts/README.md
    - src/renderer/audio/radioManifest.json
    - src/renderer/public/sounds/radio (12 new WAVs)

key-decisions:
  - "The fratricide report is text only: a multi-clip report cannot finish inside the 2 s loss pause"
  - "Friendly deaths are not counted or credited as kills; units without role FRIENDLY count as before"
  - "Restrictions are shown, not enforced (Phase 12 owns compliance)"

requirements-completed: []

duration: about 25min (start time not stamped)
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 06: Depot Ridge Summary

**Depot Ridge is flyable: destroy a shelter and three supply trucks from a grid, past an SA-8 and guns, and lose the mission if a friendly truck dies.**

## What plays

- Card after Open Field: A-10C with Bombs preselected, BROKEN, DAY, air or runway start.
- Targets: 1 shelter, 3 ural trucks at north 15500, east -6000. Threats (optional kills): SA-8, ZSU-23-4, ZU-23, no MANPADS.
- Friendlies: 2 BLUE ural trucks with orange panels, 700 m east, 150 m zone.
- Restrictions: 6000 to 15000 ft, egress heading 240 to 300.
- A friendly death fails the mission, whether it comes before, with or after the last target.
- A friendly damaged and still alive draws one urgent "Axe 21: Check fire, check fire, friendlies"; the mission continues.
- The shelter needs two 500 lb bombs. The recommended load finishes the set with threats alive (tested).

## Task commits

| Task | Test | Implementation |
|------|------|----------------|
| 1 Depot and fratricide | fad47d8 | be6cc7e |
| 2 Check-fire and panels | a95cefd | 9db62e1 |
| 3 Coordinates and restrictions | 8cbb6d5 | 7d530ac |
| Map label legibility | 7170484 | 8f65aa7 |
| Radio README | | d80218f |

## Public interfaces for later plans

- `types/mission.ts`: `LoseCondition` adds `'fratricide'`.
- `mission/scenarios.ts`: `DEPOT_RIDGE`. `casScenario` adds `'fratricide'` when any task roster has a `FRIENDLY`.
- `mission/cas/CasCatalog.ts`: `DEPOT_RIDGE_DEFINITION`, `DEPOT_RIDGE_CAS` (task id `depot`). `buildCasMission` rejects a non-finite egress heading and a floor not below the ceiling.
- `mission/cas/Brief.ts`: `CasBrief.altitudeLimitsFt?: { floor, ceiling }`, `CasBrief.egressHeadingDeg?: { from, to }`; `briefRestrictions` lists both; `briefedBearing` is exported.
- `mission/MissionTracker.ts`: `get friendlyLost(): boolean`; `recordGroundDestroyed(id)` sets it for any friendly of a task started so far; `evaluate` returns `failure` for it after the pilot-loss checks and before time limit, win or next phase.
- `entities/EntityManager.ts`: a `FRIENDLY` ground death emits `DESTROYED` with `friendlyToLocal: true` and the real `killerId`, leaves a wreck, and skips `groundKillCount`, `playerGroundKillCount` and `onEnemyDestroyed`.
- `entities/GroundTarget.ts`: `addRecognitionPanels()` (meshes named `recognition-panel`, own geometry and material per unit), called by `ScenarioSpawner`.
- `mission/cas/CasCalls.ts`: `CHECK_FIRE`; unit words for `shelter`.
- `mission/cas/CasBda.ts`: `startTask` adds the roster's friendlies; `update` calls check-fire for a tick's damage to any still standing, not while one is pending; `silence()` and `dispose()` abort it. `CasFieldState.live[].state.destroyed?` is read.
- `ui/BriefNavigation.ts`: `BriefNavigation.altitudeLimitsFt?`, `.egressHeadingDeg?`. When friendlies lie east of the target, the target label sits left and `FRIENDLY` right.
- `src/test/casOpenField.ts`: `casSortie(scenario, options)`; `openFieldSortie(options)` unchanged in behavior. `src/test/casDepot.ts`: `depotSortie(options)`.

For 11-07 and 11-08: rearming must not reset `CasBda` or `MissionTracker`, or earlier-task friendlies stop being protected. A new task with friendlies needs `friendlyZoneM`; new catalog words need clips.

## Verification

- `npx vitest run` (full): 168 files, 2126 passed, 1 skipped. Includes `a10Weapons`, `CasOutcome`, `MissionTracker`, `combatFeedback`, `CasMarks`, `CasStarts`, `CasCatalog`, `a10cScenarios`.
- `npm run typecheck`: exit 0. `npm run lint`: exit 0.
- Tracer gate after Task 1: `CasOutcome MissionTracker combatFeedback`, 70 passed.
- RED seen before each implementation: Task 1, 10 fratricide cases failing on behaviour; Task 2, 7; Task 3, 4 (restriction display); map labels, 1.
- The coordinates-only, JDAM source and release snapshot, Bombs-load and both-start tests passed on first run: that behaviour came from 11-03 and Phase 10. They are regression coverage, not RED/GREEN.
- Player death during final playback is covered by the existing 11-05 case in `CasOutcome`.
- Existing radio clips are byte-identical (12 WAVs added, none modified).
- `npm run build` was not run here (orchestrator).

## Deviations from Plan

**1. [Rule 2] Recognition panels are attached in `ScenarioSpawner`.** Role is assigned there after construction; the file was not in `files_modified`.

**2. [Rule 3] Voice catalog, manifest, clips and README.** `CasRadio.test.ts` requires every catalog report and brief line to be voiced.

**3. [Rule 3] Shared test harness.** `casSortie` was split out of `openFieldSortie`; `casDepot.ts` is new.

**4. [Rule 1] Leaving on the tick a friendly dies.** The abort path returns before the tracker is evaluated, so `FlightSession` checks `friendlyLost` there; without it the sortie ended `success`.

**5. [Rule 1] Map labels.** On the in-flight tasking map, `FRIENDLY` overprinted the target grid and altitude label, and the altitude label ran past the canvas. Found by computing label boxes.

**6. `CasMarks.ts` was not changed.** Mark `none` already returns early.

**7. Report enumeration test.** It now steps the fake audio clock 30 s at a time; with the added tasking it exceeded 60 s. It still enumerates every report.

**8. Plan text says negative east is friendly side.** Phases are world-anchored with right = east; positions follow that.

**Total:** 2 bugs fixed (4, 5), the rest are required wiring or test support. No scope added.

## Threat model

- T-11-06 (mitigated): membership is by the active rosters' `FRIENDLY` ids, which `buildCasMission` ties to team BLUE; killer id is preserved; the loss is judged before any win, next task or warning outcome (both event orders, same tick, one-blast and abort cases tested).
- T-11-SC: nothing installed.
- No new network, file or trust-boundary surface.

## Known Stubs

None.

## Pending manual checks

- Listen to the 12 new clips (9 depot lines, `shelter`, `shelters`, check-fire). Not heard by anyone yet.
- From the cockpit: friendly panels are recognisable against the zone, and tell apart from the enemy trucks.
- Fly Depot Ridge with Bombs: the depot is visible under BROKEN and finishable with defences alive; SA-8 difficulty feels right.
- Look at the briefing RESTRICTIONS box, kneeboard and in-flight map in the running game (label boxes were computed, not viewed).
- CAS-04 prohibition (no zone penalty in place of actual damage): flagged for manual review. Tests show a bomb inside the zone that touches nothing has no effect.

## Requirements

None marked complete.

- CAS-01: partly. 2 of 3 missions; Timber Edge is 11-08.
- CAS-04: the win and fail behaviour exists for Open Field and Depot Ridge. 11-07 and 11-08 also claim it, and the manual review is open.
- JTAC-08: partly. Red smoke (11-03) and coordinates only (here); the remaining Line 7 marks are not all built.

## Self-Check: PASSED

- `src/test/casDepot.ts` exists.
- fad47d8, be6cc7e, a95cefd, 9db62e1, 8cbb6d5, 7d530ac, 7170484, 8f65aa7 and d80218f are on `claude/phase-11-cas-missions`.
- STATE.md, ROADMAP.md, REQUIREMENTS.md and 11-VALIDATION.md were not edited.
