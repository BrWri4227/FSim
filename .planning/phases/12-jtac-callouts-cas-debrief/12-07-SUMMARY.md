---
phase: 12-jtac-callouts-cas-debrief
plan: "07"
subsystem: cas-mission
tags: [jtac, cas, attack-assessor, restricted-sector, egress, radio-voice, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor and release settlement (12-04), CallPart pattern (12-05), Run and deviationRequest (12-06), contract rows C10 and C13 (12-01)
provides:
  - "insideSector, SECTOR_RULES and the RESTRICTED_SECTOR kind in mission/cas/attackRules.ts"
  - "Egress watch in AttackAssessor: the way out is judged by the restricted sector and joins the pass that released"
  - "Depot Ridge restrictedSector (060 to 120 from the target, 1500 m), on the card and map"
  - "Eight restriction clips: heading, minimum, maximum and sector, mid and end"
affects: [12-08, 12-09, 12-11, 12-12, 12-14, 12-17, 13]

actuals:
  tokens: 10237
  tasks: 2
  commits: 7
plan_head_before: 0e724d24c60394a01c224acfcafc60376d1d8e1a
plan_head_after: c04a0ee08ca90c291637291ebceb48bc5dbc2f4e
commits: 7

tech-stack:
  added: []
  patterns:
    - "A finding that can arrive after a pass is filed is pushed to the pass's live deviation list; the debrief reads that list"

key-files:
  created:
    - src/renderer/public/sounds/radio/jtac.why_{heading,min,max,sector}_{mid,end}.wav
  modified:
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/ui/CasDebriefSection.ts
    - src/renderer/audio/radioManifest.json
    - tools/tts/cas11.json

key-decisions:
  - "A release that damaged a required target is judged for heading and altitude wherever the jet was pointed"
  - "1.0 s inside is measured from the first tick inside to the current one, and from no earlier than the release"
  - "A release on a later run ends the watch on the earlier one"
  - "The depot egress heading stays on the card, marked 'advisory only'; it is not judged (D-07)"

requirements-completed: []

coverage:
  - id: D1
    description: "Only the way out through the mapped sector is a mistake, once per run, after 1.0 s inside"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#flying in through the sector is silent"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#leaving through the sector after a release is one mistake"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#one second inside counts, one tick less does not, and a pause adds nothing"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#stops counting once the jet is 500 m clear of the sector"
        status: pass
    human_judgment: true
    rationale: "The jet is placed on each tick; a flown egress has not been tried"
  - id: D2
    description: "The mistake goes to the pass and tasking that released, and only a confirmed non-threat release arms it"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a sector mistake after the report joins the pass that dropped"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#only a confirmed non-threat release can arm the sector"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#keeps the sector of the tasking that armed it through a new one"
        status: pass
    human_judgment: false
  - id: D3
    description: "The sector judged is the one the card and map show"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasCatalog.test.ts#Depot Ridge has a restricted sector, and every task with one gives the rule what the map draws"
        status: pass
    human_judgment: true
    rationale: "The JTAC-10 prohibition (no limit that the card and map do not show) is judgment-verified at phase end"
  - id: D4
    description: "All four restriction calls play offline and say their text"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/JtacCalls.test.ts#every reachable JTAC call has clips that say its text"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts#are all generated, in the JTAC voice, at a usable length and level"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the eight new clips"

duration: 14min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 07: Mapped Egress and Restriction Voice Summary

**Depot Ridge now has a restricted sector round its friendlies that judges only the way out, and the four restriction calls play from committed clips.**

## Performance

- **Duration:** about 14 min from 21:34:36Z; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 2 of 2, plus the 12-06 review finding
- **Commits:** 7

## Accomplishments

- **Review finding from 12-06, fixed first.** `judgeRestrictions` skipped a release with no aim, flown more than 20 degrees off the target bearing, even when it damaged a required target. It is now judged. Neither this plan nor 12-CONTEXT.md said otherwise.
- **Sector rule.** Time inside counts only while range to the target is opening. 1.0 s without a break is one mistake per run. The watch ends when the jet opens past the radius plus 500 m, when the pilot is lost, or when a later run releases.
- **Pass identity.** A crossing after the damage report is added to the filed pass that released, including after a new tasking. Its `t` is the time of the crossing, not of the release.
- **Card.** Depot Ridge reads "No overflight 060 to 120 from target, 1500 m", "Altitude 6000 to 15000 ft", "Egress heading 240 to 300, advisory only". The map label `EGRESS 240-300` is unchanged.
- **Voice.** Eight new clips. The 110 earlier WAVs are byte-identical and the manifest diff is additions only.

## For later plans

- **12-08:** all `WHY_*_MID` and `_END` parts exist and are in `JTAC_CALL_PARTS`. `reachableCalls` covers every `DeviationKind` in its end form; combined calls still need adding to it. The sector mistake is raised from `followEgress`, can name a pass that is already filed, and is not tied to `this.run`: attribute it by the watch's run. Its `t` is the crossing time.
- **Debrief plans:** `filed` now holds `{ pass, record }`, and `buildDebrief` takes the deviations from the pass.

## Task Commits

| Task | Commits |
|------|---------|
| Review finding | `0ccf59b` (test, RED), `9660836` (fix) |
| 1 Leave by the mapped sector (tracer) | `625ae5f` (test, RED), `152fd57` (feat) |
| 2 Restriction voice | `d1e0595` (test, RED), `ae509e8` (feat) |
| Fix found by the full run | `c04a0ee` (fix) |

Tracer gate: the Task 1 tests passed again after `152fd57` (140 tests) before Task 2.

## TDD evidence

- **Review finding:** `RED_EVIDENCE_OK` on "judges an unaimed release that damaged a required target, however far off the briefed bearing" (no call). The test moves the briefed point 2000 m abeam on a copy of Depot Ridge, because with the authored points a release far enough off the bearing to matter cannot hit a truck with a bomb.
- **Task 1:** `RED_EVIDENCE_OK` on "leaving through the sector after a release is one mistake". The first record was rejected (`invalid_record`) over a multi-line array diff; the assertion now compares one string.
- **Task 2:** `RED_EVIDENCE_OK` on "every reachable JTAC call has clips that say its text" (only wrong ordnance was reachable).
- "flying in through the sector is silent" passed before the rule existed. It was shown able to fail by removing the opening-range condition. "never charges the next run..." was shown able to fail by removing the later-run condition; its first form passed without it and was changed to drop from inside 2000 m.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- AttackAssessor CasCatalog BriefNavigation CasBda` (after `152fd57`) | 4 files, 140 passed |
| `npm run test -- AttackAssessor JtacCalls CasCatalog BriefNavigation CasRadio` (before `ae509e8`) | 5 files, 151 passed |
| `ci.sh` at `ae509e8` | typecheck, lint, build exit 0; 3 failed: 2 in `CasOutcome.test.ts` (fixed by `c04a0ee`), 1 known |
| `ci.sh` at `c04a0ee` | typecheck, lint, build exit 0; 184 of 185 files, 2410 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION`, Track 1 file or `FlightSession.ts` changed. Nothing on the release path changed (JTAC-07).

## Deviations from Plan

**1. [Instructed] 12-06 review finding** fixed before Task 1, as above.

**2. [Rule 2] Sector validation at load.** `buildCasMission` refuses a sector with no width or no finite radius (T-12-03 asks for a positive sector). A first version also refused a sector on a task with no friendlies; two tests in `CasOutcome.test.ts` build such a follow-up task, and with no friendlies there is nothing to draw or judge, so that check was removed (`c04a0ee`).

**3. Card wording.** `Brief.ts` now ends the egress heading line with ", advisory only", so it does not read as a judged limit (D-07, C10).

**4. Changed expectations.** `CasCatalog.test.ts` lists three depot restriction lines instead of two, and counts three for Depot Ridge in "get harder in order".

**5. Files outside `files_modified`:** `Brief.ts`, `casDebrief.ts` (comment), `CasDebriefSection.ts` (the label "Flew through the restricted area") and `attackRules.test.ts`.

## Flagged assumptions and pending manual checks

- [ ] Run in off heading on Rookie and on Ace: the warning leaves time to correct.
- [ ] Fly Depot Ridge out to the east after a drop: one "Restricted area." call. Fly in from the east and leave west: none.
- [ ] Listen to the eight new clips.
- [ ] JTAC-10 prohibition (flagged unverified, no wired check): no limit is called or scored that the card and map do not show.
- The sector size (30 degrees either side, 1500 m) is taken from the development tasking and is untried in the cockpit.
- The sector has no difficulty margin and no early warning; D-05 and D-06 cover heading and altitude only.
- A release on a later run ends the watch on the earlier one even if the later release turns out to be on a threat; that way out is then charged to nobody.
- Debrief built while a release is still unresolved does not yet show a crossing made since it.

## Known Stubs

None. The mid clips have no caller until 12-08 builds combined calls.

## Threat model

T-12-14 mitigated: the watch keeps the pass, target and sector of the release, and applies a crossing only after the run's first non-threat release has settled. T-12-SC: nothing installed. The voice tool used the pinned environment and checked both model hashes. No new trust-boundary surface.

## Next Phase Readiness

12-08 can start. JTAC-10 stays pending because 12-17 also lists it.

## Self-Check: PASSED

The seven commits are ancestors of HEAD and the eight new WAVs exist. The acceptance titles of both tasks were among the passing tests, and the full run at `c04a0ee` had only the known `LethalHits` failure.
