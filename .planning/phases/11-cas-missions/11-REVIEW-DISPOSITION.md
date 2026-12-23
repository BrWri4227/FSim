---
phase: 11
review: 11-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: fixed
    title: "Continue Flying after leaving during the final report ends the sortie again at once"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "A pilot who ejects and then aborts is awarded the win"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "Raising time acceleration while a report plays cuts it off"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "Destroying a first-tasking defence on the second tasking is reported as No effect"
  - id: WR-04
    severity: warning
    disposition: fixed
    title: "The first 9-line can start after its targets are destroyed"
  - id: WR-05
    severity: warning
    disposition: fixed
    title: "An enemy round that destroys a friendly truck fails the mission as fratricide"
  - id: IN-01
    severity: info
    disposition: dismissed
    title: "casLaunchIssue rechecks what buildCasMission enforces"
open: 0
total: 7
recorded: 2026-12-23T15:48:49Z
---

# Phase 11 code review disposition

All fixes are in `6cabe1e`. Each has a regression test that failed without it.

| ID | Severity | Disposition | Source |
|---|---|---|---|
| CR-01 | Critical | fixed | `continueFlying` clears the abort request. |
| WR-01 | Warning | fixed | An abort with the win held records the loss if the pilot is out of the jet. |
| WR-02 | Warning | fixed | Playback limits count down in real seconds at the current rate. |
| WR-03 | Warning | fixed | Enemy ids are kept across taskings. |
| WR-04 | Warning | fixed | A held brief is not started once every target is down. |
| WR-05 | Warning | fixed | A friendly death credited to an enemy no longer fails the mission. This was a judgement: CAS-04 says "fratricide", so only the pilot's own fire counts. |
| IN-01 | Info | dismissed | Kept as the second layer the 11-03 threat model asks for; its comment now says so. |

A map check in the packaged game found one more defect, also fixed in `6cabe1e`: INGRESS and EGRESS overlapped when the offset was left.
