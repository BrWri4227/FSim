---
phase: 01-foundations-track-seams
plan: 04
subsystem: combat
tags: [combat, event-bus, hit-resolver, gun, vitest, refactor, render-free]

requires:
  - phase: 01-01
    provides: "Green baseline and the gun-tunnelling it.fails repro with its stationary control, empty and list-order probes"
  - phase: 01-02
    provides: "Aircraft id registry (no direct use; wave ordering)"
  - phase: 01-03
    provides: "Envelope descriptors (no direct use; wave ordering)"
provides:
  - "Render-free combat/ contracts: CombatEvents (full five-kind union, CombatEventDraft, CombatEventSink, WeaponClass, TargetKind, ReleaseSnapshot, LAUNCH_REFUSAL/LaunchRefusal), CombatEventBus, HitVolume, Hittable + hittableFromAircraft, HitResolver.sweepRound + HitContact"
  - "GunSystem hit check goes through sweepRound and emits HIT drafts to an owner-wired sink (setCombatEventSink)"
  - "PlayerAircraft.setCombatEventBus; FlightSession per-session combatEvents bus, combatFeedback consumer, creditAndReplicateLocalHit"
  - "ui/combatFeedback.ts: HUD, audio, sortie-stats and replay consumer of HIT events"
  - "Gun parity/edge tests and bus edge tests"
affects: [01-05, 01-06, 01-07, phase-02-hit-resolution, HIT-01, HIT-07]

actuals:
  tokens: 10794
  tasks: 2
  commits: 2
plan_head_before: 6816c4cb17f1a57904a787658e5c304f86b0dad0
plan_head_after: 9de3c098aa4492a0ea2779a4fd5594b65bb004bd

tech-stack:
  added: []
  patterns:
    - "Weapon emits a CombatEventDraft to a sink wired by its owner; the owner supplies shooterId, never the round"
    - "Synchronous bus with snapshot dispatch and rethrow-first-error-after-full-dispatch"
    - "Hittable adapters read position/velocity live through getters, built once per update"
    - "combat/ carries its own copy of segment math instead of importing utils/MathUtils (which imports three)"

key-files:
  created:
    - src/renderer/combat/CombatEvents.ts
    - src/renderer/combat/CombatEventBus.ts
    - src/renderer/combat/CombatEventBus.test.ts
    - src/renderer/combat/HitVolume.ts
    - src/renderer/combat/Hittable.ts
    - src/renderer/combat/HitResolver.ts
    - src/renderer/combat/HitResolver.test.ts
    - src/renderer/ui/combatFeedback.ts
    - src/renderer/ui/combatFeedback.test.ts
  modified:
    - src/renderer/weapons/GunSystem.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/FlightSession.ts

key-decisions:
  - "combatFeedback and the gun credit subscriber are attached after this.hud and this.replay are constructed (the HUD and Replay do not exist yet at the old setOnTargetHit site); the bus itself is built and wired to the player next to the old hit wiring"
  - "Gun HIT dispatch order is feedback (stats, hud, audio, replay) then credit/replication (recordHit, aiLastDamageBy or sendHit); the missile callback likewise now calls recordHit after its presentation calls. All calls are independent side effects in the same synchronous tick, so nothing observable changes"
  - "HIT weaponId uses round.spec.id, which is the gun's own spec (identical to this.spec.id for every real round) and avoids a non-null assertion"
  - "The gun credit subscriber skips a HIT with no zone (sendHit requires one); every gun HIT carries a zone, so this never triggers today"
  - "On dispose the session disposes combatFeedback and disconnects the player's gun sink before disposing entities"

patterns-established:
  - "Bus consumer factory: createX(bus, deps) returns { dispose } with Pick<> deps for vi.fn testing"
  - "Parity oracle: the old helper (segmentPointDistance) is imported by the test file only and compared to the resolver to 9 digits"

requirements-completed: [FND-05, FND-06]

coverage:
  - id: D1
    description: "Player gun hit flows sweepRound -> HIT event on the session bus -> combatFeedback -> HUD, audio, stats, replay with the same calls and arguments; AI-owned and ground hits give no local feedback"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Gun hit behaviour unchanged: sweepRound parity with segmentPointDistance, 5.0/4.99/5.01 m radius edges, empty target list, two-target list-order; 01-01 tunnelling it.fails still fails and its control passes"
    requirement: FND-05
    verification:
      - kind: unit
        ref: "src/renderer/combat/HitResolver.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/GunSystem.tunnelling.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/GunSystem.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "CombatEventBus edge cases: no subscriber, registration and emission order, dispatch-time subscribe/unsubscribe, throwing subscriber, clock stamp"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/combat/CombatEventBus.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "In-game gun hit feel (hit cue, sound, replay mark) identical in a live sortie"
    requirement: FND-06
    human_judgment: true
    rationale: "The tracer test drives real GunSystem and bus with stub consumers; the real HUD/AudioManager wiring inside a running FlightSession is not exercised by any test"

duration: 6min
completed: 2026-12-17
status: complete
---

# Phase 1 Plan 04: combat/ contracts and the gun tracer Summary

**Player gun hits now go through a render-free `HitResolver.sweepRound`, become one typed `HIT` event on a per-session `CombatEventBus`, and reach HUD, audio, sortie stats and replay through `ui/combatFeedback.ts`, with hit behaviour unchanged.**

## Performance

- **Duration:** ~6 min of execution after context load (recorded start 2026-12-17T15:34:23Z, end 2026-12-17T15:39:52Z)
- **Tasks:** 2 (1 tracer, 1 auto)
- **Files:** 12 (9 created, 3 modified); +870 / -43 lines

## Accomplishments

- Five render-free `combat/` modules. No non-test file there imports `three` or `utils/MathUtils` (gate count 0; the same pattern on `src/renderer/weapons` counts 11, so the pattern does match real imports). `types/damage.ts`, the one value import (`isAirframeLost`), has no imports.
- `GunSystem.update` builds `enemies.map(hittableFromAircraft)` once per call and uses `sweepRound`. Impact spawn, zone, severity 0.22, `applyIncomingHit`, `onTargetHit` and `break` keep their order. A HIT draft goes to the sink after `onTargetHit`. `HIT_RADIUS`, the private `closestPointOnSegment` and the `segmentPointDistance` import are gone. `shooterEntityId: 'player'` in `spawnRound` is untouched (HIT-07).
- `FlightSession` has `combatEvents` (clock = `simTimeSec`), `combatFeedback`, a gun HIT credit subscriber and `creditAndReplicateLocalHit`. The old `setOnTargetHit` callback returns early for `GUN` and keeps the full missile path.
- Tracer test, parity/edge tests and bus edge tests are all green. `npm run ci` exit 0: 115 files, 1220 passed + 4 expected fail (the 01-01 `it.fails` set, unchanged).

## Task Commits

1. **Task 1 (tracer): gun hit end-to-end** - `4089a9d` (feat)
2. **Task 2: bus and gun resolver edge tests** - `9de3c09` (test)

## Verification log

| Check | Result |
|-------|--------|
| `vitest run combatFeedback, GunSystem, GunSystem.tunnelling, FlightSession` | 4 files, 19 passed + 1 expected fail |
| Tracer gate (interactive, end-of-phase, automated-only verify) | re-run passed, expanded to Task 2 |
| `npm run typecheck` | exit 0 |
| `grep -c sweepRound GunSystem.ts` | 2 (>=1) |
| `grep -c "segmentPointDistance(prevPos" GunSystem.ts` | 0 |
| `grep -c "function closestPointOnSegment" GunSystem.ts` | 0 |
| `grep -c createCombatFeedback FlightSession.ts` | 2 (>=1) |
| `grep -c "shooterEntityId: 'player'" GunSystem.ts` | 1 |
| combat/ three-or-MathUtils import count | 0 |
| `vitest run HitResolver, CombatEventBus, GunSystem, GunSystem.tunnelling` | 4 files, 30 passed + 1 expected fail |
| `grep -c sweepRound HitResolver.test.ts` | 10 (>=3) |
| `grep -c segmentPointDistance HitResolver.test.ts` | 7 (>=1) |
| `npm run ci` | exit 0 (115 files, 1220 passed, 4 expected fail) |

### Bus snapshot mutation (Task 2 acceptance)

`emit` was edited locally to iterate the live `byKind` and `anyListeners` arrays instead of a copy. `CombatEventBus.test.ts` then failed 3 of 8:
- self-unsubscribe: `expected [ 'a', 'c' ] to deeply equal [ 'a', 'b', 'c' ]` (b skipped)
- unsubscribe another: `expected [ 'a', 'c' ] to deeply equal [ 'a', 'b', 'c' ]`
- subscribe during dispatch: `expected [ 'a', 'late', 'late-any' ] to deeply equal [ 'a' ]`

The file was restored from a scratch copy (`git diff` clean) and re-run: 8/8 pass.

### T-01-08 diff review (sendHit payload)

`creditAndReplicateLocalHit` is the old callback's credit half moved verbatim: `recordHit(targetId, LOCAL_PLAYER_SOURCE_ID)`, the `!this.multiplayer || !this.localNetworkId` return, the `peer_`/`trackedAIIds` remote check, the `aiLastDamageBy` branch, and `sendHit({ sourceId: this.localNetworkId, targetId, zone, severity, weapon })`. For gun hits the arguments come from the HIT event: `targetId = enemy.entityId`, `zone` = the same `gunHitZoneFromBodyOffset` zone, `severity = e.damage` = 0.22, `weapon = 'GUN'`. These are the same values the old wrapper `cb(target.entityId, zone, severity, 'GUN')` passed. `FlightSession.test.ts` stays green.

## Decisions Made

See `key-decisions` above. The main one: consumers are attached after HUD and Replay are constructed. As a result the gun HIT dispatch runs feedback before credit, and the missile callback runs `recordHit` after its presentation calls. All of these are independent synchronous side effects in the same tick (HUD flash, sound, stat counter, replay mark, credit map, network send), so the reorder has no player-visible effect.

## Deviations from Plan

None that change scope. Small in-task adjustments:
- **[Rule 3 - Blocking] TS2367 after the GUN early return.** `weapon` narrows to `'MISSILE'`, so the copied `weapon === 'GUN' ? ... : ...` ternaries no longer compiled. They now use the MISSILE literals directly (`'HIT_DEALT_MISSILE'`, `'Missile hit'`), which is behaviour-identical. Commit 4089a9d.
- **[Rule 3 - Blocking] HUD/Replay not yet constructed at the old wiring site.** `createCombatFeedback` and the credit subscriber therefore sit right after `this.replay = new Replay(...)`. The bus and the player wiring stay next to the old callback, as the plan says. Commit 4089a9d.
- The tracer test also wires through a real `PlayerAircraft.setCombatEventBus`, to cover the owner wiring, and adds a dispose case and a no-sink case (the old callback still fires and nothing is emitted). These are extra assertions only.

**Total deviations:** 2 auto-fixed (both blocking, both in Task 1). **Impact:** none on gameplay.

## Issues Encountered

- The worktree files use CRLF line endings, so edits went through a small node script that normalises and restores CRLF. New files are LF; git converts them under `* text=auto`.

## Known Stubs

None.

## User Setup Required

None.

## Next Phase Readiness

- Plan 01-05 can extend `HitResolver.ts` (proximityFuse, pointProximity, blastTargets), add `hittableFromGround`, the `combatBoundary.test.ts` render-free test and the rng seam.
- Plan 01-06 migrates missiles onto the bus, then deletes the `player.setOnTargetHit` callback and the GUN early return.
- The HIT-07 fix for `shooterEntityId` stays for Phase 2.

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*

## Self-Check: PASSED

All 9 created files exist; commits 4089a9d and 9de3c09 are ancestors of HEAD.
