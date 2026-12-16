# Phase 1: Foundations & Track Seams - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-16
**Phase:** 01-foundations-track-seams
**Areas discussed:** Landing & branching

Areas offered but not selected: Bug-fix boundary, Red-CI cleanup policy, Proving "behaves as before".

---

## Landing & branching

### PR shape

| Option | Description | Selected |
|--------|-------------|----------|
| Staged PRs | PR 1 S0, PR 2 S1–S2, PR 3 S3–S5, PR 4 S6; green CI reaches main first | ✓ |
| One PR | All of Phase 1 in one PR | |
| One PR per plan | Each planner plan its own PR | |

### Track start

| Option | Description | Selected |
|--------|-------------|----------|
| main, after merge | Tracks branch from main once every Phase 1 PR is merged | ✓ |
| Phase 1 branch tip | Tracks branch before review/merge | |

### Plan docs

| Option | Description | Selected |
|--------|-------------|----------|
| Separate docs PR now | Land .planning/ on main immediately | ✓ |
| With first Phase 1 PR | Ride along with the S0 PR | |

### Collisions

| Option | Description | Selected |
|--------|-------------|----------|
| Rebase before each PR | Rebase onto latest main and re-run CI; no freeze | ✓ |
| Freeze hot files | Hold other sessions off hot files until S3–S5 merges | |

**User's choice:** All recommended options.

---

## Claude's Discretion

- Bug-fix boundary (behaviour-neutral; `it.fails` repro tests; fixes stay in Phases 2/5/13)
- Red-CI cleanup policy (fix properly; quarantine only with recorded reason)
- Proving behaviour-neutral (automated parity tests; optional human smoke check after PR 3)

## Deferred Ideas

None.
