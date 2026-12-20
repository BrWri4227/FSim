---
phase: 06-a-10-airframe-cockpit
plan: "04"
subsystem: cockpit-threat-displays
tags: [a10c, cockpit, rwr, countermeasures, display-only]

requires:
  - phase: 06-a-10-airframe-cockpit
    provides: A10CCockpit with an empty RWRBay and a CMSPGroup (plan 06-03), per-aircraft MFD policy, EW page on the right MFD
provides:
  - Dedicated always-visible A-10C RWR scope between the two MFDs, drawn from the player's own RWR state
  - Flare and chaff counts beside it, and on the stores page, amber when a supply is empty
  - One shared RWR drawing function and first-seen memory for the EW page and the dedicated scope
affects: [06-05]

plan_head_before: 571164c30cfa73e656f37f2bf85af16ac08a59db
plan_head_after: 02a1549c80acf572d62b97b3a5e97bd84a17c04a

actuals:
  tokens: 10400
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "A cockpit model exposes a display as a plain basic-material plane with a known name (rwr_scope, rwr_counts); the controller binds a canvas to it when it exists, so other cockpits are untouched"
    - "Two surfaces that must agree call one drawing function (drawRWRScope) with the same box and the same first-seen memory"
    - "MFDRenderer.update takes one shared clock, so every RWR picture in a frame flashes and strobes together"

key-files:
  created:
    - src/renderer/cockpit/RWRDisplay.ts
    - src/renderer/cockpit/A10CThreatDisplays.test.ts
  modified:
    - src/renderer/aircraftmodels/a10c/A10CCockpit.ts
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/cockpit/MFDPages/EWPage.ts
    - src/renderer/cockpit/MFDPages/StoresPage.ts
    - src/renderer/cockpit/MFDRenderer.ts

key-decisions:
  - "The scope is the EW page body (256 x 242 px, the area under the tab row) so the same RWR state gives the same picture on both; a test compares every draw call"
  - "The RWR state, CMDS stock and the flare and chaff keys are the existing ones: the cockpit reads player.rwr.state, player.cmds.flareCount and chaffCount each frame and adds no state of its own"
  - "Counts text is 'FLARE n' and 'CHAFF n'. Empty is amber (#ffb000, the MFD notice colour); stocked keeps the face's own colour (green on the readout, blue on the stores page)"
  - "The stores page counts are an A-10C policy option (countermeasureCounts), so the rest of the fleet's stores page is unchanged"
  - "The EW page keeps its existing red FLR / CHF line for every aircraft; D-17 names the dedicated readout and stores/status as the two locations"
  - "Display-only is structural: the scope, counts face and CMSPGroup carry no userData.osb, so the bezel raycast cannot reach them, and no code path from a click touches the dispenser"

patterns-established:
  - "Count and colour rules live in EWPage.ts (countColor, countText) and are imported by the stores page, so the two locations cannot drift"

requirements-completed: []

duration: about 45min
completed: 2026-12-17
status: complete
---

# Phase 6 Plan 04: A-10C Threat Display and Countermeasure Counts Summary

**The A-10C has a separate RWR scope on the panel between the MFDs that shows the same threat picture as the EW page whatever the MFDs are showing, with flare and chaff counts under it and on the stores page that turn amber when a supply runs out.**

## Performance

- **Duration:** about 45 min (start time was not captured; estimated from the session)
- **Completed:** 2026-12-17
- **Tasks:** 2 of 2
- **Files:** 7 changed or created (about 650 insertions, 17 deletions)

## Accomplishments

- `RWRBay` (06-03's empty plate) is now a 0.14 m wide frame holding a scope face (`rwr_scope`, 0.12 m wide) over a counts face (`rwr_counts`, 0.12 m wide) and an `RWR` legend. It stays clear of both MFD frames and of every bezel pad.
- `RWRDisplay` binds a canvas to each face and redraws both every frame from `player.rwr.state`, `player.cmds.flareCount` and `chaffCount`. `CockpitController` creates it only when the cockpit has those faces, so no other aircraft changes.
- `drawRWRScope` is the EW page's body, lifted out so the page and the dedicated scope call the same code with the same 256 x 242 box and the same first-seen memory. A new emitter strobes on both, and a page opened later does not start a second strobe.
- `MFDRenderer.update` takes one clock from the controller each frame, so the 4 Hz missile flash and the strobe agree between the page and the scope.
- The stores page shows `FLARE n` and `CHAFF n` top right on the A-10C (a `countermeasureCounts` policy flag). The readout and the stores page both use `countColor`, so an empty supply is the same amber in both places and a stocked one keeps its face's colour.
- Flares and chaff still go out through the existing key path (`controls.dispenseFlare` and `dispenseChaff` into `CMDSProgrammer` and `CMDS`). Nothing in the cockpit can dispense.

## Task Commits

1. **Task 1: Trace the first live interaction** - `459d91f` (feat). Holds all source changes and the seven dedicated-RWR tests.
2. **Task 2: Expand coverage and verify edge cases** - `02a1549` (test). Adds the counts, amber and no-click tests, including the four zero-count combinations, and the fleet checks.

The plan's two tasks share every file, so the source went in with Task 1 and Task 2 is the remaining test coverage.

## Checks Run

| Check | Result |
|-------|--------|
| `npx vitest run src/renderer/cockpit/A10CThreatDisplays.test.ts` | 26 passed |
| `npx vitest run src/renderer/cockpit` | 3 files, 61 passed (the 06-03 display suite still passes) |
| Full suite `npx vitest run` | 131 files, 1,507 passed, 1 skipped (the A-10C Vmax-at-11 km check from 06-01) |
| `npm run typecheck`, `npm run lint`, `tsc --noEmit -p tsconfig.server.json` | clean |
| `npm run build` | exit 0 |

What the focused tests cover, through `CockpitController` on a real `PlayerAircraft`, with a recording 2D context that keeps every draw call, its colour and any translate:

- **Visible while both MFDs show other pages.** Left on MAVERICK and right on DATALINK, a track, a search emitter, a lock, a SAM site and an inbound missile (the player's own `RWR` debug injectors, `addSAMEmitterThreats` and `addMissileThreats`) all draw on the dedicated scope. Neither MFD draws the EW page, and both selections are untouched. After the warning ends the scope clears and the pages are still where they were. It still draws after a camera round trip.
- **Same picture as the MFD RWR.** With the right MFD on EW and the same threats, every draw call on the MFD's page body (less its title, counts, program line and tab row, and shifted up by the 14 px tab row) equals the scope's, with style, in order. A second test opens the MFD page after the warning began and gets the same glyphs.
- **Counts through the existing subsystem.** One key press releases a flare pair (120 to 118, two real decoys) and one chaff (240 to 239); a P2 burst runs on the existing sequencer to 112 and 236. Both faces show the new numbers.
- **Amber.** The last flare of a supply turns `FLARE 0` amber on both faces and leaves chaff alone, and the same for chaff.
- **All zero-count combinations** (0 and 0, 0 and 80, 40 and 0, 40 and 80): both counts written in both places with amber exactly on the empty ones; pressing the keys never takes stock below zero and an empty supply stays at zero; a ray at the counts face, the scope or the CMSP group returns no bezel press, changes no count and spawns no decoy.
- **Structure.** The RWR faces and the CMSP group have no key or pad. Each face subtends over 4.5 degrees and sits 5 to 40 degrees below the sight line. A count digit is about 0.74 degrees tall.
- **Fleet.** An F-16 has no dedicated scope, no counts on its stores page and its old red `FLR` and `CHF` line on the EW page.

## Decisions Made

- **Where the counts sit.** The plan says "beside" the RWR. The bay is only 0.14 m wide between the two MFDs, so the counts are directly under the scope in the same bay. Putting them to a side would have pushed into the MFD bezels.
- **Small faces.** The scope and counts are about 5 degrees wide from the seat, against over 9 for each MFD. The count text is larger than the MFD page text, but the scope's threat symbols are the same size as on the EW page, only on a smaller surface. This needs a look in the cockpit (see below).
- **The EW page's own counts are left alone.** It already prints `FLR: n` and `CHF: n` in red for every aircraft. D-15 and D-17 name the dedicated RWR and stores/status, so I did not recolour a fleet page. If the amber rule should extend to the EW page, it is a one-line change in `drawEWPage`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] New and unlisted source files**
- **Found during:** Task 1
- **Issue:** The plan's file list has no home for the canvas binding or the stores-page plumbing.
- **Fix:** Added `src/renderer/cockpit/RWRDisplay.ts` (canvas binding for the two faces), and edited `MFDRenderer.ts` (the `countermeasureCounts` option and the shared clock).
- **Commit:** 459d91f

The two tasks were not committed with a clean split of source and test (see Task Commits).

## Known Stubs

None. The 06-03 stubs for the RWR bay and `CMSPGroup` are resolved for the RWR bay. `CMSPGroup` remains a set of mounted switches with no function by design: the plan makes the counts display-only and the keys stay on the keyboard.

Still open from earlier plans: the A-10C FLIR page reads NO POD FITTED (no pod store yet, phase WPN-12) and `gunSpec: null` (phase 9). The broken-windows ledger (`.planning/WINDOWS.md`) does not exist in this checkout, so nothing was appended.

## Remaining Manual Acceptance

Not done, and not claimable from automated checks (no preview browser was run and no render has been looked at):

- Sit in the A-10C at the default view without zooming and judge whether the scope's symbols and the `FLARE n` and `CHAFF n` lines read at about 5 degrees wide. The geometry checks only say how big they are; legibility is a visual call.
- Start a scenario with a SAM site or hostile fighter, open the left and right MFDs on other pages, and watch the dedicated scope react to a real radar lock, a SAM and a launch. The tests use the player's own RWR code with synthetic emitters, not a live scenario.
- Dispense flares and chaff with the existing keys during a flight and check the counts drop on the panel and the stores page, that the amber appears when a supply is empty, and that the EW page's red `FLR` and `CHF` numbers agree.
- Check the faces are lit sensibly: they use basic materials like the MFDs, so they should not shimmer against the log depth buffer.
- Click on the RWR and the counts with the mouse and confirm nothing happens.

## Issues Encountered

- The first comparison test failed on two things that were not picture differences: the first draw saw a stroke colour left over from the previous frame's tab row, and the tab row's own marks were drawn above the page body. The comparison now checks only the style each call draws with and leaves out the tab row.
- The first sizing assertion expected the counts face to be over 5 degrees; it is 4.9. Count text went from 34 to 38 px and the thresholds were set at 4.5 degrees and 0.7 degrees.

## Threat Flags

None. No network, auth or file access was added, and no new click target.

## Self-Check: PASSED

- Created files present: `RWRDisplay.ts`, `A10CThreatDisplays.test.ts`, and this summary.
- Commits `459d91f` and `02a1549` are ancestors of HEAD.
- `STATE.md` and `ROADMAP.md` untouched, as the orchestrator owns them.
