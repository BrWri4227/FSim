---
phase: 11-cas-missions
plan: "09"
subsystem: testing
tags: [cas, radio, packaging, verifier, smoke-test, launch-matrix]

requires:
  - "11-01 to 11-08: the three CAS cards, four taskings, marks, reports, rearm and re-tasking"
  - "Phase 8: radio clip generator, package verifier and radio smoke harness"
provides:
  - "Package verifier that holds the manifest equal to both authored clip catalogs"
  - "Automated matrix: three cards from both starts, won with real releases and lost"
  - "A local Windows package whose clips were verified and played"
affects: []

actuals:
  tokens: 6519      # chars/4 over added lines from 838adf6 to a5b54dd
  tasks: 3
  commits: 5        # measured: git rev-list --count plan_head_before..plan_head_after
commits: 5
plan_head_before: 838adf6d5192cc38505e6349189a5c33bcd2be3c
plan_head_after: a5b54dd66511191fcabb0610d2324d36bcecc30b

tech-stack:
  added: []
  patterns:
    - "A loadout's sufficiency is tested by pressing the trigger and pickle button, not by damaging units directly"

key-files:
  created:
    - src/test/casAttack.ts
  modified:
    - scripts/verify-radio-package.cjs
    - src/renderer/mission/cas/CasRadio.test.ts
    - src/renderer/mission/cas/CasStarts.test.ts
    - src/renderer/mission/cas/CasBriefing.test.ts
    - src/renderer/mission/cas/CasCatalog.test.ts
    - tools/radio-smoke/brief.cjs
    - tools/radio-smoke/run.cjs
    - tools/tts/README.md
    - .planning/phases/11-cas-missions/deferred-items.md

key-decisions:
  - "No audio was generated: every reachable brief, mark, report and warning already had a clip"
  - "The radio smoke harness is muted unless used for listening"

requirements-completed: []

coverage:
  - id: D1
    description: "A damaged friendly draws the committed check-fire clip and the same words; a missing clip puts the words up as soon"
    requirement: JTAC-12
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts#the check-fire call, from a hit to the loudspeaker"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the clip"
  - id: D2
    description: "All four briefs, every mark offset and every report play from committed clips, and match what was authored in source, build and package"
    requirement: JTAC-12
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts"
        status: pass
      - kind: other
        ref: "node scripts/verify-radio-package.cjs release/win-unpacked"
        status: pass
      - kind: automated_ui
        ref: "node tools/radio-smoke/run.cjs, brief.cjs, combat.cjs"
        status: pass
    human_judgment: true
    rationale: "Intelligibility and pacing need a listener"
  - id: D3
    description: "Six launches: briefed units and load, a win with real releases, a miss report and a loss"
    requirement: CAS-03
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasStarts.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/mission/cas/CasBriefing.test.ts#from its card"
        status: pass
    human_judgment: true
    rationale: "The jet is placed by the test; no sortie has been flown"

duration: "about 12min from the first test commit to the last code commit; context reading and builds were not timed separately"
completed: 2026-12-23
status: complete
---

# Phase 11 Plan 09: Packaged voice and the six launches Summary

**All three CAS cards are won from both starts with their own recommended loads in automated tests, and a local Windows package holds all 108 radio clips, verified and played.** Nothing has been flown or listened to by a person.

## Task commits

| Task | Commits |
|------|---------|
| 1 Check-fire in the package (tracer) | `6425996` (test), `9590667` (feat) |
| 2 Every brief, mark and report voiced | `927e5d1` (test) |
| 3 Six launches and both result paths | `3a0baa9` (test), `a5b54dd` (test, smoke harness) |

Tracer gate: `npm run test -- CasRadio RadioVoice` passed (56 tests) after `9590667`.

## Public interfaces

```ts
// scripts/verify-radio-package.cjs (runs only when executed, not when required)
checkManifest(manifest, errors)          // now also: equal to tools/tts/catalog.json + cas11.json
checkClips(manifest, label, directory, errors)

// src/test/casAttack.ts
attacker(sortie) -> { maverick(weaponId, unit), drop(weaponId, unit), strafe(unit, passes?), left(weaponId) }
```

## One load per mission

Real releases from the jet's own stations, from either start:

| Mission | Load | Used | Left over |
|---------|------|------|-----------|
| Open Field | Tank killer | 2 AGM-65D, 30 gun rounds | 1 AGM-65D, 3 AGM-65H |
| Timber Edge, both legs | Mixed CAS | AGM-65E on the JTAC laser, AGM-65D, 1 Mk-82, 60 gun rounds | GBU-12, GBU-38, 7 WP rockets |
| Depot Ridge | Bombs | 5 Mk-82 | 1 Mk-82, 2 GBU-12, 1 GBU-38 |

This answers the point 11-08 left open for the weapons, not for the pilot: the test places the jet, aim is exact and the jet cannot be damaged. Whether a person can do it under fire is still a manual check.

Withholding the Mk-82 release on Timber Edge made the matrix fail, so its pass depends on the releases.

## Automated evidence

Run on 2026-12-23.

| Step | Result |
| --- | --- |
| Verifier tests before implementation | 11 failed (the script ran on require and exported nothing), 14 passed |
| Check-fire, four-tasking and launch-matrix tests | passed on first run: regression coverage, not RED/GREEN |
| `npm run test -- CasRadio CasBda BriefSequencer RadioVoice` | 4 files, 125 passed |
| `npm run test -- CasStarts CasBriefing CasCatalog CasOutcome CasRetask` | 5 files, 170 passed |
| `vitest run` (whole suite) | 170 files, 2252 passed, 1 skipped |
| `npm run typecheck`, `npm run lint` | exit 0 |
| `npm run build`, `npm run dist:win` (`--publish never`) | exit 0 |
| `node scripts/verify-radio-package.cjs release/win-unpacked` | `OK: 108 clips verified in source, build and package` |
| `node tools/radio-smoke/run.cjs` | passed: 10 scenarios, 108 of 108 clips, no non-local request |
| `node tools/radio-smoke/brief.cjs` | passed: 10 of 10 checks on Open Field |
| `node tools/radio-smoke/combat.cjs` | passed: 10 of 10 checks |

`npm run ci` was not run as one command; its three parts were. A first full run split into two parallel shards had three timeouts at 5 s (`scenarioEngagement` "commits one missile at a time", `CasMarks` "does not repeat itself on samples either side of a threshold", `CasBda` "covers cluster bomblets"). Alone they take 154 ms to 1.4 s, and the unsplit full run passed. None of those files was changed.

**Package:** `release/win-unpacked/FSim.exe` and `release/FSim-Setup-0.2.4.exe`, git-ignored, built from `3a0baa9` (later commits touch only tools and planning files). The installer was not installed and nothing was published, tagged or pushed. The smoke evidence JSON is in a session scratch folder and is not kept; rerun the commands to reproduce it. The smoke runs were muted: they prove signal in the audio graph, not sound at the speakers.

## Requirements

`requirements-completed: []`. Each has executable coverage; each still needs the in-game checks below.

| Requirement | Evidence | Still open |
| --- | --- | --- |
| CAS-01 | Three solo cards in order of missiles, friendlies and restrictions; four taskings; each won with real releases | Difficulty and visibility in play |
| CAS-02 | Each card briefs, preselects its load and launches it through `App`; another jet allowed, unknown store held back | How the screens read and handle |
| CAS-03 | Six launches: start place, same units, brief timing, win and loss | Neither start has been flown |
| CAS-04 | Target sets, pilot loss, fratricide, rearm and return, Continue Flying | Flown checks and two prohibitions |
| CAS-07 | Timber Edge's second 9-line after the report, on the same jet and load | Pause and placing in flight |
| JTAC-08 | Red smoke, coded laser used by the AGM-65E, white WP, grid only | Appearance, drift and code entry by eye |
| JTAC-12 | Report per pass and at the end, all on committed clips, ordering and interruption | Listening |

## Deviations from Plan

1. **No new audio.** Task 2 expected generated WAVs. No gap was found, so `cas11.json`, the manifest, the clips and `CasBda.ts` are unchanged, and there is no `feat` commit for Task 2.
2. **[Rule 3] Files outside `files_modified`:** `src/test/casAttack.ts`, the two smoke scripts, `tools/tts/README.md` and `deferred-items.md`.
3. **[Rule 3] `brief.cjs`** now flies Open Field through the briefing and loadout screens, ignores the JTAC's mark calls in the brief checks and makes the unattended jet invincible. The deferred item is marked resolved.
4. **[Rule 2] `run.cjs`** is muted unless `--listen` is given. It had played every clip aloud on the machine running it.

Wire files and the protocol are unchanged, and nothing was installed.

## Threat model

T-11-09: the verifier rejects duplicate, unauthored and missing ids, remote, absolute and traversing paths, missing or malformed WAVs and text that differs from the catalogs; the game requests only manifest paths. T-11-SC: the existing toolchain was used.

## Known Stubs

None.

## Pending human checks (whole phase)

None of these has been done. Fly them in the packaged game (`release/win-unpacked/FSim.exe`), with the radio on.

### Screens

| # | Step | Expected result |
| --- | --- | --- |
| H1 | Read the three CAS cards and briefings, using only the keyboard: tab, toggle the start, Enter, Escape | Text reads well; focus is visible; Enter continues and Escape goes back |
| H2 | View each briefing, its map and the Depot Ridge RESTRICTIONS box at the smallest and largest window sizes | Labels are readable and do not overlap; the page opens at the top |
| H3 | Open each kneeboard and Insert map in flight | Open Field shows "None nearby" and "No restrictions" with no zone; Timber Edge shows the attack-heading wedge and friendlies; Depot Ridge shows altitude, egress and friendlies, all legible |

### Flying each mission

| # | Step | Expected result |
| --- | --- | --- |
| H4 | Fly each of the three cards from the air start with the recommended load | Line 1 about 3 s after the first frame, no browser voice over it; weather and daylight as briefed; no terrain trap on the run in |
| H5 | Fly each card from the runway | Steerpoints, map and card up at once; no JTAC speech until within 3 km of the IP, then line 1 once |
| H6 | Change aircraft on a CAS card and fly it | The jet and its loads work; the A-10's saved choices are unchanged afterwards |
| H7 | Open Field: find and attack the vehicles | They stand in open ground with the gun behind; the third kill brings the success debrief; the difficulty is the lowest of the three |
| H8 | Timber Edge: find the tanks at high and low graphics detail | Findable, with trees behind them; friendlies 700 m west are recognisable |
| H9 | Timber Edge: fly both taskings on one Mixed CAS load, under fire | Finishable without rearming; the missile teams and ZSU-23-4 are dangerous but fair |
| H10 | Depot Ridge: find the depot under BROKEN cloud from the grid and attack with Bombs, leaving defences alive | Visible, finishable within the load; SA-8 difficulty is the highest of the three |
| H11 | Compare friendly orange panels with the zone from the cockpit | Friendlies are told apart from enemy trucks |

### Marks

| # | Step | Expected result |
| --- | --- | --- |
| H12 | Run in on Open Field; watch the red smoke from 5 to 8 km, by eye and through the pod | Clearly red, drifting with the wind, not hidden by the cockpit; the correction matches where it landed |
| H13 | Run in on Timber Edge; enter code 1564 if not preset, use an AGM-65E | The laser is found on a surviving tank and expires after about 60 s |
| H14 | On leg two, watch the white WP | Distinct from red smoke, drifting, visible for about 60 s, correction matches |
| H15 | Let a mark expire with targets alive, turn out and run in again | A new mark each time; none on the way out |

### Radio

| # | Step | Expected result |
| --- | --- | --- |
| H16 | Listen to all four briefs, the mark calls, damage reports and check-fire, in the package with the network off | Intelligible, digits and call signs right, joins between clips not jarring, captions match |
| H17 | Note when "Mark on the way" is heard | Acceptable between brief lines 7 to 9; if not, the mark should wait for the brief to end |
| H18 | Compare a report's "From the smoke" direction and distance with the scene | They match the wreck and the next target; counts and types are right |
| H19 | Say Again during a brief; be interrupted by a missile warning | The brief restarts from line 1; an interrupted line is read again; the mark correction is not repeated by Say Again |
| H20 | Finish a mission at 1x and at 4x time | The last report is heard whole, then the debrief; nothing speaks after it |
| H21 | Start from the runway, take off, return, land and rearm | Tower and ground calls (browser voice), including the rearm call, do not talk over the JTAC. See the note below |

### Winning, losing and rearming

| # | Step | Expected result |
| --- | --- | --- |
| H22 | Damage a friendly without destroying it | One check-fire call; the mission goes on |
| H23 | Destroy a friendly | A neutral feed line with no flash, splash call, sound or replay kill mark; wording reads as a casualty; the mission fails |
| H24 | Drop a bomb inside the friendly zone that harms nothing | No penalty |
| H25 | Die, and separately eject, with a pass open | The report caption is readable; the result is a loss |
| H26 | Run out of stores, fly a real approach to Home, stop with brakes held (the A-10 must settle to 1 m/s), move during the countdown, stop again | HUD line readable; cancels on movement; 10 s later the launch stores are on the jet and the same targets remain |
| H27 | Continue from the success debrief, fly home and land | Free flight, no second report or victory, no rearming |
| H28 | Timber Edge: let the first report finish, then restart the mission | A short pause, new 9-line, map and steerpoints; first results kept; no flight reset; a restart begins at leg one |
| H29 | Fire the gun in any mission | Rounds, effects and sounds as before 11-02 |

### Flagged prohibitions to review

Each has passing tests and is still unreviewed.

| Requirement | Prohibition |
| --- | --- |
| CAS-01 | No procedural, moving or multiplayer encounters |
| CAS-02 | Opening a briefing does not force the aircraft or overwrite saved choices |
| CAS-03 | No radio clearance needed to attack from either start |
| CAS-04 | A friendly casualty is not celebrated or credited |
| CAS-04 | A zone penalty never stands in for actual damage |
| CAS-04 | An empty loadout is not defeat; returning is not a new sortie |
| CAS-07 | Re-tasking does not erase first results or reset the flight |
| JTAC-08 | A surviving target is not left unmarked on renewed ingress |
| JTAC-12 | No unconfirmed damage or miss reported as destroyed |
| JTAC-12 | No dependence on online or runtime synthesized speech |

**Note on the last one:** JTAC speech is all committed clips, and the smoke runs fetched nothing from outside the package. Tower and ground replies still use the browser's speech synthesis, as before Phase 11, and are heard in CAS sorties (departure, landing and the rearm call).

The plan's flagged assumptions also stand for review: tree-line difficulty, one-preset feasibility and friendly-truck recognition (H7 to H11), the 3 s air delay and 3 km IP radius at different speeds (H4, H5), the 3 km second objective and 2 s pause (H28), and mark thresholds, colour and 60 s duration (H12 to H15).

## Self-Check: PASSED

`src/test/casAttack.ts` exists, `release/win-unpacked/FSim.exe` exists, and `6425996`, `9590667`, `927e5d1`, `3a0baa9` and `a5b54dd` are ancestors of HEAD. STATE.md, ROADMAP.md, REQUIREMENTS.md and 11-VALIDATION.md were not edited.
