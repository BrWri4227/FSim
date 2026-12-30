# Co-op Missions Implementation Plan (part 1: the seven regular missions)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A team can fly Strike Package, Long Reach, Iron Hand, Valley Shield, Sea Lane, Base Defense and Barrier CAP together, from start to a shared ending.

**Architecture:** The server owns mission progress as part of `MatchState`, using a small table of legs in `src/shared`. It counts ground kills from its ledger and bandit losses from `ai-death`; pilots report only takeoff, waypoint and landing. Each game follows the server's leg: it spawns that leg's ground units, and the player running the AI spawns its bandits.

**Tech Stack:** TypeScript, Three.js, `ws`, Vitest (node environment).

**Spec:** `docs/superpowers/specs/2026-12-30-coop-missions-design.md`

## Global Constraints

- `src/server` and `src/shared` import nothing from `src/renderer`.
- Solo missions, Head-On BVR, CAP with Wingman, Dogfight, Ground War, Formation Relay and Carrier Qualification behave as before.
- `PROTOCOL_VERSION` stays 3. New wire fields are optional.
- Time limit 45 minutes; Strike Package 15 minutes. Landing window 180 seconds.
- Bandits per air fight: solo number + max(0, pilots − 2), fixed when the leg begins.
- Everyone flies BLUE.
- Mission scenario data is shared and read-only: never edit it at run time.
- Names shared with the unbuilt Phase 13.1 plans: `ScenarioRules.soleSide` and `MatchState.outcome`. Use exactly these.
- Base: `main` at 77d7d8b. The rearm and refuel work is still uncommitted there and edits `FlightSession.ts` and `scenarios.ts`; merge `main` into this branch once it lands.

## Review Focus

1. The player running the AI drops out mid-fight: the next owner gets only the bandits still to be beaten (Task 4).
2. A pilot joins during a later leg: right leg, right place, earlier wrecks standing as wrecks (Tasks 4 and 5).
3. A report arrives late, for an earlier leg or an earlier match: ignored (Tasks 2 and 3).
4. A pilot in the landing window disconnects, returns to the lobby or is shot down: he does not hold up the ending (Task 2).
5. A bandit flies into the ground, or a wingman is lost: the first counts for the team, the second does not (Task 3).

---

### Task 1: Mission table and rules

**Files:**
- Create: `src/shared/combat/coopMissions.ts`
- Modify: `src/shared/combat/groundRules.ts`
- Test: `src/renderer/mission/coopRules.test.ts`

**Interfaces — Produces:**

```ts
export type PersonalKind = 'takeoff' | 'reach_waypoint' | 'land'
export interface CoopObjective {
  id: string
  kind: PersonalKind | 'air' | 'ground'
  /** Ground units to destroy; only for 'ground'. */
  count?: number
}
export interface CoopLeg {
  /** The scenario phase, or null for a mission without phases. */
  id: string | null
  delaySec: number
  /** Solo number of bandits. */
  bandits: number
  objectives: readonly CoopObjective[]
}
export const COOP_MISSIONS: Readonly<Record<string, readonly CoopLeg[]>>
export const LANDING_WINDOW_MS = 180_000
export function banditsFor(leg: CoopLeg, pilots: number): number
```

`ScenarioRules.kind` gains `'MISSION'`; `ScenarioRules` gains `soleSide: Team | null` (null for all others).

- [ ] **Step 1: Write the failing tests** in `coopRules.test.ts`. The existing test keeps its expected ids: filter it to missions whose kind is not `'MISSION'`.

```ts
const MISSIONS = ['strike_package', 'op_long_reach', 'iron_hand', 'valley_shield', 'sea_lane', 'base_defense', 'barrier_cap']

it('gives the seven missions the mission rules', () => {
  expect(Object.keys(COOP_MISSIONS).sort()).toEqual([...MISSIONS].sort())
  for (const id of MISSIONS) {
    expect(scenarioRules(id)).toMatchObject({
      kind: 'MISSION', soleSide: 'BLUE', teamsRequired: false, friendlyGroundHits: true,
      timeLimitSec: id === 'strike_package' ? 900 : 2700,
    })
  }
})

it.each(MISSIONS)('%s: the server table matches the scenario', id => {
  const s = getScenarioById(id)!
  const parts = s.phases ?? [{ ...s, id: null, delaySec: 0 }]
  expect(COOP_MISSIONS[id]).toEqual(parts.map(p => ({
    id: p.id, delaySec: p.delaySec ?? 4, bandits: p.enemies?.length ?? 0,
    objectives: p.objectives.map(toCoopObjective),
  })))
})

it('adds one bandit for each pilot after the second, only to air fights', () => {
  const [fight, quiet] = [{ bandits: 2 }, { bandits: 0 }].map(b => ({ id: null, delaySec: 0, objectives: [], ...b }))
  expect([1, 2, 3, 5].map(n => banditsFor(fight!, n))).toEqual([2, 2, 3, 5])
  expect(banditsFor(quiet!, 5)).toBe(0)
})
```

`toCoopObjective` is a test helper: `destroy_enemies` and `all_enemies_destroyed` → `air`; `destroy_ground` → `ground` with `count: targetCount`; the three personal types keep their name. Omit absent fields.

- [ ] **Step 2:** Run `npx vitest run src/renderer/mission/coopRules.test.ts`. Expected: FAIL, `coopMissions` not found.
- [ ] **Step 3: Implement.** Write the table by hand from `scenarios.ts`, with ids copied exactly. An `air` objective means every bandit of the leg. Strike Package is one leg with id null, delay 0, 1 bandit, `strike_ground` (ground, 2) and `kill_cap` (air).
- [ ] **Step 4:** Run the same command, then `npx vitest run src/shared`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(coop): mission legs and rules shared with the server`

### Task 2: Mission progress as a pure class

**Files:**
- Create: `src/server/CoopMission.ts`, `src/server/CoopMission.test.ts`
- Modify: `src/shared/network/MultiplayerTypes.ts`

**Interfaces — Consumes:** Task 1. **Produces:**

```ts
// MultiplayerTypes.ts
export interface MissionProgress {
  leg: number
  /** Objectives met in every leg so far. */
  done: string[]
  /** This leg's figures. */
  bandits: number
  airKills: number
  groundKills: number
  /** Pilots down on the last leg. */
  landed: string[]
  /** Server time at which the landing window closes. */
  landByMs: number | null
}
// MatchState gains: mission?: MissionProgress; outcome?: 'success' | 'failure'

// CoopMission.ts — each method returns whether progress changed
export class CoopMission {
  constructor(legs: readonly CoopLeg[], pilots: number)
  get progress(): MissionProgress          // a fresh copy
  get complete(): boolean
  banditDown(): boolean
  groundLost(phaseId: string | null): boolean
  objectiveMet(pilotId: string, leg: number, objectiveId: string, nowMs: number): boolean
  tick(nowMs: number, flying: readonly string[], pilots: number): boolean
  timeUp(): 'success' | 'failure'
}
```

Rules the signatures leave open:
- The next leg begins at the first `tick` that is at least its `delaySec` after the current leg's objectives were all met. It resets `bandits`, `airKills` and `groundKills`.
- Without a `land` objective in the last leg, `complete` is true once its objectives are met.
- With one, the first landing meets the objective, records the pilot and sets `landByMs = nowMs + LANDING_WINDOW_MS`. `complete` is decided in `tick`: all objectives met, and either every id in `flying` is in `landed` or `nowMs >= landByMs`.
- `timeUp()` is `'success'` if the last leg's objectives are all met, else `'failure'`.
- `groundLost` counts only when `phaseId` is the current leg's id. Any unit of the leg counts, as in solo.

- [ ] **Step 1: Write the failing tests**, using `COOP_MISSIONS` directly:

| Test | Assertions |
| --- | --- |
| `walks Iron Hand from push to egress` | after `ih_push`, `tick` at +1999 ms keeps leg 0 and at +2000 ms gives leg 1; two `groundLost('sead')` meet `ih_sams` |
| `an air fight needs every bandit, the extra ones too` | Sea Lane `sweep` with 4 pilots: `bandits` 4; `sl_screen` met on the fourth `banditDown()`, not the third |
| `ignores reports for another leg or an unknown objective` | wrong leg, unknown id, and an `air` objective id all return false and leave `progress` equal |
| `ignores kills outside their leg` | `banditDown()` on a leg with 0 bandits and `groundLost('strike')` during `sead` return false |
| `gives the others three minutes to land` | Base Defense last leg, flying `['a','b']`: `a` lands at 0, not complete at 179 999, complete at 180 000 |
| `ends early once everyone flying is down` | same, `b` lands at 10 000: complete at the next `tick` |
| `a pilot who has left does not hold up the ending` | same, `tick(10_000, ['a'], 1)`: complete |
| `a landing without the rest of the leg does not finish it` | `bd_land` without `bd_rtb`: not complete at 180 000; complete at the first `tick` after `bd_rtb` |
| `counts running out of time while landing as success` | `timeUp()` is `'success'` after the first landing with `bd_rtb` met, `'failure'` before |

- [ ] **Step 2:** Run `npx vitest run src/server/CoopMission.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the class. No timers and no `Date.now()` inside.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(coop): judge a mission's progress in one place`

### Task 3: Server and client messages

**Files:**
- Modify: `src/server/GameServer.ts`, `src/server/GroundLedger.ts` (keep `phaseId` in `LedgerUnit`), `src/shared/network/MultiplayerTypes.ts`, `src/shared/network/validation.ts`, `src/renderer/network/MultiplayerClient.ts`
- Test: `src/server/GameServer.test.ts`, `src/shared/network/validation.test.ts`

**Interfaces — Consumes:** `CoopMission`. **Produces:**

```ts
// ClientMessage gains
{ type: 'objective-met'; startedAtMs: number; leg: number; objectiveId: string }
// validation.ts
export function isValidObjectiveMet(msg: Record<string, unknown>): boolean
// MultiplayerClient
sendObjectiveMet(leg: number, objectiveId: string): void   // stamps startedAtMs from the match state
```

Wiring:
- `startMatch`: for kind `'MISSION'` create the `CoopMission` with the number of joined pilots and set `match.mission`. Drop it in `returnToLobbyPhase`.
- `combat-batch`: a destroyed unit calls `groundLost(unit.phaseId)`.
- `ai-death`: calls `banditDown()` when `lostBy !== teamOf(peer)`.
- A 200 ms interval calls `tick` while LIVE. `flying` is every peer with a state that is not ejected. Clear it on close, as `relayTimer` is.
- After any change: copy `progress` into `match.mission` and broadcast. When `complete`, end with outcome `'success'`.
- `endMatch(winner, winnerId, outcome?)`: success → winner BLUE; failure → winner null. The time-limit timer uses `timeUp()` for missions.
- `teamOf` stays as is. On `join` and `profile-update` stamp `soleSide` on the profile when the rules have one. On `set-match-config` for such a mission, stamp every joined profile and broadcast `peer-profile-update` for each, to everyone including its owner. A saved seat's team must not override it.

- [ ] **Step 1: Write the failing tests** in `GameServer.test.ts`, following its existing co-op scoring tests:

| Test | Assertions |
| --- | --- |
| `a mission starts on its first leg and a late joiner is told where it is` | `match-state.match.mission.leg` 0; after two SAM kills in Iron Hand a new `welcome` carries leg ≥ 1 and `done` with `ih_push` and `ih_sams` |
| `ignores an objective from an earlier match` | old `startedAtMs` → `mission.done` stays empty |
| `counts a bandit that crashed, but not a lost wingman` | `ai-death` with `killerId` null: RED raises `airKills` to 1; BLUE does not |
| `ends the mission for everyone with the same outcome` | both sockets get phase ENDED, outcome `'success'`, winner `'BLUE'` |
| `fails the mission when time runs out` | time limit 1 s: ENDED, outcome `'failure'`, winner null |
| `puts everyone on BLUE` | a RED joiner's `welcome.assignedTeam` is `'BLUE'`; a later `profile-update` to RED is stored as BLUE |
| `lost jets never end a mission` | `scoreLimit` 1 and one `death`: phase stays LIVE, team scores 0 |

`validation.test.ts`: `isValidObjectiveMet` refuses a negative or fractional leg, an id over 64 characters and a missing `startedAtMs`.

- [ ] **Step 2:** Run `npx vitest run src/server src/shared`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command, then `npm run build:server`. Expected: PASS, and the build exits 0.
- [ ] **Step 5: Commit** `feat(coop): the server keeps the mission's progress`

### Task 4: Every game follows the server's leg

**Files:**
- Create: `src/renderer/mission/legBandits.ts`, `src/renderer/mission/legBandits.test.ts`, `src/renderer/network/CoopMission.integration.test.ts`
- Modify: `src/renderer/mission/MissionTracker.ts`, `src/renderer/mission/ScenarioSpawner.ts`, `src/renderer/mission/scenarios.ts`, `src/renderer/FlightSession.ts`, `src/test/coopGame.ts`
- Test: `src/renderer/mission/MissionTracker.test.ts`, `src/renderer/mission/groundPlacement.test.ts`, `src/renderer/mission/recommendations.test.ts`

**Interfaces — Consumes:** `MatchState.mission`, `sendObjectiveMet`. **Produces:**

```ts
// legBandits.ts: the solo spawns, then copies of them in turn, each full round with 2000 m more `forward` offset
export function legBandits(enemies: readonly ScenarioEnemySpawn[], count: number): ScenarioEnemySpawn[]
// MissionTracker
setShared(leg: number, done: readonly string[]): void     // from then on nothing latches locally
personalObjectivesMet(state: MissionTickState): string[]  // active takeoff, waypoint and land ids met and not done
// ScenarioSpawner: SpawnOptions gains
wingmenOnly?: boolean
// FlightSession
private isSharedMission(): boolean        // scenarioRules(this.scenario.id).kind === 'MISSION' in a live session
private updateSharedMission(): void
```

Behaviour of `updateSharedMission`, called from `updateMissionEnd` in place of `tracker.evaluate`:
- It does nothing until `matchState.mission` exists.
- On a new leg, spawn the ground units of every leg not yet spawned, in order, then `setShared` and announce only the current leg. `BattlefieldSync` then applies earlier wrecks by itself.
- The simulator spawns `legBandits(enemies, bandits).slice(airKills)` once per match, leg and simulator epoch.
- Each id from `personalObjectivesMet` is sent once per match and leg.
- A dead or ejected pilot reports nothing. His respawn still goes through `handlePlayerDown`.
- The opening AI from `takeOverBattlefield` uses `wingmenOnly` for a shared mission. `updateCoopWaves` skips shared missions.

- [ ] **Step 1: Write the failing unit tests.**
  - `legBandits`: count 2 returns the originals; count 3 of a pair adds a copy of the first with 2000 m more `forward`; the input is not modified.
  - `MissionTracker`: after `setShared(1, ['a'])` the active objectives are leg 1's; a kill count never latches; `personalObjectivesMet` returns a reached waypoint and leaves out one already done.
  - `groundPlacement`: for each of the seven missions, `groundPlacements` equals the positions `spawnScenario`/`spawnPhase` give solo (within 1 m, north and east).
  - `recommendations`: change `offers only whole presets where the lobby can launch it` to `has a whole preset the lobby can launch` and assert `picks.some(...)`. The lobby shows no recommendations, so solo picks with changed stations may stay.
- [ ] **Step 2: Write the failing integration tests** with `multiplayerClients` and `coopGame`. Extend the harness with a `mission()` step that runs `updateMissionEnd`.

| Test | Assertions |
| --- | --- |
| `one pilot's waypoint moves everyone on` | Iron Hand: A placed at PUSH → both trackers reach `sead`, and both worlds hold the same two SA-10 ids |
| `another pilot's kill counts for the team` | B destroys both sites → A's active leg becomes `strike` |
| `three pilots meet three bandits, run by one game` | Sea Lane `sweep`: the simulator has 3 AI, each other pilot mirrors 3 |
| `a new owner gets only the bandits left` | one of two bandits down, the owner returns to the lobby → the next simulator has exactly 1 AI |
| `a late joiner starts on the current leg with the wrecks in place` | joins in `strike`: tracker leg 2, two SA-10 wrecks, no kill announced |
| `Strike Package sends no second wave` | the bandit is down, 60 s of ticks → no AI |

- [ ] **Step 3:** Run `npx vitest run src/renderer/mission src/renderer/network/CoopMission.integration.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 4:** Implement. Set `multiplayer: 'coop'` on the seven scenarios and remove the outdated comment above Strike Package's flag.
- [ ] **Step 5:** Run the same command plus `npx vitest run src/renderer/network`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(coop): fly one shared mission`

### Task 5: Runway places, respawns and late starts

**Files:**
- Create: `src/renderer/mission/missionSpawn.ts`, `src/renderer/mission/missionSpawn.test.ts`
- Modify: `src/renderer/mission/ScenarioSpawner.ts` (`applyRunwaySpawn` takes a place), `src/renderer/FlightSession.ts`
- Test: `src/renderer/network/CoopMission.integration.test.ts`

**Interfaces — Consumes:** `SpawnPose`, `spawnSlot` from `multiplayerSpawn.ts`. **Produces:**

```ts
/** Metres ahead of the solo start, and east of the centreline. */
export function runwayPlace(slot: number): { forwardM: number; rightM: number }
export function freeRunwayPlace(slot: number, others: readonly (readonly [number, number, number])[]): number
export function legStart(scenario: ScenarioDescriptor, leg: number, slot: number, speedMS: number): SpawnPose
```

- `runwayPlace`: 80 m further forward per slot, alternating 15 m left and right, slot 0 on the left. The AI wingman stands 120 m behind the start on the right.
- `freeRunwayPlace`: the pilot's own slot, or the next one with nobody within 40 m, out of 16.
- `legStart`: from the last `reach_waypoint` of an earlier leg, moved 10 km toward base but not past it. With no such waypoint: an airborne scenario's own start, or over the base. Heading: toward the leg's waypoint, else the mean of its ground targets, else north. Height: 600 m above ground if the leg has ground targets, else the higher of 3000 m and the scenario's start height; always through `liftSpawnClearOfTerrain`. Slots spread as in co-op (`SLOT_SPACING_M` apart).
- `speedMS` is `Math.min(230, spec.airStartSpeedMS ?? 230)`.
- First launch on leg 0 uses the scenario's own start: runway place, or the present co-op formation. A respawn on leg 0 of a runway mission uses `freeRunwayPlace`. Everything else uses `legStart`.

- [ ] **Step 1: Write the failing tests.**
  - All 16 runway places are at least 40 m apart and within the runway (`RUNWAY_HALF_LEN_M`, 15 m either side).
  - `legStart` for Iron Hand `sead`: its distance from base is |PUSH| − 10 km within 1 m, 600 m above ground, and it faces the two sites within 5°.
  - `legStart` for Base Defense `wave1`: over the base, at least 3000 m up, heading north.
  - `legStart` never starts below ground plus 600 m for any leg of the seven missions and slots 0–15.
  - Integration: two pilots in Long Reach start on the ground at different places; a pilot killed in Iron Hand `strike` comes back within 1 km of that leg's `legStart`; a late joiner in `sead` starts there too.
- [ ] **Step 2:** Run `npx vitest run src/renderer/mission/missionSpawn.test.ts src/renderer/network/CoopMission.integration.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. `applySpawnPose` puts a jet in the air; a runway start must go through `applyPlayerSpawn` so that gear, flaps and `onGround` are set.
- [ ] **Step 4:** Run the same command plus `npx vitest run src/renderer/mission/multiplayerSpawn.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(coop): start and come back near the team`

### Task 6: One ending, and progress on the HUD

**Files:**
- Create: `src/renderer/ui/missionResult.ts`, `src/renderer/ui/missionResult.test.ts`
- Modify: `src/renderer/ui/MatchEndScreen.ts`, `src/renderer/FlightSession.ts`

**Interfaces — Consumes:** `MatchState.outcome`, `MatchState.mission`. **Produces:**

```ts
export function missionTitle(outcome: 'success' | 'failure'): 'MISSION COMPLETE' | 'MISSION FAILED'
/** "2/3" for a kill objective of this leg, else undefined. */
export function killTally(objective: MissionObjective, mission: MissionProgress): string | undefined
/** "OTHERS HAVE 2:41 TO LAND", or null outside the landing window. */
export function landingLine(mission: MissionProgress, serverNowMs: number): string | null
```

- The match-end board for a mission shows `missionTitle`, then the mission's objectives with `[x]` or `[ ]`, and the ground-kill column. It has no team score and no SHUFFLE button.
- `missionStatusForHud` adds `killTally` as the objective's `detail`. `landingLine` joins the HUD's practice lines.
- `hud.setMatchStatus` gets null scores in a mission.
- Leaving the board passes `'success'` or `'failure'` to `leaveToLobby`, so the logbook records the real result. Other modes keep `'aborted'`.
- `finishMission` must not re-latch from local counts: a shared tracker reports the server's `done`.

- [ ] **Step 1: Write the failing tests:** the two titles; `killTally` gives `'1/3'` with 3 bandits, `'2/3'` for `ih_column` with 2 ground kills, never more than the need, and undefined for a waypoint; `landingLine` gives `2:41` at 161 s and null when `landByMs` is null or past. Integration: when Iron Hand ends, both games' `onComplete` get outcome `'success'` and every objective done.
- [ ] **Step 2:** Run `npx vitest run src/renderer/ui/missionResult.test.ts src/renderer/network/CoopMission.integration.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command plus `npx vitest run src/renderer/network/Handover.integration.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(coop): show the team's progress and result`

### Task 7: Lobby, guide and full check

**Files:**
- Create: `src/renderer/ui/lobbyRules.ts`, `src/renderer/ui/lobbyRules.test.ts`
- Modify: `src/renderer/ui/MultiplayerLobbyScreen.ts`, `docs/dedicated-server.md`

**Interfaces — Produces:**

```ts
export interface LobbyRules {
  side: Team | null          // the only side, if the mission has one
  showScoreLimit: boolean
  launchNeedsMatch: boolean  // missions and Formation Relay
  note: string               // shown under the mission cards
}
export function lobbyRules(scenario: ScenarioDescriptor, hostTeam: Team | null): LobbyRules
```

Exact text for a mission's note: `Co-op mission: everyone flies BLUE on one shared set of objectives. You can respawn as often as you like; only the time limit fails the mission.` The other notes keep their present wording.

- Mission cards use `description`, not the long briefing.
- The launch button reads `WAITING FOR MISSION START` until the match is LIVE.

- [ ] **Step 1: Write the failing tests:** Iron Hand gives side BLUE even with a RED host, no score limit, `launchNeedsMatch` true; Head-On BVR follows the host's side, shows the score limit and may launch any time; Dogfight has side null; Formation Relay has `launchNeedsMatch` true.
- [ ] **Step 2:** Run `npx vitest run src/renderer/ui/lobbyRules.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement, and move the lobby's present decisions into `lobbyRules`.
- [ ] **Step 4:** Add a "Co-op missions" part to `docs/dedicated-server.md`: what the server counts, what pilots report, handover, and that the server and every game must be updated together.
- [ ] **Step 5:** Run `npm run ci` and `npm run build`. Expected: both exit 0.
- [ ] **Step 6: Check in the running game** with two clients on one relay (`npm run server` and `npm run dev`, or two browser renderers): start Iron Hand, launch both, reach PUSH with one, and confirm both change leg. Start Base Defense and confirm two places on the runway. Record what was and was not seen.
- [ ] **Step 7: Commit** `feat(coop): offer the seven missions in the lobby`

---

**After this plan:** part 2 is the existing Phase 13.1. Its plans 04 and 07 must first be revised to use `soleSide`, `MatchState.outcome`, `lobbyRules` and the server wiring built here, rather than adding their own.
