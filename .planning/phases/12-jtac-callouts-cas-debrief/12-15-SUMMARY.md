---
phase: 12-jtac-callouts-cas-debrief
plan: "15"
subsystem: cas-mission
tags: [jtac, cas, debrief, scoring, attack-assessor, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: PassRecord and settlement (12-04), deviation kinds (12-06 to 12-12), parked neutral trucks (12-10), the debrief block and target totals (12-14)
provides:
  - "scoreSortie, CasScore, CasGrade, SCORE_WEIGHTS and GRADE_LIMITS in mission/cas/CasScore.ts"
  - "An authored parUnits on every CAS task and their sum on CasMission"
  - "AttackAssessor.verdict: one frozen CasDebrief with score and verdictTimeSec"
  - "Grade and part scores at the top of the CAS DEBRIEF block"
affects: [12-16, 12-17, 13]

estimate:
  tokens: 40000
  tasks: 3
actuals:
  tokens: 6389
  tasks: 3
  commits: 7
plan_head_before: dc295afea1e6bb8e98c2d61d92005eca7a420627
plan_head_after: 44a14678ae8e3bd8a12a2497104543ef2334bb7b
commits: 7

tech-stack:
  added: []
  patterns:
    - "The score reads only filed passes, so nothing the debrief does not list can cost a point"
    - "buildDebrief is the live record (CasAttacks); verdict is the frozen one (CasDebrief)"

key-files:
  created:
    - src/renderer/mission/cas/CasScore.ts
    - src/renderer/mission/cas/CasScore.test.ts
  modified:
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/AttackAssessor.test.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/mission/cas/CasCatalog.test.ts
    - src/renderer/ui/CasDebriefSection.ts
    - src/renderer/ui/CasDebriefSection.test.ts
    - src/renderer/FlightSession.ts

key-decisions:
  - "Pars are authored per task: Open Field 5, Timber Edge 3 and 5, Depot Ridge 6; the mission par is their sum, flown or not"
  - "A pass with a near miss and a friendly hit is charged both, 20 for the pass and 50 for each friendly"
  - "Rockets count a quarter of a unit and gun rounds a hundredth"
  - "The first verdict freezes the record; after it no mistake is added or called, and check-fire still is"

requirements-completed: []

coverage:
  - id: D1
    description: "Part scores, weights, limits, caps and F for every outcome but success"
    requirement: CAS-06
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasScore.test.ts#includes each grade limit and drops one point below it"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasScore.test.ts#caps a sortie with a damaged friendly at C"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasScore.test.ts#grades every outcome except success F and keeps the part scores"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasScore.test.ts#weapons spent on air defences and WP markers cost nothing"
        status: pass
    human_judgment: true
    rationale: "Weights, deductions and pars are tuning numbers nobody has flown against"
  - id: D2
    description: "One frozen record and grade from the first verdict, unchanged by Continue Flying"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#Continue Flying leaves the graded record unchanged"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a late threat effect cannot change the first real penalty or economy"
        status: pass
    human_judgment: false
  - id: D3
    description: "The grade and three parts lead the CAS block, on success and failure"
    requirement: CAS-06
    verification:
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#failed grades retain parts, target totals and every pass"
        status: pass
    human_judgment: true
    rationale: "Rendered into a stand-in DOM; nobody has looked at it in the game window"

duration: 9min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 15: Sortie Grade and Part Scores Summary

**Every CAS sortie now ends with a letter grade and restriction, ordnance and collateral scores, read from the listed passes and frozen at the first verdict.**

## Performance

- **Duration:** about 9 min from the first edit to the last checks (03:07Z to 03:16Z); reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Commits:** 7

## The rules as landed

| Part | Rule |
|---|---|
| Restrictions | 100, less 20 for each off heading, below minimum, above maximum, restricted area and wrong ordnance on a pass, and 40 for released after abort |
| Ordnance | 100 x (2 - used / par). Stores count 1, rockets 1/4, gun rounds 1/100, air-to-air 0. Threat and marking use is free |
| Collateral | 100, less 20 for each pass with danger close, 25 for each wrong vehicle and 50 for each friendly, by id over the sortie |
| Grade | 0.4, 0.2, 0.4 of the parts. A 90, B 80, C 70, D 60. Any listed mistake stops at B, a damaged friendly at C, any outcome but success is F |

Each part is rounded once, halves up, then held to 0 to 100.

A pass can carry both DANGER_CLOSE and FRIENDLY_DAMAGED. They are two releases (a near miss damages nothing), and the plan charges both.

## For later plans

- **12-16:** the verdict time is `result.cas.verdictTimeSec` (`mission/cas/casDebrief.ts`), set in `AttackAssessor.verdict`; the grade is `result.cas.score.grade`. On a win it is the sim time the last briefed target died, otherwise the end of the sortie. No `casBests` work was done here.
- `CasDebrief` is now `CasAttacks` plus `score` and `verdictTimeSec`. `buildDebrief()` returns `CasAttacks`.
- `AttackAssessorDeps.parUnits` is required.
- A new `DeviationKind` needs an entry in `RESTRICTION_POINTS` as well as a label, or it does not compile.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Grade a mission at par (tracer) | `41dd65f` (test, RED), `e5de4e0` (feat) |
| 2 Freeze on every terminal path | `c4d780a` (test, RED), `bd62380` (feat), `44a1467` (fix) |
| 3 Grade on the debrief | `329929e` (test, RED), `b44923b` (feat) |

Tracer gate: the Task 1 verify command passed again after `e5de4e0` (2 files, 75 passed) before Task 2.

## TDD evidence

- Task 1: all 12 tests failed on assertions against stubs. `RED_EVIDENCE_OK` on "refuses a par that cannot be scored against" (the stub returned a score).
- Task 2: all 6 new tests failed, on the missing score or the missing refusal. `RED_EVIDENCE_OK` on "a loss is timed at the end of the sortie..." (`verdictTimeSec` undefined).
- Task 3: all 3 new tests failed on the missing lines. `RED_EVIDENCE_OK` on "failed grades retain parts, target totals and every pass".
- The classifier rejects multi-line diffs as `invalid_record`, which is why the recorded targets are not the first acceptance titles. No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- CasScore AttackAssessor CasDebriefSection CasCatalog CasOutcome BriefSequencer` at `44a1467` | 6 files, 288 passed; all ten acceptance titles among them |
| `grep -Fc "parUnits" src/renderer/mission/cas/CasCatalog.ts` | 12 |
| `ci.sh` on the content of `44a1467`: typecheck, lint, build | exit 0 |
| `ci.sh` on the content of `44a1467`: `vitest run` | 186 of 187 files; 2570 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07). `FlightSession.ts`: one line added, one changed.

## Use of the Codex draft

Taken: the shape of `scoreSortie` with units summed in hundredths, the caps, `CasScore`, `SCORE_WEIGHTS`, `GRADE_LIMITS`, the wording of `casGradeLines`, the mission par sum and several score cases. Changed: the par is authored per task and checked at load (the draft derived it, unchecked); restriction points are a table that every `DeviationKind` must be in (the draft compared strings); tests were rewritten so friendly and wrong-vehicle cases carry their listed mistake. Not in the draft and written here: `score` and `verdictTimeSec`, the freeze, the session wiring and the Continue Flying and late-effect tests. Not taken: its removal of `CasDebrief.tasks` and `CasTask.name`.

The grade cap at B for any mistake is in the plan ("A also needs a pass list with no mistake at all"), so it stayed.

## Deviations from Plan

**1. [Rule 1] `finishMission` read `scenario.cas` at the call.** Found by the full gate: four `BriefSequencer` session tests stand in an assessor without a CAS scenario. The par now goes in `AttackAssessorDeps` where the assessor is built. Committed in `44a1467`.

The grade row test is in `CasScore.test.ts`, not `CasDebriefSection.test.ts`, because Task 1's verify command runs only the former.

## Flagged assumptions

- A release after a tasking's final report belongs to no pass (12-04). If it kills a friendly the sortie fails and is graded F, but collateral does not show that friendly.
- A near miss after the final report draws no check-fire (12-12). The damage check-fire still works through Continue Flying.
- A release still unjudged at the verdict or when its pass is filed is charged to ordnance, and is exempt as threat use only if it was aimed at one.
- A sortie that fails on Timber Edge's first tasking scores ordnance against the par of both.

## Pending manual checks

- [ ] Fly each mission once and check that the three parts can be reconciled with the passes listed, and that the pars feel fair.
- [ ] Look at the grade lines in the game window.
- [ ] CAS-06 prohibition (flagged unverified): a grade is never lowered for attacking a listed air defence, or for anything the debrief does not list.

## Known Stubs

None.

## Threat model

T-12-18 mitigated: pars are positive and finite at load and again in `scoreSortie`, victims are counted by distinct id, threat and marking units are not charged, and the record is frozen at every level. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-16 can start. CAS-05 and CAS-06 stay pending because later plans list them.

## Self-Check: PASSED

`CasScore.ts` and `CasScore.test.ts` exist, the seven commits are ancestors of HEAD, the ten acceptance titles of the three tasks passed at `44a1467`, and the full run had only the known `LethalHits` failure.
