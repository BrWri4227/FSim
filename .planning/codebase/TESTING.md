---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
# Testing Patterns

**Analysis Date:** 2026-12-16

## Test Framework

**Runner:**
- Vitest 4.1.x (devDependency `vitest` `^4.1.5` in `package.json`)
- Config: `vitest.config.ts`

Key config values from `vitest.config.ts`:
- `environment: 'node'` (no jsdom; the renderer code is tested under plain Node)
- `include: ['src/**/*.test.ts']`
- `globals: false` (every test imports `describe`, `it`, `expect` explicitly from `vitest`)
- `setupFiles: ['src/test/canvasStub.ts']` (stubs the 2D canvas and `document.createElement` used at construction time)

**Assertion Library:**
- Vitest's built-in `expect` (Chai-compatible matchers plus `toBeCloseTo`, `toMatch`, `toBeGreaterThan`, etc.).

**Run Commands:**
```bash
npm test                              # Run all tests once (vitest run)
npx vitest                            # Watch mode (interactive default)
npx vitest run src/renderer/physics   # Run one directory
npx vitest run path/to/File.test.ts   # Run one file
npx vitest run -t "pattern"           # Filter by test name
npm run ci                            # typecheck + lint + test (what CI runs)
```

No coverage script is defined in `package.json`. Coverage is not configured in `vitest.config.ts`.

**CI:** `.github/workflows/ci.yml` runs `npm ci` then `npm run ci` (typecheck, lint, test). CI triggers on `push` and `pull_request` (`.github/workflows/ci.yml`).

## Test File Organization

**Location:**
- Co-located with the source module. A test for `src/renderer/physics/GroundImpact.ts` lives at `src/renderer/physics/GroundImpact.test.ts`.
- Exceptions: shared test helpers live in `src/test/` (`src/test/canvasStub.ts`, `src/test/sessionServer.ts`). Those are not test files and are not run by Vitest.

**Naming:**
- `<Module>.test.ts` for unit tests.
- `<Module>.<topic>.test.ts` for a focused suite on one concern of a larger module: `EntityManager.kills.test.ts`, `EntityManager.teams.test.ts`, `GroundImpact.takeoff.test.ts`, `TerrainAvoidance.scramble.test.ts`, `FCS.landing.test.ts`.
- `<Module>.integration.test.ts` for multi-component runs: `src/renderer/network/MultiplayerSession.integration.test.ts`.
- Descriptive, behaviour-named files also appear for cross-cutting regressions: `combatFixes.test.ts`, `TurnRateRegression.test.ts`, `GLimiterStability.test.ts`, `controlsReference.test.ts`.

**Structure:**
```
src/
├── main/lanIp.ts
├── main/lanIp.test.ts                         # co-located unit test
├── renderer/physics/GroundImpact.ts
├── renderer/physics/GroundImpact.test.ts
├── renderer/physics/GroundImpact.takeoff.test.ts
├── renderer/network/MultiplayerSession.integration.test.ts
├── server/GameServer.ts
├── server/GameServer.test.ts
├── shared/network/validation.ts
├── shared/network/validation.test.ts
└── test/                                      # shared helpers, not tests
    ├── canvasStub.ts
    └── sessionServer.ts
```

Counts: 103 test files under `src/` (tracked `*.test.ts`) at the time of analysis, spread across `src/renderer/` (physics, scene, weapons, avionics, entities, mission, network, audio, input, ui, data, persistence, systems, ai), `src/main/`, `src/server/` and `src/shared/`.

## Test Structure

**Suite Organization:**
Each file imports the Vitest primitives explicitly, then declares one top-level `describe` per exported unit, with nested `describe` blocks for sub-topics. Tests are `it(...)` (761 `it` calls; the `test(` form is not used).

```typescript
// src/renderer/physics/GroundImpact.test.ts
import { describe, it, expect } from 'vitest'
import {
  terrainGradient,
  terrainImpactSpeedMS,
  isLethalGroundContact,
  BELLY_MAX_GROUND_SPEED_MS,
} from './GroundImpact'

describe('terrainImpactSpeedMS', () => {
  it('equals the sink rate on flat ground, so landing grading is unchanged', () => {
    expect(terrainImpactSpeedMS([80, 0, 3.2], 0, 0)).toBeCloseTo(3.2)
  })
  // ...
})
```

**Patterns:**
- **Setup helper per file:** a local `setup()` factory returns the objects under test, rather than shared `beforeEach` state. From `src/renderer/entities/EntityManager.kills.test.ts`:
  ```typescript
  function setup() {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    const em = new EntityManager(scene, player)
    const announced: string[] = []
    em.onEnemyDestroyed = name => announced.push(name)
    return { scene, player, em, announced }
  }
  ```
- **Shared base fixture via spread:** cases override one field of a common object:
  ```typescript
  const base = { impactSpeedMS: 0, groundSpeedMS: 70, rollDeg: 0, gearOk: true }
  expect(isLethalGroundContact({ ...base, impactSpeedMS: 2.5 })).toBe(false)
  ```
- **Named constants for timing:** `const DT = 1 / 60` in the entity tests; `const FAR_AWAY: [number, number, number] = [150_000, 0, -5000]`.
- **Doc-comment the scenario:** a `//` comment states the physical setup when numbers are non-obvious: `// Level at 250 m/s north into a 20° up-slope.`
- **Lifecycle hooks:** `beforeEach` and `afterEach` are used where state must be reset between tests, e.g. `src/renderer/audio/AudioManager.test.ts` (imports `afterEach, beforeEach, describe, expect, it, vi`). Only 2 test files use `vi.mock`, and few use lifecycle hooks, so prefer a per-test `setup()` helper.

**Assertion style:**
- Numeric results with physics tolerance: `toBeCloseTo(value)` or `toBeCloseTo(value, 1)` for decimal precision.
- Booleans are asserted with `toBe(true)` / `toBe(false)`.
- Range checks for plausibility sweeps: `expect(m.rollTo90Sec).toBeGreaterThan(0.2)`; loop over the full roster with `for (const m of roster) { ... }` (`src/renderer/data/aircraft/handling.test.ts`).
- Regex matching for human-readable strings: `expect(handlingSummary(f22, roster)).toMatch(/roll/)`.
- Test names describe the *behaviour and reason*, not the implementation: `'survives a hard landing that only collapses the gear'`, `'refuses self-attributed kills and unknown killers'`, `'keeps session traffic private until admission, including during probes'`.

## Mocking

**Framework:** Vitest (`vi`).

**Usage levels (in order of preference):**

1. **Prefer real objects.** Physics, data and entity tests construct real `THREE.Scene`, real aircraft (`new PlayerAircraft(F16C, [], scene, true, false)`), and real modules. Most of the 52 test files containing `describe`/`it` do not mock anything.

2. **Injected fakes via explicit seams.** Use the test hook exported from the module instead of a module mock. Example: `setStorageBackend(backend)` in `src/renderer/persistence/Storage.ts` takes a `KVBackend` (a Map-backed fake). Use `setStorageBackend(null)` to restore the default.

3. **`vi.stubGlobal` for browser globals.** `src/renderer/audio/AudioManager.test.ts` replaces `AudioContext` with a fake class using `vi.stubGlobal('AudioContext', class { ... })`, and builds a `fakeNode()` that implements only the Web Audio members the code calls (gain, frequency, connect, start, stop).

4. **`vi.mock` module mocks.** Reserved for replacing a heavy collaborator. Seen in `src/server/GameServer.test.ts`, which mocks `'../ai/AIBrain'` with an async factory:
   ```typescript
   vi.mock('../ai/AIBrain', async () => {
     // ...
   })
   ```
   Note that the same module path appears in two `vi.mock` calls in the same file; keep the factories consistent if editing.

**Fake doubles pattern:** Minimal structural fakes that implement only what the code under test calls, typed as `unknown` at the boundary, not full interface clones (see `fakeNode(): unknown` in `src/renderer/audio/AudioManager.test.ts`).

**Timers:** Fake timers are rare (2 files use `useFakeTimers`). Timing-sensitive code is tested by advancing a fixed `dt` in a loop (`DT = 1 / 60`) rather than by real time.

**What to Mock:**
- Browser APIs the Node environment lacks: `AudioContext`, `localStorage` (via `setStorageBackend`), and the 2D canvas (already globally stubbed in `src/test/canvasStub.ts`).
- Heavy AI or I/O collaborators when a test is about wiring, not behaviour (`AIBrain` in `GameServer.test.ts`).

**What NOT to Mock:**
- Flight physics, damage, ballistics and aircraft data. These are pure and fast; test them with real values and assert against physical expectations.
- Entity and weapon construction. The `canvasStub` exists precisely so that real `Aircraft`/`ThrusterEffect` construction works under Node without mocking those classes.
- Network validation and serialization (`src/shared/network/validation.ts`, `serialization.ts`). Test with real payloads, including malformed ones.

## Fixtures and Factories

**Test Data:**
- Aircraft and scenario data come from the real catalogs, not fixtures: `AIRCRAFT_ROSTER.find(s => s.id === 'f22')!` (`src/renderer/data/aircraft/handling.test.ts`). Use the `!` non-null assertion only in tests, after confirming the id exists in the catalog. Production code must not use `!` for this.
- Session servers for network tests are built by a helper: `startTestSession(opts)` in `src/test/sessionServer.ts` starts a `createGameServer` on `127.0.0.1` with port `0`, retrying until the OS returns a browser-compatible port (`isValidSessionPort`), and sets `heartbeatIntervalMs: 60_000` so heartbeats do not interfere with the test.
- Inline literal payloads are preferred over shared fixture files. There is no `__fixtures__` or `fixtures/` directory.

**Location:**
- Shared helpers: `src/test/`.
- Per-test data: defined inline at the top of the test file or inside `setup()`.

## Coverage

**Requirements:** None enforced. No coverage threshold appears in `vitest.config.ts` or CI.

**View Coverage:**
```bash
npx vitest run --coverage     # requires @vitest/coverage-v8, which is not in devDependencies
```
Coverage tooling is not installed. Add `@vitest/coverage-v8` before relying on coverage output.

## Test Types

**Unit Tests (majority):**
- Pure functions and deterministic systems: `physics/`, `data/`, `utils/`, `shared/network/`, `persistence/`, `ui/HUDElements/`.
- Each file checks a few representative cases plus one regression case named after the bug it prevents (e.g. "destroys a fast gear-up contact even with no sink").
- Expected values use physical reasoning (`Math.tan(20 * Math.PI / 180)`), so the test documents the intent rather than replaying the implementation.

**Integration Tests:**
- Limited to `src/renderer/network/MultiplayerSession.integration.test.ts` and `src/server/GameServer.test.ts`, which run a real WebSocket server on `127.0.0.1` (via `startTestSession`) and connect clients.
- `src/server/GameServer.test.ts` connects real clients with the `ws` package (`import { WebSocket } from 'ws'`) and uses `beforeEach`/`afterEach` for lifecycle. Keep ports ephemeral (`port: 0`) so parallel runs do not collide.
- `src/renderer/network/probeServer.test.ts` and `src/renderer/network/interpolationDelay.test.ts` cover network timing rules without a live server where possible.

**Scenario / regression tests:**
- Files named after a mission or behaviour: `src/renderer/mission/scenarioEngagement.test.ts`, `src/renderer/mission/Approach.test.ts`, `src/renderer/physics/GLimiterStability.test.ts`, `src/renderer/physics/PerformanceEnvelope.test.ts`. These exercise a whole flight envelope and assert it stays within limits.

**E2E Tests:** Not used. No Playwright, Spectron or Electron test harness is configured. Electron-specific behaviour (main process windows, IPC) is not under automated test.

**Typecheck as a test:** `npm run typecheck` runs `tsc --noEmit` against both `tsconfig.json` (renderer and shared) and `tsconfig.node.json` (main, preload, server). It is part of `npm run ci`, so type errors fail the pipeline the same way a failing test does.

## Common Patterns

**Async Testing:**
Tests that await a server or socket use `async` callbacks and `await` each step; teardown closes the server in a `finally` or `afterEach`:
```typescript
const server = await startTestSession()
try {
  // ... connect clients, assert on relayed messages
} finally {
  await server.close()
}
```
Close servers and sockets so the process exits. `startTestSession` returns a `GameServer` whose `close()` must be awaited.

**Error Testing:**
Assert that malformed or forbidden input is ignored rather than thrown, because the production code's contract is to drop it:
```typescript
it('refuses self-attributed kills and unknown killers', async () => { /* ... */ })
it('relays validated state to other peers and drops malformed state', async () => { /* ... */ })
```
For pure validators, assert the sanitised output (`sanitizeCallsign`, `sanitizePreflight`) rather than expecting an exception.

Use `expect(() => fn()).toThrow(...)` only where the production code intentionally throws (e.g. `startTestSession` when no valid port is available).

**Callback capture:**
Observe events by assigning a callback on the object and collecting values into an array, as in `em.onEnemyDestroyed = name => announced.push(name)`. Prefer this to spies when only the payload order matters.

## Guidance for New Tests

- Place the test next to the module, named `<Module>.test.ts`; add a topic suffix when the module already has a suite.
- Import `describe`, `it`, `expect` (and `vi`/`beforeEach` only when needed) from `vitest` explicitly. `globals` is off.
- Use a `setup()` factory for object graphs; use real catalogs and physics constants.
- Use `setStorageBackend` or `vi.stubGlobal` for browser globals; do not mock the physics or entity classes under test.
- Assert floats with `toBeCloseTo`; assert names that state the behaviour and the reason.
- Run `npm run ci` before claiming a change is done; it covers typecheck, lint and tests together.

---

*Testing analysis: 2026-12-16*
