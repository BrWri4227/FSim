---
phase: 10-targeting-pod-precision-weapons
plan: 02
subsystem: avionics
tags: [targeting-pod, laser, laser-code, 9-line, mfd, gamepad]

requires:
  - phase: 10-01
    provides: Pod point and vehicle track, masking, TGP control mode
  - phase: 08
    provides: CasBrief, tasking start and end in FlightSession, kneeboard card
provides:
  - Laser switch (F9, D-pad right in TGP control) that emits only on a visible track
  - Coded laser spots (Marks) with one match result for displays and weapons
  - Laser code preset from the 9-line, stepped on the FLIR page L keys
  - Amber NO SPOT on a code mismatch
affects: [10-03 bombs, 10-04 maverick, phase 11 JTAC marks]

actuals:
  tokens: 13400
  tasks: 2
  commits: 5
plan_head_before: 7125052f99c24291cc883db6620129d049f8fff7
plan_head_after: c807f2df36f287e7ba880ebacd078bb3e238fc34

tech-stack:
  added: []
  patterns:
    - "Lasers write to Marks; displays and weapons read through visibleLaser / hasOtherCode, with line of sight passed in as `sees`"
    - "The pod publishes its spot before any weapon updates in the same tick"

key-files:
  created:
    - src/renderer/battlefield/Marks.ts
    - src/renderer/battlefield/Marks.test.ts
  modified:
    - src/renderer/avionics/TargetingPod.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/FlightSession.ts
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/cockpit/MFDPages/FLIRPage.ts
    - src/renderer/cockpit/CockpitController.ts

key-decisions:
  - "The code is preset from startBriefing and cleared by endTasking; say again and frame updates never touch it. No TaskingData seam was added: the existing brief and player.podCueNED carry what later plans need."
  - "The development tasking briefs 1511, so the preset is visible against the 1688 default. It is on the kneeboard card, not spoken."
  - "NO SPOT ignores the pod's own spot: lasing on the wrong code does not count as finding the JTAC's."
  - "Losing the track or a mask withdraws the spot but leaves the switch on; pod off, ejection, reset, disposal and a tasking change switch it off."
  - "The first code digit is fixed at 1; L4, L3 and L2 step the second, third and fourth."

requirements-completed: [WPN-10]

coverage:
  - id: D1
    description: "Laser code preset once per tasking from the 9-line, default 1688 without one"
    requirement: WPN-11
    verification:
      - kind: unit
        ref: "src/renderer/battlefield/Marks.test.ts#the laser code from the 9-line (D-10)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Laser switch, coded spot only on a visible track, withdrawn on every exit, published before weapons"
    requirement: WPN-10
    verification:
      - kind: unit
        ref: "src/renderer/avionics/TargetingPod.test.ts#the laser (D-09, D-10, D-11)"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.pod.test.ts#the laser key through the session"
        status: pass
    human_judgment: true
    rationale: "F9 and D-pad right were not pressed in a running game."
  - id: D3
    description: "Code digit keys, laser state and amber NO SPOT on the pod picture"
    requirement: WPN-10
    verification:
      - kind: unit
        ref: "src/renderer/cockpit/A10CDisplays.test.ts, src/renderer/avionics/TargetingPod.test.ts"
        status: pass
    human_judgment: true
    rationale: "Label placement against the bezel keys and readability need a person."

duration: 11min
completed: 2026-12-22
status: complete
---

# Phase 10 Plan 02: Laser and code Summary

**The pod lases its track on a code preset from the 9-line, publishes a coded spot that weapons can read, and shows amber NO SPOT when a spot on another code is in view.**

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 Brief code to the pod | fa626f6, a26a5ce | 1a324bf |
| 2 Laser, spots, NO SPOT | e6cd3f4 | c807f2d |

## Test evidence

- Full suite: 157 files, 1833 passed, 1 skipped (baseline before this plan: 156 files, 1798 passed, 1 skipped).
- `npm run typecheck` and `npm run lint`: exit 0.
- `gsd_run check tdd-red-evidence`: RED_EVIDENCE_OK for both tasks (records in `.gsd/tdd-evidence/10-02/`, git-ignored). Task 1 target: the briefed code was undefined on the pod. Task 2 target: `laserOn` was undefined after a laser key frame. Task 2's first record was rejected as malformed TAP (multi-line assertion messages), so the target was rerun alone with `-t`.
- "Leaves an edited code alone through frames and a say again" passed before the implementation: it guards behavior the preset must not break.
- `npm run build` was not run (phase completion gate).

## Public interfaces for later plans

```ts
// battlefield/Marks.ts
DEFAULT_LASER_CODE /* 1688 */; POD_LASER_SOURCE /* 'pod' */
marks.set(sourceId, { code, positionNED } | null); marks.clear()
marks.visibleLaser({ code, positionNED, axisNED, halfFovDeg, maxRangeM, ignoreSourceId?, sees? }): LaserMark | null
marks.hasOtherCode(sameQuery): boolean
stepLaserCode(code, 2 | 3 | 4): number

// avionics/TargetingPod.ts
isLasing(pod.state): boolean
pod.state.laserCode    // Mavericks and bombs follow this
pod.state.laserOn      // the switch
pod.state.autoLase     // 10-03 sets this while a GBU-12 needs the laser (D-09)
pod.state.noSpot
pod.toggleLaser(); pod.laserOff(); pod.loadCode(code | null); pod.stepCodeDigit(digit)
pod.laserSpotNED; pod.matchSpots(marks, sight)

// entities/PlayerAircraft.ts
player.marks           // FlightSession assigns its own

// mission/cas/Brief.ts
CasBrief.laserCode: number
```

Notes for 10-03 and 10-04:

- Set `pod.state.autoLase` before `pod.update` in `PlayerAircraft.updateTargetingPod`; publishing follows it and `laserOff` clears it.
- `Marks` tests only cone and range. Pass `sees` for terrain line of sight.
- A weapon that does not pass `ignoreSourceId` can lock the pod's own spot (self-lasing), which is intended.
- The briefed 9-line target for the JDAM is `player.podCueNED`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The pod updated after the weapons**
- **Found during:** Task 2
- **Issue:** weapons would have read a laser spot and designation one tick old.
- **Fix:** `updateTargetingPod` runs before release and before missile, bomb and rocket updates (research Pattern 4). CCRP now also sees this tick's designation.
- **Commit:** c807f2d

### Other differences

- **Files outside `files_modified`:** entities/PlayerAircraft.ts, cockpit/CockpitController.ts, cockpit/MFDRenderer.ts, ui/BriefKneeboard.ts, types/aircraft.ts, input/ControlMapping.ts, input/InputManager.ts, input/PilotPreferences.ts, input/controlsReference.ts, input/neutralControls.ts, plus tests in A10CDisplays.test.ts, InputManager.test.ts, PilotPreferences.test.ts, BriefKneeboard.test.ts and FlightSession.pod.test.ts.
- **Test changed to the decision:** PilotPreferences.test asserted F9 was unused because it was reserved for the laser; it now asserts the laser has F9 and moves off a saved binding.
- **Test adjusted after RED:** the auto-lase test sets `pod.state.autoLase` rather than `pod.autoLase`, because the page needs the flag in the pod state.
- **Commit attribution:** the executor notes named Opus 5.6; the commits carry Sonnet 5.6, the model that wrote them.
- **Track 1 files:** none touched.

## Known limitations

- NO SPOT looks only inside the current picture (half the field of view), so at 8X a spot more than 0.75 degrees off the crosshair is not reported.
- The terrain line of sight to another source's spot is checked every tick; it costs nothing until a second source exists.
- No JTAC lases until Phase 11, so NO SPOT cannot appear in the game yet; tests inject the spot.

## Manual checks (all PENDING, nothing was flown)

- PENDING: F9 and D-pad right in TGP control switch the laser, with the caption.
- PENDING: L4, L3 and L2 on the A-10 displays step the code, and their labels line up with the keys.
- PENDING: laser line, help hints and digit labels do not collide on the cockpit displays or the HUD overlay.
- PENDING: fly the development tasking, edit the code, press F6 (say again) and confirm the edit stays.
- PENDING: kneeboard card shows the laser code without being clipped.

## Self-Check: PASSED

Five commits are ancestors of HEAD and the two created source files exist.
