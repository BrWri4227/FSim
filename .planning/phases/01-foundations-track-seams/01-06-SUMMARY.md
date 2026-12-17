---
phase: 01-foundations-track-seams
plan: 06
subsystem: combat
tags: [combat, event-bus, hit-resolver, missiles, bombs, ai, sam, kill-credit, vitest, refactor]
status: complete

requires:
  - phase: 01-04
    provides: "CombatEvents union, CombatEventBus, Hittable + hittableFromAircraft, GunSystem.setCombatEventSink, PlayerAircraft.setCombatEventBus, FlightSession combatEvents bus, createCombatFeedback"
  - phase: 01-05
    provides: "HitResolver.pointProximity and blastTargets, hittableFromGround, MissileSystem rng seam"
  - phase: 01-01
    provides: "Missile pass-through and one-shot-kill it.fails repros with controls (tripwires that must keep their outcomes)"
provides:
  - "MissileSystem.setCombatEventSink(sink, { weaponClass }) emitting RELEASE, HIT (air and ground) and IMPACT; ground fuze via pointProximity, terrain splash via blastTargets(horizontal)"
  - "BombSystem.setCombatEventSink(sink, shooterId) emitting RELEASE, HIT and IMPACT; proximity via pointProximity, splash via blastTargets(horizontal)"
  - "EntityManager.combatEvents (fallback bus) and setCombatEventBus(bus); one HIT credit subscriber for every shooter; AI, wingman, SAM and debug sinks; DESTROYED before every AI, wingman and ground-unit removal"
  - "EntityManager.recordHit(targetId, sourceId, weaponClass?)"
  - "combatFeedback consumes HIT, RELEASE (launch sound and count) and DESTROYED (kill announcement)"
  - "FlightSession publishes the local player's DESTROYED on an in-jet death"
affects: [01-07, 01-08, 01-09, phase-02-hit-resolution, HIT-02, HIT-07, track-1-replays]

actuals:
  tokens: 20917
  tasks: 3
  commits: 3
plan_head_before: 18ab6191dc5b78b25a7ad1aa2a1cdffdb9a7c48e
plan_head_after: b9d74e1517b6175ebb1403d7ba8ee92d6465ce94

tech-stack:
  added: []
  patterns:
    - "A weapon system's events carry the shooter id the owner supplies (gun, bombs) or the id each missile was launched under (missiles), so one system can serve several launchers"
    - "EntityManager hands every AI/SAM/debug system one late-binding sink that reads the current bus at emit time, so swapping the bus re-wires all of them, orphaned missile systems included"
    - "Each removal site builds its DESTROYED draft literally and spreads the shared killCredit() lookup into it"
    - "Weapon-level parity tests write the old inline damage formula out in the test and compare with toBe"

key-files:
  created:
    - src/renderer/weapons/combatEvents.weapons.test.ts
    - src/renderer/entities/EntityManager.combatEvents.test.ts
  modified:
    - src/renderer/weapons/MissileSystem.ts
    - src/renderer/weapons/BombSystem.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
    - src/renderer/ui/combatFeedback.ts
    - src/renderer/ui/combatFeedback.test.ts
    - src/renderer/FlightSession.freeFlightDeath.test.ts
    - src/renderer/ui/HUD.ts

key-decisions:
  - "PlayerAircraft.setOnTargetHit was deleted: after FlightSession stopped calling it, no production or test code used it. PlayerAircraft.setOnMissileLaunch and its onMissileLaunch field were deleted for the same reason. MissileSystem.setOnTargetHit and GunSystem.setOnTargetHit stay, because the 01-01 repros, combatFixes and GunSystem tests use them"
  - "EntityManager.combatEvents is a getter returning the active bus (the fallback until setCombatEventBus), not a readonly field, so tests and the session always see the bus that is actually in use"
  - "setCombatEventBus moves only the HIT subscription. Every AI/wingman/SAM/debug sink is the same closure, which reads this.bus when it emits, so nothing needs re-wiring and missiles orphaned by a dead launcher follow the swap"
  - "onAIHitRemotePlayer is gated on a Set of every AI/wingman id this manager wired, kept after the aircraft is gone. The old per-AI closure kept reporting for orphaned missiles too, so checking the live enemies/wingmen lists would have dropped those reports"
  - "FlightSession now builds the bus right after the player, before EntityManager, so entityManager.setCombatEventBus(this.combatEvents) can follow construction directly"
  - "The credit subscriber now also records SAM, debug and ground-unit hits (new lastHitBy entries for the player and ground ids). Nothing reads those entries except the new DESTROYED killerId, so no visible behaviour changes"
  - "A missile that ends in the terrain through the expiry branch (inside the arming delay or 0.5 to 1 m above ground, so no splash) also publishes an IMPACT, so every terrain detonation has one"

patterns-established:
  - "Removal sites publish DESTROYED before tearing the entity down, so HIT -> DESTROYED order holds for the same target"

requirements-completed: [FND-05, FND-06]

coverage:
  - id: D1
    description: "A player missile hit on an aircraft is one HIT event that reaches HUD, audio, sortie stats and replay through combatFeedback with the old calls; the secondary fragments add no event; FlightSession no longer wires the player hit callback"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#combat feedback tracer: player missile hit to HUD, audio, stats and replay"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/MissileSystem.oneShotKill.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/MissileSystem.passThrough.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Missile ground fuze and splash, and bomb proximity and splash, go through pointProximity/blastTargets with unchanged damage; each damaged unit is one GROUND HIT, each terrain detonation one IMPACT, each launch or drop one RELEASE"
    requirement: FND-05
    verification:
      - kind: unit
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/combatFixes.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "AI, wingman and SAM weapons publish under their own id; one EntityManager HIT subscriber records credit for every shooter and forwards AI hits on remote players with the old arguments; DESTROYED for AI, wingmen and ground units carries killerId from the credit window, after the HIT"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/entities/EntityManager.combatEvents.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/entities/EntityManager.kills.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/entities/EntityManager.wingmen.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Launch sound/count and kill announcements come from RELEASE and DESTROYED under the old conditions (IR/ARH only; player AI kills and every ground kill; never wingmen, own death or live multiplayer); the local player's in-jet death publishes one DESTROYED"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.freeFlightDeath.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "In a live sortie, missile launch tones, hit cues, kill feed lines and kill sounds play exactly as before"
    requirement: FND-06
    human_judgment: true
    rationale: "The tests drive real weapon systems and EntityManager with stub consumers; the real HUD and AudioManager inside a running FlightSession are not exercised by any test. Plan 01-09 owns the PR-3 smoke check"

duration: 15min
completed: 2026-12-17
---

# Phase 1 Plan 06: Missiles, bombs, AI and SAM weapons, and kills on the one event stream Summary

**Every remaining weapon now publishes on the session's combat bus. Player, AI and SAM missiles, and bombs, emit RELEASE, HIT and IMPACT. Their ground checks run through `HitResolver.pointProximity` and `blastTargets`. EntityManager records kill credit from one HIT subscriber and publishes DESTROYED. `combatFeedback` now plays the launch, hit and kill feedback that FlightSession used to wire by hand. Damage values and feedback conditions are unchanged.**

## Performance

- **Duration:** about 15 min (start 2026-12-17T15:51:35Z, end 2026-12-17T16:07:08Z)
- **Tasks:** 3 (1 tracer, 2 auto)
- **Files:** 11 (2 created, 9 modified); +1260 / -132 lines

## Accomplishments

- **Missile air hits (tracer).** `MissileSystem` emits one HIT per fused air detonation, right after the old `onTargetHit`. Damage is `severity`, `zone` is the picked zone, and `impactNED` is the missile position. The silent secondary fragments stay part of that one HIT. `PlayerAircraft.setCombatEventBus` wires the missile system. FlightSession's player hit-callback wiring is gone, and its HIT subscriber credits and replicates gun and missile hits.
- **Missile ground checks.**
  - The ground fuze uses `pointProximity` against hittables built once per update. The destroyed and own-launcher skips and the first-hit break are unchanged.
  - The terrain splash uses `blastTargets(..., { horizontal: true })` and filters out the launcher.
  - Each damaged unit gets one GROUND HIT, and each terrain detonation gets one IMPACT.
  - `launch` emits RELEASE with a copy of the shooter's position and velocity.
- **Bombs.** `BombSystem` gained `setCombatEventSink(sink, shooterId)`. `drop` emits RELEASE with class BOMB. Proximity uses `pointProximity`. The terrain splash uses `blastTargets(horizontal)` and keeps the 0.85 factor. Each damaged unit gets a HIT, followed by one IMPACT.
- **EntityManager.**
  - Has a fallback bus (`combatEvents`) and `setCombatEventBus`.
  - One HIT subscriber does `recordHit(target, shooter, weaponClass)` for every shooter.
  - It also forwards AI and wingman GUN or MISSILE hits on remote players to `onAIHitRemotePlayer` with the old arguments.
  - AI and wingman guns and missiles are wired at spawn. SAM missiles carry `weaponClass: 'SAM'`.
  - The AI `setOnTargetHit` wiring is gone; `setOnDecoySuccess` stays.
  - DESTROYED is published before each removal in `despawn`, `despawnGround` and the wingman-loss path. `despawnGround` also drops the unit's credit entry.
  - `onEnemyDestroyed` and `onWingmanLost` still fire.
- **combatFeedback.**
  - RELEASE: the IR or ARH launch sound, then `stats.onMissileLaunch()`, for the local player's IR or radar missiles only.
  - DESTROYED: `notifyKillScored`, `notifyKill`, `KILL_CONFIRMED`, then `replay.mark('kill')`. This fires only solo, never for a friendly loss, and only for a bandit credited to the local player or for any ground unit.
  - FlightSession's `onEnemyDestroyed` and launch-callback handlers are deleted, and `creditAndReplicateLocalHit` no longer calls `recordHit`.
- **Player's own death.** An in-jet death publishes one DESTROYED for `player` (friendlyToLocal, no killer) when the pilot leaves the jet.
- `npm run ci` exits 0: 119 files, 1303 passed, 4 expected fail (the 01-01 `it.fails` set, unchanged).

## Task Commits

1. **Task 1 (tracer): player missile air hit on the bus** - `2bbb2b7` (feat)
2. **Task 2: ground hits, impacts and releases for missiles and bombs** - `316c4bb` (feat)
3. **Task 3: AI/SAM weapons, credit subscriber, DESTROYED, launch and kill presentation** - `b9d74e1` (feat)

## Verification log

| Check | Result |
|-------|--------|
| Task 1 verify (combatFeedback, combatFixes, passThrough, oneShotKill, FlightSession) | 5 files, 46 passed + 3 expected fail |
| Tracer gate (interactive, end-of-phase, automated-only verify) | re-run passed, expanded to Task 2 |
| `grep -c "player.setOnTargetHit" FlightSession.ts` | 0 |
| `grep -c setCombatEventSink MissileSystem.ts` | 1 (>=1) |
| `grep -c "kind: 'HIT'" MissileSystem.ts` | 1 (>=1) |
| Task 2 verify (combatEvents.weapons, passThrough, combatFixes, missileLockRules) | 4 files, 49 passed + 2 expected fail |
| `grep -c pointProximity BombSystem.ts` | 2 (>=1) |
| `grep -c blastTargets MissileSystem.ts` | 2 (>=1) |
| `grep -c "kind: 'IMPACT'" BombSystem.ts` | 1 (>=1) |
| `grep -c "kind: 'RELEASE'" MissileSystem.ts` | 1 (>=1) |
| Task 3 verify (EntityManager.combatEvents, combatFeedback, kills, wingmen, FlightSession) | 5 files, 60 passed |
| `grep -c "kind: 'DESTROYED'" EntityManager.ts` | 3 (>=3) |
| `grep -c "ai.gun.setOnTargetHit" EntityManager.ts` | 0 |
| `grep -c setOnMissileLaunch FlightSession.ts` | 0 |
| `grep -c KILL_CONFIRMED combatFeedback.ts` | 1 |
| `npm run ci` | exit 0 (119 files, 1303 passed, 4 expected fail), no lint warnings |
| Production callers of `setOnTargetHit` / `setOnMissileLaunch` | none (only the weapon-system setters themselves remain, for tests) |

### T-01-09 / T-01-11 review

- **Kill credit.** `killerId` comes from `killCredit()`, which uses the same lastHitBy lookup and `<= KILL_CREDIT_WINDOW_SEC` comparison that `isPlayerKill` always used, and `isPlayerKill` now calls it. EntityManager.combatEvents.test.ts covers four cases: a kill inside the window, a kill outside it, an AI-finished kill, and a wingman killed by a bandit's real gun round. kills.test.ts and wingmen.test.ts are unchanged and still pass.
- **onAIHitRemotePlayer arguments.** The subscriber passes `(e.shooterId, e.targetId, e.zone, e.damage, e.weaponClass)`. These are the values the old wrapper passed: the AI's id (its gun sink id or its missiles' `shooterEntityId`), the target's id, the zone, the severity, and 'GUN' or 'MISSILE'. It does this only for ids this manager wired as AI. A real bandit gun round on a remote player gives `(bandit, 'peer_2', zone, 0.22, 'GUN')`. Player, SAM and local-target hits are not forwarded.

## Decisions Made

See `key-decisions` above. The main one is the late-binding sink. Every AI, wingman, SAM and debug missile system gets the same closure, `e => this.bus.emit(e)`. `setCombatEventBus` therefore only has to move the HIT subscription, and missiles that outlive their launcher follow the swap without being tracked.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The free-flight death test harness had no combat bus**
- **Found during:** Task 3 (full `npm run ci`)
- **Issue:** `FlightSession.freeFlightDeath.test.ts` builds a partial FlightSession with `Object.create`, so `this.combatEvents` was undefined when the new in-jet DESTROYED was emitted.
- **Fix:** I gave the harness a real `CombatEventBus` and an event recorder. The in-jet death probe now asserts exactly one DESTROYED across several ticks. The voluntary-ejection probe and the still-flying control assert that nothing is published.
- **Files modified:** src/renderer/FlightSession.freeFlightDeath.test.ts
- **Commit:** b9d74e1

**2. [Rule 2 - Completeness] IMPACT on the missile expiry branch's terrain case**
- **Found during:** Task 2
- **Issue:** The plan named only the terrain-splash block. A missile that reaches the terrain inside its 0.6 s arming delay, or ends 0.5 to 1 m above the ground, explodes through the expiry branch instead. Without this fix it would publish no IMPACT, which breaks the "every terrain detonation publishes one IMPACT" truth.
- **Fix:** I added `if (onTerrain) this.emitImpact(m)` to that branch. Out-of-energy and battery expiry in the air still publish nothing. No consumer reads IMPACT yet, so nothing visible changes.
- **Files modified:** src/renderer/weapons/MissileSystem.ts
- **Commit:** 316c4bb

**3. [Rule 1 - Dead code] Deleted the player launch callback and its setter**
- **Found during:** Task 3
- **Issue:** Once FlightSession stopped calling `PlayerAircraft.setOnMissileLaunch`, nothing called it, and a grep found no test that did. The plan asked for this keep-or-delete decision explicitly only for `setOnTargetHit`, which was also deleted in Task 1.
- **Fix:** I removed the field, the setter and the call in `fireMissile`. The launch sound and count now come from RELEASE through combatFeedback.
- **Files modified:** src/renderer/entities/PlayerAircraft.ts
- **Commit:** b9d74e1

**4. [Rule 3 - Acceptance gate] DESTROYED drafts written out at each removal site**
- **Found during:** Task 3 acceptance check
- **Issue:** My first version used one `emitDestroyed` helper, so `grep -c "kind: 'DESTROYED'"` counted 1, below the gate of 3.
- **Fix:** Each of the three removal sites now builds its draft literally and spreads the shared `killCredit()` lookup into it. Behaviour is identical, and full CI was re-run green.
- **Commit:** b9d74e1

**5. [Minor] HUD.ts doc comment**
- The `notifyHitDealt` doc pointed at the deleted `PlayerAircraft.setOnTargetHit`. It now points at `ui/combatFeedback.ts`. Comment only. Commit 2bbb2b7.

**Total deviations:** 5 (1 blocking test fixture, 1 completeness, 1 dead-code removal, 1 gate restructure, 1 comment). **Impact:** none on gameplay. Damage formulas, fuze radii, splash falloff, the credit window and every feedback call are unchanged.

## Behaviour notes (unchanged on purpose)

- One edge differs in theory only. The old launch callback fired even when `MissileSystem.launch` returned early for an unknown weapon id. Now no RELEASE is published in that case, so no sound plays. Every IR and ARH store in the catalog has a spec, so this cannot happen in play.
- Every ground kill is still announced as the player's. HIT-07 corrects this in Phase 2.
- Credit and presentation still run in the same synchronous tick, but the order changed. EntityManager's HIT subscriber attaches first, so `recordHit` now runs before the HUD and audio calls. These are independent side effects, as in 01-04.

## Issues Encountered

- Most working-copy files are CRLF, and some files touched in earlier plans are LF. Edits went through a small scratchpad script that normalises to LF, replaces, and restores the original endings. Git stores LF (`* text=auto`), so the commits contain only content changes.

## Known Stubs

None.

## User Setup Required

None.

## Next Phase Readiness

- Plan 01-07 onward can rely on every weapon (player, AI, SAM, bombs) publishing RELEASE, HIT, IMPACT and DESTROYED on the session bus, with credit centralised in EntityManager.
- Plan 01-08 adds LAUNCH_REFUSED. combatFeedback is the place for its cue.
- Plan 01-09 closes PR 3. It owns the rebase onto `main`, `npm run build`, and the optional free-flight smoke check (D5 above).

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*

## Self-Check: PASSED

Both created test files exist; commits 2bbb2b7, 316c4bb and b9d74e1 are ancestors of HEAD.
