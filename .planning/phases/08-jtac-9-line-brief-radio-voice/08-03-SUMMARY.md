---
phase: 08-jtac-9-line-brief-radio-voice
plan: "03"
subsystem: ui
tags: [jtac, nine-line, kneeboard, map, steerpoints, hud, input]

requires:
  - phase: 08-jtac-9-line-brief-radio-voice
    provides: CasBrief, briefLines, BriefSequencer delivered state, CAS Brief (Development) (08-02)
provides:
  - Brief map cues on the Insert flight panel map
  - IP and target steerpoints with a HUD diamond and the Line 6 grid
  - Progressive 9-line kneeboard card on F7
affects: [11-cas-missions, 12-jtac-callouts]

actuals:
  tokens: 10413    # chars/4 over added lines from 361735a to 5c3420f
  tasks: 2
  commits: 3       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 3
plan_head_before: 361735ac0421fdf9c032fb2d5434db1006659824
plan_head_after: 5c3420fb9479a9be9e8d6e1b7414cb746d51db5b

tech-stack:
  added: []
  patterns:
    - "BriefNavigation is a pure projection of the CasBrief; map, HUD and steerpoints read it"
    - "The kneeboard is a pointer-transparent DOM card filled only through textContent"

key-files:
  created:
    - src/renderer/ui/BriefNavigation.ts
    - src/renderer/ui/BriefNavigation.test.ts
    - src/renderer/ui/BriefKneeboard.ts
    - src/renderer/ui/BriefKneeboard.test.ts
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/ui/HUD.ts
    - src/renderer/ui/FlightDesk.ts
    - src/renderer/mission/Excursion.ts
    - src/renderer/mission/scenarios.ts
    - src/renderer/mission/cas/BriefSequencer.test.ts
    - src/renderer/input/ControlMapping.ts
    - src/renderer/input/InputManager.ts
    - src/renderer/input/InputManager.test.ts
    - src/renderer/input/PilotPreferences.ts
    - src/renderer/input/PilotPreferences.test.ts
    - src/renderer/input/controlsReference.ts
    - src/renderer/types/aircraft.ts

key-decisions:
  - "The kneeboard key is F7, keyboard only; a saved keyboard that already uses F7 keeps its key and the kneeboard moves"
  - "The target steerpoint is held after an overfly; the navigator still sequences past the IP"
  - "The flight panel map frames the tasking while one is active, with a button back to the theatre"
  - "Restrictions and remarks are on the card from the start; only the nine lines wait to be delivered"

patterns-established:
  - "FlightSession.endTasking is the one place a tasking's cues, steerpoints and card are removed"

requirements-completed: [JTAC-02, JTAC-03, JTAC-15, JTAC-16]

coverage:
  - id: D1
    description: "The Line 6 grid is on the HUD and map from the first frame, with the same identifier in both"
    requirement: "JTAC-02"
    verification:
      - kind: unit
        ref: "src/renderer/ui/BriefNavigation.test.ts#shows the briefed grid in both, before anything has been said"
        status: pass
      - kind: automated_ui
        ref: "screenshots 01-hud-start.png and 03-map-tasking.png"
        status: pass
    human_judgment: false
  - id: D2
    description: "The map draws IP, ingress line, offset side, target area, friendly zone, egress and restricted sector where the units really are"
    requirement: "JTAC-15"
    verification:
      - kind: unit
        ref: "src/renderer/ui/BriefNavigation.test.ts#the map cues"
        status: pass
      - kind: unit
        ref: "src/renderer/ui/BriefNavigation.test.ts#points the cues and steerpoints at the units the game actually spawns"
        status: pass
    human_judgment: true
    rationale: "Whether the map reads well is a matter of judgment"
  - id: D3
    description: "IP and target load as steerpoints and are removed when the tasking ends"
    requirement: "JTAC-16"
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/BriefSequencer.test.ts#takes the cues, steerpoints and card away when the tasking ends"
        status: pass
      - kind: automated_ui
        ref: "14-trucks-under-marker.png: the four trucks sit under the TGT diamond"
        status: pass
    human_judgment: false
  - id: D4
    description: "The kneeboard fills as lines are delivered, keeps them through Say Again and never takes input"
    requirement: "JTAC-03"
    verification:
      - kind: unit
        ref: "src/renderer/ui/BriefKneeboard.test.ts"
        status: pass
      - kind: automated_ui
        ref: "screenshots 02, 05 and 06"
        status: pass
    human_judgment: false
  - id: D5
    description: "Card and cues are legible and clear of the instruments in the flying views"
    verification: []
    human_judgment: true
    rationale: "Checked by eye on screenshots at 1586x863 and an emulated 1024x640 only"

duration: 25min
completed: 2026-12-21
status: complete
---

# Phase 8 Plan 03: Kneeboard, map cues and steerpoints Summary

**The development tasking now puts its grid, steerpoints and map picture up at launch, and F7 opens a 9-line card that fills in as Axe 21 reads it.**

## Performance

- **Started:** 2026-12-21T21:00:30Z
- **Completed:** 2026-12-21T21:25:00Z
- **Tasks:** 2 of 2
- **Files:** 17

## Task Commits

1. **Task 1 (tracer): show the tasking's Line 6 on the HUD and map** - `d94c5c7` (feat)
2. **Task 2: map cues, steerpoints and kneeboard** - `ff5f5c3` (feat)
3. **Fixes found in the packaged screenshots** - `5c3420f` (fix)

## Integrated tasking and controls (for Phase 8 acceptance)

Single Player, **CAS Brief (Development)**, Continue to Loadout, pick a jet, Launch Mission.

| Control | Does |
| --- | --- |
| F6 | Say again: the brief restarts at line 1 |
| F7 | Opens or closes the kneeboard |
| Insert | Flight panel: tasking map, SHOW THEATRE, IP > TGT STEERPOINTS |

F6 and F7 are remappable and have no controller button.

**HUD (both views):** `TGT GRID FS 468 625`, a key hint, the comms line, the active steerpoint's bearing and range, and a yellow diamond on the steerpoint.

**Map:** IP square, ingress line with a direction arrow, `OFFSET RIGHT` arrow, target ring with `TGT FS 468 625`, blue friendly zone, dashed egress curve, hatched `NO OVERFLY` sector, 1 km grid. The theatre view shows only the run in and `TGT`.

**Steerpoints:** `IP Copper`, then `TGT`. The IP drops off within 850 m as other waypoints do. `TGT` stays. Clicking the map or CLEAR replaces the route as before; `IP > TGT STEERPOINTS` puts the pair back.

**Cleanup:** the debrief and session disposal both call `endTasking`, which silences the brief, removes its steerpoints (leaving the pilot's own), removes the card and map picture, and repaints the HUD. A new briefing calls it first.

## Key conflict check

F7 is used by no default binding and by no key FlightSession, the HUD or the camera read directly. It passes `validKey`, is in the preference migration list, and tests cover a saved keyboard that already uses F7 (kneeboard moves) or F6 (kneeboard stays).

## Axis agreement

In the packaged run the spawned trucks averaged north 12500, east -3200 and the `TGT` steerpoint was the same; a unit test also compares the friendlies. From a jet placed south east of them, the trucks appeared left of the nose directly under the diamond. The mirrored offset in `ScenarioSpawner` is unchanged and still in `deferred-items.md`.

## Verification

Run on 2026-12-21 from the tree at `5c3420f`.

| Step | Result |
| --- | --- |
| `npm run ci` | exit 0; 152 files, 1715 passed, 1 skipped (30 new) |
| typecheck, lint and tests run at the same time | one test timed out at 5 s (`scenarioEngagement`, "commits one missile at a time per shooter"); it passed in the `npm run ci` run above |
| `npm run build`, `npm run dist:win` | exit 0, nothing published |
| `node scripts/verify-radio-package.cjs release/win-unpacked` | `OK: 31 clips verified in source, build and package` |
| `node tools/radio-smoke/run.cjs` | exit 0, all scenarios passed |
| `node tools/radio-smoke/brief.cjs`, run 1 | exit 1: line 6 text was redrawn after a gap of over 500 ms; 8 other checks passed |
| run 2 | exit 1: the held pitch and gun keys had no effect (1174 rounds before and after) |
| run 3 | exit 0, 9 of 9 |

Two later 30 s recordings of the brief found no frame gap over 120 ms and one window focus loss each. Focus loss releases held keys, which would explain run 2, but neither failure's cause is confirmed.

Screenshots were taken from the packaged game with a script in the session scratch folder (`08-03/`, not committed). It placed the jet and picked the steerpoint through the debugger for the axis pictures.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The map view is in `FlightDesk.ts`**
- The plan's file list omitted it. It also omitted `Excursion.ts`, `scenarios.ts`, `PilotPreferences.ts`, `controlsReference.ts` and `types/aircraft.ts`.
- **Committed in:** `d94c5c7`, `ff5f5c3`

**2. [Rule 2 - Missing functionality] The map could not show a 6 km tasking**
- **Issue:** at 400 m per pixel the friendlies sit two pixels from the target.
- **Fix:** the map frames the tasking, with a button back to the theatre.
- **Committed in:** `ff5f5c3`

**3. [Rule 2 - Missing functionality] The target steerpoint would vanish on the first pass**
- **Issue:** the navigator drops any waypoint within 850 m.
- **Fix:** `Point.hold`, set on the tasking's target; also a button that reloads the pair. With autopilot NAV on, the jet keeps steering back to a held target.
- **Committed in:** `ff5f5c3`

**4. [Rule 1 - Bug] Three problems seen in screenshots**
- The theatre map drew every cue in a few pixels; the card covered the altitude tape and radar scope at 1024x640; the cues stayed painted on the frozen frame behind the debrief.
- **Committed in:** `5c3420f`

---

**Total deviations:** 4 (1 bug, 2 missing functionality, 1 blocking).

## Threat model

T-08-03 is mitigated: the card writes only `textContent` (a test fails on `innerHTML` and checks that markup stays literal) and the map uses canvas text.

## Known Stubs

None.

## Not yet covered

- Nobody has listened to the clips (carried over from 08-02).
- The card hiding during ejection or death was not exercised in the package.
- Clicking the tasking map and the reload button were not exercised in the package.
- Window sizes other than 1586x863 and an emulated 1024x640, and the card with the targeting pod on, were not looked at.
- The NSIS installer was not installed.
- At 1024x640 several card values wrap onto a second line.

## User Setup Required

None.

## Next Phase Readiness

The three plans of Phase 8 are done; review and verification are next. `release/win-unpacked/FSim.exe` holds this build.

---
*Phase: 08-jtac-9-line-brief-radio-voice*
*Completed: 2026-12-21*

## Self-Check: PASSED

The created files, the packaged executable and commits `d94c5c7`, `ff5f5c3` and `5c3420f` were all found.
