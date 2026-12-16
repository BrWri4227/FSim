# Phase 1: Foundations & Track Seams - Context

**Gathered:** 2026-12-16
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 1 is the single serial phase before the milestone splits into Track 1 (Dogfighting) and Track 2 (A-10 + CAS + JTAC). It delivers a green, behaviour-neutral baseline plus the shared seams both tracks code against:

- **S0** Green `npm run ci` and `npm run build`; reproduction tests (or "already fixed" notes) for each open combat bug in CONCERNS.md (FND-01, FND-02)
- **S1** `src/shared/registry/ids.ts` id registry + roster-completeness test (FND-03)
- **S2** `data/aircraft/envelopes.ts` per-class envelope descriptors; envelope and turn-rate tests read them (FND-04)
- **S3** `combat/` contracts: `Hittable` + adapters, `HitVolume` (today's 5 m sphere), render-free `HitResolver`, `CombatEvents`, `CombatEventBus`, seeded `rng` (FND-05, FND-06)
- **S4** FlightSession ordered session-systems block + tick-order test; feedback wiring moved to `ui/combatFeedback.ts`; HUD/GlassHUD state slots
- **S5** Mechanical hot-file extractions (SAM loop → `battlefield/AirDefence.ts`, `fireMissile` split, AGM branch → `AGMGuidance.ts`, `BOMB_SPECS` → `data/weapons/bombs.ts`, `LaunchRefusal` enum)
- **S6** Additive optional types; deterministic ground-unit ids (FND-07)

Gameplay must behave exactly as before. Fixing combat bugs is Track 1's job (Phase 2); wire-protocol changes are Phase 13's job.

</domain>

<decisions>
## Implementation Decisions

### Landing & branching
- **D-01:** Phase 1 lands on `main` as staged PRs, in this order: (1) S0 green CI + repro tests, (2) S1–S2 ids + envelopes, (3) S3–S5 `combat/` contracts, session-systems block and hot-file extractions (back to back, as research advises), (4) S6 optional types + deterministic ground ids. Green CI reaches `main` first. The planner should shape plans so each PR boundary falls on a plan boundary.
- **D-02:** Both track sessions branch from `main` only after every Phase 1 PR is merged. No track work starts from an unmerged Phase 1 branch.
- **D-03 [informational]:** The `.planning/` docs (project, requirements, roadmap, research, codebase map) go to `main` now in a separate docs-only PR, ahead of Phase 1 code, so parallel sessions see the roadmap and the track ownership rules.
- **D-04:** Before opening each PR, rebase the Phase 1 branch onto the latest `main` and re-run `npm run ci` and `npm run build`. Other sessions are not frozen out of hot files (`FlightSession.ts`, `EntityManager.ts`, `PlayerAircraft.ts`); Phase 1 absorbs the conflicts.

### Claude's Discretion
The user chose not to discuss these; follow the research defaults below.

- **Bug-fix boundary:** Phase 1 is behaviour-neutral. A live combat bug gets a reproduction test that documents current wrong behaviour without turning CI red (e.g. Vitest `it.fails`, with a comment naming the CONCERNS.md entry and the requirement that fixes it, such as HIT-01/HIT-02). Track 1 flips it to `it` when fixing. A bug found already fixed gets an "already fixed" note plus a passing regression test. Known non-neutral fixes (shooter hard-coded to `'player'`, missile severity 1.15 vs server max 1.0, explosion speed) stay with Phase 2/5/13 — do not fix them here unless needed to make CI green.
- **Red-CI cleanup:** Fix real failures properly. Quarantining a test (skip/`it.fails`) or relaxing a lint rule is allowed only with an inline reason and a line in the PR description. The worktree has no `node_modules`; run `npm ci` first. FND-01 needs an actually executed green run — an exception to the project's "write tests, don't run them" workflow.
- **Proving behaviour-neutral:** Automated: the existing suite stays green; `HitResolver` is tested against the existing `checkProximityFuse` cases; a tick-order test pins the session-systems order; roster-completeness and envelope tests pass for all ten jets. The planner may add one short human free-flight smoke check (guns, missiles, bombs hit and damage as before) at the end of PR 3.
- Exact plan split within each PR, file-internal design, test names and adapter shapes.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase scope and requirements
- `.planning/ROADMAP.md` — Phase 1 goal, success criteria, Track Ownership Rules, Research Flags row for Phase 1
- `.planning/REQUIREMENTS.md` — FND-01…FND-07
- `.planning/PROJECT.md` — constraints (release gate, MP compatibility, Three.js 0.165 pin), Key Decisions

### Seam design
- `.planning/research/ARCHITECTURE.md` — seams S0–S6 table, component-responsibility map, new-file layout under `combat/`, `shared/registry/`, `battlefield/`, conflict map and file ownership
- `.planning/research/PITFALLS.md` — P-1 (CONCERNS.md may be stale: failing test before any fix), P-3 (seeded RNG seam), P-17 (red CI gate), P-18 (hot files); Pitfall-to-Phase Mapping
- `.planning/research/STACK.md` — no new libraries for the hit resolver; stack versions

### Current codebase
- `.planning/codebase/CONCERNS.md` — the open combat bugs FND-02 must reproduce or mark fixed
- `.planning/codebase/TESTING.md` — Vitest config (node env, co-located tests, `src/test/canvasStub.ts`), naming conventions
- `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/CONVENTIONS.md`, `.planning/codebase/STRUCTURE.md` — module layout and code style

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `weapons/Warhead.ts` `checkProximityFuse`, `computeLethality`: existing fuse cases become the `HitResolver` behaviour-parity tests.
- `physics/Ballistics.ts` `solveGunLead`: shared by rounds and the gunsight; leave untouched.
- `shared/network/validation.ts` `aircraftIds`: replaced by the registry (behaviour-neutral, no protocol bump).
- `data/aircraft/turnPerformance.ts` `sustainedTurnRateRefDegS`: absorbed into `envelopes.ts`, re-exported for compatibility.
- `src/test/sessionServer.ts`, `src/test/canvasStub.ts`: shared test helpers.

### Established Patterns
- Physics/avionics/weapons/AI are render-free and unit-tested under Vitest node env; `combat/` must stay free of three.js scene objects, DOM and Electron so the server can run it.
- Per-system callbacks (`setOnTargetHit` in GunSystem/MissileSystem → `PlayerAircraft.setOnTargetHit` → `FlightSession` / `EntityManager.wireAIHitReporting`) become thin adapters over `CombatEventBus`.
- Id-keyed tables live in ~10 non-test files (turnPerformance, afterburnerProfiles, identity, AircraftAudio, CockpitController, PlaceholderMeshes ×2, CockpitSimAdapter, modelViewer, validation) plus 13 roster-iterating tests.

### Integration Points
- `FlightSession.ts` (~2100 lines): constructs the bus, gains the ordered session-systems block.
- `EntityManager.ts`: SAM loop extraction (l.683-745), ground despawn path, AI hit wiring.
- `PlayerAircraft.ts` `fireMissile` (l.385-482): split into `launchAirToAir` / `releaseAirToGround`.
- `weapons/BombSystem.ts`: gains an event callback (has none today).
- `ScenarioSpawner.ts`: source of ground spawns for deterministic ids.

</code_context>

<specifics>
## Specific Ideas

- The user follows the repo's existing flow: `claude/*` branch → PR → `main`.
- Several Claude sessions edit `main` in parallel; Phase 1 rebases rather than asking them to pause.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 01-foundations-track-seams*
*Context gathered: 2026-12-16*
