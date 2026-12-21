---
phase: 07-ground-battlefield-air-defences
status: implemented
requirements: [GRND-01, GRND-02, GRND-03, GRND-04, GRND-05, GRND-06, GRND-07]
---

# Phase 7: Ground Battlefield & Air Defences — Summary

## What changed

| Area | Files |
|------|-------|
| Unit data: SA-8, SA-15, SA-13, MANPADS team, ZSU-23-4, ZU-23-2, BMP-2, Ural truck; armour classes, SAM envelopes, AAA gun data | `data/groundTargets/catalog.ts`, `types/groundTarget.ts`, `shared/registry/ids.ts` |
| SAM rounds kept off the player's store list (no wire change) | `data/weapons/samMissiles.ts`, `MissileSystem.launch` fallback |
| Weapon-vs-armour damage table; missiles and bombs report the hp actually removed | `combat/DamageTable.ts`, `GroundTarget.applyDamage(amount, kind)`, `MissileSystem`, `BombSystem` |
| Burning wrecks that stay for the sortie | `scene/GroundWrecks.ts`, `EntityManager.despawnGround`, `GroundTarget.detachWreckMesh` |
| Terrain line of sight with 4/3-earth radar horizon, cached at 5 Hz and staggered per site | `battlefield/TerrainLOS.ts` |
| SAM engagement: LOS, reaction time, min/max range and altitude, round count, radar vs IR (IR is silent to the RWR), guidance cut when the radar site loses LOS, rail vs vertical launch | `battlefield/AirDefence.ts` |
| AAA: ballistic lead solution (numerically refined), per-burst aim error growing with range and crossing rate, worse when optical or below the radar clutter floor, burst/pause discipline, tracers through a pooled instanced renderer, airburst at self-destruct, AAA HITs on the bus, near-miss cracks | `battlefield/AirDefence.ts`, `scene/RoundRenderer.ts` |
| Scenario placement with team and group; layered-defence and column templates; new **Valley Shield** mission | `types/mission.ts`, `mission/ScenarioSpawner.ts`, `mission/airDefenceTemplates.ts`, `mission/scenarios.ts` |
| New unit models | `scene/GroundTargetModels.ts` |

## Tuning (measured, seeded, 20 s crossing run at 150 m/s, 300 m)

| Gun | 800 m | 1.5 km | 2.5 km | 3.3 km |
|-----|-------|--------|--------|--------|
| ZSU-23-4 hits | ~21 | ~9 | ~2 | 0 |
| ZU-23-2 hits | ~2 | ~1 | ~0 | out of range |

A 23 mm hit is severity 0.045 on one zone, so a long exposure inside 1.5 km of a Shilka is lethal to a fighter and a quick pass is survivable.

## Behaviour changes to existing missions

- SA-10 now waits 4 s of continuous track before launching, needs terrain line of sight, and will not engage below 25 m AGL or inside 3 km.
- T-90 hp 60 → 100 (heavy armour); one direct Maverick still kills it. SA-10 now dies to one direct Maverick (light armour multiplier) where it took two.
- Bomb near-misses on tanks do less than before (armour); trucks and SAM vehicles suffer more.
- Destroyed ground units stay on the map as wrecks.

## Not done here

- AAA and SAMs engage only the local player, not wingmen or remote players (Phase 13 owns multiplayer authority).
- No dedicated AAA firing sound; the near-miss crack and the tracers are the cues.
- Gun rounds vs ground units arrive with Phase 9 (GAU-8).
