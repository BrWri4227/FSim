---
phase: 12-jtac-callouts-cas-debrief
plan: "09"
subsystem: cas-mission
tags: [jtac, cas, abort, released-after-abort, radio-voice, tts, debrief, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor and release settlement (12-04), clip steps (12-05), Run and warnings (12-06), JtacCallPolicy and abort form (12-08)
provides:
  - "RELEASED_AFTER_ABORT deviation, listed first on the debrief"
  - "ABORT_GRACE_SEC (2) in mission/cas/attackRules.ts"
  - "SpokenKind in mission/cas/casDebrief.ts: the kinds JtacCallPolicy can speak"
  - "Bundled jtac.abort clip; reachableCalls lists all 62 reason sets, plain and abort"
affects: [12-11, 12-12, 12-14, 12-15, 12-17, 13]

actuals:
  tokens: 5626
  tasks: 2
  commits: 4
plan_head_before: 1200bbe099c7be09e199513110c9ae6c12ccc196
plan_head_after: 3652783f8d99a5816032fe24a0d2b7fb2ab7c86c
commits: 4

tech-stack:
  added: []
  patterns:
    - "A debrief-only deviation goes on the pass through AttackAssessor.note and never reaches JtacCallPolicy"
    - "What the pilot heard is timed from a call's onStart, on the sim time of the latest tick"

key-files:
  created:
    - src/renderer/public/sounds/radio/jtac.abort.wav
  modified:
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/ui/CasDebriefSection.ts
    - tools/tts/cas11.json
    - src/renderer/audio/radioManifest.json

key-decisions:
  - "The abort start is the sim time of the latest tick when the call's onStart runs, so FlightSession is unchanged"
  - "JtacCallPolicy hands the run to say; the assessor keeps the first heard abort of each run"
  - "Released after abort is not spoken and does not count towards escalation"
  - "A release spent on a listed threat is exempt; a WP mark is not"

requirements-completed: []

coverage:
  - id: D1
    description: "A release two seconds or more after a heard abort is listed once a pass as Released after abort, first on the debrief"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a release two seconds after the abort is heard is listed once"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#lists released after abort first, ahead of the mistake that drew the abort"
        status: pass
    human_judgment: true
    rationale: "Releases are scripted from a placed jet, and nobody has looked at the row in the game window"
  - id: D2
    description: "A salvo already leaving, an abort never heard and a threat strike cost nothing; a text-only abort counts"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a salvo already leaving is not released after abort"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#an abort nobody heard counts for nothing"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a delayed threat strike after abort is exempt"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a text-only abort counts as heard"
        status: pass
    human_judgment: false
  - id: D3
    description: "Bomb, rocket and gun leave on the same ticks with an abort on the air as with no JTAC judge"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#an abort on the air does not hold back bomb, rocket or gun"
        status: pass
    human_judgment: false
  - id: D4
    description: "Every combined and abort call plays from clips that say its comms line, and six mistakes over two runs make two sentences"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#every reachable JTAC call has clips that say its text"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#six confirmed mistakes make two sentences and retain all six deviations"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the abort clip or to a combined call"

duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 09: Released After Abort and Voiced Abort Summary

**A release made two seconds or more after a heard abort now shows on the debrief as "Released after abort", listed first, and the abort is spoken from a bundled clip.**

## Performance

- **Duration:** about 12 min from 22:09:07Z to 22:21Z; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 2 of 2
- **Files:** 12

## Accomplishments

- The grace runs from the abort's `onStart`, so time spent queued does not count. The comparison uses the release time, however late the weapon settles.
- An abort from an early warning and an abort from a mistake call both start the grace, whatever reason they give.
- `jtac.abort` (1.624 s) generated. All 118 earlier WAVs are byte-identical and the manifest gained one entry.
- `reachableCalls` returns the 31 reason sets, plain and as an abort. Each is checked against the manifest and played on a real `RadioVoice` for every CAS task.
- Nothing in input, stores or release code changed (JTAC-07).

## For later plans

- **12-11:** add `WRONG_TARGET` to `SpokenKind` in `casDebrief.ts`; `REASONS` then fails to compile until it has parts. `reachableCalls` takes every subset of `REASONS`, so wrong-target wording with a direction needs its own forms there.
- **12-12, 12-14:** a debrief-only kind goes into `DeviationKind` but not `SpokenKind`, and is recorded with `AttackAssessor.note`.
- **12-15:** `RELEASED_AFTER_ABORT` is at most one per pass, beside whatever limits that release broke. Its `t` is the first late release.
- `JtacCallPolicy`'s `say` callback is now `(request, heard, run)`.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Ignore an abort, find it in the debrief (tracer) | `863765d` (test, RED), `2d48465` (feat) |
| 2 Combined and escalated reasons offline | `89f595e` (test, RED), `3652783` (feat) |

Tracer gate: the Task 1 verify command passed again after `2d48465` (108 tests) before Task 2.

## TDD evidence

- **Task 1:** `RED_EVIDENCE_OK` on "a release two seconds after the abort is heard is listed once": pass 2 listed only the heading mistake.
- **Task 2:** `RED_EVIDENCE_OK` on "every reachable JTAC call has clips that say its text": the manifest had no `jtac.abort`. The RED commit includes the `reachableCalls` extension.
- Passed before the feature, so regression coverage: the salvo, unheard-abort, release-tick and threat tests. The first, second and fourth were shown able to fail by removing the grace, timing the abort from submission, and judging it before the threat exemption; the code was then restored. The release-tick test was not mutated.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- AttackAssessor JtacCalls CasDebriefSection CasRadio` (at `2d48465`) | 4 files, 108 passed |
| `npm run test -- JtacCalls RadioVoice CasRadio AttackAssessor` (before `3652783`) | 4 files, 144 passed |
| `sha256sum -c` over the 118 earlier WAVs after generating | all OK; no file deleted |
| `ci.sh` at `3652783`: typecheck, lint, build | exit 0 |
| `ci.sh` at `3652783`: `vitest run` | 184 of 185 files; 2454 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION`, Track 1 file or `FlightSession.ts` changed.

## Deviations from Plan

**1. [Rule 3] Files outside `files_modified`:** `casDebrief.ts` (the new kind and `SpokenKind`), `JtacCalls.test.ts` in Task 1 (narrowed types), `AttackAssessor.test.ts` in Task 2 (the six-mistake test, which needs a real sortie) and `tools/tts/README.md`.

**2. [Rule 1] Stale wording in `tools/tts/README.md`:** check-fire was still listed as `urgent`; it is `checkfire` since 12-08.

## Flagged assumptions and pending manual checks

- [ ] At phase end, listen to two combined calls and one abort for rhythm and clarity.
- [ ] Repeat a mistake, drop through the abort, and read the debrief row.
- [ ] JTAC-14 prohibition (flagged unverified): no abort or check-fire blocks, delays or cancels a release. The release-tick test covers an abort only; check-fire is for review at phase end.
- A gun burst started inside the grace and held past it is not counted: a burst is one release, timed at its start.
- Any release not spent on a threat counts, an air-to-air missile or a WP mark included.
- A run ends when its pass closes, or with nothing released once the jet opens past 3 km. A pilot who turns back inside that after an abort is still in the same run.
- An abort first heard after its pass is filed has no release left to count against.
- A release on a new run is not charged with an abort spoken about an earlier one.
- Radio margin: check-fire (2.1 s) then an abort with one reason (about 2.7 s) leaves about 0.2 s of a further call's 5 s. An abort with two reasons behind a check-fire lets that further call expire unheard.
- `reachableCalls` includes below minimum with above maximum, which one second of flight cannot produce.

## Known Stubs

None.

## Threat model

T-12-16 mitigated: the start is recorded only from `onStart` of the same run, the release time is compared after settlement, and expired, never-started and threat cases are tested. T-12-SC: nothing installed. The voice tool used the pinned environment, and both model files matched the hashes in `catalog.json`. No new trust-boundary surface.

## Next Phase Readiness

12-10 can start. JTAC-14 and CAS-05 stay pending because later plans list them.

## Self-Check: PASSED

The four task commits are ancestors of HEAD, `jtac.abort.wav` exists and is in the manifest, the five acceptance titles of Task 1 and both of Task 2 were among the passing tests at `3652783`, and no file under the clip folder was deleted. The one remaining suite failure is the known `LethalHits` test.
