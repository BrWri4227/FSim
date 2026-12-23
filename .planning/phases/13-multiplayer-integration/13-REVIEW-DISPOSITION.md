---
phase: 13
review: 13-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: fixed
    title: "A flight left up from the last scenario keeps the battlefield and breaks the next match"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "Outside a live match, Ground War units cannot be destroyed and only the battlefield owner takes ground fire"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "Gun bursts received in the lobby are all fired at once on the next launch"
  - id: IN-01
    severity: info
    disposition: fixed
    title: "A launch flag can be lost when two ground-fire frames arrive between ticks"
open: 0
total: 4
recorded: 2026-12-23T22:12:26Z
---

# Phase 13 code review disposition

| Finding | Severity | Disposition | Source |
|---|---|---|---|
| CR-01 | critical | fixed | `e7a4a67`: Such a flight returns to the lobby when a match with another scenario starts. Test: `OtherMission.integration.test.ts` |
| WR-01 | warning | fixed | `e7a4a67`: Air defences run only in a live match. The units still cannot be destroyed before it. Test: `OtherMission.integration.test.ts` |
| WR-02 | warning | fixed | `e7a4a67`: The held fire is dropped at launch. Test: `OtherMission.integration.test.ts` |
| IN-01 | info | fixed | `e7a4a67`: The flag is carried over. Test: `OtherMission.integration.test.ts` |
