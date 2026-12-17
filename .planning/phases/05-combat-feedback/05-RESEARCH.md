# Phase 5 implementation research

## Requirements and sequencing

FDBK-01 follows context D-01. The existing HUD toast and hit-confirmation sound must be removed from the local confirmed-hit path. Impact visuals are the confirmation. Keep FDBK-06 material effects and the distinct explosion and incoming damage sounds. FDBK-02 through FDBK-07 can proceed against the current Phase 2 and 3 code. Phase 8 gates generated speech only. The Phase 4 aiming plan can improve the aiming experience later, but the current GunSight solution is already available for replay sampling.

## Evidence from the selected checkout

- `src/renderer/combat/CombatEvents.ts` defines timestamped HIT with shooter, target, impactNED and weapon class, and distinct IMPACT and DESTROYED events. `src/renderer/ui/combatFeedback.ts` currently emits the local hit toast, dedicated hit sound, stats and replay mark. Preserve the latter two. Audit the existing contact effects before adding a subscriber that would double-render.
- `src/renderer/FlightSession.ts` routes local damage through onHitTaken. Its awareness stage populates RWR from `EntityManager.getInboundMissiles`, using both local aliases. The same stage updates the countermeasure threat picture. Incoming network damage enters through applyIncomingHit. Preserve this common path and test it in host and guest.
- FlightSession consumes existing player and AI death echoes. The solo feedback subscriber currently filters out non-player credit, and a wingman retirement callback can write another feed row. Consolidate feed ownership per mode. Missing multiplayer inputs stay subject to Phase 13 wire ownership.
- FlightSession already plays distance and camera-relative pan for explosions. `src/renderer/scene/ExplosionEffect.realtime.test.ts` and `src/renderer/scene/AircraftExplosion.test.ts` pin existing timing. Use these as regression anchors.
- `src/renderer/mission/Replay.ts` samples every third simulation step, thins old archive frames, bounds bookmarks and merges similar marks. `src/renderer/ui/ReplayViewer.ts` already seeks into the lead-up. Optional timestamps and bounded impact samples preserve these behaviors. `src/renderer/weapons/GunSight.ts` provides a target solution or null, allowing clear trace gaps.
- `src/renderer/FlightSession.ts` currently sends AWACS BRA through AudioManager.speakUtterance. The Phase 3 wingman paths supply real event-driven calls. Phase 5 can present and prioritize text before generated audio exists. Bind only to the actual Phase 8 asset and playback contract when it lands.

## Validation Architecture

Test the event subscribers and session integration with focused Vitest suites. Exercise event absence, duplicate paths, acknowledgement, track expiry, missing replay metadata, and missing voice assets as negative controls. Validate rendering and sound in a sortie, a host-and-guest match, replay, and the packaged build. See 05-VALIDATION.md for commands and pass conditions.

