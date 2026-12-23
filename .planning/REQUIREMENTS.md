# Requirements: FSim

**Defined:** 2026-12-16
**Core Value:** A 1v1 guns dogfight against the AI is fair and readable: hits that should land do land and register, the AI commits to a turning fight, and the player can tell what is happening — winnable and losable on skill.

Research: `.planning/research/` (STACK, FEATURES, ARCHITECTURE, PITFALLS; no SUMMARY.md — synthesis was skipped).

## v1 Requirements

### Foundations (shared by both tracks)

- [x] **FND-01**: `npm run ci` (typecheck + eslint + vitest) and `npm run build` pass on a verified baseline before track work starts
- [x] **FND-02**: Each open combat bug in CONCERNS.md (missile pass-through, gun tunnelling, no one-shot missile kill, explosion speed, frozen death, gamepad disables keyboard) has a reproduction test or is confirmed already fixed
- [x] **FND-03**: Aircraft ids come from one shared registry, and a roster-completeness test fails when any per-aircraft table (data, hardpoints, turn table, models, network validation) lacks an id
- [x] **FND-04**: Performance-envelope and turn-rate tests read per-aircraft-class envelope descriptors, so a subsonic straight-wing aircraft can be added without special-casing
- [x] **FND-05**: All weapons (guns, missiles, bombs, rockets) resolve hits through one render-free, server-runnable hit resolver against a common hittable-target interface (aircraft and ground units)
- [x] **FND-06**: Every hit, damage, kill, release and launch-refusal is published as one typed combat event (attacker, victim, weapon, impact point, damage) that HUD, audio, stats, replay, JTAC and network subscribe to
- [x] **FND-07**: Ground-unit ids are deterministic from scenario data (scenario, group, index), identical on every client

### Hit Registration & Damage

- [x] **HIT-01**: Player's gun rounds that pass through a target's hit volume register a hit at any closure speed, using the target's motion within the tick (no tunnelling)
- [x] **HIT-02**: Missiles detonate at closest approach when the miss distance is inside the fuze radius, for air and ground targets
- [x] **HIT-03**: A solid missile hit on a fighter destroys it with high probability; lethality falls off with miss distance
- [x] **HIT-04**: A sustained, well-aimed gun burst (~1–1.5 s of M61) downs a fighter; a snapshot damages but does not kill
- [x] **HIT-05**: Aircraft take damage in 4–6 zones (e.g. wings, tail, engines, fuselage/cockpit) with fire/smoke and degraded control before death
- [x] **HIT-06**: Subsystem damage has flight-model consequences: engine loss (asymmetric/zero thrust), fuel leak trail, control-surface loss, hydraulic degradation
- [x] **HIT-07**: Hit and kill credit goes to the actual shooter (player, AI, AAA or SAM), never defaulting to the player
- [x] **HIT-08**: Gun rounds render through a pooled/instanced renderer that sustains GAU-8 rate of fire without frame stutter
- [x] **HIT-09**: Dying in free flight or single-player leads to a working end/restart flow, never a frozen session
- [x] **HIT-10**: Keyboard flight control keeps working when a gamepad is connected

### Dogfight AI

- [x] **AI-01**: Inside visual range, AI bandits commit to a turning fight (neutral/offensive/defensive state machine with hysteresis) instead of wandering or extending indefinitely
- [x] **AI-02**: AI chooses lead, pure or lag pursuit by geometry and avoids overshooting
- [x] **AI-03**: AI fires the gun only with a valid lead solution in effective range, in bursts
- [x] **AI-04**: AI reacts defensively (break turn, jink, extend and re-engage) to a gun or missile threat on its six
- [x] **AI-05**: AI flies the same flight model, control laws and G limiter as the player; a test proves AI cannot exceed the airframe's sustained turn rate
- [x] **AI-06**: Player can pick AI difficulty (Rookie, Regular, Veteran, Ace); tiers change reaction time, perception, G discipline, aim error, fire discipline, BFM repertoire, energy management, aggression, defensive timing and mistake rate — never airframe performance, HP or hit chance
- [x] **AI-07**: Chosen difficulty persists in Settings and is selectable from mission select
- [x] **AI-08**: Wingmen sort and engage bandits within visual range and make WVR radio calls ("Fox 2", "Guns", "Splash one")

### Aiming Aids

- [ ] **AIM-01**: The lead-computing gunsight pipper is visible and correct in every cockpit HUD and in external/chase view
- [ ] **AIM-02**: Player sees a gun range cue (out of range / in range / high Pk)
- [ ] **AIM-03**: A target designator box marks the bandit, with an off-screen direction arrow when it is out of view
- [ ] **AIM-04**: Dogfight auto-acquire locks the nearest bandit in the boresight cone without manual lock cycling
- [ ] **AIM-05**: Player can padlock the camera on a target (toggle and hold), with cycling and automatic break on loss
- [ ] **AIM-06**: Every refused weapon launch tells the player why (NO LOCK, OUT OF RANGE, NO STORES, WRONG MODE)
- [ ] **AIM-07**: An EEGS-style funnel gunsight with wingspan ranging is available

### Combat Feedback

- [x] **FDBK-01**: Player sees confirmed gun and missile hits through contact effects alone, with a spark or flash on airframes
- [x] **FDBK-02**: Player can tell when they are hit: master caution, warning text, smoke/fire, and a damage page
- [ ] **FDBK-03**: Kills are confirmed with a splash call, a client kill-feed entry and an explosion
- [x] **FDBK-04**: Explosions and their audio play at correct real-time speed
- [x] **FDBK-05**: Incoming-fire cues (RWR, missile warning, inbound-missile HUD markers, visible enemy tracers) work in single-player and multiplayer
- [x] **FDBK-06**: Impacts show sparks/flash on airframes and dirt/debris on the ground
- [x] **FDBK-07**: Replays mark hit points and aim error over time
- [ ] **FDBK-08**: Wingmen and AWACS speak generated voice calls ("Splash one", "Bandit, nose") using the offline voice pipeline

### A-10 Airframe

- [ ] **A10-01**: Player can fly an A-10C whose performance (speeds, stall, climb, sustained turn, roll, G limits by loadout) matches published figures within test tolerances
- [ ] **A10-02**: A-10 has a procedural exterior model at real scale with animated gear and control surfaces
- [ ] **A10-03**: A-10 has a modelled cockpit with the HUD and MFD pages the CAS loop needs (TGP, Maverick, stores/status, RWR)
- [x] **A10-04**: A-10 HUD shows gun cross, CCIP pipper, CCRP steering line and release cue, and TD box
- [ ] **A10-05**: A-10 uses RWR and countermeasures (flares/chaff)
- [x] **A10-06**: A-10 survives heavy damage: high armour/HP and controllable flight on one engine
- [x] **A10-07**: GAU-8 recoil acts on the A-10 flight model while firing

### A-10 Weapons

- [x] **WPN-01**: GAU-8/A fires at published rate (~3,900 spm) with spin-up, 1,174 rounds, published muzzle velocity and dispersion, API/HEI mix
- [x] **WPN-02**: GAU-8 rounds damage ground targets as well as aircraft
- [ ] **WPN-03**: Player can lock and launch AGM-65 Mavericks using a seeker view (TV/IR), slaved to the targeting pod or boresight
- [ ] **WPN-04**: AGM-65E locks a laser spot whose code matches
- [x] **WPN-05**: Player can drop unguided bombs (Mk-82 class, cluster) using a CCIP cue with correct ballistics and fuze arming; bomb masses use published filled weights
- [x] **WPN-06**: Player can release bombs in CCRP on a designated point with steering and release cue
- [ ] **WPN-07**: Player can drop GBU-12 laser-guided bombs that guide onto a matching laser spot
- [x] **WPN-08**: Player can fire Hydra-70 rockets (HE and WP marking)
- [ ] **WPN-09**: Player can drop JDAM-class GPS bombs onto 9-line coordinates
- [ ] **WPN-10**: Targeting pod view lets the player designate, track and lase targets with a settable laser code
- [ ] **WPN-11**: Pod and Maverick laser codes must match the JTAC code to lock; the code is prefilled from the 9-line
- [ ] **WPN-12**: A-10 has an 11-station loadout with correct station limits, CAS loadout presets, and AIM-9 plus guns for air-to-air

### Ground Battlefield & Air Defences

- [x] **GRND-01**: Missions can place static ground units (tanks, armoured vehicles, trucks, AAA, SAM) from scenario data with team, heading and group
- [x] **GRND-02**: Ground units have hit volumes, HP and armour classes; a weapon-vs-armour damage table governs kills (e.g. HEI barely scratches heavy armour, Maverick kills it, bombs do area damage with falloff)
- [x] **GRND-03**: Destroyed ground units leave persistent burning wrecks and smoke
- [x] **GRND-04**: AAA engages opposing aircraft with dispersed ballistic fire, visible tracers, reaction delay, and realistic per-type burst patterns and miss distance
- [x] **GRND-05**: SAMs (radar and IR) detect, launch and guide on opposing aircraft within their altitude/range envelopes, triggering RWR spike/launch cues and responding to flares/chaff
- [x] **GRND-06**: AAA and SAMs need terrain line of sight; aircraft can terrain-mask
- [x] **GRND-07**: Missions can use layered air-defence placements (MANPADS + AAA + SAM covering each other)

### CAS Missions

- [ ] **CAS-01**: Player can fly 3 authored CAS missions of increasing difficulty (open-ground armour with AAA; armour in tree line with MANPADS/AAA and an attack-heading restriction; SAM/AAA-defended depot with altitude and egress restrictions)
- [ ] **CAS-02**: Each CAS mission has a briefing screen (situation, threats, weather, recommended loadout)
- [ ] **CAS-03**: Player can start in the air near the IP or on the runway
- [ ] **CAS-04**: CAS missions complete when the target set is destroyed and fail on fratricide or player death
- [ ] **CAS-05**: Debrief shows targets destroyed, deviations, BDA history and weapons used
- [ ] **CAS-06**: Debrief scores restriction compliance, ordnance economy and collateral damage
- [ ] **CAS-07**: At least one mission re-tasks the player in flight with a second 9-line
- [ ] **CAS-08**: A-10 is selectable in existing single-player scenarios, including air-to-air ones, degrading gracefully without radar

### JTAC 9-Line

- [x] **JTAC-01**: Each CAS mission has one 9-line data model (lines 1–9, remarks, restrictions, target set, mark, friendlies) from which the card, text and voice are all derived
- [x] **JTAC-02**: Line 6 uses a map-local grid reference (MGRS-style look), shown on the map and HUD so the player can find it
- [x] **JTAC-03**: Player can open a kneeboard card showing all nine lines, remarks and restrictions, filling in as lines are delivered
- [x] **JTAC-04**: The 9-line appears as on-screen comms text one line at a time, timed to the voice
- [x] **JTAC-05**: The JTAC speaks each line with offline-generated, radio-filtered TTS clips shipped as audio files (Kokoro via build-time tool; clips committed)
- [x] **JTAC-06**: Player can replay the brief ("say again") with a key
- [x] **JTAC-07**: The brief is briefing-only: attacks never wait for a clearance
- [ ] **JTAC-08**: JTAC marks targets per Line 7: smoke/WP (with colour, drifting with wind), laser spot with code, or coordinates only
- [ ] **JTAC-09**: JTAC calls out a wrong target (impact/lock on a non-briefed or friendly entity), with check-fire and mission fail for fratricide
- [ ] **JTAC-10**: JTAC calls out ignored restrictions (attack heading sector, minimum/maximum altitude, egress) at release or after
- [ ] **JTAC-11**: JTAC calls out wrong ordnance versus the remarks' requested weapon
- [ ] **JTAC-12**: JTAC gives BDA after every attack pass and at mission end, with counts and remaining targets
- [ ] **JTAC-13**: JTAC corrections are computed from actual impacts ("From hits, north one hundred")
- [ ] **JTAC-14**: JTAC radio traffic is queued with priority and debounce: one call per deviation per pass, escalation on repeat, abort/check-fire preempts
- [x] **JTAC-15**: The map shows the brief: IP, ingress line and offset side, target area, friendly zone, egress and restricted sectors
- [x] **JTAC-16**: IP and target are loaded as steerpoints from the brief

### Multiplayer

- [x] **MP-01**: Players can select the A-10 in the multiplayer lobby
- [ ] **MP-02**: New weapons (GAU-8, bombs, rockets, Mavericks) replicate fire, impacts and damage, with hits aggregated per burst/tick to stay under the server rate limit
- [x] **MP-03**: Ground units exist in multiplayer matches, team-owned, with server-validated hits and state (no client-authoritative ground damage) and a late-join snapshot
- [x] **MP-04**: AAA and SAMs engage players of the opposing team with a single authority
- [x] **MP-05**: Ground kills are credited to the right player and appear in scores and the client kill feed
- [x] **MP-06**: Players respawn into the shared match after death
- [x] **MP-07**: Lethal missile hits are accepted by the server (severity clamped/validated consistently)
- [x] **MP-08**: One protocol version bump covers all new wire content; mismatched clients are refused, not desynced
- [ ] **MP-09**: A team can fly co-op CAS with a shared JTAC 9-line, marks, callouts and BDA

## v2 Requirements

### Dogfight

- **AI-V2-01**: Distinct AI personalities (aggressive/cautious) on top of tiers
- **AI-V2-02**: Ace-tier rolling scissors and vertical fight competence
- **AI-V2-03**: G-fatigue model for AI and player
- **AIM-V2-01**: Assist level setting (Off / Standard / Full), separate from AI difficulty
- **AIM-V2-02**: Shot-quality coaching in the debrief

### CAS

- **GRND-V2-01**: Decoy / dummy targets
- **GRND-V2-02**: Camouflage and concealment affecting visual detection
- **CAS-V2-01**: Procedural CAS mission generator with modular (concatenated) voice
- **CAS-V2-02**: Moving convoys and friendly ground troops
- **CAS-V2-03**: Night / NVG / IR-pointer missions
- **MP-V2-01**: Human JTAC role

## Out of Scope

| Feature | Reason |
|---------|--------|
| JTAC clearance procedure (check-in, readback, "in hot", "cleared hot") | User chose briefing-only |
| Time-on-target / timing deviation callouts | Not asked for |
| Runtime browser speech (Web Speech API) | Robotic, machine-dependent; offline TTS clips instead |
| Bullet magnetism / oversized hitboxes | Breaks realism and hides tunnelling bugs; fix with swept collision |
| Difficulty that buffs AI airframe, HP or hit chance; perfect-information or rubber-band AI | Violates "skill, not physics" core value |
| Arcade one-hit gun kills, floating damage numbers, full-screen hit vignettes | Wrong tone for a realism-first sim |
| Full CDU keypad entry and full A-10C avionics suite | Huge scope; auto-load from the brief, implement only CAS-loop pages |
| Client-authoritative ground damage; syncing every tracer round | Cheating risk and bandwidth; server validation and fire start/stop instead |
| Dynamic campaign with a persistent front line | Far outside this milestone |
| Other new aircraft beyond the A-10 | Not part of this milestone |
| Piper TTS | GPL-3.0 engine and research-only voice licences |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FND-01 | Phase 1 | Complete |
| FND-02 | Phase 1 | Complete |
| FND-03 | Phase 1 | Complete |
| FND-04 | Phase 1 | Complete |
| FND-05 | Phase 1 | Complete |
| FND-06 | Phase 1 | Complete |
| FND-07 | Phase 1 | Complete |
| HIT-01 | Phase 2 | Complete |
| HIT-02 | Phase 2 | Complete |
| HIT-03 | Phase 2 | Complete |
| HIT-04 | Phase 2 | Complete |
| HIT-05 | Phase 2 | Complete |
| HIT-06 | Phase 2 | Complete |
| HIT-07 | Phase 2 | Complete |
| HIT-08 | Phase 9 | Implemented (UAT pending) |
| HIT-09 | Phase 2 | Complete |
| HIT-10 | Phase 2 | Complete |
| AI-01 | Phase 3 | Complete |
| AI-02 | Phase 3 | Complete |
| AI-03 | Phase 3 | Complete |
| AI-04 | Phase 3 | Complete |
| AI-05 | Phase 3 | Complete |
| AI-06 | Phase 3 | Complete |
| AI-07 | Phase 3 | Complete |
| AI-08 | Phase 3 | Complete |
| AIM-01 | Phase 4 | Pending |
| AIM-02 | Phase 4 | Pending |
| AIM-03 | Phase 4 | Pending |
| AIM-04 | Phase 4 | Pending |
| AIM-05 | Phase 4 | Pending |
| AIM-06 | Phase 4 | Pending |
| AIM-07 | Phase 4 | Pending |
| FDBK-01 | Phase 5 | Complete |
| FDBK-02 | Phase 5 | Complete |
| FDBK-03 | Phase 5 | Pending |
| FDBK-04 | Phase 5 | Complete |
| FDBK-05 | Phase 5 | Complete |
| FDBK-06 | Phase 5 | Complete |
| FDBK-07 | Phase 5 | Complete |
| FDBK-08 | Phase 5 | Pending |
| A10-01 | Phase 6 | Pending |
| A10-02 | Phase 6 | Pending |
| A10-03 | Phase 6 | Pending |
| A10-04 | Phase 9 | Implemented (UAT pending) |
| A10-05 | Phase 6 | Pending |
| A10-06 | Phase 9 | Implemented (UAT pending) |
| A10-07 | Phase 9 | Implemented (UAT pending) |
| WPN-01 | Phase 9 | Implemented (UAT pending) |
| WPN-02 | Phase 9 | Implemented (UAT pending) |
| WPN-03 | Phase 10 | Pending |
| WPN-04 | Phase 10 | Pending |
| WPN-05 | Phase 9 | Implemented (UAT pending) |
| WPN-06 | Phase 9 | Implemented (UAT pending) |
| WPN-07 | Phase 10 | Pending |
| WPN-08 | Phase 9 | Implemented (UAT pending) |
| WPN-09 | Phase 10 | Pending |
| WPN-10 | Phase 10 | Pending |
| WPN-11 | Phase 10 | Pending |
| WPN-12 | Phase 10 | Pending |
| GRND-01 | Phase 7 | Implemented (UAT pending) |
| GRND-02 | Phase 7 | Implemented (UAT pending) |
| GRND-03 | Phase 7 | Implemented (UAT pending) |
| GRND-04 | Phase 7 | Implemented (UAT pending) |
| GRND-05 | Phase 7 | Implemented (UAT pending) |
| GRND-06 | Phase 7 | Implemented (UAT pending) |
| GRND-07 | Phase 7 | Implemented (UAT pending) |
| CAS-01 | Phase 11 | Pending |
| CAS-02 | Phase 11 | Pending |
| CAS-03 | Phase 11 | Pending |
| CAS-04 | Phase 11 | Pending |
| CAS-05 | Phase 12 | Pending |
| CAS-06 | Phase 12 | Pending |
| CAS-07 | Phase 11 | Pending |
| CAS-08 | Phase 6 | Pending |
| JTAC-01 | Phase 8 | Complete |
| JTAC-02 | Phase 8 | Complete |
| JTAC-03 | Phase 8 | Complete |
| JTAC-04 | Phase 8 | Complete |
| JTAC-05 | Phase 8 | Complete |
| JTAC-06 | Phase 8 | Complete |
| JTAC-07 | Phase 8 | Complete |
| JTAC-08 | Phase 11 | Pending |
| JTAC-09 | Phase 12 | Pending |
| JTAC-10 | Phase 12 | Pending |
| JTAC-11 | Phase 12 | Pending |
| JTAC-12 | Phase 11 | Pending |
| JTAC-13 | Phase 12 | Pending |
| JTAC-14 | Phase 12 | Pending |
| JTAC-15 | Phase 8 | Complete |
| JTAC-16 | Phase 8 | Complete |
| MP-01 | Phase 13 | Complete |
| MP-02 | Phase 13.1 | Pending |
| MP-03 | Phase 13 | Complete |
| MP-04 | Phase 13 | Complete |
| MP-05 | Phase 13 | Complete |
| MP-06 | Phase 13 | Complete |
| MP-07 | Phase 13 | Complete |
| MP-08 | Phase 13 | Complete |
| MP-09 | Phase 13.1 | Pending |

**Coverage:**
- v1 requirements: 99 total
- Mapped to phases: 99
- Unmapped: 0 ✓

**By phase:** P1: 7 · P2: 9 · P3: 8 · P4: 7 · P5: 8 · P6: 5 · P7: 7 · P8: 9 · P9: 9 · P10: 7 · P11: 7 · P12: 7 · P13: 7 · P13.1: 2
**By track:** Shared (P1, P13, P13.1): 16 · Track 1 (P2–P5): 32 · Track 2 (P6–P12): 51

---
*Requirements defined: 2026-12-16*
*Last updated: 2026-12-16 after initial definition*
