---
phase: 02-hits-that-register
plan: "04"
status: complete
requirements-completed: [HIT-07]
---

# Shooter attribution

Gun rounds store the canonical owner at release and use it when emitting HIT. Player loss uses the same EntityManager credit policy as other aircraft. Ground loss feedback now requires local-player credit, while scenario completion still tracks destroyed objective units. The production kill event is named DESTROYED.

Regression coverage includes a wingman gun hit leading to one credited bandit loss, a live SAM launch and HIT, and AAA/SAM credit through the common event contract. AAA has no live firing implementation in this phase. Seven focused suites passed 77 tests.
