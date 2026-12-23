---
phase: 11-cas-missions
plan: "03"
subsystem: ui
tags: [cas, briefing, loadout, start-choice, brief-timing]

requires:
  - phase: 11-01
    provides: CasMission with starts, recommended loadout and derived briefs
  - phase: 08
    provides: BriefSequencer, briefNavigation and fitView, kneeboard and map cues
  - phase: 10
    provides: A-10 presets and the station validator
provides:
  - CAS briefing screen between mission select and loadout, with the air or runway choice
  - A per-selection draft of start, jet, stations, conditions and preflight
  - First 9-line held until the jet is at the IP, navigation up at launch
affects: [11-04, 11-06, 11-08, 11-09]

actuals:
  tokens: 14150    # chars/4 over added lines from dad7a37 to d48f5d3
  tasks: 3
  commits: 7       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 7
plan_head_before: dad7a375b9334846cbb7cdfedf663ec3bc0a681c
plan_head_after: d48f5d3121e3055d7aef010e217c66f1a0bb17dc

tech-stack:
  added: []
  patterns:
    - "A CAS selection's choices live in a draft that LoadoutScreen reads and writes back on dispose"
    - "A tasking is started (read now) or held (read on arrival); BriefSequencer.tick releases it on sim time"

key-files:
  created:
    - src/renderer/ui/CasBriefingScreen.ts
    - src/renderer/mission/cas/CasBriefing.test.ts
    - src/renderer/mission/cas/CasStarts.test.ts
  modified:
    - src/renderer/App.ts
    - src/renderer/ui/LoadoutScreen.ts
    - src/renderer/ui/MissionSelectScreen.ts
    - src/renderer/FlightSession.ts
    - src/renderer/mission/cas/BriefSequencer.ts

key-decisions:
  - "A CAS launch does not save the aircraft, stations, time of day, weather or preflight; G-LOC, rudder, pitch, volume and graphics settings still save"
  - "An air start more than 3 km from the IP waits for arrival like a runway start"
  - "The phase banner stays in CAS missions; only its browser speech is silenced"
  - "A held brief is not released once the mission has ended, including while flying on after a win"
  - "Weather and time of day default to the briefed ones and stay editable, as in other missions"

patterns-established:
  - "Scenario and mission text in the mission select, briefing and loadout banner goes through textContent or canvas text"

requirements-completed: []

coverage:
  - id: D1
    description: "The card opens a briefing, then a loadout with the A-10 and Tank killer, and launches the air or runway start with those stores"
    requirement: CAS-02
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasBriefing.test.ts#Open Field from its card"
        status: pass
      - kind: automated_ui
        ref: "headless Edge screenshots of the briefing at 1280x1500, 520x1600 and 1280x700, and the loadout at 1280x1100"
        status: pass
    human_judgment: true
    rationale: "Keyboard use and how the screens read in the game have not been checked by a person"
  - id: D2
    description: "Choices survive Back, retry and jet changes, a new selection resets them, saved choices do not move"
    requirement: CAS-02
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasBriefing.test.ts#choices made for a CAS selection"
        status: pass
    human_judgment: false
  - id: D3
    description: "Both starts have navigation at once; line 1 plays once, after 3 s at the IP or on the first airborne entry within 3 km"
    requirement: CAS-03
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasStarts.test.ts"
        status: pass
    human_judgment: true
    rationale: "Neither start has been flown"
  - id: D4
    description: "Equal and adjacent map points keep separate labels and true anchors; no friendlies means no zone"
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasBriefing.test.ts#the briefing map"
        status: pass
    human_judgment: false

duration: 7min
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 03: Briefing, start choice and brief timing Summary

**Open Field's card now opens a briefing with a map and an air or runway toggle, leads to an editable A-10 with the Tank killer load, and holds Axe 21's 9-line until the jet is at the IP.**

## Performance

- **Duration:** about 7 min from the plan's recorded start (00:13 UTC) to the last code commit (before 00:20 UTC)
- **Tasks:** 3 of 3

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 Card to flight (tracer) | `8c4c8f1` | `7cbf98c` |
| 2 Draft, guards, map labels | `46aa7f7` | `73f50d1` |
| 3 Brief on arrival | `5f54832` | `c139f60` |
| Fix found in screenshots | | `d48f5d3` |

Tracer gate: the Task 1 verify command passed again after its commit, before Task 2.

## Public interfaces for later plans

```ts
// mission/cas/BriefSequencer.ts
export const AIR_BRIEF_DELAY_SEC = 3
export const IP_ARRIVAL_M = 3000
interface BriefApproach extends MapPoint { airborne: boolean }
sequencer.start(brief)                 // read now, forgetting the previous tasking (a replacement task)
sequencer.hold(brief, launch)          // take on in silence
sequencer.tick(dtSec, jet)             // releases a held brief, once
sequencer.started: boolean             // the current tasking's first read has begun
sequencer.brief?.ip / .target          // IP and target geometry of the active task

// ui/CasBriefingScreen.ts
type CasStart = 'air' | 'runway'
casStartScenario(scenario, start): ScenarioDescriptor   // copies the authored start
recommendedLoadout(mission): { spec, stations }
casMapItems(task | null | undefined): CasMapItem[]      // ip, target, friendly
placeCasLabels(items, view): CasLabel[]
new CasBriefingScreen(scenario, { start, onContinue(start), onBack })

// ui/LoadoutScreen.ts
interface LoadoutDraft { aircraftId; loadouts; timeOfDay?; weather?; preflight? }
new LoadoutScreen(container, onLaunch, { scenario, onBack, draft })
casLaunchIssue(scenario): string | null
storeLabel(selection): string

// App.ts: AppState gains 'BRIEFING'.
```

### Notes by plan

- **11-04:** line 1 is not on the air until `briefing.started`, so a mark or "heading in" trigger must not assume it. The arrival latch is per tasking: `hold` and `start` each replace it.
- **11-08:** call `briefing.start(nextBrief)` for the second task; it reads at once with no second IP gate. `FlightSession` keeps the steerpoints, map cues, kneeboard and laser code from the first brief, so the re-task must replace those too (`endTasking` then the set-up in `startBriefing`, which holds for a CAS scenario and reads `scenario.brief`, so it needs a task argument).
- **11-06, 11-08:** a new CAS mission gets the briefing, draft and timing with no further wiring. The briefing and its map show `tasks[0]` only. Restrictions are not on the briefing map; they are on the in-flight map and kneeboard.
- **11-09:** `CasBriefing.test.ts#recommends a jet, preset and stores that can be flown in every CAS mission` covers each catalog mission.

## Verification

Run on 2026-12-22 from the tree at `d48f5d3`.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation | 4 failed (no briefing route), 1 passed |
| Task 2 tests before implementation | 10 failed, 10 passed |
| Task 3 tests before implementation | 18 failed (speech at launch, no `hold`), 1 passed |
| `CasBriefing LoadoutScreen presets CasStarts ScenarioSpawner.groundIds BriefSequencer FlightSession a10cScenarios a10Weapons BriefNavigation BriefKneeboard CasCatalog` | 17 files, 248 passed |
| `npm run typecheck`, `npm run lint` | exit 0 |
| Full `vitest run`, `npm run ci`, `npm run build` | not run (orchestrator) |

The screenshots came from the two screens bundled alone with esbuild into the session scratch folder, not from the packaged game.

## Deviations from Plan

1. **[Rule 3] Test-only corrections.** One Task 1 assertion expected the wrong button after Back to mission select, and the first `CasStarts` stubs hid the canvas stub. Both were fixed in the harness; no expected behaviour changed.
2. **[Rule 1] Briefing opened scrolled down.** Focusing Continue scrolled a 700 px window past the situation and threats. Fixed with `preventScroll` in `d48f5d3`.
3. **Launch persistence (a choice the plan left open).** The ordinary loadout saves jet, stations, conditions and preflight on launch. A CAS launch saves none of these, so the recommendation cannot replace them. The cost: a pilot's CAS edits last only until another mission is picked.
4. **Loadout banner and mission cards.** Both were `innerHTML` with scenario strings; all missions now use `textContent`.
5. **Brief tick guard.** Not in the plan: no release after the mission has ended.

Wire files and the protocol are unchanged, and nothing was installed.

## Threat model

T-11-03: mission text is written through textContent or canvas text (a test checks markup stays literal). Launch is blocked, with the reason, for a mission with no task or a non-finite start. Stations and weight go through `buildStationLoadout`, so unknown stores or stations block launch; an unknown preset shows as a custom load and an unknown jet falls back to the recommended one. T-11-SC: nothing was installed.

## Known Stubs

None.

## Pending manual checks

- Keyboard only: tab through the briefing, toggle the start, Enter to continue, Escape to go back.
- Briefing map and labels at the supported window sizes. It was checked in headless Edge only, not in the game.
- Start from the runway: steerpoints, map and kneeboard cues at once, silence until within 3 km of the IP.
- Air start: line 1 about 3 s after the first frame, with no browser voice over it.

## Requirements

`requirements-completed: []`.

- **CAS-02** partly: the briefing screen works for the one mission that exists.
- **CAS-03** partly: both starts work for Open Field; the other two missions do not exist yet, and neither start has been flown.
- **CAS-01** partly: unchanged since 11-01.

The plan's two prohibitions (no forced aircraft or overwritten saves; no clearance needed to attack) each have a passing test and were flagged in the plan for manual review.

## Self-Check: PASSED

`CasBriefingScreen.ts`, `CasBriefing.test.ts` and `CasStarts.test.ts` exist, and commits `8c4c8f1`, `7cbf98c`, `46aa7f7`, `73f50d1`, `5f54832`, `c139f60` and `d48f5d3` are ancestors of HEAD.
