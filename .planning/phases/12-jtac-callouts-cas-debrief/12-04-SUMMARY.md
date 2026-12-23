---
phase: 12-jtac-callouts-cas-debrief
plan: "04"
subsystem: cas-mission
tags: [jtac, cas, attack-assessor, wrong-ordnance, debrief, release-identity, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: requestedWeapons and weaponFamily (12-01), releaseId on every weapon event (12-02, 12-03)
  - phase: 11-cas-missions
    provides: CasBda, CasRearm, CasRetask, the task roster
provides:
  - "AttackAssessor in mission/cas/AttackAssessor.ts, the base for plans 12-05 to 12-15"
  - "PassRecord, DeviationKind and CasDebrief in mission/cas/casDebrief.ts"
  - "Wrong-ordnance radio request in mission/cas/JtacCalls.ts"
  - "Pass identity: CasReport.passId, CasBda.openPassId, CasBdaDeps.onPassClosed"
  - "FlightResult.cas and the CAS PASSES debrief block"
affects: [12-05, 12-06, 12-07, 12-08, 12-09, 12-10, 12-11, 12-12, 12-13, 12-14, 12-15, 13]

actuals:
  tokens: 15274
  tasks: 3
  commits: 7
plan_head_before: ba5a475524659d3493128d031008d1e29b244c52
plan_head_after: 4572a784931878ec49a636dd4adbfa5dbd6a0f45
commits: 7

tech-stack:
  added: []
  patterns:
    - "Listeners buffer; one tick call per sim step judges; a release is judged only once its id is no longer outstanding"

key-files:
  created:
    - src/renderer/mission/cas/AttackAssessor.ts
    - src/renderer/mission/cas/AttackAssessor.test.ts
    - src/renderer/mission/cas/casDebrief.ts
    - src/renderer/mission/cas/JtacCalls.ts
    - src/renderer/ui/CasDebriefSection.ts
    - src/renderer/ui/CasDebriefSection.test.ts
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/mission/cas/CasBda.ts
    - src/renderer/mission/cas/attackRules.ts
    - src/renderer/types/mission.ts
    - src/renderer/ui/DebriefScreen.ts
    - src/test/casAttack.ts

key-decisions:
  - "The wrong-ordnance comms line is 'Axe 21: Wrong ordnance.', with the call sign like every other JTAC line"
  - "An unguided release is aimed at the nearest vehicle (by distance) within 10 degrees of its velocity; that guess does not exempt a release that damaged a briefed target"
  - "Releases made with no CasBda pass open (after the final report) are neither listed nor judged"
  - "A release still unjudged when its pass is filed (pilot lost, 60 s overdue, new tasking) is listed as a weapon used and counts as no mistake"
  - "AttackAssessor is built in startInternal beside CasRearm, so it holds the takeoff load"

requirements-completed: []

coverage:
  - id: D1
    description: "An unrequested weapon on a briefed target draws one wrong-ordnance call per pass, after every effect of the release is known; requested weapons, threat strikes and WP marks draw none"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#calls wrong ordnance once for an unrequested bomb on a briefed tank"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#a jet without a requested weapon is called once on each pass"
        status: pass
      - kind: integration
        ref: "src/renderer/mission/cas/AttackAssessor.test.ts#reversed same-model releases and repeated splash keep only the required-target mistake"
        status: pass
    human_judgment: true
    rationale: "Driven by scripted releases from a placed jet; whether the calls feel right when flown is for the user, and the clip is not voiced until 12-05"
  - id: D2
    description: "The session result lists each pass with its weapons and mistakes, and the debrief screen shows the rows"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#a wrong Open Field drop produces one request and one debrief row"
        status: pass
      - kind: integration
        ref: "src/renderer/ui/CasDebriefSection.test.ts#leaves other missions as they were"
        status: pass
    human_judgment: true
    rationale: "The test renders the real DebriefScreen into a stand-in DOM; layout in the game window has not been looked at"

duration: 18min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 04: Attack Assessor and First Debrief Pass Rows Summary

**A new `AttackAssessor` judges each release by its `releaseId` once nothing more can come of it, calls "Wrong ordnance." once per pass, and hands the passes to a CAS PASSES block on the debrief.**

## Performance

- **Duration:** about 18 min from the first commit base (20:44:56Z) to the end of verification (21:02:43Z); reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 3 of 3
- **Files:** 12

## Public API (plans 12-05 to 12-15 build on this)

Paths are under `src/renderer/`.

### `mission/cas/AttackAssessor.ts`

```ts
export interface AttackSnapshot {
  nowSec: number
  stores: readonly Pick<LoadedStore, 'hardpointId' | 'weaponId' | 'remainingRounds'>[]
  gunRounds: number
  pilotLost: boolean
  liveUnits: readonly { entityId: string; state: { positionNED: Readonly<Vec3>; destroyed?: boolean } }[]
  unresolvedReleaseIds: ReadonlySet<string>   // bombs, rockets, gun bursts, missiles
  podTargetId: string | null                  // null while masked
  passId: number | null                       // CasBda's open pass
}
export function attackSnapshot(nowSec: number, jet: PlayerAircraft, liveUnits, passId: number | null): AttackSnapshot

export interface AttackAssessorDeps {
  bus: CombatEventBus
  shooterId: string
  radio: Pick<BriefRadio, 'play'>
  onText: (start: RadioStart) => void
  takeoff: { stores; gunRounds: number }
}

export class AttackAssessor {
  constructor(deps: AttackAssessorDeps)        // subscribes RELEASE, HIT, IMPACT (own, with releaseId) and ground DESTROYED
  startTask(task: CasTask): void               // files open passes, cancels calls, swaps task data
  tick(snapshot: AttackSnapshot): void         // records releases, counts gun rounds, takes effects, settles
  onPassClosed(passId, taskId, closedSec, report: CasReport): void
  buildDebrief(): CasDebrief                   // non-destructive, so Continue Flying works
  silence(): void                              // abort waiting and playing calls
  dispose(): void
}
```

Inside, the order for one release is `record` (intent and inventory captured) then, once its id has left `unresolvedReleaseIds`, `settle` (threat, WP, requested list, D-08/D-09, `attackedRequired`) then `mistake(pass, kind, t, pilotLost)` then `say`. **`say` builds `wrongOrdnanceRequest` whatever the kind**: the first plan that adds a kind must map kind to request. Pose is not in the snapshot; the release's own `shooterState` gives it at release, and 12-06 adds bank and airborne state.

### `mission/cas/casDebrief.ts`

```ts
export type DeviationKind = 'WRONG_ORDNANCE'                // extend; CasDebriefSection's label map then fails to compile until labelled
export interface PassDeviation { kind: DeviationKind; t: number; spoken: boolean }
export interface PassWeapon { weaponId: string; family: WeaponFamily; count: number; onThreat: number; exemptWp: number }  // gun count = rounds
export interface PassRecord {
  passId: number; taskId: string; startSec: number
  weapons: readonly PassWeapon[]
  wrongIds: readonly string[]; friendlyIds: readonly string[]   // damaged NEUTRAL and FRIENDLY units; facts, not mistakes
  deviations: readonly PassDeviation[]
  report: CasReport | null
}
export interface CasDebrief { passes: readonly PassRecord[]; destroyed: readonly TargetTally[]; remaining: readonly TargetTally[] }
```

### Elsewhere

- `mission/cas/JtacCalls.ts`: `ATTACK_CALL_MAX_AGE_SEC` (5), `WHY_ORDNANCE_END: CallPart`, `wrongOrdnanceRequest(jtac): RadioRequest`. `WHY_ORDNANCE_END` is **not** in `CAS_CALL_PARTS`, because `CasRadio.test.ts` requires those to be in `cas11.json`. There is no `jtac.why_ordnance_end` clip yet, so the call is text only until 12-05.
- `mission/cas/CasBda.ts`: `CasReport.passId` (null for a summary), `get openPassId()`, `CasBdaDeps.onPassClosed?(passId, taskId, closedSec, report)`, called from `close` for pass reports only.
- `mission/cas/attackRules.ts`: `AIM_CONE_DEG` (10), `weaponFootprintM(weaponId, family)` (gun and AAM 10 m, otherwise the weapon's lethal radius, cluster its 120 m pattern).
- `ui/CasDebriefSection.ts`: `CasDebriefRow { passId, timeSec, heading, mistakes }`, `casDebriefRows(cas)`, `casDebriefSection(cas)`.
- `FlightResult.cas?: CasDebrief`.
- `src/test/casAttack.ts`: `drop(weaponId, unitOrPoint, { heightM, diveDeg, headingDeg, wait })` and `select(weaponId)`.

### Call order in `FlightSession`

1. `startInternal`: `attackAssessor` is built for solo CAS, else set to null, before `startBriefing`.
2. `startBriefing(task)`: `endTasking` calls `attackAssessor.silence()`; then `casBda.startTask(task)`, then `attackAssessor.startTask(task)`.
3. `tick`, slot [8]: `attackAssessor.tick(attackSnapshot(...))` first, then `briefing.tick`, `casBda.update`, `casMarks.transmit`.
4. `casBda.close` (inside `update` or `lose`) calls `onPassClosed`, which forwards to the assessor.
5. `finishMission`: `cas: this.attackAssessor?.buildDebrief()`.
6. `dispose`: `attackAssessor.dispose()`.

The whole `FlightSession.ts` diff is 21 changed lines, for the Phase 13 merge.

## Task Commits

| Task | Commits |
|------|---------|
| 1 One Open Field mistake (tracer) | `3180b2a` (test, RED), `784f24b` (feat) |
| 2 Delayed, reversed and multiple effects | `64b2ff5` (test, RED), `9f52f17` (feat) |
| 3 The pass on the debrief | `514e327` (test, RED), `bb697f3` (feat) |
| Added coverage | `4572a78` (test) |

Tracer gate: the Task 1 verify command passed again after `784f24b` (36 tests) before Task 2.

## TDD evidence

- Task 1: `RED_EVIDENCE_OK`; the target ran and failed because no wrong-ordnance request was made. The first record was rejected (`invalid_record`) because Vitest printed an array diff over several lines; the assertion now compares one string.
- Task 2: `RED_EVIDENCE_OK` on "a jet without a requested weapon is called once on each pass" (no call). Also failing before `9f52f17`: the roster, mixed-release and marking-rocket tests. The other acceptance titles passed on first run because release identity and settlement came with Task 1, so they are regression coverage.
- Task 3: `RED_EVIDENCE_OK` (`result.cas` undefined). The RED commit carries a stub `CasDebriefSection.ts` so the test could load.
- `4572a78` (level bomb, both arrival orders, cluster) passed on first run.
- No REFACTOR commit.

## Verification

Run on 2026-12-23 at `4572a78`.

| Step | Result |
|------|--------|
| `npm run test -- AttackAssessor CasBda CasContracts` | 3 files, 48 passed |
| `npm run test -- AttackAssessor CasBda CasRearm CasRetask a10Weapons combatEvents` | 7 files, 160 passed |
| `npm run test -- CasDebriefSection AttackAssessor CasOutcome` | 3 files, 60 passed |
| `grep -Fc "cas?:" src/renderer/types/mission.ts` | 2 |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 183 of 184 files; 2367 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Nothing on the release path changed (JTAC-07).

## Deviations from Plan

**1. [Rule 1] A guessed threat aim does not exempt a release that damaged a briefed target.** "Nearest vehicle within 10 degrees" picks the closest one, and on a shallow shot from the north the ZU-23 is closer than the tanks behind it, so a hit on a tank would have been written off as defence suppression. A seeker or pod aim on a threat still exempts, as does a detonation on a threat.

**2. Construction site.** The assessor is built in `startInternal` beside `CasRearm`, not in the constructor beside `createCombatFeedback`: that is where the takeoff load exists, and the test harness runs `startInternal`.

**3. Snapshot contents.** Required-target ids come from the task the assessor holds rather than the snapshot, and pose comes from the RELEASE event. "Last rearm" inventory is not tracked separately: `CasRearm` restores exactly the takeoff load.

**4. [Rule 3] `src/test/casAttack.ts`**, outside `files_modified`: the bomb drop takes a dive, a heading, a ground point and `wait: false`.

**5. Order of work.** `CasBda.ts` and `casDebrief.ts` (listed under Task 2) changed in Task 1, which needed pass identity and the record type.

**Stale acceptance check:** `grep -Fc "cas?:"` was already 1 before this plan (`ScenarioDescriptor.cas`), so it did not prove the new field; the Task 3 test does.

## Flagged assumptions and pending manual checks

- [ ] Fly Open Field with Mavericks and Mk-82s, bomb a tank: "Axe 21: Wrong ordnance." appears once on the comms line (text only until 12-05).
- [ ] End that sortie and read the CAS PASSES block: time, weapons and the mistake, above COMBAT, also in a narrow window.
- Assumed: footprint 10 m for gun rounds and air-to-air missiles.
- Assumed: a release aimed at nothing that lands inside the briefed target area counts as on a briefed target, even after the vehicles there are dead.
- A guided bomb dropped without a pod lock (including a JDAM on the 9-line point) has no aim; it is judged by what it damaged and where it landed.
- A pilot who takes off with no requested weapon is called on any pass at the target, gun included where the gun is not requested.

## Known Stubs

None. The missing voice clip is 12-05's work; the text fallback is the landed behaviour.

## Threat model

T-12-02 mitigated: listeners only buffer, one deviation per kind per pass, a pass's ledger entries are discarded when it is filed, and `dispose` unsubscribes and cancels calls. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-05 can add the clip and the tick-order test. JTAC-11 and CAS-05 stay pending; later plans list them.

## Self-Check: PASSED

The six created files exist, the seven commits are ancestors of HEAD, and the three task verify commands passed at `4572a78` with every acceptance title among the passing tests. The one remaining suite failure is the known `LethalHits` test.
