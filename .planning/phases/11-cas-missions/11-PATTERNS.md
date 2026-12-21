# Phase 11 CAS Missions — Pattern Map

Mapped 2026-12-21 · 30 candidate files · 29 with precedents. Paths relative to `src/renderer/`. New filenames are suggestions. Exact means the same role and flow, including extensions in place. Partial matches supply only the indicated behavior or contract.

## File Classification

|File|Role|Flow|Tracked precedent|Match|
|---|---|---|---|---|
|`mission/cas/CasCatalog.ts`|model|transform|`mission/scenarios.ts`|exact|
|`mission/scenarios.ts`|config|transform|`mission/scenarios.ts`|exact|
|`types/mission.ts`|model|transform|`mission/scenarios.ts`|partial|
|`mission/ScenarioSpawner.ts`|service|transform|`mission/ScenarioSpawner.ts`|exact|
|`entities/GroundTarget.ts`|model|transform|`mission/ScenarioSpawner.ts`|partial|
|`types/groundTarget.ts`|model|transform|`mission/ScenarioSpawner.ts`|partial|
|`App.ts`|controller|event-driven|`App.ts`|exact|
|`ui/CasBriefingScreen.ts`|component|event-driven|`App.ts`|partial|
|`ui/LoadoutScreen.ts`|component|event-driven|`ui/LoadoutScreen.ts`|exact|
|`mission/MissionTracker.ts`|service|event-driven|`mission/MissionTracker.ts`|exact|
|`entities/EntityManager.ts`|service|event-driven|`entities/EntityManager.ts`|exact|
|`FlightSession.ts`|controller|event-driven|`FlightSession.ts`|exact|
|`mission/cas/CasRetask.ts`|service|event-driven|`mission/MissionTracker.ts`|partial|
|`battlefield/CasMarks.ts`|service|streaming|`weapons/RocketSystem.ts`|partial|
|`mission/cas/CasBda.ts`|service|event-driven|`combat/CombatEvents.ts`|partial|
|`weapons/BombSystem.ts`|service|streaming|`weapons/BombSystem.ts`|exact|
|`mission/cas/CasRearm.ts`|service|event-driven|—|none|
|`entities/PlayerAircraft.ts`|model|event-driven|`entities/PlayerAircraft.ts`|partial|
|`weapons/GunSystem.ts`|service|streaming|`weapons/RocketSystem.ts`|partial|
|`ui/combatFeedback.ts`|service|event-driven|`entities/EntityManager.ts`|partial|
|`mission/a10cScenarios.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|exact|
|`FlightSession.tickOrder.test.ts`|test|batch|`FlightSession.tickOrder.ts`|exact|
|`mission/cas/CasCatalog.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasBriefing.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasStarts.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasOutcome.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasRearm.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasRetask.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasMarks.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|
|`mission/cas/CasBda.test.ts`|test|batch|`mission/a10cScenarios.test.ts`|partial|

## Pattern Assignments

### CAS-01 · Catalog and mission types

`mission/scenarios.ts` L601–608
```ts
      message: 'Column in sight of the observers, eight kilometres north of the IP. Cleared to engage.',
      anchor: 'world',
      groundTargets: [
        ...column({ forward: 18000, right: -200 }, 180, ['t90', 't90', 'bmp2', 't90', 'bmp2', 'bmp2'], 'column', 45),
        ...column({ forward: 18500, right: 150 }, 180, ['ural', 'ural', 'ural', 'ural'], 'supply', 30),
        ...layeredDefence({ forward: 17200, right: 0 }, { group: 'shield_south', sam: 'sa8', facingDeg: 180 }),
        ...layeredDefence({ forward: 19500, right: 3500 }, { group: 'shield_east', sam: 'sa15', aaa: 1, towedAaa: 0, manpads: 1, facingDeg: 225 }),
      ],
```

Use the existing column and defence templates. Register three solo cards with multiplayer disabled and four world tasks. Assign explicit roles to template outputs. Use unique objectives across legs because scenarios.ts L265 uses `objectives: base.phases.flatMap(p => p.objectives)`. Author daylight open armour with AAA, tree-line armour with MANPADS/AAA and heading limits, then a depot with SAM/AAA and altitude and egress limits. Verify tree cover at both detail levels. Restrictions belong in the brief. Phase 12 evaluates compliance.

### CAS-02 and CAS-03 · App, briefing and loadout

`App.ts` L179–188
```ts
  private enterMissionSelect(): void {
    this.state = 'MISSION_SELECT'
    this.clearScreens()
    this.flightSession?.dispose()
    this.flightSession = null
    this.lobbyRestore = null
    this.inMultiplayer = false

    this.missionSelectScreen = new MissionSelectScreen(this.uiOverlay, scenario => {
      this.selectedScenario = scenario
```

Branch before L189 `this.enterLoadout()`. Use the overlay callback and clear listeners on exit. Show situation, threats, weather, recommended stores and a map of IP, target and friendly zone. Clone the chosen spawn before aircraft adaptation. Default to air near IP. Preserve start and edits on retry. LoadoutScreen.ts L139 reads `const savedSpec = saved.lastAircraftId ? getAircraftById(saved.lastAircraftId) : null`. Override once per CAS selection with A-10 and mission preset. Allow every jet with compatible stores. Activate navigation on spawn and start speech once near IP after air-start grace.

### CAS-04 · Ground identity, scoring and losses

`mission/ScenarioSpawner.ts` L263–264
```ts
    unit.team = gt.team ?? 'RED'
    unit.groupId = gt.group ?? null
```

Extend ground types and instance metadata here. L262 uses `groundUnitId(scenarioId, groupKey, index)`. Validate specs, unique IDs and nonempty required sets before spawning. Retain original indices and immutable type and position snapshots. World right is negative east. Use one roster per task and keep friendlies across both legs. Park visibly distinct friendly vehicles in missions 2 and 3.

`entities/EntityManager.ts` L479–488
```ts
      ...credit,
    })
    // The model stays where it died, as a burning wreck; the entity goes.
    const { lengthM, widthM } = gt.spec.meshSize
    this.wrecks.add(gt.entityId, gt.spec.displayName, gt.state.positionNED, gt.detachWreckMesh(), Math.max(lengthM, widthM))
    gt.dispose()
    this.groundTargets.splice(idx, 1)
    this.groundKillCount++
    if (credit.killerId === LOCAL_PLAYER_SOURCE_ID) {
      this.playerGroundKillCount++
```

Preserve wreck creation. Replace L478 `friendlyToLocal: false` for friendly ground units and guard counters, callbacks and victory audio. Collapse damage by ID through tick end. Warn only for surviving damaged friendlies.

`mission/MissionTracker.ts` L109–119
```ts
  evaluate(state: MissionTickState): MissionEvaluation {
    this.latchObjectives(state)
    const completedObjectiveIds = this.scenario.objectives
      .filter(o => this.latched.has(o.id))
      .map(o => o.id)
    const phaseToStart = this.nextPhaseDue(state.elapsedSec)

    if (this.scenario.loseConditions.length > 0) {
      if (this.scenario.loseConditions.includes('player_ejected') && state.playerEjected) {
        return { outcome: 'ejected', completedObjectiveIds, phaseToStart: null }
      }
```

Extend LoseCondition and add a required-ID objective beside L183 `case 'destroy_ground': {`. Keep legacy totals intact. Only final required deaths count. Resolve fratricide and player death before wins or dispatch, including simultaneous blasts.

### CAS-07 · Session and task transition

`FlightSession.ts` L1136–1137
```ts
      if (evaluation.phaseToStart !== null) this.beginPhase(evaluation.phaseToStart)
      this.hud.setMissionStatus(this.missionStatusForHud())
```

Gate phase readiness inside tracker before consuming the pending transition. L1145 `this.scheduleMissionEnd('success', 2)` is too early for CAS. Latch the last kill immediately, finish BDA, then either enter normal debrief with Continue Flying or wait a short simulation pause and spawn task two once. Replace all navigation, mark and radio state together. Start the second brief immediately. Keep losses active during the wait.

### JTAC-08 · Battlefield marks

`weapons/RocketSystem.ts` L170–174
```ts
        this.marks.splice(i, 1)
        continue
      }
      if (f.frozen) continue
      const x = m.p[1], y = -m.p[2], z = -m.p[0]
```

Reuse L40 `export const WP_MARK_SEC = 60` as a tuning reference. Keep ground origin fixed and drift coloured puffs with physics/WeatherState.ts L62 `export function windNEDAt(altM: number, cfg: WeatherConfig = _config): Vec3 {`. Use smoke, coded laser then WP on replacement, and coordinates alone for the depot. Trigger calls on inbound edge and actual availability. Re-mark expired effects on renewed ingress with survivors. Derive correction from actual origin within 150 m toward target.

### JTAC-12 · Pass accounting

`combat/CombatEvents.ts` L64–68
```ts
    t: number
    shooterId: string
    weaponId: string
    weaponClass: WeaponClass
    impactNED: Vec3
```

RocketSystem.ts L148 emits `this.eventSink?.({ kind: 'IMPACT', shooterId: this.shooterId, weaponId: r.spec.id, weaponClass: 'ROCKET', impactNED: at })`. Filter local activity. BombSystem.ts L268 iterates `this.pendingClusters.length - 1`. Include those effects with active bombs, rounds, missiles and rockets. Exclude plume lifetime. Close once after five quiet simulation seconds and no outstanding weapons. Handle expired bursts with no impact. Group new confirmed kills and remaining IDs by type. Report no effect for misses and point from latest task wreck to next survivor. Save the final pass once and flush on death before early return.

## Shared Patterns

### Tests
mission/a10cScenarios.test.ts L10 uses `import { describe, expect, it, vi } from 'vitest'`.

`mission/a10cScenarios.test.ts` L267–273
```ts
  it.each(SOLO_SCENARIOS.map(s => [s.id, s] as const))('%s: starts, spawns its opening and can be completed', (_id, scenario) => {
    const read = scenarioForAircraft(scenario, A10C)
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(A10C, [], scene, true, false)
    const em = new EntityManager(scene, player)
    applyPlayerSpawn(player, read)
    const counts = spawnScenario(read, em, player)
```

Extend this harness with roster deaths and playback readiness. Exercise all six launches with asymmetric positions and a moved player before leg two. Use the research validation matrix for the eight focused suites. Pin marks and BDA before verdict in FlightSession.tickOrder.test.ts L84–101. Fake sim time, interrupted voice, missing media timeout and stale callbacks after disposal.

### Pending dependencies and ownership
Phase 8 must supply delayed and replacement briefs, playback completion, navigation and offline clip generation. Add mark, direction, quantity, unit, warning and report vocabulary through its landed pipeline. Phase 10 must supply laser state, code matching, preset IDs and rack-aware restoration. Verify actual contracts before execution. Coordinate GunSystem terrain misses and outstanding rounds plus combatFeedback friendly suppression with Track 1. Append session updates in the existing ordered slots. Keep wire changes for Phase 13.

## No Analog Found

`mission/cas/CasRearm.ts` needs a new in-place service. mission/Practice.ts L81 checks `s.onGround && !s.gearCollapsed && s.iasKts < 60 &&`. Also require prior flight, home field and stopped ground speed. Cancel on movement. Restore the flown manifest once per landing including gun, racks, mass, drag, selection and visuals. PlayerAircraft.ts L756 sets `store.remainingRounds = 1`, insufficient for racks. Preserve damage and mission progress. Empty stores never end CAS.

## Metadata

Tracked renderer search across mission, entities, UI, battlefield, combat, physics, weapons and session code. Nine primary excerpt sources. Extracted 2026-12-21. Supporting files cited for reuse are read-only unless listed above.
