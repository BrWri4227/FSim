---
status: complete
phase: 06-a-10-airframe-cockpit
source: [06-VERIFICATION.md]
started: 2026-12-17T22:09:50.227Z
updated: 2026-12-17T22:33:45.045Z
---

## Current Test

[testing complete]

## Tests

### 1. Pick the A-10C in the single-player loadout screen, launch Free Flight, view in chase and external view, cycle gear and flaps, deflect pitch/roll/yaw, load a full store set
expected: Reads as an A-10 (nacelles, twin fins, tall canopy, drooped tip); gear legs fold into the pods with no visible clipping mid-travel; elevators, ailerons and twin rudders move the right way; stores meet the pylons and do not hang through the gear pods
result: issue
reported: "the gear clips through the body when retracting the wheels"
severity: major

### 2. Sit in the A-10C cockpit at the default seat without zooming
expected: Both MFDs, the tab row, the gauges, the dedicated RWR scope and the FLARE/CHAFF readout are legible at about 9 degrees (MFDs) and about 5 degrees (RWR, counts); no shimmer or z-fighting on the wear decals or the canvas faces; legends face the seat the right way up; HUD sight line is clear
result: issue
reported: "RWR is too small, everything else passes."
severity: minor

### 3. Click bezel keys with the mouse, press F1/F2, switch camera twice, click the RWR and counts
expected: Pages change from both routes, both selections survive camera changes, the right button still freelooks, and clicking the RWR/counts does nothing
result: pass

### 4. Run a mission with a SAM site or hostile fighter in the A-10C with both MFDs on other pages; dispense flares and chaff with the existing keys
expected: The dedicated scope reacts to a real lock, SAM and launch; counts fall on the panel and the stores page and turn amber at zero; EW page FLR/CHF agree
result: pass

### 5. Jet-select menu for head_on_bvr, cap_wingman and base_defense; loading-screen intro; base_defense wave 3; press the radar-mode key (R)
expected: Amber 'No onboard radar' note on the A-10C card only for radar-mentioning missions; reworded intro and wave call read naturally; NO ONBOARD RADAR shows once per press and not while held
result: pass

### 6. Fly at least one air-to-air mission (head_on_bvr or cap_wingman) and one chained mission to the end in the A-10C
expected: The mission can actually be won with the A-10C's available stores (no gun, no radar page) and the 170 m/s start does not make it tedious
result: issue
reported: "Way too difficult, enemy radar locks on way out of range of the aim9x and the slow speed of the a10 makes it very difficult, maybe a perfect pilot could pull it off."
severity: major

### 7. Re-check the published anchors against their sources: 381 kn sea-level level speed, 120 kn stall, 6,000 ft/min climb, +7.33 g at 31,000 lb
expected: Figures match the cited USAF/manufacturer data
result: pass

### 8. Sit in the A-10C cockpit, put the FLIR page on an MFD, press the TGP key and look at a ground target
expected: The FLIR page reads FLIR OFF until the pod is switched on, then draws the pod picture and agrees with the HUD inset and the Maverick page's lock; it never reads NO POD FITTED
result: pass

### 9. Jet-select menu for head_on_bvr, cap_wingman and base_defense; loading-screen intro; base_defense wave 3; press the radar-mode, next-track and lock keys in the A-10C (and once in an F-16 as a control)
expected: Amber 'No onboard radar' note on the A-10C card only for radar-mentioning missions; reworded intro and wave call read naturally; NO ONBOARD RADAR shows once per press and not while held; in the A-10C no radar track or lock appears on the HUD, gunsight or stores page, while the F-16 still locks
result: pass

## Summary

total: 9
passed: 6
issues: 3
pending: 0
skipped: 0
blocked: 0

## Gaps

- gap_id: G-06-1
  truth: "Reads as an A-10 (nacelles, twin fins, tall canopy, drooped tip); gear legs fold into the pods with no visible clipping mid-travel; elevators, ailerons and twin rudders move the right way; stores meet the pylons and do not hang through the gear pods"
  status: failed
  reason: "User reported: the gear clips through the body when retracting the wheels"
  severity: major
  test: 1
  artifacts: []
  missing: []

- gap_id: G-06-2
  truth: "Both MFDs, the tab row, the gauges, the dedicated RWR scope and the FLARE/CHAFF readout are legible at about 9 degrees (MFDs) and about 5 degrees (RWR, counts); no shimmer or z-fighting on the wear decals or the canvas faces; legends face the seat the right way up; HUD sight line is clear"
  status: failed
  reason: "User reported: RWR is too small, everything else passes."
  severity: minor
  test: 2
  artifacts: []
  missing: []

- gap_id: G-06-6
  truth: "The mission can actually be won with the A-10C's available stores (no gun, no radar page) and the 170 m/s start does not make it tedious"
  status: failed
  reason: "User reported: Way too difficult, enemy radar locks on way out of range of the aim9x and the slow speed of the a10 makes it very difficult, maybe a perfect pilot could pull it off."
  severity: major
  test: 6
  artifacts: []
  missing: []

## Retest after gap fixes

Original run above. Three fixes implemented on 2026-12-17. Simulator retest pending.

- G-06-1: Cycle the gear in Free Flight and inspect the whole sweep from the side and above with stores fitted. Check wheels, braces and doors for clipping.
- G-06-2: Check dedicated scope symbols at default seat zoom. Confirm both MFDs, their bezel keys and the flare/chaff readout remain clear.
- G-06-6: Replay Head-On BVR or CAP with Wingman, then Base Defense through landing. Confirm the F-15C escort appears, responds to wingman commands and makes the objectives reasonably achievable.

Automated evidence: full suite 1,538 passed and one skipped with three workers. Final focused rerun 111 passed. Typecheck and production build passed.
