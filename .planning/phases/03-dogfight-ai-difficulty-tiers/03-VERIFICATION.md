---
phase: 03-dogfight-ai-difficulty-tiers
status: human_needed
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
| AI-06, AI-07 | Profile and settings suites verify saved and malformed values, the authored override, a seeded decision difference, and identical airframe and damage inputs. Screen behavior is checked live in UAT. |
| AI-08 | Wingman integration tests verify visible sorting, command priority and single Fox 2, Guns and Splash one calls for the corresponding events. |

Final typecheck, lint, all 1,372 tests in 127 files, and the Electron production build passed. The first full run exceeded the five-second countermeasure test timeout. The full rerun with three workers passed without changing the timeout.
