---
phase: 13-multiplayer-integration
reviewed: 2026-12-23T22:04:23Z
depth: standard
files_reviewed: 75
files_reviewed_list:
  - docs/dedicated-server.md
  - src/renderer/FlightSession.test.ts
  - src/renderer/FlightSession.ts
  - src/renderer/battlefield/AirDefence.teams.test.ts
  - src/renderer/battlefield/AirDefence.test.ts
  - src/renderer/battlefield/AirDefence.ts
  - src/renderer/combat/CombatEvents.ts
  - src/renderer/combat/DamageTable.ts
  - src/renderer/combat/combatBoundary.test.ts
  - src/renderer/data/aircraft/catalog.ts
  - src/renderer/data/aircraft/rosterCompleteness.test.ts
  - src/renderer/data/hardpoints/presetStores.test.ts
  - src/renderer/data/hardpoints/presetStores.ts
  - src/renderer/data/weapons/netStores.ts
  - src/renderer/data/weapons/stationLoadout.ts
  - src/renderer/entities/EntityManager.combatEvents.test.ts
  - src/renderer/entities/EntityManager.ts
  - src/renderer/entities/GroundTarget.ts
  - src/renderer/entities/NetworkAircraft.a10c.test.ts
  - src/renderer/entities/PlayerAircraft.ts
  - src/renderer/mission/MissionTracker.ts
  - src/renderer/mission/ScenarioSpawner.ts
  - src/renderer/mission/a10cScenarios.test.ts
  - src/renderer/mission/groundPlacement.test.ts
  - src/renderer/mission/groundPlacement.ts
  - src/renderer/mission/groundWar.test.ts
  - src/renderer/mission/groundWar.ts
  - src/renderer/mission/scenarios.ts
  - src/renderer/mission/spawnRules.ts
  - src/renderer/network/A10Lobby.integration.test.ts
  - src/renderer/network/AirDefenceHits.integration.test.ts
  - src/renderer/network/BattlefieldSync.test.ts
  - src/renderer/network/BattlefieldSync.ts
  - src/renderer/network/CombatBatcher.test.ts
  - src/renderer/network/CombatBatcher.ts
  - src/renderer/network/FullSession.integration.test.ts
  - src/renderer/network/GroundFire.integration.test.ts
  - src/renderer/network/GroundHits.integration.test.ts
  - src/renderer/network/GroundScore.integration.test.ts
  - src/renderer/network/GroundWar.integration.test.ts
  - src/renderer/network/Handover.integration.test.ts
  - src/renderer/network/HitRate.integration.test.ts
  - src/renderer/network/LethalHits.integration.test.ts
  - src/renderer/network/MultiplayerClient.test.ts
  - src/renderer/network/MultiplayerClient.ts
  - src/renderer/network/MultiplayerSession.integration.test.ts
  - src/renderer/network/RemoteGroundFire.test.ts
  - src/renderer/network/RemoteGroundFire.ts
  - src/renderer/network/Respawn.integration.test.ts
  - src/renderer/ui/HUD.ts
  - src/renderer/ui/HUDElements/Scoreboard.test.ts
  - src/renderer/ui/HUDElements/Scoreboard.ts
  - src/renderer/ui/MatchEndScreen.ts
  - src/renderer/ui/MultiplayerLobbyScreen.ts
  - src/renderer/weapons/BombSystem.ts
  - src/renderer/weapons/GunSystem.ts
  - src/renderer/weapons/MissileSystem.ts
  - src/renderer/weapons/RocketSystem.ts
  - src/renderer/weapons/combatEvents.weapons.test.ts
  - src/renderer/weapons/groundRules.limits.test.ts
  - src/server/GameServer.test.ts
  - src/server/GameServer.ts
  - src/server/GroundLedger.test.ts
  - src/server/GroundLedger.ts
  - src/shared/combat/groundRules.test.ts
  - src/shared/combat/groundRules.ts
  - src/shared/network/MultiplayerTypes.ts
  - src/shared/network/serialization.ts
  - src/shared/network/validation.test.ts
  - src/shared/network/validation.ts
  - src/test/coopGame.ts
  - src/test/defenceGame.ts
  - src/test/droppableLink.ts
  - src/test/groundGame.ts
  - src/test/multiplayerClients.ts
findings:
  critical: 1
  warning: 2
  info: 1
  total: 4
  necessity: 0
status: issues_found
---

# Phase 13: Code Review Report

**Reviewed:** 2026-12-23T22:04:23Z
**Depth:** standard
**Files Reviewed:** 75
**Status:** issues_found

## Summary

Reviewed what phase 13 changed. The server's epoch, role, team and range checks on the new messages held up, and no path was found by which client input could throw in the server or grow its state without limit. The defects are in how a flight that stays up, or a client that stays connected, carries over from one match or screen to the next.

Coverage: production code was read in full or through the phase diffs. Test files and helpers were only searched for assertions that cannot fail, not read line by line. None was confirmed. No tests or builds were run, so every finding rests on reading the code. Items under "Open points" in `13-19-SUMMARY.md` are not repeated.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: A flight left up from the last scenario keeps the battlefield and breaks the next match

**File:** `src/server/GameServer.ts:244-246`, `src/server/GameServer.ts:318-351`, `src/renderer/FlightSession.ts:2469`, `src/renderer/FlightSession.ts:2656-2672`

**Issue:** The battlefield stays with its owner while the server holds a state for him. `startMatch` does not clear states or re-elect, and nothing takes a pilot out of a flight when a new match starts: the end-of-match screen is closed only by its own buttons, and the flight goes on ticking and sending state behind it. A flight's scenario is fixed when it is launched.

Failure scenario:

1. A Dogfight ends. The host, who runs the battlefield, presses REMATCH and goes to the lobby. The role passes to pilot B, who is still on the end screen.
2. The host picks Ground War and starts the match. B has not clicked anything. The host launches, but B keeps the role.
3. B's game calls `groundPlacements(DOGFIGHT)`, which is empty, so no unit list is ever sent.
4. The server's ledger stays empty. Every ground hit is dropped, so no unit can be destroyed. Air defences are off in every Ground War game (`setGroundDefenceEnabled(this.isSimulator())` is false there), and B's game has no units. This lasts until B leaves.

The same happens with a pilot who used LAUNCH PRACTICE before the host changed the scenario. In the other direction (a Ground War flight left up into a Dogfight), B's air defences go on engaging the Dogfight pilots with tracers and missile warnings that can do no damage.

**Fix:** Take a flight that does not belong to the running match out of the air, for example in `FlightSession` before the role is acted on:

```ts
const { phase } = this.multiplayer.getMatchState()
const scenarioId = this.multiplayer.getMatchConfig().scenarioId ?? DEFAULT_MATCH_SCENARIO_ID
if (phase === 'LIVE' && (this.matchEndScreen || scenarioId !== this.scenario.id)) {
  this.leaveToLobby('aborted')  // returns the pilot to the lobby, which hands the role on
  return
}
```

`leaveToLobby` disposes the session synchronously, so the rest of the tick must also stop (`if (this.disposed) return`). If the pilot should stay on the end screen, call `returnToLobby()` and stop sending state instead, since the next state would take the role again. Add a test in which the role holder is on the end screen while the host starts a different scenario.

## Warnings

### WR-01: Outside a live match, Ground War units cannot be destroyed and only the battlefield owner takes ground fire

**File:** `src/renderer/FlightSession.ts:2658`, `src/renderer/FlightSession.ts:2217`, `src/server/GameServer.ts:409-416`, `src/server/GameServer.ts:807`, `src/renderer/ui/MultiplayerLobbyScreen.ts:1058`

**Issue:** The lobby offers LAUNCH PRACTICE (and LAUNCH MISSION) before the match is started. In that flight the shared units are `serverOwned`, so local weapons do not damage them, the unit list is sent only when the phase is `LIVE`, and the server refuses ground hits outside `LIVE`. Nothing can be destroyed. The air defences still run on the battlefield owner's machine. His own jet takes damage directly, but the hits he reports for other pilots are dropped because `ground.get(hit.sourceId)` finds no unit. In a two-pilot practice one player can be shot down by flak and the other is immune.

**Fix:** The smallest change is to run the air defences only in a live match:

```ts
this.entityManager.setGroundDefenceEnabled(this.isSimulator() && this.multiplayer.getMatchState().phase === 'LIVE')
```

If practice should allow attacking the units, the server has to accept a unit list and ground hits in `LOBBY` without scoring them, and reset the ledger at `startMatch` (it already does).

### WR-02: Gun bursts received in the lobby are all fired at once on the next launch

**File:** `src/renderer/network/MultiplayerClient.ts:390-401`, `src/renderer/network/MultiplayerClient.ts:648`, `src/renderer/FlightSession.ts:2393-2401`, `src/renderer/network/RemoteGroundFire.ts:106`

**Issue:** The server sends `ground-fire` to every joined player, including those in the lobby. The client holds bursts until a session takes them, keeping the newest 256, and `returnToLobby` does not clear them. The next flight's `receiveGroundFire` clears only what is already drawn, then applies the held frame.

Failure scenario: a shot-up pilot returns to the lobby during a Ground War while the guns keep firing at others, then launches again a minute later. In one tick he gets up to 256 old bursts (up to the 512-round cap), with their muzzle flashes and possible near-miss sounds, for fire that ended long ago.

**Fix:** Discard the held frame when a flight starts, for example `this.multiplayer?.consumeGroundFire()` in `startInternal` after `initMultiplayer`. Clearing `inboundGroundFire` in `returnToLobby()` alone is not enough, because frames keep arriving while the pilot sits in the lobby.

## Info

### IN-01: A launch flag can be lost when two ground-fire frames arrive between ticks

**File:** `src/renderer/network/MultiplayerClient.ts:394-399`

**Issue:** Bursts from successive frames are added together, but `tracks` is replaced by the newest frame. `engaging: true` is sent in one frame only, so if frames arrive bunched, the radar warning receiver never shows the launch spike for that site. The missile warning itself is not affected.

**Fix:** When replacing a held frame, carry `engaging` over for units that appear in both.

---

_Reviewed: 2026-12-23T22:04:23Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
