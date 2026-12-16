---
last_mapped_commit: 0d9a857e9147be410cc36c4fb5328c80ea2790b8
last_mapped_at: 2026-12-16
---
# Coding Conventions

**Analysis Date:** 2026-12-16

## Naming Patterns

**Files:**
- Classes and stateful systems use PascalCase file names matching the export: `src/renderer/weapons/GunSystem.ts` (`export class GunSystem`), `src/renderer/weapons/BombSystem.ts`, `src/renderer/entities/EntityManager.ts`.
- Pure helper and utility modules use camelCase file names: `src/renderer/mission/multiplayerSpawn.ts`, `src/renderer/ui/pilotText.ts`, `src/renderer/utils/MathUtils.ts` is the PascalCase exception for a utility module. Roughly 208 `.ts` files are PascalCase and 67 are camelCase.
- Aircraft data modules are lowercase identifiers: `src/renderer/data/aircraft/f16c.ts`, `src/renderer/data/aircraft/mig29.ts`, with the registry in `src/renderer/data/aircraft/catalog.ts`.
- Test files are co-located and named `<Module>.test.ts` (e.g. `src/renderer/physics/GroundImpact.test.ts`). Behaviour-scoped suffixes are used for focused suites: `EntityManager.kills.test.ts`, `GroundImpact.takeoff.test.ts`, `GameServer.test.ts`, `MultiplayerSession.integration.test.ts`.
- Renderer entry points: `src/renderer/main.ts`, `src/renderer/App.ts`, `src/renderer/FlightSession.ts`. Electron main process: `src/main/index.ts`.

**Functions:**
- camelCase for functions and factories: `terrainImpactSpeedMS`, `isLethalGroundContact`, `measureHandling`, `readJSON`, `writeJSON`, `setStorageBackend`.
- Factory functions use the `create` prefix: `createGameServer` in `src/server/GameServer.ts`, and 12 `export function create*` declarations across `src/`.
- Predicates use `is`/`has` prefixes: `isTeam`, `isValidSessionPort` (`src/renderer/network/MultiplayerTypes.ts`), `isLethalGroundContact`.
- Unit suffixes are part of the name and written in all caps where they are abbreviations: `terrainImpactSpeedMS`, `turnRateDegS`, `rollTo90Sec`, `approachKts`. Follow this for any new physics quantity.

**Variables:**
- camelCase for locals and module-level state. Module-level constants use SCREAMING_SNAKE_CASE: `MAX_SAVED_SERVERS`, `DEFAULT_SETTINGS`, `DEFAULT_SESSION_PORT`, `BELLY_MAX_GROUND_SPEED_MS`, `LOCAL_PLAYER_SOURCE_ID` (`src/renderer/entities/EntityManager.ts`), `NAMESPACE` in `src/renderer/persistence/Storage.ts`.
- Storage keys are plain lowercase strings: `const KEY = 'settings'` in `src/renderer/persistence/Settings.ts`.
- Private class fields are mostly plain names; 21 non-test occurrences use a leading underscore (`private _`). Prefer no underscore in new code unless matching the surrounding class.
- Unused parameters and variables must be prefixed with `_` to satisfy the lint rule (`argsIgnorePattern: '^_'`).

**Types:**
- PascalCase for interfaces, type aliases and classes. `export interface PilotSettings`, `export interface SavedServer`, `export type LoadoutMap`, `export type Team` (`src/renderer/network/MultiplayerTypes.ts`).
- Prefer `interface` for object shapes (226 `export interface` declarations versus 82 `export type`). Use `type` for unions, mapped shapes and `Record` aliases.
- Shared string-literal unions are used instead of enums. `PostFXQuality`, `TimeOfDayPreset`, `WeatherPreset` are imported as type-only symbols.
- Generic type-only imports are written with `import type { ... }` or inline `type` modifiers: `import { DEFAULT_SESSION_PORT, DEFAULT_TEAM, isTeam, isValidSessionPort } from ...` next to `import type { Team } ...`.

## Code Style

**Formatting:**
- No Prettier or Biome config is present. Formatting is de facto: 2-space indentation, single quotes for strings and imports (1649 single-quoted import lines versus 12 double-quoted), trailing commas in multi-line literals and parameter lists.
- Semicolons are optional. The codebase is mostly semicolon-free (only about 45 non-test files end statements with `;`, and the majority of import lines have no terminator). Match the style of the file you are editing rather than reformatting it.
- Use `const` by default. Parentheses are omitted on single-arg arrow callbacks in some files (`em.onEnemyDestroyed = name => announced.push(name)`) and included in others; both are accepted.
- Numeric separators are used for large literals: `150_000`, `60_000` (see `src/test/sessionServer.ts`).

**Linting:**
- Tool: ESLint 10 flat config at `eslint.config.mjs`, with `@typescript-eslint/parser` and `@typescript-eslint/eslint-plugin`. Scope is `src/**/*.ts` (the `npm run lint` script runs `eslint src`).
- Enforced rules:
  - `@typescript-eslint/no-explicit-any`: error. Only 3 non-test occurrences exist in `src/`; do not add new ones (use `unknown` and narrow).
  - `eqeqeq`: error, always. Use `===` and `!==`.
  - `no-console`: warn, but `warn`, `error` and `log` are allowed. Prefer `console.warn` with a bracketed tag, e.g. `console.warn(\`[Audio] Missing sound file ${file}; synthesis fallback active.\`)` in `src/renderer/audio/AudioManager.ts`.
  - `@typescript-eslint/no-unused-vars`: warn, with `^_` ignored for args and vars.
  - `no-restricted-globals`: error for legacy debug globals `_fsimEjectPressed`, `_fsimEnemies`, `_fsimGPWSEvent`. Use `controls.ejectRequested`, pass enemies to `AudioManager.update()`, and use `PlayerAircraft.setOnGPWSEvent()` respectively.
- No `eslint-disable` comments exist anywhere in `src/`. Do not introduce them without a strong reason.
- TypeScript strictness: `tsconfig.json` (renderer) enables `strict` and `noUncheckedIndexedAccess`, so indexed access yields `T | undefined` and must be narrowed. `tsconfig.node.json` (main, preload, server) enables `strict` without `noUncheckedIndexedAccess`.
- Zero `@ts-ignore` or `@ts-expect-error` directives exist in `src/`. Fix types rather than suppressing them.

## Import Organization

**Order (observed):**
1. Third-party packages: `import * as THREE from 'three'`, `import { describe, it, expect } from 'vitest'`.
2. Relative sibling/local imports, usually grouped next to each other.
3. Type-only imports, often placed after value imports from the same area (`import type { WeatherPreset } from '../physics/WeatherPresets'`).
4. Shared cross-process modules from `src/shared/` are imported via relative paths, e.g. `import { sanitizeCallsign } from '../../shared/network/validation'`.

There is no enforced import sorter. Keep imports at the top of each file, after the header doc comment.

**Path Aliases:**
- `tsconfig.json` declares `"@/*": ["src/renderer/*"]`, but source files use relative imports (`'../data/aircraft/catalog'`). Do not introduce `@/` imports unless the surrounding module already uses them; relative paths are the norm.
- Barrel files are rare. Import from the defining module directly (for example, `src/renderer/network/MultiplayerTypes.ts`, not a re-export index).

## File Header Comments

Most source files open with a block comment (`/** ... */`) explaining the module's purpose and any non-obvious constraint, before the imports. Examples: `src/renderer/persistence/Settings.ts`, `src/renderer/persistence/Storage.ts`, `src/renderer/entities/EntityManager.kills.test.ts`. Write the header to say *why* the module exists and what invariant it protects. Keep it accurate to current behaviour; do not add history or "previously" wording.

## Error Handling

**Patterns:**
- Persistence and browser-API access is wrapped in `try/catch` and degrades to a fallback rather than throwing. `readJSON` returns the supplied `fallback` on any failure; `backend()` in `src/renderer/persistence/Storage.ts` returns `null` when `localStorage` is unavailable. Follow this pattern for any new storage or environment-dependent access:
  ```typescript
  export function readJSON<T>(name: string, fallback: T): T {
    const b = backend()
    if (!b) return fallback
    try {
      const raw = b.getItem(NAMESPACE + name)
      if (raw === null) return fallback
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  }
  ```
- Use optional catch binding (`catch {`) when the error value is not used.
- Validation of untrusted network input returns a boolean or sanitised value rather than throwing. `sanitizeCallsign` (`src/shared/network/validation.ts`) and `sanitizePreflight` (`src/renderer/data/preflight.ts`) normalise input; `GameServer` drops malformed state silently and is covered by tests such as "relays validated state to other peers and drops malformed state" (`src/server/GameServer.test.ts`).
- Throw `Error` only for programmer or setup errors that should halt the process, e.g. `throw new Error('No browser-compatible ephemeral port was allocated')` in `src/test/sessionServer.ts`.
- Fatal startup failures in the Electron main process are reported with `console.error` (`src/main/index.ts`).
- Only 6 `catch (` blocks exist outside tests. Prefer returning a safe default over adding new try/catch blocks in simulation code.

## Logging

**Framework:** `console` (no logging library).

**Patterns:**
- Use bracketed subsystem tags at the start of messages: `[Audio] ...`. Keep the tag consistent with the module name.
- `console.warn` for recoverable degradation (missing asset, decode failure with synthesis fallback). `console.error` for failures that break a feature (main process startup).
- Do not log per-frame. Simulation and render loops must stay silent.
- Avoid `console.log` in new code; it is allowed by lint but only 6 instances exist outside tests.

## Comments

**When to Comment:**
- Explain *why* a non-obvious constant or rule exists. Examples from the codebase: the comment above `MAX_SAVED_SERVERS` ("Keeps a stray list in localStorage from growing without bound"), and the comment on the `FAR_AWAY` test constant ("Beyond the AI sim-cull range, so a long dt advances the clock without flying it").
- Document physics and units inline: `// Level at 250 m/s north into a 20° up-slope.`
- Use `// ---` or `// ===` divider comments sparingly to separate sections in long files (about 10 occurrences).

**JSDoc/TSDoc:**
- Exported interfaces, types and functions carry `/** ... */` doc comments, often one or two sentences. Interface fields frequently have their own short `/** */` comment (see `PilotSettings` in `src/renderer/persistence/Settings.ts`).
- Test hooks are labelled as such: `/** Test hook — swap in a Map-backed fake. Pass \`null\` to restore \`localStorage\`. */` in `src/renderer/persistence/Storage.ts`.

## Function Design

**Size:** Physics and system methods can be long (flight model, weapons). Prefer extracting pure helpers (`terrainGradient`, `isLethalGroundContact`) that are exported and unit-tested, and keep the stateful class as an orchestrator.

**Parameters:**
- Use positional parameters for short, obvious arguments (`terrainImpactSpeedMS(velocity, slope, extra)`).
- Use a single options object for functions with several related fields, e.g. `isLethalGroundContact({ impactSpeedMS, groundSpeedMS, rollDeg, gearOk })` and `startTestSession(opts: Partial<Parameters<typeof createGameServer>[0]>)`.
- Default parameter values are used instead of null-checks: `opts = {}`.

**Return Values:**
- Return plain objects for multi-value results (`{ dhdN, dhdE }` from `terrainGradient`).
- Lookups that may miss (e.g. `getAircraftById` in `src/renderer/data/aircraft/catalog.ts`) are typed so callers must narrow the result before use.
- Factories return a handle object with methods and `close()` (e.g. `GameServer`).

## Module Design

**Exports:**
- Named exports only. `default` exports are not used in `src/` (0 occurrences). Use `export function`, `export const`, `export class`, `export interface`.
- Classes are the dominant pattern for stateful subsystems: 113 `export class` declarations, such as `GunSystem` (`src/renderer/weapons/GunSystem.ts`), `EntityManager` (`src/renderer/entities/EntityManager.ts`), `AudioManager` (`src/renderer/audio/AudioManager.ts`).
- Data catalogs are plain `const` arrays or objects (`AIRCRAFT_ROSTER` in `src/renderer/data/aircraft/catalog.ts`, `DEFAULT_SETTINGS`).

**Barrel Files:** Not used as a convention. Import from the defining file.

**Test seams:**
- Inject fakes through explicit setters rather than module mocks where possible: `setStorageBackend(backend)` in `src/renderer/persistence/Storage.ts`.
- Expose test-only behaviour with a labelled comment (see Comments above) rather than a separate test build.

## Cross-Process and Shared Code

- `src/shared/` holds code used by both the renderer and the server/main process (`src/shared/network/validation.ts`, `src/shared/network/Formation.ts`). Keep it free of DOM and Electron imports.
- Wire-protocol validation belongs in `src/shared/network/` so the client and `src/server/GameServer.ts` share one implementation.
- Globals that existed for debugging are forbidden by the lint config (see Linting). New cross-module signalling goes through explicit callbacks such as `PlayerAircraft.setOnGPWSEvent()`.

---

*Convention analysis: 2026-12-16*
