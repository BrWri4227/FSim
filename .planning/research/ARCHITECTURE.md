# Architecture Research

**Domain:** Where new features plug into FSim's TypeScript code (Electron + Three.js 0.165, fixed 60 Hz render-free sim, LAN multiplayer with a server that owns match state). Two parallel tracks: Track 1 is dogfight polish, Track 2 is the A-10, ground attack and the JTAC 9-line.
**Researched:** 2026-12-16 (worktree at `f734303`)
**Confidence:** HIGH for what the code does today. Every claim marked CODE comes from reading the file named next to it; line numbers are approximate. MEDIUM for the proposed seams and build order, which are design recommendations and have not been prototyped. Nothing was executed (this worktree has no `node_modules`).

This builds on `.planning/research/PITFALLS.md` (numbered P-x below) and `FEATURES.md`. It does not repeat their domain findings. It adds the code integration map: who owns each concern now, which new modules are needed, what talks to what, how the two tracks avoid colliding, and the order to build in.

---

## Standard Architecture

### System Overview (target state for this milestone)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ FlightSession.ts (composition root, tick driver; gains ONE registration line   │
│ per new system and constructs the CombatEventBus)                              │
├───────────────┬────────────────────────┬──────────────────────┬───────────────┤
│ INPUT/OWNSHIP │ WORLD SIM               │ MISSION LAYER         │ PRESENTATION  │
│ PlayerAircraft│ EntityManager           │ MissionTracker        │ ui/HUD.ts     │
│  ├ GunSystem  │  ├ AIAircraft[]         │ mission/cas/          │ cockpit/      │
│  ├ MissileSys │  │  └ ai/ (WVR state    │  ├ NineLine (data)    │  GlassHUD     │
│  ├ BombSystem │  │     machine + skill) │  ├ AttackAssessor     │  MFDRenderer  │
│  ├ A2G release│  ├ GroundTarget[]       │  ├ JtacDirector       │  (KNEEBOARD)  │
│  └ Targeting  │  ├ battlefield/         │  └ CommsSequencer ────┼─► CommsPanel  │
│    Pod        │  │  AirDefence (SAM/AAA)│                       │ audio/        │
│               │  └ battlefield/Marks    │                       │  AudioManager │
│               │     (smoke/laser/coord) │                       │  RadioVoice   │
├───────────────┴───────────┬────────────┴──────────────────────┴───────────────┤
│ combat/ (NEW, render-free, shared by every weapon and every target)            │
│  Hittable · HitResolver (swept, relative frame) · DamageTable · CombatEvents   │
│  CombatEventBus  ──► HUD feedback, audio, SortieStats, Replay, MissionTracker, │
│                      JtacDirector, NetSync                                     │
├───────────────────────────────────────────────────────────────────────────────┤
│ data/ (pure catalogs): aircraft/{catalog,a10,envelopes}.ts, weapons/*,         │
│ groundTargets/catalog.ts, hardpoints/*                                         │
├───────────────────────────────────────────────────────────────────────────────┤
│ src/shared/ (no three/DOM/electron): network/{MultiplayerTypes,validation,     │
│ serialization}.ts + NEW registry/ids.ts (AIRCRAFT_IDS, GROUND_TARGET_IDS,      │
│ WEAPON_IDS) ◄── used by validation.ts and asserted against the renderer catalogs│
└───────────────────────────────────────────────────────────────────────────────┘
          ▲ host publishes AI + ground state       │ server validates, relays
          └────────── src/server/GameServer.ts ◄────┘
```

### Component Responsibilities: who owns each concern today and what changes

| Concern | Owner today (CODE) | Problem for this milestone | Target owner |
|---|---|---|---|
| Gun round flight + hit test | `weapons/GunSystem.ts` `update(dt, enemies: Aircraft[])`, fixed `HIT_RADIUS = 5` sphere, `shooterEntityId: 'player'` hard-coded | Hits aircraft only (no ground), shooter always reported as the player, target tested at one instant, one `THREE.Mesh` per round | GunSystem keeps ballistics and the trigger. Hit testing moves to `combat/HitResolver`, rendering moves to a new `weapons/RoundRenderer.ts` (instanced) |
| Missile fuse and lethality | `weapons/Warhead.ts` (`checkProximityFuse`, `computeLethality`, `hitZoneFromMissileApproach` uses `Math.random`), called from `weapons/MissileSystem.ts` (~l.520) only when `guidanceTargetPos && target !== undefined` | Coasting or unguided rounds never fuse. Ground fuse is a point test after integration, a separate code path (~l.570-612). Ground hits fire no `onTargetHit` | `combat/HitResolver` (generalised fuse) plus `combat/DamageTable`. MissileSystem calls them |
| Bombs | `weapons/BombSystem.ts`: Euler integration, point proximity test, `gt.applyDamage(...)`, **no hit callback at all**, `BOMB_SPECS` declared here and imported by `data/weapons/groundStores.ts` | No events, so no feedback, stats, BDA or JTAC. Specs sit in a behaviour file. No CCIP | Track 2 owns it. Specs move to `data/weapons/bombs.ts`. Hits go through HitResolver. CCIP solver shares one `predictImpact` |
| Air damage | `systems/DamageModel.ts` `applyHit(dmg, zone, severity)`. Kill = FUSELAGE ≥ 1, COCKPIT ≥ 1 or structuralFailure (`types/damage.ts isAirframeLost`) | A full-severity hit on a WING or ENGINE zone is not a kill. Severity constants are scattered (gun 0.22, missile `lethality²×1.15`, fragments 0.15) | DamageModel stays the air authority. Severities come from `combat/DamageTable` (data) |
| Ground damage | `entities/GroundTarget.ts` `applyDamage(amount)` on `hpMax`. Three scales: bomb `damageAtCenter`, missile `lethalRadiusM*4`, gun none | No armour class, no shooter, destroyed targets are **despawned** (`EntityManager.despawnGround`, l.366), which credits `groundKillCount++` to the local player whoever fired | GroundTarget gets an armour class. Damage goes through DamageTable. Destroyed units stay as wrecks (needed for BDA and late-join MP) |
| Hit reporting | Per-system callbacks `setOnTargetHit(target: Aircraft, zone, severity)` wired in `PlayerAircraft.setOnTargetHit` (l.367) → `FlightSession` (l.470: HUD, audio, stats, replay, `sendHit`) and `EntityManager.wireAIHitReporting` (l.190) | Aircraft only. Weapon type is `'GUN' \| 'MISSILE'`. Each consumer is hand-wired in FlightSession | One `CombatEvent` union on a `CombatEventBus`. The existing callbacks become thin adapters |
| SAM sites | Inline in `EntityManager.update` (l.683-745): 3D distance only, always targets `'player'`, synthetic launch state | No LOS, no AAA, cannot target wingmen or MP peers, and it lives in the hottest file | New `battlefield/AirDefence.ts`; EntityManager makes one call |
| AI decisions | `ai/AIBrain.ts` `chooseControls` switch; `ai/behaviors/WVREngage.ts` stateless threshold controller (ignores `_dt`) with constant-velocity lead; `EntityManager.handleAIFireRequest` | No memory or commitment, no skill concept anywhere (`grep difficulty` finds nothing) | New `ai/AISkill.ts` (tier profiles) and `ai/behaviors/wvr/` (state machine). Skill stored on `AIAircraft` |
| Aiming symbology | `weapons/GunSight.ts` + `physics/Ballistics.ts solveGunLead` (shared with rounds), `ui/HUDElements/TargetingComputer.ts`, drawn by **two** HUDs: `ui/HUD.ts` (2187 lines, overlay) and `cockpit/GlassHUD.ts` (combiner) | Every cue has to be added twice | One pure `weapons/AimingPicture.ts` computed once per tick, drawn by a new `HUDElements/*` file that both HUDs call |
| Launch refusal | `PlayerAircraft.weaponInhibitRemainSec = 1.6` (no reason), `AudioManager` plays `LAUNCH_REFUSED` when the timer rises | Player is not told why | `LaunchRefusal` reason enum returned by the release functions |
| A/G weapon release | `PlayerAircraft.fireMissile` (l.385-482): bomb branch, AGM "closest ground target in 30° cone, 12 km" branch, A/A branch, all in one method | AGM ignores the targeting pod lock and laser spots. No CCIP, ripple or release state machine | New `weapons/AirToGroundRelease.ts` (Track 2). The A/A branch stays in PlayerAircraft (Track 1) |
| Targeting pod | `avionics/TargetingPod.ts`: locks ground entities only (`lockEntity`, `designatedNED`) | Cannot lock a point or a laser spot | Add `lockPoint(ned)` and `lockMark(markId)` |
| Pod and Maverick video | `scene/PodCamera.ts` exists (render-to-texture) | Maverick seeker view would be a second copy | Reuse PodCamera with a seeker-FOV parameter |
| Aircraft roster | `data/aircraft/catalog.ts AIRCRAFT_ROSTER`, plus **id-keyed tables in 10 non-test files**: `turnPerformance.ts`, `afterburnerProfiles.ts`, `identity.ts`, `audio/AircraftAudio.ts`, `cockpit/CockpitController.ts`, `scene/PlaceholderMeshes.ts` (two tables), `aircraftmodels/core/CockpitSimAdapter.ts`, `debug/modelViewer.ts`, `shared/network/validation.ts aircraftIds`, plus 13 roster-iterating tests | Adding `a10` means editing all of these. Forgetting one breaks CI or silently rejects MP joins (P-5, P-6) | `src/shared/registry/ids.ts` is the id source of truth, and a roster-completeness test fails when any table is missing an id |
| Briefing / radio text | `ScenarioDescriptor.briefing: string`, `MissionPhase.message`, `HUD.notifyPhase` banner, `HUD.showCaption` (3 s, max 3 lines) | No structured brief, no timed line-by-line comms, no voice clips | New `mission/cas/*` model, `HUDElements/CommsPanel.ts`, `audio/RadioVoice.ts` |
| Wire protocol | `shared/network/MultiplayerTypes.ts` (`PROTOCOL_VERSION = 2`, `HitEvent.weapon: 'GUN'\|'MISSILE'`, `NetAIEntity`), `validation.ts`, `GameServer.ts` (hit routing l.647-690, `msgRateLimit` 150/s) | No ground entities on the wire. `aircraftIds` is hard-coded. **`MAX_INBOUND_DAMAGE_SEVERITY = 1.0` but missile severity reaches 1.15**, so the server drops the most lethal missile hits in PvP as malformed (`isWellFormedHit`, validation.ts l.104; the client's `sendHit` does not clamp) | Track 2's MP phase owns all of it. Track 1 clamps severity before sending, a renderer-only change |

---

## Recommended Project Structure (new files only)

```
src/
├── shared/
│   └── registry/
│       └── ids.ts                 # AIRCRAFT_IDS, GROUND_TARGET_IDS, WEAPON_IDS (as const). Pure.
├── renderer/
│   ├── combat/                    # NEW neutral territory, landed by the seam phase
│   │   ├── Hittable.ts            # interface + adapters hittableFromAircraft / hittableFromGround
│   │   ├── HitVolume.ts           # sphere | capsule[] | OBB in body frame; defaults per class
│   │   ├── HitResolver.ts         # sweepSegmentVsHittable (relative frame), proximityFuse, blast()
│   │   ├── DamageTable.ts         # reads data/weapons/damageTable.ts → severity / hp damage
│   │   ├── CombatEvents.ts        # CombatEvent union + LaunchRefusal enum
│   │   ├── CombatEventBus.ts      # tiny sync emitter, per session, with per-key throttle helper
│   │   └── rng.ts                 # seedable RNG seam (P-3); weapons/AI/AAA use it
│   ├── data/
│   │   ├── aircraft/a10.ts        # Track 2
│   │   ├── aircraft/envelopes.ts  # per-aircraft envelope descriptors (seam), absorbs turnPerformance
│   │   ├── hardpoints/a10_hardpoints.ts
│   │   ├── weapons/{gau8,bombs,agm65e,agm65d}.ts
│   │   ├── weapons/damageTable.ts # hits-to-kill targets per weaponClass × targetClass (Track 1 owns)
│   │   └── groundTargets/catalog.ts  # + ZSU-23-4, SA-8/SA-15-class, trucks, armour class field
│   ├── ai/
│   │   ├── AISkill.ts             # Track 1: tier → perception/decision profile (never physics)
│   │   └── behaviors/wvr/WVRStateMachine.ts  # Track 1: committed states with dwell + hysteresis
│   ├── weapons/
│   │   ├── RoundRenderer.ts       # InstancedMesh ring buffer, sparse tracers (driven by GAU-8)
│   │   ├── AimingPicture.ts       # Track 1: gun lead/funnel/LAR once per tick (both HUDs read it)
│   │   ├── CcipSolver.ts          # Track 2: predictImpact() shared with BombSystem
│   │   ├── AirToGroundRelease.ts  # Track 2: AGM/bomb release, pod/laser designation, ripple
│   │   └── AGMGuidance.ts         # Track 2: extracted AGM branch + laser/IIR seeker variants
│   ├── battlefield/               # Track 2
│   │   ├── AirDefence.ts          # SAM + AAA engagement (LOS cache, envelopes, staggered updates)
│   │   ├── Marks.ts               # MarkEntity: SMOKE | WP | LASER | IR | COORD
│   │   └── groundIds.ts           # deterministic ground entity ids (scenario + index), for MP
│   ├── mission/cas/               # Track 2
│   │   ├── NineLine.ts            # data model + deriveNineLine(tasking, terrain) (pure, NED)
│   │   ├── nineLineFormat.ts      # brief → BriefLine[] {n, text, clipKeys[]} (pure)
│   │   ├── phrasebook.ts          # clip token list (input to the TTS build script)
│   │   ├── AttackAssessor.ts      # CombatEvents + release snapshot + brief → verdicts (pure)
│   │   ├── JtacDirector.ts        # state machine, cooldown/dedupe, BDA → CommsSequencer
│   │   ├── CommsSequencer.ts      # sim-time line pacing from clip manifest durations
│   │   └── casScenarios.ts        # new scenarios, appended to scenarios list in one line
│   ├── ui/HUDElements/
│   │   ├── HitMarker.ts  GunFunnel.ts  LaunchReason.ts          # Track 1
│   │   └── CcipCue.ts  CommsPanel.ts  SteerpointMarker.ts       # Track 2
│   ├── cockpit/MFDPages/KneeboardPage.ts   # Track 2
│   ├── audio/RadioVoice.ts        # Track 2: clip queue on the existing radioBus
│   └── aircraftmodels/a10/{A10Exterior,A10Cockpit}.ts  # Track 2, on AirframeKit/DetailedCockpit
tools/tts/                         # Track 2: Kokoro build tool (see STACK.md); output committed to
                                   # src/renderer/public/sounds/jtac/*.ogg + manifest.json
```

### Structure Rationale

- **`combat/` is a new folder that neither track owns.** It removes the main reason both tracks would edit `GunSystem`, `MissileSystem`, `BombSystem` and `GroundTarget` together. The seam phase writes it once. After that Track 1 tunes inside it and Track 2 only calls it.
- **`battlefield/` and `mission/cas/` are Track 2 only.** Track 1 never needs to open them, so Track 2 can move freely there.
- **`src/shared/registry/ids.ts`** exists because `src/shared/` cannot import renderer catalogs: they pull in Three-free data but sit outside the `tsconfig.server.json` boundary. The renderer asserts its catalogs against the shared id lists, not the other way round.
- **One new file per HUD cue** keeps `ui/HUD.ts` and `cockpit/GlassHUD.ts` edits to single `draw*` call lines, which merge trivially.

---

## Architectural Patterns

### Pattern 1: Hittable plus HitResolver (one hit path for every weapon and target)

**What:** Every target (aircraft, ground unit, later a mark-able object) is seen by weapons through one interface, and every weapon resolves hits through one pure function in the relative frame (P-2).
**When to use:** Gun rounds, missiles, bombs, AAA rounds, SAMs, from the first seam PR on.
**Trade-offs:** One more indirection in hot loops. Use plain arrays and no closures per round. It means GunSystem and MissileSystem stop taking `Aircraft[]` and `GroundTarget[]` separately.

```typescript
// combat/Hittable.ts
export type TargetClass = 'FIGHTER' | 'ATTACKER' | 'ARMOR' | 'SOFT' | 'SAM' | 'AAA' | 'SHIP' | 'STRUCTURE'
export interface Hittable {
  readonly entityId: string
  readonly kind: 'AIR' | 'GROUND'
  readonly targetClass: TargetClass
  readonly team: Team | null                 // null = hostile to everyone (FFA)
  readonly positionNED: Vec3                 // current tick
  readonly prevPositionNED: Vec3             // previous tick, for the relative sweep
  readonly attitudeQuat: Quat
  readonly volume: HitVolume                 // body frame
  isDestroyed(): boolean
  receiveHit(hit: ResolvedHit): { destroyed: boolean } // → DamageModel.applyHit or GroundTarget hp
}
// combat/HitResolver.ts (pure, no three)
export function sweepRound(p0: Vec3, p1: Vec3, t: Hittable): HitContact | null // relative frame
export function proximityFuse(m0: Vec3, m1: Vec3, t: Hittable, gateM: number): FuseResult
export function blast(centre: Vec3, store: BlastSpec, targets: readonly Hittable[]): ResolvedHit[]
```

`EntityManager` builds the `Hittable[]` once per tick (`getHittables(forShooterTeam)`), so the gun, missile and bomb systems all get the same list. Adapters wrap `Aircraft` and `GroundTarget` without changing their class shape in the seam PR. `prevPositionNED` is cached by the adapter at the start of the tick.

### Pattern 2: One CombatEvent, many consumers (event bus instead of hand-wired callbacks)

**What:** Weapon systems still report through their owner's callback, but the payload becomes one typed `CombatEvent`. The owner forwards it to a per-session `CombatEventBus`. Every consumer subscribes once.
**When to use:** HUD hit/kill feedback, audio, `SortieStats`, `Replay`, `MissionTracker` ground and air kill credit, `JtacDirector`, multiplayer send, kill feed.
**Trade-offs:** Synchronous, in-tick delivery keeps determinism and tests simple. Consumers must be cheap. Throttling for 65 rounds/s happens in the consumer (P-27), not the emitter, so JTAC still sees every hit.

```typescript
// combat/CombatEvents.ts
export type WeaponClass = 'GUN' | 'MISSILE' | 'BOMB' | 'ROCKET' | 'AAA' | 'SAM'
export type CombatEvent =
  | { kind: 'RELEASE'; t: number; shooterId: string; weaponId: string; weaponClass: WeaponClass
      ; shooterState: ReleaseSnapshot /* pos, vel, heading, altMSL, AGL, dive angle */ }
  | { kind: 'HIT'; t: number; shooterId: string; targetId: string; targetKind: 'AIR' | 'GROUND'
      ; weaponId: string; weaponClass: WeaponClass; zone?: DamageZone; damage: number; impactNED: Vec3 }
  | { kind: 'IMPACT'; t: number; shooterId: string; weaponId: string; impactNED: Vec3 } // miss on ground
  | { kind: 'DESTROYED'; t: number; targetId: string; targetKind: 'AIR' | 'GROUND'; killerId: string | null }
  | { kind: 'LAUNCH_REFUSED'; t: number; shooterId: string; reason: LaunchRefusal }
```

Owner: `FlightSession` constructs the bus and passes it to `EntityManager` and `PlayerAircraft` (via a setter, so constructors do not change). `DESTROYED` is emitted at one point, the place where an entity first becomes destroyed (`EntityManager` for AI and ground, the player-down path for the player), using `lastHitBy` for `killerId`. That removes the "every ground kill is the player's" bug.

### Pattern 3: Per-aircraft envelope descriptor (data, not test constants)

**What:** Move `PUBLISHED_VMAX_HIGH`, the hard-coded transonic dash band, the 550 kt G-placard test speed and `turnPerformance.ts` into `data/aircraft/envelopes.ts`, keyed by id with an aircraft class. `PerformanceEnvelope.test.ts` and `TurnRateRegression.test.ts` iterate the roster and read the descriptor (P-6, P-7).
**When to use:** Before `a10` enters `AIRCRAFT_ROSTER`. Track 1 AI also reads it, to scale controller gains to available G and roll rate (P-14).
**Trade-offs:** One small refactor of two tests. It keeps the guard meaningful for a Mach 0.56 straight-wing attacker instead of skipping it.

```typescript
export interface EnvelopeDescriptor {
  class: 'FIGHTER' | 'ATTACKER'
  vmaxMachAt11km?: number                  // omitted → test asserts service-ceiling behaviour instead
  seaLevelDashMach: { min: number; max: number }
  supercruise: boolean
  afterburner: boolean
  gPlacardCheckKts: number                 // fraction of Vne, not a global 550
  sustainedTurn: { kts: number; altM: number; minDegS: number; maxDegS: number }
}
export const ENVELOPES: Record<AircraftId, EnvelopeDescriptor>  // AircraftId from shared/registry/ids
```

### Pattern 4: One brief, three renderers (9-line)

**What:** One `NineLineBrief` value, derived by a pure function from scenario tasking and terrain, is rendered as a kneeboard page, as comms text paced line by line, and as voice clips. Text and voice both come from `nineLineFormat` → `BriefLine{ n, text, clipKeys[] }` (P-12).
**When to use:** Every CAS scenario. Restrictions in the brief are machine-checkable predicates, not prose.

```typescript
export interface CasTasking {               // authored in casScenarios.ts (ScenarioDescriptor.cas?)
  ipName: string; ipNED: Vec3
  assignedTargetIds: string[]               // deterministic ground ids (battlefield/groundIds)
  mark: { type: 'SMOKE' | 'WP' | 'LASER' | 'IR' | 'NONE'; laserCode?: number }
  friendlies: { ned: Vec3; description: string }
  egress: { headingMagDeg: number; toName: string }
  restrictions: AttackRestriction[]
}
export type AttackRestriction =
  | { kind: 'FINAL_ATTACK_HEADING'; fromMagDeg: number; toMagDeg: number; hysteresisDeg: number }
  | { kind: 'MIN_RELEASE_ALT_FT' | 'MAX_RELEASE_ALT_FT'; feet: number }
  | { kind: 'WEAPONS'; allowedClasses: WeaponClass[]; allowedIds?: string[] }
  | { kind: 'EGRESS'; headingMagDeg: number; toleranceDeg: number }
export interface NineLineBrief {            // output of deriveNineLine(tasking, terrain, magVar)
  line1Ip: string; line2HeadingMagDeg: number; line3DistanceNm: number; line4ElevationFtMsl: number
  line5Description: string; line6Location: { grid: string; ned: Vec3 }; line7Mark: string
  line8Friendlies: { bearingMagDeg: number; distanceM: number; text: string }; line9Egress: string
  remarks: string[]; restrictions: AttackRestriction[]; assignedTargetIds: string[]
}
```

`deriveNineLine` stays in NED and gets a non-symmetric compass test (P-10). `AttackAssessor` evaluates the same `AttackRestriction` objects against `RELEASE` and `HIT` events, so the card and the rule check cannot drift.

### Pattern 5: Session systems registered, not inlined

**What:** Each new per-tick system (AirDefence, Marks, JtacDirector, CommsSequencer, RoundRenderer sync) is a class with `tick(dt)`, optional `render()`, and `dispose()`. FlightSession constructs it and calls it at a documented point in `tick()` (`FlightSession.ts` l.898-995).
**When to use:** Anything Track 2 adds to the sortie. It honours the codebase anti-pattern "growing FlightSession as a catch-all".
**Trade-offs:** No generic plugin registry is needed. Explicit calls in a commented, ordered block are enough and easier to read. The seam PR adds the comment block that fixes the order, plus a tick-order test (P-18).

Tick order to document (current order kept, new slots marked):
1. input, switches, wingman commands → 2. `stepExplosionPool` (the only place it is stepped) → 3. `player.update` (weapons fire; rounds resolve against hittables snapshotted at tick start) → 4. `syncMultiplayer` → 5. `entityManager.update` (AI, **[new] AirDefence**, ground) → 6. **[new] Marks.tick** → 7. AWACS/RWR/CMDS → 8. **[new] JtacDirector.tick, CommsSequencer.tick** (consume this tick's CombatEvents) → 9. audio → 10. mission tracker/end.

---

## Data Flow

### Hit and damage flow (both tracks)

```
Trigger (PlayerAircraft / AIAircraft / AirDefence)
   ↓ fire()                                       emits RELEASE
GunSystem / MissileSystem / BombSystem  ── integrate projectile (Ballistics.stepProjectile / missile / bomb)
   ↓ segment p0→p1 each tick
combat/HitResolver.sweepRound | proximityFuse | blast   ◄── EntityManager.getHittables() (snapshot)
   ↓ HitContact {targetId, zone, impactNED, quality}
combat/DamageTable (weaponId × targetClass × zone → severity | hp)
   ↓ Hittable.receiveHit
DamageModel.applyHit (air)  |  GroundTarget hp + armour (ground)
   ↓                                              emits HIT, then DESTROYED (once)
CombatEventBus ──► HUD HitMarker/KillFeed (throttled) ──► AudioManager (throttled)
              ──► SortieStats, Replay, MissionTracker (kill credit by killerId)
              ──► JtacDirector (wrong target / restriction / ordnance / BDA)
              ──► NetSync (MP: aggregate per burst → wire; Track 2 MP phase)
```

Direction rule: weapons → combat → entities → bus → consumers. Consumers never call back into weapons. `combat/` imports neither `ui/` nor `audio/` nor `three`.

### Briefing and JTAC flow (Track 2)

```
casScenarios.ts (CasTasking) ──► ScenarioSpawner (ground units with deterministic ids + roles)
        │
        ▼ at session start
deriveNineLine(tasking, getTerrainHeightAtNED, magVar) ──► NineLineBrief
        │                         │                               │
        ▼                         ▼                               ▼
KneeboardPage (MFD + overlay)  nineLineFormat → BriefLine[] ──► CommsSequencer (sim time; advances on
  (textContent, no innerHTML)                                   clip end from manifest.json durations)
                                                                 ├─► HUD CommsPanel (line by line)
                                                                 └─► RadioVoice (clip queue, radioBus,
                                                                      paused with the sim)
CombatEventBus (RELEASE/HIT/IMPACT/DESTROYED, local player only)
        ▼
AttackAssessor(brief, events) → verdicts {WRONG_TARGET | RESTRICTION_<kind> | WRONG_ORDNANCE | BDA}
        ▼
JtacDirector (per-category cooldown, dedupe key, wait for DESTROYED before BDA) ──► CommsSequencer
```

### Marks and designation flow (Track 2)

```
JtacDirector (scenario start / on request) ──► battlefield/Marks.spawn({kind, positionNED, laserCode})
Marks ──► scene effects (smoke/WP built-in materials; log-depth safe, P-20)
Marks ──► TargetingPod.lockMark(id) / lockPoint(ned)  ──► designatedNED
Marks ──► AGMGuidance (AGM-65E laser seeker accepts LASER marks matching its code; AGM-65D needs an
          IR-contrast ground entity) ──► MissileSystem AGM branch resolves aim point via lookup
Marks (COORD) ──► steerpoint (autopilot navTarget / HUD SteerpointMarker)
```

### Multiplayer flow for the new content (Track 2 MP phase)

```
Host (FlightSession.isSessionHost) simulates ground units + AirDefence, as it already does AI
   ├─ ground units spawned on every client from MatchConfig.scenarioId with deterministic ids
   │    (today GroundTarget ids come from a module counter `ground_${++_gtCounter}`: NOT stable)
   ├─ client gun/missile/bomb hit on ground → 'ground-hit' {sourceId, targetId, weaponId, count}
   │    (aggregated per burst/tick window, P-5) → server (range/team/rate check) → host applies
   ├─ host → 'ground-state' (low rate: id, hpFrac, destroyed) → server → all; included in welcome
   │    for late join
   └─ SAM/AAA vs remote players → existing AI-hit path (sourceId = ground id known to server)
Server: validation.ts uses shared/registry/ids.ts; PROTOCOL_VERSION 2 → 3 in this phase only.
```

### State Management

No global store is added. Session state stays on `FlightSession`, `EntityManager` and the new session systems. The only new cross-cutting runtime object is the `CombatEventBus`, created and disposed with the session. Persistent additions are `Settings.aiSkill` and aiming-aid toggles (Track 1, validated on load, P-23).

---

## Feature-by-feature integration map

| # | Feature | Track | Existing owner (edit) | New modules | Talks to | Depends on |
|---|---|---|---|---|---|---|
| F1 | Shared hit registration | 1 (seam builds contracts) | `GunSystem.update`, `MissileSystem.update` fuse + ground branches, `Warhead.ts`, `EntityManager` (provide hittables) | `combat/Hittable`, `HitVolume`, `HitResolver`, `rng` | Entities via adapters; bus | Seam S3 |
| F2 | Damage tuning | 1 | `DamageModel.ts` constants, missile severity, gun `0.22`; client severity clamp before `sendHit` (FlightSession l.491) | `data/weapons/damageTable.ts`, `combat/DamageTable` | DamageModel, GroundTarget | F1 |
| F3 | WVR AI state machine | 1 | `ai/behaviors/WVREngage.ts` (replace body), `BVREngage.ts` (handoff), `AIBrain.ts` (overlay hysteresis), `AIAircraft.ts` (memory fields) | `ai/behaviors/wvr/WVRStateMachine.ts` | `Ballistics.solveGunLead` for AI aim; envelope descriptor for gains | Seam S2 (descriptor), S3 (rng) |
| F4 | Difficulty tiers | 1 | `EntityManager.spawnEnemy` (+skill), `types/mission.ts` (`ScenarioEnemySpawn.skill?`), `FlightOptions` (+`aiSkill`), `Settings.ts`, `LoadoutScreen`/`MissionSelectScreen` selector | `ai/AISkill.ts` | Behaviours read `self.skill`; **no wire change** (host-only AI) | F3 |
| F5 | Aiming cues | 1 | `ui/HUD.ts` + `cockpit/GlassHUD.ts` (one draw line each), `GunSight.ts`, `CameraManager` padlock | `weapons/AimingPicture.ts`, `HUDElements/GunFunnel.ts`, `LaunchReason.ts` | Ballistics, Radar track | Seam S5 (fireMissile split for reasons) |
| F6 | Hit/kill feedback | 1 | `HUD.notifyHitDealt/notifyKill`, `AudioManager.play` events, `ExplosionEffect` timing/pool | `HUDElements/HitMarker.ts`; bus subscribers in FlightSession | Bus | F1 events |
| F7 | A-10 airframe + cockpit | 2 | `catalog.ts`, every id-keyed table (list above), `types/aircraft.ts` (`sensors?`, `fbw?`, `hitVolume?`, engine class) | `data/aircraft/a10.ts`, `a10_hardpoints.ts`, `aircraftmodels/a10/*`, envelope entry | AirframeKit/DetailedCockpit, PlaceholderMeshes registry, CockpitController registry | Seam S1 (ids), S2 (descriptor) |
| F8 | A-10 weapons | 2 | `GunSystem` (GAU-8 only via data + RoundRenderer hook + recoil), `BombSystem` (owns), `MissileSystem` AGM branch, `PlayerAircraft` A/G release (extracted), `TargetingPod` | `gau8.ts`, `bombs.ts`, `agm65*.ts`, `RoundRenderer`, `CcipSolver`, `AirToGroundRelease`, `AGMGuidance`, `HUDElements/CcipCue.ts` | HitResolver, Marks, PodCamera | **Track 1 F1 merged** |
| F9 | Static ground units + air defence | 2 | `types/groundTarget.ts` (armour class, AAA fields, role), `data/groundTargets/catalog.ts`, `GroundTarget.ts` (wreck instead of despawn), `scene/GroundTargetModels.ts`, `EntityManager` (one AirDefence call) | `battlefield/AirDefence.ts`, `battlefield/groundIds.ts` | HitResolver (AAA rounds), `samMissiles` shared system, RWR | Seam S3, S5 (SAM extraction) |
| F10 | CAS scenarios | 2 | `scenarios.ts` (one append line), `ScenarioSpawner.ts` (roles, ids), `MissionTracker.ts` (assigned-target objectives), `types/mission.ts` (`cas?`) | `mission/cas/casScenarios.ts` | NineLine, ground ids | F9 |
| F11 | 9-line brief, three renderers | 2 | `MFDRenderer.ts` (add KNEEBOARD page), `HUD.ts` (one draw line), `AudioManager` (expose radio bus/ctx) | `NineLine`, `nineLineFormat`, `phrasebook`, `CommsSequencer`, `KneeboardPage`, `CommsPanel`, `RadioVoice`, `tools/tts/` | Terrain height, clip manifest | Seam S6 (types); data model can start immediately |
| F12 | Rule checks + callouts + BDA | 2 | none (new modules subscribe to bus) | `AttackAssessor`, `JtacDirector` | Bus, brief | F1 events (from seam), F11 |
| F13 | Target marks | 2 | `TargetingPod.ts` (`lockPoint`/`lockMark`), AGM branch | `battlefield/Marks.ts`, effects | Pod, AGM, autopilot nav | F8 |
| F14 | A-10 + ground units in MP | 2 | `MultiplayerTypes.ts`, `validation.ts`, `serialization.ts`, `GameServer.ts`, `MultiplayerClient.ts`, `FlightSession.syncSessionEvents/publishAI` | message types `ground-hit`, `ground-state`; server ground registry | Host simulation | Everything above; owns the protocol bump |

---

## Shared-file conflict map (Track 1 vs Track 2)

Legend: **Owner** = the only track allowed to make non-trivial edits in that window. "Seam" = landed once, serially, before the tracks split.

| File | Track 1 needs | Track 2 needs | Collision risk | Rule |
|---|---|---|---|---|
| `weapons/GunSystem.ts` | Relative sweep via HitResolver, shooterId, damage table, AI/AAA attribution | GAU-8 (data), ground targets, 65 rps rendering, recoil | **HIGH** | Seam changes the signature (`update(dt, hittables)`, shooterId in constructor). **T1 owns** until F1 merges. T2 writes `RoundRenderer.ts` separately and plugs it in after F1 with a single line |
| `weapons/MissileSystem.ts` (691 lines) | Fuse for coast/unguided, ground fuse via HitResolver, events | AGM variants, laser spot, SAM targeting any hostile | **HIGH** | Seam extracts the AGM guidance branch (~l.299-314) into `AGMGuidance.ts` and the ground-hit block into a HitResolver call. **T1 owns MissileSystem.ts. T2 owns AGMGuidance.ts** |
| `weapons/BombSystem.ts` | Only migration to HitResolver/events | CCIP, swept ground fuse, blast vs armour, specs move | MED | **T2 owns.** Seam moves `BOMB_SPECS` to `data/weapons/bombs.ts` and adds the event callback. T1 does not touch it |
| `weapons/Warhead.ts` | Generalise fuse, remove `Math.random` zone | reads only | LOW | T1 owns |
| `systems/DamageModel.ts` | Severity/kill tuning | A-10 survivability (armour/redundancy) | MED | T1 owns. T2 supplies per-spec resilience as **data** (`AircraftSpec.damageResilience?`, added by seam as an optional type) and T1's tuning reads it |
| `types/damage.ts` | Maybe zone changes | none | LOW | T1 owns |
| `entities/Aircraft.ts` (1169 lines) | `applyIncomingHit` emits HIT; hit volume | Recoil force hook, capability flags | LOW-MED | Seam adds the Hittable adapter outside the class. T2's recoil goes in GunSystem → `externalForceBody` (one field) |
| `entities/PlayerAircraft.ts` | A/A launch reasons, lock aids | A/G release, pod/marks, CCIP release | **HIGH** (same method `fireMissile`) | Seam splits `fireMissile` into `releaseAirToGround()`, delegating to `weapons/AirToGroundRelease.ts` (T2), and `launchAirToAir()` (T1). Both return `LaunchRefusal \| null` |
| `entities/EntityManager.ts` (987 lines) | `spawnEnemy(skill)`, AI hit reporting → bus, `getHittables` | AirDefence extraction, wrecks instead of despawn, ground ids, ground kill credit | **HIGH** | Seam extracts the SAM loop (l.683-745) to `battlefield/AirDefence.ts` and adds `getHittables()` plus bus wiring. After that: T1 touches only the AI loop and spawn. T2 touches only ground methods (`spawnGroundTarget`, `despawnGround`) |
| `entities/GroundTarget.ts`, `types/groundTarget.ts`, `data/groundTargets/catalog.ts` | none (adapter lives in `combat/`) | Everything | LOW | T2 owns |
| `ai/**` | Everything | A-10 as AI in A2A (gains from descriptor) | LOW | T1 owns. T2 only adds a descriptor entry |
| `FlightSession.ts` (2109 lines) | Bus subscribers (feedback), `FlightOptions.aiSkill`, aiming picture | Session systems (AirDefence call is in EntityManager; Marks, JtacDirector, CommsSequencer, kneeboard key), MP ground sync | **HIGH** | Seam adds: bus construction, a `// ── session systems (ordered) ──` block, a `subscribeFeedback(bus)` helper moved to `ui/combatFeedback.ts` (T1 edits there, not in FlightSession). T2 adds lines only inside the ordered block and the MP section |
| `ui/HUD.ts` (2187 lines) | Hit marker, kill, launch reason, funnel | CCIP, comms panel, steerpoint, A-10 tape ranges | **HIGH** | Every new cue is a new `HUDElements/*.ts` file. HUD.ts gets **one line per cue**. Seam adds a HUD state slot `combat?: AimingPicture` and `comms?: CommsView` so neither track changes `update()`'s signature |
| `cockpit/GlassHUD.ts` | Same cues | Same cues | MED | Same rule as HUD.ts |
| `cockpit/MFDRenderer.ts` | none | KNEEBOARD page, A-10 page set | LOW | T2 owns |
| `audio/AudioManager.ts` (1288 lines) | New `AudioEvent`s, throttles | GAU-8 loop, AAA, radio bus access | MED | Union additions are append-only. T2 writes `audio/RadioVoice.ts` and adds only a `getRadioBus()` accessor |
| `data/aircraft/catalog.ts` | none | add A10 | LOW | T2 owns |
| `data/aircraft/turnPerformance.ts`, `PerformanceEnvelope.test.ts`, `TurnRateRegression.test.ts` | reads (AI gains) | add A-10 | MED | Seam S2 moves them to `envelopes.ts`. After that, T2 appends one entry |
| `types/aircraft.ts` | none | `sensors?`, `fbw?`, engine class, `hitVolume?`, `damageResilience?` | LOW | Seam adds the optional fields. T2 fills them |
| `types/mission.ts` | `skill?` on spawns | `cas?`, ground `role?` | LOW (additive) | Seam adds all optional fields at once |
| `mission/scenarios.ts` (751 lines) | maybe a 1v1 guns scenario | CAS scenarios | MED | T2 puts its scenarios in `casScenarios.ts` (one append line). T1 adds `skill` defaults only |
| `mission/ScenarioSpawner.ts`, `MissionTracker.ts` | pass skill | roles, ids, CAS objectives | MED | Different functions. T1 changes `spawnEnemies`, T2 changes `spawnGroundTargets` |
| `persistence/Settings.ts` | `aiSkill`, aid toggles | none | LOW | T1 owns |
| `mission/SortieStats.ts`, `Replay.ts` | subscribe to bus | `BOMB` weapon class | LOW | Seam widens the types to `WeaponClass` |
| `shared/network/MultiplayerTypes.ts`, `validation.ts`, `serialization.ts`, `server/GameServer.ts`, `network/MultiplayerClient.ts` | **nothing** (severity clamp goes in the renderer) | Everything for MP | MED (only if T1 strays) | **T2 MP phase owns all wire files and the only `PROTOCOL_VERSION` bump (→3).** Seam S1 swaps `aircraftIds` for the shared registry, which is behaviour-neutral |
| `scripts/generate-sounds.cjs`, `public/sounds/` | maybe hit/kill sounds | GAU-8, JTAC clips under `sounds/jtac/` | LOW | Separate subfolders. T2's TTS goes in `tools/tts/`, not this script |

**Net effect:** after the seam phase, the only genuinely shared hot spots are append-only lines (AudioEvent union, HUD draw calls, the FlightSession ordered block). The one hard dependency between tracks is **T2's weapons phase waits for T1's hit-registration phase** (GunSystem/MissileSystem).

---

## Seams to land first (serial "Phase 0 / Seams", one session, behaviour-neutral)

Order inside the phase matters because later items build on earlier ones. Each item ends green (`npm run typecheck` + touched tests; full `npm run ci` at the end, P-17).

| # | Seam | Files | Why first |
|---|---|---|---|
| S0 | Green CI baseline (P-17), reproduction tests for the hit bugs that still exist (P-1) | as found | Two tracks must not interleave failures on a red gate |
| S1 | `src/shared/registry/ids.ts` (aircraft, ground target, weapon ids). `validation.ts` uses it. A `rosterCompleteness.test.ts` asserts that `AIRCRAFT_ROSTER` and every id-keyed table (turnPerformance/envelopes, afterburnerProfiles, identity, AircraftAudio, CockpitController, PlaceholderMeshes ×2, CockpitSimAdapter, modelViewer) cover `AIRCRAFT_IDS` | shared, validation, new test | Turns "forgot a table" (FA-18E precedent, `a10` silently rejected by the server) into a red test with a name |
| S2 | `data/aircraft/envelopes.ts` descriptor. Refactor `PerformanceEnvelope.test.ts` and `TurnRateRegression.test.ts` to read it. `sustainedTurnRateRefDegS` re-exported for compatibility | data, 2 tests | Must exist before `a10` joins the roster. T1 AI gains read it too |
| S3 | `combat/` contracts: `Hittable` + adapters, `HitVolume` defaults (today's 5 m sphere so behaviour is unchanged), `HitResolver` (pure, tested against the existing `checkProximityFuse` cases), `CombatEvents`, `CombatEventBus`, `rng`. Widen `setOnTargetHit` payloads to `CombatEvent`, with old call sites adapted. `BombSystem` gets an event callback | combat/*, Gun/Missile/BombSystem signatures, PlayerAircraft, EntityManager, FlightSession wiring | The shared backbone: F1, F6, F12 and F14 all consume it. Landing the *shape* first lets T2 code against it while T1 changes the *behaviour* |
| S4 | FlightSession ordered session-systems block plus tick-order test. Feedback wiring moved to `ui/combatFeedback.ts`. HUD and GlassHUD state slots (`combat?`, `comms?`) | FlightSession, HUD, GlassHUD | Stops both tracks editing the same 40 lines of `tick()` and the hit callback |
| S5 | Mechanical extractions: EntityManager SAM loop → `battlefield/AirDefence.ts`. `PlayerAircraft.fireMissile` → `launchAirToAir` / `releaseAirToGround` (→ `weapons/AirToGroundRelease.ts`). MissileSystem AGM branch → `weapons/AGMGuidance.ts`. `BOMB_SPECS` → `data/weapons/bombs.ts`. `LaunchRefusal` enum returned instead of the bare inhibit timer (timer kept for the existing HUD/audio) | 4 files out, 4 new | Splits the three HIGH-collision files along the track boundary |
| S6 | Additive optional types: `ScenarioEnemySpawn.skill?`, `ScenarioDescriptor.cas?: CasTasking`, `ScenarioGroundSpawn.role?`, `AircraftSpec.{sensors?, fbw?, engineClass?, hitVolume?, damageResilience?}`, `mission/cas/NineLine.ts` types only | types/* | Every later edit to these shared type files becomes a value, not a shape change |

Estimated size: S1-S6 are each small. The risk is in S3 and S5 because they touch hot files; do them back to back in one session before either track branches.

---

## Suggested build order

```
                 ┌─────────────── Phase 0: Seams S0–S6 (serial, one session) ──────────────┐
                 ▼                                                                          ▼
TRACK 1                                                     TRACK 2
P1 Hit registration + damage (F1, F2)                       P4 A-10 airframe/cockpit/flight data (F7)  ─┐
   GunSystem, MissileSystem, Warhead, DamageModel,             (independent of T1)                      │
   damageTable; severity clamp before sendHit               P5 Ground units + AirDefence (F9)           │ parallel
        │                                                      (uses Hittable from S3)                  │
        ├──────────────► P2 WVR AI state machine + tiers    P7a 9-line model, formatter, phrasebook,    │
        │                   (F3, F4) ai/*, AISkill,              TTS tool, RadioVoice, CommsPanel,      │
        │                   Settings, spawn skill               KneeboardPage (F11)                     ─┘
        │                   (needs P1 only for AI shooterId)        │
        └──────────────► P3 Aiming cues + feedback (F5, F6)         │
                            HUDElements, AimingPicture,              │
                            bus subscribers, explosion timing        │
                                                                    ▼
   ═══ P1 merged ═══════════════════════════════════════► P6 A-10 weapons (F8): GAU-8 + RoundRenderer,
                                                            CCIP + BombSystem, AGM-65 variants
                                                                    ▼
                                                         P7b Marks + JtacDirector + AttackAssessor +
                                                             CAS scenarios (F10, F12, F13)
                                                                    ▼
                                                         P8 Multiplayer: A-10 + ground units (F14),
                                                            PROTOCOL_VERSION 3, server validation
```

**Ordering rationale**
- The seams come first because without them every Track 2 feature edits a file Track 1 is rewriting (conflict map above).
- P1 comes before P3 (feedback reads real HIT/DESTROYED events) and before P6 (GAU-8 and the bombs need the new GunSystem/HitResolver). P2 is mostly independent of P1 and can run alongside P3.
- P4, P5 and P7a do not touch weapon code, so Track 2 has useful work for the whole of Track 1's P1. P7a (data model, formatter, voice pipeline) is pure and testable without the A-10 existing.
- P7b needs marks (laser spot lockable by pod and AGM-65E, so P6) and CAS ground ids (P5).
- P8 goes last because it serialises everything above, and the single protocol bump should cover the A-10, the new weapons, ground units and aggregated hits together (P-5, P-18). If an earlier phase must ship something MP-visible, P8's owner moves the bump earlier. No other session bumps it.
- Track 1 MP compatibility: AI difficulty needs **no wire change** because the host simulates AI and replicates poses (`NetAIEntity`). The only Track 1 multiplayer fix is clamping severity to `MAX_INBOUND_DAMAGE_SEVERITY` before `sendHit`.

**Research flags for phases**
- P1: needs the reproduction matrix first (P-1, P-3). The relative-frame sweep and hit volumes are standard math, so no external research is needed.
- P2: needs design research on BFM state machines and closed-loop test metrics (P-14).
- P4: needs data research (A-10 manual figures, high-bypass thrust lapse, manual-reversion controls; P-7). `FlightModel` may need an "engine class" and "no FBW limiter" path, which is a flight-model change with its own risk.
- P5: needs research on LOS caching cost on `getTerrainHeightAtNED` and AAA ballistics (P-11).
- P6: CCIP self-consistency (P-9) and GAU-8 rendering/allocation (P-8). Sensor view reuse of `PodCamera` is the main rendering risk.
- P7a/b: TTS packaging in the `dist:win` build (P-12) and callout dedupe (P-13).
- P8: ground-entity authority and late-join snapshot design. Rate-limit budget against `msgRateLimit = 150`.

---

## Scaling Considerations

"Scale" here means entities per sortie and fire rate, not users. LAN is ≤ `LAN_MAX_PLAYERS`.

| Load | What breaks first | Architecture response |
|---|---|---|
| 1 shooter, M61 (100 rps today) | fine | none |
| GAU-8 65 rps × 18 s, plus AI guns and 4-8 AAA sites | Per-round `THREE.Mesh` + `scene.add/remove` in `GunSystem.spawnRound`; `nedToThree` allocations; explosion pool of 20 (P-8) | `RoundRenderer` (InstancedMesh, ring buffer, 1-in-N tracers); impact effects throttled per shooter; separate small-impact pool |
| 20-40 ground units + 300 live rounds | `O(rounds × targets)` sweeps | Broad phase in `HitResolver`: range gate per round against per-target bounding radius, skip GROUND hittables for rounds above 3 km AGL. Hittable snapshot built once per tick |
| 10+ air-defence sites | LOS terrain sampling per tick | `AirDefence` staggers sites across ticks and caches LOS per (site, target) at 4-10 Hz |
| MP with ground units | Per-round hit messages vs 150 msg/s limit | Aggregate per burst/tick window. Ground state at low rate |

### Scaling Priorities
1. **First bottleneck:** GAU-8 rendering and allocation (P6). Build `RoundRenderer` before tuning anything else in P6.
2. **Second bottleneck:** hit-test broad phase once the CAS battlefield is populated (P5/P6).

---

## Anti-Patterns

### Anti-Pattern 1: Adding ground-target support by passing a second array into every weapon
**What people do:** `GunSystem.update(dt, enemies, groundTargets)` as `MissileSystem` already does, plus a third bespoke damage formula.
**Why it's wrong:** It is a fourth hit path and a fourth damage scale. It repeats today's split (bomb `damageAtCenter`, missile `lethalRadiusM*4`, gun none) and conflicts with Track 1's rewrite of the same function.
**Do this instead:** One `Hittable[]` from `EntityManager.getHittables()` and `combat/DamageTable`.

### Anti-Pattern 2: Each consumer hooks its own callback in FlightSession
**What people do:** Add a `this.player.setOnBombHit(...)` and a JTAC hook next to the existing `setOnTargetHit` block (FlightSession l.470).
**Why it's wrong:** Both tracks edit the same block. Consumers disagree on what a "hit" is, and bombs and ground hits keep being invisible.
**Do this instead:** Subscribe to the `CombatEventBus`. Track 1's feedback lives in `ui/combatFeedback.ts`, Track 2's in `mission/cas/JtacDirector.ts`.

### Anti-Pattern 3: Authoring the 9-line as text
**What people do:** Write `briefing: "1: IP COLT. 2: 090..."` strings, record voice from the string, and check restrictions with separate constants.
**Why it's wrong:** The three renderers and the rule checks drift apart (P-12, P-13), and compass errors cannot be tested (P-10).
**Do this instead:** Author `CasTasking` (positions, ids, predicates). Derive everything with pure functions.

### Anti-Pattern 4: Difficulty read in physics, or sent on the wire
**What people do:** Scale thrust or G by tier, or add a tier field to `NetAIEntity`.
**Why it's wrong:** It breaks "skill, not physics" (P-15), and a wire change is unnecessary because only the host simulates AI.
**Do this instead:** `AISkill` is read only in `ai/` (perception delay, aim noise via the `rng` seam, G-use fraction, trigger discipline). Add a test that `physics/` and `avionics/FCS.ts` never import `AISkill`.

### Anti-Pattern 5: Unstable entity ids for ground units
**What people do:** Keep `ground_${++_gtCounter}` (GroundTarget.ts) and replicate by id.
**Why it's wrong:** The counter depends on spawn order and on how many sessions ran before. Clients disagree on ids, so MP ground hits and the brief's `assignedTargetIds` point at the wrong unit.
**Do this instead:** Use `battlefield/groundIds.ts`: `gt:<scenarioId>:<phase>:<index>`, passed through the existing optional `entityId` constructor parameter.

### Anti-Pattern 6: Despawning destroyed ground units
**What people do:** Keep `despawnGround` removing the unit on destruction.
**Why it's wrong:** BDA, "wrong target" checks against already-dead targets, mission replay and MP late join all need the wreck and its destroyed state. Credit currently goes to the local player for every destruction.
**Do this instead:** Mark it destroyed, swap to a wreck mesh, emit `DESTROYED` with `killerId`, and exclude it from `getHittables()`.

---

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---|---|---|
| Kokoro TTS (build time, see STACK.md) | `tools/tts/` reads `mission/cas/phrasebook.ts` tokens and writes `public/sounds/jtac/*.ogg` + `manifest.json` (key → duration) | Commit the output. A test asserts every `clipKey` from `nineLineFormat` exists in the manifest. Verify loading from the packaged `dist:win` build via the existing `assets:get-audio-base-urls` path |
| Existing sounds pipeline | `AudioManager.loadSounds` (`SOUND_FILES` map, synthesis fallback) | `RadioVoice` loads its own manifest. Do not add hundreds of keys to `SOUND_FILES` |

### Internal Boundaries

| Boundary | Communication | Notes |
|---|---|---|
| weapons ↔ combat | direct pure calls (HitResolver, DamageTable) | `combat/` has no `three` import, so it is server-safe if authority moves later |
| weapons → owner (PlayerAircraft/AIAircraft/AirDefence) | typed callback with a `CombatEvent` payload | The owner forwards to the bus. Constructors unchanged (setter injection) |
| EntityManager → weapons | `getHittables(shooterTeam)` snapshot per tick | Replaces `getHostiles()` + `getGroundTargets()` pairs |
| bus → consumers | synchronous emit within the tick | Consumers throttle. JTAC gets every event, already filtered to the local player |
| mission/cas → presentation | `CommsSequencer` exposes `CommsView` (current lines) and drives `RadioVoice` | HUD reads `CommsView` from its state slot and never calls mission code |
| Marks ↔ sensors | `Marks.get(id)`, `Marks.visibleLasers(code)` queries | Pod and AGMGuidance query marks. Marks never reach into sensors |
| renderer ↔ shared | `shared/registry/ids.ts` (imported by renderer tests and validation) | Shared never imports renderer |
| host ↔ server ↔ clients (P8) | `ground-hit` (aggregated), `ground-state` (low rate + welcome snapshot), existing AI-hit path for SAM/AAA vs players | Single `PROTOCOL_VERSION` bump owned by P8 |

---

## Sources

- CODE (HIGH, read in this worktree at `f734303`): `src/renderer/weapons/{GunSystem,Warhead,GunRound,BombSystem,MissileSystem,GunSight}.ts`, `src/renderer/entities/{EntityManager,GroundTarget,PlayerAircraft,Aircraft}.ts`, `src/renderer/systems/DamageModel.ts`, `src/renderer/types/{damage,groundTarget,mission,aircraft,weapons}.ts`, `src/renderer/data/{aircraft/catalog,aircraft/turnPerformance,groundTargets/catalog,weapons/groundStores,hardpoints/presets}.ts`, `src/renderer/ai/{AIBrain,AIAircraft}.ts`, `ai/behaviors/{WVREngage,BVREngage}.ts`, `src/renderer/FlightSession.ts` (constructor wiring l.455-505, `tick` l.898-995), `src/renderer/ui/HUD.ts` (notify/caption API), `src/renderer/cockpit/{GlassHUD,MFDRenderer,CockpitController}.ts`, `src/renderer/scene/{PlaceholderMeshes,ExplosionEffect,PodCamera}.ts`, `src/renderer/audio/AudioManager.ts`, `src/renderer/avionics/TargetingPod.ts`, `src/renderer/persistence/Settings.ts`, `src/shared/network/{MultiplayerTypes,validation}.ts`, `src/server/GameServer.ts` (hit routing), `src/renderer/network/MultiplayerClient.ts` (`sendHit`), `src/renderer/physics/PerformanceEnvelope.test.ts`.
- Project docs (HIGH): `.planning/PROJECT.md`, `.planning/codebase/ARCHITECTURE.md`, `STRUCTURE.md`, `.planning/research/PITFALLS.md`, `FEATURES.md` (dependency graph), `STACK.md` (TTS and swept-collision decisions).
- Design recommendations (MEDIUM): seams, event bus, build order and ownership rules are this researcher's synthesis. Standard game-architecture practice (single damage pipeline, event-driven feedback, data-driven tuning) applied to this codebase. Not prototyped.

---
*Architecture research for: FSim milestone, Track 1 (dogfight polish) and Track 2 (A-10, ground attack, JTAC 9-line) code integration*
*Researched: 2026-12-16*
