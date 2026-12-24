---
phase: "12"
slug: "jtac-callouts-cas-debrief"
status: validated
nyquist_compliant: true
wave_0_complete: true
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
| JTAC-09 | Lock hold, hit, burst dedupe, threat/friendly/wreck cases, direction text | unit, session | `npm run test -- AttackAssessor JtacCalls` | ✅ | ✅ green |
| JTAC-10 | Heading wrap, margin per tier, altitude, sector arm and disarm, silent on the way in | unit | `npm run test -- attackRules AttackAssessor` | ✅ | ✅ green |
| JTAC-11 | Requested or not, stores gone, took off without, WP exempt, every weapon id mapped | unit | `npm run test -- AttackAssessor` | ✅ | ✅ green |
| JTAC-13 | Asymmetric hits-to-target direction; cluster, proximity bomb and gun-only passes | unit with real weapon systems | `npm run test -- CasCorrection CasBda` | ✅ | ✅ green |
| JTAC-14 | Four ranks, preemption, interrupted report replay, one per run, escalation, abort grace | unit | `npm run test -- RadioVoice JtacCalls` | ✅ | ✅ green |
| CAS-05 | Pass records and rows, rearm round count, death mid-pass | unit, session | `npm run test -- CasDebriefSection AttackAssessor` | ✅ | ✅ green |
| CAS-06 | Score table, caps, F on failure, old bests intact, tie-break, malformed storage | unit | `npm run test -- CasScore CasBest PersonalBest` | ✅ | ✅ green |

---

### Per-Task Map

| Task | Wave | Requirements | Check | Status |
|---|---|---|---|---|
| 12-01-1 | 1 | JTAC-11 | `npm run test -- CasContracts CasCatalog CasBriefing Brief --reporter=verbose` | ✅ green |
| 12-01-2 | 1 | JTAC-11 | `npm run test -- attackRules CasCatalog CasBriefing CasRetask --reporter=verbose` | ✅ green |
| 12-01-3 | 1 | JTAC-11 | `npm run test -- CasRadio CasCatalog BriefSequencer --reporter=verbose` | ✅ green |
| 12-02-1 | 2 | JTAC-11, CAS-05 | `npm run test -- combatEvents a10Weapons CasBda --reporter=verbose` | ✅ green |
| 12-02-2 | 2 | JTAC-11, CAS-05 | `npm run test -- combatEvents a10Weapons CasBda --reporter=verbose` | ✅ green |
| 12-03-1 | 3 | JTAC-11, CAS-05 | `npm run test -- GunSystem combatEvents CasBda --reporter=verbose` | ✅ green |
| 12-03-2 | 3 | JTAC-11, CAS-05 | `npm run test -- combatEvents MissileSystem MaverickSeeker CasBda --reporter=verbose` | ✅ green |
| 12-04-1 | 4 | JTAC-11, CAS-05 | `npm run test -- AttackAssessor CasBda CasContracts --reporter=verbose` | ✅ green |
| 12-04-2 | 4 | JTAC-11, CAS-05 | `npm run test -- AttackAssessor CasBda CasRearm CasRetask a10Weapons combatEvents --reporter=verbose` | ✅ green |
| 12-04-3 | 4 | JTAC-11, CAS-05 | `npm run test -- CasDebriefSection AttackAssessor CasOutcome --reporter=verbose` | ✅ green |
| 12-05-1 | 5 | JTAC-11 | `npm run test -- JtacCalls RadioVoice CasRadio --reporter=verbose` | ✅ green |
| 12-05-2 | 5 | JTAC-11 | `npm run test -- JtacCalls RadioVoice CasRadio FlightSession.tickOrder --reporter=verbose` | ✅ green |
| 12-06-1 | 6 | JTAC-10 | `npm run test -- AttackAssessor JtacCalls FlightSession.tickOrder --reporter=verbose` | ✅ green |
| 12-06-2 | 6 | JTAC-10 | `npm run test -- attackRules CasCatalog Brief CasBriefing --reporter=verbose` | ✅ green |
| 12-06-3 | 6 | JTAC-10 | `npm run test -- attackRules AttackAssessor JtacCalls CasCatalog Brief CasBriefing --reporter=verbose` | ✅ green |
| 12-07-1 | 7 | JTAC-10 | `npm run test -- AttackAssessor CasCatalog BriefNavigation CasBda --reporter=verbose` | ✅ green |
| 12-07-2 | 7 | JTAC-10 | `npm run test -- AttackAssessor JtacCalls CasCatalog BriefNavigation CasRadio --reporter=verbose` | ✅ green |
| 12-08-1 | 8 | JTAC-14 | `npm run test -- RadioVoice CasBda CasOutcome BriefSequencer --reporter=verbose` | ✅ green |
| 12-08-2 | 8 | JTAC-14 | `npm run test -- JtacCalls AttackAssessor CasRetask --reporter=verbose` | ✅ green |
| 12-08-3 | 8 | JTAC-14 | `npm run test -- RadioVoice JtacCalls AttackAssessor --reporter=verbose` | ✅ green |
| 12-09-1 | 9 | JTAC-14, CAS-05 | `npm run test -- AttackAssessor JtacCalls CasDebriefSection CasRadio --reporter=verbose` | ✅ green |
| 12-09-2 | 9 | JTAC-14, CAS-05 | `npm run test -- JtacCalls RadioVoice CasRadio AttackAssessor --reporter=verbose` | ✅ green |
| 12-10-1 | 10 | JTAC-09 | `npm run test -- CasCatalog CasStarts CasRetask a10cScenarios --reporter=verbose` | ✅ green |
| 12-10-2 | 10 | JTAC-09 | `npm run test -- CasOutcome CasCatalog CasBda --reporter=verbose` | ✅ green |
| 12-10-3 | 10 | JTAC-09 | `npm run test -- CasRadio CasCatalog Brief --reporter=verbose` | ✅ green |
| 12-11-1 | 11 | JTAC-09, JTAC-14 | `npm run test -- AttackAssessor JtacCalls CasCatalog CasOutcome --reporter=verbose` | ✅ green |
| 12-11-2 | 11 | JTAC-09, JTAC-14 | `npm run test -- AttackAssessor TargetingPod MaverickSeeker JtacCalls --reporter=verbose` | ✅ green |
| 12-11-3 | 11 | JTAC-09, JTAC-14 | `npm run test -- AttackAssessor JtacCalls RadioVoice CasRetask --reporter=verbose` | ✅ green |
| 12-12-1 | 12 | JTAC-09, JTAC-14 | `npm run test -- attackRules AttackAssessor JtacCalls CasOutcome --reporter=verbose` | ✅ green |
| 12-12-2 | 12 | JTAC-09, JTAC-14 | `npm run test -- CasOutcome CasBda AttackAssessor RadioVoice --reporter=verbose` | ✅ green |
| 12-12-3 | 12 | JTAC-09, JTAC-14 | `npm run test -- JtacCalls CasRadio CasOutcome AttackAssessor --reporter=verbose` | ✅ green |
| 12-13-1 | 13 | JTAC-13 | `npm run test -- CasBda AttackAssessor --reporter=verbose` | ✅ green |
| 12-13-2 | 13 | JTAC-13 | `npm run test -- CasCorrection CasBda CasOutcome --reporter=verbose` | ✅ green |
| 12-13-3 | 13 | JTAC-13 | `npm run test -- CasCorrection CasBda AttackAssessor JtacCalls CasRadio --reporter=verbose` | ✅ green |
| 12-14-1 | 14 | CAS-05 | `npm run test -- CasDebriefSection AttackAssessor CasCatalog CasOutcome --reporter=verbose` | ✅ green |
| 12-14-2 | 14 | CAS-05 | `npm run test -- AttackAssessor CasRearm CasRetask CasOutcome --reporter=verbose` | ✅ green |
| 12-14-3 | 14 | CAS-05 | `npm run test -- CasDebriefSection AttackAssessor CasRearm CasRetask CasOutcome --reporter=verbose` | ✅ green |
| 12-15-1 | 15 | CAS-05, CAS-06 | `npm run test -- CasScore CasCatalog --reporter=verbose` | ✅ green |
| 12-15-2 | 15 | CAS-05, CAS-06 | `npm run test -- AttackAssessor CasCatalog CasOutcome CasScore --reporter=verbose` | ✅ green |
| 12-15-3 | 15 | CAS-05, CAS-06 | `npm run test -- CasScore AttackAssessor CasDebriefSection CasCatalog CasOutcome --reporter=verbose` | ✅ green |
| 12-16-1 | 16 | CAS-06 | `npm run test -- CasBest PersonalBest --reporter=verbose` | ✅ green |
| 12-16-2 | 16 | CAS-06 | `npm run test -- CasBest PersonalBest Logbook --reporter=verbose` | ✅ green |
| 12-17-1 | 17 | CAS-05, CAS-06, JTAC-09, JTAC-10, JTAC-11, JTAC-13, JTAC-14 | `npm run test -- CasSortie CasRadio JtacCalls CasStarts CasDebriefSection CasBest --reporter=verbose` | ✅ green |
| 12-17-2 | 17 | CAS-05, CAS-06, JTAC-09, JTAC-10, JTAC-11, JTAC-13, JTAC-14 | `npm run test -- CasSortie CasRadio JtacCalls RadioVoice AttackAssessor CasScore --reporter=verbose` | ✅ green |
| 12-17-3 | 17 | CAS-05, CAS-06, JTAC-09, JTAC-10, JTAC-11, JTAC-13, JTAC-14 | `npm run test -- CasSortie CasRadio JtacCalls CasStarts --reporter=verbose`; `npm run ci`; `npm run build`; `npm run dist:win`; `node scripts/verify-radio-package.cjs release/win-unpacked` | ✅ green, except `ci` (exit 1 on `LethalHits` only) |

Full suite: 2633 passed, 1 skipped, 1 failed. The failure is `LethalHits.integration.test.ts`, which was there before this phase and is fixed on main.

---

## Wave 0 Requirements

Tests are written inside the task that adds each module, not in a separate plan.

- [x] `mission/cas/`: `attackRules`, `AttackAssessor`, `JtacCalls`, `CasScore`, `CasCorrection` tests
- [x] `persistence/CasBest.test.ts`, `ui/CasDebriefSection.test.ts`
- [x] Scripted-run fixture: real bus and weapon systems, controlled sim time, fake radio
- [x] Every reachable call checked against the clip manifest

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Combined calls sound natural and are understandable | JTAC-14 | Needs listening | Trigger each combined and abort call offline in the packaged app |
| Warnings arrive in time to react | JTAC-10 | Needs flying | Run in off heading on Rookie and Ace |
| Grades feel fair | CAS-06 | Judgement | Fly a clean, a sloppy and a failed sortie on each mission |

---

## Validation Sign-Off

- [x] All tasks have an automated check
- [x] No 3 consecutive tasks without an automated check
- [x] No watch-mode flags
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** automated coverage validated 2026-12-23. The manual checks are still pending and are tracked in `12-UAT.md`.

## Validation Audit 2026-12-24

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
