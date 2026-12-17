---
phase: 06-a-10-airframe-cockpit
plan: "05"
subsystem: mission-text
tags: [a10c, scenarios, jet-select-menu, mission-text, ui]
status: complete

requires:
  - phase: 06-a-10-airframe-cockpit
    provides: playable A-10C (06-01) and its radar-free cockpit and threat display (06-03, 06-04)
provides:
  - Jet-aware mission wording chosen at display time (menu description, loading-screen intro, later radio calls)
  - "No onboard radar" note on the A-10C card of the jet-select menu for missions whose text mentions radar
  - NO ONBOARD RADAR caption, once per press, on the radar-mode key in a jet with no radar
  - sensors.radar capability read from the aircraft data (a10c declares radar false)
affects: []

requirements-completed: ["CAS-08"]

plan_head_before: fe1c5620eb3f4782962cb443bccec4d6cfa90d02
plan_head_after: f910f16523f86b5d867ab67f7e9bc86be987957c

actuals:
  tokens: 5800
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Shared mission data stays read-only: scenarioForAircraft returns the same object for a jet with radar and a reworded copy for one without"
    - "Radar-free wording is a short list of phrase rules; a catalog-wide test fails if any mission text still says radar after the rules run"
    - "A capability that menus and text depend on is read from the aircraft spec (sensors.radar !== false), never from the aircraft id"

key-files:
  created:
    - src/renderer/mission/a10cScenarios.test.ts
  modified:
    - src/renderer/mission/scenarios.ts
    - src/renderer/data/aircraft/a10c.ts
    - src/renderer/ui/LoadoutScreen.ts
    - src/renderer/App.ts
    - src/renderer/FlightSession.ts
    - src/renderer/types/optionalSeams.test.ts

key-decisions:
  - "A jet with no sensors field has radar; only an explicit sensors.radar false removes it, so every existing jet is unchanged"
  - "Spotter (AWACS) wording is kept where a mission already mentions it and is never added to a mission that does not"
  - "The radar-mode key in a radar-less jet is consumed (it no longer toggles the mode) as well as reporting"

duration: 11 min
completed: 2026-12-17
---

# Phase 6 Plan 05: Existing single-player missions in the radar-free A-10C Summary

Menu note, intro text, radio calls and radar-key feedback now fit a jet with no radar, with the wording chosen when the text is shown and the shared mission data left untouched; every solo mission starts and completes in the A-10C under test.

## Accomplishments

- **Capability from the data.** `a10c.ts` now declares `sensors: { radar: false }`. `hasOnboardRadar(spec)` in `scenarios.ts` is `spec.sensors?.radar !== false`, so the check follows the aircraft data and every other jet keeps radar.
- **Reworded text at display time.** `scenarioForAircraft`, `phaseMessageFor` and `menuRadarNote` in `scenarios.ts` choose the wording per jet. A jet with radar gets the original object back (same reference); the A-10C gets a copy. Mission objects are never edited, checked by comparing the whole catalog before and after.
- **Where it shows.** Jet-select screen: a one-line mission description worded for the highlighted jet, and an amber "No onboard radar" note on the A-10C card when the mission's text mentions radar (only missions that do: head_on_bvr, cap_wingman, base_defense). Loading screen: the intro is the reworded copy (`App.enterFlight`). In flight: `announcePhase` words the wave radio call for the jet, so the last wave of base_defense says to watch the AWACS calls and no longer mentions radar.
- **Key feedback.** In `FlightSession.tick`, the radar-mode key in a radar-less jet shows `NO ONBOARD RADAR` once per press and is consumed (the mode does not toggle). It rides the existing one-frame key edge, so holding does not repeat and releasing then pressing again shows it again.
- **Wording kept close to the original.** Example, wave 3: "Watch the AWACS calls, your radar will be late." becomes "Watch the AWACS calls, you will not see them until they are close." Goals, objectives, enemies and timings are the same objects.

## Verification

| Check | Result |
| --- | --- |
| `npx vitest run src/renderer/mission/a10cScenarios.test.ts` | pass, 27 tests |
| Focused test plus the FlightSession tests | pass, 41 tests |
| `npx tsc --noEmit -p .` | clean |
| `npm run build` | exit 0 |
| Full `npx vitest run`, two runs | 1533 pass, 1 skipped, 1 fail both times: `weapons/countermeasures.test.ts` "defeats a radar missile with a beam manoeuvre" timed out at the 5000 ms default (5.4 s under full-suite load). Alone, the test passes in 2.6 s and the whole file passes. This plan changed nothing under weapons, physics, entities or avionics. Treat as a pre-existing load-sensitive timeout, not confirmed on the parent commit |

The 27 focused tests cover: capability read from data; the note on the A-10C card only; reworded intro keeps the goal and the rest of each line; unchanged text and note for radar jets; catalog unchanged after reading every mission through the A-10C; wave 3 call; spotter mentions kept where present and not added elsewhere; no mission text says radar after rewording; press, hold, release and press-again key feedback through the real `InputManager` and `FlightSession.tick`; a radar jet is unaffected; a10c is on the roster and still absent from the multiplayer roster; and for each of the 12 solo missions, a real `PlayerAircraft(A10C)` spawn plus `MissionTracker` driven through every phase to `success`.

## Timing notes (170 m/s start instead of 250 m/s)

- Head-on 40 km openings (head_on_bvr, cap_wingman, strike_package) close in about 18 s longer than for a fast jet; the test bounds contact at under 150 s and under 1.5 times the fast-jet time. Chained legs are measured from the player's position when each phase begins, so they shift by the same small amount.
- strike_package (the only mission with a time limit, 900 s): its ground targets are 8.2 km out, about 48 s at 170 m/s, so the limit is not a concern.
- Wave triggers and objectives are driven by kills and waypoints, not by time-to-contact, so nothing stalls.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The A-10C spec had no sensor data to read**
- **Found during:** Task 1
- **Issue:** The plan says to read radar presence from the aircraft spec, but `a10c.ts` set no `sensors` field, so a data-driven check would call it a radar jet.
- **Fix:** Added `sensors: { radar: false }` to `a10c.ts`. A spec with no sensors field still counts as having radar.
- **Files modified:** `src/renderer/data/aircraft/a10c.ts`
- **Commit:** 0bc1ab2

**2. [Rule 3 - Blocking] An existing test required the A-10C to have no sensors field**
- **Found during:** Task 1
- **Issue:** `optionalSeams.test.ts` asserted that only `engineClass` is set on the A-10C.
- **Fix:** The allowed set for the A-10C is now `engineClass` and `sensors`; every other jet is still required to leave it unset.
- **Files modified:** `src/renderer/types/optionalSeams.test.ts`
- **Commit:** 0bc1ab2

Both touch files outside the plan's `files_modified` list.

**Total deviations:** 2 auto-fixed (both Rule 3). **Impact:** none on scope; both exist only to make the data-driven check possible.

### Reading of the plan

- "Only mention the spotter in missions that actually have one" was read as: keep the AWACS wording where the mission text already mentions it (cap_wingman, base_defense) and never add it elsewhere. The session runs an AWACS in every sortie, so there is no per-mission spotter flag to read.
- "Show a note when the chosen mission's text refers to radar" counts the description, intro and radio calls of the original mission.

## Known Stubs

None.

## Issues and concerns for the playtest (not blocking)

- The A-10C carries no gun yet (`gunSpec: null`, arrives in a later phase), but the sea_lane intro still says to expect to finish the job with the gun. Only radar wording was in scope here, so the line is unchanged.
- Without a radar, early detection of the 40 km bandit pairs relies on the RWR and the spotter calls. The new text points the pilot to the RWR in head_on_bvr, but whether those missions are comfortable to complete in the A-10C is a feel question tests cannot answer.
- The radar-mode key is consumed in the A-10C. The other radar keys (next track, lock, unlock) are not touched by this plan and still reach the radar object, which has no page to show in this cockpit.
- The full-suite timeout in `countermeasures.test.ts` above.

## Still needs a manual playtest (not covered by automated tests)

1. Jet-select menu, with a radar-mentioning mission chosen (head_on_bvr, cap_wingman, base_defense): the amber "No onboard radar" note on the A-10C card, the description line changing when switching jets, and no note for other jets or for other missions. Visual layout of the card with the note.
2. Loading screen intro in the A-10C versus a fast jet for the same mission.
3. base_defense in the A-10C through wave 3: the banner and spoken call read correctly.
4. Press the radar-mode key (R by default; also the pad d-pad up) in the A-10C: the caption shows once per press, not while held.
5. Fly at least one air-to-air mission and one chained mission in the A-10C to confirm it can actually be finished with its stores, per the concerns above.

## Self-Check: PASSED

- Created and modified files exist on disk (`a10cScenarios.test.ts`, `scenarios.ts`, `a10c.ts`, `LoadoutScreen.ts`, `App.ts`, `FlightSession.ts`, `optionalSeams.test.ts`).
- Commits 0bc1ab2 and f910f16 are on the branch.
- STATE.md and ROADMAP.md were not modified (orchestrator-owned).
