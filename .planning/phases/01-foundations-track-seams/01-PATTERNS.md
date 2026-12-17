# Phase 1: Foundations & Track Seams - Pattern Map

**Mapped:** 2026-12-16
**Files analyzed:** 24 (new + modified)
**Analogs found:** 21 / 24
All paths below are relative to `src/` unless noted. All analogs are git-tracked (`git ls-files`).

## File Classification

| New/Modified File | Seam | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|---|
| `shared/registry/ids.ts` (new) | S1 | config/registry | static data | `shared/network/validation.ts:56-60` (`aircraftIds` set) | exact (replaces it) |
| `shared/network/validation.ts` (mod) | S1 | utility | validation | self | - |
| `renderer/data/aircraft/rosterCompleteness.test.ts` (new) | S1 | test | roster iteration | `renderer/data/aircraft/identity.test.ts:13-37` | exact |
| `renderer/data/aircraft/envelopes.ts` (new) | S2 | config | static data | `renderer/data/aircraft/turnPerformance.ts:1-20` | exact |
| `renderer/data/aircraft/turnPerformance.ts` (mod -> re-export) | S2 | config | - | self | - |
| `renderer/physics/PerformanceEnvelope.test.ts`, `TurnRateRegression.test.ts` (mod) | S2 | test | roster iteration | `TurnRateRegression.test.ts:1-40` | self |
| `renderer/combat/Hittable.ts` + adapters (new) | S3 | model/interface | - | `GunSystem.ts:189-215` (what enemies expose: `state.positionNED`, `attitudeQuat`, `applyIncomingHit`, `entityId`) | role-match |
| `renderer/combat/HitVolume.ts` (new) | S3 | model | - | `GunSystem.ts` `HIT_RADIUS` (5 m sphere) | partial |
| `renderer/combat/HitResolver.ts` (new) | S3 | service (pure) | transform | `weapons/Warhead.ts:20-43` (`checkProximityFuse`, `computeLethality`) + `GunSystem.ts:189-215` swept test | exact |
| `renderer/combat/HitResolver.test.ts` (new) | S3 | test | - | `weapons/Warhead.test.ts:1-25` | exact |
| `renderer/combat/CombatEvents.ts`, `CombatEventBus.ts` (new) | S3 | event types / pub-sub | event-driven | callback trio `GunSystem.ts:73,111`, `PlayerAircraft.ts:367-369`, `EntityManager.ts:190-202` | role-match |
| `renderer/combat/rng.ts` (new) | S3 | utility | - | none (raw `Math.random` at `MissileSystem.ts:221,477`, `IRSeeker.ts:80`, `Warhead.ts:57`) | no analog |
| `weapons/GunSystem.ts`, `MissileSystem.ts`, `BombSystem.ts` (mod) | S3 | service | event-driven | `GunSystem.ts:73,111-113` setter pattern | exact |
| `renderer/FlightSession.ts` (mod: bus, session-systems block) | S3/S4 | controller | tick loop | `FlightSession.ts:898-960` `tick()` | self |
| `renderer/FlightSession.tickOrder.test.ts` (new) | S4 | test | - | `FlightSession.test.ts:1-25` (prototype-object harness) | exact |
| `renderer/ui/combatFeedback.ts` (new) | S4 | adapter | event-driven | `FlightSession.ts:465-500` hit callbacks | exact (moved code) |
| `renderer/ui/HUD.ts`, `cockpit/GlassHUD.ts` (mod: state slots) | S4 | component | - | `HUD.ts:327` `notifyHitDealt` | self |
| `renderer/battlefield/AirDefence.ts` (new) | S5 | service | tick | `EntityManager.ts:682-745` SAM loop | exact (extraction) |
| `renderer/weapons/AirToGroundRelease.ts` (new) + `PlayerAircraft.fireMissile` split | S5 | service | request-response | `PlayerAircraft.ts:385-482` | exact (extraction) |
| `renderer/weapons/AGMGuidance.ts` (new) | S5 | service | transform | `MissileSystem.ts:299` AGM branch | exact (extraction) |
| `renderer/data/weapons/bombs.ts` (new) | S5 | config | static data | `BombSystem.ts:~20-50` `MK82`/`GBU12`/`BOMB_SPECS`; sibling `data/weapons/agm65.ts` | exact |
| `LaunchRefusal` enum (in `weapons/` or `types/weapons.ts`) | S5 | model | - | none | no analog |
| `renderer/types/{mission,aircraft}.ts`, `mission/cas/NineLine.ts` (additive optional fields) | S6 | model | - | existing optional fields in `types/aircraft.ts` | role-match |
| `renderer/battlefield/groundIds.ts` (new) + `ScenarioSpawner.ts`/`GroundTarget.ts` (mod) | S6 | utility | transform | `GroundTarget.ts:8,36-37`, `ScenarioSpawner.ts:241-254` | exact |
| CONCERNS repro tests (S0, new, co-located e.g. `weapons/*.test.ts`, `entities/EntityManager.*.test.ts`) | S0 | test | - | `weapons/GunSystem.test.ts`, `entities/EntityManager.kills.test.ts` | exact |

## Pattern Assignments

### S1 `shared/registry/ids.ts` + `validation.ts`
**Analog:** `shared/network/validation.ts` lines 56-60 (the literal set to replace, behaviour-neutral):
```ts
const aircraftIds = new Set(['f22', 'f35a', 'f16c', 'f15c', 'fa18c', 'fa18e', 'mig29', 'su57', 'su27', 'su35'])
...
  return typeof value === 'string' && aircraftIds.has(value)
```
Registry should export `AIRCRAFT_IDS` as `as const` tuple + `type AircraftId`; validation becomes `new Set<string>(AIRCRAFT_IDS)`. Must live under `shared/` (no renderer/three imports) since server imports validation.
Roster source of truth: `renderer/data/aircraft/catalog.ts:15-17`
```ts
export const AIRCRAFT_ROSTER: AircraftSpec[] = [
  F22, F35A, F16C, F15C, FA18C, FA18E, MIG29, SU57, SU27, SU35,
]
```

### S1 `rosterCompleteness.test.ts`
**Analog:** `renderer/data/aircraft/identity.test.ts` (lines 1, 13-14): `import { describe, expect, it } from 'vitest'`; `describe(...)` + `it('gives every airframe on the roster ...')` iterating `AIRCRAFT_ROSTER`. Tables to cover (CONTEXT): turnPerformance/envelopes, `data/afterburnerProfiles.ts`, `data/aircraft/identity.ts`, `audio/AircraftAudio.ts`, `cockpit/CockpitController.ts`, PlaceholderMeshes x2, `aircraftmodels/core/CockpitSimAdapter.ts`, `debug/modelViewer.ts`. Tables that import three/DOM may need `src/test/canvasStub.ts` (see TESTING.md).

### S2 `data/aircraft/envelopes.ts`
**Analog:** `renderer/data/aircraft/turnPerformance.ts` lines 1-20:
```ts
const SUSTAINED_TURN_RATE_DEG_S: Record<string, { min: number; max: number }> = {
  f22:   { min: 18, max: 28 },
  ... su35:  { min: 16, max: 27 },
}
export function sustainedTurnRateRefDegS(specId: string): { min: number; max: number } | undefined {
  return SUSTAINED_TURN_RATE_DEG_S[specId]
}
```
Key descriptor by `AircraftId` (`Record<AircraftId, Envelope>` gives compile-time completeness). Keep `turnPerformance.ts` as `export { sustainedTurnRateRefDegS } from './envelopes'`.
Tests to refactor: `physics/TurnRateRegression.test.ts` lines 8-16 (imports `sustainedTurnRateRefDegS`, `AIRCRAFT_ROSTER`), constants lines 26-31 (`MIN_REF_FACTOR 0.35`, `MAX_REF_FACTOR 1.20`, 55 deg bank) -- move per-class bands into descriptor, keep tolerances in test. Same treatment for `physics/PerformanceEnvelope.test.ts`.

### S3 `combat/HitResolver.ts` (pure, render-free)
**Analog 1 (missile fuse):** `weapons/Warhead.ts` lines 20-43:
```ts
export function checkProximityFuse(missile: MissileState, targetState: AircraftState, dt: number): ProximityFuseResult {
  const gate = missile.spec.proxFuseRadiusM
  const rel = v3sub(targetState.positionNED, missile.positionNED)
  const relV = v3sub(targetState.velocityNED, missile.velocityNED)
  const relV2 = v3dot(relV, relV)
  const t = clamp(relV2 > 1e-6 ? -v3dot(rel, relV) / relV2 : 0, 0, dt)
  ...
  return { detonate: missDistanceM <= gate, missDistanceM }
}
export function computeLethality(missDistanceM: number, lethalRadiusM: number): number { ... }
```
**Analog 2 (gun swept segment):** `weapons/GunSystem.ts` lines 189-215:
```ts
const prevPos = round.positionNED
updateGunRound(round, dt)
for (const enemy of enemies) {
  if (segmentPointDistance(prevPos, round.positionNED, enemy.state.positionNED) < HIT_RADIUS) {
    ...
    const zone = gunHitZoneFromBodyOffset(quatRotateVec(quatConjugate(enemy.state.attitudeQuat), offsetNED))
    const severity = 0.22
    enemy.applyIncomingHit(zone, severity)
    this.onTargetHit?.(enemy, zone, severity)
    break   // first hit only
```
Resolver returns a result (target, zone, severity, closest point); side effects (impacts.spawn, applyIncomingHit, callback) stay in GunSystem for behaviour parity. Missile ground branch: `MissileSystem.ts:571-610`. Do not touch `physics/Ballistics.ts`.
Imports: math helpers come from `utils/MathUtils` (`v3sub`, `v3dot`, `clamp`, `quatRotateVec`...). No `three` imports in `combat/`.

### S3 `combat/HitResolver.test.ts`
**Analog:** `weapons/Warhead.test.ts` lines 1-25 -- `makeMissile(overrides: Partial<MissileState>)` factory using `AIM120B`, `DT = 1/60`; reuse those cases as parity tests (call both `checkProximityFuse` and resolver, expect equal). Note line 110 mocks `Math.random` via `vi.mocked` -- with `rng` seam, inject seeded rng instead.

### S3 `CombatEvents` / `CombatEventBus` + weapon-system signatures
**Current callback chain (to become thin bus adapters):**
- `weapons/GunSystem.ts:73` `private onTargetHit: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null = null`; setter 111-113; emit 211.
- `weapons/MissileSystem.ts:118,136-137`, emit 531; also `setOnDecoySuccess`.
- `entities/PlayerAircraft.ts:367-369`:
```ts
setOnTargetHit(cb: ((targetId: string, zone: DamageZone, severity: number, weapon: 'GUN' | 'MISSILE') => void) | null): void {
  this.gun.setOnTargetHit(cb ? (target, zone, severity) => cb(target.entityId, zone, severity, 'GUN') : null)
  this.missiles.setOnTargetHit(cb ? (target, zone, severity) => cb(target.entityId, zone, severity, 'MISSILE') : null)
}
```
- `entities/EntityManager.ts:190-202` `wireAIHitReporting` (report('GUN'|'MISSILE') -> `recordHit`, `onAIHitRemotePlayer`).
- `BombSystem.ts:65` class has no callback; add `setOnEvent` following the GunSystem setter shape.
Bus: plain typed emitter (`on(type, fn) => unsubscribe`, `emit(event)`) -- no library (STACK.md). Widen payload to `CombatEvent` while keeping old setter call sites compiling.

### S4 `FlightSession` session-systems block + `ui/combatFeedback.ts`
**Tick analog:** `FlightSession.ts:898-960`. Current order: simTime/air time -> controls -> throttle cue -> wingman cmds -> camera aids -> `stepExplosionPool` / `stepAircraftExplosions` (once per tick, 931-935) -> `player.update` (937) -> stepJettisoned / pilotOut / practice -> `syncMultiplayer` -> `entityManager.update` (944) -> awacs -> RWR/MWS. Extract into an ordered array of named systems; test asserts the names/order.
**Feedback consumers to move** (`FlightSession.ts:465-500`):
```ts
this.player.onHitTaken = (zone, severity) => { this.hud.notifyHitTaken(...); this.audioManager.play('HIT'); this.replay.mark(this.simTimeSec, 'hit-taken', ...) }
this.player.setOnTargetHit((targetId, zone, severity, weapon) => {
  this.entityManager.recordHit(targetId, LOCAL_PLAYER_SOURCE_ID)
  this.sortieStats.onWeaponHit(weapon)
  this.hud.notifyHitDealt(weapon)
  this.audioManager.play(weapon === 'GUN' ? 'HIT_DEALT_GUN' : 'HIT_DEALT_MISSILE')
  this.replay.mark(...)
  if (!this.multiplayer || !this.localNetworkId) return
  ... this.multiplayer.sendHit({ sourceId, targetId, zone, severity, weapon })
})
```
HUD/audio/replay/sortie go to `ui/combatFeedback.ts`; keep network send + `recordHit` in FlightSession (MP files are Phase 13's). Preserve call order exactly.
**Tick-order test analog:** `FlightSession.test.ts:1-25` -- builds a session with `Object.assign(Object.create(FlightSession.prototype), {...stubs})` and calls private `session['loop'](0)`; use `toHaveBeenCalledBefore`.

### S5 extractions
- **SAM loop:** `entities/EntityManager.ts:682-745` (starts `// Ground targets — update + SAM engagement`, builds `samEmitters`, despawns destroyed). Move to `battlefield/AirDefence.ts` as a function/class taking ground targets, player state, shared `samMissiles`; EntityManager keeps one call.
- **fireMissile:** `entities/PlayerAircraft.ts:385-482`; bomb branch begins 389 (`if (store.category === 'BOMB' || store.category === 'LGB') { const bombSpec = BOMB_SPECS[store.weaponId] ...`). Split into `launchAirToAir` and `releaseAirToGround` (latter delegates to `weapons/AirToGroundRelease.ts`). Return `LaunchRefusal` but keep existing inhibit timer.
- **AGM branch:** `weapons/MissileSystem.ts:299` (`if (m.spec.category === 'AGM_MISSILE') {`) -> `weapons/AGMGuidance.ts` pure function.
- **BOMB_SPECS:** `weapons/BombSystem.ts:~20-50` (`MK82`, `GBU12`, `export const BOMB_SPECS: Record<string, BombSpec> = { [MK82.id]: MK82, [GBU12.id]: GBU12 }`) -> `data/weapons/bombs.ts`, following sibling one-file-per-store style in `data/weapons/agm65.ts`; re-export from BombSystem for compatibility.

### S6 deterministic ground ids
**Current (non-deterministic across sessions/order):** `entities/GroundTarget.ts:8,36-37`
```ts
let _gtCounter = 0
constructor(spec, scene, positionNED, headingDeg = 0, entityId?: string) {
  this.entityId = entityId ?? `ground_${++_gtCounter}`
```
Spawn site: `mission/ScenarioSpawner.ts:241-254` `spawnGroundTargets(list, entityManager, origin, basis)` calls `entityManager.spawnGroundTarget(spec, spawnPos, headingDeg)` -- add an id from `battlefield/groundIds.ts` (e.g. `${scenarioId}:${phase}:${index}:${targetId}`) and thread through `EntityManager.spawnGroundTarget` into the existing optional `entityId` param. Keep the `ground_` prefix if anything matches on it (grep `startsWith('ground_')` first). Also called at `ScenarioSpawner.ts:205` and `:237` (phase spawns).
Optional types: add `?` fields only in `types/mission.ts` (`ScenarioEnemySpawn`, `ScenarioDescriptor`, `ScenarioGroundSpawn`) and `types/aircraft.ts` (`AircraftSpec`).

## Shared Patterns

- **Test style:** Vitest, node env, co-located `*.test.ts`, `import { describe, expect, it, vi } from 'vitest'` (see `Warhead.test.ts:1`). DOM/canvas-touching modules use `src/test/canvasStub.ts`; server tests use `startTestSession` from `src/test/sessionServer.ts:5-14`.
- **Known-bug repro (S0):** `it.fails('... (CONCERNS: <entry>; fixed by HIT-0x)', ...)` with comment; analogs `weapons/GunSystem.test.ts`, `entities/EntityManager.kills.test.ts`.
- **Callback setter shape:** `private onX: (...) | null = null` + `setOnX(cb | null)` + `this.onX?.(...)` (GunSystem 73/111/211). Bus adapters should keep this public shape.
- **Render-free rule:** `combat/`, `shared/registry/`, `data/` must not import `three`, DOM, Electron. Positions are NED `Vec3` tuples from `types/common`.
- **Raw randomness sites for the `rng` seam:** `MissileSystem.ts:221` (missile id), `:477` (decoy seduction), `IRSeeker.ts:80`, `Warhead.ts:57` (wing side). Visual-only randomness (`Aircraft.ts:1022-1135`, `GroundTarget.ts:34`) can stay.

## No Analog Found

| File | Reason |
|---|---|
| `combat/rng.ts` | No seeded RNG exists; use a small mulberry32-style function (RESEARCH P-3), default seed preserves `Math.random`-equivalent behaviour by injecting `Math.random` as default |
| `LaunchRefusal` enum | No refusal-reason type today; only an inhibit timer in PlayerAircraft |
| `combat/CombatEventBus.ts` | No pub-sub bus in renderer; only per-system callbacks |

## Metadata
**Search scope:** `src/renderer/{weapons,entities,mission,data,physics,ui,cockpit}`, `src/shared/network`, `src/test`
**Files scanned:** ~25
