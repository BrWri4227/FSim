---
phase: 03-dogfight-ai-difficulty-tiers
status: passed
covered_digest: v4:sha256:68d9bf2b1fd1e542eebc025d273a458b34a02b59254a453c8babd12288696e14
covered_files:
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-01-PLAN.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-01-SUMMARY.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-02-PLAN.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-02-SUMMARY.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-03-PLAN.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-03-SUMMARY.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-04-PLAN.md
  - .planning/phases/03-dogfight-ai-difficulty-tiers/03-04-SUMMARY.md
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/ai/AIAircraft.ts
  - src/renderer/ai/AIBrain.ts
  - src/renderer/ai/AISkillProfiles.test.ts
  - src/renderer/ai/AISkillProfiles.ts
  - src/renderer/ai/behaviors/BVREngage.ts
  - src/renderer/ai/behaviors/WVREngage.test.ts
  - src/renderer/ai/behaviors/WVREngage.ts
  - src/renderer/entities/EntityManager.combatEvents.test.ts
  - src/renderer/entities/EntityManager.ts
  - src/renderer/entities/EntityManager.wingmen.test.ts
  - src/renderer/mission/ScenarioSpawner.ts
  - src/renderer/persistence/Settings.test.ts
  - src/renderer/persistence/Settings.ts
  - src/renderer/physics/Ballistics.ts
  - src/renderer/physics/TurnRateRegression.test.ts
  - src/renderer/ui/MissionSelectScreen.ts
  - src/renderer/ui/PilotOptions.ts
  - src/renderer/weapons/GunSystem.ts
human_verification:
  - test: "Fly a close-range 1v1 on Rookie and Ace"
    expected: "The bandit stays engaged through the merge, uses short gun bursts, responds to threats and returns to the fight. The two tiers behave differently on the same airframe."
  - test: "Change AI difficulty from Pilot Settings and Mission Select"
    expected: "Both selectors show the same saved tier after navigation and relaunch. A solo sortie and retry use the selected tier."
  - test: "Fly with two wingmen and multiple bandits"
    expected: "Engaging wingmen sort visible threats and call Fox 2, Guns or Splash one after the corresponding action. Cover and Rejoin still work."
---

# Phase 3 Verification

| Requirement | Automated evidence |
| --- | --- |
| AI-01, AI-02 | The brain crosses into visual engagement, stays through the hysteresis band, exits beyond it, and selects each pursuit mode in a controlled geometry. |
| AI-03, AI-04 | The live brain requests a bounded burst and aborts when alignment is lost. Separate gun and missile threat tests exercise defense and terrain regressions remain green. |
| AI-05 | The AI still calls shared aircraft integration. A sustained-window F-16 fixture compares it with the player and checks the airframe bound. The broader roster suite checks the shared flight model. |
| AI-06, AI-07 | Profile and settings suites verify saved and malformed values, the authored override, a seeded decision difference, and identical airframe and damage inputs. Screen behavior and solo retry passed live acceptance. |
| AI-08 | Wingman integration tests verify visible sorting, command priority and single Fox 2, Guns and Splash one calls for the corresponding events. |

Final typecheck, lint, all 1,372 tests in 127 files, and the Electron production build passed. The first full run exceeded the five-second countermeasure test timeout. The full rerun with three workers passed without changing the timeout.

All three live acceptance checks passed.
