---
gsd_state_version: "1.0"
current_phase: 11
current_phase_name: CAS Missions
status: planned
stopped_at: Phase 12 context gathered
last_updated: "2026-12-21T21:51:13.555Z"
last_activity: 2026-12-21
last_activity_desc: Phase 08 complete; Phases 11 and 12 planned
state_head: f872088e1c012e8306de549b17761d743e8e42ba
progress:
  total_phases: 13
  completed_phases: 4
  total_plans: 61
  completed_plans: 39
  percent: 31
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-21)

**Core value:** A 1v1 guns dogfight against the AI is fair and readable: hits that should land do land and register, the AI commits to a turning fight, and the player can tell what is happening. It is winnable and losable on skill.
**Current focus:** Phase 11 planning complete. Phase 8 is complete. Execution depends on Phases 7 and 10.

## Current Position

Phase: 11 (CAS Missions) — PLANNED
Plan: 0 of 9 executed
Status: Waiting for Phases 7 and 10
Last activity: 2026-12-21 — Phase 08 complete; Phase 11 planned in seven waves

Phase 4 implemented 5 of 5 plans and awaits simulator acceptance in 04-UAT.md.

Progress: [███░░░░░░░] 31%

**Track positions (after Phase 1 lands):**
- Track 1 / Session A (Dogfighting): next is Phase 2, waiting on Phase 1
- Track 2 / Session B (A-10 + CAS + JTAC): Phase 6 executed 2026-12-17 (5/5 plans, verification human_needed — 7 manual checks in 06-UAT.md, run /gsd-verify-work 06). Phase 7 or 8 next after UAT.

## Performance Metrics

**Velocity:**
- Total plans completed: 22
- Average duration: -
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 10 | - | - |
| 2 | 5 | - | - |
| 3 | 4 | - | - |
| 08 | 3 | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 01 P01 | 33min | 3 tasks | 6 files |
| Phase 01 P02 | 5min | 3 tasks | 11 files |
| Phase 01 P03 | 5 min | 2 tasks | 4 files |
| Phase 01 P04 | 6min | 2 tasks | 12 files |
| Phase 01 P05 | 12min | 3 tasks | 9 files |
| Phase 01 P06 | 15min | 3 tasks | 11 files |
| Phase 01 P07 | 6 min | 2 tasks | 8 files |
| Phase 01 P09 | 4 min | 2 tasks | 6 files |
| Phase 01 P08 | 10 min | 3 tasks | 13 files |
| Phase 08 P01 | 22 min | 3 tasks | 36 files |
| Phase 08 P02 | 18 min | 2 tasks | 31 files |
| Phase 08 P03 | 25 min | 2 tasks | 17 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: 13 phases. Phase 1 serial; Track 1 = Phases 2–5; Track 2 = Phases 6–12; Phase 13 (MP) last and owns all wire files and the single PROTOCOL_VERSION bump
- [Roadmap]: HIT-08 (pooled round renderer) goes to Phase 9 in Track 2, because the GAU-8 rate drives it. Per research, Track 2 writes RoundRenderer.ts.
- [Roadmap]: A10-06 (A-10 survivability) goes to Phase 9 because it needs Phase 2's engine-loss damage. WPN-12 (full loadout and presets) goes to Phase 10, once the whole arsenal exists.
- [Roadmap]: MP-07 (server accepts lethal missile hits) stays in Phase 13, because no earlier phase edits wire files
- [Roadmap]: Track ownership rules for shared files are listed in ROADMAP.md (from the research/ARCHITECTURE.md conflict map)
- [Phase 01]: 01-01: Explosion speed (FDBK-04), free-flight death (HIT-09) and gamepad-disables-keyboard (HIT-10) triaged ALREADY FIXED; pinned by passing regressions
- [Phase 01]: 01-01: Missile pass-through (HIT-02), gun tunnelling (HIT-01) and no one-shot missile kill (HIT-03) are LIVE; pinned by it.fails beside same-harness controls; Phase 2 flips them, never deletes
- [Phase 01]: 01-01: CONCERNS 'Release gate is red' is stale (FA-18E turn entry exists); fix in the D-03 .planning docs PR
- [Phase 01]: 01-02: AIRCRAFT_IDS in src/shared/registry/ids.ts is the one aircraft id list; network validation reads it; rosterCompleteness.test.ts checks 11 named tables both ways
- [Phase 01]: 01-02: WEAPON_IDS keeps the legacy aim9m alias to match MISSILE_SPECS keys; 01-03 must keep sustainedTurnTableIds exported if turnPerformance.ts becomes a re-export
- [Phase 01]: 01-03: envelopes.ts reads turn bands from turnPerformance.ts (left untouched); descriptor table typed satisfies Record<AircraftId, EnvelopeDescriptor> so a new registry id fails typecheck until it has a descriptor
- [Phase 01]: 01-03: only the null-Vmax case is class-guarded (it.skipIf); supercruise, dash and G-check cases run for every class with per-descriptor values
- [Phase 01]: 01-04: combat/ lives in src/renderer/combat and imports nothing from three; HitResolver carries its own copy of the segment math instead of importing utils/MathUtils
- [Phase 01]: 01-04: HIT shooterId comes from the owner that wires the gun's event sink (PlayerAircraft passes LOCAL_PLAYER_SOURCE_ID), never from the round's hard-coded shooterEntityId (HIT-07 owns that)
- [Phase 01]: 01-04: combatFeedback and the gun credit subscriber attach after HUD/Replay construction; gun HIT dispatch runs feedback then credit/replication (independent same-tick side effects, no visible change)
- [Phase 01]: 01-05: proximityFuse inlines the old Warhead fuze math in the same op order, so parity is bit-exact
- [Phase 01]: 01-05: MissileSystem.setRng drives chaff, flare and wing-pick rolls; defaultRng calls Math.random per call so spies keep working
- [Phase 01]: 01-05: combat/ value imports limited to './' and '../types/', enforced by combatBoundary.test.ts
- [Phase 01]: 01-06: EntityManager gives every AI/wingman/SAM/debug weapon one late-binding sink that reads the current bus at emit time; setCombatEventBus only moves the HIT credit subscription
- [Phase 01]: 01-06: onAIHitRemotePlayer is gated on a set of every AI id ever wired (kept after death) so orphaned missiles still report, as the old per-AI closure did
- [Phase 01]: 01-06: PlayerAircraft.setOnTargetHit and setOnMissileLaunch deleted (no remaining callers); launch sound/count and kill announcements come from RELEASE/DESTROYED via combatFeedback
- [Phase 01]: 01-06: A missile that ends in terrain through the expiry branch also publishes IMPACT, so every terrain detonation has one
- [Phase 01]: 01-07: Tick order tested in place (about 20 members touched); the runSessionSystems extraction was not taken
- [Phase 01]: 01-07: One HudTrackSlots object per session is shared by the HUD, the GlassHUD and combatFeedback; combat.lastHitDealt is written only on local GUN/MISSILE air hits; no HUD reads the slots in Phase 1
- [Phase 01]: 01-07: FlightSession.tick insertion points: [5b] AirDefence.tick, [6] Marks.tick, [8] JtacDirector.tick / CommsSequencer.tick
- [Phase 01]: 01-09: SAM engagement moved to battlefield/AirDefence.tick as a second pass after EntityManager's ground despawn/update loop; AirDefence borrows samMissiles, EntityManager keeps ownership and bus wiring
- [Phase 01]: 01-09: AGM guidance branch moved to weapons/AGMGuidance.updateAGMGuidance(m, gt); groundById lookup stays in MissileSystem
- [Phase 01]: 01-08: refused-launch sound moved from AudioManager's inhibit-timer poll to combatFeedback on LAUNCH_REFUSED (same tick, no audible change); the 1.6 s NO LOCK timer stays on PlayerAircraft
- [Phase 01]: 01-08: air-to-ground target selection and release live in weapons/AirToGroundRelease.ts (Track 2 boundary); air-to-air launch gating in PlayerAircraft.launchAirToAir (Track 1); both return LaunchRefusal | null and spend the store on release
- [Phase 01]: 01-08: bomb data (BombSpec, MK82, GBU12, BOMB_SPECS) lives only in data/weapons/bombs.ts, no re-export from BombSystem; values unchanged (mass correction is Track 2)
- [Phase 08]: 08-01: Radio voices are JTAC am_michael, wingman bm_george, AWACS af_heart, player am_fenrir; all radio producers share one RadioVoice from AudioManager.createRadioVoice
- [Phase 08]: 08-01: An urgent radio call cuts off a playing routine call but never another urgent one
- [Phase 08]: 08-01: AWACS contacts are read digit by digit; values outside whole numbers 0 to 999 are text only; callsigns are shown but not spoken
- [Phase 08]: 08-01: Radio clips regenerate byte-identically because ONNX Runtime is seeded before each clip
- [Phase 08]: 08-02: ScenarioDescriptor.brief carries a CasBrief; comms text, spoken forms and clip ids derive from it, and FlightSession.briefing holds delivered-line state for the kneeboard
- [Phase 08]: 08-02: Say Again is F6, keyboard only; an interrupted brief line restarts once the radio is free
- [Phase 08]: 08-02: ScenarioSpawner offsets are mirrored east to west (pre-existing, in deferred-items.md); check map views against spawned positions
- [Phase 08]: Kneeboard is F7, keyboard only; saved keyboards already using F7 keep their key
- [Phase 08]: A tasking's target steerpoint is held after an overfly; other waypoints sequence as before
- [Phase 08]: The flight panel map frames the active tasking; the theatre view shows only the run in and target

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 1]: All ten plans verified on the phase branch. Both tracks await merge to main (D-02).
- [Cross-track]: Phase 9 hard-waits on Phase 2. Phase 8 is complete, and merged, so Phase 10 no longer waits on it. Phase 5's last plan (05-05) is implemented; FDBK-08 and FDBK-03 await a listening check.
- [Balance]: Track 2 is about 1.6x Track 1 (51 vs 32 requirements). Session A can take floater Phase 7 or 8 if it finishes early.
- [Phase 6]: No public A-10 drag polar or CLmax; tune against the envelope test (research/STACK.md gaps)

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-21T20:59:57.829Z
Stopped at: Phase 12 context gathered
Resume file: .planning/phases/12-jtac-callouts-cas-debrief/12-CONTEXT.md

Phase 4 acceptance: .planning/phases/04-aiming-aids/04-UAT.md
