---
phase: 10-targeting-pod-precision-weapons
plan: 01
subsystem: avionics
tags: [targeting-pod, input, mfd, terrain-los, gamepad]

requires:
  - phase: 08
    provides: 9-line brief and tasking navigation, used for the pod's snap cue
provides:
  - TGP control mode (keyboard, gamepad, mouse drag and wheel) with four fixed zoom levels
  - Point and vehicle track, snap to 9-line then visible hostiles, terrain/airframe/gimbal masking
  - Pod picture labels and Help hints
affects: [10-02 laser, 10-03 bombs, 10-04 maverick and second view]

actuals:
  tokens: 23700
  tasks: 2
  commits: 6
plan_head_before: 11e3a07743d7fcfda9968aee4b1f4084767a1f9c
plan_head_after: 09fa5a7835cb036356c1777bf4a32e0365e88f42

tech-stack:
  added: []
  patterns:
    - "Pure world queries (raycastTerrain, podMask, podView) take the height function or mount as input"

key-files:
  created:
    - src/renderer/battlefield/podMask.ts
    - src/renderer/battlefield/raycastTerrain.ts
    - src/renderer/input/podPointer.ts
    - src/renderer/FlightSession.pod.test.ts
  modified:
    - src/renderer/avionics/TargetingPod.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/input/InputManager.ts
    - src/renderer/FlightSession.ts
    - src/renderer/scene/PodCamera.ts
    - src/renderer/cockpit/MFDPages/FLIRPage.ts
    - src/renderer/index.html

key-decisions:
  - "Keys: F8 control mode, F10 recenter, PageUp/PageDown zoom, ArrowUp snap, ArrowDown help. F9 is left free for the laser."
  - "Gamepad: hold L3 for control mode (tap is pod power); in the mode tap R3 locks, hold R3 recenters, D-pad up/down zooms, D-pad left snaps."
  - "The lock key toggles: it releases a held track instead of stepping to the next target."
  - "Slewing from the power-on position holds the line of sight in the world; recenter returns to body-fixed boresight."
  - "A-10 pod eye is on the right wing station, so the fuselage, wing and right gear pod can mask it."

requirements-completed: []

coverage:
  - id: D1
    description: "Control mode, zoom, recenter, slew and drag without moving throttle or yaw from the pad"
    requirement: WPN-10
    verification:
      - kind: unit
        ref: "src/renderer/FlightSession.pod.test.ts, src/renderer/input/InputManager.test.ts, src/renderer/avionics/TargetingPod.test.ts"
        status: pass
    human_judgment: true
    rationale: "Drag feel, stick pan rate and F-key behaviour in the running game were not exercised."
  - id: D2
    description: "Point and vehicle lock, snap, and masking that never follows a hidden target"
    requirement: WPN-10
    verification:
      - kind: unit
        ref: "src/renderer/avionics/TargetingPod.test.ts#lock, snap and masking (D-01, D-03, D-04)"
        status: pass
    human_judgment: true
    rationale: "Tests use synthetic ridges; behaviour over the real terrain mesh and its LOD was not seen."
  - id: D3
    description: "View and zoom labels on a dark backing, hints behind Help"
    requirement: WPN-10
    verification:
      - kind: unit
        ref: "src/renderer/avionics/TargetingPod.test.ts#pod picture labels"
        status: pass
    human_judgment: true
    rationale: "Readability of the picture needs a person."

duration: 13min
completed: 2026-12-22
status: complete
---

# Phase 10 Plan 01: Pod picture and controls Summary

**The targeting pod can be slewed, zoomed and dragged in a control mode, holds a ground point or vehicle, snaps to visible targets, and reports MASKED without following what it cannot see.**

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 Controls and picture | 15c3280, 49e8ce3 | 3410acd |
| 2 Lock, snap, masking | eaa1713, 38b962d | 09fa5a7 |

## Test evidence

- Full suite: 156 files, 1798 passed, 1 skipped. Baseline was 155 files, 1751 passed, 1 skipped.
- `npm run typecheck` and `npm run lint`: exit 0.
- `gsd_run check tdd-red-evidence`: RED_EVIDENCE_OK for both tasks (records in `.gsd/tdd-evidence/10-01/`, git-ignored).
- `workflow.tdd_mode` is off, so no MVP+TDD gate applied.

## Public interfaces for later plans

```ts
// avionics/TargetingPod.ts
pod.state.track      // { kind: 'VEHICLE' | 'POINT', entityId: string | null, pointNED } | null
pod.state.masked     // the laser must stop while true
pod.state.maskReason // 'TERRAIN' | 'BODY' | 'GIMBAL' | null
pod.state.designatedNED // track point; kept (last seen) while masked
pod.state.lockedEntityId // vehicle tracks only
pod.fovDeg; pod.zoom(steps); pod.recenter(); pod.setControlMode(on)
pod.toggleLock(sight); pod.snap(sight); pod.lockEntity(id, targets); pod.unlock()
pod.update(own, attitude, targets, { dt, mount, heightAt })

// entities/PlayerAircraft.ts
player.podMount; player.podCueNED; player.podSight(groundTargets): PodSight

// scene/PodCamera.ts
podView(own, attitude, pod, targets, mount, heightOf): { eyeNED, dirNED, fovDeg }
```

`cycleTarget` and `lockClosest` no longer exist.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The screen overlay swallowed all mouse input to the game canvas**
- **Found during:** Task 1
- **Issue:** `#ui-overlay` covered the canvas with no `pointer-events: none`, so bezel clicks, drags and wheel never reached `#three-canvas` in the real page.
- **Fix:** the overlay ignores the pointer, its children still take it. A headless Electron hit test at mid-screen returned `ui-overlay` before and `three-canvas` after.
- **Side effect:** cockpit bezel clicks and the wheel-throttle preference (default off) now work; before this they could not.
- **Commit:** 3410acd

### Other differences

- **Files outside `files_modified`:** index.html, camera/CameraManager.ts, cockpit/CockpitController.ts, ui/HUD.ts, FlightSession.ts wiring helpers in input/podPointer.ts, input/ControlMapping.ts, input/controlsReference.ts, input/neutralControls.ts, types/aircraft.ts, debug/DebugOverlay.ts, battlefield/podMask.ts, battlefield/raycastTerrain.ts, plus tests in FlightSession.pod.test.ts, CameraManager.test.ts, A10CDisplays.test.ts and BriefSequencer.test.ts.
- **Tests rewritten:** the two cycle-target tests became snap tests, because D-01 and D-03 replace stepping through every target.
- **Debug button:** "TGP: Auto-lock closest ground target" is now "TGP: Snap to next visible target".
- **Fallback FLIR page:** the symbolic target blobs were removed because they showed masked targets.
- **Commit attribution:** the executor notes named Opus 5.6; the commits carry Sonnet 5.6, the model that wrote them.

## Known limitations

- MaverickPage still reads `lockedEntityId` only, so it ignores point tracks and masking (10-04).
- The HUD pod marker draws a point track in its unlocked style.
- Terrain line of sight refreshes every 0.2 s, so a vehicle can be followed for up to 0.2 s after it goes behind a ridge.
- Radar slaving can set a track the pod cannot see; the next tick marks it masked.
- PodCamera still renders one view; `podView` is the piece 10-04 can reuse for a second.

## Manual checks (all PENDING, nothing was flown)

- PENDING: F8 / held L3, drag, release, wheel zoom, recenter and leaving the mode in a flight.
- PENDING: F10 does not open a menu and PageUp/PageDown/arrows behave in Electron.
- PENDING: picture and label readability on the chase overlay and both cockpit displays.
- PENDING: distant terrain LOD against the line-of-sight test at 1.5 degrees.
- PENDING: gamepad pan rate and hold timing on real hardware.

## Self-Check: PASSED

Six commits are ancestors of HEAD and the four created files exist.
