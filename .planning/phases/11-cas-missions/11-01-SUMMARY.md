---
phase: 11-cas-missions
plan: "01"
subsystem: mission
tags: [cas, mission-catalog, objectives, 9-line, open-field]

requires:
  - phase: 07
    provides: Ground units, placement templates and scenario unit ids
  - phase: 08
    provides: CasBrief, BriefSequencer, RadioVoice, kneeboard and map cues
  - phase: 10
    provides: Laser code preset, station validator and A-10 loadout presets
provides:
  - Open Field, the first solo CAS card
  - destroy_target_set objective, met only by the named units' confirmed deaths
  - CasCatalog, one checked definition per mission for card, brief, spawns, roster and starts
  - GroundTarget.role
  - A brief with a red smoke Line 7 and no friendlies or restrictions
affects: [11-03, 11-04, 11-05, 11-06, 11-08, 11-09]

actuals:
  tokens: 9391     # chars/4 over added lines from 2f582e6 to 692d5ba
  tasks: 2
  commits: 4       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 4
plan_head_before: 2f582e6c9cfbc10b15b111617f4383bb1174b66f
plan_head_after: 692d5ba77ac06ed55238cea62dd77e2eb8f7ffb4

tech-stack:
  added: []
  patterns:
    - "A CAS mission is authored once; buildCasMission derives everything else and throws on a fault"
    - "Target-set objectives are fed by final ground DESTROYED events, solo only"

key-files:
  created:
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/mission/cas/CasCatalog.test.ts
  modified:
    - src/renderer/mission/scenarios.ts
    - src/renderer/mission/MissionTracker.ts
    - src/renderer/mission/ScenarioSpawner.ts
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/ui/BriefNavigation.ts
    - src/renderer/FlightSession.ts
    - src/renderer/entities/GroundTarget.ts
    - src/renderer/types/mission.ts

key-decisions:
  - "In a world-anchored phase, forward is north and right is east (commit 8f8ea47); the plan's right = negative east is out of date."
  - "The brief's target point, count and elevation and the friendly point come from the units placed, not from separate authored numbers."
  - "friendlies, finalAttackHeadingDeg and restrictedSector are optional on CasBrief."
  - "The Phase 8 development tasking is exported as a test fixture and is no longer a mission card."

patterns-established:
  - "Unit ids are gt:<mission id>:<task id>:<authored index>"

requirements-completed: []

coverage:
  - id: D1
    description: "Open Field is won by the three briefed vehicles through the real start, bus, tracker and end paths; the AAA does not count and a pilot lost on the same tick loses"
    requirement: CAS-04
    verification:
      - kind: unit
        ref: "src/renderer/mission/a10cScenarios.test.ts#Open Field"
        status: pass
    human_judgment: true
    rationale: "The mission has not been flown."
  - id: D2
    description: "Missing, empty and singleton sets, stale ids, repeats and reversed order"
    requirement: CAS-04
    verification:
      - kind: unit
        ref: "src/renderer/mission/a10cScenarios.test.ts#a target-set objective"
        status: pass
    human_judgment: false
  - id: D3
    description: "Roster, spawned units, meshes and 9-line agree from the air and runway starts; faulty definitions throw"
    requirement: CAS-01
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasCatalog.test.ts"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 01: Open Field and the CAS catalog Summary

**Open Field is a solo CAS card: two T-90s and a truck in open ground, won by destroying exactly those three, with its 9-line, roster and both starts built from one checked definition.**

## Performance

- **Duration:** about 6 min from the first test edit to the last code commit; context reading before that was not timed
- **Completed:** 2026-12-22
- **Tasks:** 2 of 2

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 Target-set verdict (tracer) | `a5855dc` | `8be0263` |
| 2 Catalog, roles and roster | `1a1c18f` | `692d5ba` |

Tracer gate: the Task 1 verify command passed again after its commit, before Task 2.

## Preconditions

Met by the merge: Phase 10 is merged to main, and this branch was fast-forwarded to `2f582e6` while the plan was running. That differs from the earlier base `fa9c44b` only under `.planning/`.

## Public interfaces for later plans

```ts
// mission/cas/CasCatalog.ts
type CasUnit = ScenarioGroundSpawn & { role: GroundSpawnRole }
type CasTaskBrief = Omit<CasBrief, 'target' | 'friendlies'> & {
  target: Pick<CasBrief['target'], 'kind' | 'radiusM'>; friendlyZoneM?: number }
interface CasTaskDefinition { id; name; message; objective: string; brief: CasTaskBrief; units: readonly CasUnit[] }
interface CasMissionDefinition {
  id; name; description; situation; threats: string
  weather: WeatherPreset; timeOfDay: TimeOfDayPreset
  recommended: { aircraftId: string; preset: LoadoutPreset }
  starts: Record<'air' | 'runway', ScenarioDescriptor['playerSpawn']>
  tasks: readonly CasTaskDefinition[] }
interface CasRosterUnit { id; targetId; role; team; group: string | null; positionNED: Readonly<Vec3> }  // frozen
interface CasTask { id: string; brief: CasBrief; roster: readonly CasRosterUnit[]; targetIds: readonly string[] }
interface CasMission extends Omit<CasMissionDefinition, 'tasks'> { tasks: readonly CasTask[]; phases: MissionPhase[] }
buildCasMission(definition): CasMission     // throws on a fault
OPEN_FIELD_DEFINITION; OPEN_FIELD_CAS

// mission/scenarios.ts
OPEN_FIELD                                   // id 'cas_open_field'; casScenario(mission) is module-private

// types/mission.ts
ScenarioDescriptor.cas?: CasMission
ObjectiveType: 'destroy_target_set'; MissionObjective.targetIds?: readonly string[]

// mission/MissionTracker.ts
tracker.recordGroundDestroyed(id)            // ignored unless an active target set names it

// entities/GroundTarget.ts
role: GroundSpawnRole | null

// mission/cas/Brief.ts
type BriefMark = 'none' | 'red smoke'
type RestrictedBrief                          // CasBrief with friendlies and both restrictions
restrictedBearings(brief): RestrictedBearings | null
briefRestrictions(brief)                      // ['No restrictions'] when there are none
// ui/BriefNavigation.ts: BriefNavigation.friendlies? and .restricted?
```

Open Field: IP Granite at north 6500, east -500; target centre north 14000, east -1050; air start north 4000, east -500, 1500 m, 150 m/s; runway start `{ onRunway: true }`; recommended `a10c` with `TANK_KILLER`; DAY, SCATTERED; laser code 1688.

### Notes by plan

- **11-03:** the card goes straight to the ordinary loadout, so the Tank killer preset is not preselected and the runway start cannot be chosen yet. The brief starts at launch. `announcePhase` also shows a phase banner and speaks "Cleared to engage the vehicles." with browser speech, over the start of the brief.
- **11-04:** Line 7 says red smoke but nothing marks the target yet, and `jtac.brief_open_field_line1` to `line9` do not exist, so the lines show as text. Add this brief to `TASKINGS` in `Brief.test.ts` when the clips are generated.
- **11-06 and 11-08:** add `BriefMark` values to `MARK_LINES`. Several tasks become several phases already; a phase's objective id is `<mission id>_<task id>`.

### Phase 8 and 10 contracts as landed

| Need | Name | Notes |
| --- | --- | --- |
| Radio completion | `RadioVoice.play(request): Promise<RadioOutcome>`, `whenIdle()` | Outcomes: `completed`, `interrupted`, `unavailable`, `expired`, `superseded`, `dropped`, `cancelled`. `RadioRequest` has `onStart` and `signal`. |
| Delayed brief start | none | `FlightSession.startBriefing()` is called at the end of `startInternal` and reads `scenario.brief`. 11-03 adds the delay. |
| Brief replacement | `BriefSequencer.start(brief)`, `sayAgain()`, `stop()` | `start` forgets the previous tasking. `FlightSession.endTasking()` removes its cues; `startBriefing` takes no argument. |
| Mark expiry | `Marks.set(sourceId, mark or null)`, `clear()` | `Marks` has no expiry: the writer withdraws the spot. The WP plume lasts `WP_MARK_SEC` (60). |
| Laser code | `CasBrief.laserCode`, `TargetingPod.loadCode(code or null)`, `DEFAULT_LASER_CODE` | Preset once by `startBriefing`. |
| Presets | `TANK_KILLER`, `BOMBS`, `MIXED_CAS`, `AIR_TO_AIR`; `presetsFor`, `buildPreset`, `buildStationLoadout` | |
| Reload | `PlayerAircraft.reloadWeapons()` | Uses `reloadStore` per mounted store; keeps counts per rack. |

## Verification

Run on 2026-12-22 from the tree at `692d5ba`.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation | 9 new failed (no card, no `recordGroundDestroyed`), 29 passed |
| Task 2 tests before implementation, with a temporary throwing stub for `CasCatalog` | 25 of 25 failed on assertions |
| `npm run test -- a10cScenarios MissionTracker MissionPhases` | 3 files, 48 passed |
| `npm run test -- CasCatalog ScenarioSpawner.groundIds a10cScenarios` | 3 files, 67 passed |
| Full `vitest run` (2 workers) | 162 files, 1949 passed, 1 skipped (base: 161 files, 1915 passed, 1 skipped) |
| `npm run typecheck`, `npm run lint` | exit 0 |
| `npm run build` | not run (orchestrator) |

The reversed-order and stale-id repeat of the verdict, asked for in the plan, is in the "a target-set objective" tests.

## Deviations from Plan

1. **[Rule 1] East sign.** The plan gives right = negative east. Since `8f8ea47` positive right is east, so world offsets are used as is. The catalog test asserts literal spawned places west of the airbase (negative east) and spawns a unit at east +700 with the jet heading west.
2. **[Rule 3] Brief model.** A red smoke Line 7 and a brief without friendlies or restrictions needed `Brief.ts` and `BriefNavigation.ts`, which are outside `files_modified`. `DEV_TASKING` is now typed `RestrictedBrief`, and `BriefNavigation.test.ts` gained non-null assertions.
3. **Development tasking.** Removed from `SCENARIO_CATALOG`, as the plan directs. The `BriefSequencer.test.ts` case that expected it in mission select now expects the opposite. `tools/radio-smoke/brief.cjs` clicks that card and no longer works; see `deferred-items.md`.
4. **`optionalSeams.test.ts`.** It expected no authored unit to have a role. It now expects a role on every CAS unit and none elsewhere.
5. **[Rule 1] Mission card.** `MissionSelectScreen` showed "CHAINED · 1 PHASES" for the new card; the tag now needs two phases.
6. **Commit attribution.** The executor rules named Opus 5.6; the commits carry Sonnet 5.6, the model that wrote them.

`types/groundTarget.ts` and the wire files were not changed, and nothing was installed.

## Threat model

T-11-01: unknown units and roles, wrong teams, non-finite points, duplicate task ids and empty target sets throw while the mission is built; the tracker takes deaths only for ids an active set names. The spawner still skips an unknown unit in other scenarios, as before. T-11-SC: nothing was installed.

## Known Stubs

None. The missing smoke and voice clips are listed under 11-04 above.

## Pending manual checks

Nothing was flown or looked at in the running game.

- Fly Open Field in the A-10: the vehicles stand in open ground, the gun behind them, and the third kill brings the success debrief.
- Kneeboard shows "None nearby" and "No restrictions"; the Insert map shows no friendly zone or sector.
- The mission card and briefing text read well.
- CAS-01 prohibition, flagged for manual review in the plan: this mission is authored, static and solo only.

## Requirements

`requirements-completed: []`.

- **CAS-01** partly: one of three missions, without its mark.
- **CAS-04** partly: completion by target set and failure on pilot loss. Fratricide is 11-06.

## Self-Check: PASSED

`CasCatalog.ts` and `CasCatalog.test.ts` exist, and commits `a5855dc`, `8be0263`, `1a1c18f` and `692d5ba` are ancestors of HEAD.
