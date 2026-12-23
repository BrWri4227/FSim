---
phase: 12-jtac-callouts-cas-debrief
plan: "08"
subsystem: cas-mission
tags: [jtac, cas, radio-voice, priority-queue, check-fire, escalation, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor and release settlement (12-04), Run and run-in warnings (12-06), mid and end reason clips (12-05, 12-07), contract rows C5, C11 and C14 (12-01)
provides:
  - "RadioPriority routine, urgent, abort, checkfire and radioRank in audio/RadioVoice.ts"
  - "JtacCallPolicy, deviationRequest(kinds, jtac, abort) and ABORT in mission/cas/JtacCalls.ts"
  - "COMBINE_WINDOW_SEC and JTAC_CALL_MAX_AGE_SEC in mission/cas/attackRules.ts"
  - "bundledRadio in src/test/radioAudio.ts: the real radio on a clock the test drives"
affects: [12-09, 12-11, 12-12, 12-14, 12-17, 13]

actuals:
  tokens: 11496
  tasks: 3
  commits: 5
plan_head_before: 26e21d7c09415216c05aaa4453434814411e8841
plan_head_after: 20755d4b633c9d891cdab34a30e30efd302cba62
commits: 5

tech-stack:
  added: []
  patterns:
    - "AttackAssessor says what is confirmed; JtacCallPolicy says what is spoken and when"
    - "A radio call cuts off only a lower rank; independent JTAC calls carry no key"

key-files:
  created:
    - src/test/radioAudio.ts
  modified:
    - src/renderer/audio/RadioVoice.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/CasBda.ts

key-decisions:
  - "A mistake already warned about in the run is not spoken and does not anchor the combine window"
  - "Check-fire has its own rank above abort; a call overtaken while loading returns to the head of its own rank"
  - "A restricted-area mistake with nothing else to combine is now said when its one-second window closes, not on the crossing tick"
  - "An abort is text only until 12-09 voices jtac.abort"

requirements-completed: []

coverage:
  - id: D1
    description: "Check-fire cuts off anything on the air, and a damage report it cuts off is spoken again in full and still holds the debrief"
    requirement: JTAC-14
    verification:
      - kind: unit
        ref: "src/renderer/audio/RadioVoice.test.ts#ranks check-fire over abort over urgent over routine"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasOutcome.test.ts#a damage report cut off by check-fire is spoken again in full"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasOutcome.test.ts#a final report cut off by check-fire still holds the debrief"
        status: pass
    human_judgment: true
    rationale: "Run on a stand-in audio clock; nobody has heard a check-fire cut across another call"
  - id: D2
    description: "Mistakes within a second of the first are one sentence, the rest of the run is silent, and a repeated kind is an abort"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#off heading and below minimum within a second are one call"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a mistake exactly one second after the first joins it and one tick later does not"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#the second run with the same mistake is an abort"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#threat settlement cannot anchor a window or escalate the first real mistake"
        status: pass
    human_judgment: true
    rationale: "Releases are scripted from a placed jet; whether the calls arrive at a useful moment when flown is for the user"
  - id: D3
    description: "Every still-valid independent JTAC call starts once on the real queue, and nothing lower replaces an unheard abort"
    requirement: JTAC-14
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#a warning and different mistake both start behind check-fire"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#a queued or loading abort survives a later urgent call"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#a loading warning survives check-fire and a different queued mistake"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 08: Radio Ranks, Combined Calls and Aborts Summary

**Check-fire now outranks everything on the radio, a run's mistakes within one second are spoken as one sentence, and a kind repeated on a later run is called as an abort.**

## Performance

- **Duration:** about 12 min from 21:53:32Z to 22:04:13Z; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Files:** 11

## Accomplishments

- Radio ranks: routine 0, urgent 1, abort 2, check-fire 3. Wingman, AWACS and report calls keep their priorities. The Phase 8 radio tests are unchanged apart from two import lines.
- The damaged-friendly check-fire goes out at `checkfire` (D-14).
- One mistake call per run, ordered heading, minimum, maximum, sector, ordnance. It waits for the window to close and for every release from inside it to be judged.
- A kind that was a mistake on an earlier run is led by "Abort, abort, abort." at rank `abort`, for a warning as well. Counts last the sortie, through a re-task.
- A warning the pilot heeds counts for nothing.

## For later plans

- **12-09 (abort clip):** add `ABORT` (exported from `JtacCalls.ts`, id `jtac.abort`, spoken "Abort, abort, abort.") to `JTAC_CALL_PARTS` and `cas11.json`. Add the abort forms and combinations to `reachableCalls`; it still lists the five single forms. All 31 non-abort combinations are already checked against their clips in `JtacCalls.test.ts`.
- **12-09 (released after abort):** every call goes through the policy's `say(request, heard)`, which `AttackAssessor.transmit` carries out. `request.priority === 'abort'` marks an abort, both from `warn` and from `speak`, but `say` does not receive the run; add it there.
- **12-09:** adding `RELEASED_AFTER_ABORT` to `DeviationKind` will fail to compile in `REASONS` (`JtacCalls.ts`). It has no spoken reason, so narrow that record's key type.
- **12-11:** the wrong-target reason comes after ordnance (`order` in `REASONS`).
- `AttackAssessor` no longer keeps `told` on `Run`; `JtacCallPolicy` does, keyed by the run object.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Check-fire through everything (tracer) | `f385759` (test, RED), `64bb51a` (feat) |
| 2 Combine and escalate | `591694e` (test, RED), `f99c845` (feat) |
| 3 Independent calls on the real queue | `20755d4` (test) |

Tracer gate: the Task 1 verify command passed again after `64bb51a` (146 tests) before Task 2.

## TDD evidence

- **Task 1:** `RED_EVIDENCE_OK` on "starts at once over an AWACS missile call, which stays cut off": only the AWACS call was presented. A first record was rejected (`invalid_record`) over a multi-line array diff; the assertion now compares one string. The two report-replay tests are regression coverage: the replay loop had already landed (C11).
- **Task 2:** `RED_EVIDENCE_OK` on "off heading and below minimum within a second are one call": two or more separate calls were made.
- **Task 3:** passed on first run, so it is regression coverage and no producer changed. The three titled tests were shown able to fail: with a shared key on the requests all three failed, and with the loading requeue reversed the loading-warning test failed. Both changes were then undone.
- Test setups corrected in the Task 2 `feat` commit: the combined fixture selects the bomb before any run-in (cycling weapons moves the jet and made stray warnings), and the early-warning test banks for one tick so the release is not itself warned.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- RadioVoice CasBda CasOutcome BriefSequencer` (at `64bb51a`) | 4 files, 146 passed |
| `npm run test -- JtacCalls AttackAssessor CasRetask` (before `f99c845`) | 3 files, 83 passed |
| `npm run test -- RadioVoice JtacCalls AttackAssessor` (before `20755d4`) | 3 files, 104 passed |
| `ci.sh` at `20755d4`: typecheck, lint, build | exit 0 |
| `ci.sh` at `20755d4`: `vitest run` | 184 of 185 files; 2444 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION`, Track 1 file or `FlightSession.ts` changed. Nothing on the release path changed (JTAC-07).

## Deviations from Plan

**1. [Rule 3] Check-fire priority expectations.** `CasContracts.test.ts` (row C5) and `CasOutcome.test.ts` expected `urgent`; they now expect `checkfire` (D-14) and their titles no longer say "urgent".

**2. [Rule 3] `src/test/radioAudio.ts`.** The clocked radio stand-in moved out of `JtacCalls.test.ts` so `CasOutcome.test.ts` can use it. Outside `files_modified`, as is `CasContracts.test.ts`.

**3. Listed but not changed:** `CasBda.test.ts`. The check-fire and replay tests went into `CasOutcome.test.ts`, on a real sortie.

`ATTACK_CALL_MAX_AGE_SEC` became `JTAC_CALL_MAX_AGE_SEC` in `attackRules.ts`, as the plan names it.

## Flagged assumptions and pending manual checks

- [ ] Damage a friendly while a report is being read: check-fire cuts in, and the report is read again from the start.
- [ ] Make two mistakes at once, then repeat one on the next pass: one sentence, then an abort (text only until 12-09).
- [ ] JTAC-14 prohibition (flagged unverified, no wired check): no abort or check-fire blocks, delays or cancels a release. Review by hand at phase end.
- Read as meant: a mistake the run has already warned of does not start the one-second window.
- A kind confirmed after the run's call is not warned of later in that run, although it was never spoken.
- A run-in warning can still fire on the release tick itself, if the jet was already running in; that release is then recorded with spoken false.
- A JTAC call may wait 5 s. Behind check-fire (2.1 s) and a text-only abort (3 s) a further warning expires unheard. A voiced abort in 12-09 may leave the same margin.

## Known Stubs

None. `jtac.abort` has no clip yet, so an abort uses the radio's text fallback; 12-09 voices it.

## Threat model

T-12-04 mitigated: the 16-call bound stays, the lowest rank is dropped first, a run makes one mistake call, and the report's replay has its existing finite fallback. T-12-15 mitigated: no independent call has a key, tested through the pending and loading queues. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-09 can start. JTAC-14 stays pending because 12-09 also lists it.

## Self-Check: PASSED

The five task commits are ancestors of HEAD, `src/test/radioAudio.ts` exists, and every acceptance title of the three tasks was among the passing tests. The one remaining suite failure is the known `LethalHits` test.
