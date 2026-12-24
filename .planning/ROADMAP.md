# Roadmap: FSim

## Overview

This milestone has two parts. It makes the core 1v1 guns dogfight against the AI fair and readable. It also adds the A-10C Warthog as a full close-air-support aircraft, with a static ground battlefield and JTAC-driven CAS missions. The work starts with one serial Foundations phase. It gets CI green and lands the shared seams: the id registry, per-class envelope tests, a single render-free hit resolver, the typed combat event stream, and deterministic ground ids. After that the work splits into two tracks that run in parallel, one session each. Track 1 (Dogfighting) covers hit registration, AI, aiming aids and combat feedback. Track 2 (A-10 + CAS + JTAC) covers the airframe, ground battlefield, the 9-line brief and voice, weapons, missions and JTAC callouts. Multiplayer comes last. It owns every wire file and the single `PROTOCOL_VERSION` bump, so one protocol change covers all the new content.

## Parallel Tracks

| Track | Phases | Requirements | Session |
|-------|--------|--------------|---------|
| Shared (serial) | 1 | 7 | One session, before the split |
| Track 1: Dogfighting | 2, 3, 4, 5 | 32 | Session A |
| Track 2: A-10 + CAS + JTAC | 6, 7, 8, 9, 10, 11, 12 | 51 | Session B |
| Shared (last) | 13, 13.1 | 9 | 13 after Track 1; 13.1 after both tracks |

**Default schedule (dependencies allow this order):**

```
Phase 1 (serial)
   ├── Session A: 2 ──► 3 ──► 4 ──► 5
   │              │                 ▲
   │              │ (hard)          │ FDBK-08 needs the voice pipeline
   │              ▼                 │
   └── Session B: 6 ──► 7 ──► 8 ────┴──► 9 ──► 10 ──► 11 ──► 12
                                          ▲
                              Phase 2 must be merged first
Then: Phase 13 (needs 4, 5) ──► Phase 13.1 (needs 10, 11, 12, 13)
```

**Cross-track dependencies (the only places the tracks wait on each other):**
- **Phase 9 waits on Phase 2.** This is the hard dependency. A-10 weapons that hit ground targets (GAU-8 vs ground, bombs, rockets) use Phase 2's hit-registration and damage work in GunSystem, MissileSystem and the hit resolver.
- **Phase 5 waits on Phase 8, for FDBK-08 only.** Wingman and AWACS voice reuses Track 2's offline TTS pipeline. The rest of Phase 5 can start without it, so FDBK-08 can be the last plan in that phase.
- **Phase 13.1 waits on both tracks and Phase 13.** Phase 13 needs only Track 1, which is merged.

Phases 6–8 are merged. Both cross-track dependencies for Phases 5 and 9 are satisfied.

## Track Ownership Rules (from research/ARCHITECTURE.md conflict map)

After Phase 1 lands, each file has one owning track for non-trivial edits:

- **Track 1 owns:** `weapons/GunSystem.ts`, `weapons/MissileSystem.ts`, `weapons/Warhead.ts`, `systems/DamageModel.ts`, `types/damage.ts`, `ai/**`, `persistence/Settings.ts`, `weapons/AimingPicture.ts`, and `ui/combatFeedback.ts`
- **Track 2 owns:** `weapons/BombSystem.ts`, `weapons/AGMGuidance.ts`, `weapons/AirToGroundRelease.ts`, `weapons/CcipSolver.ts`, `weapons/RoundRenderer.ts`, `battlefield/**`, `mission/cas/**`, `entities/GroundTarget.ts`, the ground-target types and catalog, `cockpit/MFDRenderer.ts`, `data/aircraft/catalog.ts`, `tools/tts/`, and `audio/RadioVoice.ts`
- **Phases 13 and 13.1 own:** `shared/network/MultiplayerTypes.ts`, `validation.ts`, `serialization.ts`, `server/GameServer.ts`, `network/MultiplayerClient.ts`, and the only `PROTOCOL_VERSION` bump (2 → 3, made in 13). No earlier phase edits wire files.
- **Append-only shared hot spots:** `ui/HUD.ts` and `cockpit/GlassHUD.ts` (one draw line per new `HUDElements/*` file), the `AudioEvent` union, and the ordered session-systems block in `FlightSession.ts`
- **Split by function:** in `EntityManager.ts`, Track 1 edits the AI loop and spawns, and Track 2 edits the ground methods. In `ScenarioSpawner.ts`, Track 1 edits `spawnEnemies` and Track 2 edits `spawnGroundTargets`. In `PlayerAircraft.ts`, Track 1 edits `launchAirToAir` and Track 2 edits `releaseAirToGround`.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order. Phase numbers do not set execution order. Phases 2–5 and 6–12 run in parallel, as described under Parallel Tracks.

- [x] **Phase 1: Foundations & Track Seams** - [Shared, serial] Green CI baseline, id registry, per-class envelope tests, one hit resolver, one combat event stream, deterministic ground ids (completed 2026-12-17)
- [x] **Phase 2: Hits That Register** - [Track 1] Swept gun hits, closest-approach missile fuzing, believable zone and subsystem damage, correct kill credit, death/restart and keyboard fixes (completed 2026-12-17)
- [x] **Phase 3: Dogfight AI & Difficulty Tiers** - [Track 1] Committed WVR turning fight, pursuit and gun discipline, defensive reactions, Rookie–Ace tiers, wingman WVR calls (completed 2026-12-17)
- [x] **Phase 4: Aiming Aids** - [Track 1] Correct pipper everywhere, EEGS funnel, range cue, TD box and off-screen arrow, auto-acquire, padlock, launch-refusal reasons
- [x] **Phase 5: Combat Feedback** - [Track 1] Hit markers, damage cues, kill confirmation, real-time explosions, incoming-fire cues, impact effects, replay hit marks, generated wingman voice
- [x] **Phase 6: A-10 Airframe & Cockpit** - [Track 2] Flyable A-10C matched to published figures, exterior model, CAS cockpit, RWR/CMS, selectable in existing scenarios
- [x] **Phase 7: Ground Battlefield & Air Defences** - [Track 2] Static armour, trucks, AAA and SAMs from scenario data, with a weapon-vs-armour damage table, wrecks, line-of-sight-limited shoot-back
- [x] **Phase 8: JTAC 9-Line Brief & Radio Voice** - [Track 2] One 9-line data model rendered as voice clips, line-by-line comms text, kneeboard card, map overlay and steerpoints (completed 2026-12-21)
- [x] **Phase 9: A-10 Gun, Bombs & Rockets** - [Track 2] GAU-8 with pooled rendering and recoil, CCIP/CCRP bombing, Hydra rockets, A-10 HUD, A-10 survivability
- [ ] **Phase 10: Targeting Pod & Precision Weapons** - [Track 2] Pod designate/track/lase, Maverick seeker lock, laser-code matching, GBU-12, JDAM, full 11-station loadout
- [ ] **Phase 11: CAS Missions** - [Track 2] Three authored CAS missions with briefing, air or runway start, JTAC marks, BDA, win/fail rules, in-flight re-task
- [ ] **Phase 12: JTAC Callouts & CAS Debrief** - [Track 2] Wrong-target, restriction and ordnance callouts, impact corrections, prioritised radio queue, scored debrief
- [ ] **Phase 13: Multiplayer Integration** - [Shared] A-10 in the lobby, Ground War with server-held ground units, AAA/SAM authority, host handover, respawn, one protocol bump
- [ ] **Phase 13.1: Multiplayer Weapons and Co-op CAS** - [Shared, last] Other players' weapons visible, team CAS missions with a shared JTAC, team debrief (INSERTED, split from 13)

## Phase Details

### Phase 1: Foundations & Track Seams
**Goal**: Both tracks branch from a green baseline that behaves exactly as before. It has one hit path for every weapon and target, one typed combat event stream, one aircraft id registry, and envelope tests that accept any aircraft class. This covers research seams S0–S6: the CI baseline, ids, envelopes, `combat/` contracts, the ordered session-systems block with a tick-order test, the hot-file extractions, and the additive optional types.
**Mode:** mvp
**Track**: Shared, serial. Must land before either track starts.
**Depends on**: Nothing
**Requirements**: FND-01, FND-02, FND-03, FND-04, FND-05, FND-06, FND-07
**Success Criteria** (what must be TRUE):
  1. On the baseline commit, `npm run ci` and `npm run build` both pass. Each open combat bug from CONCERNS.md (missile pass-through, gun tunnelling, no one-shot missile kill, explosion speed, frozen death, gamepad disables keyboard) has a named reproduction test or a recorded "already fixed" note.
  2. Removing any aircraft id from a per-aircraft table (data, hardpoints, turn table, models, network validation) makes the roster-completeness test fail and name the missing table. The envelope and turn-rate tests read per-class descriptors instead of jet-only constants.
  3. In a free-flight sortie, guns, missiles and bombs hit and damage targets exactly as before. Every hit, kill, release and launch refusal now goes through one render-free hit resolver and reaches HUD, audio, sortie stats and replay as one typed combat event.
  4. Loading the same scenario twice, or on two machines, gives identical ground-unit ids.
**Plans:** 10/10 plans complete

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — S0 (PR 1): verified green baseline re-run after the D-04 rebase, plus a named repro or already-fixed test for each of the six CONCERNS combat bugs

**Wave 2**
- [x] 01-02-PLAN.md — S1 (PR 2): shared aircraft id registry, network validation on it, and a roster-completeness test that names the missing table
- [x] 01-03-PLAN.md — S2 (PR 2): per-class envelope descriptors read by the performance-envelope and turn-rate tests, pinned to the legacy values

**Wave 3**
- [x] 01-04-PLAN.md — S3 (PR 3): combat/ contracts (Hittable, HitVolume, HitResolver.sweepRound, CombatEvents, bus) proven by the gun tracer running resolver, then HIT event, then combatFeedback, plus bus and gun edge tests

**Wave 4**
- [x] 01-05-PLAN.md — S3 (PR 3): missile fuze delegated to HitResolver.proximityFuse, point and blast checks, ground adapter, render-free boundary test, and the rng seam

**Wave 5**
- [x] 01-06-PLAN.md — S3 (PR 3): missiles, bombs, AI and SAM weapons on the resolver and bus, plus DESTROYED/RELEASE/IMPACT and one credit subscriber

**Wave 6**
- [x] 01-07-PLAN.md — S4 (PR 3): ordered session-systems block with a tick-order test, and the HUD/GlassHUD state slots
- [x] 01-09-PLAN.md — S5 (PR 3): SAM loop moved to battlefield/AirDefence.ts and the AGM branch to weapons/AGMGuidance.ts

**Wave 7**
- [x] 01-08-PLAN.md — S5 (PR 3): LAUNCH_REFUSED events, the fireMissile split into AirToGroundRelease, and BOMB_SPECS moved to data/weapons/bombs.ts

**Wave 8**
- [x] 01-10-PLAN.md — S6 (PR 4): deterministic ground-unit ids and the additive optional types

### Phase 2: Hits That Register
**Goal**: In a 1v1 against the AI, shots that should hit do hit, register and do believable damage. The shooter gets the credit, and death never freezes the session.
**Mode:** mvp
**Track**: Track 1 (Dogfighting)
**Depends on**: Phase 1
**Requirements**: HIT-01, HIT-02, HIT-03, HIT-04, HIT-05, HIT-06, HIT-07, HIT-09, HIT-10
**Success Criteria** (what must be TRUE):
  1. A well-aimed burst of about 1–1.5 s from the M61 downs a fighter at any closure speed, including head-on merges, while a snapshot only damages it. No round passes through a target.
  2. A missile that passes inside its fuze radius detonates at closest approach, against both air and ground targets. A solid hit destroys a fighter with high probability, and near misses only damage it.
  3. A damaged fighter shows damage by zone (wings, tail, engines, fuselage/cockpit), with fire or smoke, and flies worse before it dies. Engine loss gives asymmetric or zero thrust, a fuel leak leaves a trail, and lost control surfaces or hydraulics degrade handling.
  4. Hits and kills are credited to whoever actually fired: the player, an AI wingman, a bandit, AAA or a SAM. Credit never defaults to the player.
  5. After dying in free flight or a single-player mission, the player reaches a working end/restart flow. With a gamepad connected, keyboard flight control still works.
**Plans:** 5/5 plans complete (UAT passed)

Plans:
**Wave 1**
- [x] 02-01-PLAN.md — Moving-target gun contacts

**Wave 2**
- [x] 02-02-PLAN.md — Closest-approach missile contacts

**Wave 3**
- [x] 02-03-PLAN.md — Aircraft damage and flight effects

**Wave 4**
- [x] 02-04-PLAN.md — Shooter attribution

**Wave 5**
- [x] 02-05-PLAN.md — Sortie restart and mixed controls

### Phase 3: Dogfight AI & Difficulty Tiers
**Goal**: AI bandits and wingmen fight a committed, readable turning fight inside visual range, on the same flight model as the player, at a difficulty the player chooses.
**Mode:** mvp
**Track**: Track 1 (Dogfighting)
**Depends on**: Phase 2
**Requirements**: AI-01, AI-02, AI-03, AI-04, AI-05, AI-06, AI-07, AI-08
**Success Criteria** (what must be TRUE):
  1. Inside visual range, a bandit commits to a turning fight instead of wandering or extending forever. It picks lead, pure or lag pursuit from the geometry, avoids overshooting, and fires the gun only in bursts with a valid lead solution in effective range.
  2. With a gun or missile threat on its six, a bandit breaks, jinks, or extends and re-engages.
  3. The AI flies the same flight model, control laws and G limiter as the player. A test shows it never exceeds the airframe's sustained turn rate.
  4. The player can choose Rookie, Regular, Veteran or Ace from the Settings and mission select screens, and the choice persists across launches. Higher tiers fight better (reaction, aim, energy management, aggression) without any change to airframe performance, HP or hit chance.
  5. Wingmen sort and engage bandits inside visual range and make WVR radio calls ("Fox 2", "Guns", "Splash one").
**Plans:** 4/4 plans complete (UAT passed)

Plans:
**Wave 1**
- [x] 03-01-PLAN.md — Committed visual-range engagement

**Wave 2**
- [x] 03-02-PLAN.md — Burst discipline and threat reactions

**Wave 3**
- [x] 03-03-PLAN.md — Difficulty across settings and mission launch

**Wave 4**
- [x] 03-04-PLAN.md — Wingman sorting, engagement and radio
**UI hint**: yes

### Phase 4: Aiming Aids
**Goal**: The player can find, track and shoot a bandit at close range, using cues that agree with the sim's real ballistics.
**Mode:** mvp
**Track**: Track 1 (Dogfighting)
**Depends on**: Phase 1
**Requirements**: AIM-01, AIM-02, AIM-03, AIM-04, AIM-05, AIM-06, AIM-07
**Success Criteria** (what must be TRUE):
  1. The lead-computing pipper is visible in every cockpit HUD and in external/chase view, and it lines up with where the rounds actually go. An EEGS-style funnel gunsight with wingspan ranging can be selected.
  2. The player sees a gun range cue (out of range / in range / high Pk) and a target designator box on the bandit, with an off-screen direction arrow when the bandit is out of view.
  3. In dogfight mode, the nearest bandit in the boresight cone locks automatically, without manual lock cycling.
  4. The player can padlock the camera on a target (toggle or hold) and cycle targets. Padlock breaks automatically when the target is lost.
  5. Every refused weapon launch tells the player why: NO LOCK, OUT OF RANGE, NO STORES or WRONG MODE.
**Plans**: 5/5 plans executed (UAT pending)
**Wave 1**
- [x] 04-01-PLAN.md — Shared ballistic sight and cockpit cues

**Wave 2**
- [x] 04-02-PLAN.md — Chase sight and off-screen cues

**Wave 3**
- [x] 04-03-PLAN.md — Saved sight mode and rebindable controls

**Wave 4**
- [x] 04-04-PLAN.md — Padlock toggle, hold, cycle, and loss handling

**Wave 5**
- [x] 04-05-PLAN.md — Launch refusal feedback and release verification
**UI hint**: yes

### Phase 5: Combat Feedback
**Goal**: The player always knows when they hit, when they are hit, who killed whom and what is shooting at them, and wingmen and AWACS speak their calls aloud. Only FDBK-08 needs Phase 8's offline voice pipeline. The rest of the phase can start as soon as Phases 2 and 3 land.
**Mode:** mvp
**Track**: Track 1 (Dogfighting)
**Depends on**: Phase 2, Phase 3, Phase 8
**Requirements**: FDBK-01, FDBK-02, FDBK-03, FDBK-04, FDBK-05, FDBK-06, FDBK-07, FDBK-08
**Success Criteria** (what must be TRUE):
  1. When the player's rounds or missiles hit, contact effects alone confirm it. Impacts show sparks or a flash on airframes and dirt or debris on the ground.
  2. When the player is hit, a master caution, warning text, smoke or fire, and a damage page show what is damaged.
  3. A kill is confirmed by a splash call, a kill-feed entry and an explosion. The explosion and its audio play at correct real-time speed.
  4. Incoming fire is readable in single-player and multiplayer: RWR, missile warning, inbound-missile HUD markers and visible enemy tracers. Multiplayer uses existing wire messages. Any new wire content goes to Phase 13.
  5. Replays mark hit points and aim error over time. Wingmen and AWACS speak generated voice calls ("Splash one", "Bandit, nose") from the offline voice pipeline.
**Plans**: 5/5 plans executed (listening and live acceptance pending)
**Wave 1**
- [x] 05-01-PLAN.md — Visual hit confirmation and impact effects

**Wave 2**
- [x] 05-02-PLAN.md — Kill feed, real-time explosions and pre-voice comms

**Wave 3**
- [x] 05-03-PLAN.md — Damage and incoming-fire alerts

**Wave 4**
- [x] 05-04-PLAN.md — Replay aim-error trace and recorded impacts

**Wave 5**
- [x] 05-05-PLAN.md — Generated wingman and AWACS voice
**UI hint**: yes

### Phase 6: A-10 Airframe & Cockpit
**Goal**: The player can pick the A-10C and fly it in existing single-player scenarios, with a flight model matched to published figures, a real-scale exterior model and a CAS-ready cockpit.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 1
**Requirements**: A10-01, A10-02, A10-03, A10-05, CAS-08
**Success Criteria** (what must be TRUE):
  1. The player can fly an A-10C whose speeds, stall, climb, sustained turn, roll rate and loadout-dependent G limits match published figures within test tolerances, guarded by the per-class envelope test.
  2. The A-10 has a real-scale procedural exterior model with animated gear and control surfaces, visible in external view.
  3. The A-10 cockpit is modelled, with MFD pages for TGP, Maverick, stores/status and RWR.
  4. The A-10's RWR and countermeasures (flares and chaff) work against existing threats.
  5. The player can select the A-10 in existing single-player scenarios, including air-to-air ones. Those scenarios keep working even though the A-10 has no radar.
**Plans**: 8/8 plans executed (UAT retest pending)
- [x] 06-06-PLAN.md
- [x] 06-07-PLAN.md
- [x] 06-08-PLAN.md
- [x] 06-01-PLAN.md
- [x] 06-02-PLAN.md
- [x] 06-03-PLAN.md
- [x] 06-04-PLAN.md
- [x] 06-05-PLAN.md
**UI hint**: yes

### Phase 7: Ground Battlefield & Air Defences
**Goal**: Missions can place a static battlefield of armour, trucks, AAA and SAMs. Existing weapons can destroy it believably, and it shoots back fairly.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 1
**Requirements**: GRND-01, GRND-02, GRND-03, GRND-04, GRND-05, GRND-06, GRND-07
**Success Criteria** (what must be TRUE):
  1. A mission authored in scenario data places tanks, armoured vehicles, trucks, AAA and SAMs with team, heading and group. This includes layered placements where MANPADS, AAA and SAMs cover each other.
  2. Weapons damage ground units according to armour class: HEI barely scratches heavy armour, a Maverick kills it, and bombs do area damage with falloff. Destroyed units stay as burning wrecks with smoke.
  3. AAA engages opposing aircraft after a reaction delay, with dispersed ballistic fire, visible tracers, and per-type burst patterns and miss distances.
  4. Radar and IR SAMs detect, launch and guide on aircraft inside their altitude and range envelopes. They trigger RWR spike and launch warnings and can be defeated with flares or chaff.
  5. AAA and SAMs need terrain line of sight, so flying low behind a ridge masks the aircraft.
**Plans**: implemented in one pass — see phases/07-ground-battlefield-air-defences/07-SUMMARY.md; in-sim checks in 07-UAT.md

### Phase 8: JTAC 9-Line Brief & Radio Voice
**Goal**: A CAS tasking produces a JTAC 9-line that the player hears, reads line by line, and can review on a kneeboard and the map, all derived from one data model. Until Phase 11's missions exist, this is demonstrated on a development CAS tasking that uses existing ground targets.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 1
**Requirements**: JTAC-01, JTAC-02, JTAC-03, JTAC-04, JTAC-05, JTAC-06, JTAC-07, JTAC-15, JTAC-16
**Success Criteria** (what must be TRUE):
  1. When a CAS tasking starts, the JTAC speaks each of the nine lines using radio-filtered, offline-generated voice clips that ship with the app. Each line appears as on-screen comms text in time with the voice.
  2. The player can open a kneeboard card showing all nine lines, remarks and restrictions, filling in as lines are delivered. The card, the text and the voice always agree because they come from one 9-line model.
  3. The player can press a key to hear the brief again ("say again").
  4. Line 6's grid reference is shown on the map and HUD. The map shows the IP, ingress line and offset side, target area, friendly zone, egress and restricted sectors. The IP and target load as steerpoints.
  5. The player can attack at any time. The brief never makes them wait for a clearance.
**Plans**: 3/3 plans complete
**Wave 1**
- [x] 08-01-PLAN.md

**Wave 2**
- [x] 08-02-PLAN.md

**Wave 3**
- [x] 08-03-PLAN.md
**UI hint**: yes

### Phase 9: A-10 Gun, Bombs & Rockets
**Goal**: The A-10 can kill ground targets with the GAU-8, unguided bombs and rockets, aimed through its HUD, and survive the return fire. Phase 2 must be merged first, because this is the hard cross-track dependency.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 2, Phase 6, Phase 7
**Requirements**: WPN-01, WPN-02, WPN-05, WPN-06, WPN-08, HIT-08, A10-04, A10-06, A10-07
**Success Criteria** (what must be TRUE):
  1. The GAU-8 fires at about 3,900 spm with spin-up, published muzzle velocity and dispersion, and an API/HEI mix, from 1,174 rounds, without frame stutter. Its recoil acts on the A-10 while firing. Its rounds damage and kill ground targets as well as aircraft.
  2. The A-10 HUD shows the gun cross, the CCIP pipper, the CCRP steering line with release cue, and the TD box.
  3. The player can drop Mk-82-class and cluster bombs using CCIP. The bombs land at the pipper, respect fuze arming and use published filled weights. The player can also release in CCRP on a designated point.
  4. The player can fire Hydra-70 rockets, both HE and WP marking.
  5. The A-10 survives damage that would down a fighter and stays controllable on one engine.
**Plans**: implemented in one pass — see phases/09-a10-gun-bombs-rockets/09-SUMMARY.md; in-sim checks in 09-UAT.md

### Phase 10: Targeting Pod & Precision Weapons
**Goal**: The player can find, designate and lase targets with the targeting pod, and kill them with Mavericks, laser-guided bombs and JDAMs from a full A-10 loadout.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 8, Phase 9
**Requirements**: WPN-03, WPN-04, WPN-07, WPN-09, WPN-10, WPN-11, WPN-12
**Success Criteria** (what must be TRUE):
  1. In the targeting pod view, the player can designate, track and lase a target with a settable laser code.
  2. The player can lock and launch AGM-65 Mavericks from a TV/IR seeker view, slaved to the pod or to boresight. An AGM-65E locks only onto a laser spot whose code matches.
  3. The player can drop GBU-12s that guide onto a matching laser spot, and JDAM-class bombs that hit 9-line coordinates.
  4. Pod and Maverick laser codes are prefilled from the 9-line and must match the JTAC code to lock.
  5. The player can load the A-10's 11 stations within the correct station limits, pick CAS loadout presets, or carry AIM-9s plus the gun for air-to-air.
**Plans**: 3/6 plans executed. Run waves in order because they share flight, display and inventory state. Wave 2 requires the Phase 8 brief.

- [x] 10-01-PLAN.md — Wave 1 — Pod picture and controls
- [x] 10-02-PLAN.md — Wave 2 — Brief and pod code display
- [x] 10-03-PLAN.md — Wave 3 — Guided store gameplay and HUD
- [x] 10-04-PLAN.md — Wave 4 — Seeker page and variants
- [x] 10-05-PLAN.md — Wave 5 — Station inventory and racks
- [x] 10-06-PLAN.md — Wave 6 — Preset preview and launch validation
**UI hint**: yes

### Phase 11: CAS Missions
**Goal**: The player can fly three complete CAS missions. Each is briefed, marked by the JTAC and followed by BDA after every pass, and succeeds or fails by its rules.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 7, Phase 8, Phase 10
**Requirements**: CAS-01, CAS-02, CAS-03, CAS-04, CAS-07, JTAC-08, JTAC-12
**Success Criteria** (what must be TRUE):
  1. The player can pick one of three CAS missions of increasing difficulty: armour in open ground with AAA; armour in a tree line with MANPADS/AAA and an attack-heading restriction; and a SAM/AAA-defended depot with altitude and egress restrictions. Each has a briefing screen (situation, threats, weather, recommended loadout). The player can start in the air near the IP or on the runway.
  2. The JTAC marks targets as Line 7 specifies: smoke or WP of a stated colour that drifts with the wind, a laser spot with its code, or coordinates only.
  3. After every attack pass and at mission end, the JTAC gives BDA with counts and the targets remaining.
  4. A mission completes when its target set is destroyed and fails on fratricide or player death.
  5. In at least one mission, the JTAC re-tasks the player in flight with a second 9-line.
**Plans**: 9/9 plans executed across seven waves. Start after Phases 7, 8 and 10 land. Track 1 owns the isolated 11-02 handoff.

- [x] 11-01-PLAN.md — Wave 1 — Open Field and target-specific objectives
- [x] 11-02-PLAN.md — Wave 1 — Track 1 gun events and friendly casualty feedback
- [x] 11-03-PLAN.md — Wave 2 — Briefing, editable loadout and both starts
- [x] 11-04-PLAN.md — Wave 3 — Inbound smoke, renewal and spoken corrections
- [x] 11-05-PLAN.md — Wave 4 — Pass reports, final BDA and Continue Flying
- [x] 11-06-PLAN.md — Wave 5 — Depot Ridge, coordinates and protected friendlies
- [x] 11-07-PLAN.md — Wave 5 — Rearm at home and resume the sortie
- [x] 11-08-PLAN.md — Wave 6 — Timber Edge, coded laser and WP re-task
- [x] 11-09-PLAN.md — Wave 7 — Packaged JTAC voice and six-launch acceptance
**UI hint**: yes

### Phase 12: JTAC Callouts & CAS Debrief
**Goal**: The JTAC reacts to how the player attacks (wrong target, broken restrictions, wrong ordnance, corrections from impacts) without spamming, and the debrief scores the sortie.
**Mode:** mvp
**Track**: Track 2 (A-10 + CAS + JTAC)
**Depends on**: Phase 11
**Requirements**: JTAC-09, JTAC-10, JTAC-11, JTAC-13, JTAC-14, CAS-05, CAS-06
**Success Criteria** (what must be TRUE):
  1. Hitting or locking a non-briefed or friendly entity draws a wrong-target call. Fratricide triggers check-fire and mission failure.
  2. Releasing outside the attack-heading sector or the altitude limits, or not egressing as briefed, draws a restriction call at release or after. Using ordnance other than the weapon the remarks requested draws a wrong-ordnance call.
  3. The JTAC's corrections come from actual impacts ("From hits, north one hundred").
  4. Radio traffic is queued with priority and debounce. There is one call per deviation per pass, calls escalate on repeats, and abort or check-fire preempts everything else.
  5. The debrief screen shows targets destroyed, deviations, BDA history and weapons used. It scores restriction compliance, ordnance economy and collateral damage.
**Plans**: 17/17 plans executed across 17 serial waves. Start after Phases 8, 10 and 11 land. The first task verifies their contracts. Plan 12-03 is an isolated Track 1 handoff.
**Wave 1**
- [x] 12-01-PLAN.md — Wave 1 — Verify prior CAS contracts and show requested weapons on every brief

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 12-02-PLAN.md — Wave 2 — Track bombs, cluster patterns and rockets by release ID

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 12-03-PLAN.md — Wave 3 — Carry release IDs through gun bursts and guided missile impacts with Track 1

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 12-04-PLAN.md — Wave 4 — Settle wrong-ordnance findings before radio and debrief

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 12-05-PLAN.md — Wave 5 — Voice the ordnance call and verify session timing

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 12-06-PLAN.md — Wave 6 — Warn on run-in limits and score confirmed releases

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 12-07-PLAN.md — Wave 7 — Judge mapped egress and voice the four restriction calls

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 12-08-PLAN.md — Wave 8 — Rank check-fire, preserve independent calls and escalate confirmed mistakes

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 12-09-PLAN.md — Wave 9 — Record releases after heard aborts and voice combined calls

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 12-10-PLAN.md — Wave 10 — Place neutral trucks without changing required targets

**Wave 11** *(blocked on Wave 10 completion)*
- [x] 12-11-PLAN.md — Wave 11 — Warn on a steady wrong lock and direct the pilot back after a hit

**Wave 12** *(blocked on Wave 11 completion)*
- [x] 12-12-PLAN.md — Wave 12 — Interrupt for danger close and friendly damage, then verify all target clips

**Wave 13** *(blocked on Wave 12 completion)*
- [x] 12-13-PLAN.md — Wave 13 — Correct misses from real impacts in the single damage report

**Wave 14** *(blocked on Wave 13 completion)*
- [x] 12-14-PLAN.md — Wave 14 — Count required vehicles and replay every debrief pass

**Wave 15** *(blocked on Wave 14 completion)*
- [x] 12-15-PLAN.md — Wave 15 — Grade one frozen sortie from compliance, economy and collateral

**Wave 16** *(blocked on Wave 15 completion)*
- [x] 12-16-PLAN.md — Wave 16 — Keep best CAS grade and preserve saved times

**Wave 17** *(blocked on Wave 16 completion)*
- [x] 12-17-PLAN.md — Wave 17 — Verify three solo missions, independent radio calls and the Windows package
**UI hint**: yes

### Phase 13: Multiplayer Integration
**Goal**: Players share one battlefield in LAN multiplayer under one protocol version bump: the A-10 in the lobby, a Ground War match with server-held ground units, air defences that threaten both sides, and a match that survives the host leaving.
**Mode:** mvp
**Track**: Shared. Needs nothing from Phases 10 to 12, but shares `FlightSession.ts` with Track 2, so do not execute both at once in one checkout.
**Depends on**: Phase 4, Phase 5
**Requirements**: MP-01, MP-03, MP-04, MP-05, MP-06, MP-07, MP-08
**Release rule**: Not published on its own. Released together with Phase 13.1, so players see one protocol change (2 → 3).
**Success Criteria** (what must be TRUE):
  1. Players can select the A-10 in the multiplayer lobby. A client on the old protocol version is refused at join instead of desyncing.
  2. The server accepts lethal missile hits. Hits are sent in batches, so sustained gun fire stays under the server rate limit.
  3. Ground units exist in a Ground War match, owned by teams, and the server validates their hits and state. A late joiner sees the current state, including wrecks. AAA and SAMs engage players on the opposing team under a single authority.
  4. Ground kills are credited to the right player in scores and the kill feed. Players respawn into the shared match after death.
  5. When the host leaves or returns to the lobby, another flying player's game takes over the same battlefield after a short notice.
**Plans**: 19/19 plans executed across 17 waves. Two plans run side by side in waves 1 and 4, the rest are serial because they share `FlightSession.ts`, `GameServer.ts` and the message types. Do not publish a build before Phase 13.1 is finished.
**Wave 1**
- [x] 13-01-PLAN.md — Wave 1 — Count lethal missile hits, refuse old versions and prove the respawn
- [x] 13-02-PLAN.md — Wave 1 — Pick the A-10C in the lobby, launch it loaded and see it on other machines

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 13-03-PLAN.md — Wave 2 — Send all hits in groups ten times a second

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 13-04-PLAN.md — Wave 3 — Put the same mirrored ground forces in front of every player

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 13-05-PLAN.md — Wave 4 — Stay under the message limit and give missiles their full effect on players
- [x] 13-06-PLAN.md — Wave 4 — Pick Ground War in the lobby as a team-only match with shared unit rules

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 13-07-PLAN.md — Wave 5 — Bomb a truck and have every player see the wreck

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 13-08-PLAN.md — Wave 6 — Hurt ground units with every weapon, within what each weapon can do

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 13-09-PLAN.md — Wave 7 — Score ground kills and win by points, time or a cleared field

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 13-10-PLAN.md — Wave 8 — Show ground kills in the feed and on the boards

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 13-11-PLAN.md — Wave 9 — Join late to the true battlefield and start the next match clean

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 13-12-PLAN.md — Wave 10 — Hand the battlefield to another pilot when its owner drops out

**Wave 11** *(blocked on Wave 10 completion)*
- [x] 13-13-PLAN.md — Wave 11 — Let the host sit in the lobby and pause the firing after a handover

**Wave 12** *(blocked on Wave 11 completion)*
- [x] 13-14-PLAN.md — Wave 12 — Let both sides' air defences choose fairly among enemy pilots

**Wave 13** *(blocked on Wave 12 completion)*
- [x] 13-15-PLAN.md — Wave 13 — Deliver flak and SAM hits to the right pilot and score the loss correctly

**Wave 14** *(blocked on Wave 13 completion)*
- [x] 13-16-PLAN.md — Wave 14 — Show and announce surface-to-air missiles on every machine

**Wave 15** *(blocked on Wave 14 completion)*
- [x] 13-17-PLAN.md — Wave 15 — Draw the flak on every machine and measure the traffic

**Wave 16** *(blocked on Wave 15 completion)*
- [x] 13-18-PLAN.md — Wave 16 — Keep each unit's ammunition through a handover

**Wave 17** *(blocked on Wave 16 completion)*
- [x] 13-19-PLAN.md — Wave 17 — Verify a full session, update the server guide and run the final checks

### Phase 13.1: Multiplayer Weapons and Co-op CAS (INSERTED)
**Goal**: Players see each other's weapons, and a team can fly the CAS missions together with one shared JTAC and one team debrief.
**Mode:** mvp
**Track**: Shared, last. Split from Phase 13 on 2026-12-21 because the phase was too large.
**Depends on**: Phase 10, Phase 11, Phase 12, Phase 13
**Requirements**: MP-02, MP-09
**Release rule**: Released together with Phase 13. New messages stay under protocol version 3.
**Success Criteria** (what must be TRUE):
  1. Fire, impacts and damage from the GAU-8, bombs, rockets and Mavericks are visible to every player, within the server rate limit.
  2. A team can fly each CAS mission with a shared JTAC 9-line, mark, team callouts and BDA. Mistake calls stay private to the pilot at fault.
  3. The mission ends for everyone at once with one team grade and each pilot's own part. A lost pilot respawns in the air near the IP.
  4. If an in-game host quits, the others still get a debrief, marked incomplete.
**Plans**: 17 plans in 15 waves. Three plans run side by side in wave 1, the rest are serial because they share `FlightSession.ts`, `GameServer.ts` and the message types.

Plans:

**Wave 1**
- [ ] 13.1-01-PLAN.md — Wave 1 — See other pilots' gun fire (tracer slice)
- [ ] 13.1-02-PLAN.md — Wave 1 — Stand CAS units where briefed, marked, and report own kills only
- [ ] 13.1-03-PLAN.md — Wave 1 — Tell the guests on every normal host exit

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 13.1-04-PLAN.md — Wave 2 — Choose a CAS mission in the lobby and fly it with everyone on BLUE

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 13.1-05-PLAN.md — Wave 3 — See other pilots' bombs and rockets fall and burst

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 13.1-06-PLAN.md — Wave 4 — See guided, cluster and smoke weapons and Mavericks, within the message limit

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 13.1-07-PLAN.md — Wave 5 — End the mission for everyone at once by the server's verdict

**Wave 6** *(blocked on Wave 5 completion)*
- [ ] 13.1-08-PLAN.md — Wave 6 — Share both tasks, join late and keep progress through a handover

**Wave 7** *(blocked on Wave 6 completion)*
- [ ] 13.1-09-PLAN.md — Wave 7 — Share one mark

**Wave 8** *(blocked on Wave 7 completion)*
- [ ] 13.1-10-PLAN.md — Wave 8 — Hear every pilot's damage report and one check-fire

**Wave 9** *(blocked on Wave 8 completion)*
- [ ] 13.1-11-PLAN.md — Wave 9 — Keep mistake calls private to the pilot at fault

**Wave 10** *(blocked on Wave 9 completion)*
- [ ] 13.1-12-PLAN.md — Wave 10 — Respawn near the IP, out of reach of the air defences

**Wave 11** *(blocked on Wave 10 completion)*
- [ ] 13.1-13-PLAN.md — Wave 11 — Choose an air or runway start

**Wave 12** *(blocked on Wave 11 completion)*
- [ ] 13.1-14-PLAN.md — Wave 12 — Show one team grade and the own passes

**Wave 13** *(blocked on Wave 12 completion)*
- [ ] 13.1-15-PLAN.md — Wave 13 — Count lost jets, keep departed pilots' work and personal records apart

**Wave 14** *(blocked on Wave 13 completion)*
- [ ] 13.1-16-PLAN.md — Wave 14 — Give an incomplete debrief when the host quits

**Wave 15** *(blocked on Wave 14 completion)*
- [ ] 13.1-17-PLAN.md — Wave 15 — Verify a full session, update the server guide and run the final checks

## Research Flags

| Phase | Flag | Source |
|-------|------|--------|
| 1 | Do not trust CONCERNS.md as current: each fix needs a failing test before the fix (P-1). Add a seeded RNG seam for deterministic tests (P-3). S3 and S5 touch hot files, so land them back to back in one session. | PITFALLS 1, 3, 17, 18 |
| 2 | Needs a high-closure reproduction matrix and a hits-to-kill table per weapon (P-2, P-4). The relative-frame sweep is hand-rolled; no library (STACK). | PITFALLS 2–4; STACK |
| 3 | Research BFM state machines and closed-loop 1v1 metrics. Add a test that `physics/` and `avionics/FCS.ts` never read the AI tier (P-14, P-15). | PITFALLS 14, 15 |
| 4 | Add a test that the cues agree with the rounds (P-16). | PITFALLS 16 |
| 5 | Fix explosion speed at its cause: step once per tick (P-19). Throttle hit-marker spam at high fire rates (P-27). | PITFALLS 19, 27 |
| 6 | Research A-10 data: high-bypass thrust lapse, manual-reversion controls, possible engine-class / no-FBW path in FlightModel (P-7). There is no public drag polar or CLmax, so tune against the envelope test. | PITFALLS 6, 7; STACK gaps |
| 7 | Cost of caching terrain LOS, and AAA ballistics and fairness bands (P-11). Destroyed units become wrecks, not despawned (ARCH anti-pattern 6). | PITFALLS 11, 28 |
| 8 | Kokoro TTS packaging in the `dist:win` build; display text vs spoken respellings; a non-symmetric compass test; `textContent` only, no `innerHTML` (P-10, P-12, P-22). Military number words need a human listen. | PITFALLS 10, 12, 22; STACK |
| 9 | Build RoundRenderer before tuning anything else; add allocation and tick-budget tests (P-8). Add a pickle-at-pipper CCIP sweep test (P-9). | PITFALLS 8, 9 |
| 10 | PodCamera reuse for the Maverick seeker view is the main rendering risk. Laser/IR spot acquisition only for compatible seekers (P-25). Keep the loadout within weight and G limits (P-24). | PITFALLS 24, 25 |
| 11–12 | Callout dedupe and misfire control; one callout per event class in scripted runs (P-13). Check custom smoke/WP/laser shaders against the log depth buffer (P-20). | PITFALLS 13, 20 |
| 13 | Ground-entity authority and late-join snapshot design. Rate-limit budget against `msgRateLimit = 150` (P-5). | PITFALLS 5; ARCH P8 |

## Progress

Through PR #88, 9 of 14 phases (64%) are implemented and merged. Checked phases indicate merged implementation. Simulator acceptance is tracked separately. Dates refer to implementation completion. Phases 7 and 9 each have a single phase summary and no numbered plans, so they are excluded from the 44/91 plan count.

**Execution Order:**
Phase 1 first (serial). Then Track 1 (2 → 3 → 4 → 5) and Track 2 (6 → 7 → 8 → 9 → 10 → 11 → 12) run in parallel, within the dependencies above. Phase 13 can run any time after Phases 4 and 5. Phase 13.1 runs last.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundations & Track Seams | 10/10 | Merged | 2026-12-17 |
| 2. Hits That Register | 5/5 | Merged, UAT passed | 2026-12-17 |
| 3. Dogfight AI & Difficulty Tiers | 4/4 | Merged, UAT passed | 2026-12-17 |
| 4. Aiming Aids | 5/5 | Merged, UAT pending (#81) | 2026-12-20 |
| 5. Combat Feedback | 5/5 | Merged (#88), UAT pending | 2026-12-21 |
| 6. A-10 Airframe & Cockpit | 8/8 | Merged, 3 fixes awaiting retest | 2026-12-17 |
| 7. Ground Battlefield & Air Defences | Single pass | Merged, UAT pending (#82) | 2026-12-20 |
| 8. JTAC 9-Line Brief & Radio Voice | 3/3 | Merged, UAT passed (#86) | 2026-12-21 |
| 9. A-10 Gun, Bombs & Rockets | Single pass | Merged, UAT pending (#83 via #82) | 2026-12-20 |
| 10. Targeting Pod & Precision Weapons | 6/6 | UAT pending | - |
| 11. CAS Missions | 9/9 | UAT pending | - |
| 12. JTAC Callouts & CAS Debrief | 17/17 | In Progress | - |
| 13. Multiplayer Integration | 19/19 | In Progress | - |
| 13.1. Multiplayer Weapons and Co-op CAS | 0/TBD | Context gathered | - |
