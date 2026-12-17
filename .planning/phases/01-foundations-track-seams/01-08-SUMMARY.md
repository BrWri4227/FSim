---
phase: 01-foundations-track-seams
plan: 08
subsystem: combat
tags: [launch-refusal, combat-events, player-aircraft, air-to-ground, bombs, extraction, seam-s5, pr-3, vitest]
status: complete

requires:
  - phase: 01-04
    provides: "LAUNCH_REFUSAL, LaunchRefusal and the LAUNCH_REFUSED member of CombatEventDraft; CombatEventBus; createCombatFeedback"
  - phase: 01-06
    provides: "PlayerAircraft.setCombatEventBus wiring the gun, missile and bomb sinks; RELEASE-driven launch sounds"
  - phase: 01-07
    provides: "HudTrackSlots.combat.lastRefusal; numbered session tick order"
  - phase: 01-09
    provides: "AGM guidance already out of MissileSystem (the other half of seam S5)"
provides:
  - "LAUNCH_REFUSED emitted by PlayerAircraft at every refused trigger pull (NO_SEEKER_TARGET, NO_RADAR_TRACK, NO_GROUND_TARGET), under the shooter id wired by setCombatEventBus"
  - "combatFeedback: LAUNCH_REFUSED -> audio.play('LAUNCH_REFUSED') + slots.combat.lastRefusal, local shooter only"
  - "weapons/AirToGroundRelease.ts: pickGroundTargetInCone, releaseAirToGround, AirToGroundReleaseResult, AirToGroundReleaseArgs"
  - "PlayerAircraft private launchAirToAir(store, enemies) and releaseAirToGround(store, groundTargets), both returning LaunchRefusal | null"
  - "data/weapons/bombs.ts: BombSpec, MK82, GBU12, BOMB_SPECS (single home, no re-export from BombSystem)"
  - "PR 3 gates green after the local rebase onto origin/main"
affects: [track-1-weapons, track-2-ground-attack, phase-04, phase-10, 01-10]

actuals:
  tokens: 11300
  tasks: 3
  commits: 3
plan_head_before: 99513a96b1188b1f6c7669919399ea5b1f61957c
plan_head_after: 9985b4d738783cbb3a183ca2651d0421b27a7834

tech-stack:
  added: []
  patterns:
    - "A weapon owner keeps the bus sink from setCombatEventBus and emits its own drafts (here LAUNCH_REFUSED) beside the sinks it hands its weapon systems"
    - "Release path as a free function returning a discriminated result (RELEASED / REFUSED with reason / NONE); the caller owns store rounds, timers and events"
    - "Game data tables live under data/weapons/ with no re-export from the system that flies them"

key-files:
  created:
    - src/renderer/weapons/AirToGroundRelease.ts
    - src/renderer/weapons/AirToGroundRelease.test.ts
    - src/renderer/data/weapons/bombs.ts
  modified:
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/ui/combatFeedback.ts
    - src/renderer/ui/combatFeedback.test.ts
    - src/renderer/ui/hudSlots.ts
    - src/renderer/audio/AudioManager.ts
    - src/renderer/audio/AudioManager.test.ts
    - src/renderer/weapons/BombSystem.ts
    - src/renderer/data/weapons/groundStores.ts
    - src/renderer/data/aircraft/rosterCompleteness.test.ts
    - src/renderer/weapons/combatEvents.weapons.test.ts

key-decisions:
  - "The refused-launch sound moved from AudioManager's rising-edge inhibit-timer poll to combatFeedback on LAUNCH_REFUSED. It now plays during player.update (tick step [3]) instead of audioManager.update (step [9]) of the same tick, so there is no audible difference; the trigger is edge-triggered and both run once per tick, so every refusal still gives exactly one sound"
  - "The 1.6 s weaponInhibitRemainSec timer stays on PlayerAircraft and still drives the HUD NO LOCK cue; it is set at two sites in fireMissile (air-to-ground and air-to-air), so deleting either breaks a test"
  - "PlayerAircraft.releaseAirToGround spends the store on RELEASED (the module never touches remainingRounds); with a LaunchRefusal | null return, fireMissile cannot tell RELEASED from NONE, so the private methods own remainingRounds = 0"
  - "Cone and range constants (0.7071, 0.866, 12000 m) live only in AirToGroundRelease.ts as named constants; pickGroundTargetInCone takes Infinity for the unranged LGB designation"
  - "Air-to-ground launches keep shooterId 'player', as before; refusals carry the id wired through setCombatEventBus (LOCAL_PLAYER_SOURCE_ID in a session)"

patterns-established:
  - "Track 2 pod designation, CCIP and GBU-12 / JDAM release work edits weapons/AirToGroundRelease.ts and data/weapons/bombs.ts, not PlayerAircraft"
  - "Track 1 launch gating and refusal reasons (Phase 4) edit PlayerAircraft.launchAirToAir"
  - "Anything that reacts to a refused launch subscribes to LAUNCH_REFUSED instead of polling weaponInhibitRemainSec"

requirements-completed: [FND-05, FND-06]

coverage:
  - id: D1
    description: "Every refused trigger pull publishes exactly one LAUNCH_REFUSED with the right reason (IR: NO_SEEKER_TARGET, datalink radar missile: NO_RADAR_TRACK, AGM: NO_GROUND_TARGET), plays the refused-launch sound once and writes slots.combat.lastRefusal, while the 1.6 s NO LOCK timer is unchanged"
    requirement: FND-05
    verification:
      - kind: integration
        ref: "src/renderer/ui/combatFeedback.test.ts#a heat-seeker with no seeker target is refused with NO_SEEKER_TARGET"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/combatFeedback.test.ts#a datalink radar missile with no launch track is refused with NO_RADAR_TRACK"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/combatFeedback.test.ts#an air-to-ground missile with no ground target in its cone is refused with NO_GROUND_TARGET"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/combatFeedback.test.ts#a later refusal replaces lastRefusal and keeps the rest of the combat slot"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/combatFeedback.test.ts#a refusal by another shooter is published but silent for the local pilot"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/combatFeedback.test.ts#a jet with no bus still sets the NO LOCK timer and emits nothing"
        status: pass
      - kind: unit
        ref: "src/renderer/audio/AudioManager.test.ts#sounds once for a new lock"
        status: pass
    human_judgment: false
  - id: D2
    description: "fireMissile split into launchAirToAir and releaseAirToGround; air-to-ground target selection and release live in weapons/AirToGroundRelease.ts with the 45-degree LGB cone, the 30-degree AGM cone and the inclusive 12 km AGM range pinned"
    requirement: FND-05
    verification:
      - kind: unit
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#keeps a target a hair inside the %s and skips one a hair outside"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#keeps a target at exactly the range limit and skips one just past it"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#skips destroyed targets and picks the closest live one"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#an unknown bomb id does nothing (NONE)"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#an AGM with no target is REFUSED with NO_GROUND_TARGET and launches nothing"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#an LGB with a target in its cone drops designated on that target position"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#a Mk-82 release drops one bomb and spends the store"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/AirToGroundRelease.test.ts#an AGM with a target in its cone launches and spends the store"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/missileLockRules.test.ts + src/renderer/weapons/combatFixes.test.ts (unchanged, green)"
        status: pass
    human_judgment: false
  - id: D3
    description: "BombSpec, MK82, GBU12 and BOMB_SPECS live in data/weapons/bombs.ts with unchanged values; every importer reads them from there and BombSystem keeps no re-export"
    requirement: FND-06
    verification:
      - kind: unit
        ref: "src/renderer/data/aircraft/rosterCompleteness.test.ts#WEAPON_IDS matches the MISSILE_SPECS and BOMB_SPECS keys"
        status: pass
      - kind: other
        ref: "npm run ci (typecheck + lint + 1341 tests) on 9985b4d after rebase onto origin/main"
        status: pass
    human_judgment: false
  - id: D4
    description: "End-of-PR-3 free-flight smoke check: gun and missile hits with the same hit sound and marker, kill feed and KILL_CONFIRMED, Mk-82 / GBU-12 destroying a ground target, refused IR launch sound plus NO LOCK, explosions unchanged"
    verification: []
    human_judgment: true
    rationale: "Needs a running game with audio and visuals; the headless executor cannot drive Free Flight or Strike Package. Not run, needs a manual in-game check (optional per CONTEXT, not blocking)."

duration: 10min
completed: 2026-12-17
---

# Phase 1 Plan 08: Launch refusals as typed events, the fireMissile split, and bomb data extraction Summary

**PlayerAircraft now publishes every refused trigger pull as a typed LAUNCH_REFUSED event (combatFeedback plays the sound and fills the HUD combat slot), fireMissile dispatches to launchAirToAir or releaseAirToGround with the ground path in weapons/AirToGroundRelease.ts, and the bomb table lives in data/weapons/bombs.ts. PR 3's gates are green on the rebased head.**

## Performance

- **Duration:** about 10 min
- **Started:** 2026-12-17T16:23:17Z
- **Completed:** 2026-12-17T16:33:00Z
- **Tasks:** 3 of 3
- **Files modified:** 13 (3 created, 10 modified)

## Accomplishments

- **Refusals are events.** Each refusal site in PlayerAircraft keeps `weaponInhibitRemainSec = 1.6` (the NO LOCK cue) and emits `LAUNCH_REFUSED` with a reason:
  - `NO_GROUND_TARGET`: an air-to-ground missile with no target in its cone
  - `NO_RADAR_TRACK`: a datalink radar missile with no launch track
  - `NO_SEEKER_TARGET`: any other missile with no target
- **Sound and HUD slot move to the event.** combatFeedback plays `LAUNCH_REFUSED` and writes `slots.combat.lastRefusal = { reason, weaponId, t }`, for the local shooter only. AudioManager's `prevInhibitSec` poll is gone.
- **The fire path is split.** `fireMissile` (same signature, same early return) sends bombs, LGBs and AGMs to the private `releaseAirToGround`, and everything else to the private `launchAirToAir`. Both return `LaunchRefusal | null`.
- **The ground path is its own module.** `weapons/AirToGroundRelease.ts` holds:
  - `pickGroundTargetInCone`, which reproduces both inline loops exactly
  - `releaseAirToGround`, which returns RELEASED, REFUSED or NONE
  - the 0.7071 / 0.866 / 12000 m constants. They no longer appear in PlayerAircraft.
- **Bomb data has one home.** `data/weapons/bombs.ts` holds BombSpec, MK82, GBU12 and BOMB_SPECS, moved verbatim (checked by diffing the removed lines against the new file). BombSystem imports only the type and has no re-export.

## Task Commits

1. **Task 1 (tracer): refused launch end to end, from PlayerAircraft through LAUNCH_REFUSED to combatFeedback** - `23c2adc` (feat)
2. **Task 2: split fireMissile into launchAirToAir / releaseAirToGround; extract AirToGroundRelease.ts** - `5db77c9` (refactor)
3. **Task 3: move bomb data to data/weapons/bombs.ts and close PR 3** - `9985b4d` (refactor)

The tracer feedback gate after Task 1 (human_verify_mode end-of-phase, automated-only verify) re-ran the verify suite: 4 files, 66 tests, all passing. Expansion continued from there.

## Files Created/Modified

- `src/renderer/weapons/AirToGroundRelease.ts`: new. The Track 2 boundary for air-to-ground target selection and release.
- `src/renderer/weapons/AirToGroundRelease.test.ts`: new. 17 tests:
  - cone edges a hair inside and outside 45 and 30 degrees
  - the 12000 m range edge (inclusive) and the unranged case
  - destroyed targets skipped, closest live target wins
  - NONE, REFUSED and RELEASED outcomes, with exact `drop` and `launch` arguments
  - real PlayerAircraft trigger pulls for a Mk-82 release, an AGM launch and an AGM refusal
- `src/renderer/data/weapons/bombs.ts`: new. Bomb data moved verbatim.
- `src/renderer/entities/PlayerAircraft.ts`:
  - keeps the bus sink and shooter id, and adds `emitLaunchRefused`
  - fireMissile dispatches to two paths, plus a `hardpointBody` helper
  - drops the BOMB_SPECS and quatRotateVec imports
- `src/renderer/ui/combatFeedback.ts`: adds the LAUNCH_REFUSED subscription, unsubscribed in dispose.
- `src/renderer/ui/combatFeedback.test.ts`: 7 refused-launch tracer tests on a real F-16C:
  - IR, datalink and AGM refusals
  - the slot keeps lastHitDealt across a later refusal
  - another shooter's refusal is silent
  - no bus, and after dispose
- `src/renderer/ui/hudSlots.ts`: doc comment now says lastRefusal is written.
- `src/renderer/audio/AudioManager.ts`: removes `prevInhibitSec` and the rising-edge poll. LOCK_ACQUIRED is kept.
- `src/renderer/audio/AudioManager.test.ts`: the test is now "sounds once for a new lock" and expects `['LOCK_ACQUIRED']`. It still feeds `weaponInhibitRemainSec: 1.6`, which proves the timer alone is now silent.
- `src/renderer/weapons/BombSystem.ts`: the bomb declarations are removed, and it imports the `BombSpec` type from the data module.
- `src/renderer/data/weapons/groundStores.ts`, `src/renderer/data/aircraft/rosterCompleteness.test.ts`, `src/renderer/weapons/combatEvents.weapons.test.ts`: read bomb data from `data/weapons/bombs`.

## PR-3 Gate (D-04)

| Gate | Pre-rebase (tree of 9985b4d) | Post-rebase (HEAD 9985b4d) |
|------|------------------------------|----------------------------|
| `npm run ci` | exit 0: typecheck clean, eslint clean, 123 files / 1341 passed + 4 expected fail | exit 0: same counts |
| `npm run build` | exit 0 | exit 0 |
| `npm run build:server` | exit 0 | exit 0 |

The rebase was a no-op. `git fetch origin main` showed origin/main still at `be6b5b2`, which is the plan's verified base and the branch's merge-base. `git rebase origin/main` reported "Current branch claude/phase-01-plans is up to date". The branch is 34 commits ahead and 0 behind, so there were no conflicts. PR 3 (plans 01-04 to 01-09) is ready to open. Nothing was pushed.

## End-of-PR-3 Smoke Check (optional, not blocking)

**Not run. It needs a manual in-game check.** The headless executor cannot drive a running game. In a Free Flight sortie with AI spawned from the debug overlay, and in Strike Package, check:

- [ ] A gun burst and a missile still hit and damage bandits, with the same hit-dealt sound and marker
- [ ] A bandit kill shows the kill feed line and KILL_CONFIRMED
- [ ] A Mk-82 or GBU-12 still destroys a ground target
- [ ] An IR missile fired with no target plays the refused-launch sound and shows NO LOCK
- [ ] Explosions look and last as before

## Decisions Made

- **Refused-launch sound timing.** The sound now plays during `player.update` (tick step [3]) instead of `audioManager.update` (step [9]), in the same tick. There is no audible difference. The trigger is edge-triggered (InputManager `fireMissileEdge`), and both steps run once per tick. The old poll fired on every rise of the timer, and the event fires on every refusal, so the sound count per refusal is unchanged.
- **Who spends the store.** The private `releaseAirToGround` and `launchAirToAir` set `store.remainingRounds = 0` after a release. Their `LaunchRefusal | null` return type (from the plan's interfaces) cannot carry RELEASED vs NONE back to `fireMissile`. `fireMissile` still owns the timer and the event.
- **Two refusal sites in fireMissile.** The 1.6 s timer assignment stays at two sites, one per path, as Task 1 placed them. A single shared site would let one path lose its cue without any test noticing.
- **Constants.** The cone and range constants are named in AirToGroundRelease.ts only. `pickGroundTargetInCone` skips the range check when `maxRangeM` is not finite, as the plan specifies. Infinity squared would also never skip.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Another BOMB_SPECS/MK82 importer the plan did not list**
- **Found during:** Task 3
- **Issue:** `src/renderer/weapons/combatEvents.weapons.test.ts` imported `MK82` from `./BombSystem`. With no re-export, typecheck would fail.
- **Fix:** It now imports `MK82` from `../data/weapons/bombs`. The plan's "any other grep hit" clause covers this.
- **Files modified:** src/renderer/weapons/combatEvents.weapons.test.ts
- **Verification:** `npm run ci` exit 0
- **Committed in:** 9985b4d

**2. [Rule 1 - Test fixture] The AGM trigger-pull test used the wrong altitude**
- **Found during:** Task 2
- **Issue:** The new player-level AGM launch test placed the jet at -3000 m. The jet's physics keeps its spawn altitude, so one `update` moved it back to -5000 m. The test target then sat outside the 30-degree cone, and the test failed while the code under test was correct.
- **Fix:** The fixture now uses the -5000 m convention of the other combat tests, with the target 9.5 km out (27.8 degrees below the nose, 10.7 km slant range).
- **Files modified:** src/renderer/weapons/AirToGroundRelease.test.ts (before its commit)
- **Committed in:** 5db77c9

**3. [Plan-internal criterion drift] Task 1's `grep -c "LAUNCH_REFUSAL\." PlayerAircraft.ts >= 3` is 2 at plan end**
- **Found during:** final re-run of all acceptance criteria
- **Issue:** The criterion read 3 at the Task 1 commit (23c2adc). Task 2 then moves the AGM branch, and its `NO_GROUND_TARGET`, into AirToGroundRelease.ts, exactly as Task 2's action says. So PlayerAircraft now has 2 (`NO_RADAR_TRACK`, `NO_SEEKER_TARGET`), and AirToGroundRelease.ts has 1. Across the two files there are still 3 typed reasons, and each is asserted by a combatFeedback test.
- **Fix:** None needed. Adding a third reference to PlayerAircraft only to satisfy the grep would be artificial.

Also removed the now-unused `quatRotateVec` import from PlayerAircraft (an eslint warning after the extraction, part of 5db77c9).

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 test fixture) and 1 documented criterion drift between tasks.
**Impact on plan:** None on behaviour. No change to launch gating, cones, range, timer or bomb values.

## Acceptance Criteria (final re-run on 9985b4d)

| Criterion | Result |
|-----------|--------|
| `prevInhibitSec` in AudioManager.ts == 0 | 0 PASS |
| `LAUNCH_REFUSAL\.` in PlayerAircraft.ts >= 3 | 2 at plan end (3 at 23c2adc). See deviation 3 |
| `weaponInhibitRemainSec = 1.6` in PlayerAircraft.ts >= 2 | 2 PASS |
| `private launchAirToAir` == 1 | 1 PASS |
| `private releaseAirToGround` == 1 | 1 PASS |
| `0.866` in PlayerAircraft.ts == 0 | 0 PASS |
| `export const BOMB_SPECS` in BombSystem.ts == 0 | 0 PASS |
| `export const BOMB_SPECS` in bombs.ts == 1 | 1 PASS |
| `massKg: 227` in bombs.ts == 1 | 1 PASS |
| `from './bombs'` in groundStores.ts == 1 | 1 PASS |

Mutation check on AirToGroundRelease.ts. Each change made exactly one test fail:
- AGM cone 0.866 to 0.85
- AGM range 12000 to 12001
- LGB cone 0.7071 to 0.69
- `>` to `>=` on the range skip

## Issues Encountered

None beyond the deviations above.

## Known Stubs

None. `slots.combat.lastRefusal` is written but not yet drawn by either HUD. That is the Phase 1 design from 01-07 ("in Phase 1 neither HUD reads them"), and Phase 4 draws refusal reasons.

## User Setup Required

None. No external service configuration required.

## Next Phase Readiness

- PR 3 (plans 01-04 to 01-09) is complete, rebased on origin/main `be6b5b2`, and green on ci, build and build:server. It is ready to open once the optional smoke check is done or waived.
- Track 1 (Phase 4, refusal reasons on the HUD) reads `slots.combat.lastRefusal` and edits `launchAirToAir`.
- Track 2 (Phase 10, pod designation, CCIP, GBU-12 / JDAM, the bomb mass correction) edits `AirToGroundRelease.ts` and `data/weapons/bombs.ts`.
- Plan 01-10 is next.

## Self-Check: PASSED

- FOUND: src/renderer/weapons/AirToGroundRelease.ts, src/renderer/weapons/AirToGroundRelease.test.ts, src/renderer/data/weapons/bombs.ts
- FOUND commits on HEAD: 23c2adc, 5db77c9, 9985b4d

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*
