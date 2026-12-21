---
phase: 08-jtac-9-line-brief-radio-voice
plan: "02"
subsystem: mission
tags: [jtac, nine-line, radio, web-audio, kokoro, input]

requires:
  - phase: 08-jtac-9-line-brief-radio-voice
    provides: RadioVoice queue, radio manifest and offline generator (08-01)
provides:
  - CasBrief model and DEV_TASKING, with derived comms lines, spoken forms and clip ids
  - BriefSequencer with interruption restart, Say Again and delivered-line state
  - CAS Brief (Development) single-player scenario
  - Say Again binding (F6)
  - Nine generated JTAC clips
  - Packaged 9-line check (tools/radio-smoke/brief.cjs)
affects: [08-03, 05-05, 11-cas-missions, 12-jtac-callouts]

actuals:
  tokens: 16746    # chars/4 over added lines from c976e7a to 360e8ba, WAV files excluded
  tasks: 2
  commits: 4       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 4
plan_head_before: c976e7a7992717c23a9d713c27fbe23c7dbc43ed
plan_head_after: 360e8ba46fab4b257c7f1111162bb0c5f25f4517

tech-stack:
  added: []
  patterns:
    - "One authored tasking derives comms text, spoken form and clip id; a test holds the catalog and manifest to it"
    - "Each brief run has its own AbortController, so a replaced run cannot continue"
    - "The brief has its own comms line, separate from the CombatRadio and tower line"

key-files:
  created:
    - src/renderer/mission/cas/Brief.ts
    - src/renderer/mission/cas/BriefSequencer.ts
    - src/renderer/mission/cas/Brief.test.ts
    - src/renderer/mission/cas/BriefSequencer.test.ts
    - src/renderer/public/sounds/radio/jtac.brief_dev_line1.wav to line9.wav
    - tools/radio-smoke/brief.cjs
    - tools/radio-smoke/game.cjs
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/mission/scenarios.ts
    - src/renderer/types/mission.ts
    - src/renderer/types/aircraft.ts
    - src/renderer/input/ControlMapping.ts
    - src/renderer/input/InputManager.ts
    - src/renderer/input/PilotPreferences.ts
    - src/renderer/input/controlsReference.ts
    - tools/tts/catalog.json
    - src/renderer/audio/radioManifest.json
    - scripts/verify-radio-package.cjs

key-decisions:
  - "Say Again is F6 and keyboard only: every letter, digit and standard controller button is taken"
  - "Line 7 of the development tasking is 'no mark, grid only' because marks do not exist until Phase 11"
  - "Grid references are six figures in one 100 km square FS centred on the airbase, easting then northing"
  - "Restrictions and remarks are kneeboard data and are not spoken"
  - "A line counts as delivered when it goes on the air"
  - "Brief lines raise no HUD caption; they have their own comms line"

patterns-established:
  - "Scenario units for a tasking are placed from the tasking's map points"
  - "FlightSession owns one RadioVoice for every voiced producer"

requirements-completed: [JTAC-01, JTAC-04, JTAC-05, JTAC-06, JTAC-07]

coverage:
  - id: D1
    description: "One brief record derives nine comms lines, spoken forms and clip ids that match the generated clips"
    requirement: "JTAC-01"
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/Brief.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Comms text appears one line at a time as each clip starts"
    requirement: "JTAC-04"
    verification:
      - kind: e2e
        ref: "node tools/radio-smoke/brief.cjs#pass 1 draws the nine lines in order"
        status: pass
    human_judgment: false
  - id: D3
    description: "All nine lines play from their own clips in order; an interrupted line restarts and the brief continues"
    requirement: "JTAC-05"
    verification:
      - kind: unit
        ref: "src/renderer/mission/cas/BriefSequencer.test.ts"
        status: pass
      - kind: e2e
        ref: "node tools/radio-smoke/brief.cjs"
        status: pass
    human_judgment: false
  - id: D4
    description: "The nine new clips are intelligible and say their digits, call signs and grid correctly"
    requirement: "JTAC-05"
    verification: []
    human_judgment: true
    rationale: "Nobody has listened to them. The executor cannot hear audio and the packaged check ran muted."
  - id: D5
    description: "Say Again replays the whole brief from line 1, part way through or after it ends"
    requirement: "JTAC-06"
    verification:
      - kind: unit
        ref: "src/renderer/input/InputManager.test.ts#reports Say Again once per press, on F6"
        status: pass
      - kind: e2e
        ref: "node tools/radio-smoke/brief.cjs#say again cuts line 5"
        status: pass
    human_judgment: false
  - id: D6
    description: "Flight and weapon release stay usable while the brief plays"
    requirement: "JTAC-07"
    verification:
      - kind: e2e
        ref: "node tools/radio-smoke/brief.cjs#the gun fired and the jet pitched while a line was on the air"
        status: pass
    human_judgment: false

duration: 18min
completed: 2026-12-21
status: complete
---

# Phase 8 Plan 02: Brief model, spoken sequence and replay Summary

**A development tasking whose nine-line brief is spoken and shown line by line in the packaged game, restarts an interrupted line, and replays on F6.**

## Performance

- **Started:** 2026-12-21T20:39:20Z
- **Completed:** 2026-12-21T20:57:00Z
- **Tasks:** 2 of 2
- **Files:** 31 changed, nine of them WAV clips

## Task Commits

1. **Task 1 (tracer): Deliver the first line from a real development tasking** - `4a30e09` (feat)
2. **Task 2: Complete nine lines and replay behavior** - `98fc8b1` (feat)
3. **Caption fix found in the packaged run** - `b251b8d` (fix)
4. **Packaged 9-line check** - `360e8ba` (test)

## How to start it

Single Player, **CAS Brief (Development)**, Continue to Loadout, pick a jet, Launch Mission. It starts airborne south of IP Copper heading north and the brief begins with the first frame. No enemies, no objectives. Press **F6** to hear it again (remappable under Pilot Settings, "Say again (9-line)"). There is no controller button.

## The nine lines

Speaker `Axe 21`, voice `am_michael`. Clip ids are `jtac.brief_dev_line<n>`.

| Line | Comms text after `Axe 21: ` |
| --- | --- |
| 1 | Line 1. IP Copper |
| 2 | Line 2. Heading 336, offset right |
| 3 | Line 3. Distance 6.2 miles |
| 4 | Line 4. Elevation 430 feet |
| 5 | Line 5. Target is 4 trucks |
| 6 | Line 6. Grid FS 468 625 |
| 7 | Line 7. No mark, grid only |
| 8 | Line 8. Friendlies south west 900 metres |
| 9 | Line 9. Egress south east to IP Copper |

About 29 s of audio. Restrictions (`Final attack heading 300 to 010`, `No overflight 195 to 255 from target, 1500 m`) and remarks (`No known air defences`, `Trucks are parked`) are card data, not spoken.

## Interface for 08-03

```ts
// mission/cas/Brief.ts
interface MapPoint { north: number; east: number }         // metres from the airbase
interface NamedPoint extends MapPoint { name: string }
interface CasBrief {
  id: string; jtac: string
  ip: NamedPoint                                           // line 1, first steerpoint
  offset: 'left' | 'right'
  target: MapPoint & { elevationFt: number; count: number; kind: string; radiusM: number }
  mark: 'none'
  friendlies: MapPoint & { radiusM: number }
  egress: NamedPoint
  finalAttackHeadingDeg: { from: number; to: number }      // clockwise
  restrictedSector: { halfAngleDeg: number; radiusM: number }
  remarks: readonly string[]
}
interface BriefLine {
  number: number; label: string; value: string             // kneeboard row
  text: string; phrase: string; spoken: string; clipId: string
}
DEV_TASKING: CasBrief
briefLines(brief): BriefLine[]
briefRestrictions(brief): string[]
restrictedBearings(brief): { fromDeg: number; toDeg: number; radiusM: number }
mapGrid(point): string                                     // "FS 468 625"; throws outside the square
bearingDeg(from, to): number                               // clockwise from north
distanceM(from, to): number

// mission/cas/BriefSequencer.ts
type BriefRadio = Pick<RadioVoice, 'play' | 'whenIdle'>
MAX_REFUSALS = 3
class BriefSequencer {
  constructor(radio: BriefRadio, onChange?: () => void)
  get brief(): CasBrief | null
  get lines(): readonly BriefLine[]                        // all nine
  get delivered(): readonly BriefLine[]                    // in line order, survives Say Again
  get onAir(): BriefLine | null
  start(brief: CasBrief): void                             // clears delivered state
  sayAgain(): void
  stop(): void
}
```

`ScenarioDescriptor.brief` carries the tasking, so map points are available before any audio. `FlightSession.briefing` is the session's sequencer, or null. `onChange` currently only refreshes the HUD comms lines; 08-03 will need to fan it out.

## Outcome handling

| Radio outcome | Brief does |
| --- | --- |
| `completed` | next line |
| `unavailable` | the text was shown once; next line |
| `interrupted` | waits for `whenIdle()`, restarts the same line |
| `dropped`, `expired`, `superseded` | offers the line up to 3 times, then skips it |
| `cancelled` (not its own abort) | stops: the radio was disposed |

## Verification

Run on 2026-12-21 from the tree at `360e8ba`.

| Step | Result |
| --- | --- |
| `npm run ci` | exit 0; 150 test files, 1685 passed, 1 skipped (42 new) |
| `npm run build`, `npm run dist:win` | exit 0, nothing published |
| `node scripts/verify-radio-package.cjs release/win-unpacked` | `OK: 31 clips verified in source, build and package` |
| `node tools/radio-smoke/brief.cjs` | exit 0, 9 of 9 checks, A-10C, muted and offline |
| `node tools/radio-smoke/run.cjs` | exit 0, 10 of 10 scenarios |
| Existing 22 clips after regeneration | byte-identical |

The packaged check recorded, from the running game:

- **Order:** lines 1 to 9 drawn once each, each clip played to its end. Text appeared 10 to 71 ms after its audio started.
- **Controls:** while line 3 was on the air the A-10C fired 25 to 46 rounds (two runs) and pitched up.
- **Interruption:** line 3 `interrupted`, AWACS call `completed`, line 3 again `completed`, then line 4.
- **Say Again:** during line 5, line 5 `cancelled`, then lines 1 to 9 all `completed`.
- **Session end:** abort to debrief with line 1 on the air cut it off; no clip or text followed in 5 s.

The check's evidence file was written to a session scratch folder and is not kept; rerun the command to reproduce it.

## Threat model

T-08-02 (stale callbacks between taskings) is mitigated: each run has its own `AbortController`, `start` and `stop` abort it, and the session stops the brief on dispose. Tests cover replay, a new tasking, stop during an interruption and radio disposal.

## Decisions Made

See `key-decisions` above.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Friendlies and trucks would have spawned mirrored east to west**
- **Found during:** Task 2, by the asymmetric map test
- **Issue:** `ScenarioSpawner` treats a positive `right` offset as west when heading north.
- **Fix:** The development scenario converts for it. The spawner itself is unchanged (see Issues Encountered).
- **Files modified:** `src/renderer/mission/scenarios.ts`
- **Committed in:** `98fc8b1`

**2. [Rule 1 - Bug] A legacy custom keyboard would have been reset**
- **Found during:** Task 2, conflict check for the new binding
- **Issue:** Saved preferences that already used F6 would fail the duplicate check, which discards every custom key.
- **Fix:** Say Again moves to a free key, as the F3 to F5 actions already do.
- **Files modified:** `src/renderer/input/PilotPreferences.ts`
- **Committed in:** `98fc8b1`

**3. [Rule 1 - Bug] Brief lines appeared twice, once as a CAUTION over the gunsight**
- **Found during:** packaged run screenshot
- **Issue:** Every voiced call raised a priority-2 caption, which the HUD labels CAUTION, and the brief's copies pushed the AWACS caption out.
- **Fix:** JTAC brief lines raise no caption.
- **Files modified:** `src/renderer/FlightSession.ts`
- **Committed in:** `b251b8d`

---

**Total deviations:** 3 auto-fixed (3 bugs).

**Other departures:** `types/mission.ts`, `types/aircraft.ts`, `PilotPreferences.ts`, `controlsReference.ts` and the package verifier changed although not in the plan's file list. The packaged check (`brief.cjs`, with launch code moved to `game.cjs`) is new.

## Issues Encountered

- **Pre-existing: authored scenario offsets are mirrored.** World-anchored missions place their `right` offsets on the opposite side from their waypoints. Logged in `deferred-items.md`; 08-03 should check any map view against spawned positions, not offsets.
- The first packaged run failed one check because a stopped source never reports `ended` once the session closes its audio context. The check now records `stop()`; the game was not at fault.

## Not yet covered

- **Nobody has listened to the nine new clips.** All nine await a human listen.
- **No game event voices an urgent call yet.** Wingman, AWACS and missile calls are still text through `CombatRadio`, so in this build nothing interrupts the brief. 05-05 moves them onto `session.radioVoice`, and the restart then applies. The interruption above was injected through the session's radio.
- The NSIS installer was not installed. Pause during a brief line was not exercised in the package (the radio's pause hold has a unit test).
- An ejected pilot's session keeps the brief running until the debrief.

## User Setup Required

None.

## Next Phase Readiness

08-03 can start: the tasking's points, restrictions and delivered-line state are available as above.

---
*Phase: 08-jtac-9-line-brief-radio-voice*
*Completed: 2026-12-21*

## Self-Check: PASSED

The created files, the nine WAV clips and commits `4a30e09`, `98fc8b1`, `b251b8d` and `360e8ba` were all found.
