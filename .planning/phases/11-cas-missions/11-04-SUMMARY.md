---
phase: 11-cas-missions
plan: "04"
subsystem: battlefield
tags: [cas, jtac, red-smoke, ingress, radio, tts]

requires:
  - phase: 11-01
    provides: CasTask with roster, target ids and a red smoke 9-line
  - phase: 11-03
    provides: BriefSequencer held until the IP, IP_ARRIVAL_M, CAS starts
  - phase: 08
    provides: RadioVoice, radioManifest.json and the offline generator
provides:
  - Red smoke on Open Field when the jet heads in, with "Mark on the way", "Mark on top" and the correction
  - A new mark on a later run once the smoke has burnt out
  - Composed JTAC calls from reusable clips
  - cas11.json, read by the generator beside catalog.json
  - Bundled speech for the Open Field 9-line and the mark calls
  - A shared CAS session test harness
affects: [11-05, 11-06, 11-08, 11-09]

actuals:
  tokens: 16773    # chars/4 over added lines from e2bd774 to f1cf3c6, WAV files excluded
  tasks: 3
  commits: 6       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 6
plan_head_before: e2bd7748bfc64631ec6ee4aa136529436b91a257
plan_head_after: f1cf3c632cf284ae63ad3ab7ac9b7f54272fdfe3

tech-stack:
  added: []
  patterns:
    - "A short call is built from parts that each carry comms text, spoken form and clip id"
    - "A JTAC effect runs at tick slot [6] and puts its calls on the radio at [8]"

key-files:
  created:
    - src/renderer/battlefield/CasMarks.ts
    - src/renderer/mission/cas/CasCalls.ts
    - src/renderer/mission/cas/CasMarks.test.ts
    - src/renderer/mission/cas/CasRadio.test.ts
    - src/test/casSession.ts
    - tools/tts/cas11.json
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/audio/radioManifest.json
    - src/renderer/public/sounds/radio/
    - tools/tts/generate.py
    - tools/tts/README.md

key-decisions:
  - "A run starts within 30 degrees of the target and ends past 50, or on touching the ground"
  - "The smoke takes 4 sim seconds to land, 60 to 150 m from the aimpoint, and burns for 60"
  - "Offsets are called to the nearest 50 m; under 25 m no direction is given"
  - "Mark on top and the correction are one transmission"
  - "Mark calls show on the comms line only, with no HUD caption, like the brief"

patterns-established:
  - "CAS clips are authored in tools/tts/cas11.json; CasRadio.test.ts holds it equal to what the game can say"

requirements-completed: []

coverage:
  - id: D1
    description: "A run heading in from the IP gets one ordered pair of calls, red smoke on the ground drifting with the wind, and the correction measured from where it landed"
    requirement: JTAC-08
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasMarks.test.ts#the first inbound run of an Open Field sortie"
        status: pass
    human_judgment: true
    rationale: "The smoke has not been seen in the game."
  - id: D2
    description: "A faded mark is restored on a new run; thresholds, pause, dead aimpoints, the 150 m limit, ejection, disposal and interrupted calls"
    requirement: JTAC-08
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasMarks.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.tickOrder.test.ts#marks at [6]"
        status: pass
    human_judgment: false
  - id: D3
    description: "The nine lines and every reachable mark call play from committed clips; missing audio leaves the full text"
    requirement: CAS-01
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/CasRadio.test.ts"
        status: pass
    human_judgment: true
    rationale: "Nobody has listened to the new clips."

duration: 9min
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 04: Red smoke mark and Open Field speech Summary

**Axe 21 now marks Open Field with red smoke as the jet heads in, gives the correction from where it landed, marks again on a later run once it has burnt out, and speaks the 9-line and mark calls from bundled clips.**

## Performance

- **Duration:** about 9 min from the first test commit (00:26 UTC) to the last code commit (00:34 UTC); context reading before that was not timed
- **Tasks:** 3 of 3

## Task Commits

| Task | RED | GREEN |
|------|-----|-------|
| 1 First inbound run (tracer) | `8ed5ab1` | `6a05ad3` |
| 2 Repeat runs | `8965455` | `394a08d` |
| 3 Bundled speech | `b509129` | `f1cf3c6` |

Tracer gate: `npm run test -- CasMarks` passed again after `6a05ad3`, before Task 2.

## Preconditions

Task 3: the model files were in `tools/tts/models/` and matched the recorded hashes (the generator checks them). Python with the pinned packages ran read-only from the `phase-8-jtac-impl` worktree with `-I -B`. Nothing was installed or downloaded.

## Public interfaces for later plans

```ts
// battlefield/CasMarks.ts
export const MARK_TRANSIT_SEC = 4, SMOKE_SEC = 60, MAX_MARK_OFFSET_M = 150
export const INGRESS_ENTER_DEG = 30, INGRESS_RESET_DEG = 50
interface CasJet { positionNED; velocityNED; airborne: boolean }
interface MarkableUnit { entityId: string; state: { positionNED; destroyed: boolean } }
interface CasMarksDeps {
  scene: THREE.Scene
  radio: BriefRadio                              // play, whenIdle
  onText: (start: RadioStart) => void
  scatter?: (aim: MapPoint, seed: string) => MapPoint }
new CasMarks(task: CasTask, deps)                // one per task
marks.update(dt, jet | null, liveUnits, line7Delivered)   // tick [6]; null jet: nobody to mark for
marks.transmit()                                 // tick [8]
marks.dispose()                                  // no more smoke, calls withdrawn

// mission/cas/CasCalls.ts
interface CallPart { clipId; phrase; spoken }
interface CallSentence { phrase: string; parts: readonly CallPart[] | null }   // null: text only
interface CasCall { text: string; clips: string[] }
MARK_ON_THE_WAY, MARK_ON_TOP, FROM_MARK          // CallPart
CAS_CALL_PARTS                                   // every part; all must be in cas11.json
DISTANCE_STEP_M = 50
sentence(part): CallSentence
offsetSentence(reference, from: MapPoint, to: MapPoint): CallSentence | null   // null when they coincide
jtacCall(jtac, ...sentences): CasCall

// mission/cas/Brief.ts now exports COMPASS and compass(deg)
// FlightSession: private presentJtacCall(start) puts a JTAC call on the comms line
// src/test/casSession.ts: launchSortie(scenario), fakeRadio(), stubBrowser(), settle(), DT, Sortie
```

Clip ids: `jtac.mark_on_the_way`, `jtac.mark_on_top`, `jtac.from_mark`, `jtac.dir_<point>` (8, underscores for spaces), `jtac.m_50`, `m_100`, `m_150`, `jtac.brief_open_field_line1` to `line9`.

### Notes by plan

- **11-05:** "From the smoke, ..." needs a `FROM_SMOKE` part and longer entries in `DISTANCES`, both listed in `CAS_CALL_PARTS`, then `cas11.json` and a regeneration. A distance with no entry is shown as "<n> metres" and the whole call is text only. Count and unit-type parts fit the same `CallPart` and `jtacCall` shape.
- **11-06:** `mark: 'none'` already does nothing in `CasMarks`.
- **11-08:** `CasMarks` handles red smoke only and does not touch `battlefield/Marks`; the laser arm needs `Marks` added to its deps, and WP its own effect. Dispose the old instance and build one for the new task. The IP latch starts false in a new instance, so "a closing approach already underway on assignment" needs a way to set it.
- **11-09:** `CasRadio.test.ts` requires `cas11.json` to equal `CAS_CALL_PARTS` plus Open Field's lines. Add the other taskings' lines to that list.

## Verification

Run on 2026-12-22.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation, with a temporary no-op `CasMarks` | 5 failed on behaviour, 2 negative cases passed |
| Task 2 tests before implementation | 17 failed, on behaviour or a missing abort signal |
| Task 3 tests before implementation | 4 failed; `Brief.test.ts` could not load without `cas11.json` |
| `npm run test -- CasMarks FlightSession.tickOrder` | 43 passed |
| `npm run test -- CasRadio RadioVoice` | 2 files, 37 passed |
| Full `vitest run` | 166 files, 2035 passed, 1 skipped |
| `npm run typecheck`, `npm run lint` | exit 0 |
| Generator | 55 clips; the 32 committed before are byte-identical; a second run was identical; an id in both catalogs exits 1 |
| `verify-radio-package.cjs` with no package | no source or manifest problem; 25 problems, all for the absent package and a stale `dist-electron` |
| `npm run ci`, `npm run build`, `npm run dist:win`, `tools/radio-smoke` | not run |

The new clips are 23 files, about 1.9 MB. Their lengths, levels and hashes are checked. **They have not been listened to.** The first one was resolved and played through `RadioVoice` on a stub audio context before the rest were generated.

`tools/radio-smoke` was read, not run: `run.cjs` plays every manifest entry and `combat.cjs` matches by id, so neither depends on the clip count.

## Deviations from Plan

1. **[Rule 3] Files outside `files_modified`.** `CasCalls.ts` (one source for comms text and clip ids), `Brief.ts`, `Brief.test.ts` (Open Field added to `TASKINGS`), `generate.py`, the README, and `src/test/casSession.ts`, into which the launch harness of `CasStarts.test.ts` moved.
2. **[Rule 2] Text for mark calls.** `presentRadio` shows nothing for JTAC calls, because the brief has its own comms line. Mark calls now go to the comms line through `presentJtacCall`, or the correction would be audio only.
3. **[Rule 2] Interrupted calls.** A mark call cut off by an urgent one is repeated, unless a later call has replaced it.
4. **`battlefield/Marks`.** The plan links it for shared mark ownership. It is a laser spot registry, so red smoke writes nothing to it.
5. **Restrictions and remarks are not spoken**, as Phase 8 designed. Open Field has no restrictions.
6. **Test corrections.** The smoke height expectation now includes the 1 m the puffs start above the ground (`6a05ad3`). Two disposal tests ended the sortie before any tick had made a call; a tick was added (`394a08d`).

Wire files and the protocol are unchanged.

## Threat model

T-11-04: an aimpoint or landing point that is not finite makes no mark, a landing point is held within 150 m, one request is pending at a time, puffs go into the shared scene fields, and disposal stops emission and withdraws calls. T-11-SC: nothing was installed.

## Known Stubs

None.

## Pending manual checks

- Listen to the brief and the mark calls. The calls are joined from parts, so pauses and intonation matter.
- In the game: smoke colour, size at 5 to 8 km, drift direction, cockpit occlusion, the pod view and voice timing.
- **Radio order.** "Mark on the way" is sent as soon as Line 7 is on the air, as planned, so it and "Mark on top" can be heard between Lines 7, 8 and 9. If that sounds wrong, hold the mark until the brief has been read.
- The correction stays on the comms line only while it is spoken (at least 3 s), and Say Again repeats the 9-line only.
- Package check: build, `verify-radio-package.cjs` and `tools/radio-smoke/run.cjs`.

## Requirements

`requirements-completed: []`.

- **JTAC-08** partly: red smoke only. Laser and WP are 11-08; coordinates only is 11-06.
- **CAS-01** partly: the first mission now has its mark and speech; the other two missions do not exist yet.

The plan's prohibition (no surviving target left without its mark on renewed ingress) has passing tests for red smoke and stays flagged for manual review.

## Self-Check: PASSED

`CasMarks.ts`, `CasCalls.ts`, `CasMarks.test.ts`, `CasRadio.test.ts`, `casSession.ts` and `cas11.json` exist, and commits `8ed5ab1`, `6a05ad3`, `8965455`, `394a08d`, `b509129` and `f1cf3c6` are ancestors of HEAD.
