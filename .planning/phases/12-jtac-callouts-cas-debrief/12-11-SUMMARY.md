---
phase: 12-jtac-callouts-cas-debrief
plan: "11"
subsystem: cas-mission
tags: [jtac, cas, wrong-target, lock-warning, radio-voice, tts, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor (12-04), JtacCallPolicy, radio ranks and abort form (12-08), SpokenKind (12-09), parked neutral trucks (12-10), contract rows C2, C5 and C7 (12-01)
provides:
  - "WRONG_TARGET mistake for a damaged neutral vehicle, with direction and distance to the nearest standing target"
  - "Free lock warning after LOCK_HOLD_SEC (3) on the pod track, a radar ground lock or the Maverick seeker"
  - "directionAndDistance and wrongTargetCall in mission/cas/JtacCalls.ts"
  - "Eighteen clips: the wrong-target forms and distances of 600 m to 9000 m"
affects: [12-12, 12-13, 12-14, 12-15, 12-17, 13]

estimate:
  tokens: 38000
  tasks: 3
actuals:
  tokens: 10800
  tasks: 3
  commits: 8
plan_head_before: d4092d24cbae8f0c8e3b0d1fe0f3e18bd0eb0ad4
plan_head_after: 81e1d87bcccc708722104a9691e3d83396c38723
commits: 8

tech-stack:
  added: []
  patterns:
    - "A mistake about a particular vehicle passes JtacCallPolicy.confirm a `wrong` object; where the target is from it is asked when the call is made"

key-files:
  created:
    - src/renderer/public/sounds/radio/jtac.{wrong_lock,wrong_hit,from_vehicle,why_target_mid,why_target_end}.wav
    - src/renderer/public/sounds/radio/jtac.m_{600..900,1000..9000}.wav
  modified:
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/mission/cas/CasCalls.ts
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/ui/CasDebriefSection.ts
    - tools/tts/cas11.json
    - src/renderer/audio/radioManifest.json

key-decisions:
  - "A lock warning is never an abort and never touches the call policy's counts; only a damaging hit counts"
  - "A hold is warned of once; a run takes one lock warning from its way in, and one before the run-in uses up nothing"
  - "A hit on a vehicle warned of while locked is owed a call, even after the run's call or outside its window"
  - "Distances up to 500 m reuse the existing clips; only 600 m and up are new"

requirements-completed: []

coverage:
  - id: D1
    description: "A damaging hit on a parked truck gives one call with the direction and distance to the nearest standing target, and one mistake"
    requirement: JTAC-09
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#sixty rounds into a parked truck give one wrong-target call (four taskings)"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#points from the truck to the target and not back"
        status: pass
    human_judgment: true
    rationale: "Fired from a placed jet; nobody has flown it or heard the call"
  - id: D2
    description: "A lock held three seconds on an unbriefed vehicle is warned of and never scored; defences, wrecks and targets are silent"
    requirement: JTAC-09
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#warns at three seconds of steady lock and not before (pod, GMTI, Maverick)"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a lock warning alone never reaches the pass record"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#threats, wrecks and briefed targets never draw a wrong-target call"
        status: pass
    human_judgment: true
    rationale: "The plan's prohibition (no accusation over a threat, wreck, target or a truck a correct attack could reach) is for review by hand at phase end"
  - id: D3
    description: "A hit after the lock warning is called again and counted once, and a repeat keeps the direction in the abort"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a hit after the lock warning is called again and counted once"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#wrong-target abort keeps the direction after a queued lock warning"
        status: pass
    human_judgment: false

duration: 15min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 11: Wrong Target Lock and Hit Summary

**The JTAC now warns when a lock is held on a vehicle nobody briefed, calls more strongly when a weapon damages a parked truck, and both times says where the target is from that vehicle.**

## Performance

- **Duration:** about 15 min from the first commit (01:56Z) to the last checks; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Commits:** 8

## Accomplishments

- A damaging hit on a neutral vehicle is a `WRONG_TARGET` mistake, one a run: "Negative! You are hitting the wrong target. From that vehicle, target is west four hundred."
- A three-second lock on a neutral or friendly vehicle draws "Negative, wrong target. From that vehicle, target is ...". It is not recorded or scored.
- The direction is to the nearest target still standing, to 100 m (50 m under 75 m). With none standing there is no call, and the hit is still recorded.
- In a combined call wrong target comes last with its direction; a repeat on a later run is an abort and keeps it.
- Eighteen new clips. No existing WAV changed or was deleted; the manifest diff is additions only.
- `FlightSession.ts` and `MaverickSeeker.ts` are unchanged: the locks are read in `attackSnapshot`.

## For later plans

- **GMTI cannot happen on the A-10C**, which has no radar (`hasOnboardRadar`). The warning works for a radar jet flown on a CAS mission; the GMTI test scans and locks the radar class by hand on an A-10.
- `directionAndDistance` and `DirectionAndDistance` are in `JtacCalls.ts` (the Codex draft has them in `attackRules.ts`). 12-13's correction can use them; `CasCalls.ts` now exports `direction` and `DISTANCES`, and `JtacCalls.ts` holds the clips past 500 m (`jtac.m_600` to `m_9000`).
- `deviationRequest(kinds, jtac, abort, where)` and `JtacCallPolicy.confirm(run, deviation, jtac, quiet, wrong)` where `wrong` is `{ where(), warned }`.
- `AttackSnapshot.lockedIds` is required. `drain()` now reaches the call policy for a neutral hit, as well as recording facts.
- **12-12:** a release that damages both a friendly and a parked truck currently draws check-fire and, behind it, the wrong-target call. The Codex draft silences the second; this plan did not decide that.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Hit a parked truck (tracer) | `63edcfe` (test, RED), `20c6e32` (feat) |
| 2 Free warning on each lock source | `790c50d` (test, RED), `40b7514` (feat) |
| 3 Stronger call after a warning | `38f05c4` (test, RED), `e712ae0` (feat) |
| Added coverage and docs | `19e762e` (test), `81e1d87` (docs) |

Tracer gate: the Task 1 verify command passed again after `20c6e32` (4 files, 192 passed) before Task 2.

## TDD evidence

- Task 1: 11 new or changed tests failed before the feature, on the missing call, mistake and helpers.
- Task 2: with the radar driven by hand, 9 failed, each on a missing warning. "threats, wrecks and briefed targets..." passed before the feature, so it is regression coverage.
- Task 3: "a hit after the lock warning..." and "gives a warned vehicle hit late in a run a call of its own" failed. "wrong-target abort keeps the direction after a queued lock warning" and "leaves a hit with no lock warning..." passed on first run: the normal call path already covered them.
- `19e762e` passed once its own setup was corrected (it first used a bomb that also drew wrong ordnance).
- The `gsd_run check tdd-red-evidence` records were not made; the RED runs were read from Vitest output.
- No REFACTOR commit.

## Verification

Run on 2026-12-23 at `19e762e` (the later commit changes only `tools/tts/README.md`).

| Step | Result |
|------|--------|
| `npm run test -- AttackAssessor JtacCalls CasCatalog CasOutcome` (after `20c6e32`) | 4 files, 192 passed |
| `AttackAssessor TargetingPod MaverickSeeker JtacCalls` (before `40b7514`) | 4 files, 151 passed |
| `npm run test -- AttackAssessor JtacCalls RadioVoice CasRetask` (before `e712ae0`) | 4 files, 164 passed |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 184 of 185 files; 2486 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

## Use of the Codex draft

Taken as a starting point for this plan's scope: the wording and ids of the lock, hit, from-vehicle and wrong-target parts, the lock list in the snapshot, and the nearest-target lookup. Changed or left out: distance clips reuse `m_100` to `m_500` instead of a second set; `reachableCalls` includes and checks the wrong-target forms; `podTargetId` still means what it did; the drain still runs before `silence`; the policy never speaks from `confirm`; no death-time map (a wreck takes no damage). Danger-close and correction code was left for 12-12 and 12-13.

## Deviations from Plan

**1. [Rule 3] Files outside `files_modified`:** `casDebrief.ts` (the new kind), `CasDebriefSection.ts` (its label, "Hit the wrong vehicle"), `CasCalls.ts` (two exports), `cas11.json`, `radioManifest.json`, the clips and `tools/tts/README.md`.

**2. Listed but not changed:** `FlightSession.ts` and `MaverickSeeker.ts`; both lock states were already public.

## Flagged assumptions and pending manual checks

- [ ] In the game, hold the pod on a parked truck, then strafe it: one warning, then the stronger call, with a direction that matches what you see.
- [ ] Listen to the eighteen new clips, above all a two-part distance such as "one thousand five hundred".
- [ ] JTAC-09 prohibition (flagged unverified, no wired check): no accusation over a listed threat, a wreck, a briefed target or a truck a correct attack could reach.
- With a Maverick selected and the pod off, three seconds with the nose on a truck counts as a lock, since the seeker takes it by itself.
- A radar ground lock still counts after its track has faded, until it is cleared or moved.
- Before the run-in, letting go of a truck and locking it again warns again.
- A hit on a friendly is no wrong-target hit; check-fire covers it. A lock on one does draw the warning.
- A lock warning waiting behind a check-fire and an abort can expire unheard (5 s).

## Known Stubs

None.

## Threat model

T-12-05 mitigated: a role is read only from the rosters of this and earlier taskings, unknown ids are ignored, and a truck killed or despawned before it is judged is tested. T-12-SC: nothing installed; the voice tool used the pinned environment. No new trust-boundary surface.

## Next Phase Readiness

12-12 can start. JTAC-09 and JTAC-14 stay pending because later plans list them.

## Self-Check: PASSED

The eight commits are ancestors of HEAD, the eighteen WAVs are added in the diff with no other change under the clip folder, every acceptance title of the three tasks was among the passing tests, and the full run had only the known `LethalHits` failure.
