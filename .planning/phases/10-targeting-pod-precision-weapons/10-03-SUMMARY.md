---
phase: 10-targeting-pod-precision-weapons
plan: 03
subsystem: weapons
tags: [gbu-12, gbu-38, jdam, laser, auto-lase, ccrp, glass-hud]

requires:
  - phase: 10-01
    provides: Pod point and vehicle track, masking
  - phase: 10-02
    provides: Coded laser spots (Marks), pod laser and code, 9-line target on player.podCueNED
  - phase: 09
    provides: Bomb ballistics, CCIP and CCRP
provides:
  - GBU-12 that steers onto the live laser spot, coasts without one and reacquires
  - GBU-38 JDAM on the pod designation or the 9-line target, fixed at release
  - Auto-lase for about the last 10 s of a laser bomb's fall
  - CCIP, CCRP, TD box, aim-point source and laser line on the cockpit glass HUD
  - A-10 can select ground stores with AIM-9s loaded
affects: [10-04 maverick, 10-05 loadout and racks, phase 11 JTAC marks]

actuals:
  tokens: 12200
  tasks: 2
  commits: 5
plan_head_before: 2f1d26777d65b7e1645888bfb3556050f4f7cc05
plan_head_after: 303d3414b2ea53a129cbca11e10504b06250eedb

tech-stack:
  added: []
  patterns:
    - "A laser bomb is handed what its seeker sees each tick and stores no point; a GPS bomb copies its point at release"
    - "Both HUDs draw from computeAttackCues, including its status lines"

key-files:
  created:
    - src/renderer/weapons/laserGuidance.ts
    - src/renderer/weapons/laserGuidance.test.ts
    - .planning/phases/10-targeting-pod-precision-weapons/deferred-items.md
  modified:
    - src/renderer/weapons/BombSystem.ts
    - src/renderer/weapons/AirToGroundRelease.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/data/weapons/bombs.ts
    - src/renderer/ui/HUDElements/AttackCues.ts
    - src/renderer/cockpit/GlassHUD.ts
    - src/renderer/ui/HUD.ts
    - src/shared/registry/ids.ts

key-decisions:
  - "Guided bombs have no proximity fuze: they splash at ground impact. Free-fall bombs are unchanged."
  - "Auto-lase is latched per bomb inside BombSystem, so it cannot flicker while the bomb steers and goes away with the bomb."
  - "The laser bomb's seeker sees 60 degrees either side of its flight path, out to 15 km (tuning values)."
  - "A guided bomb with an aim point uses CCRP consent and auto-release; a GBU-12 without one drops at the press."
  - "resetPosition also releases the pod track, so a fresh jet has no aim point."
  - "GBU-38 travels as a BOMB store, so no new weapon category and no wire-file edit."

requirements-completed: [WPN-07, WPN-09]

coverage:
  - id: D1
    description: "GBU-12 hits the spot from 1500, 3000 and 5000 m with offsets to 500 m, coasts on loss, reacquires, follows the pod's current code"
    requirement: WPN-07
    verification:
      - kind: unit
        ref: "src/renderer/weapons/laserGuidance.test.ts#the GBU-12 on a live spot (WPN-07, D-12)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Auto-lase about 10 s before impact, mask and reacquisition, cleanup after impact and respawn, repeatable outcome"
    requirement: WPN-07
    verification:
      - kind: unit
        ref: "src/renderer/weapons/laserGuidance.test.ts#auto-lase (D-09)"
        status: pass
    human_judgment: true
    rationale: "Keeping the pod on target through a real attack, with the jet manoeuvring, was not flown."
  - id: D3
    description: "GBU-38 takes the 9-line target or the pod designation, fixes it at release, refuses with neither"
    requirement: WPN-09
    verification:
      - kind: unit
        ref: "src/renderer/weapons/a10Weapons.test.ts#guided stores on the A-10"
        status: pass
    human_judgment: true
    rationale: "Loadout screen to release was not clicked through in the running game."
  - id: D4
    description: "Attack cues, aim-point source, laser code and amber NO SPOT on the glass and external HUDs"
    verification:
      - kind: unit
        ref: "src/renderer/weapons/a10Weapons.test.ts, src/renderer/weapons/laserGuidance.test.ts#the GBU-12 on both HUDs (D-11, D-13)"
        status: pass
    human_judgment: true
    rationale: "Tests read the drawn text. Placement, overlap and readability need a person."

duration: 16min
completed: 2026-12-22
status: complete
---

# Phase 10 Plan 03: Guided stores Summary

**The GBU-12 now steers onto the live coded laser spot and the new GBU-38 flies to the pod or 9-line point, with release cues and the loaded source drawn in the cockpit as well as outside.**

## Performance

- **Duration:** about 16 min of work, excluding a rate-limit pause
- **Completed:** 2026-12-22
- **Tasks:** 2
- **Code and test files changed:** 17

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 GBU-38, sources and HUD cues | b772d64 | 877cb60 |
| 2 GBU-12 live spot and auto-lase | 59fcb5f | f59a8bb |

`303d341` adds one more case afterwards (pod lock and consent through to the kill).

## TDD evidence

- Task 1 target: "steps to its bombs with AIM-9s still on the rails". Failed on its assertion (AIM9X GUN AIM9X GUN). The JDAM cases failed on the assertion that gbu38 is a loadable store. RED_EVIDENCE_OK.
- Task 2 target: "hits the spot from every release height and aim offset". First offset case missed by 148 m because nothing read the live spot. RED_EVIDENCE_OK.
- Records are in `.gsd/tdd-evidence/10-03/` (git-ignored).

## Test evidence

- Full suite: 158 files, 1861 passed, 1 skipped (before this plan: 157 files, 1833 passed, 1 skipped).
- `npm run typecheck` and `npm run lint`: exit 0.
- `npm run build` was not run (phase completion gate).

## Public interfaces for later plans

```ts
// weapons/laserGuidance.ts
AUTO_LASE_SEC /* 10 */
steerAccel(spec, positionNED, velocityNED, targetNED): Vec3
seekSpot(marks, code, positionNED, velocityNED, heightAt): Vec3 | null

// weapons/BombSystem.ts
drop(spec, pos, vel, quat, hardpointBody?, aimNED?)   // aimNED is kept for GPS bombs only
update(dt, groundTargets, seeker?: SpotSeeker)
needsLaser(): boolean

// entities/PlayerAircraft.ts
player.attackPoint(store?): { pointNED, source: 'POD' | '9-LINE' } | null
player.ccrpTarget(store?): Vec3 | null
player.laserBombsInFlight: boolean

// ui/HUDElements/AttackCues.ts
cues.source; cues.status: { text: string; amber: boolean }[]

// data/weapons/bombs.ts, combat/CombatEvents.ts
BombSpec.gpsGuided; GBU38; LAUNCH_REFUSAL.NO_TARGET_POINT
```

`setDesignation` was removed from BombSystem (nothing called it).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A guided bomb went off at the edge of its own blast**
- **Found during:** Task 1
- **Issue:** the proximity branch detonated about 55 m from the target, so a bomb on target barely scratched it (GBU-12 on a T-90: 93.6 of 100 hp left).
- **Fix:** guided bombs skip the proximity branch and splash at ground impact. The Mk-82 has the same problem and was left alone; see `deferred-items.md`.
- **Commits:** 877cb60 (GPS), f59a8bb (laser)

**2. [Rule 1 - Bug] The TTI panel would have labelled a JDAM `BAL`**
- **Fix:** it reads `GPS`.
- **Commit:** 877cb60

### Other differences

- **Files outside `files_modified`:** weapons/laserGuidance.ts, weapons/AirToGroundRelease.ts and its test, combat/CombatEvents.ts, ui/HUDElements/AttackCues.ts, AimingAids.ts and TargetingComputer.ts, ui/LoadoutScreen.ts, shared/registry/ids.ts, avionics/TargetingPod.test.ts.
- **Listed but not changed:** FlightSession.ts. The spot sharing and the 9-line point were already wired by 10-01 and 10-02; a10Weapons tests read the 9-line through the real `startBriefing`.
- **Tests rewritten to the decisions:** the two release-cone LGB cases in AirToGroundRelease.test.ts (D-12), with F-16C cases added. The 10-02 auto-lase test in TargetingPod.test.ts set the flag by hand; the jet now derives it each tick, so the test has the bomb system ask for it. Its assertions are unchanged.
- **Test fixture fixed after RED:** the new attack-run fixture had to step the selector off the gun.
- **Commit attribution:** the executor notes named Opus 5.6; the commits carry Sonnet 5.6, the model that wrote them.
- **Track 1 and wire files:** none touched.

## Known Stubs

None.

## Known limitations

- A JDAM still needs the CCRP release solution (within 40 m cross-track); there is no off-axis release.
- Bombs have no nation lock, so the GBU-38 is offered on every jet with a bomb station, Russian ones included, like the Mk-82 and GBU-12.
- Station weight limits are still not enforced (10-05).
- The glass combiner is narrow, so in level flight the CCIP pipper and TD box usually sit at its edge.
- Bombs in flight freeze after ejection (pre-existing, see `deferred-items.md`).

## Manual checks (all PENDING, nothing was flown)

- PENDING: both fixture scenarios in cockpit and external views, comparing the shown source with where the bomb goes.
- PENDING: fit GBU-38 and GBU-12 from the loadout screen with AIM-9s and step to them.
- PENDING: glass HUD lines and pippers do not collide with the weapon label, TTI or refusal text, in bright and dark scenes.
- PENDING: hold the pod on target through a GBU-12 fall while manoeuvring off the target.

## Next Phase Readiness

10-04 can use `player.marks` and `pod.state.laserCode` for the AGM-65E, and `computeAttackCues` status lines for `LOCK`. `releaseAirToGround` still picks Maverick targets from a nose cone.

## Self-Check: PASSED

The created files exist and the five commits are ancestors of HEAD.
