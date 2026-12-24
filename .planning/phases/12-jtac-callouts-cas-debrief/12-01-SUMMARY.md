---
phase: 12-jtac-callouts-cas-debrief
plan: "01"
subsystem: cas-mission
tags: [jtac, cas, requested-weapons, contracts, vitest]

requires:
  - phase: 08-jtac-9-line-brief-radio-voice
    provides: RadioVoice, CasBrief, the kneeboard card
  - phase: 10-targeting-pod-precision-weapons
    provides: pod lock, Maverick seeker, the new store ids
  - phase: 11-cas-missions
    provides: CasCatalog, CasBda, CasRetask, friendlies and roles
provides:
  - WeaponFamily and weaponFamily in mission/cas/attackRules.ts
  - requestedWeapons on every CasTaskDefinition and CasTask, and requestedWeaponsRemark
  - The requested weapons on the kneeboard card and the briefing page
  - Load-time refusal of a request the recommended load cannot meet
  - The contract table below
affects: [12-02, 12-04, 12-05, 12-06, 12-07, 12-08, 12-10, 12-11, 12-12, 12-13]

actuals:
  tokens: 5966
  tasks: 3
  commits: 6
plan_head_before: c9494e0010e15a084e4079a557cde1b5f28874ae
plan_head_after: 5be7effa5e3a8bd907041d3f55fb7913801256a4
commits: 6

tech-stack:
  added: []
  patterns:
    - "A task's requested weapons are one typed list; the remark is built from it"

key-files:
  created:
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/mission/cas/attackRules.test.ts
    - src/renderer/mission/cas/CasContracts.test.ts
  modified:
    - src/renderer/mission/cas/CasCatalog.ts
    - src/renderer/mission/cas/CasCatalog.test.ts
    - src/renderer/ui/CasBriefingScreen.ts
    - src/renderer/mission/cas/CasBriefing.test.ts

key-decisions:
  - "requestedWeapons lives on the CAS task (CasTask.requestedWeapons), not on CasBrief; brief.remarks[0] is the line built from it"
  - "All four bomb families together read 'any bomb' (Timber Edge WP re-task: 'Requested: gun or any bomb')"
  - "Remarks stay card-only (C15), so no clips were added or regenerated"
  - "buildCasMission counts the internal gun as part of the recommended load"

requirements-completed: []

coverage:
  - id: D1
    description: "Each CAS card and the briefing page name the requested weapons before the attack"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasCatalog.test.ts#Open Field shows Maverick or gun on the card before attack"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/CasBriefing.test.ts#names the requested weapons before the loadout is chosen"
        status: pass
    human_judgment: true
    rationale: "The plan asks for a hand comparison of all four cards at phase end, and the JTAC-11 prohibition is judgment-verified"
  - id: D2
    description: "Every store id and gun has a family; each recommended preset carries a requested one; a mission that cannot meet its request is refused at load"
    requirement: JTAC-11
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/attackRules.test.ts#every weapon id maps to a family"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasCatalog.test.ts#each card and recommended preset agree with its requested weapons"
        status: pass
    human_judgment: false
  - id: D3
    description: "Everything the four briefs put on air resolves to a committed clip"
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasCatalog.test.ts#every spoken task remark resolves against the full catalog"
        status: pass
    human_judgment: false
  - id: D4
    description: "The Phase 8, 10 and 11 behaviour that later plans rely on is checked and named"
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/CasContracts.test.ts"
        status: pass
    human_judgment: false

duration: 9min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 01: Contract Check and Requested Weapons Summary

**Each CAS task now carries a typed list of requested weapon families, shown as the first remark on the kneeboard card and on the briefing page; all fifteen prior-phase contracts were resolved with no Stop.**

## Performance

- **Duration:** about 9 min from the first commit (20:11:48Z) to the end of verification; context reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Files:** 7

## Contract table

Paths are under `src/renderer/` unless they start with `tools/`. "Test" means `mission/cas/CasContracts.test.ts` exercised the row through real systems.

| # | Behaviour | Landed file and symbol | Action / what later plans must know |
|---|---|---|---|
| C1 | GUN RELEASE and GUN IMPACT | `weapons/GunSystem.ts`: `reportBurstStart` (private), IMPACT emit in `update`; `activeRoundCount`. Events in `combat/CombatEvents.ts` | Used as landed. Test. One RELEASE per burst, `weaponId` `gau8`, `shooterState` has position and velocity only (no attitude). No end-of-burst event. IMPACT is at most one per shooter per tick, not a round count; none for a round that hit a unit or expired |
| C2 | Roles, groups, roster | `entities/GroundTarget.ts`: `entityId`, `spec.id`, `role`, `groupId`, `team`, `state.positionNED`. `mission/cas/CasCatalog.ts`: `CasRosterUnit { id, targetId, role, team, group, positionNED }` on `CasTask.roster` | Used the landed roster. Test. Frozen, outlives despawn |
| C3 | One typed definition per task | `mission/cas/CasCatalog.ts`: `CasTaskDefinition`, `CasTask`, `buildCasMission`; `OPEN_FIELD_CAS`, `TIMBER_EDGE_CAS` (`treeline`, `column`), `DEPOT_RIDGE_CAS` (`depot`) | Used the landed type; added `requestedWeapons` |
| C4 | A pass closes once, report composed in one place | `mission/cas/CasBda.ts`: `CasBda.close` (private), `CasReport`, `CasBda.history` | Used as landed. Test. **There is no pass id and no pass start time**: the open `Pass` is private (`airborneAtSec`, `impactAtSec`, `damaged`, `otherHit`), and `CasReport.number` numbers reports (summaries included), not passes. 12-04 has to add pass identity. A lost pilot can leave the last report with `final: false` |
| C5 | Friendly damage, check-fire, fratricide loss | `mission/cas/CasBda.ts`: `checkFire`, `warn` (private), `CasCalls.ts` `CHECK_FIRE`; `mission/MissionTracker.ts`: `friendlyLost`, lose condition `'fratricide'`; `entities/EntityManager.ts` emits DESTROYED with `friendlyToLocal: true` | Used the landed request (`priority: 'urgent'`, no key, one pending at a time, not replayed if cut off). Test |
| C6 | Task replacement in flight | `mission/cas/CasRetask.ts`: `CasRetask.due`; `FlightSession.ts`: `beginPhase` then `startBriefing(task, true)` (private), which calls `casBda.startTask(task)`; `CasBda.generation` | Used the landed swap point. Covered by `CasRetask.test.ts` |
| C7 | Pod lock with masking, Maverick seeker lock, Phase 10 ids | `avionics/TargetingPod.ts`: `state.lockedEntityId`, `state.masked`; `entities/PlayerAircraft.ts`: `getMaverickSeeker()` returning `weapons/MaverickSeeker.ts` `MaverickSeeker.target`; `shared/registry/ids.ts` `WEAPON_IDS` | Both public, so 12-11 needs no getter. Test. **`lockedEntityId` stays set while masked**: check `masked`. The seeker is null unless a Maverick is selected, and keeps a `target` on some refusals (`NEEDS_DAYLIGHT`, `NO_SPOT`): require `refusal === null` |
| C8 | Optional friendlies, heading window, sector | `mission/cas/Brief.ts`: `CasBrief.friendlies?`, `finalAttackHeadingDeg?`, `restrictedSector?` | Landed optional. `Brief.ts` not changed |
| C9 | Altitude limits and reference | `mission/cas/Brief.ts`: `CasBrief.altitudeLimitsFt?: { floor, ceiling }`, **feet above sea level (MSL)**. Depot Ridge: 6000 to 15000 | Use the landed fields. No `altitudeFt` needed in 12-06 |
| C10 | Restricted sector on Depot Ridge | Type and geometry exist (`CasBrief.restrictedSector`, `restrictedBearings`); **no CAS task authors one** | 12-07 adds the data. Depot Ridge does carry `egressHeadingDeg` 240 to 300 and shows it on the card; D-07 judges egress by the sector only, so 12-07 must not score that heading and should decide what the card says. Timber Edge has friendlies and no sector either |
| C11 | Report playback restarts after `interrupted` | `mission/cas/CasBda.ts`: `say` (private), loops after `whenIdle` unless a newer report replaced it | Used the landed loop. 12-08 adds nothing for reports. `CasMarks` also repeats cut-off calls |
| C12 | Comms line for JTAC calls outside the brief | `FlightSession.ts`: `presentJtacCall(start)` (private), passed as `onText` to `CasBda` and `CasMarks` | Reuse it. `presentRadio` returns early for speaker `jtac`, so a JTAC call reaches the comms line only through `onStart` |
| C13 | Generator reads every phrase file | `tools/tts/generate.py`: `EXTRA_CATALOGS = ["cas11.json"]` beside `catalog.json`; exits on a duplicate id | Landed. `generate.py` not changed. A full run here left all 108 WAVs byte-identical |
| C14 | `RadioVoice.play` outcomes, `whenIdle`, text fallback | `audio/RadioVoice.ts`: `RadioOutcome`, `play`, `whenIdle`, `TEXT_HOLD_SEC`, `RadioStart.audible` | Used as landed. Test. A text-only call resolves `unavailable` after 3 s on the audio clock |
| C15 | Remarks spoken or card only | **Card only.** `ui/BriefKneeboard.ts` lists `brief.remarks`; `briefLines` puts only the nine lines on air | Retained. The briefing page now lists them too |

## Accomplishments

- Requests: Open Field "Maverick or gun"; Timber Edge "laser-guided bomb or Maverick", then "gun or any bomb"; Depot Ridge "any bomb".
- `weaponFamily(weaponId, weaponClass?)` returns `null` for an unknown id. A gun is known only by class `'GUN'`, so pass the event's `weaponClass`.
- `buildCasMission` throws on an empty or unknown request, an unknown recommended jet or preset, a store with no family, or a load carrying nothing requested. A new task needs `requestedWeapons`.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Contracts and Open Field card (tracer) | `5933069` (test, contracts), `0391ac6` (test, RED), `4ac8811` (feat) |
| 2 Every task, preset and weapon id | `f023148` (test, RED), `854ad88` (feat) |
| 3 Spoken brief against the catalog | `5be7eff` (test) |

Tracer gate: the Task 1 verify command passed again after `4ac8811`, before Task 2.

## TDD evidence

- Card and briefing tests: `RED_EVIDENCE_OK`; both failed on the missing remark. The first card record was rejected (`invalid_record`) because the assertion printed the multi-line card into the TAP report; flattening the card text fixed the report.
- Validation tests: `RED_EVIDENCE_OK`; all five refusal cases threw nothing before `854ad88`.
- Passed on first run, so regression coverage and not RED: the seven contract tests (merged behaviour), the weapon-family and card-agreement tests (their data landed in Task 1), and both Task 3 tests. Task 3 has no implementation commit because C15 left nothing to voice.

## Verification

Run on 2026-12-23 at `5be7eff`.

| Step | Result |
|------|--------|
| `npm run test -- CasContracts CasCatalog CasBriefing Brief` | 7 files, 178 passed |
| `npm run test -- attackRules CasCatalog CasBriefing CasRetask` | 4 files, 115 passed |
| `npm run test -- CasRadio CasCatalog BriefSequencer` | 3 files, 127 passed |
| `ci.sh` (typecheck, lint, build, tests side by side) | typecheck, lint, build exit 0; 2 test failures (below) |
| `vitest run` alone | 181 of 182 files; 2332 passed, 1 failed (known), 1 skipped |
| `generate.py`, then `git status -- src/renderer/public/sounds/radio` | exit 0; no file changed or deleted |

The known failure is `LethalHits.integration.test.ts` (see deferred-items.md). The second `ci.sh` failure, `scenarioEngagement` "commits one missile at a time per shooter", was a 5 s timeout with the build running beside it; it passes alone (1.2 s) and in the suite run alone.

The diff touches no Track 1 or Phase 13 file, no wire file and not `PROTOCOL_VERSION`, and nothing on the release path (JTAC-07).

## Deviations from Plan

**1. [Rule 2] The briefing page lists the remarks.** The kneeboard is hidden until F7 and the briefing page showed no remarks, so "before takeoff" and the plan's kneeboard-and-briefing link needed one line in `ui/CasBriefingScreen.ts` and a test in `CasBriefing.test.ts`. Both are outside `files_modified`. Committed in `0391ac6` and `4ac8811`.

**Not changed although listed:** `Brief.ts` (C8 landed), `tools/tts/cas11.json`, `radioManifest.json`, the clips and `generate.py` (C13 landed, C15 card only).

The generator rewrote `radioManifest.json` with different line endings only; it was restored.

## Flagged assumptions and pending manual checks

- [ ] Compare the requested weapons on all four cards with the remarks as delivered in game.
- [ ] JTAC-11 prohibition (flagged unverified, no wired check): the pilot must not be scored on a requested weapon the remarks did not show before the attack.
- [ ] Timber Edge's second request first appears with the re-task, on the kneeboard (F7); the briefing page shows the first leg only, like its restrictions. Confirm that is early enough.
- Wording "Requested: ..." and "gun or any bomb" (D-21 says "gun or bomb") has not been reviewed by the user.

## Known Stubs

None.

## Threat model

T-12-01 mitigated: typed families, non-empty and known at load, preset checked at load and in tests. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-02 can start. JTAC-11 stays pending until the later plans that list it finish. 12-04 (pass identity, C4) and 12-07 (sector data and the depot egress heading, C10) need the notes above.

## Requirements

`requirements-completed: []`. JTAC-11 is served in part and stays pending: later Phase 12 plans list it (`requirements.ready-ids` reports it blocked).

## Self-Check: PASSED

The three created files exist, the six commits are ancestors of HEAD, and the contract table has fifteen rows. All three task verify commands passed at `5be7eff`; the one remaining suite failure is the known `LethalHits` test.
