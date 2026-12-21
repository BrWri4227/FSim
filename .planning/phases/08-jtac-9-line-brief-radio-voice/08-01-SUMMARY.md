---
phase: 08-jtac-9-line-brief-radio-voice
plan: "01"
subsystem: audio
tags: [web-audio, kokoro, tts, electron-builder, radio]

requires:
  - phase: 01-foundations-track-seams
    provides: AudioManager radio bus and the baseline CI gate
provides:
  - RadioVoice offline playback queue and radioCalls builders
  - AudioManager.createRadioVoice on the radio and master buses
  - 22 committed radio clips and radioManifest.json
  - Reproducible offline generator (tools/tts)
  - Package verifier and packaged smoke harness
affects: [05-05, 08-02, FDBK-08, FDBK-03, JTAC-05]

actuals:
  tokens: 17776    # chars/4 over added lines from 122d350 to ca36466, WAV files excluded
  tasks: 3
  commits: 2       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 2
plan_head_before: 122d3506d8be22563e168670be469e9e6fcaeebe
plan_head_after: ca36466b5d7f1aa4d0e3969638e97734aaec6051

tech-stack:
  added:
    - "kokoro-onnx 0.6.1 with Kokoro-82M (authoring only, not shipped)"
  patterns:
    - "Radio clips are named only by manifest id; unknown ids play nothing"
    - "Comms text is published when the audio starts"
    - "Queue timing and text-only holds run on the audio clock, so pause holds them"

key-files:
  created:
    - src/renderer/audio/RadioVoice.ts
    - src/renderer/audio/RadioVoice.test.ts
    - src/renderer/audio/radioManifest.json
    - src/renderer/public/sounds/radio/
    - tools/tts/
    - tools/radio-smoke/
    - scripts/verify-radio-package.cjs
  modified:
    - src/renderer/audio/AudioManager.ts
    - tsconfig.json
    - .gitignore

key-decisions:
  - "Radio voices: JTAC am_michael, wingman bm_george, AWACS af_heart, player am_fenrir"
  - "An urgent call cuts off a playing routine call but never another urgent one"
  - "AWACS contact calls are read digit by digit; a value outside 0 to 999 whole numbers makes the call text only"
  - "Callsigns are shown in comms text but not spoken"
  - "ONNX Runtime is seeded before each clip so regeneration is byte-identical"

patterns-established:
  - "One RadioVoice instance is shared by every radio producer"
  - "Packaged checks drive release/win-unpacked over the debugger; no test code ships"

requirements-completed: []  # Plan lists JTAC-05; it completes with 08-02, when all nine brief lines play.

coverage:
  - id: D1
    description: "Offline playback queue with urgency, keyed replacement, expiry, bounded pending work, abort and disposal, and text fallback"
    requirement: "JTAC-05"
    verification:
      - kind: unit
        ref: "src/renderer/audio/RadioVoice.test.ts"
        status: pass
      - kind: automated_ui
        ref: "node tools/radio-smoke/run.cjs (10 scenarios on release/win-unpacked)"
        status: pass
    human_judgment: false
  - id: D2
    description: "22 radio clips and their manifest, present and intact in source, build and unpacked Windows package"
    requirement: "JTAC-05"
    verification:
      - kind: other
        ref: "node scripts/verify-radio-package.cjs release/win-unpacked"
        status: pass
    human_judgment: false
  - id: D3
    description: "Clips are intelligible, the voices distinct and the radio treatment acceptable"
    requirement: "JTAC-05"
    verification:
      - kind: manual_procedural
        ref: "Ten-check listening list in the listening panel (tools/radio-smoke/listen.cmd)"
        status: pass
    human_judgment: true
    rationale: "Only a listener can judge this. The user replied \"Approved\" to the ten-check list."

duration: 22min
completed: 2026-12-21
status: complete
---

# Phase 8 Plan 01: Shared offline radio voice Summary

**An offline radio queue with 22 generated clips in four voices, playing from the packaged Windows renderer, ready for 05-05 and 08-02.**

## Performance

- **Duration:** 22 min, including the wait at the listening checkpoint
- **Started:** 2026-12-21T20:11:35Z
- **Completed:** 2026-12-21T20:33:47Z
- **Tasks:** 3 of 3
- **Files changed:** 36 in the two task commits, 22 of them WAV clips

## Task Commits

1. **Task 1 (tracer): Play one generated clip through the packaged renderer** - `09b5a7e` (feat)
2. **Task 2: Complete clip catalog and radio lifecycle** - `ca36466` (feat)
3. **Task 3: Accept the packaged 05-05 handoff** - human check, no code commit

**05-05 can consume commit `ca36466`** on branch `claude/phase-8-jtac-impl`. It is not pushed or merged.

## Listening verdict

The user's reply to the ten-check listening list was: **"Approved"**.

They did not say whether the network was turned off for the check, so that is not recorded as done.

## Consumer API

```ts
// AudioManager: radio volume, master volume and pause apply; dispose() disposes it
createRadioVoice(present: (start: RadioStart) => void): RadioVoice

// src/renderer/audio/RadioVoice.ts
type RadioSpeaker = 'jtac' | 'wingman' | 'awacs' | 'player'
type RadioPriority = 'routine' | 'urgent'
type RadioOutcome = 'completed' | 'interrupted' | 'unavailable' | 'expired'
  | 'superseded' | 'dropped' | 'cancelled'
interface RadioRequest {
  speaker: RadioSpeaker
  text: string                 // exact comms line, speaker included
  clips: readonly string[]     // manifest ids; empty = text only
  priority?: RadioPriority
  key?: string                 // a newer call with this key replaces a waiting one
  maxAgeSec?: number           // keyed calls default to KEYED_MAX_AGE_SEC (8)
  signal?: AbortSignal
  onStart?: (start: RadioStart) => void
}
interface RadioStart { speaker: RadioSpeaker; text: string; audible: boolean }

class RadioVoice {
  static readonly calls: typeof radioCalls
  play(request: RadioRequest): Promise<RadioOutcome>
  whenIdle(): Promise<void>
  dispose(): void
}

type WingmanCall = 'Fox 2' | 'Guns' | 'Splash one' | 'Hit, ejecting!' | 'Going down!'
radioCalls.wingman(callsign: string, call: WingmanCall): RadioRequest
radioCalls.playerSplashOne(callsign: string): RadioRequest
radioCalls.awacsContact(contact: { bearingDeg: number; rangeNm: number; angelsKft: number }): RadioRequest
radioCalls.awacsIncomingMissile(): RadioRequest

// TEXT_HOLD_SEC = 3, MAX_PENDING = 16 (the oldest routine call is dropped first)
```

The `radioCalls` builders set priority and key, and produce the same comms text `FlightSession` shows today.

## Clip IDs by call class

| Call class | Voice | Priority | Clip IDs |
| --- | --- | --- | --- |
| Wingman shot and kill | `bm_george` | routine | `wingman.fox2`, `wingman.guns`, `wingman.splash_one` |
| Wingman lost | `bm_george` | urgent | `wingman.hit_ejecting`, `wingman.going_down` |
| Player kill | `am_fenrir` | routine | `player.splash_one` |
| AWACS contact | `af_heart` | urgent within 2 nm, key `awacs-contact` | `awacs.bandit_bra`, `awacs.digit_0` to `awacs.digit_9`, `awacs.for`, `awacs.angels` |
| AWACS missile | `af_heart` | urgent | `awacs.incoming_missile` |
| AWACS roadmap example, no caller yet | `af_heart` | caller's choice | `awacs.bandit_nose` |
| JTAC voice sample | `am_michael` | caller's choice | `jtac.sample` |

## Text fallbacks

- The audio is the phrase after the colon, so any wingman or player callsign works. Callsigns are not spoken.
- An AWACS contact with a bearing, range or altitude that is not a whole number from 0 to 999 plays no audio and shows the full line.
- A missing or undecodable clip shows its text once, holds the channel for 3 s and returns `unavailable`.
- Tower and ground replies still use browser speech synthesis and are outside this catalog.

## Build and smoke evidence

Run on 2026-12-21 from the committed tree; the package is stamped `0.2.4+ca36466`.

| Step | Result |
| --- | --- |
| `npm run ci` | exit 0; 148 test files, 1643 passed, 1 skipped (28 tests are new) |
| `npm run build`, `npm run dist:win` | exit 0; `release/win-unpacked/FSim.exe` and `FSim-Setup-0.2.4.exe`, nothing published |
| `node scripts/verify-radio-package.cjs release/win-unpacked` | `OK: 22 clips verified in source, build and package` (repeated after the verdict) |
| Verifier against a damaged scratch copy | reported a deleted, an emptied, an altered and a stray WAV; exit 1 |
| `node tools/radio-smoke/run.cjs` | exit 0; 10 of 10 scenarios, 22 of 22 clips completed |
| Text and audio timing | signal reached the radio bus 26 to 70 ms after each call's text |
| Clip requests | 22, all `file://` inside `app.asar`; no non-local requests |
| Interruption | urgent AWACS call cut the JTAC line off at about 2 s |
| Regeneration | two generator runs were byte-identical |

The smoke harness starts a free flight, takes the packaged `AudioManager` over the debugger, mutes the game and plays through `createRadioVoice()`. It uses a throwaway profile and a dead update feed. Its evidence JSON was written to a session scratch folder and is not kept in the repository; rerun the command to reproduce it. `release/` is git-ignored.

**Not verified:** the NSIS installer was not installed. Pause and the radio volume setting were not exercised in the package (pause has a unit test). Smoke signal levels were measured inside the audio graph, not at the speakers.

## Voice tooling and licences

Model release `model-files-v1.1`, checked by `generate.py` against SHA-256: `kokoro-v1.0.onnx` `beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a`, `voices-v1.0.bin` `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d`. Kokoro-82M is Apache-2.0 and kokoro-onnx is MIT. eSpeak NG and phonemizer are GPL-3.0; they are authoring tools and do not ship. The full table is in `tools/tts/README.md`.

## Notes for 05-05

- `audioManager.play('KILL_CONFIRMED')` speaks "Splash" through browser speech synthesis, because there is no `splash.wav`. Stop that, or it will talk over the radio's "Splash one".
- `FlightSession` still sends every call to `CombatRadio`. Create one `RadioVoice` with `createRadioVoice` and share it between all producers.
- `present` fires at audio onset. `FlightSession` holds `radioText` for a fixed 3 s; a clip can be longer.
- Unlike `CombatRadio`, an urgent call waits behind an urgent call that is already playing.

## Notes for 08-02

- To restart an interrupted line, await `whenIdle()` and call `play` again.
- Cancel a brief run with an `AbortSignal` per run.
- Reveal kneeboard lines from `onStart`. Text-only lines report `audible: false`.
- A keyed AWACS contact waiting behind a long brief line expires after 8 s with no audio and no text, as `CombatRadio` does today.
- Add brief clips to `tools/tts/catalog.json` with speaker `jtac`, then run the generator. The verifier's `REQUIRED` list is fixed, so add any clip that must be present.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Radio wired into AudioManager**
- **Found during:** Task 1
- **Issue:** A standalone player would have ignored radio volume, master volume and pause, and an unused module would not have been in the packaged bundle.
- **Fix:** Added `AudioManager.createRadioVoice` and disposal (file outside the plan's list).
- **Files modified:** `src/renderer/audio/AudioManager.ts`
- **Committed in:** `09b5a7e`

**2. [Rule 3 - Blocking] JSON import not enabled**
- **Found during:** Task 1
- **Issue:** The manifest is imported as JSON.
- **Fix:** Enabled `resolveJsonModule`.
- **Files modified:** `tsconfig.json`
- **Committed in:** `09b5a7e`

**3. [Rule 1 - Bug] Regeneration changed every clip**
- **Found during:** Task 2
- **Issue:** The model draws unseeded random noise, so two runs gave different WAV files.
- **Fix:** Seed ONNX Runtime before each clip's session.
- **Files modified:** `tools/tts/generate.py`
- **Committed in:** `ca36466`

---

**Total deviations:** 3 auto-fixed (1 bug, 1 missing critical, 1 blocking).

**Other departures:** the smoke harness is new in `tools/radio-smoke/`; the player has a fourth voice; `RadioOutcome` has more values than the three the research named; `requirements-completed` is left empty although the plan lists JTAC-05.

## Issues Encountered

One smoke run failed because a test scenario queued a keyed AWACS call behind the 10 s JTAC sample, where it correctly expired. The scenario was fixed; the queue was not changed.

## User Setup Required

None. Regenerating clips needs the environment in `tools/tts/README.md`; building and playing the game does not.

## Next Phase Readiness

- 08-02 can start on this interface.
- 05-05 can start from `ca36466`. FDBK-08 and FDBK-03's spoken splash stay pending until it passes.
- JTAC-05 stays pending until 08-02 plays all nine lines.

## Self-Check: PASSED

The created files, the 22 WAV clips and commits `09b5a7e` and `ca36466` were all found.
