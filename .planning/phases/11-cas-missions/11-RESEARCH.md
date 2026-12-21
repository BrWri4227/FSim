# Phase 11: CAS Missions - Research

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

<!-- DATA_wtjkk5ys_START -->
### Mission flow and re-tasking
- **D-01:** A toggle on the CAS briefing screen picks air start near the IP (default) or runway start. There is one mission card per mission.
- **D-02:** The JTAC starts the 9-line on arrival near the IP: a few seconds after an air start, or on coming within range of the IP after a runway start.
- **D-03:** Mission 2 re-tasks the player with a second 9-line. The trigger is destruction of the first target set: damage report, short pause, then a new brief for a target a few kilometres away.
- **D-04:** The mission succeeds as soon as the required targets are destroyed. The final BDA plays, then the debrief. The existing Continue Flying option lets the player go home and land.
- **D-05:** Any jet can fly the CAS missions, with the A-10 preselected and recommended in the briefing.

### Briefing screen
- **D-06:** CAS missions get their own briefing screen between mission select and loadout: situation, threats, weather, recommended loadout, the start toggle, and a small map with the IP, target area and friendlies.
- **D-07:** Each mission preselects one of Phase 10's A-10 presets on the loadout screen. The player can change it.

### Target marks
- **D-08:** Mission 1 uses coloured smoke, mission 2 a laser spot with a code, and mission 3 coordinates only. The mission 2 re-task uses WP.
- **D-09:** The JTAC marks when the player heads in from the IP: "Mark on the way", then "Mark on top".
- **D-10:** If the smoke has faded or the laser is off with targets left, the JTAC re-marks on the player's next run in. A mission must never be left without a usable mark.
- **D-11:** Smoke and WP land up to about 150 m from the target, and the JTAC gives the correction: "From mark, north one hundred." The call is computed from the actual mark and target positions.

### Winning and losing
- **D-12:** Completion needs every briefed target destroyed. Air defences are optional threats and do not count towards completion.
- **D-13:** Friendlies are a few parked vehicles the player can see and hit, inside a zone shown on the map. Mission 1 has none nearby; missions 2 and 3 do.
- **D-14:** Destroying a friendly unit fails the mission. A hit that only damages one draws a check-fire call and the mission continues.
- **D-15:** Running out of weapons leaves the mission open. The player can land at the base, rearm and return.

### Damage reports (BDA)
- **D-16:** A pass ends about 5 seconds after the player's last impact, with no player weapons still in the air. One report per pass.
- **D-17:** A report gives destroyed and remaining targets by type: "Two tanks destroyed, one truck remaining."
- **D-18:** With targets left, the report points to the next one from a burning wreck: "From the smoke, north one hundred." Corrections from missed impacts stay in Phase 12.
- **D-19:** A pass that hits nothing gets "No effect" plus what remains.

### Claude's Discretion
- Mission names, locations, callsigns, wording, weather and time of day (daylight only).
- Exact unit counts, within what one CAS preset can realistically destroy.
- Smoke colours, burn time and drift tuning; laser on/off timing.
- The distances and headings that count as "near the IP" and "heading in".
- How D-15 is triggered at the base and how long it takes.
- BDA reference when no wreck is burning yet, such as after a pass with no kills.
<!-- DATA_wtjkk5ys_END -->

### Deferred Ideas (OUT OF SCOPE)

<!-- DATA_mts9v56a_START -->
None — discussion stayed within phase scope.
<!-- DATA_mts9v56a_END -->

[VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:17-57] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:124-129]
</user_constraints>

## Summary

Plan now. Gate execution on the actual Phase 8 and 10 handoffs. The roadmap says “Phase 7, Phase 8, Phase 10”, “0/3 plans executed” and “0/6 plans executed”. Phase 10's second wave itself requires Phase 8. [VERIFIED: .planning/ROADMAP.md:264-276] [VERIFIED: .planning/ROADMAP.md:313-328] [VERIFIED: .planning/STATE.md:30-33]

Build one complete playable mission first. Use one world-anchored phase per task, one immutable roster keyed by spawned ID, and one current task shared by the navigation, marks, voice and objective systems. Separate immediate objective completion from presenting the debrief or dispatching a new task. The existing delays of `DEFAULT_PHASE_DELAY_SEC = 4` and `this.scheduleMissionEnd('success', 2)` both precede D-16's nominal five-second quiet period. [VERIFIED: src/renderer/mission/MissionTracker.ts:45-46] [VERIFIED: src/renderer/FlightSession.ts:1143-1147] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:43-47]

## Architectural Responsibility Map

| Capability | Owner | Consumer | Planning boundary |
|---|---|---|---|
| Scenario authoring | Renderer mission data | Menu and spawner | Validate each task once, derive its brief and spawn roster together. [VERIFIED: src/renderer/mission/scenarios.ts:256-267] |
| Briefing and launch | App and loadout | Session | Retain per-launch choices across back and retry. [VERIFIED: src/renderer/App.ts:179-231] |
| Ground damage and credit | Entity manager | Combat bus and objective tracker | Collect final ground deaths before assessing victory. [VERIFIED: src/renderer/entities/EntityManager.ts:468-489] |
| Marks and reports | Session-owned battlefield and CAS systems | Phase 8 radio and Phase 10 mark consumers | Append at session slots “[6]”, “[8]”, before “[10]”. [VERIFIED: src/renderer/FlightSession.ts:1006-1011] [VERIFIED: src/renderer/FlightSession.ts:1051-1068] |
| Voice assets | Offline authoring | Packaged renderer | Extend the Phase 8 manifest and verifier. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:35-58] |

<phase_requirements>
## Phase Requirements

| ID | Description | Research support |
|---|---|---|
| CAS-01 | Player can fly 3 authored CAS missions of increasing difficulty (open-ground armour with AAA; armour in tree line with MANPADS/AAA and an attack-heading restriction; SAM/AAA-defended depot with altitude and egress restrictions) | World placements and mission matrix. [VERIFIED: .planning/REQUIREMENTS.md:102-102] |
| CAS-02 | Each CAS mission has a briefing screen (situation, threats, weather, recommended loadout) | Briefing route and preset selection. [VERIFIED: .planning/REQUIREMENTS.md:103-103] |
| CAS-03 | Player can start in the air near the IP or on the runway | Two spawn variants with invariant ground placement. [VERIFIED: .planning/REQUIREMENTS.md:104-104] |
| CAS-04 | CAS missions complete when the target set is destroyed and fail on fratricide or player death | Roster, failure precedence and home rearm. [VERIFIED: .planning/REQUIREMENTS.md:105-105] |
| CAS-07 | At least one mission re-tasks the player in flight with a second 9-line | Playback-gated handoff of task identity. [VERIFIED: .planning/REQUIREMENTS.md:108-108] |
| JTAC-08 | JTAC marks targets per Line 7: smoke/WP (with colour, drifting with wind), laser spot with code, or coordinates only | Line 7 mark lifecycle and drift. [VERIFIED: .planning/REQUIREMENTS.md:120-120] |
| JTAC-12 | JTAC gives BDA after every attack pass and at mission end, with counts and remaining targets | Pass accounting and terminal flush. [VERIFIED: .planning/REQUIREMENTS.md:124-124] |
</phase_requirements>

## Standard Stack

Keep the installed renderer, language and test runner. No package additions or upgrades are proposed. The local inventory returned `electron@42.11.18`, `three@0.165.0`, `typescript@5.9.3` and `vitest@4.1.12`. These are workspace observations only. [VERIFIED: npm list three typescript electron vitest --depth=0] [VERIFIED: package.json:23-41]

### Dependency gates and state of the art

| Handoff | Verify in the merged implementation before writing consumers |
|---|---|
| 07 and 09 | Reuse the ground templates and existing player weapon events. The templates leave roles to the caller. The white plume uses `WP_MARK_SEC = 60`. [VERIFIED: src/renderer/mission/airDefenceTemplates.ts:13-15] [VERIFIED: src/renderer/weapons/RocketSystem.ts:40-40] |
| 08-01 | Locate real clip IDs, generation command, cancellation, completion, unavailable-audio signal and packaged smoke check. Require a real new line through this path before generating the rest. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:38-58] |
| 08-02 and 08-03 | Confirm how to activate navigation before speech, schedule line one later, replay, invalidate old callbacks, reset delivered lines and replace both steerpoints. Reuse the navigation projection for the small map. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-02-PLAN.md:38-50] [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-03-PLAN.md:38-48] |
| 10-02 through 10-04 | Check code field, JTAC source ownership, expiry and shared matching against landed consumers. Preserve pilot edits on replay. Prefill once per new task, clear obsolete designation on replacement and preserve already released snapshots. [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-02-PLAN.md:55-64] [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-03-PLAN.md:55-64] |
| 10-05 and 10-06 | Bind the real preset IDs and station validator, compare preview versus equipped stores, confirm rack-aware reload and visual refresh. Use the original launch inventory as the rearm reference. [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-05-PLAN.md:60-69] [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-06-PLAN.md:53-62] |

Do not freeze proposed upstream method signatures or invent preset IDs. Re-read their summaries and tests at execution. Maintain Track 2 ownership, append-only session order and the restriction “No earlier phase edits wire files.” Phase 12 owns deviation advice, missed-impact corrections, radio policy and scoring. Keep D-14's friendly damage warning here. [VERIFIED: .planning/ROADMAP.md:41-45] [VERIFIED: .planning/ROADMAP.md:338-349] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:37-47]

## Architecture Patterns

### System Architecture Diagram

```text
Mission card → CAS? ── no → ordinary loadout
                   └─ yes → briefing + start choice → editable loadout → session
Offline voice generation → packaged manifest ────────────────────────────┐
Session → world spawns + task roster → navigation now → IP entry → brief │
                               └─────→ ingress edge → Line 7 mark       │
Player weapons → combat events → final ground deaths → task ledger      │
                                      ├─ fatal loss → terminal summary  │
                                      └─ pass quiet and clear → BDA ←───┘
                                                 ├─ targets left → next run
                                                 ├─ next task → pause → replace task
                                                 └─ terminal → debrief → continue if eligible
```

Proposed flow based on D-01 through D-19 and the session's ordered update. [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:20-47] [VERIFIED: src/renderer/FlightSession.ts:990-1068]

### Recommended project structure and component responsibilities

Keep authored data, pure pass accounting and task transitions in `mission/cas/**`, runtime mark state in `battlefield/**`, clip work in `tools/tts/` and renderer adapters in the existing session and screen classes. Keep the scenario factory independent of menu imports to avoid circular initialization. [VERIFIED: .planning/ROADMAP.md:41-45] [VERIFIED: src/renderer/App.ts:179-211]

**1. Author three solo cards and four tasks.** Use `chainedMission` and distinct objective IDs across tasks. It flattens `base.phases.flatMap(p => p.objectives)`. Use `'none'` for multiplayer because the lobby filters on `s.multiplayer !== 'none'`. The opening phase spawns directly. Activate targets immediately so starting speech is never an attack prerequisite. [VERIFIED: src/renderer/mission/scenarios.ts:256-267] [VERIFIED: src/renderer/mission/scenarios.ts:797-801] [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:208-212] [VERIFIED: .planning/REQUIREMENTS.md:119-120]

| Card | Content from scope | Suggested editable A-10 default [ASSUMED] A1 |
|---|---|---|
| 1 | Open armour and AAA, coloured smoke, no nearby friendlies | Tank killer |
| 2 | Tree edge, MANPADS and AAA, heading sector, friendly zone. Coded spot, then a distinct task a few kilometres away with WP | Mixed CAS |
| 3 | Depot, SAM and AAA, altitude and egress restrictions, friendly zone, coordinates only | Bombs |

Sources for mission set and displayed preset names “Tank killer”, “Mixed CAS”, “Bombs”. [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:9-13] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:31-41] [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-CONTEXT.md:38-41]

Use `phase.anchor === 'world'` for every task. Under `WORLD_HEADING: Vec3 = [250, 0, 0]`, the basis uses `rE: -uN`. Convert east to negative right at the authoring boundary. Assert **actual spawned positions** against map points in both starts, including a later task flown on a different heading. Check forest density and visual coverage at low and high detail because `if (spec.far && hash3(gx, gz, 7) > FAR_KEEP) continue` thins distant trees. [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:134-157] [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:220-245] [VERIFIED: src/renderer/scene/Forest.ts:130-151]

**2. Make selection transient.** The current callback calls `this.enterLoadout()` directly and loadout restores `saved.lastAircraftId` and `this.loadSavedLoadout()`. Branch for CAS only, use the task's weather and daylight throughout and select the recommended aircraft and equipped preset once on first entry. Preserve manual edits, validate other aircraft using their own presets, leave saved preferences intact on Back, and dispose screen listeners. Resolve the toggle into a cloned `playerSpawn` before aircraft adaptation. Preserve retry choices. Runway and air already use separate branches. [VERIFIED: src/renderer/App.ts:179-231] [VERIFIED: src/renderer/ui/LoadoutScreen.ts:131-143] [VERIFIED: src/renderer/ui/LoadoutScreen.ts:594-620] [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:50-69]

**3. Key progress by spawned ID.** The role union is `'TARGET' | 'THREAT' | 'FRIENDLY' | 'NEUTRAL'`, teams are `'RED' | 'BLUE'`. Carry role through spawning alongside team and group. Validate the full list before spawning because `if (!spec) continue` silently skips unknown specs. Derive IDs from `groundUnitId(scenarioId, groupKey, index)` using the phase ID and original unfiltered index. Reject empty target sets and duplicate IDs. Store display type and position before despawn. Keep a sortie-wide friendly roster through leg changes, and scope required IDs and reports to the current task. [VERIFIED: src/renderer/types/mission.ts:81-81] [VERIFIED: src/renderer/types/groundTarget.ts:17-17] [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:243-264] [VERIFIED: src/renderer/battlefield/groundIds.ts:4-9]

Add a target-set objective and fratricide loss branch. Keep legacy `'destroy_ground'` semantics intact. Evaluate friendly destruction and death before success, including a shared blast on the same tick. Group positive friendly damage by ID until the end of the tick to avoid a damage-only warning on a lethal hit. Suppress ground kill counters, enemy callbacks and positive feedback for friendly casualties. Reuse the existing parked `id: 'ural'` vehicle with visibly distinct friendly markings and the friendly team, subject to art review. [ASSUMED] A2. [VERIFIED: src/renderer/data/groundTargets/catalog.ts:230-232] [VERIFIED: src/renderer/mission/MissionTracker.ts:109-140] [VERIFIED: src/renderer/mission/MissionTracker.ts:176-190] [VERIFIED: src/renderer/entities/EntityManager.ts:468-489]

**4. Decouple activation, playback and ingress.** Activate navigation at launch, including runway start. Gate initial speech once on entry to the IP vicinity, with an air-start grace period. Latch an inbound edge using horizontal approach and separate entry and exit thresholds. Queue a pending mark if arrival precedes the relevant line. Take the two mark calls from actual start and availability. Coordinates remain available via the steerpoint without a phantom plume or laser. Re-arm a faded mark on the next inbound edge with surviving targets. Keep a ground origin for smoke or WP and drift emitted puffs using `windNEDAt`. Compute the spoken vector from actual mark origin to target. Use the current task's latest destroyed target as the smoke reference for BDA. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-CONTEXT.md:23-29] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:20-35] [VERIFIED: src/renderer/physics/WeatherState.ts:60-64] [VERIFIED: src/renderer/scene/GroundWrecks.ts:91-118]

**5. Close one pass once.** Consume local player release, hit and impact observations. Keep last impact in sim time. Drain weapon activity, including pending cluster effects. Update required deaths only from final ground destruction events. Deduplicate by ID, then snapshot newly destroyed and all remaining by type. A wholly missed pass includes “No effect”. Distinguish damage without a kill. Count zero remaining explicitly. Reuse the last pass as final BDA on success and retain a terminal summary on failure. Capture each report before task replacement to support later debrief work. [VERIFIED: src/renderer/combat/CombatEvents.ts:40-79] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:43-47] [VERIFIED: .planning/REQUIREMENTS.md:124-124]

**6. Sequence the transition.** Keep the tracker as sole verdict owner. Latch completed objectives immediately, hold the next spawn or successful presentation until report completion or a bounded missing-media fallback, and apply the short sim pause **after** playback for a new task. Suppress duplicate phase announcements. Replace all task projections and start the second brief immediately without a second initial-IP gate. Invalidate stale callbacks on replacement, retry, completion or disposal. Keep evaluating losses while the final pass resolves. On death, flush the current summary without waiting for stalled weapons because `if (this.state.ejected)` returns before updates. Preserve normal ejection, debrief and Continue Flying. [VERIFIED: src/renderer/FlightSession.ts:1109-1189] [VERIFIED: src/renderer/FlightSession.ts:1389-1405] [VERIFIED: src/renderer/FlightSession.ts:1576-1599] [VERIFIED: src/renderer/FlightSession.ts:1650-1666] [VERIFIED: src/renderer/entities/PlayerAircraft.ts:294-302]

**7. Rearm in place.** Require prior flight, a safe home landing and stationary ground speed, then show a cancellable sim-time countdown once per landing. The existing predicate uses `nearestField` and `s.iasKts < 60`, so add explicit home and stop checks. Restore a deep copy of the flown station manifest with Phase 10 validation, correct remaining counts, gun ammo, mass, drag, visual stores and selection. Avoid respawning, repairing unrelated damage or resetting task state. Test partial racks, spent pods, jettison and repeated visits. [VERIFIED: src/renderer/mission/Practice.ts:73-83] [VERIFIED: src/renderer/scene/Fields.ts:9-19] [VERIFIED: src/renderer/FlightSession.ts:1104-1107] [VERIFIED: src/renderer/entities/PlayerAircraft.ts:755-760] [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-05-PLAN.md:60-69]

## Don't Hand-Roll

| Avoid | Use instead | Reason |
|---|---|---|
| A second mission tracker or count-based win | Task-scoped ID set plus existing objective latch | Ground totals include unrelated casualties. [VERIFIED: src/renderer/mission/MissionTracker.ts:154-186] |
| Separate menu and HUD map math | Phase 8 projection and existing spawner transform | Protect the east sign and Line 6 agreement. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-03-PLAN.md:38-48] |
| A second laser registry or custom shader | Phase 10 mark state and scene trail fields | Avoid divergence and log-depth clipping. [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-02-PLAN.md:55-64] [VERIFIED: .planning/research/PITFALLS.md:396-399] [VERIFIED: src/renderer/scene/TrailSmoke.ts:30-57] |
| Runtime speech or hand-written voice timers | Offline catalog, playback lifecycle and text fallback | Verify all four briefs, mark calls, warning, counts, types, directions and zero cases against packaged assets. [VERIFIED: .planning/PROJECT.md:43-55] [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:45-58] |

## Common Pitfalls

1. **Gun-only misses can disappear.** Ground unit contact emits `kind: 'HIT'`, but terrain runs `this.impacts.spawn(new THREE.Vector3(e, height, -n), 'cannon', impactSurface(n, e))` and retires the round without a bus impact. `private rounds: GunRoundState[] = []` is inaccessible. Arrange a Track 1 handoff for observable ground impacts and read-only active round count. Avoid inferring shot completion from remaining ammo or render objects. Include burst expiry without contact. [VERIFIED: src/renderer/weapons/GunSystem.ts:78-79] [VERIFIED: src/renderer/weapons/GunSystem.ts:310-359] [VERIFIED: .planning/ROADMAP.md:41-45]
2. **An empty bomb list can still have pending damage.** `return this.bombs` omits `this.pendingClusters`. Expose combined outstanding work from the bomb owner. Count local missiles and rockets separately. Exclude WP smoke lifetime and enemy projectiles. Never balance release and impact counts one-to-one across a blast. [VERIFIED: src/renderer/weapons/BombSystem.ts:253-272] [VERIFIED: src/renderer/weapons/BombSystem.ts:327-334] [VERIFIED: src/renderer/weapons/RocketSystem.ts:105-109] [VERIFIED: src/renderer/weapons/MissileSystem.ts:766-766]
3. **Friendly kills can still play a victory sound.** Ground despawn currently sets `friendlyToLocal: false` and increments `this.groundKillCount++`. The local feedback path calls `deps.announceSplash()` and `deps.audio.play('KILL_CONFIRMED')` on matching killer ID. Coordinate a Track 1 friendly-ground guard, preserve real attribution, and test counters, feed, replay and sound together. [VERIFIED: src/renderer/entities/EntityManager.ts:468-489] [VERIFIED: src/renderer/ui/combatFeedback.ts:70-83] [VERIFIED: .planning/ROADMAP.md:41-45]
4. **Legacy integration tests simulate known objectives.** The all-scenario harness derives `needGround` from `'destroy_ground'` and expects every leg visited. Supply real CAS roster progress and transition-ready state in that harness. Keep every scenario in the parameterized test. [VERIFIED: src/renderer/mission/a10cScenarios.test.ts:267-331]
5. **Completion and pause race.** The existing scheduler sets `this.completionScheduled = true` and uses `setTimeout`. Keep CAS playback gating in the simulation before scheduling or finishing. Re-evaluation in the result builder should receive the same CAS state or read a finalized snapshot. [VERIFIED: src/renderer/FlightSession.ts:1109-1114] [VERIFIED: src/renderer/FlightSession.ts:1567-1599]

## Code Examples

Proposed pure helpers derived from the world basis, ID contract and D-12. Use the landed data types. The code introduces no upstream API names. [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:134-157] [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:235-245] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:37-41]

```ts
function worldOffset(north: number, east: number) {
  return { forward: north, right: -east }
}

function requiredSetComplete(required: readonly string[], deaths: ReadonlySet<string>) {
  return required.length > 0 && required.every(id => deaths.has(id))
}
```

Use a nonzero asymmetric fixture in the real spawner, assert both horizontal coordinates, then move the aircraft before spawning task two. Test vectors from mark to target and wreck to next target independently of scene-axis conversion. [VERIFIED: src/renderer/mission/ScenarioSpawner.ts:229-246] [VERIFIED: .planning/phases/11-cas-missions/11-CONTEXT.md:31-47]

## State of the Art

Plan against the merged contracts. The baseline reload loop assigns `store.remainingRounds = 1`, while 10-05 explicitly plans rack-aware reload. The Phase 8 plans describe a development tasking. Verify its registration does not produce a fourth CAS card when shipping the real missions. [VERIFIED: src/renderer/entities/PlayerAircraft.ts:755-760] [VERIFIED: .planning/phases/10-targeting-pod-precision-weapons/10-05-PLAN.md:66-69] [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-02-PLAN.md:35-38]

## Assumptions Log

| ID | Proposed choice | Risk and check |
|---|---|---|
| A1 [ASSUMED] | Tank killer, Mixed CAS, Bombs in mission order | Confirm actual inventory suffices for all required targets in one sortie, especially both tasks of mission two. |
| A2 [ASSUMED] | Reuse a truck with distinct friendly markings | Verify recognition from the cockpit and map, and damage from direct and splash hits. |

## Open Questions (resolved for planning)

- **RESOLVED** — Wait for both phases. Bind the shipped brief completion, voice fallback, preset and laser interfaces in adapter tests before enabling CAS. [VERIFIED: .planning/ROADMAP.md:313-328]
- **RESOLVED** — Track 1 owns 11-02. Require gun activity and friendly feedback regression tests before integrating pass accounting. [VERIFIED: .planning/ROADMAP.md:41-45]
- **RESOLVED** — In 11-08 sample the seeded forest boundary, freeze the selected world coordinates in the mission fixture and check the approach from both starts at supported detail settings in 11-09. Reject a site that loses the visible tree line. [VERIFIED: src/renderer/scene/Forest.ts:130-151]

## Environment Availability

| Dependency | Observation | Plan |
|---|---|---|
| Node and npm | `v22.20.0`, `11.12.1` [VERIFIED: node --version and npm --version] | Existing build and test commands. |
| Voice generation | `Python 3.14.0`, `kokoro False` from a module probe in the default interpreter. `ffmpeg version N-125847-ga234fc1130-20260729` [VERIFIED: python --version, importlib.util.find_spec and ffmpeg -version] | Use Phase 8's pinned authoring environment. Check an actual generated clip before bulk work. The default interpreter observation says nothing about compatibility or other environments. |
| Packaged playback | Phase 8 specifies packaged listening checks. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:55-58] | Verify on Windows after adding clips. Text fallback preserves playability but does not establish voice acceptance. |

## Validation Architecture

### Test Framework

Use installed Vitest 4.1.12, Node environment, `include: ['src/**/*.test.ts']` and `setupFiles: ['src/test/canvasStub.ts']`. Scripts include `"test": "vitest run"` and `"ci": "npm run typecheck && npm run lint && npm run test"`. [VERIFIED: vitest.config.ts:1-11] [VERIFIED: package.json:10-17] [VERIFIED: npm list vitest --depth=0]

Baseline command `npm run test -- MissionTracker MissionPhases ScenarioSpawner.groundIds a10cScenarios FlightSession.tickOrder` returned “5 passed (5)”, “44 passed (44)”, “Duration  3.63s”. This covers existing behavior only. [VERIFIED: local Vitest baseline run]

### Phase Requirements → Test Map

Proposed quick suite filters below are new Wave 0 test names. Pair each with the production entry point. [VERIFIED: .planning/REQUIREMENTS.md:102-108] [VERIFIED: .planning/REQUIREMENTS.md:120-124]

| ID | Automated checks | Quick command | Coverage |
|---|---|---|---|
| CAS-01 | Three cards, four tasks, valid IDs, terrain and team membership, restrictions, no lobby entries | `npm run test -- CasCatalog a10cScenarios` | New and existing |
| CAS-02 | Brief map, preset actually equipped, manual changes, other jet, saved defaults, Back | `npm run test -- CasBriefing` | New |
| CAS-03 | All six starts, same unit positions, one-shot IP speech, restart | `npm run test -- CasStarts ScenarioSpawner.groundIds` | New and existing |
| CAS-04 | Threat kills, duplicate death, friendly warning, simultaneous fatal blast, death, out of stores, home reload and Continue | `npm run test -- CasOutcome CasRearm MissionTracker` | New and existing |
| CAS-07 | BDA completion then pause then exactly one spawn and replacement, stale callbacks and replay | `npm run test -- CasRetask MissionPhases` | New and existing |
| JTAC-08 | Inbound edge, wind, colour, offset limit, code change, expiry, re-mark, coordinates-only | `npm run test -- CasMarks` | New |
| JTAC-12 | Burst misses, pending clusters, delayed impacts, grouped counts, terminal summary, pause, unavailable audio and disposal | `npm run test -- CasBda FlightSession.tickOrder` | New and existing |

### Sampling Rate

Run the relevant filter per task. At wave boundaries use `npm run ci`. Before verification also run `npm run build`, Phase 8's package verifier and manual simulator acceptance. [VERIFIED: package.json:8-17] [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:45-58]

### Wave 0 Gaps

- Add deterministic fixtures with a fake sim clock, controlled voice completion and a real bus, spawner, tracker and supported weapon updates. Exercise loss, replacement, retry and disposal at each pending boundary. [VERIFIED: src/renderer/FlightSession.tickOrder.test.ts:84-101]
- Extend the all-scenario harness and pin session order around marks, reports and evaluation. Require one end-to-end pass through an authored mission before adding remaining variants. [VERIFIED: src/renderer/mission/a10cScenarios.test.ts:267-331]
- Manually verify all six launches, aircraft switching, daylight tree visibility, actual wind drift, mixed-unit voice and map agreement, rearm and return, terminal report and Continue. The Node harness uses a canvas stub. [VERIFIED: vitest.config.ts:3-10]

## Security Domain

Project settings are `"security_enforcement": true`, `"security_asvs_level": 1` and `"security_block_on": "high"`. [VERIFIED: .planning/config.json:52-54]

### Applicable ASVS Categories

| ASVS 5.0.0 | Application | Check |
|---|---|---|
| V2.2.1 validation | Tampering with restored choices | Validate aircraft, presets, finite points and station limits before launch. Reject invalid references and stale task IDs. [CITED: https://github.com/OWASP/ASVS/blob/master/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.json] |
| V3.2.2 browser rendering | Injection in briefing, labels and captions | Render text with textContent or canvas text. Check that markup-like names display literally. [CITED: https://github.com/OWASP/ASVS/blob/master/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.json] |
| Authentication, sessions, authorization and cryptography | Outside this local mission addition | Keep CAS solo and preserve the wire boundary. [VERIFIED: .planning/ROADMAP.md:41-45] |

### Known Threat Patterns

- **Tampering and privilege escalation.** Resolve clips only via the local validated manifest. Reject unknown paths, absolute URLs and traversal. Keep existing isolation and web security. Do not add IPC or Node access for briefing data. [CITED: https://www.electronjs.org/docs/latest/tutorial/security] [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:45-48]
- **Denial of service.** Bound pending audio, coalesce per-pass work, unsubscribe on disposal and cover missing or interrupted audio in tests. [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:45-48]

## Sources

- Primary evidence consists of the directly inspected source ranges, planning decisions and local command outputs above. Treat upstream plans as descriptions of intended interfaces. [VERIFIED: .planning/ROADMAP.md:264-276] [VERIFIED: .planning/ROADMAP.md:313-328]
- Official references are [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/blob/master/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.json) and [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security). [CITED: https://www.electronjs.org/docs/latest/tutorial/security]

## Metadata

Research date 2026-12-21. Overall confidence MEDIUM. Stack observations and baseline are local. Architecture and pitfalls require a fresh check when 08 and 10 land. Cross-checked web guidance received MEDIUM, with unconfirmed design choices listed separately. [VERIFIED: gsd-tools query classify-confidence --provider websearch --verified] [VERIFIED: .planning/STATE.md:30-33]
