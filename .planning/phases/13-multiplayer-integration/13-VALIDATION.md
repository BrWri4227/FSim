---
phase: "13"
slug: "multiplayer-integration"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-21"
---

# Phase 13 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest (node environment, `src/test/canvasStub.ts`) |
| **Config file** | `vitest.config.ts` |
| **Quick run command** | `npx vitest run src/server src/renderer/network src/shared` |
| **Full suite command** | `npm run ci` |
| **Estimated runtime** | ~27 seconds for the quick run (188 tests, 2026-12-21); full suite not timed |

---

## Sampling Rate

- **After every task commit:** run the single test file named in the task
- **After every plan wave:** run the quick run command plus `npm run typecheck`
- **Before `/gsd-verify-work`:** `npm run ci`, `npm run build` and `npm run build:server` must be green
- **Max feedback latency:** 30 seconds per task

---

## Per-Requirement Verification Map

Task ids are filled in once the plans exist.

| Requirement | Secure behavior | Test type | Automated command | File exists | Status |
|-------------|-----------------|-----------|-------------------|-------------|--------|
| MP-01 | Only registry aircraft and stores accepted | unit | `npx vitest run rosterCompleteness a10cScenarios App.mpStores` | roster yes, store test W0 | ⬜ pending |
| MP-02 | Batched hits stay under the per-player limit | unit + integration | `npx vitest run CombatBatcher MultiplayerSession` | batcher W0 | ⬜ pending |
| MP-03 | Server checks sender, side, range and size of every ground hit | unit + server | `npx vitest run GroundLedger GameServer` | ledger W0 | ⬜ pending |
| MP-04 | Only the current simulator speaks for air defences | unit | `npx vitest run AirDefence` | extend | ⬜ pending |
| MP-05 | Server decides credit and points | server + integration | `npx vitest run GameServer MultiplayerSession` | extend | ⬜ pending |
| MP-06 | N/A | unit + integration | `npx vitest run FlightSession MultiplayerSession` | extend | ⬜ pending |
| MP-07 | Severity above the agreed maximum still rejected | unit + server | `npx vitest run validation GameServer` | extend | ⬜ pending |
| MP-08 | Version 2 join refused with a reason | server | `npx vitest run GameServer` | extend | ⬜ pending |
| MP-09 | Private calls reach only the pilot at fault | server + integration | `npx vitest run GameServer CasSync` | W0 | ⬜ pending |
| D-13, D-14 | Messages from a former simulator ignored | server | `npx vitest run GameServer` | extend | ⬜ pending |
| D-16 | N/A | unit | `npx vitest run FlightSession App` | W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/server/GroundLedger.test.ts`
- [ ] `src/renderer/network/CombatBatcher.test.ts`, `BattlefieldSync.test.ts`, `CasSync.test.ts`
- [ ] `src/shared/combat/groundRules.test.ts` (rules match the renderer catalogs)
- [ ] A multi-client helper extending `MultiplayerSession.integration.test.ts` (join, launch, leave, late join)
- [ ] A rate-limit test with `msgRateLimit` at its default

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Another player's A-10, gun, bombs, rockets and Mavericks look and sound right | MP-01, MP-02 | Visual and audio judgement | Two clients in one match; one attacks while the other watches |
| Ground war feels balanced and the air defences are fair | MP-03, MP-04, MP-05 | Play feel | Play one full match with at least one A-10 per side |
| Handover notice, ceasefire and continued match | D-13 to D-15 | Needs a dedicated server and real clients | Start a dedicated server with three clients; close the simulating one mid-match |
| Co-op CAS radio is clear with two pilots | MP-09 | Listening judgement | Two pilots fly one CAS mission; one makes a mistake, the other must not hear that call |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
