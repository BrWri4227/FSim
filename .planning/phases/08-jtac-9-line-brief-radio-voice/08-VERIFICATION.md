---
phase: 08-jtac-9-line-brief-radio-voice
verified: 2026-12-21T21:43:03Z
status: human_needed
score: 9/10 must-haves verified
covered_files:
  - ".gitignore"
  - ".planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md"
  - ".planning/phases/08-jtac-9-line-brief-radio-voice/08-01-SUMMARY.md"
  - ".planning/phases/08-jtac-9-line-brief-radio-voice/08-02-PLAN.md"
  - ".planning/phases/08-jtac-9-line-brief-radio-voice/08-02-SUMMARY.md"
  - ".planning/phases/08-jtac-9-line-brief-radio-voice/08-03-PLAN.md"
  - ".planning/phases/08-jtac-9-line-brief-radio-voice/08-03-SUMMARY.md"
  - "scripts/verify-radio-package.cjs"
  - "src/renderer/FlightSession.ts"
  - "src/renderer/audio/AudioManager.ts"
  - "src/renderer/audio/RadioVoice.test.ts"
  - "src/renderer/audio/RadioVoice.ts"
  - "src/renderer/audio/radioManifest.json"
  - "src/renderer/input/ControlMapping.ts"
  - "src/renderer/input/InputManager.test.ts"
  - "src/renderer/input/InputManager.ts"
  - "src/renderer/input/PilotPreferences.test.ts"
  - "src/renderer/input/PilotPreferences.ts"
  - "src/renderer/input/controlsReference.ts"
  - "src/renderer/mission/Excursion.ts"
  - "src/renderer/mission/cas/Brief.test.ts"
  - "src/renderer/mission/cas/Brief.ts"
  - "src/renderer/mission/cas/BriefSequencer.test.ts"
  - "src/renderer/mission/cas/BriefSequencer.ts"
  - "src/renderer/mission/scenarios.ts"
  - "src/renderer/public/sounds/radio/awacs.angels.wav"
  - "src/renderer/public/sounds/radio/awacs.bandit_bra.wav"
  - "src/renderer/public/sounds/radio/awacs.bandit_nose.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_0.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_1.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_2.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_3.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_4.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_5.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_6.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_7.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_8.wav"
  - "src/renderer/public/sounds/radio/awacs.digit_9.wav"
  - "src/renderer/public/sounds/radio/awacs.for.wav"
  - "src/renderer/public/sounds/radio/awacs.incoming_missile.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line1.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line2.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line3.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line4.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line5.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line6.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line7.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line8.wav"
  - "src/renderer/public/sounds/radio/jtac.brief_dev_line9.wav"
  - "src/renderer/public/sounds/radio/jtac.sample.wav"
  - "src/renderer/public/sounds/radio/player.splash_one.wav"
  - "src/renderer/public/sounds/radio/wingman.fox2.wav"
  - "src/renderer/public/sounds/radio/wingman.going_down.wav"
  - "src/renderer/public/sounds/radio/wingman.guns.wav"
  - "src/renderer/public/sounds/radio/wingman.hit_ejecting.wav"
  - "src/renderer/public/sounds/radio/wingman.splash_one.wav"
  - "src/renderer/types/aircraft.ts"
  - "src/renderer/types/mission.ts"
  - "src/renderer/ui/BriefKneeboard.test.ts"
  - "src/renderer/ui/BriefKneeboard.ts"
  - "src/renderer/ui/BriefNavigation.test.ts"
  - "src/renderer/ui/BriefNavigation.ts"
  - "src/renderer/ui/FlightDesk.test.ts"
  - "src/renderer/ui/FlightDesk.ts"
  - "src/renderer/ui/HUD.ts"
  - "tools/radio-smoke/brief.cjs"
  - "tools/radio-smoke/game.cjs"
  - "tools/radio-smoke/listen.cmd"
  - "tools/radio-smoke/page.js"
  - "tools/radio-smoke/run.cjs"
  - "tools/tts/README.md"
  - "tools/tts/catalog.json"
  - "tools/tts/generate.py"
  - "tools/tts/requirements.txt"
  - "tsconfig.json"
covered_digest: "v4:sha256:6089d6bb3c2eeb3ce9901ce6e7ff8500702da3920b9f13cf08a28cdce420426e"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "In the packaged build (release/win-unpacked/FSim.exe), fly 'CAS Brief (Development)' with sound on and listen to all nine lines, comparing each with the comms text. Press F6 once during the brief."
    expected: "Each jtac.brief_dev_line1..9 clip says what its text says and is understandable through the radio filter, in particular 'I P Copper', heading three three six, six point two miles, grid Foxtrot Sierra four six eight six two fife, and niner hundred metres. F6 restarts at line 1."
    why_human: "Nobody has listened to these nine clips. The 08-01 approval covered the wingman, AWACS, player and JTAC sample clips only. Tests and the package verifier check which file plays and its bytes, not what is audible."
---

# Phase 8: JTAC 9-Line Brief & Radio Voice Verification Report

**Phase Goal:** A CAS tasking produces a JTAC 9-line that the player hears, reads line by line, and can review on a kneeboard and the map, all derived from one data model. Until Phase 11's missions exist, this is demonstrated on a development CAS tasking that uses existing ground targets.
**Verified:** 2026-12-21T21:43:03Z
**Status:** human_needed
**Re-verification:** No, initial verification

**MVP mode note:** ROADMAP marks this phase `mode: mvp`, but the goal is not a user story (`user-story.validate` returns `valid: false`). This report therefore has no User Flow Coverage table and verifies the goal and success criteria goal-backward, as requested. No earlier phase report applied the MVP framing. Run `/gsd-mvp-phase 8` first if that table is wanted.

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC1: the JTAC speaks all nine lines with radio-filtered, offline-generated clips that ship with the app, and each appears as text in time with the voice | ? UNCERTAIN (listening) | Mechanics verified. `FlightSession.ts:729` starts the brief and `:1428` puts the on-air line on the HUD. `tools/tts/generate.py` band-limits to 300 to 3600 Hz; the nine WAVs measure under 1% of energy above 4.5 kHz. The package verifier reports 31 clips OK. In `final-brief.json` all nine play to the end in order and text is drawn 14 to 50 ms after audio onset. What the clips audibly say is unheard. |
| 2 | SC2 and D-06: kneeboard shows nine lines, remarks and restrictions, fills in as delivered, stays for review, and agrees with text and voice through one model | ✓ VERIFIED | `Brief.ts` `briefLines` is the single source for text, spoken form, clip id and card value. `Brief.test.ts` fails if `catalog.json` or `radioManifest.json` disagree. `BriefKneeboard.test.ts` covers progressive fill, review through Say Again and reset. F7 wired at `FlightSession.ts:1064`. Screenshots `02-kneeboard-partway.png` and `09-small-cockpit.png`. |
| 3 | SC3 and D-04: a key replays the brief from line 1 | ✓ VERIFIED | F6 to `sayAgain` (`FlightSession.ts:1063`). Tests "abandons the run part way and reads the whole brief from line 1" and "reads it again after the brief has finished" pass. Packaged run cuts line 5 and restarts at line 1. |
| 4 | SC4 and D-05: Line 6 grid on map and HUD; map shows IP, ingress and offset side, target area, friendly zone, egress and restricted sector; IP and target load as steerpoints at tasking start | ✓ VERIFIED | `FlightSession.ts:739-749` loads cues before the first line. `BriefNavigation.ts` draws each cue and `FlightDesk.ts:160` calls it. Screenshot `03-map-tasking.png` shows `TGT GRID FS 468 625`, the labelled cues and the IP diamond. Tests tie the cues to the spawned units. See developer note 1. |
| 5 | SC5: the player can attack at any time; the brief never gates on a clearance | ✓ VERIFIED | The sequencer touches only the radio. No weapon or control code reads `briefing`. In the packaged run the gun went from 1174 to 1130 rounds and the jet pitched while line 3 was on the air. |
| 6 | D-01: packaged wingman, AWACS and player Splash one clips play through the shared interface | ✓ VERIFIED | `final-run.log` shows them audible from `app.asar`, with no non-local requests. |
| 7 | D-02: urgent calls preempt, stale updates expire, unavailable audio keeps speaker and phrase text | ✓ VERIFIED | `RadioVoice.test.ts` "lets an urgent call cut off a routine one", "drops keyed and deadlined calls that waited too long", and `BriefSequencer.test.ts` "shows that line as text once and carries on" pass. |
| 8 | D-07 and D-08: distinct JTAC, wingman and AWACS voices; light radio treatment keeps digits intelligible | ✓ VERIFIED | Manifest voices am_michael, bm_george, af_heart; test and verifier enforce one distinct voice each. User approved the 08-01 listening check. Brief clips are covered by truth 1. |
| 9 | D-03: an interrupted line restarts and the brief continues in order | ✓ VERIFIED | Test "cuts the line, then restarts it from the beginning and carries on in order" passes. Packaged run shows line 3 cut, the urgent call, line 3 again, then 4. See developer note 2. |
| 10 | Stale cues and audio are removed when the tasking or session ends | ✓ VERIFIED | `endTasking` at `FlightSession.ts:1710` and `:2257`; brief stops on ejection or death at `:1500`. Tests "ends the tasking at the debrief when %s", "ends the tasking when the session is disposed" and "goes quiet when the pilot is out of the jet" pass. |

**Score:** 9/10 truths verified (0 present, behavior-unverified)

### Required Artifacts

`verify.artifacts` passed for all three plans. The rest were traced by hand.

| Artifact | Status | Details |
|----------|--------|---------|
| `src/renderer/audio/RadioVoice.ts` | ✓ VERIFIED | Substantive; created at `FlightSession.ts:412` |
| `src/renderer/mission/cas/Brief.ts`, `BriefSequencer.ts` | ✓ VERIFIED | Used by session, scenario, kneeboard and navigation |
| `src/renderer/ui/BriefKneeboard.ts`, `BriefNavigation.ts` | ✓ VERIFIED | Used by session, HUD and flight panel |
| `radioManifest.json` and `public/sounds/radio/` | ✓ VERIFIED | 31 tracked WAVs; hashes match in source, build and package |
| `CAS_BRIEF_DEV` in `scenarios.ts` | ✓ VERIFIED | Listed in `SCENARIO_CATALOG`, so it is in single-player mission select |

### Key Link Verification

The plans declare no `must_haves.key_links`, so these were derived.

| From | To | Via | Status |
|------|----|-----|--------|
| Scenario | Sequencer | `startInternal` to `startBriefing` | WIRED |
| Sequencer | Radio and package clips | `play` with `clipId`; `loadClip` over the sound base paths | WIRED |
| Sequencer | HUD text and kneeboard | `onChange`, `onAir`, `delivered` | WIRED |
| Input | Say Again and kneeboard | `InputManager` edges to `tick` | WIRED |
| Tasking | Map, HUD and navigator | `setTasking`, `showTasking`, `nav.route` | WIRED |

### Data-Flow Trace (Level 4)

`DEV_TASKING` feeds `briefLines` (text, speech, card), `briefNavigation` (map, HUD, steerpoints) and the scenario's unit positions. ✓ FLOWING. The four truck offsets are written separately from `target.count`; `Brief.test.ts` guards the match.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full test suite (run once) | `npx vitest run` | 153 files; 1729 passed, 1 skipped | ✓ PASS |
| Typecheck | `npm run typecheck` | no errors | ✓ PASS |
| Package clips | `node scripts/verify-radio-package.cjs release/win-unpacked` | 31 clips OK | ✓ PASS |
| Packaged brief | `final-brief.json` (not rerun; launching takes over the desktop) | nine checks passed | ✓ PASS |

### Probe Execution

No probes declared. Skipped.

### Requirements Coverage

All nine phase IDs appear in PLAN frontmatter and in REQUIREMENTS.md under Phase 8. None is orphaned.

| Requirement | Plan | Status | Evidence |
|-------------|------|--------|----------|
| JTAC-01 one data model | 08-02 | ✓ SATISFIED | `CasBrief`, truths 2 and 4 |
| JTAC-02 grid on map and HUD | 08-03 | ✓ SATISFIED | truth 4 |
| JTAC-03 kneeboard | 08-03 | ✓ SATISFIED | truth 2 |
| JTAC-04 timed comms text | 08-02 | ✓ SATISFIED | truth 1 timing evidence |
| JTAC-05 offline voice clips | 08-01, 08-02 | ? NEEDS HUMAN | clips ship and play; the nine lines are unheard |
| JTAC-06 Say Again | 08-02 | ✓ SATISFIED | truth 3 |
| JTAC-07 briefing only | 08-02 | ✓ SATISFIED | truth 5 |
| JTAC-15 map cues | 08-03 | ✓ SATISFIED | truth 4 |
| JTAC-16 steerpoints | 08-03 | ✓ SATISFIED | truth 4 |

### Anti-Patterns Found

No `TBD`, `FIXME`, `XXX`, `TODO` or placeholder markers in the phase's changed files. No blockers.

### Developer Notes (not gaps)

1. The map draws the no-overfly sector. It does not draw the final attack heading window (300 to 010), which is on the kneeboard only. `research/FEATURES.md` speaks of "restriction sectors" in the plural. Say so if the window should be on the map too.
2. In the shipped build no game event interrupts the brief; the D-03 path was exercised by test and harness. Plan 05-05 owns moving wingman and AWACS calls onto `RadioVoice`. The tower reply to a Home/End crew request uses OS speech synthesis and can talk over the JTAC.
3. `brief.mark` is not read; line 7 is fixed text while `'none'` is the only mark. Phase 11 has to change this.
4. `deferred-items.md` holds two open items: the mirrored `ScenarioSpawner` offsets (the dev tasking compensates) and the flaky `brief.cjs` on a desktop in use.

The screenshots come from the 08-03 build. `08245d4` changed flight panel click handling, not map, HUD or card drawing.

### Human Verification Required

#### 1. Listen to the nine brief lines

**Test:** In `release/win-unpacked/FSim.exe`, fly "CAS Brief (Development)" with sound on. Compare each spoken line with the comms text, and press F6 once during the brief.
**Expected:** All nine are understandable and match, including "I P Copper", the heading, distance, grid and friendlies distance digits. F6 restarts at line 1.
**Why human:** Only the 08-01 wingman, AWACS, player and JTAC sample clips have been heard.

### Gaps Summary

No gaps. The model, voice queue, sequencer, kneeboard, map, HUD and steerpoints exist, are wired and are tested. The one open item is whether the nine generated clips sound right.

---

_Verified: 2026-12-21T21:43:03Z_
_Verifier: Claude (gsd-verifier)_
