---
phase: 12-jtac-callouts-cas-debrief
reviewed: 2026-12-24T03:56:51Z
depth: standard
files_reviewed: 25
files_reviewed_list:
  - scripts/verify-radio-package.cjs
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/audio/RadioVoice.ts
  - src/renderer/combat/CombatEvents.ts
  - src/renderer/mission/cas/AttackAssessor.ts
  - src/renderer/mission/cas/Brief.ts
  - src/renderer/mission/cas/CasBda.ts
  - src/renderer/mission/cas/CasCalls.ts
  - src/renderer/mission/cas/CasCatalog.ts
  - src/renderer/mission/cas/CasScore.ts
  - src/renderer/mission/cas/JtacCalls.ts
  - src/renderer/mission/cas/attackRules.ts
  - src/renderer/mission/cas/casDebrief.ts
  - src/renderer/persistence/CasBest.ts
  - src/renderer/persistence/Logbook.ts
  - src/renderer/persistence/index.ts
  - src/renderer/types/mission.ts
  - src/renderer/ui/CasBriefingScreen.ts
  - src/renderer/ui/CasDebriefSection.ts
  - src/renderer/ui/DebriefScreen.ts
  - src/renderer/weapons/BombSystem.ts
  - src/renderer/weapons/GunSystem.ts
  - src/renderer/weapons/MissileSystem.ts
  - src/renderer/weapons/RocketSystem.ts
findings:
  critical: 0
  warning: 4
  info: 0
  total: 4
  necessity: 0
status: issues_found
---

# Phase 12: Code Review Report

**Reviewed:** 2026-12-24T03:56:51Z
**Depth:** standard
**Files Reviewed:** 25
**Status:** issues_found

## Summary

The Phase 12 changes (diff `e6e9fcb..HEAD`) were reviewed against decisions D-01 to D-21. The known assumptions and deferred issues in `12-17-SUMMARY.md` are not repeated here. No crash, state leak between sorties, listener leak, wrong saved best or multiplayer behaviour change was found. Four defects remain: one missed charge in the score, and three radio problems.

WR-01 was reproduced with a temporary vitest probe (since deleted; the tree was left clean). WR-02 to WR-04 are by code trace and measured clip lengths. Nothing was flown or listened to.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: A laser bomb released with the pod on a defence is free of all judging, even when it destroys a briefed target

**File:** `src/renderer/mission/cas/AttackAssessor.ts:420-428` and `:737-739`

**Issue:** For `lgb` and `jdam`, `aimId` is the pod lock at the instant of release, and `aimGuessed` is false. `spentOnThreat` then returns true for a threat `aimId` whatever the bomb does. A laser bomb does not follow that lock: it follows whatever laser spot it sees, such as the JTAC's mark on Timber Edge, or the player's own pod after it is slewed to the target during the fall. The release is then exempt from heading, altitude, ordnance, sector and after-abort, and is not counted against par.

Probe result, Timber Edge, GBU-12 released heading 090 (limit 330 to 030), HIT on a briefed tank:

- pod on the ZSU at release: `onThreat: 1`, `deviations: []`
- no pod lock: `onThreat: 0`, `deviations: ["ATTACK_HEADING"]`

**In game:** On Timber Edge, lock the pod on the ZSU-23-4, attack the tanks off heading with a GBU-12, and let it guide on the JTAC's laser (or slew to a tank after release). No heading call. The debrief shows "GBU-12 x1 (1 on air defences)" with no mistake, although a tank burned.

**Fix:** A laser bomb's release-time lock is only a guess, so let damage to a briefed target outweigh it, as already done for guessed aims:

```ts
const lockIsFinal = entry.family !== 'lgb' && !entry.aimGuessed
if (this.isThreat(entry.aimId) && (lockIsFinal || !this.damagedRequired(entry))) return true
```

A miss that lands on the target area with the pod still on a defence would remain exempt. For `lgb`, consider judging by where it went off instead of by the release-time lock.

### WR-02: On a friendly-kill failure, the damage check-fire can be lost entirely, and is always clipped

**File:** `src/renderer/FlightSession.ts:1492-1494` and `:1991`; `src/renderer/mission/cas/CasBda.ts:300-318`

**Issue:** `lose(true)` keeps the warning, but `finishMission` runs 2.0 s later and calls `endTasking()`, which calls `casBda.silence()` with no `keepCheckFire`, then `attackAssessor.silence()`.

1. The clip `jtac.check_fire.wav` is 2.123 s, with signal up to about 2.08 s. Playback starts after the fetch and decode, so at least the last 0.12 s of the file is cut.
2. Worse: the new near-miss check-fire has the same `checkfire` rank and runs about 3 s. The damage check-fire waits behind it, is withdrawn at 2.0 s, and is never heard or shown. The near-miss call is cut off part way too.

**In game:** Strafe toward the Depot Ridge friendlies so that rounds first land within 50 m, then walk onto a truck and destroy it. The same happens with two bombs whose impacts are on different ticks. The player hears two thirds of the near-miss call, then the failure debrief opens. "Check fire, check fire, friendlies!" never plays.

**Fix:** Do not withdraw check-fire calls at a failure verdict, or hold the failure debrief until the damage warning has finished (with a timeout). For example, `endTasking` could take a `keepCheckFire` flag that `finishMission('failure')` sets, leaving `dispose()` to stop the radio. Note that `App.enterDebrief` disposes the session at once on a failure, so delaying the debrief is the more reliable option. Also let the damage warning cut off the near-miss one.

### WR-03: JTAC attack calls now hold back or drop the incoming-missile warning

**File:** `src/renderer/mission/cas/JtacCalls.ts:148-151` and `:196`; `src/renderer/audio/RadioVoice.ts:249-261`; `src/renderer/mission/cas/AttackAssessor.ts:825-841`

**Issue:** Lock warnings, run-in warnings and mistake calls are `urgent`, the same rank as `AWACS: Incoming missile`. Calls of one rank never cut each other off. A wrong-target call is about 5 to 6 s long, and the missile warning expires after 8 s. Before this phase these CAS missions had no such long calls at that rank. Also, `abort` and `checkfire` cut the missile warning off, and nothing replays it. In the same way, an AttackAssessor call that is cut on air is never repeated, although its deviation is already marked `spoken`.

**In game:** On Depot Ridge or Timber Edge, hold the pod on a parked truck for 3 s. As "Negative, wrong target..." starts, the SA-8 or a shoulder-launched missile fires. The missile warning waits up to 6 s. With a second JTAC call already queued, it expires unheard.

**Fix:** Rank the missile warning above ordinary JTAC attack calls (for example, give `urgent` JTAC calls their own rank between `routine` and the missile warning). Keep check-fire on top as D-14 requires, and re-queue a missile warning that resolves `interrupted`.

### WR-04: "Released after abort" can be charged before the abort could be heard

**File:** `src/renderer/mission/cas/AttackAssessor.ts:835` and `:787-791`

**Issue:** `abortedSec` is set when the abort starts playing, and the 2 s grace is measured in sim seconds. Two cases make this unfair:

1. Time acceleration (solo): at 4x the grace is 0.5 real seconds, while the audio runs at normal speed. `CasBda` already converts with `simRate`; the assessor does not.
2. A check-fire that cuts the abort off just after it starts still leaves it counted as heard.

**In game:** Set TIME 4x, repeat a mistake so the run-in warning is an abort, and release half a second after it begins. The debrief adds "Released after abort" (40 restriction points) although the pilot heard only "Abort".

**Fix:** Pass `simRate` to the assessor and require `ABORT_GRACE_SEC * simRate` of sim time. Set `abortedSec` only if the call was not `interrupted` before the grace elapsed (clear it from the `play()` outcome).

## Questions asked of this review

**1. After the verdict, on Continue Flying, can JTAC lock warnings or mistakes still be called or scored?**

No new ones.

- Mistakes: `mistake()` returns once `graded` is set (`AttackAssessor.ts:821`), and the returned record is frozen.
- Run-in warnings: every target of the current tasking is dead on any success, so `followRunIn` returns (`:516`).
- Lock warnings: with no target standing, `fromVehicle` returns null and nothing is sent (`:541`).
- `continueFlying` does not call `silence()`, so only those guards stop the calls.
- Check-fire for actual friendly damage still plays (from `CasBda`). A near miss by a release made after the final report is not recorded and draws no call.
- One exception to "silence after verdict": a call already on air or queued at the verdict is held while audio is suspended and finishes after Continue Flying. It is about a mistake or lock from before the verdict.

**2. The failure debrief opens 2.0 s after the verdict but the damage check-fire clip lasts 2.12 s. Is its end cut off?**

Yes. `finishMission` withdraws it through `endTasking()` and `casBda.silence()`. At least the last 0.12 s of the file is lost, which is roughly the last 0.1 s of audible speech. If a near-miss check-fire is on air, the damage check-fire is not heard at all. See WR-02.

---

_Reviewed: 2026-12-24T03:56:51Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
