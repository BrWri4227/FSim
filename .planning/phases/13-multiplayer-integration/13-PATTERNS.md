# Phase 13: Multiplayer Integration - Pattern Map

**Mapped:** 2026-12-21
**Files analyzed:** 37 (new and modified, excluding Phase 10-12 files)
**Analogs found:** 37 / 37 (in-place extensions count their own file as the analog; two concerns inside those files have no analog, see below)

All paths are git-tracked. Paths are relative to the repo root; `R/` means `src/renderer/`. Line numbers are as of commit `2a2b816`. Phases 10 to 12 will move them, mostly in `R/FlightSession.ts`.

## File Classification

### New files

| New File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `src/shared/combat/groundRules.ts` | utility (rules) | transform | `R/combat/DamageTable.ts`, `src/shared/registry/ids.ts` | role-match |
| `src/server/GroundLedger.ts` | store/service | event-driven, CRUD | `src/shared/network/Formation.ts` (`RelayScorer`) | exact (server-owned pure state) |
| `R/network/CombatBatcher.ts` | utility | batch | `R/network/MultiplayerClient.ts` `flushStateSend` | role-match |
| `R/network/BattlefieldSync.ts` | service | event-driven | `R/FlightSession.ts` `receiveAI`; `R/network/countermeasureSync.ts` | role-match |
| `R/network/CasSync.ts` | service | pub-sub | same as above; `R/mission/cas/BriefSequencer.ts` (injected dependencies) | partial |
| `src/server/GroundLedger.test.ts`, `src/shared/combat/groundRules.test.ts`, `R/network/{CombatBatcher,BattlefieldSync,CasSync}.test.ts` | test | - | `src/shared/network/validation.test.ts`, `src/server/GameServer.test.ts` | role-match |
| multi-client helper (extend `src/test/sessionServer.ts`) | test | request-response | `R/network/MultiplayerSession.integration.test.ts` | exact |

### Modified files

| File | Role | Data Flow | Analog inside the codebase |
|---|---|---|---|
| `src/shared/network/MultiplayerTypes.ts` | model | - | own `ai-state` / `ai-death` / `match-state` variants |
| `src/shared/network/validation.ts` | utility | transform | own `isValidAIStateFrame`, `isWellFormedHit` |
| `src/shared/network/serialization.ts` | utility | transform | own `quantizePlayerState` |
| `src/server/GameServer.ts` | service | event-driven | own `ai-state`, `hit`, `electHost`, relay paths |
| `R/network/MultiplayerClient.ts` | service | pub-sub | own inbound queues and `send*` |
| `R/FlightSession.ts` | controller | event-driven | own `publishAI` / `receiveAI` / respawn |
| `R/battlefield/AirDefence.ts` | service | event-driven | own `tick` |
| `R/entities/EntityManager.ts` | service | event-driven | own `onAIHitRemotePlayer`, `despawnGround` |
| `R/entities/GroundTarget.ts` | model | CRUD | own `applyDamage` |
| `R/entities/NetworkAircraft.ts` | component | streaming | own `cmds`; `R/scene/RoundRenderer.ts` for gun visuals |
| `R/combat/CombatEvents.ts` | model | pub-sub | own `HIT` variant |
| `R/weapons/{GunSystem,BombSystem,RocketSystem,MissileSystem}.ts` | service | event-driven | own `applyDamage` + `HIT` emit |
| `R/mission/ScenarioSpawner.ts` | service | transform | own `spawnScenario` |
| `R/mission/scenarios.ts` | config | - | own `DOGFIGHT`, `formation` entry |
| `R/mission/multiplayerSpawn.ts` | utility | transform | own `initialSpawn` / `respawnPose` |
| `R/data/aircraft/catalog.ts` | config | - | own `MULTIPLAYER_ROSTER` |
| `R/App.ts` | controller | request-response | own `storesForPreset`, `enterDebrief` |
| `R/ui/MultiplayerLobbyScreen.ts` | component | request-response | own scenario list and launch panel |
| `R/ui/DebriefScreen.ts`, `R/types/mission.ts` | component, model | transform | own `panel` calls and optional `FlightResult` fields |
| `docs/dedicated-server.md` | docs | - | itself |
| `R/data/aircraft/rosterCompleteness.test.ts` (line 153-158), `R/mission/a10cScenarios.test.ts` (line 263), `src/server/GameServer.test.ts` (lines 578, 871) | test | - | these pin old behaviour and must change |

## Pattern Assignments

### `src/server/GroundLedger.ts` (store, event-driven)

**Analog:** `src/shared/network/Formation.ts`. It is the one existing piece of server-owned, scenario-specific match state: a pure module with no sockets and no clocks (`now` is passed in), which the server drives.

**Core pattern** (lines 28-44):
```typescript
// Timing history belongs to one match on the relay, never to a client snapshot.
const MAX_AGE_MS = 500
export class RelayScorer {
  private previous: RelaySample[] = []
  private lastTick = 0

  constructor(readonly status: RelayStatus) {}

  tick(samples: readonly (RelaySample | null)[], now: number): boolean {
    const relay = this.status
    ...
```
Return value `true` means "match over"; the server then calls `endMatch`.

**How the server owns it** (`src/server/GameServer.ts`): the instance is a closure variable (`let relayScorer: RelayScorer | null = null`), its public status rides in `MatchState.relay`, it is created in `startMatch` and dropped in `returnToLobbyPhase` (lines 249-293):
```typescript
match = {
  phase: 'LIVE',
  ...(relay ? { relay: newRelay(pair.sort(...)) } : {}),
  startedAtMs: Date.now(), teamScores: emptyTeamScores(), winner: null,
}
relayScorer = match.relay ? new RelayScorer(match.relay) : null
for (const peer of peers.values()) { peer.kills = 0; peer.deaths = 0 }
// Whatever the previous match left behind is not this match's.
clearAI()
```
Reset the ledger at both sites.

The server build includes only `src/server/**` and `src/shared/**`. Do not import renderer data.

### `src/shared/combat/groundRules.ts` (utility, transform)

**Analog:** `R/combat/DamageTable.ts` lines 34-82 (frozen table plus pure functions):
```typescript
const T: Readonly<Record<GroundDamageKind, Readonly<Record<ArmourClass, number>>>> = Object.freeze({
  GUN_HEI:   { SOFT: 1.0,  LIGHT: 0.35, HEAVY: 0.02, STRUCTURE: 0.05, SHIP: 0.05 },
  ...
})
export function armouredDamage(raw: number, kind: GroundDamageKind | undefined, armour: ArmourClass): number {
  if (kind === undefined) return raw
  return raw * groundDamageMultiplier(kind, armour)
}
```
This file lives under `renderer/`, so the server cannot import it. Either move the table to `shared/` and re-export it from `DamageTable.ts`, or duplicate it and test equality. `src/shared/registry/ids.ts` (header lines 1-13) states the rule: pure literals, no renderer, three, DOM or Electron imports. It already exports `GROUND_TARGET_IDS`.

### `src/shared/network/MultiplayerTypes.ts`

- `PROTOCOL_VERSION = 2` becomes `3`. This is the only bump.
- `HitEvent.weapon: 'GUN' | 'MISSILE'` needs `AAA` and `SAM`.
- `MatchState` (lines 200-210) takes optional per-scenario fields. Copy `relay?: import('./Formation').RelayStatus` for `outcome?`.
- New union members go in `ClientMessage` / `ServerMessage`, each with a doc comment saying who may send it:
```typescript
  /**
   * Host only. An AI came apart, and who to credit. ...
   */
  | { type: 'ai-death'; aiId: string; killerId: string | null }
```
- A new `NetPlayerState.firing?` field must be added in **four** places or it is silently dropped: the interface, `cloneNetPlayerState` (same file), `quantizePlayerState` (`serialization.ts` lines 74-99, field-by-field rebuild) and `isValidPlayerState` (`validation.ts`).
- `R/network/MultiplayerTypes.ts` is a one-line re-export. Leave it.

### `src/shared/network/validation.ts`

**All-or-nothing bounded array:**
```typescript
export function isValidAIStateFrame(v: unknown): v is NetAIEntity[] {
  return Array.isArray(v) && v.length <= MAX_NET_AI_ENTITIES && v.every(isValidAIEntity)
}
```
**Shape check separate from entitlement:**
```typescript
/** Shape check only — says nothing about who is entitled to send it. */
export function isWellFormedHit(h: unknown): h is HitEvent {
  ...
    typeof o['severity'] === 'number' && o['severity'] >= 0 && o['severity'] <= MAX_INBOUND_DAMAGE_SEVERITY &&
    (o['weapon'] === 'GUN' || o['weapon'] === 'MISSILE')
}
export function isValidHitEvent(h: unknown, senderId: string): h is HitEvent {
  return isWellFormedHit(h) && h.sourceId === senderId
}
```
`MAX_INBOUND_DAMAGE_SEVERITY = 1.0` is the MP-07 cap; replace it with a per-weapon cap. `isPlausibleHit` (end of file) is the range check to extend; it treats every non-`GUN` weapon as missile range. Strings are capped at 96 characters for ids. Test file imports the named constants (`validation.test.ts` lines 1-19).

### `src/server/GameServer.ts`

Dispatch is a chain of `if (msg['type'] === ...)` blocks: validate, check role, mutate, broadcast, `return` silently on refusal. `ground-*`, `combat-batch`, `release`, `mark-request`, `cas-call`, `pass-record` follow it.

**Role gate and relay** (`ai-state`, lines 605-620):
```typescript
if (msg['type'] === 'ai-state') {
  if (peerId !== hostId) return
  if (!isValidAIStateFrame(msg['entities'])) return
  const entities = (msg['entities'] as NetAIEntity[]).map(sanitizeAIEntity)
  aiEntities.clear()
  for (const e of entities) aiEntities.set(e.id, { team: e.team, positionNED: e.state.positionNED })
  broadcast({ type: 'ai-state', entities }, peerId)
  return
}
```
`peerId !== hostId` becomes `!== simulatorId` plus epoch for `ai-state`, `ai-death` (line 622) and AI-sourced hits (lines 661-681). Hits on AI are also forwarded to `peers.get(hostId)`.

**Election** (lines 200-205), the model for the simulator election:
```typescript
function electHost(notify: boolean): void {
  if (hostId !== null && peers.get(hostId)?.profile) return
  const next = [...peers.values()].find(p => p.profile !== null)
  hostId = next?.id ?? null
  if (hostId && notify) broadcast({ type: 'host-changed', hostId })
}
```
**Simulator loss hooks:** `socket.on('close')` (line 764 onward, `if (peerId === hostId) { clearAI(); broadcast({ type: 'ai-state', entities: [] }) ... }`) and `return-to-lobby` (lines 590-595, which only nulls `peer.state`).

**Scoring** (`death` path, line 693 onward): `if (match.phase !== 'ENDED')` guards tallies; team score then `broadcastMatchState()` then `if (... >= matchConfig.scoreLimit) endMatch(side)`. Ground points use the same sequence. `endMatch` is idempotent (`if (match.phase !== 'LIVE') return`).

**Time limit** (lines 270-276): `isFFA() ? endMatch(null, leadingPilot()) : endMatch(leadingTeam())`. Branch here for CAS failure.

**Late join:** the `welcome` payload (lines 531-553) is where `simulatorId`, `epoch`, `ground`, `cas` are added.

**Handover notice (D-15):** reuse the existing `notice` message, as in `broadcast({ type: 'notice', message: pilot + ' left the session.' })`. The client stores it for 8 s (`MultiplayerClient.ts` lines 242-247) and `FlightSession.practiceLines` (line 1408) shows it on the HUD. Tested in `R/FlightSession.test.ts` lines 52-61. The lobby shows it too (`MultiplayerLobbyScreen.ts` line 542).

**Version refusal** (line 471) already works for MP-08.

### `R/network/MultiplayerClient.ts`

**Bounded inbound queue plus consume** (lines 335-340, 571-575):
```typescript
if (msg.type === 'hit') {
  if (this.inboundHits.length < MAX_INBOUND_HITS) this.inboundHits.push(msg.hit)
  return
}
consumeInboundHits(): HitEvent[] {
  const out = [...this.inboundHits]
  this.inboundHits.length = 0
  return out
}
```
**Sender:**
```typescript
sendHit(hit: HitEvent): void {
  if (!this.isConnected()) return
  this.send({ type: 'hit', hit })
}
```
**Checklist for every new piece of client state:** the `welcome` handler (line 264), the socket `close` handler, and `disconnect()` (line 660) each reset fields by hand. Snapshot state such as ledger, mark and `simulatorId` must be cleared in all three. `isHost()` (line 624) is the model for `isSimulator()`.

**Host-ended message (D-16):** the server closes with `1001, 'The host ended the session.'`; `describeClose` passes `reason` through into `DisconnectInfo.message`.

**State flood:** line 516, `const critical = state.ejected || state.structuralFailure`, bypasses the 20 Hz throttle every tick. Make it a transition check, like `radarChanged`.

### `R/network/CombatBatcher.ts` (utility, batch)

**Analog:** the accumulator in `publishAI` (`FlightSession.ts` lines 1952-1956) and `flushStateSend`:
```typescript
this.aiSendAccumSec += dtSec
if (this.aiSendAccumSec < FlightSession.AI_SEND_INTERVAL_SEC) return
this.aiSendAccumSec = 0
```
Take `dtSec` from the caller; no timers. Feed it from the bus subscriber that exists (`FlightSession.ts` lines 557-562):
```typescript
this.combatEvents.on('HIT', e => {
  if (e.shooterId !== LOCAL_PLAYER_SOURCE_ID || e.targetKind !== 'AIR') return
  if ((e.weaponClass !== 'GUN' && e.weaponClass !== 'MISSILE') || e.zone === undefined) return
  this.creditAndReplicateLocalHit(e.targetId, e.zone, e.damage, e.weaponClass)
})
```
`creditAndReplicateLocalHit` (lines 2225-2246) maps targets: only ids starting `peer_` or in `trackedAIIds` are sent; local AI record `aiLastDamageBy`.

### `R/network/BattlefieldSync.ts` and `CasSync.ts`

**Analog:** `FlightSession.receiveAI` (lines 2061-2079): pull from the client each tick and apply to `EntityManager`.
```typescript
for (const entity of this.multiplayer.getRemoteAI()) {
  const spec = getAircraftById(entity.aircraftId)
  if (!spec) continue
  seen.add(entity.id)
  this.entityManager.upsertRemoteAI(entity.id, spec, entity.state, entity.label, entity.team)
}
for (const id of prev) if (!seen.has(id)) this.entityManager.removeRemotePlayer(id)
```
For testability, copy `BriefSequencer`'s narrow injected dependency (`export type BriefRadio = Pick<RadioVoice, 'play' | 'whenIdle'>`), and `countermeasureSync.ts`'s generic pure function with `create` / `update` callbacks.

**Kill feed and own-kill confirmation** (`syncSessionEvents`, lines 1849-1950):
```typescript
this.hud.notifyKill(this.displayNameFor(aiDeath.killerId), this.displayNameFor(aiDeath.aiId) ?? aiDeath.aiId, ownKill, false)
if (ownKill) {
  this.transmit(radioCalls.playerSplashOne(this.localDisplayName()))
  this.hud.notifyKillScored()
  this.audioManager.play('KILL_CONFIRMED')
  this.replay.mark(this.simTimeSec, 'kill', 'Kill confirmed')
}
```

### `R/entities/GroundTarget.ts`, weapon systems, `CombatEvents.ts`

**Choke point** (`GroundTarget.applyDamage`):
```typescript
applyDamage(amount: number, kind?: GroundDamageKind): number {
  if (this.state.destroyed || this.state.invincible) return 0
  const dealt = Math.min(this.state.hp, Math.max(0, armouredDamage(amount, kind, this.armour)))
  this.state.hp -= dealt
  if (this.state.hp <= 0) this.state.destroyed = true
  return dealt
}
```
There are seven callers: `GunSystem.ts:318`, `BombSystem.ts:165,181,285`, `MissileSystem.ts:656,674`, `RocketSystem.ts:135`. The `HIT` event's `damage` is `dealt` (after armour), so the raw value and kind the server needs must be added as optional fields on the `HIT` variant (`CombatEvents.ts` lines 49-61) and set at each caller:
```typescript
const dealt = gt.applyDamage(damage, 'BOMB')
this.emitHit(b, gt.entityId, dealt)
```
In report-only mode `dealt` is not the real damage. Check consumers of `damage` (HUD, stats).

### `R/entities/EntityManager.ts`

**Forwarding hits on remote players** (lines 209-217); extend the class filter to `AAA` and `SAM`:
```typescript
private readonly onCombatHit = (e) => {
  this.recordHit(e.targetId, e.shooterId, e.weaponClass)
  if (!this.aiShooterIds.has(e.shooterId)) return
  if (e.weaponClass !== 'GUN' && e.weaponClass !== 'MISSILE') return
  if (e.zone === undefined || !this.remotePlayers.has(e.targetId)) return
  this.onAIHitRemotePlayer?.(e.shooterId, e.targetId, e.zone, e.damage, e.weaponClass)
}
```
Ground units are not in `aiShooterIds`, so they need their own condition.

**Kill and wreck** (`despawnGround`, line 468 onward): emits `DESTROYED` with `friendlyToLocal: false`, moves the mesh via `this.wrecks.add(id, name, positionNED, gt.detachWreckMesh(), size)`, increments `groundKillCount`. A late-join snapshot needs a silent variant that does the wreck step only (`R/scene/GroundWrecks.ts` line 50), with no event and no counts.

### `R/battlefield/AirDefence.ts`

Current single-target assumptions in `tick(dt, player, groundTargets)` (line 243):
- `const target = player.state` and `if (gt.team !== 'RED') continue`
- `launchSam(gt, player)` passes `'player'` as the target id to `samMissiles.launch`
- `samMissiles.update(dt, player.state, [], player, radarSiteSees ? id => ... : undefined, groundTargets)`: the `[]` is the enemies list for remote aircraft; the last argument should be empty in multiplayer
- `stepRounds` sweeps only `hittableFromAircraft(player)` and calls `player.applyIncomingHit`
- `player.rwr.addSAMEmitterThreats(samEmitters, player.state)`

Keep the injected options (`rng`, `heightAt`, `eventSink`, optional `scene`). The HIT emit in `stepRounds` is already shaped correctly (`weaponClass: 'AAA'`). Hold-fire after handover: `GroundTarget.samCooldownRemainingSec = SPAWN_FIRE_DELAY_SEC` gates both `samReadyToFire` and `gunReadyToFire`. Constructed in `EntityManager.ts` lines 178-182.

**Test analog:** `AirDefence.test.ts` lines 25-50 (seeded rng, flat terrain, real `EntityManager`).

### Remote weapon visuals (cosmetic only)

- Missiles: `R/weapons/RemoteMissileVisual.ts` lines 26-80 (dead-reckon, clamp extrapolation to 0.3 s, no damage).
- Tracers: `AirDefence.updateMeshes`:
```typescript
if (!this.tracers) {
  if (this.rounds.length === 0) return
  this.tracers = new RoundRenderer(this.scene, { capacity: 1024, color: 0xffa040, radiusM: 0.18 })
}
tr.begin()
for (const r of this.rounds) if (r.tracer) tr.push(r.positionNED, r.velocityNED, TRACER_LENGTH_M)
tr.end()
```
Dispose it in `dispose()`.

### `R/mission/ScenarioSpawner.ts`

`spawnScenario` returns early on `options.suppressAI`, which also skips ground units (lines 185-187). Split it. `spawnGroundTargets` (lines 250-267) is the id and team pattern to keep:
```typescript
const unit = entityManager.spawnGroundTarget(spec, spawnPos, headingDeg, groundUnitId(scenarioId, groupKey, index))
unit.team = gt.team ?? 'RED'
unit.groupId = gt.group ?? null
```
Its `origin` is the player's position. Multiplayer needs the scenario's `playerSpawn` as origin. Call sites: `FlightSession.ts` lines 699-702 (start) and 1255-1257 (`beginPhase`).

### `R/mission/scenarios.ts` (ground war entry)

Copy `DOGFIGHT` (line 708): `multiplayerOnly: true`, `multiplayer: 'versus'`, empty `enemies`, `loseConditions: ['player_killed', 'player_ejected']`. Add to `SCENARIO_CATALOG` (line 830); `MULTIPLAYER_SCENARIOS` derives from it. Build forces with `layeredDefence` and `column` from `R/mission/airDefenceTemplates.ts`, mirrored with `team: 'BLUE'` / `'RED'`.

### `R/mission/multiplayerSpawn.ts` (D-11)

Pure, injectable `rng`, no three.js. `respawnPose` (co-op branch):
```typescript
if (input.kind === 'coop') {
  const base = initialSpawn(input)
  const ang = rng() * Math.PI * 2
  const r = rng() * COOP_RESPAWN_RADIUS_M
  ...
  return pose(n + r * Math.cos(ang), e + r * Math.sin(ang), d, Math.atan2(ve, vn), Math.hypot(vn, ve))
}
```
The input is built in `FlightSession.multiplayerSpawnInput` (lines 801-822). Tests use a `seq()` rng (`multiplayerSpawn.test.ts`). Respawn itself is already built: `beginRespawn` / `completeRespawn` (lines 1544-1584).

### `R/FlightSession.ts`

Keep hooks to one line each and put logic in the new modules.

| Change | Site |
|---|---|
| Simulator instead of host | `isSessionHost` (860) and its callers: 480, 509, 701, `updateCoopWaves` 1160, `beginPhase` 1255, 1851, 1861 |
| Mission outcome from server | `updateMissionEnd`, `const sessionOwnsEnd = this.isMultiplayerLive()` (1225) |
| Sync calls | `syncSessionEvents` (1849) |
| Disconnect result (D-16) | `watchForDisconnect` (919-926), currently only `this.onMultiplayerFailed?.(info.message)` |
| Match end | `showMatchEnd` (2085) |

**Unit test pattern** without WebGL (`R/FlightSession.test.ts` lines 66-75): `Object.assign(Object.create(FlightSession.prototype), {...fields})`, then call `session['method']()`. `FlightSession.tickOrder.test.ts` pins the tick order.

### MP-01: `catalog.ts`, `App.ts`, lobby

`R/data/aircraft/catalog.ts` line 26: `AIRCRAFT_ROSTER.filter(spec => spec.id !== 'a10c')`. The lobby reads `MULTIPLAYER_ROSTER` at lines 122 and 827.

`R/App.ts` lines 21-35 drops non-missiles:
```typescript
const missile = MISSILE_SPECS[weaponId]
if (!missile) continue
```
Replace with `getLoadoutStore` from `R/data/weapons/groundStores.ts`, which returns `{ category, massKg, dragPenalty, rounds }` for missiles, bombs and rocket pods; set `remainingRounds: info.rounds`.

### CAS debrief: `App.ts`, `DebriefScreen.ts`, `types/mission.ts`

`enterDebrief` (line 273) skips on `if (result.fromMatchEnd && backToLobby)` (line 321); exempt CAS results. `recordBest` is gated by `solo`, so co-op is already excluded. Add optional fields to `FlightResult` with a doc comment, as `fromMatchEnd` does. Add sections in `DebriefScreen` with `this.el.appendChild(this.panel(text, { small: true, color: '#88bb88' }))`; text goes in via `panel`, never markup from another player. `App.ts` lines 246-254 is the error path back to the lobby that D-16 must replace with a debrief.

## Shared Patterns

### Authority
The server never simulates. Sender id is stamped by the server, never read from the message (`death`, `hit`). Role checks precede validation. Refusals are silent returns. Scores only come from the server; clients overwrite their copy (`this.scores.set(msg.killerId, msg.killerScore)`).

**Apply to:** every new message.

### Friendly fire
```typescript
function sameSide(a: PeerRecord, b: PeerRecord): boolean {
  return !isFFA() && teamOf(a) === teamOf(b)
}
```
**Apply to:** ground hits in the ground war. CAS must accept them.

### Text from other players
`sanitizeCallsign` and `sanitizeProfile` / `sanitizeAIEntity` (`validation.ts`) run on the server before relay. **Apply to:** manifest and CAS fields. Prefer enums and numbers to free text.

### Module header and purity
Modules open with a comment stating the reason and what they may import (`multiplayerSpawn.ts`, `ids.ts`, `DamageTable.ts`). Randomness and time are injected (`rng`, `now`, `dtSec`). **Apply to:** all new modules.

### Server tests
`src/server/GameServer.test.ts`: `startServer()` (port 0, closed in `afterEach`), buffered `nextMessageOfType`, `joinMsg`, `twoSides`. A refusal is asserted as:
```typescript
await expect(nextMessageOfType(host, 'ai-state')).rejects.toThrow(/never received|timed out/)
```
`nextMessageOfType` reads at most 20 messages; high-rate tests need their own drain.

### Client-server integration tests
`MultiplayerSession.integration.test.ts`: `startTestSession()` (`src/test/sessionServer.ts`, passes options such as `msgRateLimit`), `joinClient`, `waitFor`, `pushState`.

## No Analog Found

| File / concern | Reason | Use instead |
|---|---|---|
| Simulation epoch and role split (inside `GameServer.ts`, `MultiplayerClient.ts`) | No epoch or second role exists | RESEARCH Pattern 3; `electHost` for election only |
| Incomplete, ungraded result built on disconnect (D-16) | Disconnect only passes a string today | RESEARCH Pattern 5; `FlightSession.finishMission` builds `FlightResult` |

## Not Built Yet (Phases 10 to 12)

No excerpts exist; these are in plans only. Re-map when they land.

| Phase | Items |
|---|---|
| 10 | `Marks.ts`, `MaverickSeeker.ts`, `data/hardpoints/racks.ts`, JDAM and GBU-12 release snapshot |
| 11 | `CasCatalog.ts`, `CasMarks.ts`, `CasBda.ts`, `CasRetask.ts`, `CasRearm.ts`, `destroy_target_set` objective, ground `role` |
| 12 | `AttackAssessor.ts`, `JtacCalls.ts`, `casDebrief.ts`, `FlightResult.cas`, `scoreSortie`, `CasDebriefSection.ts`, `releaseId` |

**Differs from RESEARCH:** `R/avionics/TargetingPod.ts` and `R/data/weapons/netStores.ts`, listed there among Phase 10 promises, are already tracked in the repo. Phase 10 may change them; `netStores` is what `FlightSession.syncMultiplayer` sends today.

## Metadata

**Analog search scope:** `src/server`, `src/shared`, `src/test`, `src/renderer/{network,battlefield,entities,weapons,combat,mission,ui,data,scene}`, `App.ts`, `FlightSession.ts`
**Files read (in full or by range):** about 25
**Pattern extraction date:** 2026-12-21
