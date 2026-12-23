---
phase: 13-multiplayer-integration
verified: "2026-12-23T22:12:26Z"
status: human_needed
score: "7/7 automated requirement paths"
covered_digest: "v4:sha256:c46c43ee9bcf8b238ee6cc66597b531b4f4d552b94ab98357fa26b646eca91b9"
covered_files:
  - .planning/phases/13-multiplayer-integration/13-01-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-01-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-02-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-02-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-03-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-03-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-04-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-04-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-05-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-05-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-06-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-06-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-07-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-07-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-08-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-08-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-09-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-09-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-10-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-10-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-11-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-11-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-12-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-12-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-13-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-13-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-14-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-14-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-15-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-15-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-16-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-16-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-17-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-17-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-18-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-18-SUMMARY.md
  - .planning/phases/13-multiplayer-integration/13-19-PLAN.md
  - .planning/phases/13-multiplayer-integration/13-19-SUMMARY.md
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
  - src/renderer/network/OtherMission.integration.test.ts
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
human_verification:
  - test: "A-10C against another player: one picks it in the lobby, the other watches and is then attacked"
    expected: "The jet, its stores and its movement look right; one close missile and one long gun burst both hurt the other player"
    why_human: "Needs people in the running game."
  - test: "Play one full Ground War match with an A-10C on each side (give it bombs and Mavericks with \"+ Load A/G stores\" in the F12 overlay)"
    expected: "Points, length and balance feel right; the air defences of both sides are fair"
    why_human: "Needs people in the running game."
  - test: "In that match, on the machine that does not run the battlefield, fly into range of enemy air defences"
    expected: "Radar and missile warnings come in time; the missiles and tracers are visible and leave the unit that fires"
    why_human: "Needs people in the running game."
  - test: "Look at the scoreboard, the kill feed and the end-of-match table after ground kills"
    expected: "The G column and the ground kill lines are correct and readable"
    why_human: "Needs people in the running game."
  - test: "Get shot down once, then eject once with a bomb still falling"
    expected: "5-second wait, a fresh jet, the same score; the bomb falls on and counts"
    why_human: "Needs people in the running game."
  - test: "With three clients on a dedicated server, close the game of the player who runs the battlefield"
    expected: "Notice on both others, about 5 seconds without ground fire, same wrecks, same score; a site keeps only the missiles it had left"
    why_human: "Needs people in the running game."
  - test: "In another match, let the host go back to the lobby while the others fly"
    expected: "The others fight on; the host can still set up and start the next match"
    why_human: "Needs people in the running game."
  - test: "Join a Ground War in minute five and compare with another screen"
    expected: "The same wrecks on both"
    why_human: "Needs people in the running game."
  - test: "Finish a Dogfight, stay on the end screen, and let the host start a Ground War"
    expected: "You are taken back to the lobby and the Ground War works for the others"
    why_human: "Needs people in the running game."
  - test: "Open the lobby with Ground War selected"
    expected: "Free-for-all is greyed out and its note is clear"
    why_human: "Needs people in the running game."
  - test: "Join with a game from the older version 0.3.0"
    expected: "It is refused, and the player is told why"
    why_human: "Needs people in the running game."
---

# Phase 13 verification

All 19 plans are implemented. `workflow.verifier` is off in the project config, so no separate verifier agent ran: the orchestrator wrote this report from its own checks after every plan, an independent code review and a security audit.

At `e7a4a67`: typecheck, lint, build and build:server exit 0; 194 test files, 2,480 passed, 1 existing skip. That run includes the tests of every earlier phase, so it is also the regression check.

| Success criterion | Requirements | Evidence |
|---|---|---|
| 1. A-10C in the lobby; an old protocol is refused at join | MP-01, MP-08 | `A10Lobby`, `NetworkAircraft.a10c`, `GameServer.test`, `FullSession` |
| 2. Lethal missile hits count; hits travel in batches under the limit | MP-07 | `LethalHits`, `CombatBatcher`, `HitRate` (busiest second 71 of 150 messages) |
| 3. Team ground units held by the server, late join with wrecks, one owner of the air defences | MP-03, MP-04 | `GroundLedger`, `GroundHits`, `GroundWar`, `AirDefence.teams`, `AirDefenceHits`, `GroundFire` |
| 4. Ground kills credited; respawn into the match | MP-05, MP-06 | `GroundScore`, `Respawn` |
| 5. Another flying player takes over after a notice | MP-03, MP-04 | `Handover`, `FullSession`, `OtherMission` |

The code review found one critical defect, two warnings and one note. All four are fixed in `e7a4a67` with tests ([13-REVIEW-DISPOSITION.md](13-REVIEW-DISPOSITION.md)). The security audit has no open threat ([13-SECURITY.md](13-SECURITY.md)).

## Prohibitions, read against the code

- **13-01, no other version in a session:** holds. The version is compared before anything else and the socket is closed.
- **13-07, no disagreement on whether a unit is alive:** holds. Only the server's ledger changes a shared unit; every game shows its word, a moment apart.
- **13-12, never two games running the units or AI:** holds for everyone else, because the server drops anything from an old owner. On the old owner's own screen his AI goes when the message reaches him, one network delay later.
- **13-14 and 13-15, no fire on the own side:** hold. The firing game compares sides when it aims and when a round hits, and the server compares them again.
- **13-19, no release before Phase 13.1:** a rule for people. `origin/main` already carries early commits of this phase with protocol version 3.

## Not verified

Nobody has played this phase. The 11 checks are in [13-UAT.md](13-UAT.md); the open points and assumptions are in [13-19-SUMMARY.md](13-19-SUMMARY.md). MP-01 and MP-03 to MP-08 are ticked in REQUIREMENTS.md on automated proof only.
