---
phase: 12-jtac-callouts-cas-debrief
plan: "05"
subsystem: cas-mission
tags: [jtac, cas, radio-voice, tts, wrong-ordnance, tick-order, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor, wrongOrdnanceRequest and its text fallback (12-04), contracts C12 to C15 (12-01)
  - phase: 08-jtac-9-line-brief-radio-voice
    provides: RadioVoice, the offline clip generator
provides:
  - "Bundled jtac.why_ordnance_mid and jtac.why_ordnance_end clips"
  - "reachableCalls(jtac) and JTAC_CALL_PARTS in mission/cas/JtacCalls.ts, with a clip and wording check"
  - "Session tests: one comms line per call, and the attack judged before its pass report closes"
affects: [12-07, 12-08, 12-09, 12-11, 12-12, 12-13, 12-17]

actuals:
  tokens: 3287
  tasks: 2
  commits: 3
plan_head_before: b6c0e207df8c553022bdd5c39f803e8151cebee3
plan_head_after: 941ec716ddc0c0ecf5b2a96fe57bc6a7d9b0fc40
commits: 3

tech-stack:
  added: []
  patterns:
    - "A new JTAC call is a CallPart in JTAC_CALL_PARTS, the same line in cas11.json and an entry in reachableCalls"

key-files:
  created:
    - src/renderer/mission/cas/JtacCalls.test.ts
    - src/renderer/public/sounds/radio/jtac.why_ordnance_mid.wav
    - src/renderer/public/sounds/radio/jtac.why_ordnance_end.wav
  modified:
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/CasRadio.test.ts
    - src/renderer/FlightSession.tickOrder.test.ts
    - src/renderer/audio/radioManifest.json
    - tools/tts/cas11.json
    - tools/tts/README.md

key-decisions:
  - "The JTAC attack parts are listed in JTAC_CALL_PARTS beside CAS_CALL_PARTS, and the cas11.json check covers both"
  - "The mid-sentence reason is lower case ('wrong ordnance'); whatever composes a combined call capitalises the first word"
  - "FlightSession.ts is unchanged: the 12-04 comms binding already met the one-line and tick-order rules"

requirements-completed: []

coverage:
  - id: D1
    description: "The wrong-ordnance call plays from a bundled clip whose words match the comms text"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#every reachable JTAC call has clips that say its text"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#plays the bundled clip with one matching comms line"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the two clips; the tests read the manifest wording and the WAV durations only"
  - id: D2
    description: "The pilot gets exactly one comms line per call, with a missing clip or a pause, and none after leaving the sortie"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#a missing clip shows exactly one matching comms line"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#a paused game holds the call and shows it once on resume"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#leaving the sortie withdraws a call still waiting"
        status: pass
    human_judgment: false
  - id: D3
    description: "A release resolved on the tick its pass closes is judged before the damage report files the pass"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/FlightSession.tickOrder.test.ts#judges the attack before the pass report closes"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 05: Voiced Wrong-Ordnance Call Summary

**"Axe 21: Wrong ordnance." now plays from a clip bundled with the game, with one matching comms line, and a session test holds the attack judgement ahead of the pass report.**

## Performance

- **Duration:** about 6 min from 21:07:19Z to 21:12:27Z; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 2 of 2
- **Files:** 9

## Accomplishments

- Two clips generated: `jtac.why_ordnance_end` (1.148 s), used by the call, and `jtac.why_ordnance_mid` (1.101 s), which has no caller until combined calls (12-08).
- `reachableCalls(jtac)` returns every call `JtacCalls.ts` can make. The coverage test checks each against the manifest, compares wording and plays it on a real `RadioVoice`, for every CAS task.
- The 12-04 presentation binding was checked through the production session: one line with audio, with a missing clip, after a pause; nothing after `dispose`; no caption over the gunsight.
- Remarks are card-only (C15), so nothing in them was voiced.

## Adding a clip (steps that worked, for 12-07, 12-09, 12-10, 12-12, 12-13)

1. In `src/renderer/mission/cas/JtacCalls.ts`, add a `CallPart` (`clipId`, `phrase`, `spoken`), list it in `JTAC_CALL_PARTS`, and add any new call to `reachableCalls`.
2. In `tools/tts/cas11.json`, add `{"id": ..., "speaker": "jtac", "phrase": ..., "spoken": ...}` with the same three values. `CasRadio.test.ts` requires this file to equal `CAS_CALL_PARTS`, `JTAC_CALL_PARTS` and the brief lines exactly, so an entry with no part fails.
3. From the worktree root: `tools/tts/.venv/Scripts/python.exe -I tools/tts/generate.py`. It took 1 min 47 s for 110 clips (give the shell a timeout above 2 min). No install or download was needed.
4. `git status --short -- src/renderer/public/sounds/radio` must show only new files. Here all 108 earlier WAVs were byte-identical (checked with `sha256sum -c`), and the manifest diff was the two new entries.
5. `npm run test -- JtacCalls RadioVoice CasRadio`, then commit the WAVs, `radioManifest.json`, `cas11.json` and the source together.

Wording to know before composing calls (12-08): the `_end` phrase carries its full stop ("Wrong ordnance."), and `jtacCall` joins sentences with ". ", so join mid and end parts into one sentence rather than passing several. The mid phrase is lower case, so capitalise the first word of a combined line.

For session tests on the real radio, pass `voice` to `createAttackRun`; `s.radio` and `s.heard()` then stay empty.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Play the settled call offline (tracer) | `56099c4` (test, RED), `9ff9011` (feat) |
| 2 One line and report order | `941ec71` (test) |

Tracer gate: the Task 1 verify command passed again after `9ff9011` (63 tests) before Task 2.

## TDD evidence

- **RED (Task 1):** "every reachable JTAC call has clips that say its text" failed on `expected 'missing' to be 'jtac.why_ordnance_end'`; `RED_EVIDENCE_OK`. Semantic assessment: the target ran and failed because the clip was not generated yet. The first record was rejected (`invalid_record`) because Vitest printed an array diff over several lines, so the assertion now compares one string. The RED commit includes `reachableCalls` so the test could load.
- **GREEN:** `9ff9011`, same test passing.
- **Task 2:** all five session tests passed on the first run, because 12-04 had landed the behaviour. They are regression coverage, not RED, and there is no `feat` commit. Each was shown able to fail by breaking production code temporarily, then restoring it:
  - assessor ticked after `casBda.update`: the tick-order test failed;
  - waiting calls not aborted: the leaving-the-sortie test failed;
  - `presentRadio` captioning JTAC calls: the audible, missing-clip and pause tests failed.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- JtacCalls RadioVoice CasRadio` (at `9ff9011`) | 3 files, 63 passed |
| `npm run test -- JtacCalls RadioVoice CasRadio FlightSession.tickOrder` | 4 files, 74 passed |
| `git status` on the clip folder after generating | two new files, none deleted or changed |
| `grep -Fc "jtac.why_ordnance_end" radioManifest.json` | 2 |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 184 of 185 files; 2373 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07). `FlightSession.ts` has no diff, so this plan adds nothing to the Phase 13 merge.

## Deviations from Plan

**1. [Rule 3] `CasRadio.test.ts` changed, outside `files_modified`.** It requires `cas11.json` to equal the parts the game can speak, so the new parts had to be added to its expected list. The check stays exact.

**2. `tools/tts/README.md`, outside `files_modified`:** a row for the new call and where its parts live.

**3. `FlightSession.ts` listed but not changed.** The 12-04 binding already honoured `onStart` for audible and text-only calls, added no caption and aborted waiting calls on dispose; the new tests show this.

## Flagged assumptions and pending manual checks

- [ ] At phase end, listen to the wrong-ordnance call in game (tone, intelligibility, level against the other JTAC lines).
- [ ] At phase end, read each task's requested-weapons remark on the card.
- [ ] Listen to `jtac.why_ordnance_mid` once a combined call uses it (12-08): the rising comma ending has not been heard.
- Assumed: the voice renders "wrong ordnance," with a continuing intonation. The model was given the comma; no one has checked the result.
- The packaged build was not made or verified here; 12-17 does that and adds the clips to the verifier's required list.

## Known Stubs

None.

## Threat model

T-12-13 mitigated: the generator read both catalogs (110 clips), the catalog and manifest tests pass, and no committed WAV changed or was removed. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-06 can start. JTAC-11 stays pending; later plans list it.

## Self-Check: PASSED

The four files checked exist, the three commits are ancestors of HEAD, and both task verify commands passed with every acceptance title among the passing tests. The one remaining suite failure is the known `LethalHits` test.
