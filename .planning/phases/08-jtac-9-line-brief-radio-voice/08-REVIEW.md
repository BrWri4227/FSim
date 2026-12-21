---
phase: 08-jtac-9-line-brief-radio-voice
reviewed: 2026-12-21T21:31:39Z
depth: standard
files_reviewed: 37
files_reviewed_list:
  - .gitignore
  - scripts/verify-radio-package.cjs
  - src/renderer/FlightSession.ts
  - src/renderer/audio/AudioManager.ts
  - src/renderer/audio/RadioVoice.test.ts
  - src/renderer/audio/RadioVoice.ts
  - src/renderer/audio/radioManifest.json
  - src/renderer/input/ControlMapping.ts
  - src/renderer/input/InputManager.test.ts
  - src/renderer/input/InputManager.ts
  - src/renderer/input/PilotPreferences.test.ts
  - src/renderer/input/PilotPreferences.ts
  - src/renderer/input/controlsReference.ts
  - src/renderer/mission/Excursion.ts
  - src/renderer/mission/cas/Brief.test.ts
  - src/renderer/mission/cas/Brief.ts
  - src/renderer/mission/cas/BriefSequencer.test.ts
  - src/renderer/mission/cas/BriefSequencer.ts
  - src/renderer/mission/scenarios.ts
  - src/renderer/types/aircraft.ts
  - src/renderer/types/mission.ts
  - src/renderer/ui/BriefKneeboard.test.ts
  - src/renderer/ui/BriefKneeboard.ts
  - src/renderer/ui/BriefNavigation.test.ts
  - src/renderer/ui/BriefNavigation.ts
  - src/renderer/ui/FlightDesk.ts
  - src/renderer/ui/HUD.ts
  - tools/radio-smoke/brief.cjs
  - tools/radio-smoke/game.cjs
  - tools/radio-smoke/listen.cmd
  - tools/radio-smoke/page.js
  - tools/radio-smoke/run.cjs
  - tools/tts/README.md
  - tools/tts/catalog.json
  - tools/tts/generate.py
  - tools/tts/requirements.txt
  - tsconfig.json
findings:
  critical: 0
  warning: 3
  info: 5
  total: 8
  necessity: 0
status: issues_found
---

# Phase 8: Code Review Report

**Reviewed:** 2026-12-21T21:31:39Z
**Depth:** standard
**Files Reviewed:** 37 (every non-WAV file in `git diff --name-only 122d350 HEAD` for the scoped paths)
**Status:** issues_found

## Summary

No blocker found. The queue and sequencer hold up when traced by hand. The problems are at the edges of the session and map wiring.

Checked, with no defect found:

- **Races:** dispose during a clip load or a pause, urgent preemption of a loading or playing line, Say Again during an interruption, aborted-run callbacks, and refusal retries.
- **Controls:** the brief never gates flight controls or weapon release. The kneeboard takes no pointer input.
- **Teardown:** abort, restart and dispose all reach `endTasking` or `AudioManager.dispose`, and the steerpoints are removed by identity.
- **Keybindings:** saved keyboards that already use F6 or F7 keep their keys and the new actions move.
- **Map and grid:** north up, east right, sector angles, offset side and easting-then-northing order are consistent.
- **Per-frame work:** the new items are one steerpoint object per frame (`FlightSession.ts:2192`) and the map cue draw while the flight panel is open. Performance is out of scope, so neither is listed.

Targeted vitest (`RadioVoice`, `mission/cas`, `BriefNavigation`, `BriefKneeboard`, `input`): 10 files, 140 tests passed. The full CI run and the game were not run. No necessity findings.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: The brief keeps talking, and F6 restarts it, after the pilot ejects or dies

**File:** `src/renderer/FlightSession.ts:1055`, `src/renderer/FlightSession.ts:1487-1515`

**Issue:** Nothing stops the sequencer when the pilot leaves the jet. `updatePilotOut` does not touch `briefing`, and `if (controls.sayAgain) this.briefing?.sayAgain()` has no `ejected` check. The only stops are `endTasking` in `finishMission` and `dispose`.

Scenario: eject while line 2 is playing. The HUD goes to the ejection view and the kneeboard hides, but Axe 21 reads the remaining lines over the parachute descent, which lasts until the seat is down or Enter is pressed. Pressing F6 then replays all nine lines to a pilot who is out of the aircraft, or dead. `AudioManager.update` deliberately silences own-ship sound once `st.ejected` (`AudioManager.ts:442-453`). The 08-02 summary lists this as not covered.

**Fix:**
```ts
// updatePilotOut, inside the first-time branch
if (player.state.ejected && !this.pilotOutHandled) {
  this.pilotOutHandled = true
  this.briefing?.stop()
  ...
}
// tick step [1]
if (controls.sayAgain && !this.player.state.ejected) this.briefing?.sayAgain()
```
`endTasking` still removes the cues later, because it keys on `taskingNav`. A future respawning tasking would have to call `startBriefing` again.

### WR-02: Clicking the IP on the tasking map selects the off-map Home airfield instead

**File:** `src/renderer/ui/FlightDesk.ts:44-50`

**Issue:** The click handler snaps to any entry of `places` within a fixed 2700 m. That radius was about 7 px on the theatre map (400 m per px). The new tasking view is about 34 m per px, so it is now about 79 px.

Scenario: open the flight panel in CAS Brief (Development) and click the IP square at (north 2000, east 1500). Home at (0, 0) is 2500 m away, so the route becomes `[Home]`, not the IP. Home is below the bottom edge of the framed canvas, so the pilot cannot see what was picked. The status line reads `Home`, the HUD diamond disappears, and autopilot NAV turns for the airfield. The `toWorld` test does not exercise the click handler.

**Fix:** size the snap radius in screen pixels and let the tasking's own points win:
```ts
const snapM = Math.min(2700, 8 * this.view.metresPerPx)
const candidates = [...(this.tasking ? briefSteerpoints(this.tasking) : []), ...places]
this.nav.route = [candidates.find(p => Math.hypot(p.north - north, p.east - east) < snapM)
  ?? { name: 'Direct', north, east }]
```
If a click on an IP or TGT point should keep the HUD diamond, assign it through the same path as `loadSteerpoints`, because the diamond only draws for objects held in `taskingPoints`.

### WR-03: The session, HUD and map wiring can break with every unit test still passing

**File:** `src/renderer/mission/cas/BriefSequencer.test.ts:196-266`, `src/renderer/FlightSession.ts:729`, `:1699`, `:2190-2193`, `:2249`, `src/renderer/ui/FlightDesk.ts:97-113`, `src/renderer/ui/HUD.ts:237-241`, `:920-925`

**Issue:** The session tests call `flight.startBriefing()` and `flight.endTasking()` directly. No test drives the callers. Confirmed by searching the test files, not by mutation. Any of these could be deleted with the unit suite still passing:

- `this.startBriefing()` in `startInternal`, so no brief ever plays.
- `this.endTasking()` in `finishMission` or `dispose`, so the voice and the card outlive the session.
- The `setSuppressed` and `setSteerpoint` lines in `render()`.
- `HUD.drawSteerpoint`, and all of the `FlightDesk` tasking view and click handling. Neither has a test.

`tools/radio-smoke/brief.cjs` covers some of this, but it is manual, needs a packaged build, and is logged as unreliable in `deferred-items.md`. The 08-03 coverage entry D3 ("removed when the tasking ends") rests on the direct call.

**Fix:** add tests that call `finishMission` and `dispose` on a stubbed session with a tasking and assert `briefing.brief === null` and `kneeboard === null`. Extend the tick-order or `startInternal` test to assert the brief starts. Add a `FlightDesk` click test in the framed view, which would also catch WR-02.

## Info

### IN-01: `briefLines` produces wrong speech for values outside the development tasking

**File:** `src/renderer/mission/cas/Brief.ts:122-134`, `:184`

**Issue:** `DIGITS[target.count]` gives "Target is undefined trucks" for 10 or more. `sayDigits` turns "-" into `undefined`, which `join` renders as empty, so a negative elevation is spoken as positive. `sayHundreds(10000)` or more says "undefined thousand". `Brief.test.ts` asks the author to copy `spoken` into the catalog, so the error could be generated into a clip. Only future taskings are affected.

**Fix:** speak the count digit by digit or extend the word list, and throw on unsupported values as `gridDigits` already does.

### IN-02: A successful sortie with a tasking loses it before "Continue Flying"

**File:** `src/renderer/FlightSession.ts:1699`

**Issue:** `finishMission` calls `endTasking` even when `canContinue` is true, and `continueFlying` restores nothing. The brief, steerpoints, map cues and card would be gone. Not reachable now, since `CAS_BRIEF_DEV` has no win conditions. It will be once a scenario has both `brief` and a win condition.

**Fix:** skip `endTasking` when `canContinue`, relying on the pause to hold the audio, and end it on dispose. Or restart it in `continueFlying`.

### IN-03: The scenario briefing hard-codes F6 and F7

**File:** `src/renderer/mission/scenarios.ts:800-801`

**Issue:** The keys can be remapped, and preference migration moves them automatically for some players. The HUD and card use `keyLabel`, but this text then names the wrong key.

**Fix:** drop the key names and refer to "Say Again" and "Kneeboard" in Pilot Settings, or substitute the labels when the text is shown.

### IN-04: Clip load and decode failures are swallowed without a log

**File:** `src/renderer/audio/RadioVoice.ts:354-361`

**Issue:** `.catch(() => null)` and a `null` from `loadClip` fall back to text only, with no diagnostic. A missing or corrupt clip in a build is silent, unlike the warnings `loadSounds` logs.

**Fix:** `console.warn('[Radio] Clip unavailable', path, err)` before returning `null`.

### IN-05: The smoke harness hangs if the game exits mid-check

**File:** `tools/radio-smoke/game.cjs:13-22`, `:40-54`

**Issue:** the debugger socket has no `onclose` handler, so pending `send` calls never settle. `until` awaits the probe, so its timeout cannot fire. A crash during `brief.cjs` or `run.cjs` can leave the script waiting instead of failing and cleaning up.

**Fix:** on `socket.onclose`, reject every entry in `waiting`.

---

_Reviewed: 2026-12-21T21:31:39Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
