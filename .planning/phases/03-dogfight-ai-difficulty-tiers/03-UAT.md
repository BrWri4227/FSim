---
status: complete
phase: 03-dogfight-ai-difficulty-tiers
source: [03-VERIFICATION.md]
started: "2026-12-17"
updated: "2026-12-17T19:16:18.9935915Z"
---

## Current Test

All tests completed.

## Tests

### 1. Fly a close-range 1v1 on Rookie and Ace
expected: The bandit stays engaged through the merge, uses short gun bursts, responds to threats and returns to the fight. The two tiers behave differently on the same airframe.
result: pass

### 2. Change AI difficulty from Pilot Settings and Mission Select
expected: Both selectors show the same saved tier after navigation and relaunch. A solo sortie and retry use the selected tier.
result: pass

### 3. Fly with two wingmen and multiple bandits
expected: Engaging wingmen sort visible threats and call Fox 2, Guns or Splash one after the corresponding action. Cover and Rejoin still work.
result: pass

## Summary

total: 3
passed: 3
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps
