---
phase: 12-jtac-callouts-cas-debrief
plan: "12"
subsystem: cas-mission
tags: [jtac, cas, check-fire, danger-close, friendlies, radio-voice, tts, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor (12-04), check-fire rank (12-08), wrong-target call with directionAndDistance and distance clips (12-11), contract rows C2 and C5 (12-01)
  - phase: 11-cas-missions
    provides: CasBda's damaged-friendly check-fire, the fratricide verdict
provides:
  - "DANGER_CLOSE_M, dangerCloseLimitM and mergeDetonations (with Detonation) in mission/cas/attackRules.ts"
  - "checkFireCall in mission/cas/JtacCalls.ts and the clip jtac.checkfire_friendlies"
  - "DeviationKind DANGER_CLOSE and FRIENDLY_DAMAGED, with their debrief labels"
  - "Check-fire for a friendly destroyed, kept on the air through the failure verdict (CasBda.lose(true))"
affects: [12-13, 12-14, 12-15, 12-17, 13]

estimate:
  tokens: 38000
  tasks: 3
actuals:
  tokens: 11944
  tasks: 3
  commits: 6
plan_head_before: 0f7096d34e3aef9ea4de2df772e6ba762335e917
plan_head_after: 5acec892c4c140697bf98b4d81058bbf87cfc098
commits: 6

tech-stack:
  added: []
  patterns:
    - "A safety call is made in the assessor's tick, outside JtacCallPolicy, with no key and no age limit"

key-files:
  created:
    - src/renderer/public/sounds/radio/jtac.checkfire_friendlies.wav
  modified:
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/CasBda.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/ui/CasDebriefSection.ts
    - src/renderer/FlightSession.ts
    - tools/tts/cas11.json
    - src/renderer/audio/radioManifest.json

key-decisions:
  - "Exactly at the danger-close limit draws no call; no limit is set for air-to-air missiles"
  - "A friendly hit silences the wrong-target and danger-close calls of the same release, and of the same run within one second"
  - "The session tells CasBda.lose to keep the check-fire for a failure verdict, and not for a lost pilot"
  - "The near-miss direction runs from the briefed target to the friendly nearest the detonation"

requirements-completed: []

coverage:
  - id: D1
    description: "A weapon going off inside the family limit of a friendly, damaging none, gives one check-fire with direction and distance and lists Danger close"
    requirement: JTAC-09
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a bomb just inside 150 m draws check-fire with where the friendlies are from the target"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#exactly at the danger-close limit is allowed (eight weapons)"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a cluster near miss is measured from its centre and not from the unit it hit"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#danger close is called once per pass and never as an abort"
        status: pass
    human_judgment: true
    rationale: "Bombs are dropped from a placed jet; the spoken direction has not been compared with the map in the game"
  - id: D2
    description: "A damaged friendly gives one check-fire and no wrong-target call; a destroyed one gets check-fire and still fails the mission"
    requirement: JTAC-09
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a damaged friendly gives one check-fire and no wrong-target call"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasOutcome.test.ts#killing a friendly is called check-fire and still fails the mission"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasOutcome.test.ts#check-fire for a friendly destroyed is heard though the mission fails on that tick"
        status: pass
    human_judgment: true
    rationale: "The failure debrief takes the radio 2 s after the kill, and the clip is 2.12 s; only a sortie shows how that sounds"
  - id: D3
    description: "The near-miss check-fire plays from committed clips at every direction and distance"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#every reachable JTAC call has clips that say its text"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#has clips for every direction and every distance it can give"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the new clip"

duration: 11min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 12: Check-Fire for the Friendlies Summary

**A weapon going off close to the friendly vehicles now draws "Check fire! Friendlies east, seven hundred.", a damaged or destroyed one draws the damage check-fire with no wrong-target call, and both are voiced.**

## Performance

- **Duration:** about 11 min from the first commit (02:17Z) to the last checks; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Commits:** 6

## Accomplishments

- Danger-close limits, horizontal, to a standing friendly: gun and rockets 50 m, Maverick 75 m, bombs 150 m, cluster 170 m from the dispenser's centre. Exactly at the limit draws nothing.
- The near-miss call is made on the tick the weapon goes off, once a run, at check-fire rank, whatever the weapon was aimed at. The pass lists "Danger close".
- A friendly hit records "Friendly damaged". The damage check-fire now also goes out for one destroyed, and the failure verdict no longer withdraws it. The verdict is unchanged.
- `mergeDetonations` replaces the assessor's private merge; there is still only one.
- One new clip. No existing WAV changed or was deleted; the manifest diff is one entry.

## Changed expectations in landed tests

| Test in `CasOutcome.test.ts` | Was | Is | Why |
|---|---|---|---|
| "is not warned about when the same tick kills it" | no warning | renamed "killing a friendly is called check-fire and still fails the mission"; one warning | The plan says so: send the same check-fire for a killed friendly and update the assertion that expects silence |
| "withdraws the warning when a later hit kills it" | warning aborted | renamed "keeps the warning on the air when a later hit kills it" | The same requirement: the kill must not withdraw the call |
| "is not warned about for a bomb inside the zone that touches nothing" (one row of a table) | no warning | its own test, expecting the near-miss call | D-03: that bomb is a near miss |

## Task Commits

| Task | Commits |
|------|---------|
| 1 Drop near the depot friendlies (tracer) | `fa37c4f` (test, RED), `2e1d28a` (feat) |
| 2 Damage and lethal hits | `a5887f5` (test, RED), `451631c` (feat) |
| 3 Voice the call | `c788b5f` (test, RED), `5acec89` (feat) |

Tracer gate: the Task 1 verify command passed again after `2e1d28a` (4 files, 174 passed) before Task 2.

## TDD evidence

- Task 1: 14 of the new tests failed before the feature, each on a missing call. "a bomb just outside 150 m draws nothing" and "leaves a bomb that damages a friendly to the damage check-fire" passed first and are regression coverage.
- Task 2: 14 failed before the feature, on the queued wrong-target and danger-close calls, the missing deviation and the withdrawn or missing check-fire.
- Task 3: the two clip coverage tests failed, on the unlisted call and the missing clip.
- After Task 2's code, three new assertions still failed because they looked after the debrief had taken the radio. They now look at the verdict tick; the fix is in `451631c`.
- The `gsd_run check tdd-red-evidence` records were not made; the RED runs were read from Vitest output. No REFACTOR commit.

## Verification

Run on 2026-12-23 at `5acec89`.

| Step | Result |
|------|--------|
| `npm run test -- CasOutcome CasBda AttackAssessor RadioVoice` (before `451631c`) | 4 files, 213 passed |
| `npm run test -- JtacCalls CasRadio CasOutcome AttackAssessor` | 4 files, 205 passed |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 184 of 185 files; 2514 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07).

## Use of the Codex draft

Taken: the limits table, `dangerCloseLimitM`, the shape of `mergeDetonations`, the call's wording and clip id, and the callback from CasBda when the check-fire goes on air. Changed: the direction and distance clips are 12-11's, through one builder for both calls; CasBda keeps no lethal flag, since the session's verdict says whether to keep the call; a deviation carries its release's time; the wrong-target call is dropped by release and by second, not by one drain. Not taken: the correction code (12-13) and its changes to the lock warning and the call policy.

## Deviations from Plan

**1. [Rule 3] Outdated assumption.** The plan and research treat the bomb as emitting no IMPACT. Every bomb that reaches the ground emits one, a dispenser one at its centre; those are used.

**2. Clip ids.** The plan names `jtac.dist_h1` to `dist_k9` and `dist_50`. 12-11 landed `jtac.m_50` to `m_9000`, so only `jtac.checkfire_friendlies` was missing. `jtac.why_target_*` and the wrong-target clips already existed.

**3. [Rule 1] `FlightSession.ts`, two lines,** outside `files_modified`: `onCheckFire` so the debrief knows the call went out, and `lose(true)` on the failure verdict, which otherwise withdrew the check-fire on the tick it was made.

**4. [Rule 3] Other files outside `files_modified`:** `casDebrief.ts`, `CasDebriefSection.ts`, `tools/tts/README.md`.

## Flagged assumptions

- "The limit itself is allowed" is read as no call at exactly the limit.
- No danger-close limit for air-to-air missiles; the plan names none.
- "Together" for a friendly and a parked truck is the same release, or the same run within one second. Another weapon hitting a truck later than that is still called.
- A salvo whose near miss lands a moment before the round that damages gives both check-fires: the first is never held back. A separate near miss more than a second after damage is also still called.
- Only a release that has a pass is judged for danger close, so one made after the tasking's final report draws none. The damage check-fire still works there.
- The gun reports one ground impact a tick, so a gun near miss is judged from that round, not from every round.

## Observed, not changed

- The failure debrief opens 2 s after a friendly is destroyed and takes the radio. The damage check-fire is 2.12 s, so its last instant can be cut; the text stays on the comms line until then.
- The near-miss call is about 3.1 s. A call about how the attack is flown that waits behind it and an abort passes its 5 s age and is dropped.

## For later plans

- **12-13:** `mergeDetonations(effects, family)` in `attackRules.ts`, returning `Detonation { at, t, releaseId, targetId }`; `contacts(entry)` uses it. It does not drop non-finite points.
- **12-14 and 12-15:** `DANGER_CLOSE` is once a pass; `friendlyIds` holds each damaged or destroyed friendly once a pass. A pass can carry both kinds.

## Pending manual checks

- [ ] Lock and strafe a parked truck, then drop near the depot friendlies, and compare each spoken direction with the map.
- [ ] Listen to "Check fire! Friendlies ..." in play, and to the check-fire as the mission fails on a friendly destroyed.

## Known Stubs

None.

## Threat model

T-12-17 mitigated: a dispenser is measured from its centre, final friendly damage is read before a near miss is judged, and a near miss together with damage and with a lethal hit is tested. T-12-SC: nothing installed; the voice tool used the pinned environment. No new trust-boundary surface.

## Next Phase Readiness

12-13 can start. JTAC-09 and JTAC-14 stay pending because 12-17 also lists them.

## Self-Check: PASSED

The six commits are ancestors of HEAD, the new WAV exists and is the only change under the clip folder, the six acceptance titles of the three tasks are in the test files and passed, and the full run had only the known `LethalHits` failure.
