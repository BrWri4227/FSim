# Scenery structure models

Status: approved 2026-12-29.

**Why.** Bridges, airbases, the dam and the ocean platform were stretched boxes in flat colours.

**Goal.** Recognisable models for the Lake Bridge, Ocean Platform, South Dam, home airbase and the
four satellite fields, with surface detail by day and lit windows by night.

**Non-goals.** No changes to positions, runways, taxi routes, parking, landmark names or terrain.
Collision is handled separately (StructureColliders). No change to roads, fences or traffic.

**Approaches.** (1) Geometry generated in code, vertex-coloured and merged per material: matches the
existing scenery, no loading or bake step. (2) Blender-authored GLBs: finer sculpting, but adds
loading and baking for models mostly seen at speed. Chosen: 1.

**Design.** `scene/structures/StructureKit.ts` collects parts into a few shared-material buckets.
Small parts go in a detail layer that switches off with distance. Each structure is one function on
the kit, in a local east/up/south frame, so satellite fields reuse the home hangar and tower.

- Bridge: suspension bridge, towers at ±500 m, main span clear of piers below the deck.
- Platform: braced legs, stacked modules, lattice derrick, crane, helideck, flare boom with flame.
- Dam: the lake side is the visible face: sloped concrete, spillway gates, powerhouse, crest road.
- Home base: hangars, shelters, tower, ops, fire station, fuel farm, radar, flood poles, windsock.
- Satellite fields: same hangars and tower, plus fuel tanks and windsock.

**Checks.** Unit tests on bounds, bridge clearance, draw count and disposal; day and night
screenshots; frame-rate comparison against the previous models.
