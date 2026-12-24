---
gsd_state_version: "1.0"
current_phase: 12
current_phase_name: JTAC Callouts & CAS Debrief
status: verifying
stopped_at: Completed 12-17-PLAN.md
last_updated: "2026-12-24T03:46:43.208Z"
last_activity: 2026-12-23
last_activity_desc: Completed 12-17
state_head: 5de8ee2dde16b52b4b20b244ac72ffe23babe3c1
progress:
  total_phases: 14
  completed_phases: 9
  total_plans: 91
  completed_plans: 76
  percent: 64
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-21)

**Core value:** A 1v1 guns dogfight against the AI is fair and readable: hits that should land do land and register, the AI commits to a turning fight, and the player can tell what is happening. It is winnable and losable on skill.
**Current focus:** Phase 12 — JTAC Callouts & CAS Debrief

## Current Position

Phase: 12 (JTAC Callouts & CAS Debrief) — EXECUTING
Plan: 17 of 17
Status: All 17 plans run — ready for verification; phase not marked complete
Last activity: 2026-12-23 — Completed 12-17 (solo sortie, radio queue and Windows package checks)

Progress: [████████░░] 84% of numbered plans (76/91). 9 of 14 phases implemented and merged (64%).

**Track positions**
- Track 1 / Session A (Dogfighting) — Verify packaged radio calls in a sortie.
- Track 2 / Session B (A-10 + CAS + JTAC) — Phase 10 (6/6) awaits simulator UAT. Phase 11 (9/9) awaits simulator UAT, and Phase 12 (17/17) has run all its plans on `claude/phase-12-jtac-debrief`. Its code review, security and coverage gates are done; simulator UAT (12-UAT.md) and the merge with main are next. Phase 12 planning review passed for all seven requirements and 21 decisions.
- Shared — Phase 13 is in progress (4/19). The A-10C is available in the lobby. Live-client tests cover lethal hits, protocol v3, respawn, remote stores, grouped hits, and shared Ground War placement. Plan 13-05 tests sustained hit traffic and replicates direct missile damage. Phase 13.1 (visible weapons, co-op CAS) follows Phases 10 to 12 and 13. Release Phases 13 and 13.1 together. Both tracks edit `FlightSession.ts`, so use separate checkouts for concurrent work.

**Simulator acceptance**
- Phases 2, 3 and 8 passed UAT.
- Phase 4 has five pending checks. Phase 6 needs a retest of three fixes. Phases 7 and 9 await simulator checks.

## Performance Metrics

**Velocity:**
- Total numbered plans completed: 48 of 91 (excludes single-pass Phases 7 and 9)
- Average duration: -
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 10 | - | - |
| 2 | 5 | - | - |
| 3 | 4 | - | - |
| 4 | 5 | - | - |
| 5 | 5 | - | - |
| 6 | 8 | - | - |
| 8 | 3 | - | - |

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
| Phase 13 P01 | 8min | 3 tasks | 10 files |
| Phase 13 P02 | 8min | 3 tasks | 9 files |
| Phase 13 P03 | 12min | 3 tasks | 12 files |
| Phase 13 P04 | 6min | 2 tasks | 10 files |
| Phase 12 P01 | 9 min | 3 tasks | 7 files |
| Phase 12 P02 | 4 min | 2 tasks | 6 files |
| Phase 12 P03 | 5 min | 2 tasks | 6 files |
| Phase 12 P04 | 18min | 3 tasks | 12 files |
| Phase 12 P05 | 6min | 2 tasks | 9 files |
| Phase 12 P06 | 12min | 3 tasks | 12 files |
| Phase 12 P07 | 14min | 2 tasks | 29 files |
| Phase 12 P08 | 12min | 3 tasks | 11 files |
| Phase 12 P09 | 12min | 2 tasks | 12 files |
| Phase 12 P11 | 15min | 3 tasks | 29 files |
| Phase 12 P12 | 11min | 3 tasks | 14 files |
| Phase 12 P13 | 12min | 3 tasks | 14 files |
| Phase 12 P14 | 10 min | 3 tasks | 8 files |
| Phase 12 P15 | 9 min | 3 tasks | 10 files |
| Phase 12 P16 | 3min | 2 tasks | 9 files |
| Phase 12 P17 | 25min | 3 tasks | 6 files |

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
- [Phase 12]: 12-01: requested weapons are CasTask.requestedWeapons (families in mission/cas/attackRules.ts); the card remark is built from it and remarks stay card-only
- [Phase 12]: 12-01: CasBda exposes no pass id or start time (12-04 adds pass identity); no CAS task authors a restrictedSector yet (12-07 adds it)
- [Phase 12]: Bomb and rocket releaseId is shooterId:CLASS:n, never reset; it stays in unresolvedReleaseIds until the last HIT and IMPACT are emitted
- [Phase 12]: 12-03: gun releaseId is shooterId:GUN:n per burst and a missile's is its id; missile RELEASE adds aimTargetId; gun IMPACT coalesces per burst
- [Phase 12]: AttackAssessor judges each release by releaseId only once nothing more can come of it, one mistake of a kind per CasBda pass
- [Phase 12]: A guessed (flight-path) threat aim does not exempt a release that damaged a briefed target
- [Phase 12]: A new JTAC call needs a CallPart in JTAC_CALL_PARTS, the same line in cas11.json and an entry in reachableCalls; join mid and end parts into one sentence and capitalise the first word
- [Phase 12]: 12-06: a run-in warning is not a deviation; a release breaking a limit already warned about is recorded with spoken false; only a pod lock marks a known threat run-in
- [Phase 12]: 12-06: off heading, below minimum and above maximum are text only until 12-07 voices them
- [Phase 12]: Releases that damaged a required target are judged for restrictions wherever the jet pointed
- [Phase 12]: Egress is judged only by the restricted sector; the depot egress heading is shown as advisory only
- [Phase 12]: 12-08: radio ranks are routine, urgent, abort, checkfire; a call cuts off only a lower rank and independent JTAC calls carry no key
- [Phase 12]: 12-08: JtacCallPolicy makes one mistake call a run; a mistake already warned of does not start the one-second combine window
- [Phase 12]: 12-09: the abort grace runs from the call's onStart on the latest tick's sim time; Released after abort is debrief-only, never spoken or counted towards escalation
- [Phase 12]: 12-10: neutral trucks are appended last in each roster (group parked, team RED), so earlier unit ids keep their index
- [Phase 12]: 12-11: a lock warning is never an abort and never counts; only a damaging hit is a wrong-target mistake, and a hit after a warning is always called
- [Phase 12]: 12-11: GMTI lock warnings cannot occur on the A-10C, which has no radar
- [Phase 12]: A friendly hit silences the wrong-target and danger-close calls of the same release, and of the same run within one second (12-12)
- [Phase 12]: Exactly at the danger-close limit draws no call, and no limit is set for air-to-air missiles (12-12)
- [Phase 12]: [12-13] A correction gives no advice from a release spent on a defence or from an air-to-air missile; it replaces the wreck reference
- [Phase 12]: [12-14] A debrief pass row names its tasking only when two were flown; gun rounds after a rearm count down from the takeoff load
- [Phase 12]: [12-15] A CAS grade reads only the listed passes; a pass with a near miss and a friendly hit is charged both
- [Phase 12]: [12-15] The first verdict freezes the CAS record; verdictTimeSec and score live on CasDebrief
- [Phase 12]: A CAS win writes only the casBests key (grade, then verdict time); old time-only records for CAS missions stay in bests, unread and unchanged
- [Phase 12]: A debrief row that means more than one vehicle says so, because collateral is charged per vehicle
- [Phase 12]: JTAC-09/10/11/13/14 and CAS-05/06 stay Pending until the in-game checks pass

### Pending Todos

Complete the outstanding simulator checks listed above.

### Blockers/Concerns

- Phase 11 depends on Phase 10. Phases 7 and 8 are merged.
- [Phase 6]: No public A-10 drag polar or CLmax; tune against the envelope test (research/STACK.md gaps)

### Roadmap Evolution

- Phase 13.1 inserted after Phase 13: Split from Phase 13 for size: visible weapons and co-op CAS. Released together with Phase 13.

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-24T03:46:41.132Z
Stopped at: Completed 12-17-PLAN.md
Resume file: None
