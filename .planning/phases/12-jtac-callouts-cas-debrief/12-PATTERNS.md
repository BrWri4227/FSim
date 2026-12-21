# Phase 12 JTAC Callouts & CAS Debrief — Pattern Map

Mapped 2026-12-21. Paths are relative to `src/renderer/` unless they start with `tools/` or `scripts/`. **[P8]** marks a Phase 8 branch excerpt (`claude/phase-8-jtac-impl`, read at `5c3420f`); re-check line numbers after merge. **[planned]** files do not exist and have no excerpt.

## File Classification

|New/modified file|Role|Flow|Closest analog|Match|
|---|---|---|---|---|
|`mission/cas/attackRules.ts`|utility|transform|`mission/cas/Brief.ts` [P8]|role|
|`mission/cas/AttackAssessor.ts`|service|event-driven|`ui/combatFeedback.ts`|partial (subscription)|
|`mission/cas/JtacCalls.ts`|service|transform|`audio/RadioVoice.ts` `radioCalls` [P8]|exact|
|`mission/cas/CasScore.ts`|utility|transform|`persistence/Logbook.ts` `summariseCareer`|role|
|`mission/cas/casDebrief.ts`|model|transform|`persistence/Logbook.ts` interfaces|role|
|`persistence/CasBest.ts`|store|file-I/O|`persistence/PersonalBest.ts`|exact|
|`ui/CasDebriefSection.ts`|component|transform|`ui/DebriefScreen.ts` `damageInspection`|exact|
|`ui/DebriefScreen.ts`|component|event-driven|itself|exact|
|`audio/RadioVoice.ts` [P8]|service|pub-sub|itself|exact|
|`mission/cas/Brief.ts` [P8]|model|transform|itself|exact|
|`mission/cas/CasCatalog.ts` (11-01) [planned]|model|transform|`DEV_TASKING` [P8], `scenarios.ts` `column`|partial|
|`mission/cas/CasBda.ts` (11-05) [planned]|service|event-driven|none; see 11-PATTERNS "JTAC-12"|none|
|`weapons/MaverickSeeker.ts` (10-04) [planned, read only]|service|request-response|none|none|
|`weapons/BombSystem.ts`|service|streaming|itself|exact|
|`FlightSession.ts`|controller|event-driven|itself|exact|
|`types/mission.ts`|model|transform|itself|exact|
|`App.ts`|controller|event-driven|itself|exact|
|`persistence/Logbook.ts`, `persistence/index.ts`|store|file-I/O|itself|exact|
|`tools/tts/` catalog, `audio/radioManifest.json`, clips [P8]|config|batch|`tools/tts/catalog.json`, `generate.py`|exact|
|`attackRules`, `AttackAssessor`, `JtacCalls`, `CasScore`, `CasCorrection` `.test.ts`|test|batch|`RadioVoice.test.ts` [P8], `combatFeedback.test.ts`|role|
|`persistence/CasBest.test.ts`|test|file-I/O|`persistence/PersonalBest.test.ts`|exact|
|`ui/CasDebriefSection.test.ts`|test|transform|`persistence/PersonalBest.test.ts`|partial|

## Pattern Assignments

### `AttackAssessor.ts`

`ui/combatFeedback.ts` L46-62: factory takes the bus and a `Deps` object of `Pick<>` types, filters on the local shooter, and returns `dispose()`, which calls every unsubscribe.
```ts
export function createCombatFeedback(bus: CombatEventBus, deps: CombatFeedbackDeps): { dispose(): void } {
  const offHit = bus.on('HIT', e => {
    if (e.shooterId !== deps.localShooterId || e.targetKind !== 'AIR') return
    ...
  const offRelease = bus.on('RELEASE', e => {
    if (e.shooterId !== deps.localShooterId || e.weaponClass !== 'MISSILE') return
```
Constructed at `FlightSession.ts` L536 with `localShooterId: LOCAL_PLAYER_SOURCE_ID`. Difference: the assessor only buffers in listeners and judges in `tick(snapshot)` (research Gap 1 and anti-patterns). `DESTROYED` carries `killerId`, not `shooterId`.

### `attackRules.ts`, `Brief.ts`

`mission/cas/Brief.ts` [P8] L88-95, L139-148. Reuse these; no new trig. Map points are `{ north, east }`, bearings clockwise from north.
```ts
export function bearingDeg(from: MapPoint, to: MapPoint): number {
  const deg = (Math.atan2(to.east - from.east, to.north - from.north) * 180) / Math.PI
  return (deg + 360) % 360
}
export function restrictedBearings(brief: CasBrief): { fromDeg: number; toDeg: number; radiusM: number } {
  const centre = bearingDeg(brief.target, brief.friendlies)
  const { halfAngleDeg, radiusM } = brief.restrictedSector
```
Export `compass` (L118) and `sayHundreds` (L127), private today:
```ts
function compass(deg: number): string {
  return COMPASS[Math.round(deg / 45) % 8]!
}
```
`CasBrief` (L26) has `finalAttackHeadingDeg: { from: number; to: number }`, `restrictedSector`, `remarks: readonly string[]`. New fields (`requestedWeapons`, `altitudeFt`, `parUnits`) go here or on 11's task type; derive the remark line from `requestedWeapons` (D-21).

### `CasCatalog.ts` data (D-20, D-21)

Tasking shape, `Brief.ts` [P8] `DEV_TASKING`:
```ts
  friendlies: { north: 11864, east: -3836, radiusM: 150 },
  finalAttackHeadingDeg: { from: 300, to: 10 },
  restrictedSector: { halfAngleDeg: 30, radiusM: 1500 },
  remarks: ['No known air defences', 'Trucks are parked'],
```
Parked trucks, `mission/scenarios.ts` L605:
```ts
        ...column({ forward: 18500, right: 150 }, 180, ['ural', 'ural', 'ural', 'ural'], 'supply', 30),
```
Give the two neutral trucks `team: 'RED'`, `role: 'NEUTRAL'` (`types/mission.ts` L81, L106-108), 300 to 600 m from targets. Do not copy the column's speed argument if it makes them move. Positive `right` is west when heading north, so assert spacing on world positions.

### `JtacCalls.ts`

`audio/RadioVoice.ts` [P8] L85 onward: pure builders returning `RadioRequest`, text and clip ids built together.
```ts
  awacsContact(contact: { bearingDeg: number, rangeNm: number, angelsKft: number }): RadioRequest {
    const read = [bearing, String(contact.rangeNm), String(contact.angelsKft)].map(digits)
    return {
      speaker: 'awacs',
      text: `AWACS: Bandit, BRA ${bearing} for ${contact.rangeNm}, angels ${contact.angelsKft}`,
      // Any unreadable number makes the whole call text only.
      clips: b && r && a ? ['awacs.bandit_bra', ...b, 'awacs.for', ...r, 'awacs.angels', ...a] : [],
      priority: contact.rangeNm <= 2 ? 'urgent' : 'routine',
      key: 'awacs-contact',
```
Use `speaker: 'jtac'`, `key: 'jtac-<kind>'`, `maxAgeSec: 5` on early warnings. Inject the radio as `Pick<RadioVoice, 'play' | 'whenIdle'>` (`BriefSequencer.ts` [P8] `BriefRadio`).

### `RadioVoice.ts` four ranks (D-11, D-14)

[P8] The three places that test `'urgent'`: `play` L150, `insertAhead` L194, `trim` L211, `preempt` L236.
```ts
      if (request.priority !== 'urgent') {
        this.pending.push(entry)
      } else {
        this.insertAhead(entry)
        this.preempt()
      }
  ...
  private insertAhead(entry: Entry): void {
    const firstRoutine = this.pending.findIndex(p => p.request.priority !== 'urgent')
    this.pending.splice(firstRoutine < 0 ? this.pending.length : firstRoutine, 0, entry)
  }
  ...
  private preempt(): void {
    const active = this.active
    if (!active || active.entry.request.priority === 'urgent') return
    this.active = null
    if (active.started) {
      this.silence(active)
      active.entry.resolve('interrupted')
      return
    }
    // Still loading, so nothing was heard or shown: it waits its turn instead.
    this.insertAhead(active.entry)
  }
```
Replace the equality tests with a rank lookup (`routine` 0, `urgent` 1, `abort` 2, `checkfire` 3); equal ranks never cut each other. `preempt` needs the incoming rank. `BriefSequencer` restarts on `'interrupted'`; 11's report playback must do the same.

### `CasBest.ts`

`persistence/PersonalBest.ts` L1-34: validate on load, composite key, return `{ previous, improved }`, write only on improvement.
```ts
function load(): Bests {
  const raw = readJSON<unknown>('bests', {})
  const out: Bests = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) out[key] = value
  }
  return out
}
  const key = `${scenarioId}|${aircraftName}`
```
Use key `casBests`; never put objects in `bests` (the loader drops them and the next write erases them). Export from `persistence/index.ts` (`export * from './PersonalBest'` style).

### `CasScore.ts`, `casDebrief.ts`, Logbook

`persistence/Logbook.ts` separates exported interfaces from pure folds (`summariseCareer(log): CareerTotals`, `appendSortie` "Pure: ... Does not persist"). Keep `CasScore` free of storage and DOM. Add `casGrade?` to `SortieRecord` (L16-28). `loadLogbook` checks only `Array.isArray`, so validate the grade where it is read.

### `CasDebriefSection.ts`, `DebriefScreen.ts`

`ui/DebriefScreen.ts` L205-235 (`damageInspection`): return `null` when empty, VIEW only with a recording, `textContent` only.
```ts
    const recording = stats.recording && stats.recording.length > 1 ? stats.recording : null
    const open = (time: number) => { if (recording) viewReplay(recording, undefined, { marks, startTime: time }) }
    ...
      if (time !== null && recording) {
        const b = document.createElement('button')
        b.textContent = 'VIEW'
        b.title = 'Open the flight replay at this moment'
        b.style.cssText = 'font:bold 10px monospace;padding:2px 8px;background:#0a2a0a;color:#00ff88;border:1px solid #00ff88;cursor:pointer'
        b.onclick = () => open(time)
```
Grade and part scores: the `section(heading, body, color)` helper at L270 (private, so build the CAS block in the new file with matching styles, or pass the helper in). Append as at L140:
```ts
    const inspection = this.damageInspection(stats)
    if (inspection) this.el.appendChild(inspection)
```
Put the pure row model in an exported function so it tests without a DOM.

### `types/mission.ts`, `FlightSession.ts`

Optional field on `FlightResult` (L166), following L189:
```ts
  /** The airframe's condition at the end, for the post-flight inspection. */
  damage?: import('../mission/DamageReport').DamageReport
```
Add `cas?: import('../mission/cas/casDebrief').CasDebrief` and set it in `finishMission`'s `this.onComplete({...})` (from L1576). `finishMission` forces `success` after accomplishment, so freeze the score at the verdict.

Tick, `FlightSession.ts` L1051-1052; append only, assessor before `CasBda`:
```ts
    // [8] Insertion point: JtacDirector.tick / CommsSequencer.tick (Track 2,
    //     Phase 8). They consume this tick's CombatEvents.
```
Gun rounds: L1606 computes `(spec.gunSpec?.totalRounds ?? 0) - this.player.gun.getRoundsRemaining()`; count per-tick decreases instead. [P8] `presentRadio` L733 skips the HUD caption for `jtac`; `endTasking` L767 removes brief cues at the verdict, so keep assessor data independent of them.

### `BombSystem.ts`

`openCluster` (L234), delete the emit at L254-264:
```ts
    this.pendingClusters.push({ spec: b.spec, centre: impact.impactNED, points, landInSec: impact.timeSec, radius })
    this.eventSink?.({
      kind: 'RELEASE',
```
The real release is L91. The proximity-fuze branch (about L167) sets `detonated` and emits no `IMPACT`; the emit shape to copy is in the `!detonated` branch:
```ts
        this.eventSink?.({
          kind: 'IMPACT',
          shooterId: this.eventShooterId,
          weaponId: b.spec.id,
          weaponClass: 'BOMB',
          impactNED: [b.positionNED[0], b.positionNED[1], b.positionNED[2]],
        })
```

### `App.ts`

L276-279, branch on `result.cas`; other missions keep `recordBest`:
```ts
    let best: BestResult | null = null
    if (solo && result.outcome === 'success' && !result.fromMatchEnd) {
      best = recordBest(this.selectedScenario.id, result.aircraftName, result.flightTimeSec)
    }
```
`recordResult` (L336) is where `casGrade: result.cas?.grade` joins the `recordSortie` object. `DebriefScreen` takes `personalBest: best` (L293 onward), which is time-shaped; a grade best needs its own option.

### `tools/tts/` [P8]

`catalog.json` entry: `{"id": "wingman.fox2", "speaker": "wingman", "phrase": "Fox 2", "spoken": "Fox two."}`. `generate.py` L115 reads only that file and L144-146 deletes every unlisted WAV:
```python
    keep = {entry["file"] for entry in entries}
    for stale in CLIPS.glob("*.wav"):
        if stale.name not in keep:
            stale.unlink()
```
Append to whatever Phase 11 lands (11-04 plans `cas11.json`); never generate from a partial catalog. Verify packaging with `scripts/verify-radio-package.cjs` [P8].

## Shared Patterns

- **Tests (radio):** `audio/RadioVoice.test.ts` [P8] L14-60 `FakeContext` drives the audio clock (`advance(seconds)`, `playing()`) and reads real WAV headers. Use it for preempt order and reachable-call clip coverage.
- **Tests (events):** `ui/combatFeedback.test.ts` L1-45: real `CombatEventBus` and real weapon system, "every test builds its own scene, gun, bus and target".
- **Tests (storage):** `persistence/PersonalBest.test.ts`:
```ts
  beforeEach(() => setStorageBackend(createMemoryBackend()))
  it('ignores corrupt saved values', () => {
    writeJSON('bests', { 'learn|F-16C': 'fast', other: -1 })
```
- **Time:** sim time (`this.simTimeSec`) or the audio clock; no `setTimeout`.
- **Lifecycle:** every subscription returns an unsubscribe called from `dispose()`.
- **Ownership:** no edits to `GunSystem.ts`, `MissileSystem.ts`, `Settings.ts`, `combatFeedback.ts`, `CombatRadio.ts` or wire files. `combatFeedback.ts` is an analog only.

## No Analog Found

|File or behavior|Reason|Use instead|
|---|---|---|
|`AttackAssessor.ts` run/pass state, escalation, combine window|No stateful rule judge exists|Research Gap 8 and Discretion table|
|`CasBda.ts` `correctionFor` hook|[planned] 11-05|Research Gap 8; verify the report composition point|
|Maverick seeker lock source|[planned] 10-04, no signature|Pod `lockedEntityId` and GMTI `sttTargetId` exist today|

## Metadata

Searched renderer `mission`, `ui`, `persistence`, `audio`, `combat`, `weapons`, session and app code on `main`, plus the Phase 8 worktree (read only). Phase 8 excerpts are trimmed. Extracted 2026-12-21.
