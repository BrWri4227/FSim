---
phase: 12-jtac-callouts-cas-debrief
plan: "17"
subsystem: testing
tags: [cas, jtac, debrief, radio, packaging, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: "Plans 12-01 to 12-16: judging, JTAC calls, debrief, grade and CAS best"
provides:
  - "Clean, sloppy and failed sorties on Open Field, Timber Edge and Depot Ridge at Rookie and Ace"
  - "Real-queue tests of pending, loading, expired, cancelled and text-only JTAC calls"
  - "Verifier requires all 139 manifest clips; export REQUIRED from scripts/verify-radio-package.cjs"
  - "Debrief rows say how many vehicles a wrong-target or friendly-damaged mistake means"
  - "A verified local Windows package, not published"
affects: [13, 13.1]

estimate:
  tokens: 37000
  tasks: 3
actuals:
  tokens: 14438
  tasks: 3
  commits: 6
plan_head_before: 3ed1e42a3cb94ffaf3d7e5cf49aa662c042524b7
plan_head_after: 5de8ee2dde16b52b4b20b244ac72ffe23babe3c1
commits: 6

tech-stack:
  added: []
  patterns:
    - "Package clip coverage is checked against reachableCalls and the call part lists, not a second hand list"

key-files:
  created:
    - src/renderer/mission/cas/CasSortie.test.ts
  modified:
    - src/renderer/mission/cas/CasRadio.test.ts
    - src/renderer/mission/cas/AttackAssessor.test.ts
    - src/renderer/ui/CasDebriefSection.ts
    - src/test/casSession.ts
    - scripts/verify-radio-package.cjs

key-decisions:
  - "A debrief row that means more than one vehicle says so, because collateral is charged per vehicle"
  - "JTAC-09/10/11/13/14 and CAS-05/06 stay Pending until the in-game checks pass, as Phases 10 and 11 did"

requirements-completed: []

coverage:
  - id: D1
    description: "Clean sorties grade A, failed sorties grade F, sloppy sorties list each deviation, on all three missions at Rookie and Ace"
    requirement: CAS-06
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasSortie.test.ts#a clean sortie grades A without a mistake call"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasSortie.test.ts#a failed sortie grades F with its full pass list"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasSortie.test.ts#sloppy sorties retain every deviation and bound ordinary sentences separately from safety and warnings"
        status: pass
    human_judgment: true
    rationale: "Whether the grade and pars are fair needs a flown sortie"
  - id: D2
    description: "The debrief lists as many wrong vehicles as the collateral score charges for"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasSortie.test.ts#lists as many wrong vehicles as the collateral score charges for"
        status: pass
    human_judgment: false
  - id: D3
    description: "Independent JTAC calls survive check-fire and later urgent traffic; abort grace runs from the call going on the air"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasRadio.test.ts#real pending and loading calls survive check-fire and later urgent traffic"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasRadio.test.ts#the abort grace runs from the moment the abort is on the air, not from when it was asked for"
        status: pass
    human_judgment: true
    rationale: "Rhythm, clarity and time to react can only be judged by ear"
  - id: D4
    description: "Releases on air defences, early or late, change no call, finding or score"
    requirement: JTAC-09
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasSortie.test.ts#reversed delayed splash never leaks a threat penalty into speech, escalation or score"
        status: pass
    human_judgment: false
  - id: D5
    description: "Every reachable clip is required by the package check and present in source, build and Windows package"
    requirement: JTAC-14
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts#package requirements cover every reachable JTAC clip"
        status: pass
      - kind: other
        ref: "node scripts/verify-radio-package.cjs release/win-unpacked"
        status: pass
    human_judgment: false
  - id: D6
    description: "The packaged game sounds and reads correctly in flight"
    verification: []
    human_judgment: true
    rationale: "Nothing was launched or listened to; see the list below"

duration: 25min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 17: Three missions, the radio queue and the Windows package Summary

**Solo CAS sorties on all three missions now run clean, sloppy and failed through the real session, and the Windows package holds all 139 radio clips; nothing was heard or flown in the game.**

## Performance

- **Duration:** about 25 min
- **Completed:** 2026-12-23
- **Tasks:** 3
- **Files modified:** 6

## Task Commits

1. **Task 1, mission sorties** - `78d9d4b` (test, one test failing), `79927c5` (fix), `26e5b5f` (test)
2. **Task 2, radio queue and threat releases** - `1320996` (test)
3. **Task 3, package check** - `ba5becd` (test, failing), `5de8ee2` (feat)

## Evidence

| Command | Result |
|---------|--------|
| `npm run test -- CasSortie CasRadio JtacCalls CasStarts CasDebriefSection CasBest` (Task 1) | 146 passed |
| `npm run test -- CasSortie CasRadio JtacCalls RadioVoice AttackAssessor CasScore` (Task 2) | 255 passed |
| `npm run test -- CasSortie CasRadio JtacCalls CasStarts` (Task 3) | 127 passed |
| `npm run ci` | exit 1: typecheck and lint clean, 2633 passed, 1 skipped, 1 failed |
| `npm run build` | exit 0 |
| `npm run dist:win` (`--publish never`) | exit 0 |
| `node scripts/verify-radio-package.cjs release/win-unpacked` | exit 0: "139 clips verified in source, build and package" |

- The one `ci` failure is the known `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile". Phase 13 fixed it on main. Not touched here.
- Package: `C:\Users\Bry-PC\Documents\GitHub\FSim\.claude\worktrees\phase-12-jtac-debrief\release\win-unpacked` (installer `release\FSim-Setup-0.3.0.exe`). `release/` is git-ignored. Not published.
- The verifier's list and `reachableCalls`: the test takes every clip from `reachableCalls` for all four taskings plus the call part lists and finds each one required. 139 required, 139 in the manifest.
- Phase diff from `e6e9fcb`: no wire or server file, `PROTOCOL_VERSION` untouched. The only Track 1 owned source files changed are `GunSystem.ts` (`8be294d`) and `MissileSystem.ts` (`a11f07b`), both 12-03.
- The threat-release test passed on first run. It failed when the threat exemption in `AttackAssessor.ts` was removed for one run, then the file was restored.
- The real-queue tests needed no product change.

Checked in real sorties and found correct: no call after the first verdict on Continue Flying except the damage check-fire; no assessor in multiplayer (host or join) or non-CAS sessions; weapons leave on the same tick with and without the JTAC.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The debrief listed one mistake for two wrong vehicles**
- **Found during:** Task 1
- **Issue:** A pass that hit two wrong, or two friendly, vehicles listed "Wrong target" once while collateral charged both. CAS-06 must not lower a grade for anything the debrief does not list.
- **Fix:** The row reads "Wrong target (2 vehicles)" or "Friendly damaged (2 vehicles)". One existing expectation in `AttackAssessor.test.ts` changed to match.
- **Files modified:** `CasDebriefSection.ts`, `AttackAssessor.test.ts`
- **Committed in:** `79927c5`, `26e5b5f`

**2. [Rule 3 - Blocking] Sortie harness could not start a multiplayer session**
- `src/test/casSession.ts` (not in `files_modified`) takes a `mode` option.

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking). The product change is one debrief label.

## Contract surprise

A waiting JTAC call lasts 5 s. A near-miss check-fire with direction and distance (3.1 s) followed by a one-reason abort (2.7 s) takes 5.8 s, so a warning waiting behind both expires unheard. 12-08 and 12-09 recorded this margin for the shorter damage check-fire (2.1 s), where the warning still just fits. The queue test uses the damage check-fire for its three-call case. The expiry is the designed rule, but a player could miss a warning; listen for it.

## Pending human checks

All pending. None was done.

### Listening, in the packaged game

- [ ] Each single, combined, abort, wrong-target, check-fire and correction call: tone, intelligibility, level against other JTAC lines.
- [ ] Wrong-ordnance call, including the rising-comma form `jtac.why_ordnance_mid` inside a combined call.
- [ ] The eight restriction clips; the eighteen wrong-target clips, above all "one thousand five hundred"; "From hits," inside a report; "Check fire! Friendlies ..."; the check-fire as the mission fails on a friendly destroyed.
- [ ] Two combined calls and one abort for rhythm and clarity.

### Flying

- [ ] Run in off limits (heading and altitude) on Rookie and Ace, including Timber Edge off heading: the warning leaves time to correct.
- [ ] Depot Ridge below 6000 ft and above 15000 ft: one warning each inside 3000 m, none once corrected.
- [ ] Depot Ridge: leave east after a drop, one "Restricted area."; come from the east and leave west, none.
- [ ] Open Field with Mavericks and Mk-82s, bomb a tank: "Wrong ordnance." once; then read the CAS PASSES block above COMBAT, also in a narrow window.
- [ ] Hold the pod on a parked truck then strafe it: one warning, then the stronger call, direction matching what you see.
- [ ] Lock and strafe a parked truck, then drop near the depot friendlies; compare each spoken direction with the map.
- [ ] Damage a friendly while a report is being read: check-fire cuts in and the report is read again from the start.
- [ ] Two mistakes at once, then one repeated: one sentence, then an abort.
- [ ] Repeat a mistake, drop through the abort, read the debrief row.
- [ ] Miss deliberately, apply the spoken correction next pass, check it leads to the target.
- [ ] A near-miss check-fire followed by an abort and a second mistake: note whether a lost warning matters.
- [ ] A clean, a sloppy and a failed sortie on each mission: is the grade fair, do the pars feel fair, can the three parts be reconciled with the passes listed?

### Display, data and positions

- [ ] Requested weapons on all four cards match the remarks as delivered; "Requested: ..." wording reads well.
- [ ] Timber Edge's second request first appears on the kneeboard with the re-task: early enough?
- [ ] Both neutral trucks visible on each task, not hidden by trees at Timber Edge, and told apart from targets by position.
- [ ] VIEW on the first and last pass of a long sortie; the debrief block at the smallest window; the grade lines; the "(2 vehicles)" wording.
- [ ] Existing saved best times and career totals unchanged after this build.
- [ ] Fly a CAS mission twice and read the best line.
- [ ] Press Continue Flying, leave: exactly one logbook sortie added.

### Prohibitions flagged unverified

The sortie tests add evidence for JTAC-14 and CAS-06 on the sorties they fly. All still need review.

- [ ] JTAC-09: no accusation over a listed threat, wreck, briefed target, or truck a correct attack could reach.
- [ ] JTAC-10: no limit called or scored that the card and map do not show.
- [ ] JTAC-11: no score on a requested weapon the remarks did not show before the attack.
- [ ] JTAC-13: no estimated or invented correction presented as measured.
- [ ] JTAC-14: no abort or check-fire blocks, delays or cancels a release.
- [ ] CAS-06: no grade lowered for attacking a listed air defence, or for anything the debrief does not list.
- [ ] D-16: existing best times are not erased, rewritten or relabelled.

## Flagged assumptions

### Tuning, untried in the cockpit

- Lock hold, danger-close distances, run-in shape and margins (Regular, Veteran), score weights, grade limits, pars.
- Sector 30 degrees either side out to 1500 m, from the development tasking; no difficulty margin and no early warning.
- Footprint 10 m for gun rounds and air-to-air missiles.

### Weapons and attribution

- "Gun or bomb" (D-21) means gun or any bomb, cluster and guided included.
- A release aimed at nothing that lands in the briefed target area counts as on a briefed target, even after its vehicles are dead.
- A guided bomb without a pod lock (JDAM on the 9-line point included) has no aim and is judged by damage and impact.
- Taking off with no requested weapon draws a call on any pass at the target.
- Threat use exempts heading, altitude, ordnance, sector and after-abort, not only the D-02 "no penalty".
- "Belongs to a listed threat" means spent on a defence, or on or within the weapon's footprint of one, or pointed at one.
- A release with no aim more than 20 degrees off the target bearing is not judged for restrictions, unless it damaged a briefed target (fixed in 12-07).
- `unresolvedReleaseIds` holds the open and outstanding gun bursts; `openReleaseId` names the open one.

### Calls and timing

- An early warning the pilot corrects does not count toward escalation or use up the run's one mistake call.
- A mistake already warned of in the run does not open the one-second window; a kind confirmed after the run's call is not warned of later in that run.
- A run-in warning can fire on the release tick or follow a release on the same approach; after a pass closes, a jet still running in is warned again.
- A threat attacked by Maverick seeker or eye (no pod lock) can still draw a run-in warning.
- A combined sentence held for an unresolved release is grouped by original event times; abort grace starts at the abort's `onStart`. Confirm the timing feels right.
- A gun burst started inside the grace and held past it is not counted. Any release not spent on a threat counts, air-to-air missiles and WP marks included.
- A run ends when its pass closes, or with nothing released once past 3 km; turning back inside that stays the same run.
- An abort first heard after its pass is filed has no release to count against; a new run is not charged with an old abort.
- A later run's release ends the watch on the earlier one, even if it proves to be on a threat.
- A waiting call expires after 5 s (see Contract surprise); a lock warning behind check-fire and abort can expire; two-reason aborts behind a check-fire expire a further call.
- `reachableCalls` includes below minimum with above maximum, which one second of flight cannot produce.

### Wrong target, danger close and corrections

- With a Maverick selected and pod off, three seconds nose-on a truck is a lock; a radar ground lock counts after its track fades until cleared or moved.
- Before the run-in, releasing and relocking a truck warns again.
- A hit on a friendly is covered by check-fire, not wrong-target; a lock on one draws the warning.
- Exactly at the danger-close limit is no call; air-to-air missiles have no limit.
- "Together" for friendly and parked truck is one release or one run within one second.
- A near miss just before damage gives both check-fires; a separate near miss over a second after damage is still called.
- Only a release with a pass is judged for danger close; gun near misses are judged from one round per tick.
- Check-fire gives the friendlies' direction from the target as line 8.
- The correction target is the one nearest the median impact; WP rocket impacts count with the pass.

### Debrief, grade and records

- A release after a tasking's final report belongs to no pass: it is not in "Weapons used", draws no near-miss check-fire, and a friendly it kills grades F without showing in collateral.
- A release unjudged at verdict or filing is charged to ordnance unless aimed at a threat.
- A Timber Edge failure on the first tasking scores ordnance against both pars.
- A sector crossing made while a release is unresolved is not yet in a debrief built then.
- An aborted or ejected sortie is F. A win can grade F and is saved as best until beaten.
- A tasking is named only when two were activated.
- A neutral truck still counts as a kill in the general "Ground kills" line and Track 1 kill feedback.
- A time-only CAS best is kept but not shown; the first graded win says "First grade"; showing the same debrief again reads "This run X Personal best X".
- The next logbook or `casBests` write drops corrupt entries and fields.

## Deferred Issues

Both in `deferred-items.md`: the `LethalHits` failure and the `formatTime` "6:60.0" rounding in `PersonalBest.ts`.

## Known Stubs

None.

## User Setup Required

None.

## Next Phase Readiness

Phase 12 has all 17 plans run. The phase is not marked complete: the phase-end gates and the checks above are pending.

## Self-Check: PASSED

The six task commits are ancestors of HEAD, the three planned files, the unpacked build and the installer exist, and all eight acceptance titles pass (CasSortie and CasRadio: 69 passed).
