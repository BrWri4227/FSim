---
phase: "12"
slug: "jtac-callouts-cas-debrief"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-21"
---

# Phase 12 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.1.5, node environment |
| **Config file** | `vitest.config.ts` |
| **Quick run command** | `npm run test -- AttackAssessor CasScore JtacCalls` |
| **Full suite command** | `npm run ci` then `npm run build` |

---

## Sampling Rate

- **After every task commit:** run the quick command for the touched module
- **After every plan wave:** run `npm run ci`
- **Before `/gsd-verify-work`:** `npm run ci` and `npm run build` pass, and the packaged clip check passes

---

## Per-Requirement Verification Map

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| JTAC-09 | Lock hold, hit, burst dedupe, threat/friendly/wreck cases, direction text | unit, session | `npm run test -- AttackAssessor JtacCalls` | ❌ W0 | ⬜ pending |
| JTAC-10 | Heading wrap, margin per tier, altitude, sector arm and disarm, silent on the way in | unit | `npm run test -- attackRules AttackAssessor` | ❌ W0 | ⬜ pending |
| JTAC-11 | Requested or not, stores gone, took off without, WP exempt, every weapon id mapped | unit | `npm run test -- AttackAssessor` | ❌ W0 | ⬜ pending |
| JTAC-13 | Asymmetric hits-to-target direction; cluster, proximity bomb and gun-only passes | unit with real weapon systems | `npm run test -- CasCorrection CasBda` | ❌ W0 | ⬜ pending |
| JTAC-14 | Four ranks, preemption, interrupted report replay, one per run, escalation, abort grace | unit | `npm run test -- RadioVoice JtacCalls` | ❌ W0 | ⬜ pending |
| CAS-05 | Pass records and rows, rearm round count, death mid-pass | unit, session | `npm run test -- CasDebriefSection AttackAssessor` | ❌ W0 | ⬜ pending |
| CAS-06 | Score table, caps, F on failure, old bests intact, tie-break, malformed storage | unit | `npm run test -- CasScore CasBest PersonalBest` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

Tests are written inside the task that adds each module, not in a separate plan.

- [ ] `mission/cas/`: `attackRules`, `AttackAssessor`, `JtacCalls`, `CasScore`, `CasCorrection` tests
- [ ] `persistence/CasBest.test.ts`, `ui/CasDebriefSection.test.ts`
- [ ] Scripted-run fixture: real bus and weapon systems, controlled sim time, fake radio
- [ ] Every reachable call checked against the clip manifest

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Combined calls sound natural and are understandable | JTAC-14 | Needs listening | Trigger each combined and abort call offline in the packaged app |
| Warnings arrive in time to react | JTAC-10 | Needs flying | Run in off heading on Rookie and Ace |
| Grades feel fair | CAS-06 | Judgement | Fly a clean, a sloppy and a failed sortie on each mission |

---

## Validation Sign-Off

- [ ] All tasks have an automated check
- [ ] No 3 consecutive tasks without an automated check
- [ ] No watch-mode flags
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
