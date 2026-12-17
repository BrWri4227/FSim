---
phase: 01-foundations-track-seams
plan: 07
subsystem: ui
tags: [hud, glass-hud, session-tick, tick-order, vitest, seam-s4]

requires:
  - phase: 01-04
    provides: "ui/combatFeedback.ts consumer of the session CombatEventBus (HIT feedback for the local pilot)"
  - phase: 01-06
    provides: "every weapon, kill credit and DESTROYED event on the session bus; createCombatFeedback wired in FlightSession"
provides:
  - "ui/hudSlots.ts: HudTrackSlots (combat?, comms?), CombatHudSlot, CommsHudSlot, createHudTrackSlots"
  - "HUD.setTrackSlots/getTrackSlots and GlassHUD.setTrackSlots/getTrackSlots (held, not drawn)"
  - "CockpitController.setHudTrackSlots forwarding to its GlassHUD"
  - "FlightSession.hudTrackSlots: one per-session slot object handed to both HUDs and combatFeedback"
  - "combatFeedback writes slots.combat.lastHitDealt on the local pilot's air hits"
  - "Numbered [1]-[10] tick-order block in FlightSession.tick with [5b] AirDefence, [6] Marks and [8] JtacDirector/CommsSequencer insertion points"
  - "FlightSession.tickOrder.test.ts pinning six ordering relations and one explosion-pool step per tick"
affects: [track-1-hud-render, track-2-comms, phase-04, phase-05, phase-07, phase-08, 01-08]

actuals:
  tokens: 6200
  tasks: 2
  commits: 2
plan_head_before: dc751c684659d651e52b57b764e029edc55fd214
plan_head_after: e18ac51debfdea0361d7992e0e0b2fd21b854ac1

tech-stack:
  added: []
  patterns:
    - "Shared HUD slot object: tracks write state into one HudTrackSlots reference that the HUD and GlassHUD both hold"
    - "Session tick as a numbered, commented order with named insertion points; new session systems slot in, never reorder"
    - "vi.mock with importOriginal spread plus named vi.fn spies so an ordering failure names the steps"

key-files:
  created:
    - src/renderer/ui/hudSlots.ts
    - src/renderer/FlightSession.tickOrder.test.ts
  modified:
    - src/renderer/ui/HUD.ts
    - src/renderer/cockpit/GlassHUD.ts
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/FlightSession.ts
    - src/renderer/ui/combatFeedback.ts
    - src/renderer/ui/combatFeedback.test.ts

key-decisions:
  - "Tick tested in place: tick touches about 20 top-level members, under the ~40 threshold, so the optional runSessionSystems extraction was NOT taken"
  - "The slot write uses the hit-dealt filter exactly (local shooter, AIR target, GUN or MISSILE), and replaces lastHitDealt while keeping the rest of the combat slot"
  - "hudTrackSlots is a readonly field initialiser on FlightSession, so it exists before the HUD, cockpit and combatFeedback are built"
  - "Tick-order stubs carry mockName so a reorder fails with the step names, not vi.fn()"

patterns-established:
  - "HUD track slots: track-owned HUD state goes through HudTrackSlots; drawing from a slot is the owning track's own work"
  - "Tick insertion points: AirDefence at [5b], Marks at [6], JtacDirector/CommsSequencer at [8]"

requirements-completed: [FND-06]

coverage:
  - id: D1
    description: "One per-session HudTrackSlots object reaches the HUD, the GlassHUD (via CockpitController) and combatFeedback; a local air hit writes combat.lastHitDealt and both HUDs read the same object back"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#a player gun hit writes the shared combat slot that both HUDs read back"
        status: pass
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#a later hit replaces lastHitDealt and keeps the rest of the combat slot"
        status: pass
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#a fused player missile hit reaches all four consumers once, with the MISSILE arguments"
        status: pass
    human_judgment: false
  - id: D2
    description: "AI and ground hits leave the HUD slots untouched"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#an AI gun hit is emitted under its owner id and gives the local pilot no feedback"
        status: pass
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#a ground hit by the local pilot gives no hit-dealt feedback"
        status: pass
    human_judgment: false
  - id: D3
    description: "FlightSession.tick order pinned: stepExplosionPool < player.update < syncMultiplayer < entityManager.update < awacs.update < audioManager.update < updateMissionEnd"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/FlightSession.tickOrder.test.ts#runs the pinned session steps in the documented order"
        status: pass
    human_judgment: false
  - id: D4
    description: "The shared explosion pool is stepped exactly once per tick on the session scene"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/FlightSession.tickOrder.test.ts#steps the shared explosion pool exactly once per tick, on the session scene"
        status: pass
    human_judgment: false
  - id: D5
    description: "No HUD pixel change: HUD.render and GlassHUD.update do not read the slots"
    verification:
      - kind: other
        ref: "grep -c trackSlots src/renderer/ui/HUD.ts == 3 (field, setter, getter only); GlassHUD diff adds only field, setter and getter"
        status: pass
      - kind: other
        ref: "npm run ci"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-17
status: complete
---

# Phase 1 Plan 07: Ordered session-systems block, tick-order test, and HUD/GlassHUD state slots Summary

**One per-session `HudTrackSlots` object shared by the 2-D HUD, the cockpit GlassHUD and combatFeedback (local air hits fill `combat.lastHitDealt`), plus a numbered `[1]`-`[10]` FlightSession.tick order with AirDefence, Marks and JtacDirector/CommsSequencer insertion points, pinned by a tick-order test.**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-17T16:09:42Z
- **Completed:** 2026-12-17T16:15:06Z
- **Tasks:** 2
- **Files modified:** 8 (2 created, 6 modified)

## Accomplishments

- `src/renderer/ui/hudSlots.ts` is the single hand-off point for track-owned HUD state. `combat` belongs to Track 1 and `comms` to Track 2.
- FlightSession creates one slot object per session and hands it to `hud.setTrackSlots`, `cockpit.setHudTrackSlots` (which forwards to the GlassHUD) and the combatFeedback deps.
- combatFeedback writes `slots.combat.lastHitDealt = { weaponClass, targetId, t }` on the local pilot's gun or missile hits on aircraft. AI and ground hits leave it alone.
- Nothing on screen changes. `HUD.render` and `GlassHUD.update` do not read the slots.
- `FlightSession.tick` now opens with a doc block listing steps `[1]` to `[10]`, and each step is marked `// [n]` in the body. The named insertion points are `[5b] AirDefence.tick` (Phase 7), `[6] Marks.tick` (Phase 8) and `[8] JtacDirector.tick / CommsSequencer.tick` (Phase 8). No statement moved.
- `FlightSession.tickOrder.test.ts` checks six `toHaveBeenCalledBefore` relations and that `stepExplosionPool` and `stepAircraftExplosions` run exactly once per tick on the session scene.

## Task Commits

1. **Task 1: One HUD state object, from FlightSession through combatFeedback to both HUDs** - `e83fdfd` (feat)
2. **Task 2: Document the tick order as one numbered block and pin it with a tick-order test** - `e18ac51` (test)

**Plan metadata:** the docs commit that follows this SUMMARY

## Files Created/Modified

- `src/renderer/ui/hudSlots.ts` - HudTrackSlots, CombatHudSlot, CommsHudSlot and createHudTrackSlots, with a header that documents the hand-off contract
- `src/renderer/ui/HUD.ts` - private `trackSlots` field, `setTrackSlots` and `getTrackSlots`. Not read in render.
- `src/renderer/cockpit/GlassHUD.ts` - the same field, setter and getter. Not read in update.
- `src/renderer/cockpit/CockpitController.ts` - `setHudTrackSlots(slots)` forwards to `glassHUD.setTrackSlots`
- `src/renderer/FlightSession.ts` - the `hudTrackSlots` field, handed to both HUDs and combatFeedback; the numbered tick-order comment block
- `src/renderer/ui/combatFeedback.ts` - `CombatFeedbackDeps.slots`, and the `lastHitDealt` write on a local air hit
- `src/renderer/ui/combatFeedback.test.ts` - slot-sharing tracer (real GunSystem hit, HUD, GlassHUD and the CockpitController forward), a merge-preserving replace, the MISSILE slot write, and untouched slots for AI and ground hits
- `src/renderer/FlightSession.tickOrder.test.ts` - the tick-order regression test (research P-18)

## Tick-order test: deliberate-swap experiment

The plan asks for proof that the test catches a reorder. Both experiments edited `src/renderer/FlightSession.ts` locally, ran `npx vitest run src/renderer/FlightSession.tickOrder.test.ts`, then restored the file from a backup. After the restore, the `git diff` was the 38 comment lines only and the test passed again (2/2).

1. Swapping `this.syncMultiplayer(dt)` and `this.entityManager.update(dt, this.player)` failed with:
   `FAIL  src/renderer/FlightSession.tickOrder.test.ts > FlightSession tick order > runs the pinned session steps in the documented order`
   `AssertionError: expected "syncMultiplayer" to have been called before "entityManager.update"`
2. Adding a second `stepExplosionPool(this.sceneManager.scene, dt)` after `player.stepJettisoned` failed with:
   `AssertionError: expected "stepExplosionPool" to be called 1 times, but got 2 times`

The first run of experiment 1 reported `expected "vi.fn()" to have been called before "vi.fn()"`. The stubs now carry `mockName`, so a failure names the steps involved.

## Decisions Made

- **`runSessionSystems` extraction not taken.** `tick` touches about 20 top-level members, under the plan's ~40 threshold, so the test calls `tick` directly through the prototype harness. The method body is unchanged apart from comments.
- **The slot write matches the hit-dealt filter exactly:** local shooter, AIR target, GUN or MISSILE. The write spreads the existing combat slot, so `lastRefusal` and later fields survive a hit.
- **`hudTrackSlots` is a readonly field initialiser,** so the object exists before the constructor builds the HUD, the cockpit and combatFeedback.
- **Named mocks.** Each pinned stub uses `vi.fn().mockName(...)`, so a reorder failure reads as step names.

## Deviations from Plan

None. The plan was executed as written. Two small additions stay within the task scope:
- The tracer also checks the `CockpitController.setHudTrackSlots` forward (the plan's key_link), not just `GlassHUD.setTrackSlots`.
- The missile tracer also checks the `MISSILE` slot write.

## Intentional seams (not stubs)

- `CombatHudSlot.lastRefusal` and `HudTrackSlots.comms` are declared but nothing writes them yet. That is the seam's purpose: Track 1 (Phases 4-5) writes refusals and draws the combat slot, and Track 2 (Phase 8) writes and draws comms. The phase goal does not depend on them, so they were not added to the WINDOWS ledger.

## Issues Encountered

- `FlightSession.ts`, `GlassHUD.ts` and `CockpitController.ts` use CRLF line endings. Scripted edits normalised to LF, applied the change, then restored CRLF. The diffs contain only the intended lines.
- Task 1's first typecheck failed: `Object.assign(Object.create(CockpitController.prototype), { glassHUD })` reduced to `never` because `glassHUD` is private. The fix was assigning through an `unknown` cast in the test. It was found and fixed before the commit.

## Verification

- `npx vitest run src/renderer/ui/combatFeedback.test.ts src/renderer/FlightSession.test.ts src/renderer/cockpit/PilotBody.test.ts`: 28/28 pass. The tracer gate re-ran it green before Task 2 started.
- Bite check on the slot write: neutralising it failed 3 tests (the slot tracer, the merge test and the missile tracer). The write was then restored.
- `npx vitest run src/renderer/FlightSession.tickOrder.test.ts src/renderer/FlightSession.test.ts src/renderer/FlightSession.freeFlightDeath.test.ts`: 12/12 pass
- `npm run ci` (typecheck, eslint, vitest): exit 0. 120 test files, 1307 passed and 4 expected-fail.
- Acceptance greps:
  - `setTrackSlots` appears in HUD.ts (1) and GlassHUD.ts (1)
  - `setHudTrackSlots` appears once in FlightSession.ts
  - `trackSlots` appears 3 times in HUD.ts
  - `toHaveBeenCalledBefore` appears 6 times in the tick-order test
  - `JtacDirector` (2) and `AirDefence` (2) both appear in FlightSession.ts

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Seam S4 is in place. Track 1 can draw from `slots.combat` in HUD.render or GlassHUD.update without touching FlightSession. Track 2 can write `slots.comms` and add JtacDirector and CommsSequencer at `[8]`.
- Plan 01-09 runs next in this wave (AirDefence, EntityManager, AGM guidance, MissileSystem). This plan did not touch any of its files.
- This plan does not close PR 3. The PR-3 rebase and gate belong to the closing plan.

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*

## Self-Check: PASSED

- FOUND: src/renderer/ui/hudSlots.ts, src/renderer/FlightSession.tickOrder.test.ts, 01-07-SUMMARY.md
- FOUND commits on HEAD: e83fdfd, e18ac51
