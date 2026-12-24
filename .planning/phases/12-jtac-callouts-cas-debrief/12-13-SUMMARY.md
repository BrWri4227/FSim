---
phase: 12-jtac-callouts-cas-debrief
plan: "13"
subsystem: cas-mission
tags: [jtac, cas, damage-report, correction, attack-assessor, radio-voice, tts, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: release identity and settlement (12-04), mergeDetonations (12-12), directionAndDistance and the distance clips (12-11)
  - phase: 11-cas-missions
    provides: CasBda's one damage report per pass and its wreck reference
provides:
  - "CORRECTION_MIN_M, CORRECTION_MAX_M and hitsCorrection in mission/cas/attackRules.ts"
  - "AttackAssessor.correctionFor(passId) and CasBdaDeps.correctionFor"
  - "fromHitsSentence in mission/cas/JtacCalls.ts and the clip jtac.from_hits"
affects: [12-14, 12-17, 13]

estimate:
  tokens: 34000
  tasks: 3
actuals:
  tokens: 10600
  tasks: 3
  commits: 5
plan_head_before: 1fb86273f4275c0486976f5082e2e60dcffd53ca
plan_head_after: 8aaded42907192b1cc4a7854d9a9934639c49a61
commits: 5

tech-stack:
  added: []
  patterns:
    - "The damage report asks the assessor one question while it is composed; the assessor has already settled that tick"

key-files:
  created:
    - src/renderer/mission/cas/CasCorrection.test.ts
    - src/renderer/public/sounds/radio/jtac.from_hits.wav
  modified:
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/CasBda.ts
    - src/renderer/mission/cas/CasCalls.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/FlightSession.ts
    - tools/tts/cas11.json
    - src/renderer/audio/radioManifest.json

key-decisions:
  - "hitsCorrection returns the two ends; the assessor words them with directionAndDistance, so attackRules does not import JtacCalls"
  - "A release spent on a defence gives no impacts, strays of its gun burst included; a burst mostly elsewhere loses only the rounds that went into the defence"
  - "Air-to-air missiles give no impacts to a correction"
  - "No correction on the text-only count after a lost pilot or a failed mission"

requirements-completed: []

coverage:
  - id: D1
    description: "A pass that destroyed no briefed target says where to move the next weapon, inside its one damage report"
    requirement: JTAC-13
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasBda.test.ts#from hits points from the impacts to the target and not back"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasBda.test.ts#a bomb that fuzes on a vehicle still gives a correction"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasBda.test.ts#a cluster pass corrects from the pattern centre"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasBda.test.ts#a gun pass that hits only terrain still gives a correction"
        status: pass
    human_judgment: true
    rationale: "Weapons are dropped from a placed jet; nobody has applied a spoken correction on a second pass"
  - id: D2
    description: "One reference a report, none where it cannot be measured, and the same words on replay"
    requirement: JTAC-13
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasCorrection.test.ts#a pass with a kill keeps the wreck reference and adds no second one"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasCorrection.test.ts#no correction under fifty metres, for a threat pass or without impacts"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasCorrection.test.ts#interrupted reports replay the identical correction once"
        status: pass
    human_judgment: true
    rationale: "The plan's prohibition (no estimated correction presented as measured) is for review by hand at phase end"
  - id: D3
    description: "The corrected report plays from committed clips at every distance to 9,900 m"
    requirement: JTAC-13
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#every reachable JTAC call has clips that say its text"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasCorrection.test.ts#is heard from the bundled clips, saying what was filed"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the new clip"

duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 13: Correction From Hits Summary

**A miss now reads "No effect. From hits, north one hundred. Two tanks remaining", measured from the pass's own impacts and voiced offline.**

## Performance

- **Duration:** about 12 min from the first commit (02:34Z) to the full gate (02:46Z); reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Commits:** 5

## Accomplishments

- The correction runs from the median north and median east of the pass's merged impacts to the nearest standing briefed target, to 100 m (50 m under 75 m).
- It is said only on a pass that destroyed no briefed target, between the effect and the count, and replaces the wreck reference. "Damage only" and "No targets destroyed" reports carry it too.
- None under 50 m or over 9,900 m, without an impact or a standing target, or for a release spent on a listed defence.
- One new clip. No existing WAV changed or was deleted; the manifest diff is one entry.
- `FlightSession.ts` changes by one line.

## For later plans

- The correction is not stored on its own: it is part of `CasReport.call.text` and `clips`, and replays with them.
- `reportSentences` takes an optional fourth argument, the correction sentence. `reachableCalls` now also returns 100 corrected damage reports.
- The parked neutral trucks are on the RED team, so a pass that hits only one reads "No targets destroyed", not "No effect".

## Task Commits

| Task | Commits |
|------|---------|
| 1 Miss and receive a correction (tracer) | `93eb2d3` (test, RED), `f6b2341` (feat) |
| 2 One reference at the boundaries | `ab750c2` (test) |
| 3 Hear it offline | `d1015c1` (test, RED), `8aaded4` (feat) |

Tracer gate: the Task 1 verify command passed after the Task 1 code (2 files, 132 passed) before Task 2.

## TDD evidence

- Task 1: `RED_EVIDENCE_OK` on "a gun pass that hits only terrain still gives a correction" (report without "From hits"). All four acceptance titles failed before the feature.
- Task 2: no new behaviour, so no RED. Its tests passed on first run or after their own setup was corrected (rocket aim, a missing handle). The kill guard, the spent-on-threat filter, the per-round threat filter, the air-to-air filter and the 50 m floor were each removed in turn and a test failed each time.
- Task 3: `RED_EVIDENCE_OK` on "every reachable JTAC call has clips that say its text". The radio, replay and six "reports a pass that hits nothing" tests also failed for the missing clip.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- CasBda AttackAssessor` (after `f6b2341`) | 2 files, 132 passed |
| `npm run test -- CasCorrection CasBda CasOutcome` (before `ab750c2`) | 3 files, 95 passed |
| `npm run test -- CasCorrection CasBda AttackAssessor JtacCalls CasRadio CasStarts` (before `8aaded4`) | 6 files, 243 passed |
| `grep -Fc "jtac.from_hits" src/renderer/audio/radioManifest.json` | 2 |
| `ci.sh` at `8aaded4`: typecheck, lint, build | exit 0 |
| `ci.sh` at `8aaded4`: `vitest run` | 185 of 186 files; 2539 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07).

## Use of the Codex draft

Taken: the limits, the median, and the shape of the `CasBda.close` change. Its two choices checked against the plan and context hold: the correction is the second sentence, between the effect and the count (D-10), and it is left out whenever a briefed target was destroyed. Changed: the draft's clip ids are replaced by 12-11's distance clips; `directionAndDistance` stays in `JtacCalls.ts`; a gun burst spent on a defence now gives nothing (the draft kept its strays). All tests are new, and `jtac.from_hits` was generated here.

## Deviations from Plan

**1. [Rule 2] Air-to-air missiles are left out of the correction.** An air burst is not a miss on the ground target, and advice from it would not be measured from an attack on it (the plan's prohibition).

**2. Changed expectations in landed tests.** "says No effect ... for a burst into open ground" (`CasBda.test.ts`) and the first report of "the Open Field final report" (`CasRadio.test.ts`) now include "From hits, north east one thousand two hundred". The list in `JtacCalls.test.ts` grew from 166 to 266 calls.

**3. Files outside `files_modified`:** `CasCalls.ts` (the report takes the correction), `JtacCalls.test.ts`, `CasRadio.test.ts`, `tools/tts/README.md`.

## Flagged assumptions

- "Belongs to a listed threat" follows the assessor's existing attribution: a release spent on a defence, or a place on or within the weapon's footprint of one. That includes an unguided release whose flight path pointed at a defence. An unguided miss of a defence by more than the footprint, not pointed at it, is corrected toward the briefed target.
- A WP marking rocket's impact counts with the rest of its pass.
- The target is the one nearest the median of the impacts, which may not be the one the pilot meant.

## Pending manual checks

- [ ] Miss deliberately, apply the spoken correction on the next pass and check that it leads to the target.
- [ ] Listen to "From hits," inside a report.
- [ ] JTAC-13 prohibition (flagged unverified, no wired check): no estimated or invented correction presented as measured. In the code every place comes from a HIT or IMPACT event of a judged release.

## Known Stubs

None.

## Threat model

T-12-07 mitigated: only the local shooter's effects are buffered, only judged releases of the closed pass are used, non-finite places are dropped, and the direction is tested with unequal offsets. T-12-SC: nothing installed; the voice tool used the pinned environment. No new trust-boundary surface.

## Next Phase Readiness

12-14 can start. JTAC-13 stays pending because 12-17 also lists it.

## Self-Check: PASSED

The two created files exist, the five commits are ancestors of HEAD, and the eight acceptance titles of the three tasks were among the 209 passing tests of the Task 3 verify command at `8aaded4`. The one failure of the full run is the known `LethalHits` test.
