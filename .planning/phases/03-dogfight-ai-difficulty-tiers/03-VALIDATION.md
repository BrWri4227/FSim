---
phase: 03
slug: dogfight-ai-difficulty-tiers
status: complete
nyquist_compliant: false
wave_0_complete: false
---

# Phase 3 Validation

| Plan | Requirements | Targeted verification |
| --- | --- | --- |
| 03-01 | AI-01, AI-02, AI-05 | `npx vitest run src/renderer/ai/behaviors/WVREngage.test.ts src/renderer/physics/TurnRateRegression.test.ts src/renderer/physics/FlightControlLaws.test.ts src/renderer/ai/TerrainAvoidance.test.ts` |
| 03-02 | AI-03, AI-04 | `npx vitest run src/renderer/ai/behaviors/WVREngage.test.ts src/renderer/physics/Ballistics.test.ts src/renderer/weapons/GunSystem.test.ts src/renderer/ai/TerrainAvoidance.test.ts` |
| 03-03 | AI-06, AI-07 | `npx vitest run src/renderer/ai/AISkillProfiles.test.ts src/renderer/persistence/Settings.test.ts src/renderer/ai/behaviors/WVREngage.test.ts src/renderer/physics/TurnRateRegression.test.ts src/renderer/entities/EntityManager.wingmen.test.ts` |
| 03-04 | AI-08 | `npx vitest run src/renderer/entities/EntityManager.wingmen.test.ts src/renderer/entities/EntityManager.combatEvents.test.ts src/renderer/ai/behaviors/WVREngage.test.ts src/renderer/FlightSession.test.ts` |

Run each targeted suite after its implementation task, then run `npm run ci` and `npm run build` after integration.

## Manual acceptance

- Fly the same 1v1 on Rookie and Ace, checking visible pursuit, burst discipline, reaction and re-engagement.
- Change AI difficulty from each screen using keyboard navigation, relaunch the game, and check the persisted selection and a mission retry.
- Fly with two wingmen and two bandits. Observe stable sorting and one appropriate radio call per actual gun burst, IR launch or credited kill. Confirm cover and rejoin still work.

The user confirmed all three live acceptance checks.
