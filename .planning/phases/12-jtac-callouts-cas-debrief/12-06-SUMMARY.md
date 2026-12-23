---
phase: 12-jtac-callouts-cas-debrief
plan: "06"
subsystem: cas-mission
tags: [jtac, cas, attack-assessor, attack-heading, altitude-limits, difficulty-margin, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: AttackAssessor and release settlement (12-04), CallPart pattern (12-05), CasBrief.altitudeLimitsFt (12-01 row C9)
provides:
  - "RUN_IN, RESTRICTION_MARGINS, RELEASE_JUDGE_MAX_M, isRunningIn, releasedTowards, headingOutside, altitudeOutside, brokenRestrictions and restrictionMargin in mission/cas/attackRules.ts"
  - "ATTACK_HEADING, MIN_ALTITUDE and MAX_ALTITUDE deviations, with one early warning per limit per approach"
  - "deviationRequest(kind, jtac) in mission/cas/JtacCalls.ts"
  - "AttackSnapshot.pose and AttackAssessorDeps.skill"
affects: [12-07, 12-08, 12-09, 12-11, 12-17, 13]

actuals:
  tokens: 12608
  tasks: 3
  commits: 6
plan_head_before: d52e2b20095802fbda6a70e42492f0eda286b050
plan_head_after: 29fb023dc320173eca41c6c2ee038d1a0c4d97b2
commits: 6

tech-stack:
  added: []
  patterns:
    - "A new mistake kind extends DeviationKind; REASONS in JtacCalls and MISTAKES in CasDebriefSection then fail to compile until it has a call and a label"
    - "Limits are read from the CasBrief fields the card is written from; tuning numbers stay in attackRules.ts"

key-files:
  created: []
  modified:
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/ui/CasDebriefSection.ts
    - src/renderer/FlightSession.ts
    - src/test/casSession.ts
    - src/renderer/mission/cas/CasStarts.test.ts

key-decisions:
  - "A warning is not a deviation; a release that breaks a limit already warned about is recorded with spoken false"
  - "A known threat run-in means the targeting pod holds a listed threat; the flight path and the Maverick seeker are not used"
  - "Once per limit per approach is the only repeat guard; the plan's 3 degree and 100 ft re-arm latch could change nothing under it and was not written"
  - "The three new calls are text only until 12-07 voices them, so they are not yet in JTAC_CALL_PARTS or reachableCalls"

requirements-completed: []

coverage:
  - id: D1
    description: "Running in outside the heading window draws one warning, and only a release still outside it is scored, with the difficulty's margin"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#warns once when running in off heading and does not score it"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#scores off heading only when the pilot releases"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#keeps inside and outside apart for a window across north"
        status: pass
    human_judgment: true
    rationale: "The jet is placed on each tick; whether a warning leaves time to correct when flown is for the user"
  - id: D2
    description: "Depot Ridge warns of the altitude limits inside 3000 m and scores a release by the altitude it left at"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#warns below minimum only inside 3000 m"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#scores a release outside the limit by the altitude it left at"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/attackRules.test.ts#allows exactly the altitude margin and rejects one 10 ft step more on every tier"
        status: pass
    human_judgment: true
    rationale: "Warning timing in a flown dive or level run has not been tried"
  - id: D3
    description: "The limits on the card and the limits judged are the same numbers"
    requirement: JTAC-10
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/Brief.test.ts#the restriction text gives the feet the rule reads"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasCatalog.test.ts#the altitude limits on the card and the task agree"
        status: pass
    human_judgment: false
  - id: D4
    description: "No restriction is called or scored against a listed threat, on a task that sets no limit, or before every effect of the release is known"
    requirement: JTAC-10
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a delayed threat impact produces no restriction finding"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#Open Field has no limits and draws no restriction call"
        status: pass
    human_judgment: true
    rationale: "The JTAC-10 prohibition (no limit that the card and map do not show) is judgment-verified at phase end"

duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 06: Heading and Altitude Restrictions Summary

**The JTAC now warns once while the pilot can still correct an off-heading, low or high run-in, and scores only a release made outside the limits the card shows, widened by the difficulty's margin.**

## Performance

- **Duration:** about 12 min from 21:18:01Z to 21:29:31Z; reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Files:** 12

## Accomplishments

- Timber Edge's 330 to 030 window and Depot Ridge's 6000 to 15000 ft are warned and scored. Open Field and the Timber Edge re-task set neither.
- Margins: Rookie 20 degrees and 500 ft, Regular 12 and 300, Veteran 5 and 150, Ace none. No difficulty chosen means Regular.
- Running in: airborne, 300 to 5000 m, ground track within 20 degrees of the target (out at 35), bank under 30, held 1.5 s. Altitude is warned of only inside 3000 m.
- A release is judged if its aim is a required target, or its track was within 20 degrees of the target inside 12 km, and only once it is known not to be a threat strike.
- Depot Ridge's egress heading is shown on the card and is not judged (D-07, contract C10).

## For later plans

- **12-07:** add `WHY_HEADING_END`, `WHY_MIN_END` and `WHY_MAX_END` (already in `JtacCalls.ts`, ids `jtac.why_heading_end`, `why_min_end`, `why_max_end`) to `JTAC_CALL_PARTS`, `reachableCalls` and `tools/tts/cas11.json`, with their mid forms. A sector kind goes into `RestrictionKind` in `attackRules.ts`.
- **12-08:** `wrongOrdnanceRequest` and `AttackAssessor.say` are gone; use `deviationRequest(kind, jtac)` and the private `transmit(request, heard)`. The approach is `Run { released, told }` in `AttackAssessor.ts`; `told` holds what has been warned or called. No request has a key. A warning and a mistake currently build the same request.
- **Phase 13:** `FlightSession.ts` gained 3 lines (the `aiSkill` field, its assignment and `skill:` in the assessor's deps).

## Task Commits

| Task | Commits |
|------|---------|
| 1 Off-heading warning on Timber Edge (tracer) | `cc22cdf` (test, RED), `4930441` (feat) |
| 2 Depot limits and boundary tables | `f897d03` (test) |
| 3 Altitude warning and scoring | `79d5ee1` (test, RED), `0da5b9a` (feat), `29fb023` (fix) |

Tracer gate: the Task 1 verify command passed again after `4930441` (34 tests) before Task 2.

## TDD evidence

- **Task 1:** `RED_EVIDENCE_OK` on "warns once when running in off heading and does not score it" (`expected '' to be 'Axe 21: Off heading.'`). Semantic assessment: the target ran and failed because no warning existed. A first record holding the whole file's report was rejected (`invalid_record`), so the recorded run is the target alone.
- **Task 2:** passed on first run, because the heading rule came with Task 1 and the altitude fields had landed typed. Regression coverage, not RED; no `feat` commit.
- **Task 3:** `RED_EVIDENCE_OK` on "warns below minimum only inside 3000 m" (no call). The first record was rejected (`invalid_record`) over a multi-line array diff; the assertion now compares one string.
- The `feat` commits also correct three test setups from their RED commits (pod switched on before locking, bomb fall waited out, pod run broken off before the drop).
- The two threat tests were shown able to fail: with the threat exemption removed for restrictions, both failed; then restored. This needed the heading test's threat release moved to 300 degrees, since at 090 it was not flown at the target and passed for the wrong reason.
- No REFACTOR commit.

## Verification

Run on 2026-12-23.

| Step | Result |
|------|--------|
| `npm run test -- AttackAssessor JtacCalls FlightSession.tickOrder` (at `4930441`) | 3 files, 34 passed |
| `npm run test -- attackRules CasCatalog Brief CasBriefing` (before `f897d03`) | 8 files, 187 passed |
| `npm run test -- attackRules AttackAssessor JtacCalls CasCatalog Brief CasBriefing` (before `0da5b9a`) | 10 files, 222 passed |
| `ci.sh` at `29fb023`: typecheck, lint, build | exit 0 |
| `ci.sh` at `29fb023`: `vitest run` | 184 of 185 files; 2395 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07).

## Deviations from Plan

**1. [Rule 3] Tests that released below the depot floor.** Releases from a few hundred metres above the depot are now real altitude mistakes.
- The 12-04 release-identity tests in `AttackAssessor.test.ts` now fly a copy of Depot Ridge with no altitude limits; their assertions are unchanged (`0da5b9a`).
- `CasStarts.test.ts` "is won with that load" now releases at 6500 ft above sea level on Depot Ridge (`29fb023`). It had failed because the new "Below minimum." call has no clip yet and the test requires every JTAC call to be voiced.

**2. No re-arm latch.** The plan asks for a latch that re-arms 3 degrees or 100 ft back inside, and for one warning per kind per run. A run already ends the latch, so the second rule makes the first unobservable; only the second is written.

**3. Files outside `files_modified`:** `casDebrief.ts` (the new kinds), `CasDebriefSection.ts` (their labels), `src/test/casSession.ts` (a `skill` option) and `CasStarts.test.ts` (above).

**4. Listed but not changed:** `Brief.ts` and `CasCatalog.ts`. The limits landed typed as `altitudeLimitsFt { floor, ceiling }` in feet above sea level, with load-time validation already in place (C9).

## Flagged assumptions and pending manual checks

- [ ] Fly Timber Edge off heading on Rookie and on Ace: the warning leaves time to correct.
- [ ] Fly Depot Ridge below 6000 ft and above 15000 ft: one warning each, inside 3000 m, and none once corrected. Until 12-07 these are text only on the comms line.
- [ ] JTAC-10 prohibition (flagged unverified, no wired check): no limit is called or scored that the card and map do not show.
- [ ] All run-in numbers and margins are untried in the cockpit.
- A warning can follow a release on the same approach, for example dropping below the floor in the pull-out while still pointed at the target inside 3000 m. After a pass closes, a jet still running in is a new approach and is warned again.
- A release with no aim, more than 20 degrees off the target's bearing, is not judged for restrictions even if it goes on to hit a briefed target.
- With a threat attacked only by Maverick seeker or by eye (no pod lock), the run-in can still be warned; the release itself is never scored.

## Known Stubs

None. The three calls without clips use the radio's text fallback; 12-07 voices them.

## Threat model

T-12-03 mitigated: heading and altitude limits are validated finite at load with floor below ceiling (already in `CasCatalog.ts`), non-finite poses and release states are skipped, and boundaries are tested on every tier. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-07 can start. JTAC-10 stays pending because 12-07 and 12-17 also list it.

## Self-Check: PASSED

The six task commits are ancestors of HEAD, and every acceptance title of the three tasks was among the passing tests (10 files, 222 passed) at `29fb023`. The one remaining suite failure is the known `LethalHits` test.
