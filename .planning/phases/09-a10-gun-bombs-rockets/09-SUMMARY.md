---
phase: 09-a10-gun-bombs-rockets
status: implemented
requirements: [HIT-08, A10-04, A10-06, A10-07, WPN-01, WPN-02, WPN-05, WPN-06, WPN-08]
---

# Phase 9: A-10 Gun, Bombs & Rockets — Summary

| Requirement | What was built | Files |
|-------------|----------------|-------|
| WPN-01 | GAU-8/A: 3,900 rpm after a 0.55 s spin-up (starts at 25 % rate), 1,174 rounds, 1,013 m/s, 2.8 mrad dispersion, 5:1 API/HEI belt | `data/weapons/gau8.ts`, `GunSystem` |
| WPN-02 | Gun rounds hit ground units (vehicle-sized hit sphere), armour table applies (API vs HEI), GROUND GUN HITs on the bus — for every jet's gun, not just the A-10 | `GunSystem`, `combat/Hittable.ts` |
| HIT-08 | Every gun's rounds drawn through one pooled InstancedMesh (`RoundRenderer`), no per-round scene objects | `scene/RoundRenderer.ts` |
| A10-07 | Recoil from the rounds' momentum (~45 kN at full rate) decelerates the jet; a 2 s burst costs several knots | `PlayerAircraft.applyGunRecoil` |
| WPN-05 | Shared bomb ballistics so the CCIP pipper and the bomb agree (< 3 m); fuze arming (dud if it lands first, UNARMED cue); published masses (Mk-82 241 kg, GBU-12 275 kg); CBU-87 with 202 bomblets opening at 450 m AGL | `weapons/BombBallistics.ts`, `BombSystem`, `data/weapons/bombs.ts` |
| WPN-06 | CCRP on the targeting-pod designation: press release to consent (again to cancel), the bomb comes off when the predicted impact reaches the target; steering line and release cue on the HUD | `PlayerAircraft` (consent, `stepCcrp`), `ccrpSolution` |
| WPN-08 | Hydra-70 HE and WP in LAU-131 pods (7 each, A-10 wing stations); motor burn, smoke trail, dispersion, blast damage; WP leaves a white plume for 60 s | `data/weapons/rockets.ts`, `weapons/RocketSystem.ts`, `RocketBallistics.ts`, loadout |
| A10-04 | A-10 HUD: gun cross, gun CCIP pipper with range arc, bomb CCIP pipper with fall line and time of fall, rocket pipper, CCRP steering line and release cue, TD box | `ui/HUDElements/AttackCues.ts`, `HUD.drawAttackCues` |
| A10-06 | `damageResilience` 2.2 (each hit does less) and separated engines (an engine blast barely reaches the other one); flies on one engine | `Aircraft.applyIncomingHit`, `DamageModel.applyHit`, `a10c.ts` |

## Notes

- Bomb and rocket CCIP cues also appear on other jets when a ground store is selected; the gun cross and gun CCIP are A-10 only.
- Shared registry: `cbu87`, `hydra70_he`, `hydra70_wp` appended to WEAPON_IDS (append-only; no protocol change). A-10 multiplayer remains Phase 13.
- Cluster submunitions resolve when the canister would have landed, from a seeded scatter; about two dozen bursts are drawn.

## Not done here

- Gun CCIP is the instantaneous impact point (no ground-avoidance / break-X cue).
- CCRP designation source is the targeting pod only; HUD/TD slewing without the pod comes with Phase 10.
- No separate GAU-8 sound; the existing gun audio plays.
