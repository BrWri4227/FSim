# Phase 2 Research — Hits That Register

## Scope and sources

Repository research on main at f451ec5. Phase 2 is MVP mode. Its source of truth is ROADMAP.md and the nine HIT requirements allocated to Phase 2. HIT-08 belongs to Phase 9. No phase CONTEXT.md was supplied. This work concerns fictional simulator behavior and game balance.

## Implementation evidence

- GunSystem already calls sweepRound and emits typed HIT events. HitResolver samples a single target position and GunSystem.tunnelling.test.ts explicitly expects the moving-target case to fail. The stationary, empty-list and list-order controls pass by design. Preserve that contract while adding target motion.
- HitResolver.proximityFuse already returns miss distance, time and world impact. MissileSystem uses guidance-linked aircraft fuze handling and pointProximity for ground contacts. MissileSystem.passThrough.test.ts pins coasting and ground pass-through gaps. Use actual integrated travel, especially around launch, expiry and terrain contact.
- MissileSystem.oneShotKill.test.ts has a deterministic multi-aspect acceptance case and a passing full-lethality control. Its expected failure is the starting point for balance changes. Gun duration, damage zones and subsystem effects should be verified independently and then together in an actual sortie.
- DamageModel already computes consequences such as fuel-leak multiplier. Inspect the path into FlightModel and DamageVisuals before adding state. Keep the current damage report and normal aircraft loss path authoritative.
- GunSystem stamps rounds as player while its event sink separately receives an owner ID. FlightSession and EntityManager already have source-aware damage and credit paths. AirDefence provides the AAA/SAM boundary. Trace owners at release, damage and loss before consolidating attribution.
- FlightSession.freeFlightDeath.test.ts already covers bounded free-flight termination and real ejection sequence probes. InputManager.gamepadKeyboard.test.ts covers neutral and drifting pad coexistence. Verify actual restart, mission parity and fresh-session input before changing runtime behavior.

## Constraints

Keep combat render-free and use Phase 1 typed events, tick-order tests and seeded random seam. Preserve multiplayer authority and existing aircraft and scenario schemas. Start each plan with one production-path slice. Changes concern game rules and simulation, with no new UI design or external dependencies.

## Validation Architecture

Use existing Vitest suites with deterministic motion, clock and RNG fixtures. Convert each relevant expected failure to an ordinary passing test when its regression is fixed. Run the scoped suites after each task and CI plus the production build after integration. Use the running simulator to assess perceptual effects and the full restart experience.
