---
phase: 02-hits-that-register
plan: "02"
status: complete
requirements-completed: [HIT-02]
---

# Closest-approach missile contacts

The missile update tests simulated contacts on the integrated step. The aircraft path uses the designated target when available and eligible enemies when no target resolves. Static ground targets use the same swept resolver. Contact moves the impact to the closest point and terminates the missile before terrain impact or expiry can process it again. The existing ground arming delay and strict radius edge remain in effect.

The coasting and ground pass-through regressions now pass. The ground geometry control uses a target-free update to measure the unobstructed segment. The three focused suites passed 43 tests.
