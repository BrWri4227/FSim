---
phase: 11-cas-missions
reviewed: 2026-12-23T15:34:33Z
depth: standard
files_reviewed: 26
files_reviewed_list:
  - scripts/verify-radio-package.cjs
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/battlefield/CasMarks.ts
  - src/renderer/entities/EntityManager.ts
  - src/renderer/entities/GroundTarget.ts
  - src/renderer/entities/PlayerAircraft.ts
  - src/renderer/mission/MissionTracker.ts
  - src/renderer/mission/ScenarioSpawner.ts
  - src/renderer/mission/cas/Brief.ts
  - src/renderer/mission/cas/BriefSequencer.ts
  - src/renderer/mission/cas/CasBda.ts
  - src/renderer/mission/cas/CasCalls.ts
  - src/renderer/mission/cas/CasCatalog.ts
  - src/renderer/mission/cas/CasRearm.ts
  - src/renderer/mission/cas/CasRetask.ts
  - src/renderer/mission/scenarios.ts
  - src/renderer/types/mission.ts
  - src/renderer/ui/BriefNavigation.ts
  - src/renderer/ui/CasBriefingScreen.ts
  - src/renderer/ui/LoadoutScreen.ts
  - src/renderer/ui/MissionSelectScreen.ts
  - src/renderer/weapons/BombSystem.ts
  - tools/radio-smoke/brief.cjs
  - tools/radio-smoke/run.cjs
  - tools/tts/generate.py
findings:
  critical: 1
  warning: 5
  info: 1
  total: 7
  necessity: 1
status: issues_found
---

# Phase 11: Code Review Report

**Reviewed:** 2026-12-23T15:34:33Z
**Depth:** standard
**Files Reviewed:** 26
**Status:** issues_found

## Summary

The phase source changed since `fa9c44b` was reviewed, with the main attention on where the plans meet: tick order and mission end, damage-report terminal states, mark expiry across both taskings, rearm, drafts, and friendly deaths.

The serious defect is in mission end. An abort during the final report now yields a success that can be continued, but the abort request is never cleared, so Continue Flying returns to the debrief at once. The other findings are edge cases where plans meet: abort during an ejection, time acceleration against report deadlines, a wrong report on the second tasking, a stale first brief, and enemy fire failing a mission as fratricide.

CR-01, WR-01, WR-02 and WR-03 were reproduced with a temporary vitest file on the existing CAS session harness. The file was removed afterwards; no source was changed. WR-04 and WR-05 are from reading the code only.

No path was found that leaves a CAS mission unable to end. No listener, mesh or audio-controller leak was found. No defect was traced in the rearm restore, the draft handling in `App.ts`, or JTAC laser removal.

## Critical Issues

### CR-01: Continue Flying after an abort during the final report ends the sortie again at once

**File:** `src/renderer/FlightSession.ts:1416-1420` (flag set at `:769`, not reset in `continueFlying` at `:1989-1999`)

**Issue:** Before this phase an abort always ended `aborted`, which has no Continue Flying, so `missionAbortRequested` never needed clearing. The abort branch now returns `success` when `casWon`, and `finishMission` then sets `canContinue: true`.

Trace:
1. Destroy the last briefed target. `casWon` is latched and the report plays.
2. Pause and choose Abort. `missionAbortRequested = true`, `success` is scheduled, and the debrief offers CONTINUE FLYING.
3. `continueFlying()` clears `completionScheduled` but leaves `missionAbortRequested` true.
4. The next tick reaches `if (this.missionAbortRequested)` before anything else and schedules `success` again. The debrief returns 0.5 s later, every time.

Reproduced: two Continue Flying presses produced three results, each `success canContinue=true`. Each pass through `App.enterDebrief` also calls `recordBest` again. Continue Flying (D-04) is unusable for that sortie.

**Fix:**
```ts
continueFlying(): void {
  if (this.disposed) return
  this.missionAccomplished = true
  this.completionScheduled = false
  this.missionAbortRequested = false
  // ...
}
```
Extend `CasOutcome.test.ts` "counts an abort during the last report" to call `continueFlying()`, tick, and expect a single result.

## Warnings

### WR-01: A pilot who ejects and then aborts is awarded the win

**File:** `src/renderer/FlightSession.ts:1416-1420`

**Issue:** The abort branch runs before the tracker is evaluated and checks only `friendlyLost` and `casWon`. A voluntary ejection is not scheduled until the seat is down (`handlePlayerDown`, `:1718-1727`), so `completionScheduled` is still false and the pause menu still accepts Abort. With `casWon` latched, ejecting and then aborting gives `success`. Without the abort, the same sortie ends `ejected`. This contradicts 11-05 ("a loss wins a fatal tie and overtakes a held win"). The success is logged and can set a personal best.

Reproduced: `success canContinue=false` with `ejected = true`.

**Fix:**
```ts
const won = this.casWon ? (this.player.state.ejected ? 'ejected' : 'success') : 'aborted'
this.scheduleMissionEnd(this.missionTracker?.friendlyLost ? 'failure' : won, 0.5)
```

### WR-02: Raising time acceleration while a report plays cuts it off, and can end the mission on it

**File:** `src/renderer/mission/cas/CasBda.ts:351, 365, 373, 393-396` (deadline test at `:189-194`)

**Issue:** `after()` turns real audio seconds into a sim deadline using the rate at the moment of the call. The rate can change at any time from the Insert panel (`FlightDesk.ts:81-84`). A report that starts at 1x with duration `d` gets a deadline of `d + 2` sim seconds. Switch to 4x and that passes after `(d + 2) / 4` real seconds, shorter than the clip for any clip over 0.7 s. `update` then aborts the playback mid-sentence. For the final report it also marks the report heard, so the debrief follows 0.375 real seconds later (`END_PAUSE_SEC` at 4x), or the second tasking's brief starts early. 11-05 decided "playback time limits are scaled by time acceleration"; the scaling holds only if the rate does not change.

Reproduced at 1x (the call is aborted once the sim deadline passes, with no reference to audio time); the rate-change arithmetic is from the code.

**Fix:** Keep the limit in real seconds and count it down with the current rate:
```ts
// Playback: remainingSec replaces deadlineSec
const stepSec = (nowSec - this.nowSec) / Math.max(1, this.deps.simRate?.() ?? 1)
this.nowSec = nowSec
for (const playback of this.pending) {
  playback.remainingSec -= stepSec
  if (playback.remainingSec > 0) continue
  // unchanged
}
```

### WR-03: On the second tasking, destroying a first-tasking defence is reported as "No effect"

**File:** `src/renderer/mission/cas/CasBda.ts:248-250, 255-258`

**Issue:** `hit` and `destroyed` look units up in the current task's roster only. Timber Edge's first-leg ZSU-23-4 and missile teams are still alive on leg two, and they are optional kills the player may well take. A bomb that destroys the ZSU-23-4 opens a pass, but `unit` is undefined, so `otherHit` stays false and the report says "No effect". The call defined for this case is "No targets destroyed", and "No effect" is false.

Reproduced: `Axe 21: No effect. One tank, two trucks remaining` after a HIT and DESTROYED on the leg-one `zsu234`.

**Fix:** Keep enemy ids across taskings, as `friendlies` already does:
```ts
private readonly enemies = new Set<string>()
// startTask
for (const unit of task.roster) if (unit.team === 'RED') this.enemies.add(unit.id)
// hit
if (unit?.role === 'TARGET') pass.damaged.add(unit.id)
else if (this.enemies.has(e.targetId)) pass.otherHit = true
// destroyed, before the `!unit` return
if (!unit) {
  if (this.pass && this.enemies.has(e.targetId)) this.pass.otherHit = true
  return
}
```

### WR-04: The first 9-line can still start after its targets are destroyed on a two-leg mission

**File:** `src/renderer/FlightSession.ts:1335-1337`

**Issue:** 11-05 decided that a held brief does not start once the targets are gone. The only gate for that is `casWon`, which is set for the final tasking alone. On Timber Edge, a pilot who destroys both tanks without having come within 3 km of IP Flint (the tanks are 6.6 km north of it, so this is easy from outside), then passes within 3 km while the damage report or the 2 s pause is running, hears line 1 of the finished tasking over or after its report. Test coverage exists only for Open Field (`CasOutcome.test.ts`, "does not start reading a held brief once the targets are gone").

**Fix:** Expose the condition and use it in the gate:
```ts
// CasBda
get allTargetsDown(): boolean { return this.allDownAtSec !== null }
// FlightSession tick [8]
if (!this.completionScheduled && !this.missionAccomplished && !this.casWon && !this.casBda?.allTargetsDown) {
  this.briefing?.tick(dt, this.briefApproach())
}
```
`startTask` already resets `allDownAtSec`, so the second brief is unaffected.

### WR-05: An enemy round that destroys a friendly truck fails the mission as the player's fratricide

**File:** `src/renderer/FlightSession.ts:836-838`, `src/renderer/mission/MissionTracker.ts:108, 151`

**Issue:** The tracker fails the mission on any confirmed friendly death, whoever caused it. SAM and MANPADS rounds are given every ground unit (`AirDefence.ts:310-314`), and a round that reaches the ground damages any unit in its lethal radius except its launcher (`MissileSystem.ts:664-676`). A missile the player defeats low over the friendlies on Depot Ridge or Timber Edge can therefore destroy a truck. `despawnGround` emits DESTROYED with `friendlyToLocal: true` and the SAM as killer, and the sortie ends `failure` although the player fired nothing. No check-fire is given, since `CasBda` watches only the player's hits. The hit needs a round to strike close to a truck, so it should be rare.

D-14 says "Destroying a friendly unit fails the mission" and the lose condition is named `fratricide`; no document covers enemy fire.

**Fix:** If only the player's fire should count, ignore friendly deaths credited to someone else before recording them:
```ts
if (e.targetKind !== 'GROUND') return
if (e.friendlyToLocal && e.killerId !== null && e.killerId !== LOCAL_PLAYER_SOURCE_ID) return
this.missionTracker?.recordGroundDestroyed(e.targetId)
```
If enemy fire is meant to fail the mission, record that decision in CONTEXT and add a test for it.

## Info

### IN-01: Already-defended-elsewhere — `casLaunchIssue` rechecks what `buildCasMission` already enforces

**File:** `src/renderer/ui/LoadoutScreen.ts:87-93`
**Category:** necessity
**Issue:** It refuses a mission with no task or a non-finite start. Every mission behind a CAS card is a static constant built by `buildCasMission`, which throws on both (`CasCatalog.ts:153, 155-157`) before any screen exists. The only other input is `casStartScenario`, which copies those same starts. 11-03 lists the check under its threat model, so this rests on judgment.
**Fix:** Remove the function and its two call sites, or keep it as a deliberate second layer and say so in its comment.

---

_Reviewed: 2026-12-23T15:34:33Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
