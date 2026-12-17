---
phase: 02-hits-that-register
plan: "01"
status: complete
requirements-completed: [HIT-01]
---

# Moving-target gun contacts

GunSystem now tests the round segment in the target's moving frame and uses the target centre at contact for zone classification. Aircraft motion is estimated from the current velocity over the update interval. Resolver calls with no interval retain stationary behavior. Destroyed targets are skipped and target list order is preserved.

The high-closure repro now passes and asserts one callback and one HIT event. The four focused suites passed all 60 tests.
