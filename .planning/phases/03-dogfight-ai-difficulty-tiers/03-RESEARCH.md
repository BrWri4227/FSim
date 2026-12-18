# Phase 3 Repository Research

## Sources and current behavior

- The roadmap allocates AI-01 through AI-08 to Phase 3. The worktree includes Phase 2's verified contact resolution and typed HIT and DESTROYED events. The missile playback report is a replay follow-up outside this phase.
- AIBrain dispatches scenario behaviors and already prioritizes incoming missile defense. BVREngage transitions to WVREngage at the existing merge range. WVREngage predicts a lead point and uses an instantaneous gun flag, so a durable engagement state and burst timer are the relevant extensions.
- AIAircraft calls the shared Aircraft integration. The turn-rate regression suite and Phase 1 airframe descriptors are the baseline for sustained flight limits. Integrate test pilots through the production controller and separate energy loss from peak transient turn.
- Ballistics.solveGunLead is shared with the player aiming path. Match the live simulated muzzle, inherited aircraft velocity and validity checks when gating AI gun bursts.
- The AISkill union and optional scenario spawn field exist in types/mission.ts. ScenarioSpawner currently passes behavior and loadout to EntityManager without the skill. Settings sanitizes persisted data, and App reads it when building flight options. Initial spawns and chained phases both need the same resolved choice.
- EntityManager already assigns wingmen using threat and taken-target scoring. ScenarioSpawner currently gives wingmen empty stores. The combat bus identifies release and kill owners. FlightSession already has a session radio text and speech path.

## Planning decisions

Use Regular for legacy settings and explicit authored scenario tiers as overrides. Treat the player choice as the default for solo mission AI. Tier differences affect decisions inside the fictional simulation. Flight model, airframe specs and contact or damage rules use the shared implementations.

The UI uses the existing labelled controls and screen styling. Both screens show exactly Rookie, Regular, Veteran and Ace in ascending order. Selection saves immediately, retains focus and survives navigation, relaunch and retry. Existing mission launch and back actions stay available. Use visible focus and a programmatic label. Test invalid persisted values and navigation between both entry points.

## Validation Architecture

Use deterministic target setups and per-pilot random sources. Assert actual command and event transitions at production seams. Check sustained turn bounds with the existing airframe descriptors. Verify persistence and mission launch with both legacy and authored input. Pair test coverage with a human-flown comparison of tiers and wingman calls.
