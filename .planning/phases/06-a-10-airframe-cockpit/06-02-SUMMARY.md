---
phase: 06-a-10-airframe-cockpit
plan: "02"
subsystem: exterior-model
tags: [a10c, procedural-exterior, airframe-kit, gear, control-surfaces, hardpoints]

requires:
  - phase: 06-a-10-airframe-cockpit
    provides: A-10C registration with an interim F/A-18C exterior stand-in and provisional hardpoints (plan 06-01)
provides:
  - Real-scale procedural A-10C exterior (A10CExterior) bound through the roster exterior factory
  - Animated gear (main legs fold forward into wing pods, nose leg folds aft) and hinged elevators, ailerons, flaps and twin rudders on the existing animation channels
  - Hardpoint stations measured against the model (hardpointFit now runs for the A-10C)
  - Pitch-only `elevator` control role for hinged tailplane panels
affects: [06-03, 06-04, 06-05, phase-09, phase-10]

plan_head_before: 0e307f2780f34014218a6b8e7ce473a2de676d2a
plan_head_after: 27b88ad5b576cfdaa7a1b5e9c835b031730c6aaf

actuals:
  tokens: 22000
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Exterior built from AirframeKit hull/surface/intake/nozzle/gear primitives in the kit frame (metres, nose -Z, +X starboard, origin at the CG)"
    - "Hardpoint stations are measured from the model, not the other way round: pylonM is the raycast distance up to the wing or belly"

key-files:
  created:
    - src/renderer/aircraftmodels/a10c/A10CExterior.ts
    - src/renderer/aircraftmodels/a10c/A10CExterior.test.ts
  modified:
    - src/renderer/scene/PlaceholderMeshes.ts
    - src/renderer/scene/PlaceholderMeshes.test.ts
    - src/renderer/scene/ControlSurfaces.ts
    - src/renderer/aircraftmodels/core/AirframeKit.ts
    - src/renderer/data/hardpoints/a10c_hardpoints.ts

key-decisions:
  - "Elevators use a new pitch-only `elevator` control role rather than `stabilator`, because the stabilator law mixes roll into the tail and the A-10 has a fixed tailplane"
  - "Inboard wing stations moved outboard (W4/E4 2.75 to 3.2 m, W3/E3 4.1 to 4.4, W2/E2 5.5 to 5.6) so they hang outboard of the main gear pods; pylon lengths come from the model"
  - "INTERIM_EXTERIOR_STAND_INS is kept as an exported, now-empty table so hardpointFit.test.ts and any future stand-in use the same mechanism"
  - "Mesh names avoid the substrings Gear, Strut and Wheel for non-gear parts (the factory moves any child with those names into the retractable gear group), so the wing pods are named MainPod"

patterns-established:
  - "A model-frame test ties roster data to the geometry: the pilot eye point from the spec must lie inside the canopy bounds"

requirements-completed: []

duration: about 35min
completed: 2026-12-17
status: complete
---

# Phase 6 Plan 02: A-10C Procedural Exterior Summary

**The A-10C is drawn by its own procedural airframe at published scale (16.25 m x 17.53 m x 4.45 m, wing 47.3 m2) with working gear, hinged control surfaces and measured hardpoints, replacing the F/A-18C stand-in.**

## Performance

- **Duration:** about 35 min (start time was not captured; estimated from the session)
- **Completed:** 2026-12-17
- **Tasks:** 2 of 2
- **Files:** 7 changed, 2 created (606 insertions, 24 deletions)

## Accomplishments

- `A10CExterior` builds from the AirframeKit primitives: slim nose with the seven GAU-8/A barrels and a pitot, tall bubble canopy with two bows, broad flat belly, straight low wing with a drooped tip, two podded nacelles with open intakes and nozzle anchors at the roster engine arm, a high tailplane carried between twin end-plate fins, and main gear pods under the wing.
- `PlaceholderMeshes` builds the A-10C from it (`EXTERIORS.a10c`), its clearance row is the measured 1.22 m gear up, 1.80 m gear down, and `INTERIM_EXTERIOR_STAND_INS` is empty, so `hardpointFit.test.ts` now runs all 11 stations for the A-10C (the 06-01 skip is gone).
- Control surfaces are bound to the existing animation channels: right and left flap and aileron on the wing, right and left elevator on the tailplane, one rudder on each fin. Gear uses the existing door-then-leg `setGearAnimT` phasing.
- Test file through the factory (24 tests): scale, wing area, eye under canopy, nozzles, clearance, gear endpoints and mirror symmetry, surface directions and frame stability.

## Task Commits

1. **Task 1: Trace the first live interaction** - `a20aa52` (feat)
2. **Task 2: Expand coverage and verify edge cases** - `27b88ad` (test)

## Checks Run

| Check | Result |
|-------|--------|
| `npx vitest run src/renderer/aircraftmodels/a10c/A10CExterior.test.ts` | 24 passed |
| `npx vitest run src/renderer/scene/hardpointFit.test.ts` | passes for `a10c`, all 11 stations (no skip) |
| Full suite `npx vitest run` | 129 files, 1,448 passed, 1 skipped (the A-10C Vmax-at-11 km check from 06-01, which has no published figure) |
| `npm run typecheck`, `npm run lint`, `tsc --noEmit -p tsconfig.server.json` | clean |
| `npm run build` | exit 0 |

Model against published figures (`PlaceholderMeshes.test.ts` fleet table now includes `a10c`):

| Quantity | Model | Published | Tolerance |
|----------|-------|-----------|-----------|
| Length | 16.25 m | 16.26 m | 6 percent |
| Span | 17.53 m | 17.53 m | 6 percent |
| Height (gear down) | 4.45 m | 4.47 m | 6 percent |
| Wing planform area (ray-projected, plus 3 m2 through the fuselage) | 47.3 m2 | 47.01 m2 | 5 percent |

## Decisions Made

- **Section shapes are by eye, dimensions are published.** Length, span, height and wing area match published data. Fuselage cross sections, the nacelle size, tail geometry, gear track (4.4 m) and wheel sizes are my drawing from the type's general layout, not from a three-view I could consult. They are not claims of fidelity beyond silhouette.
- **Elevator role.** `ControlRole` gained `elevator` (hinged, pitch only, +/-25 degrees). Using `stabilator` would have shown the elevators moving differentially on a roll input, which the real jet does not do.
- **Hardpoints follow the model.** Each wing station's `pylonM` is now the measured distance from the store position to the wing underside, and the fuselage stations to the belly. Station positions otherwise keep their 06-01 values except the three inboard pairs listed under key-decisions, moved so no store hangs through a gear pod.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Pitch-only elevator role**
- **Found during:** Task 1
- **Issue:** The only tail role, `stabilator`, mixes 8 degrees of roll into the tail; the A-10 tailplane is fixed with hinged elevators. The plan's "existing animation channels" cover the pitch command, but not a role that maps it correctly.
- **Fix:** Added `elevator` to `ControlRole` and a pitch-only law to `targetDeflection`.
- **Files modified:** `AirframeKit.ts`, `ControlSurfaces.ts`
- **Commit:** a20aa52

**2. [Rule 3 - Blocking] Hardpoint data outside the plan's file list**
- **Found during:** Task 1
- **Issue:** The plan lists three files, but removing the A-10C from the stand-in table turns on `hardpointFit.test.ts`, which measures the stations against the model. The provisional 06-01 pylon lengths and the inboard stations (which fell inside the gear pods) failed.
- **Fix:** Measured the model by ray cast and set `pylonM` and the station spans from it.
- **Files modified:** `a10c_hardpoints.ts`
- **Commit:** a20aa52

**3. [Rule 3 - Blocking] Fleet table in an existing test**
- **Found during:** Task 1
- **Issue:** `PlaceholderMeshes.test.ts` holds the fleet's real-scale and nozzle-count tables; leaving the A-10C out would exempt it from the fleet regression suite the plan's done criterion names.
- **Fix:** Added the A-10C to both tables.
- **Files modified:** `PlaceholderMeshes.test.ts`
- **Commit:** a20aa52

## Known Stubs

| Location | Stub | Resolved by |
|----------|------|-------------|
| `src/renderer/cockpit/CockpitController.ts` (`DETAILED_COCKPIT_FACTORIES.a10c`), `CockpitSimAdapter.ts` (`MFD_BIND.a10c`) | F-16 interior stands in for the A-10C cockpit | plan 06-03 |
| `src/renderer/data/aircraft/a10c.ts` (`gunSpec: null`) | No cannon (the barrels are modelled, the weapon is not) | phase 9 |
| `src/renderer/data/hardpoints/a10c_hardpoints.ts` | Station weight limits are conservative round numbers, not technical-order figures | phase 10 WPN-12 |

Resolved from 06-01: the exterior stand-in and the provisional station positions. The broken-windows ledger (`.planning/WINDOWS.md`) still does not exist in this checkout, so nothing was appended.

## Known Simplifications

- The nose gear stands on the centreline; the real leg is offset to starboard of the gun. The gear builder has no lateral offset for the nose leg.
- The split aileron and airbrake is a single aileron panel; there is no airbrake deflection.
- No wing leading-edge detail, no refuelling receptacle, no formation lights.
- The factory's gun-muzzle anchor lookup is untouched: `A10CExterior` has no `GunPort`/`GunBulge` mesh and the A-10C has no `gunMuzzleBodyM`, so phase 9 must name the barrel mesh or add the station when it adds the cannon.

## Remaining Manual Acceptance

Not done, and not claimable from automated checks (the preview browser was not run; no render has been looked at):

- In the running simulator or the model viewer (`src/renderer/debug/modelViewer.ts`): pick the A-10C, view it in chase view and from outside, and judge whether it reads as an A-10 (nacelle and tail proportions, canopy height, wing droop, gear pods).
- Cycle the gear and flaps from outside and confirm the main legs fold into the pods, the doors read correctly, and nothing clips visibly mid-travel (the tests check endpoints, direction and symmetry, not mid-travel clipping).
- Deflect pitch, roll and yaw and confirm elevator, aileron and twin rudders move the expected way on screen.
- Load a full set of stores and confirm pylons meet the wing and belly and nothing hangs through the gear pods.
- Confirm the pilot's eye (z = -4.4, y = +1.4) looks right through the canopy once plan 06-03 builds the interior.

## Issues Encountered

- The first gear tests failed on a frame mix-up: the factory's group is in world terms nose along -Z and starboard +X, while the control-surface helpers use the group-local nose +X frame. Fixed in the tests; the model was right.

## Threat Flags

None. No new endpoints, auth paths or file access.

## Self-Check: PASSED

- Created files present: `A10CExterior.ts`, `A10CExterior.test.ts`, and this summary.
- Commits `a20aa52` and `27b88ad` are ancestors of HEAD.
- `STATE.md` and `ROADMAP.md` untouched, as the orchestrator owns them.
