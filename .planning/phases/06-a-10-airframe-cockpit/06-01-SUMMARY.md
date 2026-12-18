---
phase: 06-a-10-airframe-cockpit
plan: "01"
subsystem: flight-model
tags: [a10c, flight-model, envelope-tests, roster, load-factor-limit]

requires:
  - phase: 01-foundations-track-seams
    provides: shared aircraft id registry, roster-completeness test, per-class envelope descriptors
provides:
  - A-10C registered in the id registry, roster, and every per-aircraft table
  - A-10C flight model (subsonic straight wing, twin TF34 with no afterburner, high-bypass thrust lapse)
  - ATTACKER envelope descriptor with sourced stall, climb, sustained-turn, roll and loadout-G checks
  - loadout-dependent positive G limit (AircraftSpec.loadFactorLimits) honoured by the FCS and over-G model
  - A-10C selectable in the single-player picker, excluded from the multiplayer lobby
affects: [06-02, 06-03, 06-04, 06-05, phase-09, phase-10, phase-13]

plan_head_before: 5bc943eaca8bec1b024b2b958f9d2a21634e60b6
plan_head_after: f49fd47128d6f890a086affa4b9bd34fba5a6576

actuals:
  tokens: 21200
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Bound provenance: every envelope bound carries a ReferenceNote with basis published | derived | estimate, source and test condition; the test title names the basis"
    - "Class-null descriptor fields: stall/climb/roll/loadoutG/steadyTurn are null for fighters so their checks do not run"
    - "No-afterburner engine is afterburnerThrottleMin = 1 (flame, AB label, wet fuel flow all gated on < 1)"
    - "Interim stand-ins are listed in one exported table (INTERIM_EXTERIOR_STAND_INS) that geometry tests skip by name"

key-files:
  created:
    - src/renderer/data/aircraft/a10c.ts
    - src/renderer/data/hardpoints/a10c_hardpoints.ts
    - src/renderer/scene/AfterburnerEffect.test.ts
  modified:
    - src/shared/registry/ids.ts
    - src/renderer/data/aircraft/catalog.ts
    - src/renderer/data/aircraft/envelopes.ts
    - src/renderer/data/aircraft/rosterCompleteness.test.ts
    - src/renderer/physics/PerformanceEnvelope.test.ts
    - src/renderer/physics/FlightModel.ts
    - src/renderer/systems/OverGModel.ts
    - src/renderer/avionics/FCS.ts
    - src/renderer/mission/ScenarioSpawner.ts
    - src/renderer/ui/MultiplayerLobbyScreen.ts

key-decisions:
  - "A-10C is in the shared id registry (so the server's profile validation accepts the id) but the multiplayer lobby lists MULTIPLAYER_ROSTER, which excludes it, so multiplayer availability is unchanged until MP-01 in phase 13"
  - "The A-10C carries no cannon yet (gunSpec null): the GAU-8/A and its recoil belong to phase 9"
  - "Exterior and cockpit are interim stand-ins (F/A-18C exterior, F-16 interior) so the roster tables are complete and the jet is flyable; plans 06-02 and 06-03 replace them"
  - "Bounds with no public figure are labelled estimate in the test title and descriptor and are not reported as verification"
  - "Air starts are capped to the airframe (airStartSpeedMS 170 m/s) so a fighter-speed scenario start does not put the A-10C past its placard Mach"

patterns-established:
  - "Envelope descriptors may carry per-class stick inputs for the open-loop turn (pitchInput, rollInput)"
  - "positiveGLimit(spec, massKg) is the one place the structural G placard is read"

requirements-completed: []

duration: 80min
completed: 2026-12-17
status: complete
---

# Phase 6 Plan 01: A-10C Registration and Flight Model Summary

**A-10C is flyable from the single-player picker on its own flight model (twin TF34, no afterburner, subsonic straight wing, +7.33 g falling with gross weight), checked in the envelope test for level speed, stall, climb, steady turn, roll and loadout G, with multiplayer left as it was.**

## Performance

- **Duration:** about 80 min (start time was not captured; estimated from the session)
- **Completed:** 2026-12-17
- **Tasks:** 2 of 2
- **Files:** 36 changed, 3 created (1,038 insertions, 47 deletions)

## Accomplishments

- Registered `a10c` in `AIRCRAFT_IDS` and every table the roster-completeness test names: roster data, hardpoints (11 stations), turn table, identity ("Close Air Support"), engine audio, burner profile, cockpit, MFD binding, exterior, gear clearance, network validation.
- Built the flight model in `src/renderer/data/aircraft/a10c.ts`. Each figure is marked PUBLISHED, DERIVED or ESTIMATE in its comment. Published anchors: wing 47.01 m2, span 17.53 m, empty 11,321 kg, internal fuel 4,990 kg, 2 x 40.3 kN TF34, +7.33 g at the 14,100 kg design weight.
- Added the engine behaviours the A-10C needs: a high-bypass thrust lapse (`engineClass: 'HIGH_BYPASS_TURBOFAN'`, thrust falls to about two thirds of static at Mach 0.575 instead of rising), and a no-afterburner engine (`afterburnerThrottleMin: 1`) that no longer lights the flame, shows the AB label, or burns wet fuel at full throttle.
- Added a loadout-dependent G limit. `AircraftSpec.loadFactorLimits` interpolates the positive placard by gross mass; the FCS limiter, over-G damage, limiter override and G caution all read it. It is absent for every fighter, whose limit is unchanged.
- Traced the picker to a sortie: the single-player loadout screen lists the A-10C; its stores are loaded the way the LAUNCH button loads them; `applyPlayerSpawn` puts it into free flight at its own cruise speed; a minute of flight through `PlayerAircraft.update` stays in the envelope. The multiplayer lobby uses `MULTIPLAYER_ROSTER`, which omits it.
- Extended the per-class envelope test with stall, climb, steady sustained turn, roll and loadout-G checks measured from the simulated aero, engine and FCS code, not read back from descriptors.

## Task Commits

1. **Task 1: Trace the first live interaction** - `1571119` (feat)
2. **Task 2: Expand coverage and verify edge cases** - `f49fd47` (test)

## Checks Run

| Check | Result |
|-------|--------|
| `npx vitest run src/renderer/data/aircraft/rosterCompleteness.test.ts src/renderer/physics/PerformanceEnvelope.test.ts` | 71 passed, 1 skipped (the skip is the A-10C Vmax-at-11 km check, which has no published figure) |
| Full suite `npx vitest run` | 128 files, 1,409 passed, 2 skipped (the above, plus the A-10C hardpoint-fit skip, named in its title) |
| `npm run typecheck`, `npm run lint`, server `tsc --noEmit -p tsconfig.server.json` | clean |
| `npm run build` | exit 0 |

Simulated A-10C values at the test condition (half fuel, clean, ISA), against the bounds checked:

| Quantity | Simulated | Bound | Basis |
|----------|-----------|-------|-------|
| Sea-level level speed | Mach 0.580 | 0.50 to 0.65 (published 0.575) | published |
| 1 g stall, flaps up | 114.8 kt | 95 to 125 (published 120, condition unstated) | published, upper bound only |
| Best climb, sea level | 6,811 ft/min | 5,000 to 7,500 (published 6,000, condition unstated) | published |
| Best steady level turn, 10,000 ft | 13.3 deg/s | 10 to 18 | estimate |
| Roll to 90 degrees bank | 1.12 s | 0.8 to 1.8 | estimate |
| Settled G, clean, 400 kt | 7.11 g | 7.33 +/- 0.35 | published |
| Settled G, 6 x Mk-82 (15,178 kg) | 6.63 g | 6.81 +/- 0.35 | derived |
| Settled G, 9 x Mk-82 + 2 AIM-9X, full fuel | 5.40 g | 5.55 +/- 0.35 | derived |

The climb figure sits 13 percent above the published 6,000 ft/min because the source states no weight or altitude; the band is the published figure +25 and -17 percent, and it is stated as such in the descriptor. At 14,100 kg the same check gives 6,662 ft/min.

## Decisions Made

- **Provenance is explicit.** The figures above come from my recollection of public type data (USAF fact sheet and the manufacturer's reference tables). I had no network access and could not re-read them while working, so the published anchors should be re-checked against the sources before the phase is signed off.
- **Sustained turn and roll are estimates.** No public sustained-turn or roll figure was found. Their bounds guard against regressions; they do not verify the airframe against data, and their test titles say `[estimate]`.
- **The fighters' turn condition does not fit an A-10.** 206 m/s is above its top speed at 10,000 ft, and the fighters' -0.10 roll trim rolls a heavy-aileron straight wing out of its bank. The attacker class uses 150 m/s with the roll stick neutral, and a separate steady-state turn check (the textbook definition) carries the real sustained-turn bound.
- **G limit above the design weight follows n x W = constant.** The flight manual's own intermediate weights were not available; the rule is the standard approximation and the derived loadout checks say so.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Roster tables outside the plan's file list**
- **Found during:** Task 1
- **Issue:** The plan lists six files, but the roster-completeness test requires the id registry, turn table, identity, engine audio, burner profile, cockpit, MFD binding, exterior and gear tables to carry the new id.
- **Fix:** Added the id and an entry to each. The exterior (F/A-18C), gear clearance and cockpit (F-16 interior with its two MFD faces) are interim stand-ins for plans 06-02 and 06-03.
- **Files modified:** `ids.ts`, `identity.ts`, `afterburnerProfiles.ts`, `AircraftAudio.ts`, `CockpitController.ts`, `CockpitSimAdapter.ts`, `PlaceholderMeshes.ts`, `turnPerformance.ts`
- **Commit:** 1571119

**2. [Rule 2 - Missing critical] No-afterburner engine support**
- **Found during:** Task 1
- **Issue:** `afterburnerThrottleMin: 1` made full throttle light the burner flame, the AB label, wet fuel flow and cap the autopilot at 99 percent.
- **Fix:** Gated each on `< 1` and added a test for the flame and throttle bar.
- **Files modified:** `AfterburnerEffect.ts`, `ThrottleBar.ts`, `Aircraft.ts`, `PlayerAircraft.ts`, `AfterburnerEffect.test.ts`
- **Commit:** 1571119

**3. [Rule 2 - Missing critical] Air start speed**
- **Found during:** Task 1
- **Issue:** Free flight spawns every jet at 250 m/s at 5,000 m (Mach 0.78), past the A-10C's placard.
- **Fix:** Optional `AircraftSpec.airStartSpeedMS`; the spawner scales a faster start down to it. Fighters are unchanged and a test pins that.
- **Files modified:** `types/aircraft.ts`, `a10c.ts`, `ScenarioSpawner.ts`
- **Commit:** 1571119

**4. [Rule 3 - Blocking] Existing fleet tests that assumed every roster aircraft is a fighter**
- **Found during:** Task 1
- **Issue:** Five tests loop the roster and assumed a gun, a radar missile station, no optional seam fields, or a measurable exterior.
- **Fix:** Narrowed each by the property it actually needs, with a test for the other side: the muzzle test covers gunned aircraft and a new test pins the gunless one; the BVR-heavier preset test covers aircraft with a radar-missile station and a new test pins the A-10C's identical presets; the optional-seams test expects only the A-10C to set `engineClass`; the hardpoint-fit test skips the stand-in exterior by name (`INTERIM_EXTERIOR_STAND_INS`).
- **Files modified:** `ImpactPresentation.test.ts`, `presets.test.ts`, `optionalSeams.test.ts`, `hardpointFit.test.ts`, `ids.test.ts`, `validation.test.ts`, `envelopes.test.ts`
- **Commit:** 1571119

**5. [Rule 2 - Missing critical] G-limit consumers outside the plan's file list**
- **Found during:** Task 2
- **Issue:** A mass-dependent placard is only real if the limiter that holds it and the damage model that charges for exceeding it both read it.
- **Fix:** Threaded the gross mass through `FCS.ts`, `OverGModel.ts`, `PlayerAircraft.ts` and the G caution in `AudioManager.ts`.
- **Commit:** f49fd47

**6. [Rule 1 - Bug] Heavy-aileron jet rolled out of the regression turn**
- **Found during:** Task 2
- **Issue:** The turn regression's constant -0.10 roll input rolled the A-10C through wings level, so its turn rate was noise (1 to 25 deg/s depending on start speed).
- **Fix:** Per-class stick inputs on the descriptor; the A-10C holds the roll stick neutral. `App.ts` needed no change: the picker, launch and session construction already carry the selected spec.
- **Commit:** f49fd47

## Known Stubs

| Location | Stub | Resolved by |
|----------|------|-------------|
| `src/renderer/scene/PlaceholderMeshes.ts` (`EXTERIORS.a10c`, `GEAR_CLEARANCE.a10c`) | F/A-18C exterior stands in for the A-10C | plan 06-02 |
| `src/renderer/cockpit/CockpitController.ts` (`DETAILED_COCKPIT_FACTORIES.a10c`), `CockpitSimAdapter.ts` (`MFD_BIND.a10c`) | F-16 interior stands in for the A-10C cockpit | plan 06-03 |
| `src/renderer/data/hardpoints/a10c_hardpoints.ts` | Station positions and weight limits are provisional, not measured against a model or the technical order | plan 06-02 (positions), phase 10 WPN-12 (limits) |
| `src/renderer/data/aircraft/a10c.ts` (`gunSpec: null`) | No cannon | phase 9 |

The broken-windows ledger (`.planning/WINDOWS.md`) does not exist in this checkout, so these were not appended to it.

## Remaining Manual Acceptance

Not done, and not claimable from automated checks:

- In the running simulator: pick the A-10C in the single-player loadout screen, launch Free Flight, and confirm the sortie starts with the A-10C name, 170 m/s start, a throttle bar with no AB zone, no burner flame at full throttle, and the stand-in exterior and cockpit working.
- Confirm in the lobby that the A-10C card is absent.
- Fly the sustained turn, stall and a loaded pull and judge the feel against the numbers above.
- Re-check the published anchors (level speed 381 kn, stall 120 kn, climb 6,000 ft/min, +7.33 g at 31,000 lb) against their sources.

## Issues Encountered

- The server's profile validation accepts `a10c` because it keys off the shared registry and the roster test requires every registered id to validate. Multiplayer is held back by the lobby picker only; a hand-built client could still send the id. Closing that is MP-01 / phase 13.
- The A-10C start speed cap changes where wave and spawn offsets land in time for scenarios that spawn enemies relative to the player's velocity. Offsets are positional so objectives and wave triggers are unchanged, but the merge timing in air-to-air scenarios is later at 170 m/s than at 250 m/s. Plan 06-05 should look at this.

## Threat Flags

None. No new network endpoints, auth paths or file access; the new id is accepted by existing validation only.

## Self-Check: PASSED

- Created files present: `a10c.ts`, `a10c_hardpoints.ts`, `AfterburnerEffect.test.ts`, and this summary.
- Commits `1571119` and `f49fd47` are ancestors of HEAD.
- `STATE.md` and `ROADMAP.md` untouched, as the orchestrator owns them.
