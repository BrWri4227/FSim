---
phase: 02
slug: hits-that-register
status: human_needed
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-17
---

# Phase 2 Validation Strategy

**Baseline commands** `npm run ci` and `npm run build`. Run targeted Vitest commands after each task.

| Plan | Requirements | Automated command | Status |
| --- | --- | --- | --- |
| 02-01 | HIT-01 | `npx vitest run src/renderer/combat/HitResolver.test.ts src/renderer/combat/combatBoundary.test.ts src/renderer/weapons/GunSystem.test.ts src/renderer/weapons/GunSystem.tunnelling.test.ts` | Automated checks passed |
| 02-02 | HIT-02 | `npx vitest run src/renderer/weapons/MissileSystem.passThrough.test.ts src/renderer/weapons/Warhead.test.ts src/renderer/weapons/combatFixes.test.ts` | Automated checks passed |
| 02-03 | HIT-03, HIT-04, HIT-05, HIT-06 | `npx vitest run src/renderer/weapons/GunSystem.test.ts src/renderer/weapons/MissileSystem.oneShotKill.test.ts src/renderer/systems/DamageModel.test.ts src/renderer/physics/FlightModel.test.ts src/renderer/scene/DamageVisuals.test.ts` | Automated checks passed |
| 02-04 | HIT-07 | `npx vitest run src/renderer/FlightSession.test.ts src/renderer/entities/EntityManager.kills.test.ts src/renderer/entities/EntityManager.combatEvents.test.ts src/renderer/battlefield/AirDefence.test.ts` | Automated checks passed |
| 02-05 | HIT-09, HIT-10 | `npx vitest run src/renderer/FlightSession.freeFlightDeath.test.ts src/renderer/FlightSession.test.ts src/renderer/input/InputManager.gamepadKeyboard.test.ts` | Automated checks passed |

## Manual checks

- In a single-player 1v1, compare a snapshot with a sustained burst, including a crossing pass. Observe damage and degraded handling before loss.
- Compare simulated solid and glancing contacts. Verify visible fire, smoke and fuel effects on a damaged aircraft.
- Check player and AI attribution in sortie results. Observe one loss and one credit per target.
- Die in free flight and a single-player mission, restart each, then fly with the keyboard while a pad remains connected.

## Sign-off

Execution records the focused and full-suite results. Manual acceptance remains pending until the scenarios above are observed.
