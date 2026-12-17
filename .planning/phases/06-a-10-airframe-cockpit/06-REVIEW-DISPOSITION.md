---
phase: 06
review: 06-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: open
    title: "The server accepts `a10c`, so \"single-player only\" is enforced only by the lobby UI"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "The \"no radar\" jet still has a working radar"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "The FLIR page says NO POD FITTED while the targeting pod works and the Maverick page reports its lock"
  - id: WR-04
    severity: warning
    disposition: open
    title: "Adding the A-10C changes every existing jet's comparison bars, including in the multiplayer lobby"
  - id: WR-05
    severity: warning
    disposition: open
    title: "The A-10C cockpit redraws and re-uploads four canvas textures every frame, one of them static"
  - id: IN-01
    severity: info
    disposition: open
    title: "The multiplayer lobby overwrites the single-player jet choice when it was the A-10C"
  - id: IN-02
    severity: info
    disposition: open
    title: "The envelope comment says a 350 kt pull, but the constant is 400 kt"
  - id: IN-03
    severity: info
    disposition: open
    title: "The MFD side type is declared twice, and bezel userData is cast without a check"
  - id: IN-04
    severity: info
    disposition: open
    title: "Phantom requirement: `INTERIM_EXTERIOR_STAND_INS` is an empty interim table"
  - id: IN-05
    severity: info
    disposition: open
    title: "Layering: the capability check lives in mission text, and the cockpit model imports cockpit UI code"
open: 8
total: 10
recorded: 2026-12-17T22:13:19.495Z
---

# Phase 06: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | open | - |
| WR-02 | warning | fixed | 91fcd83 |
| WR-03 | warning | fixed | ffd4c85 |
| WR-04 | warning | open | - |
| WR-05 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| IN-04 | info | open | - |
| IN-05 | info | open | - |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved.
