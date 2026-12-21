# FSim

## What This Is

FSim is a desktop combat flight sim (Electron + Three.js + TypeScript) with a realism-first 6-DOF flight model, modelled avionics and cockpits, AI wingmen and bandits, single-player scenarios and LAN multiplayer. This milestone makes the core dogfight feel right and adds the A-10 Warthog as a full close-air-support aircraft with JTAC-driven CAS missions.

## Core Value

A 1v1 guns dogfight against the AI is fair and readable: hits that should land do land and register, the AI commits to a turning fight, and the player can tell what is happening — winnable and losable on skill.

## Requirements

### Validated

<!-- Inferred from the existing codebase (.planning/codebase/, 2026-12-16). -->

- ✓ Realism-first 6-DOF flight model (parametric drag/lift tables, Mach-aware thrust lapse, FCS with integral G limiter, control laws inside RK4) guarded by a performance-envelope test — existing
- ✓ Ten flyable jets (F-15C, F-16C, F/A-18C/E, F-22A, F-35A, MiG-29A, Su-27, Su-35S, Su-57) with exterior models, modelled cockpits, glass HUD and MFD pages — existing
- ✓ Air-to-air weapons (AIM-9X, AIM-120B, AIM-260, R-73, R-77, M61A1, GSh-30-1) with seekers, guidance and kinematics; countermeasures (CMDS, flares/chaff) — existing
- ✓ AGM-65 Maverick, ground stores data, a ground-target catalog and an A/A⇄A/G radar toggle — existing (basic)
- ✓ Avionics: radar, RWR, GPWS, targeting pod, AWACS, autopilot — existing
- ✓ AI pilots built from composable behaviours (BVR/WVR engage, evade missile, formation, takeoff, terrain avoidance); wingmen with formation and RTB — existing
- ✓ Single-player flow: main menu, mission select, loadout with presets, scenarios, pause, debrief with sortie stats, career logbook, replays — existing
- ✓ LAN multiplayer: teams, server-owned match state, host lobby, match end, interpolated remote entities, dedicated server — existing
- ✓ Takeoff/landing, runway spawn, landing aids, terrain with oceans/mountains, time of day and weather presets — existing
- ✓ Keyboard + gamepad input merged per frame; generated audio (cannon, flight sounds, impacts) — existing
- ✓ JTAC 9-line brief from one data model: offline voice clips, line-by-line comms text, kneeboard card, map overlay, HUD grid and steerpoints, shown on a development tasking — Phase 8

### Active

**Track 1 — Dogfighting**

- [ ] Gun rounds and missiles that should hit, register a hit (no tunnelling at high closure; proximity fuse works)
- [ ] Damage outcomes are believable (a solid missile hit can kill; gun damage accumulates sensibly)
- [ ] AI commits to within-visual-range turning fights instead of wandering or extending forever
- [ ] Selectable AI difficulty tiers (rookie → ace) that change skill, not physics
- [ ] Close-range aiming and tracking are easier to use (gunsight/lead cue, lock-on, padlock)
- [ ] Hits, damage and kills read clearly (visual effects at correct speed, audio, HUD cues; launch rejections explain themselves)

**Track 2 — A-10 Warthog (full CAS)**

- [ ] Flyable A-10: exterior model, modelled cockpit, realistic flight model data matched to published figures
- [ ] A-10 weapons: GAU-8/A Avenger 30 mm, AGM-65 Mavericks, unguided and guided bombs, on correct hardpoints
- [ ] Static ground battlefield: tanks, trucks and SAM/AAA sites, with SAMs and AAA that engage the player
- [ ] New single-player CAS missions built around those targets
- [ ] JTAC 9-line authored for each CAS mission, using the Phase 8 delivery (kneeboard, voice and comms text)
- [ ] JTAC 9-line is briefing-only (no clearance required to attack); the JTAC gives different callouts when the player hits the wrong target, ignores the attack restrictions, or uses the wrong ordnance; BDA is always given
- [ ] JTAC target marking by smoke/WP rocket, laser/IR spot (pod and Maverick can lock it), and coordinates
- [ ] A-10 selectable in existing scenarios (including air-to-air) and in the multiplayer lobby, with ground targets available in multiplayer matches

### Out of Scope

- Moving convoys and friendly troops on the CAS battlefield — deferred to a later milestone ("start static, grow later")
- JTAC clearance procedure (check-in, readback, IN call, "cleared hot") — user chose briefing-only
- Timing / time-on-target deviation callouts — not asked for
- Runtime browser speech (Web Speech API) for JTAC voice — robotic and machine-dependent; offline TTS files instead
- Other new aircraft beyond the A-10 — not part of this milestone

## Context

- Brownfield: codebase mapped 2026-12-16 in `.planning/codebase/` (7 docs). `FlightSession.ts` (~2100 lines) is the central coordinator; physics/avionics/weapons/AI are render-free and unit-tested with Vitest.
- Known dogfight bugs from the map's CONCERNS.md: missiles pass through targets (closest-approach fallback is dead code), gun rounds tunnel, a single missile hit never kills, AIM-120 silently refuses to launch without lock, explosions play 3–7× too fast, gamepad silently disables keyboard flight control.
- `npm run ci` (typecheck + eslint + vitest) is currently red — the release gate.
- Flight model direction since 2026-12-07 is "realistic as possible, matched to the scale of the game"; aircraft and the 300 km map are real-world scale. New aircraft data is tuned against published figures and guarded by `PerformanceEnvelope.test.ts`.
- Audio is generated offline by `scripts/generate-sounds.cjs`; JTAC voice should follow the same build-time-generated asset pattern.
- Multiple Claude sessions edit this repo in parallel; the two tracks touch mostly different code and are intended to run in parallel.
- Prior product audit (`PRODUCT_FEATURE_AUDIT.md`, Sep 2026) deferred AI difficulty tiers to NEXT — now pulled into this milestone.

## Constraints

- **Tech stack**: Electron + Three.js (pinned 0.165) + TypeScript, Vitest on node environment — existing app, no rewrites
- **Realism**: A-10 flight and weapon data must match published figures — the sim's stated direction
- **Release gate**: `npm run ci` and `npm run build` must be green when a phase lands
- **Multiplayer compatibility**: wire-protocol changes (new aircraft/weapons/ground targets) must bump protocol/build compatibility so mismatched clients are refused, not desynced
- **Assets**: models are procedural (`aircraftmodels/core/AirframeKit.ts`); no external 3D asset pipeline
- **Original content**: game content is original; no recreation of another game's assets

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Run dogfighting fixes and A-10 as parallel tracks | They touch mostly separate code; user wants both | — Pending |
| CAS battlefield starts static (tanks, trucks, SAM/AAA) | Ship CAS sooner; moving forces later | — Pending |
| JTAC 9-line is briefing-only with deviation callouts + BDA | Keeps flow light while still rewarding following the 9-line | — Pending |
| JTAC voice from offline TTS clips | Consistent quality, matches existing generated-audio pipeline | ✓ Good: Kokoro clips approved by listening in Phase 8 |
| Dogfight "done" = 1v1 guns vs AI feels fair | Concrete, testable bar for Track 1 | — Pending |
| Phases write automated tests for their requirements but do not run them; no verifier agent | User preference set at init (config: verifier off, nyquist_validation on) | — Pending |
| Planning docs are tracked in git (`commit_docs: true`) | User switched from local-only after the roadmap so docs reach the main checkout | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-21 after Phase 8*
