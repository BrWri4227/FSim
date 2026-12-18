---
phase: 06-a-10-airframe-cockpit
plan: "03"
subsystem: cockpit-displays
tags: [a10c, cockpit, mfd, bezel-input, page-policy]

requires:
  - phase: 06-a-10-airframe-cockpit
    provides: A-10C registration with an interim F-16 interior and MFD binding (plan 06-01), exterior and pilot eye point (plan 06-02)
provides:
  - A-10C procedural cockpit (A10CCockpit) replacing the F-16 interior stand-in
  - Per-aircraft MFD page policy at the paired-display boundary in CockpitController
  - Bezel-key clicking (left mouse on the canvas) and the existing F1 / F2 keys driving one shared cycle
  - MAVERICK page, plus NO POD FITTED and NO MAVERICK LOADED page bodies
  - Free `RWRBay` and a `CMSPGroup` console group as seams for plan 06-04
affects: [06-04, 06-05]

plan_head_before: 4fb58f4ec5d15e06f52a8fca34abef1b7326ade8
plan_head_after: 54f71e2e38687ec0e94b9314c1b768acb997937e

actuals:
  tokens: 38000
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Aircraft-specific MFD behaviour is a MFD_POLICIES entry (page list, startup pages, exclusivity, tabs, equipment) in CockpitController; ids not listed keep the original behaviour"
    - "Equipment availability (pod fitted, Maverick loaded) is separate from the page list, so an unavailable page stays selectable and explains itself"
    - "Bezel keys are named <face>_OSB_<edge><n> with an invisible larger click pad (userData.mfd / userData.osb) that the controller raycasts"

key-files:
  created:
    - src/renderer/aircraftmodels/a10c/A10CCockpit.ts
    - src/renderer/cockpit/MFDPages/MaverickPage.ts
    - src/renderer/cockpit/MFDPages/UnavailablePage.ts
    - src/renderer/cockpit/A10CDisplays.test.ts
  modified:
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/cockpit/MFDRenderer.ts
    - src/renderer/FlightSession.ts
    - src/renderer/aircraftmodels/core/CockpitSimAdapter.ts

key-decisions:
  - "A-10C pages are STORES, EW (shown as RWR), FLIR, MAVERICK, DATALINK. There is no RADAR page: the jet has no onboard radar (D-10, D-11)"
  - "Startup is STORES left, EW right in every scenario (D-06, D-14). The two faces are exclusive: cycling passes over the other face's page and a direct select of it is refused, both with a notice on the face (D-07, D-08)"
  - "Pod fitted is spec.sensors.targetingPod === true. The A-10C spec sets no sensors and the game has no pod store yet, so its FLIR page shows NO POD FITTED. A later loadout phase flips this by data"
  - "Maverick loaded is any agm65 store with rounds left, read every frame, so firing the last one puts NO MAVERICK LOADED on the page without moving the selection"
  - "Bezel mapping: top keys T1-T5 select the tab above them, B1 steps back, B5 steps forward (the F1 / F2 path). The other keys are mounted and clickable but do nothing yet"
  - "Left click presses keys; the right button stays the freelook drag"

patterns-established:
  - "Page tabs reserve the top 14 px of the 256 px face and pages draw into the rest, so no page needed changing"

requirements-completed: []

duration: about 75min
completed: 2026-12-17
status: complete
---

# Phase 6 Plan 03: A-10C Cockpit and Paired Displays Summary

**The A-10C has its own cockpit with two 20-key MFDs that change page from a bezel click or F1 / F2 through one shared cycle that never shows the same page twice, keeps both selections across camera changes, and explains missing equipment on the face.**

## Performance

- **Duration:** about 75 min (start time was not captured; estimated from the session)
- **Completed:** 2026-12-17
- **Tasks:** 2 of 2
- **Files:** 8 changed or created (1,193 insertions, 20 deletions)

## Accomplishments

- `A10CCockpit` builds on the shared `DetailedCockpit` (same eye offset as the fleet, so it lines up with the 06-02 eye point at z = -4.4, y = +1.4): centre stick, dual throttles, HUD frame, windscreen bow and tall bubble canopy, eight analog gauges in two outboard columns, two 0.28 m MFD faces, six named console switch groups, an empty `RWRBay` between the faces, and light wear decals.
- `CockpitController` holds the page policy. The A-10C starts STORES left and EW right, cycles with the opposite face's page passed over (with wraparound and a notice such as `RWR OPEN ON R MFD`), and refuses a direct select of the other face's page. Every other aircraft takes the default policy: RADAR left, EW right, five pages, each face on its own, no tabs.
- Both input routes land on the same methods: F1 / F2 call `cycleLeftMFD` / `cycleRightMFD`, and `FlightSession` turns a left click into a raycast through `pickBezel`.
- `MFDRenderer` takes a per-face page list, draws a tab row over the top keys when asked, and draws a message body for equipment that is not there. `MaverickPage` shows rounds ready, selected or not, and whether the pod holds a target.
- Selections live on the controller for the sortie, so a camera change only hides and shows the group. A test runs two round trips and reads what each canvas drew afterwards.

## Task Commits

1. **Task 1: Trace the first live interaction** - `d01f873` (feat)
2. **Task 2: Expand coverage and verify edge cases** - `54f71e2` (test)

Task 1's commit also holds the availability messages, panel geometry, console groups and wear, which the plan assigns to Task 2: they were written together and share files, so they were not split afterwards. Task 2's commit adds the sight-line and no-canvas checks.

## Checks Run

| Check | Result |
|-------|--------|
| `npx vitest run src/renderer/cockpit/A10CDisplays.test.ts` | 33 passed |
| Full suite `npx vitest run` | 130 files, 1,479 passed, 1 skipped (the A-10C Vmax-at-11 km check from 06-01) at the Task 1 commit; Task 2 only added 2 tests to the focused file, which passed |
| `npm run typecheck`, `npm run lint`, `tsc --noEmit -p tsconfig.server.json` | clean |
| `npm run build` | exit 0 |

What the focused tests cover, all through `CockpitController` on a real `PlayerAircraft` with a recording 2D context that keeps each face's text:

- Startup pages; the tab row; no RADAR page on the A-10C.
- F1 / F2 cycling: opposite-page skip in both directions, wraparound, the notice, and 40 mixed presses with the faces never equal.
- Bezel route: a ray aimed at each pad selects the page, refuses the other face's page with the notice drawn, steps with B1 and B5, ignores keys with no action, misses cleanly, and mixes with the keyboard.
- Camera: two round trips with both selections and the drawn text intact; clicks ignored while hidden; keys used between changes.
- Equipment: NO POD FITTED without a pod and the real FLIR page with one; NO MAVERICK LOADED, then `RDY 2`, then the message again when the rounds are gone, with the selection unmoved.
- Fleet: an F-16 starts RADAR / EW, cycles the original five pages in order, can show the same page on both faces, and has no tabs, notices, equipment messages or clickable keys.
- Model: 20 named keys and 20 pads per face, pads at least 4 cm and non-overlapping, each screen at least 9 degrees wide from the seat, within 20 degrees of the nose and 5 to 40 degrees below it, wear decals behind the display glass, six console groups plus the free bay clear of both faces, a clear line of sight to the HUD, and the interior builds with no canvas.

## Decisions Made

- **Availability is data, not a mode.** `unavailableMessage` takes the equipment and returns text or null. The pod rule reads the existing but unused `AircraftSpec.sensors.targetingPod`; the A-10C spec does not set it, so the A-10C FLIR page reads NO POD FITTED. The TGP key and the HUD pod still work, because the sim has no pod store and I did not gate them. That mismatch goes away when a loadout phase adds a pod.
- **The cockpit's proportions are by eye.** Panel layout, gauge positions, console groups and the MFD size are my arrangement of the type's general layout, not from a cockpit drawing, and the MFDs are not at the real instrument sizes. They are sized so each subtends over 9 degrees from the seat.
- **Tabs take the top of the canvas.** Pages draw into the lower 242 px under a `translate`, so nothing in the existing pages changed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] New files outside the plan's list**
- **Found during:** Task 1
- **Issue:** The MAVERICK page and the unavailable-equipment body need drawing code, and the plan's file list has no page files.
- **Fix:** Added `MFDPages/MaverickPage.ts` and `MFDPages/UnavailablePage.ts`. `CockpitSimAdapter.ts` also lost its "interim" comment on the `a10c` binding.
- **Commit:** d01f873

**2. [Rule 3 - Blocking] Commit trailer**
- **Found during:** commit
- **Issue:** The orchestrator prompt asked for a `Claude Opus 5.5` trailer; the harness attribution reminder names `Claude Sonnet 5.5`, the model that wrote the code.
- **Fix:** Used the harness attribution and rewrote the two unpushed commits' trailers before writing this summary. The hashes above are the rewritten ones.

The two tasks were not committed with a clean split (see Task Commits).

## Known Stubs

| Location | Stub | Resolved by |
|----------|------|-------------|
| `src/renderer/data/aircraft/a10c.ts` (no `sensors`) | A-10C FLIR page always reads NO POD FITTED; no pod can be fitted yet | a loadout phase (WPN-12) |
| `A10CCockpit.ts` `RWRBay` | Blank recessed plate where the dedicated RWR and counts go | plan 06-04 |
| `A10CCockpit.ts` `CMSPGroup` and the L / R bezel keys | Mounted and named but with no function | plan 06-04 (countermeasures), later phases |
| `src/renderer/data/aircraft/a10c.ts` (`gunSpec: null`) | No cannon | phase 9 |

Resolved from 06-02: the F-16 interior stand-in. The broken-windows ledger (`.planning/WINDOWS.md`) does not exist in this checkout, so nothing was appended.

## Remaining Manual Acceptance

Not done, and not claimable from automated checks (no preview browser was run and no render has been looked at):

- Fly or open the A-10C, sit in the default seat without zooming, and judge whether both faces, the tab row, the gauges and the labels read at that size. The geometry check says each face is over 9 degrees wide; whether 256 px of text is legible at that size is a visual judgement.
- Click the bezel keys with the mouse and confirm the hit areas feel right and the right button's freelook is unaffected.
- Press F1 and F2, then switch camera twice, and confirm both faces show the same pages and their content.
- Check the canopy, glareshield and HUD frame against the view out of the windscreen (the sight-line test covers the straight-ahead and 3 degrees down only).
- Judge the wear decals: subtle scuffs, crisp legends, clear display glass, and no shimmer or z-fighting with the panel (they use standard materials with polygon offset, not shaders, because of the log depth buffer).
- Confirm MFD legends and console legends face the seat the right way up and that the console groups sit on the console tops, which are tilted.

## Issues Encountered

- The first run of the angular-size test measured from the world origin; the cockpit group sits at the player's position, so the test now measures in the group's frame. The code was right.

## Threat Flags

None. A pointer handler was added to the existing canvas; it only raycasts against the cockpit's own pads. No network, auth or file access.

## Self-Check: PASSED

- Created files present: `A10CCockpit.ts`, `MaverickPage.ts`, `UnavailablePage.ts`, `A10CDisplays.test.ts`, and this summary.
- Commits `d01f873` and `54f71e2` are ancestors of HEAD.
- `STATE.md` and `ROADMAP.md` untouched, as the orchestrator owns them.
