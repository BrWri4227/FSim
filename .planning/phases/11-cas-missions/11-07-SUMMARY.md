---
phase: 11-cas-missions
plan: "07"
subsystem: mission
tags: [cas, rearm, loadout, landing, hud, sortie-stats]

requires:
  - "Phase 10: station validator, rack accounting, pod and store meshes"
  - "11-03 CAS starts, 11-05 CasBda and held win, 11-06 friendly protection"
provides:
  - "Rearm on the home runway in solo CAS sorties: 10 sim seconds, once per landing"
  - "PlayerAircraft.snapshotLoadout / restoreLoadout"
affects: [11-08, 11-09]

actuals:
  tokens: 7300      # chars/4 over added lines from 0e22e65 to ca17a5e
  tasks: 2
  commits: 4        # measured: git rev-list --count plan_head_before..plan_head_after
commits: 4
plan_head_before: 0e22e657fe6cb60f4c0c750befb95b153bf91e65
plan_head_after: ca17a5e5357307a38ed2da2714472fd9929ebb39

tech-stack:
  added: []
  patterns:
    - "A landing is identified by the LandingRecord's touchdown object"
    - "A rebuilt store comes from the loadout validator; only counts and tank fuel carry over"

key-files:
  created:
    - src/renderer/mission/cas/CasRearm.ts
    - src/renderer/mission/cas/CasRearm.test.ts
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/test/casOpenField.ts
    - .planning/phases/11-cas-missions/deferred-items.md

key-decisions:
  - "No service once the mission is decided, including after Continue Flying"
  - "Rearming does not refuel: a hung drop tank keeps its fuel and a jettisoned one comes back empty"
  - "Flares and chaff are not restocked; the plan lists stores and gun only"
  - "restoreLoadout is separate from reloadWeapons, which training, respawn and the debug key keep"

requirements-completed: []

coverage:
  - id: D1
    description: "Deplete a custom load, land at Home, stop, get the same load back after the countdown and kill a survivor in the same sortie"
    requirement: CAS-04
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRearm.test.ts#rearming at home"
        status: pass
    human_judgment: true
    rationale: "Not flown in the running game"
  - id: D2
    description: "Speed and duration limits, no service from a runway start, another field, hard landing or touch-and-go; cancel on movement, leaving the runway, abort, ejection, teardown and a win; pause; two visits"
    requirement: CAS-04
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRearm.test.ts#the limits of a service"
        status: pass
    human_judgment: false
  - id: D3
    description: "Jettisoned racks, spent rocket pod, removed targeting pod and F-16 loads restored; malformed snapshots rejected with nothing changed"
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRearm.test.ts#the load put back"
        status: pass
    human_judgment: true
    rationale: "Store visuals are checked by mesh flags, not by eye"

duration: 5min (first test commit to last code commit; context reading not timed)
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 07: Rearm at home Summary

**In a solo CAS mission, a pilot who lands safely on the home runway and stops for ten seconds gets the launch stores and a full gun back and can return to the same targets.**

## What the pilot sees

- After a safe touchdown at Home, still rolling: HUD line `REARM   STOP ON THE RUNWAY`.
- At 1 m/s ground speed or less: `REARMING 10 S   HOLD STILL`, counting down on sim time.
- On completion: caption `REARMED`.
- With crew radio on, the tower says "Home ground. Hold on the runway to rearm." in place of "Taxi to the apron."
- The service is on the runway only. The apron does not count.

A service needs all of: flown above 30 m since launch or the last service; a safe landing (`safeLanding`: gear intact, sink under 5 m/s, on the runway, under 60 kt); nearest field Home; speed at most 1 m/s. Moving, leaving the runway or anything else that breaks a condition cancels, and the next stop counts from ten again.

**After a win there is no rearming**, neither while the last report plays nor after Continue Flying. The sortie is then free flight, which has no rearming.

## Task commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 Rearm after landing at Home (tracer) | `c3a8dba` | `416010d` |
| 2 Cancelled service, repeat visits, mixed racks | `75a9b11` | `ca17a5e` |

Tracer gate: `npm run test -- CasRearm Practice` passed (16 tests) before Task 2.

## Public interfaces for later plans

```ts
// mission/cas/CasRearm.ts
export const REARM_SEC = 10, REARM_STOP_MS = 1
interface RearmSample { jet; aglM; safe: boolean; touchdown: Touchdown | undefined; open: boolean }
new CasRearm(player)              // takes the launch snapshot; one per sortie
rearm.update(dtSec, sample)       // 'REARMED' | 'REARM REFUSED' on the closing tick, else null
rearm.line                        // HUD line, or null
rearm.gunRoundsReplaced           // for the debrief's rounds-fired figure
rearm.cancel()

// entities/PlayerAircraft.ts
snapshotLoadout(): LoadedStore[]                        // deep copy
restoreLoadout(snapshot: readonly LoadedStore[]): boolean
// false, with nothing changed, unless the snapshot lists the stations and stores now hung,
// in order, with valid counts. Refills the gun; resets selection and CCRP consent.

// FlightSession: private casRearm, created in startInternal for solo CAS; updateRearm(dt) runs last in tick [10].
// test/casOpenField.ts: casSortie also returns `aim`.
```

For 11-08: `casRearm` is created once in `startInternal`, so a re-task that calls `endTasking` and `startBriefing` keeps the launch load. `CasBda` and `MissionTracker` are not touched by a service.

## Behaviour worth knowing

- Rounds and bombs still in the air stay there; restoring does not clear weapon systems, so an open damage report still counts them.
- Damage is not repaired.
- A hop under five seconds airborne is a bounce to `LandingRecord`, so it earns no new service.
- A loadout changed mid-flight by the debug air-to-ground key gives `REARM REFUSED`.

## Verification

Run on 2026-12-22.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation | 1 failed (no countdown), 1 negative case passed |
| Task 2 tests before implementation | 6 failed, 25 passed |
| `vitest run CasRearm Practice racks hardpointFit a10Weapons` | 5 files, 189 passed |
| `vitest run` (whole suite, on the tree committed as `ca17a5e`) | 169 files, 2157 passed, 1 skipped (before: 168 files, 2126) |
| `npm run typecheck`, `npm run lint` | exit 0 |
| `npm run build`, `npm run ci` | not run (orchestrator) |

The session tests use the real tick, weapons, ground contact, `LandingRecord`, HUD lines and mission verdict. The landings are short drops onto the runway from a set pose, not flown approaches.

Several Task 2 cases (speed and duration limits, field, hard landing, touch-and-go, pause, tamper rejection) passed on first run because Task 1's conditions already covered them. They are regression coverage, not RED/GREEN.

## Deviations from Plan

1. **[Rule 1] Debrief gun count.** It was derived from rounds left, so a refill erased earlier firing. The service now records what it replaced.
2. **[Rule 1] Tower call.** The existing rollout call sent the pilot to the apron, where no service is given.
3. **[Rule 3] Restore check.** The plan asks for the Phase 10 constructor and validator. Stores are checked one station at a time, because the F-16 default load hangs two on one station and `buildStationLoadout` cannot express that (logged in `deferred-items.md`).
4. **[Rule 3] Test helper.** `casSortie` returns `aim`; `src/test/casOpenField.ts` was not in `files_modified`.

Wire files and the protocol are unchanged, and nothing was installed.

## Threat model

T-11-07: the snapshot is a deep copy taken at launch; each store is rebuilt by the validator and every count checked before anything is applied; mass and drag come from the catalog; one completion per touchdown. T-11-SC: nothing was installed.

## Known Stubs

None.

## Pending manual checks

- At phase end: deplete, land at Home, move during the service, stop again, check the stores on the jet and go back to the same target.
- Fly a real approach and stop: confirm the A-10 settles to 1 m/s with brakes held and the HUD line is readable.
- Hear the tower line, and check it does not talk over a JTAC report.
- CAS-04 prohibition (empty loadout is not defeat; returning is not a new sortie): tests pass, manual review still open.

## Requirements

`requirements-completed: []`. **CAS-04** partly: this adds the return-and-rearm behaviour (D-15); the manual review is open and the third mission is 11-08.

## Self-Check: PASSED

`CasRearm.ts` and `CasRearm.test.ts` exist, and `c3a8dba`, `416010d`, `75a9b11` and `ca17a5e` are ancestors of HEAD.
