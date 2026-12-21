# Phase 12: JTAC Callouts & CAS Debrief - Research

**Researched:** 2026-12-21
**Domain:** In-game rule checks over the combat event bus, radio priority, offline voice clips, scored debrief (TypeScript, Electron, three.js, vitest)
**Confidence:** HIGH for code on `main` and on the Phase 8 branch; MEDIUM for everything that rests on Phase 10 and 11 plans; LOW for tuning numbers

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Wrong target and check-fire
- **D-01:** The JTAC warns on a steady weapon or pod lock on a wrong vehicle, and calls again, more strongly, when a weapon hits it. Only a hit counts against the score.
- **D-02:** Attacking a listed air-defence threat is always allowed. It draws no wrong-target call and no penalty, and weapons spent on it do not count against ordnance economy.
- **D-03:** A player weapon landing close to friendly vehicles without damaging any draws a check-fire call with the friendlies' direction and distance ("Check fire! Friendlies south, three hundred."). The mission continues and the debrief counts a danger-close deviation.
- **D-04:** A wrong-target call gives the direction and distance from the vehicle the player locked or hit to the briefed target ("Negative, wrong target. From that vehicle, target is north two hundred."), computed from real positions.

#### Restrictions
- **D-05:** For attack heading and altitude, the JTAC gives one early warning when the player is running in on the target outside the limits. It counts as a deviation only if the player releases anyway.
- **D-06:** The margin past a heading or altitude limit depends on the existing AI difficulty setting (Rookie, Regular, Veteran, Ace). Starting values shown to the user: about 20 degrees / 500 ft on Rookie, down to the exact limits on Ace. Tunable.
- **D-07:** Egress is judged only by the restricted area. Any way out is fine as long as the player does not fly through the restricted sector shown on the map. There is no direction check.

#### Wrong ordnance
- **D-08:** Using a weapon the remarks did not request on a briefed target draws the call while the player still carries a requested weapon. Once the requested weapons are gone, anything is allowed. The gun counts like any other weapon.
- **D-09:** If the player took off without any requested weapon, each pass with something else counts as wrong ordnance, because it was a loadout choice.

#### Corrections and radio traffic
- **D-10:** The correction from impacts is part of the one damage report per pass: "No effect. From hits, north one hundred. Two tanks remaining." There is no separate correction call.
- **D-11:** Repeats escalate in two steps, counted separately for each kind of mistake: a normal call the first time, then "Abort, abort, abort" with the reason from the second time.
- **D-12:** Releasing after an abort call does not stop the weapon or the mission. The debrief lists it as its own, heavier deviation ("Released after abort").
- **D-13:** Several mistakes close together in one pass are spoken as one combined call ("Off heading, below minimum."). Mistakes later in the same pass go to the debrief only.
- **D-14:** Check-fire is never combined. It is its own call and interrupts everything else.

#### Debrief and scoring
- **D-15:** The debrief shows one overall letter grade, A to F, plus part scores for restriction compliance, ordnance economy and collateral damage.
- **D-16:** The personal best on a CAS mission is the best grade, with the faster time breaking ties. Other missions keep time only. — **Reversibility:** costly — saved bests are plain seconds per scenario and aircraft, so existing records must still load.
- **D-17:** Ordnance economy compares weapons used with a par set for each mission. At or under par scores full marks.
- **D-18:** The debrief shows a pass-by-pass timeline. Each pass lists its weapons, mistakes and damage report, with a VIEW button that opens the replay at that moment, like the damage inspection section.
- **D-19:** A failed mission is graded F and still shows the full debrief. Collateral covers damaged friendlies, danger-close impacts and wrong-target hits.

### Claude's Discretion
- How long a lock must hold before a warning, and the danger-close distance.
- What counts as running in on the target, and hysteresis on every limit.
- Exact margins for Regular and Veteran.
- When the restricted sector starts and stops counting. It must not fire on the way in.
- Whether an exempt weapon use exists for WP rockets fired only to mark.
- Deviation weights, grade thresholds and par values.
- Call wording, how combined calls are assembled from clips, and how JTAC calls share the radio with wingman and AWACS below check-fire and abort.
- Calls about locking neutral vehicles or wrecks. A destroyed briefed target must not draw a wrong-target call.
- What the score does if the player uses Continue Flying after success.
- Whether the grade also appears in the career logbook.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.

Phase boundary (CONTEXT): the missions, marks, damage reports, friendly-kill failure and damaged-friendly check-fire call are Phase 11. Multiplayer callouts and scoring are Phase 13. Nothing here gates a weapon release (JTAC-07).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| JTAC-09 | Wrong target call (impact or lock on a non-briefed or friendly entity), check-fire and mission fail for fratricide | Lock sources, roles, roster, Gap 3 and Gap 4; fratricide verdict is PLANNED in 11-06 |
| JTAC-10 | Ignored restrictions (heading, min/max altitude, egress) at release or after | `RELEASE.shooterState`, `CasBrief` restriction fields, rules table, Gap 3 |
| JTAC-11 | Wrong ordnance versus the remarks' requested weapon | Gap 3: requested weapon does not exist anywhere yet |
| JTAC-13 | Corrections computed from actual impacts | Gap 1 (event semantics), correction rule, 11-05 report hook |
| JTAC-14 | Queued with priority and debounce; one call per deviation per pass; escalation; abort and check-fire preempt | Gap 5: the queue has two levels and needs four |
| CAS-05 | Debrief shows targets destroyed, deviations, BDA history, weapons used | Gap 2: `FlightResult.cas`, pass records, debrief section |
| CAS-06 | Scores restriction compliance, ordnance economy, collateral damage | Scoring recommendation, `CasBest` store (Gap 7) |
</phase_requirements>

## Summary

Phase 12 needs no new packages and, if Plan 11-02 lands as written, no Track 1 or wire-file edits. It is a set of pure modules in `mission/cas/**` that read the existing combat bus plus a per-tick snapshot at FlightSession slot [8], speak through the Phase 8 `RadioVoice`, decorate Phase 11's damage report, and hand a `cas` record to the debrief through `FlightResult`.

Four data gaps are not covered by any plan and must be added here: a requested weapon per task, altitude limits as named fields, a par value per task, and any non-briefed vehicle that is not a friendly. The Phase 8 brief model already holds a machine-checkable attack-heading window and restricted sector. The Phase 8 radio has only `routine` and `urgent`, and urgent calls never cut each other off, so D-14 and abort preemption need a priority-rank change in `RadioVoice`.

The combat events have traps that would produce false or missing calls: a CBU-87 emits a second `RELEASE` when it opens, a bomb that fuzes on a vehicle emits `HIT` but no `IMPACT`, cluster `HIT.impactNED` is the victim's position, and store counts are decremented after `RELEASE` is emitted.

**Primary recommendation:** Put all judging in one pure `AttackAssessor` plus a pure `CasScore`, fed by bus events and a tick snapshot, evaluated at [8] before Phase 11's pass close; extend `RadioVoice` to ranked priorities; store grades under a new `casBests` key.

## Project Constraints (from CLAUDE.md)

- vexp: call `run_pipeline` once at task start unless the task already names files and symbols; use `get_skeleton` for reading-only files; run `verify_done` before calling a multi-file task complete, then RUN the tests it names. [VERIFIED: .claude/CLAUDE.md]
- Literal text sweeps use native search, not vexp. On `status: "degraded"` use own tools. [VERIFIED: .claude/CLAUDE.md]

From ROADMAP (same authority for this phase):
- Track 1 owns `weapons/GunSystem.ts`, `weapons/MissileSystem.ts`, `weapons/Warhead.ts`, `systems/DamageModel.ts`, `types/damage.ts`, `ai/**`, `persistence/Settings.ts`, `weapons/AimingPicture.ts`, `ui/combatFeedback.ts`. [VERIFIED: .planning/ROADMAP.md:41]
- Track 2 owns `weapons/BombSystem.ts`, `weapons/AirToGroundRelease.ts`, `battlefield/**`, `mission/cas/**`, `entities/GroundTarget.ts`, `tools/tts/`, `audio/RadioVoice.ts` and others. [VERIFIED: .planning/ROADMAP.md:42]
- No earlier phase edits wire files; Phase 13 owns the only `PROTOCOL_VERSION` bump. [VERIFIED: .planning/ROADMAP.md:43]
- `ui/HUD.ts`, `cockpit/GlassHUD.ts`, the `AudioEvent` union and the ordered session block in `FlightSession.ts` are append-only hot spots. [VERIFIED: .planning/ROADMAP.md:44]

## Interface Status (read this before writing tasks)

Branch facts were read at `claude/phase-8-jtac-impl` HEAD `5c3420f` (08-03 committed during this research; no SUMMARY for it yet). Re-check at execution.

### EXISTS ON MAIN

| Interface | Where |
|---|---|
| `CombatEventBus.on(kind, fn)` returns unsubscribe; synchronous | `src/renderer/combat/CombatEventBus.ts:32` |
| `RELEASE` with `shooterState: { positionNED, velocityNED }`, `weaponId`, `weaponClass` | `src/renderer/combat/CombatEvents.ts:38-49` |
| `HIT` (`targetId`, `damage`, `impactNED`), `IMPACT` (`impactNED`), `DESTROYED` | `src/renderer/combat/CombatEvents.ts:50-80` |
| `WeaponClass = 'GUN' \| 'MISSILE' \| 'BOMB' \| 'ROCKET' \| 'AAA' \| 'SAM'` | `src/renderer/combat/CombatEvents.ts:17` |
| `GroundSpawnRole = 'TARGET' \| 'THREAT' \| 'FRIENDLY' \| 'NEUTRAL'`, `role?` on `ScenarioGroundSpawn` (not yet copied to the entity) | `src/renderer/types/mission.ts:81,106-108` |
| `GroundTarget.team`, `.groupId`, `.entityId`, `.state.positionNED`, `.state.destroyed` | `src/renderer/entities/GroundTarget.ts` |
| Pod lock: `TargetingPodState.lockedEntityId`, `.tracking`, `.active` | `src/renderer/avionics/TargetingPod.ts` |
| Radar ground lock: `radar.state.sttTargetId` while `mode === 'GMTI'` | `src/renderer/avionics/Radar.ts:195-198` |
| `gun.getRoundsRemaining()` and `refill()` | `src/renderer/weapons/GunSystem.ts:359-360` |
| `FlightOptions.aiSkill` (set for single player only, `App.ts:204`) | `src/renderer/FlightSession.ts:91` |
| Tick slot `[8]` insertion point | `src/renderer/FlightSession.ts:1051` |
| `recordBest(scenarioId, aircraftName, seconds)`, `recordSortie(record)` | `persistence/PersonalBest.ts:24`, `persistence/Logbook.ts:89` |
| `viewReplay(frames, onClose, { marks, startTime })` | `src/renderer/ui/ReplayViewer.ts` |
| `DebriefScreen` private `section` / `panel` / `damageInspection` | `src/renderer/ui/DebriefScreen.ts` |

### EXISTS ON PHASE 8 BRANCH (`.claude/worktrees/phase-8-jtac-impl`)

| Interface | Where |
|---|---|
| `RadioVoice.play(request): Promise<RadioOutcome>`, `whenIdle()`, `dispose()` | `audio/RadioVoice.ts:150-191` |
| `export type RadioPriority = 'routine' \| 'urgent'` | `audio/RadioVoice.ts:11` |
| Outcomes `'completed' \| 'interrupted' \| 'unavailable' \| 'expired' \| 'superseded' \| 'dropped' \| 'cancelled'` | `audio/RadioVoice.ts:13-27` |
| `RadioRequest { speaker, text, clips, priority?, key?, maxAgeSec?, signal?, onStart? }` | `audio/RadioVoice.ts:30-44` |
| `CasBrief` with `finalAttackHeadingDeg: { from: number; to: number }`, `restrictedSector: { halfAngleDeg: number; radiusM: number }`, `friendlies`, `remarks: readonly string[]` | `mission/cas/Brief.ts:26-47` |
| `bearingDeg`, `distanceM`, `restrictedBearings`, `briefRestrictions` (exported) | `mission/cas/Brief.ts:88-95,139-157` |
| `compass()` and `sayHundreds()` (NOT exported; export them) | `mission/cas/Brief.ts:118-134` |
| Restricted sector drawn on the map with label `NO OVERFLY` | `ui/BriefNavigation.ts` `drawBriefMap` |
| Kneeboard renders `briefRestrictions(brief)` and `brief.remarks` | `ui/BriefKneeboard.ts` |
| `FlightSession.radioVoice`, `presentRadio` (no HUD caption for `speaker: 'jtac'`), `endTasking()` | `FlightSession.ts:412,733,767` |
| `tools/tts/generate.py`, `catalog.json`, `audio/radioManifest.json`, `scripts/verify-radio-package.cjs` | see Gap 6 |

### PLANNED (no code)

| Interface | Plan and exact text |
|---|---|
| Role on the entity | 11-01: "Copy role alongside team and group in spawnGroundTargets and GroundTarget. Preserve the immutable roster with type, group and world NED position before despawn." |
| Task data file | 11-01: "derive each nine-line, restrictions, roles, day/weather, launch variants and recommended Tank killer preset from one typed task definition" (`mission/cas/CasCatalog.ts`) |
| Gun events | 11-02: "Emit GUN RELEASE with the canonical shooter and a copied snapshot on the first actual round of each burst, and GUN IMPACT at true terrain contacts using the existing sink." and "Bound observations per tick where timing is identical." |
| Pass accounting | 11-05: "Open on local attack activity and reset quiet time on contact... Wait five simulation seconds from the last impact and zero active local weapons before closing once." "keep immutable task-tagged history" (`mission/cas/CasBda.ts`; no method names given) |
| Damaged-friendly check-fire | 11-06: "Read actual positive local ground HIT damage by friendly ID and aggregate until [8] after final DESTROYED. Issue one Phase 8 check-fire text and voice request for a surviving damaged unit" |
| Depot limits | 11-06: "explicit authored altitude limits and egress route" (field names not given) |
| Rearm | 11-07: restores the flown station snapshot and gun in place |
| Re-task | 11-08: "Replace active roster, brief, radio generation, map, HUD, both steerpoints, delivered lines..." |
| Pod track and masking | 10-01: "Expose track and masking state to later plans." |
| Maverick seeker lock | 10-04: `weapons/MaverickSeeker.ts`; no signature in the plan |
| Weapon ids `agm65d`, `agm65h`, `agm65e`, `gbu38` | 10-RESEARCH.md:304 (research text, not plan text) |

## The Eight Open Points, Settled

### Gap 1: Gun burst start and terrain impacts

11-02 covers both: a `GUN RELEASE` per burst and `GUN IMPACT` at terrain contacts. Phase 12 adds nothing to `GunSystem.ts`. What remains, all on the Phase 12 side:

- `IMPACT` may be coalesced per tick. Do not treat one `IMPACT` as one round.
- A round that hits a unit emits `HIT` only (`GunSystem.ts:314-331`), so impact sets must be `IMPACT` plus ground `HIT.impactNED`.
- Count gun rounds from `player.gun.getRoundsRemaining()` deltas each tick, adding only decreases (rearm raises it). This also avoids the post-rearm undercount in `gunRoundsFired: (spec.gunSpec?.totalRounds ?? 0) - this.player.gun.getRoundsRemaining(),` (`FlightSession.ts:1606`). [VERIFIED]
- If 11-02 lands differently, that is a Track 1 handoff again. Make plan 1 verify the two events exist before anything else.

**Events that will mislead a naive subscriber** (all on main):

| Trap | Evidence | Rule |
|---|---|---|
| CBU-87 emits a second `RELEASE` when the dispenser opens, with the dispenser's low position as `shooterState` | `weapons/BombSystem.ts:255` `kind: 'RELEASE',` inside `openCluster` | Delete that emit (Track 2 owns the file; no test or consumer found that needs it). Otherwise every cluster drop reads as "below minimum" and counts twice |
| Bomb that fuzes on a vehicle emits no `IMPACT` | `BombSystem.ts:167` `detonated = true`, `:171` `if (!detonated && -b.positionNED[2] <= height) {`, `IMPACT` at `:186` is inside that branch | Impact set = `IMPACT` plus ground `HIT.impactNED`, de-duplicated by `t` and `weaponId`. Or add the `IMPACT` emit in the proximity branch |
| Cluster `HIT.impactNED` is the victim's position; the footprint radius is not on the event | `BombSystem.stepClusters`: `impactNED: [p[0], p[1], p[2]],` | For cluster corrections and danger close use the `IMPACT` centre plus `BOMB_SPECS.cbu87.cluster.maxRadiusM` |
| Store count is decremented after `RELEASE` is emitted | `PlayerAircraft.releaseAirToGround`: release, then `store.remainingRounds = 0` | Judge "still carries a requested weapon" at [8], not inside the listener |
| Destroyed units are despawned in [5] before [8] | `EntityManager.despawnGround`, `:468-490` | Resolve ids through the roster captured at spawn, not `getGroundTargets()` |

### Gap 2: SortieStats and FlightResult

`SortieStatsResult` carries `missilesFired`, `missileHits`, `gunRoundsFired`, `gunHits` and no bomb, rocket, AGM or per-pass data (`mission/SortieStats.ts:14-31`); `combatFeedback` counts only `IR_MISSILE` and `ARH_MISSILE` launches (`ui/combatFeedback.ts:56-62`). `FlightResult` has no CAS field (`types/mission.ts:166-`). [VERIFIED]

Do not extend `SortieStats` (the logbook persists it). Add one optional field, `FlightResult.cas?: CasDebrief`, built by the assessor:

```typescript
// mission/cas/casDebrief.ts (new; proposed shape)
type WeaponFamily = 'gun' | 'maverick' | 'bomb' | 'lgb' | 'jdam' | 'cluster' | 'rocket' | 'rocket_wp' | 'aam'
type DeviationKind = 'ATTACK_HEADING' | 'MIN_ALTITUDE' | 'MAX_ALTITUDE' | 'RESTRICTED_SECTOR'
  | 'WRONG_ORDNANCE' | 'WRONG_TARGET' | 'DANGER_CLOSE' | 'FRIENDLY_DAMAGED' | 'RELEASED_AFTER_ABORT'
interface PassRecord {
  taskId: string
  startSec: number                                  // first release or burst: the VIEW time
  weapons: { weaponId: string; count: number; onThreat: number }[]   // gun count = rounds
  deviations: { kind: DeviationKind; t: number; spoken: boolean }[]
  report: string                                    // the exact BDA text spoken
}
interface CasDebrief {
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
  compliance: number; economy: number; collateral: number   // 0..100
  parUnits: number; usedUnits: number
  destroyed: { name: string; count: number }[]; remaining: { name: string; count: number }[]
  passes: PassRecord[]
  verdictTimeSec: number
}
```

### Gap 3: Requested weapon and restricted sector

| Data | State | Action |
|---|---|---|
| Attack-heading window | EXISTS ON PHASE 8 BRANCH, required field | Make optional if 11 has not; judge only when present |
| Restricted sector | EXISTS ON PHASE 8 BRANCH: a pie slice at the target, centred on the friendlies' bearing, `halfAngleDeg` either side, out to `radiusM` | Use as D-07's area. Do not add a second egress shape. 11-06's "egress route" is a path, not a sector: confirm the depot task has a sector |
| Altitude limits | Not on `CasBrief`; 11-06 plans "explicit authored altitude limits" without names | Use 11's fields if present; else add `altitudeFt?: { min?: number; max?: number }` |
| Requested weapon | Nowhere. `remarks` is free text | Add `requestedWeapons: readonly WeaponFamily[]` to the task/brief and derive the remark line from it, so card and rule cannot differ |
| Par | Nowhere | Add `parUnits` to the task definition |
| Mission 1 | `CasBrief` requires friendlies, heading and sector; 11 says Open Field has no friendlies | 11 must make these optional. Verify at execution |

Altitude reference: feet MSL. The HUD shows `const baroFt = Math.round(mToFt(-s.positionNED[2]))` (`cockpit/GlassHUD.ts:142`) and line 4 is MSL feet, so the pilot can read the limit directly. [VERIFIED] If 11 authors AGL, follow 11 and say "above ground" on the card.

Recommended requested weapons (content choice, confirm): Open Field (Tank killer preset) `maverick, gun`; Timber Edge laser task `lgb, maverick`; Timber Edge WP re-task `gun, bomb`; Depot (Bombs preset) `bomb, lgb, jdam`. [ASSUMED]

Family mapping: `weaponClass 'GUN'` is `gun` (any id: `gau8`, `m61a1`, `gsh301`); `agm65*` `maverick`; `mk82` `bomb`; `gbu12` `lgb`; `gbu38` `jdam`; `cbu87` `cluster`; `hydra70_he` `rocket`; `hydra70_wp` `rocket_wp`; air-to-air ids `aam`. A test should assert every entry of `WEAPON_IDS` maps to a family (today: `'aim9x', 'aim120b', 'aim260', 'r73', 'r77', 'agm65', 'aim9m', 'mk82', 'gbu12', 'cbu87', 'hydra70_he', 'hydra70_wp'`, `shared/registry/ids.ts`). [VERIFIED]

### Gap 4: Ground roles and what is a "wrong vehicle"

Roles arrive with 11-01 (PLANNED). Rules for Phase 12:

| Unit | Lock (held) | Hit |
|---|---|---|
| Briefed required target, current task | nothing | scoring hit |
| `THREAT` | nothing | allowed (D-02) |
| `FRIENDLY` | wrong-target call (D-04 geometry) | check-fire only, never also wrong-target |
| `NEUTRAL` or any other live non-briefed unit | wrong-target call | wrong-target call and penalty |
| Destroyed unit or wreck | nothing | nothing |
| Previous task's targets | nothing (all dead by 11's re-task rule) | nothing |

**Content gap:** the three planned missions contain only targets, threats and friendlies (11-01: "two t90 and a ural TARGET... one optical AAA THREAT"; 11-06, 11-08 similar). No non-friendly wrong vehicle exists to hit, so success criterion 1 can only be shown on friendlies. See Open Question 1. Any added non-briefed unit needs `team: 'RED'` with role `NEUTRAL`: `GroundTeam` is only `'RED' | 'BLUE'` and `BLUE` will read as friendly. Also place every spawn check against actual world positions: positive `offsetM.right` places a unit west when heading north (Phase 8 `deferred-items.md`). [VERIFIED]

`EntityManager` currently emits `friendlyToLocal: false` for ground deaths (`EntityManager.ts:478`); 11-06 fixes it. Do not duplicate.

### Gap 5: Radio priority and preemption

What the queue does today: `urgent` cuts a playing `routine` call and goes ahead of waiting routine ones; "Urgent calls never cut each other off" (`RadioVoice.ts:235-247`). Interrupted calls are not requeued; the caller sees `'interrupted'` and replays. `MAX_PENDING = 16`, keyed calls expire after `KEYED_MAX_AGE_SEC = 8`, one unloadable clip makes the whole call text only. [VERIFIED]

That cannot deliver D-14 (check-fire over an AWACS missile call or an abort). Extend to four ranks in `audio/RadioVoice.ts` (Track 2):

| Rank | Priority | Calls |
|---|---|---|
| 0 | `routine` | brief lines, damage reports, wingman, AWACS contact |
| 1 | `urgent` | AWACS missile, wingman loss, JTAC first-time warnings, wrong target |
| 2 | `abort` | "Abort, abort, abort" calls |
| 3 | `checkfire` | check-fire (both 11's damaged-friendly call and D-03) |

Changes: preempt when the new rank is above the playing rank and is at least 1; insert ahead of every waiting lower rank; `trim()` drops the oldest lowest rank. Equal ranks never cut each other, so the existing urgent tests keep passing. Re-point 11-06's check-fire to `checkfire`. Give early warnings `maxAgeSec: 5` and `key: 'jtac-<kind>'`, so a late heading warning is never spoken. [ASSUMED values]

Also:
- JTAC calls get no HUD caption on the branch (`if (start.speaker !== 'jtac') ...`), and only brief lines have a comms line. Check what 11-05 adds; if none, add one JTAC comms line from `onStart`.
- 11-05's report playback must treat `'interrupted'` as "replay", not "done", or a check-fire will silently end the report or release the debrief early.
- 05-05 (Track 1) has not landed; wingman and AWACS are still text on `main` and the branch, so today only brief lines and JTAC calls share the voice channel. Do not edit `CombatRadio`.

### Gap 6: Voice clips

Pipeline (branch): `catalog.json` entries are `{id, speaker, phrase, spoken}`; `generate.py` synthesizes all of them (JTAC voice `am_michael`, speed 0.95), writes WAVs and the manifest; playback schedules clips back to back (each has 25 ms edge padding). [VERIFIED: tools/tts/generate.py, catalog.json, RadioVoice.ts:282-297]

**Conflict to check:** `generate.py` reads only `TOOL / "catalog.json"` (`:115`) and deletes every other WAV (`for stale in CLIPS.glob("*.wav"):` ... `stale.unlink()`, `:144-146`). 11-04 plans a separate `tools/tts/cas11.json` "using the landed generator schema". Phase 11 must teach the generator to merge inputs or append to `catalog.json`; Phase 12 must use whatever lands and never run a generator that sees only part of the catalog. [VERIFIED]

Fragments (reuse Phase 11's direction and distance clips if it made fragments, not whole phrases):

| Group | Clip ids (proposed) | Text | Count |
|---|---|---|---|
| Directions | `jtac.dir_n` ... `jtac.dir_nw` | "north," "north east," ... (match `COMPASS`) | 8 |
| Hundreds | `jtac.dist_h1`...`h9` | "one hundred" ... "niner hundred" | 9 |
| Thousands | `jtac.dist_k1`...`k9` | "one thousand" ... "niner thousand" | 9 |
| Short | `jtac.dist_50` | "fifty" (for under 75 m) | 1 |
| Check-fire lead | `jtac.checkfire_friendlies` | "Check fire! Friendlies" | 1 |
| Wrong-target leads | `jtac.wrong_lock`, `jtac.wrong_hit` | "Negative, wrong target. From that vehicle, target is" / "Negative! You are hitting the wrong target. From that vehicle, target is" | 2 |
| Abort lead | `jtac.abort` | "Abort, abort, abort." | 1 |
| Reasons, two intonations | `jtac.why_<kind>_mid` / `_end` | "Off heading", "below minimum", "above maximum", "restricted area", "wrong ordnance", "wrong target" (comma for `_mid`, full stop for `_end`) | 12 |
| Correction lead | `jtac.from_hits` | "From hits," | 1 |

About 44 clips. Assembly:

| Call | Clips |
|---|---|
| "Check fire! Friendlies south, three hundred." | `checkfire_friendlies, dir_s, dist_h3` |
| "Negative, wrong target. From that vehicle, target is north two hundred." | `wrong_lock, dir_n, dist_h2` |
| "Off heading, below minimum." | `why_heading_mid, why_min_end` |
| "Abort, abort, abort. Off heading." | `abort, why_heading_end` |
| "No effect. From hits, north one hundred. Two tanks remaining." | 11's "No effect", `from_hits, dir_n, dist_h1`, 11's remaining clips |

Round distance to the nearest 100 m (50 under 75 m). Build text and clip ids from one function so they cannot differ; export `compass` and `sayHundreds` from `Brief.ts`.

### Gap 7: Personal best format

```typescript
// persistence/PersonalBest.ts:3-13 [VERIFIED]
type Bests = Record<string, number>
// load(): keeps a value only if typeof value === 'number' && Number.isFinite(value) && value > 0
// stored under readJSON('bests'), key `${scenarioId}|${aircraftName}`
```

Do not put objects in `bests`: `load()` drops non-numbers and the next `writeJSON('bests', bests)` erases them. Add `persistence/CasBest.ts` with its own key `casBests`: `Record<string, { grade: 'A'|'B'|'C'|'D'|'F'; sec: number }>`, same composite key, validated on load. Improvement = better grade, or same grade and lower `verdictTimeSec`. `bests` is never touched, so existing records load unchanged and no migration is needed. Time-only CAS records made between Phase 11 and 12 are ignored. In `App.enterDebrief` (`:277-278`, records only on solo success) branch on `result.cas`.

Logbook: add optional `casGrade?` to `SortieRecord`; store it, add no UI.

### Gap 8: Pass rules and where the assessor sits

11-05: a pass opens on local attack activity and closes after 5 quiet sim seconds with no outstanding player weapons; `CasBda` runs at [8] and holds immutable history.

- Construct the assessor with the session bus (next to `createCombatFeedback`); subscribe to `RELEASE`, `HIT`, `IMPACT`, `DESTROYED` filtered to the local shooter; buffer in listeners, judge in `tick()`.
- At [8]: `assessor.tick(snapshot)` first, then `CasBda.tick`. Snapshot: sim time, player state, pod/GMTI/seeker lock, gun rounds remaining, stores, live ground units.
- The pass id belongs to `CasBda`. The assessor needs a "run" that starts earlier (run-in warnings happen before any release): a new run id starts when a pass closes, or when a run-in with no release is broken off (range opening and beyond 3 km). Dedupe key `(runId, kind)`.
- D-10: add to `CasBda` one injected hook, `correctionFor(passId): { bearingDeg, distanceM } | null`, called when it composes the report. 11-05 says "Never derive missed-impact advice"; any test asserting that must be updated in Phase 12.
- On `beginPhase` (re-task) swap roster, restrictions, requested weapons and par; keep history and escalation counts.
- On death or ejection, flush the open pass before the debrief.

## Recommendations for Claude's Discretion

All numbers are tunable constants in one file (`mission/cas/attackRules.ts`) and are [ASSUMED].

| Item | Recommendation | Reason |
|---|---|---|
| Lock hold | 3.0 s continuous on one vehicle, not masked; reset on change. Sources: pod, GMTI STT, Maverick seeker | Pod lock today can cycle through every vehicle (`cycleTarget`); 3 s lets the player step past a friendly |
| Danger close (impact to nearest friendly vehicle) | gun 50 m, rocket 50 m, Maverick 75 m, bomb/LGB/JDAM 150 m, cluster 170 m | About 3 times Mk-82 `lethalRadiusM: 50`; cluster is `maxRadiusM: 120` plus 50. Add an authoring test that every friendly is at least 300 m from every target |
| Running in | Airborne, 300 m to 5000 m horizontal from the target area, ground track (velocity, not nose) within 20 degrees of the bearing to it (drops out at 35), bank under 30 degrees, held 1.5 s | Keeps the base turn from warning. Altitude warning only inside 3000 m |
| Hysteresis | A run-in warning re-arms only after 3 degrees / 100 ft back inside the limit, and still once per run. No hysteresis at release; compare whole degrees and nearest 10 ft | Matches what the HUD shows |
| Margins (D-06) | ROOKIE 20 deg / 500 ft, REGULAR 12 / 300, VETERAN 5 / 150, ACE 0 / 0. `options.aiSkill ?? 'REGULAR'` | Monotonic between the two approved ends |
| Restricted sector | Arm at the first release of a run; violation after 1 s continuously inside; disarm when beyond `radiusM + 500` m from the target. Once per run | Cannot fire on the way in; covers multi-burst egress |
| WP rockets | `hydra70_wp` is exempt from wrong ordnance and economy unless it damages a briefed target. Restrictions, danger close, friendly and wrong-target rules still apply | WP is `damageAtCenter: 12`, `lethalRadiusM: 6`, a marker |
| Which weapons hit a threat (D-02) | At release, aim = the unit within 10 degrees of the velocity vector (Maverick: its `targetEntityId`); a threat aim skips heading, altitude and ordnance checks. For economy, a detonation nearer a threat than any target (within the weapon's radius) is `onThreat`; a gun burst follows the majority of its impacts | Events carry no release id, so attribution is by impact |
| Wrong ordnance "on a briefed target" | Judge at release when running in or aimed at the target area; otherwise at first impact inside the target area | Releases carry no target |
| Carries a requested weapon (D-08/D-09) | Snapshot the launch inventory; if it has none requested, every run with anything else is wrong ordnance; else only while a requested store or gun round remains at release | Direct reading of D-08 and D-09 |
| Combined call | Collect mistakes for 1.0 s from the first, speak one call, then nothing more for that run. Exceptions: the hit call after a lock warning (D-01) and check-fire (D-14) | D-13 |
| Escalation | Count per kind per sortie, one per run, whether spoken or debrief-only. Count 1 normal, 2 and later abort | D-11 |
| Released after abort | A release at least 2 s after the abort call's `onStart`, in the same run | Stops a salvo already leaving the rails from counting |
| Lock then hit on the same vehicle | One mistake; the hit call is the stronger wording, or the abort form if already escalated | D-01 |
| Check-fire reference | Direction and distance from the target to the nearest friendly (line 8 frame). One per run for danger close, one for damage; no escalation | "three hundred" cannot be measured from an impact that is inside danger close |
| Neutral locks and wrecks | Neutral draws the normal wrong-target call; wrecks and destroyed targets are silent | Destroyed units are no longer in the live list |
| Correction | Only for a pass that destroyed no required target and has at least one impact: median north/east of impacts to the nearest surviving required target; omit under 50 m. A pass with kills keeps 11's wreck reference | One reference per report; median resists long strafe tails |
| Continue Flying | Freeze score and passes at the verdict. No more deviation calls; keep check-fire audible | 11-05: "Continue Flying must resume without re-triggering BDA or victory". `finishMission` forces `success` afterwards (`FlightSession.ts:1579`) |
| Logbook | Store the grade, no new UI | Gap 7 |

### Scoring

```
compliance = 100 - 20 x (heading, min alt, max alt, sector, wrong ordnance deviations)
                 - 40 x released-after-abort
collateral = 100 - 20 x danger-close runs - 25 x distinct wrong vehicles hit
                 - 50 x damaged friendlies
usedUnits  = Mavericks + bombs + rockets/4 + gunRounds/100   (threat and exempt uses removed)
economy    = clamp(round(100 x (2 - usedUnits / parUnits)), 0, 100)
overall    = round(0.4 compliance + 0.2 economy + 0.4 collateral)
grade      = A >= 90, B >= 80, C >= 70, D >= 60, else F
             A also needs no deviation at all; a damaged friendly caps at C
             any outcome other than 'success' is F (D-19)
parUnits   = sum over tasks of ceil(1.5 x required targets)
```

Each part is floored at 0. Wrong ordnance sits in compliance because D-17 gives full economy at or under par; wrong-target hits sit in collateral per D-19. [ASSUMED weights]

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|---|---|---|---|
| Deviation detection | Sim logic (`mission/cas`, pure) | Combat bus | Deterministic, testable without three or DOM |
| Call selection, escalation, dedupe | `mission/cas` | `audio/RadioVoice` | Policy is mission logic; the queue only ranks |
| Radio preemption | `audio/RadioVoice` | - | Single shared channel |
| Impact correction | `mission/cas` | 11's `CasBda` | D-10: part of the one report |
| Scoring | `mission/cas` pure function | - | No UI in the maths |
| Debrief presentation | Renderer UI | `Replay` | `textContent` only |
| Grade persistence | `persistence/` | `App.enterDebrief` | Existing storage wrapper |

## Standard Stack

| Library | Version | Purpose | Why |
|---|---|---|---|
| TypeScript | `^5.4.5` | all code | project |
| vitest | `^4.1.5` | tests, `environment: 'node'`, `include: ['src/**/*.test.ts']` | project |
| three | `^0.165.0` | untouched by this phase | project |
| Kokoro via `tools/tts/` | pinned in `requirements.txt` | build-time clips | Phase 8 pipeline |

**Installation:** none.

## Package Legitimacy Audit

No packages are installed in this phase. Removed: none. Flagged: none. (The TTS authoring environment is Phase 8's pinned one.)

## Architecture Patterns

### Data flow

```
weapons (player) --RELEASE/HIT/IMPACT--> CombatEventBus --buffer--+
entities ---------DESTROYED------------------------------------- -+
FlightSession [8] --snapshot (pose, locks, gun rounds, units)----+
                                                                 v
 CasCatalog task (restrictions, roster, requested, par) --> AttackAssessor
                                                                 |
                  findings (now)                                 |  pass records
                      v                                          v
                 JtacCalls (rank, combine, escalate)        CasBda (11) <-- correctionFor()
                      v                                          v
                 RadioVoice <------------------------------ report playback
                      v                                          |
                 JTAC comms line                                 v
                                        verdict --> CasScore --> FlightResult.cas
                                                        --> App: casBests, logbook
                                                        --> DebriefScreen --> viewReplay(startTime)
```

### Recommended files

```
src/renderer/mission/cas/attackRules.ts     # pure predicates and constants
src/renderer/mission/cas/AttackAssessor.ts  # state per run/pass, findings
src/renderer/mission/cas/JtacCalls.ts       # finding -> RadioRequest (text + clips)
src/renderer/mission/cas/CasScore.ts        # pure scoring
src/renderer/mission/cas/casDebrief.ts      # types
src/renderer/persistence/CasBest.ts
src/renderer/ui/CasDebriefSection.ts        # pure row model + thin DOM
```

Edits: `audio/RadioVoice.ts`, `mission/cas/Brief.ts` / `CasCatalog.ts` / `CasBda.ts`, `weapons/BombSystem.ts` (cluster emit), `FlightSession.ts` (append at [8], `finishMission`), `types/mission.ts` (`cas?`), `App.ts`, `ui/DebriefScreen.ts`, `tools/tts/`. None of these is Track 1 owned.

### Suggested slices (MVP order)

1. Verify 10/11 contracts; wrong-ordnance or heading call at release, end to end to a debrief row (includes data fields).
2. Four radio ranks; run-in warnings, altitude, sector, margins, combine, escalate, released-after-abort.
3. Wrong target (lock and hit), danger-close check-fire.
4. Impact correction in the damage report.
5. Score, timeline with VIEW, `casBests`, logbook field.
6. Full clip set, package verification, listening and simulator UAT.

Generate the clips each slice needs inside that slice, as Phase 11 does.

### Debrief timeline

Add a CAS block above the generic COMBAT section: grade and three part scores; targets destroyed/remaining; weapons used; then one row per pass (weapons, deviations, report text) with a VIEW button that calls `viewReplay(recording, undefined, { marks, startTime: pass.startSec })`, as `damageInspection` does. No new `ReplayMarkKind` is needed (`'hit-taken' | 'hit-dealt' | 'near-miss' | 'kill' | 'impact'`, `Replay.ts:26`).

### Anti-patterns

- Judging inside bus listeners (stale store counts, per-round spam). Buffer, then judge at [8].
- Restriction constants separate from the card fields. One object feeds both.
- `setTimeout` or wall clock for windows. Use sim time.
- Any path where a JTAC state blocks a release (JTAC-07).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead |
|---|---|---|
| Audio queue | a second JTAC queue | ranked `RadioVoice` |
| Pass open/close | a second 5 s timer | `CasBda` (11-05) |
| Bearing, range, sector | new trig | `bearingDeg`, `distanceM`, `restrictedBearings` |
| Damaged-friendly detection | a second friendly watcher | 11-06's aggregation |
| Replay jumping | new viewer | `viewReplay` with `startTime` |
| Storage | raw `localStorage` | `readJSON` / `writeJSON` |
| Speech | runtime TTS | `tools/tts/` clips |

## Common Pitfalls

1. **False calls from event quirks.** See the Gap 1 table (cluster second release, missing `IMPACT`, late store decrement, despawn order). Each needs a regression test.
2. **Spam.** A GAU-8 burst is dozens of hits. Test "60 rounds on a wrong vehicle gives exactly one call" (PITFALLS 13).
3. **Splash on a neighbour.** A correct attack can damage a friendly or neutral beside the target. Keep authored spacing (test) so D-01 and D-03 stay fair.
4. **Reversed bearings.** D-04 is vehicle to target; D-03 is target to friendly; D-10 is hits to target. Use asymmetric fixtures (PITFALLS, bearing errors).
5. **Heading wrap.** `from: 300, to: 10` crosses north; margin widens both ends and must not invert the window.
6. **Interrupted report treated as finished** (Gap 5).
7. **Generator deletes clips** (Gap 6).
8. **Silent fallback hides missing clips.** One missing id turns the whole combined call into text. Enumerate every reachable call against the manifest.
9. **Grade erased or bests lost** by widening `bests` (Gap 7).
10. **Cues vanish at the verdict.** `endTasking()` runs before `onComplete`, so Continue Flying has no brief cues; keep the assessor's task data independent of the UI objects.
11. **Callouts in LAN play.** CAS cards are `multiplayer: 'none'`; construct the assessor only for solo CAS tasks.

## Code Examples

```typescript
// Sector and heading tests (proposed; bearings from Brief.ts)
const within = (deg: number, from: number, to: number): boolean =>
  (deg - from + 360) % 360 <= (to - from + 360) % 360

const headingBad = (trackDeg: number, w: { from: number; to: number }, marginDeg: number): boolean =>
  !within(trackDeg, (w.from - marginDeg + 360) % 360, (w.to + marginDeg) % 360)
// Caveat: if the window plus twice the margin reaches 360 degrees, nothing is bad.

const inSector = (p: MapPoint, target: MapPoint, s: { fromDeg: number; toDeg: number; radiusM: number }): boolean =>
  distanceM(target, p) <= s.radiusM && within(bearingDeg(target, p), s.fromDeg, s.toDeg)

// NED position to MapPoint and MSL feet
const at = { north: pos[0], east: pos[1] }
const altFt = mToFt(-pos[2])
const trackDeg = (Math.atan2(vel[1], vel[0]) * 180 / Math.PI + 360) % 360
```

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|---|---|---|
| A1 | All tuning numbers (hold, distances, running-in, hysteresis, margins, weights, thresholds, par, maxAge) | Discretion | Calls too eager or too lax; tune in UAT |
| A2 | Requested weapons per mission | Gap 3 | Wrong-ordnance calls against the intended loadout |
| A3 | Altitude limits are feet MSL | Gap 3 | Conflicts with 11's authoring |
| A4 | D-02's "no penalty" also covers heading, altitude and ordnance on a threat attack | Discretion | A player is penalised, or let off, when attacking defences |
| A5 | Check-fire direction and distance are from the target | Discretion | Wording misleads the player |
| A6 | Escalation counts debrief-only occurrences | Discretion | Abort arrives earlier than expected |
| A7 | Any non-success outcome, including abort, is F | Scoring | Aborted sorties graded harshly |
| A8 | Spoken wording of the hit-on-wrong-target call and fragment prosody | Gap 6 | Needs a listen |
| A9 | Phases 10 and 11 land with the planned behaviour | PLANNED table | Rework in slice 1 |

## Open Questions (RESOLVED)

1. **Neutral vehicles near the targets?** RESOLVED by the user, D-20: two parked neutral trucks per task, 300 to 600 m from the targets.
2. **Requested weapons per mission?** RESOLVED by the user, D-21: the A2 set.
3. **Phase 11 shape.** RESOLVED as an execution check: plan 1 starts with a contract check covering optional restrictions for Open Field, altitude field names, a sector on the depot task, the generator input, the JTAC comms line and `CasBda`'s report composition point.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|---|---|---|---|---|
| Node | tests, build | yes | v22.20.0 | - |
| Python 3.12 (`py -3.12`) | clip generation | yes | 3.12 | - |
| `tools/tts/.venv` and `models/` | clip generation | only inside the Phase 8 worktree (git-ignored); `main` has no `tools/` yet | - | After merge, recreate per `tools/tts/README.md` (about 354 MB download) |
| Phase 10 and 11 code | everything | no | - | None: execution waits |

## Validation Architecture

### Test Framework
| Property | Value |
|---|---|
| Framework | vitest `^4.1.5`, node environment, `src/test/canvasStub.ts` (no jsdom) |
| Config file | `vitest.config.ts` |
| Quick run command | `npm run test -- AttackAssessor CasScore JtacCalls` |
| Full suite command | `npm run ci` (typecheck, eslint, vitest) and `npm run build` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|---|---|---|---|---|
| JTAC-09 | Lock hold, hit, burst dedupe, threat/friendly/wreck cases, direction text | unit + session | `npm run test -- AttackAssessor JtacCalls` | Wave 0 |
| JTAC-10 | Heading wrap, margins per tier, altitude, sector arm/disarm, no call on way in | unit | `npm run test -- attackRules AttackAssessor` | Wave 0 |
| JTAC-11 | Requested/unrequested, stores gone, took off without, WP exempt, every weapon id mapped | unit | `npm run test -- AttackAssessor` | Wave 0 |
| JTAC-13 | Asymmetric centroid to target; cluster, proximity bomb, gun-only pass | unit with real `BombSystem`/`GunSystem` | `npm run test -- CasCorrection CasBda` | Wave 0 / Phase 11 |
| JTAC-14 | Four ranks, preempt order, interrupted report replays, one per run, escalation, after-abort grace | unit | `npm run test -- RadioVoice JtacCalls BriefSequencer` | RadioVoice exists on branch |
| CAS-05 | Pass records and view rows; rearm round count; death mid-pass | unit + session | `npm run test -- CasDebriefSection AttackAssessor` | Wave 0 |
| CAS-06 | Score table, caps, F on failure, legacy `bests` intact, casBests tie-break, malformed storage | unit | `npm run test -- CasScore CasBest PersonalBest` | PersonalBest.test.ts exists |

### Sampling Rate
- **Per task commit:** the quick command for the touched module
- **Per wave merge:** `npm run ci`
- **Phase gate:** `npm run ci`, `npm run build`, `node scripts/verify-radio-package.cjs release/win-unpacked` after `npm run dist:win`

### Wave 0 Gaps
- [ ] `mission/cas/attackRules.test.ts`, `AttackAssessor.test.ts`, `JtacCalls.test.ts`, `CasScore.test.ts`, `CasCorrection.test.ts`
- [ ] `persistence/CasBest.test.ts`, `ui/CasDebriefSection.test.ts` (test the pure row model)
- [ ] A scripted-run fixture: real bus and real weapon systems, controlled sim time, fake radio recording requests
- [ ] A reachable-call manifest coverage test
- [ ] No framework install needed

Manual only: clip intelligibility and combined-call rhythm, warning timing in the cockpit, grade fairness across each mission.

## Security Domain

| ASVS Category | Applies | Standard Control |
|---|---|---|
| V2 Authentication | no | local single-player |
| V3 Session Management | no | - |
| V4 Access Control | no | - |
| V5 Input Validation | yes | validate `casBests` and logbook values on load (grade in A to F, finite positive seconds); finite positions before maths; `textContent` only in the debrief |
| V6 Cryptography | no | - |

| Pattern | STRIDE | Mitigation |
|---|---|---|
| Edited or corrupt local storage | Tampering | filter on load as `PersonalBest.load` does |
| Authored or restored text rendered as markup | Tampering | `textContent` |
| Unbounded findings or radio calls | Denial of service | dedupe per run, bounded queue, unsubscribe on dispose |

## Sources

### Primary (HIGH confidence, read this session)
- `src/renderer/combat/`, `weapons/{BombSystem,GunSystem,RocketSystem,MissileSystem,AirToGroundRelease}.ts`, `entities/{PlayerAircraft,EntityManager,GroundTarget}.ts`, `mission/{SortieStats,MissionTracker,Replay}.ts`, `persistence/`, `ui/{DebriefScreen,combatFeedback}.ts`, `FlightSession.ts`, `App.ts`
- Phase 8 branch at `5c3420f`: `audio/RadioVoice.ts`, `mission/cas/{Brief,BriefSequencer}.ts`, `ui/{BriefNavigation,BriefKneeboard}.ts`, `tools/tts/`, `08-02-SUMMARY.md`, `deferred-items.md`
- `.planning/` ROADMAP, REQUIREMENTS, STATE, 12-CONTEXT, 11-01 to 11-09 plans, 11-CONTEXT, 10-01 to 10-06 plan tasks, 10-CONTEXT, 08-CONTEXT, 05-05 plan

### Secondary (MEDIUM confidence)
- `10-RESEARCH.md`, `11-RESEARCH.md`, `11-PATTERNS.md`, `.planning/research/{FEATURES,ARCHITECTURE,PITFALLS}.md`

### Tertiary
- None. No web research was needed.

## Metadata

- Standard stack: HIGH, nothing new.
- Architecture: MEDIUM, two of its anchors (`CasBda`, `CasCatalog`) do not exist yet.
- Pitfalls: HIGH for the event and radio traps (read in code, not run).

**Research date:** 2026-12-21
**Valid until:** Phases 8, 10 and 11 land; re-verify the PLANNED and BRANCH tables then.
