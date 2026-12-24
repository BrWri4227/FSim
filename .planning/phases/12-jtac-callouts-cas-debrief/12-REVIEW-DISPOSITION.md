---
phase: 12
review: 12-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "A laser bomb released with the pod on a defence is free of all judging, even when it destroys a briefed target"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "On a friendly-kill failure, the damage check-fire can be lost entirely, and is always clipped"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "JTAC attack calls now hold back or drop the incoming-missile warning"
  - id: WR-04
    severity: warning
    disposition: fixed
    title: "\"Released after abort\" can be charged before the abort could be heard"
open: 0
total: 4
recorded: 2026-12-24T04:03:37Z
---

# Phase 12 code review disposition

All fixes are in `d6d4285`. Each has a regression test that failed before the fix.

| ID | Severity | Disposition | What changed |
|---|---|---|---|
| WR-01 | Warning | fixed | Damage to a briefed target now outweighs the pod lock at release. A miss on the target area with the pod still on a defence stays exempt, in the pilot's favour. |
| WR-02 | Warning | fixed | The failure debrief waits for the check-fire, up to 3 s longer. Damage to a friendly withdraws a near-miss check-fire, so the damage call is not queued behind it. |
| WR-03 | Warning | fixed | JTAC attack calls have their own rank, `attack`, below `urgent`. A missile warning cut off by an abort or check-fire is said again while a missile is inbound. A JTAC attack call that the missile warning cuts off is not repeated; the debrief still lists the mistake. |
| WR-04 | Warning | fixed | The two-second grace counts real seconds under time acceleration, and an abort cut off before it is up counts for nothing. |

The review also asked whether mistakes can still be called after the verdict on Continue Flying. No new ones can: the record is frozen and every target is down. A call already on the air or queued at the verdict finishes afterwards.
