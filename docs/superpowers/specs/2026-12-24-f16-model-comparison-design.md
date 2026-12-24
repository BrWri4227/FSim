# F-16 model comparison: current vs code-only vs Blender-detailed

Status: approved and built; version C chosen as the default, B is the fallback

## Why

The jets have good proportions but look like bare plastic up close. Before upgrading
all 11, find out on one jet whether Blender detail is visibly worth the extra files
and build step, or whether improved code gets close enough.

**Result:** three F-16s shown side by side, and a decision on which method the other
jets use.

## The three versions

| | A. Current | B. Code-only | C. Blender-detailed |
|---|---|---|---|
| Shape and moving parts | today's | today's | today's |
| Camo | today's, jagged edges | clean edges | same as B |
| Markings and weathering | none | drawn by code | same as B |
| Sky reflections, lighter nozzle metal | no | yes | same as B |
| Panel lines | none | flat drawn lines | baked, catch the light, with rivets |
| Corner shadowing | none | none | baked |
| Pilot, seat, wingtip rails, nozzle | none / none / sticks / plain | simple code-built parts | detailed Blender parts |

C is B plus Blender work, so any difference between them is down to Blender alone.
A stays exactly as it is today.

## What you will see

- The model viewer gets a version picker and a side-by-side view of all three.
- Before/after images from four matching angles: front three-quarter, rear
  three-quarter, cockpit close-up, and top. Same camera and lighting for each.
- One set in the game's real daylight scene, since viewer lighting is flattering.
- A small table: triangles, file size, load time, frame time.

The game keeps flying version A until you choose. Then the winner becomes the default
and the unused versions are deleted.

## Approaches considered

1. **Code only.** No asset files, simplest to maintain. Fine surface relief and soft
   shadowing are hard to match.
2. **Full Blender rebuild.** Highest ceiling, but flaps, gear, damage, weapon mounts
   and gun position would all need reconnecting.
3. **Mix: code-built shape, Blender detail (chosen).** Keeps the moving parts. Costs
   asset files and a bake step that must be re-run when the shape changes.

The comparison builds 1 and 3. Option 2 is out because its extra cost buys little on
shapes that are already good.

## How it is built

**Code-only (B)**
- An option on `F16CExterior` selects the version; the default is A.
- Camo projection is chosen per triangle instead of per vertex. That is what fixes the
  jagged edges.
- Panel lines, markings and weathering need their own non-repeating texture layout,
  because the camo texture tiles every 16 m.
- Reflections are set on the F-16's own materials, not the whole scene. A scene-wide
  setting would also change the terrain, vehicles and every other jet.

**Blender (C)**
- One command exports the code-built F-16, runs Blender 5.2 without its window, and
  writes the results. Nothing is edited by hand, so it can be repeated.
- Blender returns replacement geometry for each named part. The code keeps the part
  tree and hinge points, so flaps, gear and damage work unchanged.
- Files ship in `src/renderer/public/models/f16c/`: one `.glb` for geometry and separate
  image files for textures. They stay separate because the game's content security
  policy blocks the way the glTF loader reads embedded textures.
- Aircraft are built synchronously, and the tests have no asset loader. Files are
  therefore loaded beforehand; if they are missing or fail to load, the jet falls back
  to B.
- A test fails if the F-16's shape has changed since the last bake.

## Limits

- Under 30,000 triangles (currently about 10,600).
- Textures at most 2048 px; under 5 MB in total for the F-16.
- With 8 F-16s in view, C adds no more than 0.5 ms per frame over A on this PC's
  RTX 3080 Ti.

If C misses a limit, that is reported with the comparison rather than hidden.

## Checks

- Existing size, ground clearance, nozzle, control surface, weapon mount and damage
  tests pass for all three versions.
- New tests: default is still A, missing files fall back to B, and a stale bake is
  detected.
- Flaps, rudder, gear and fire damage are checked by eye on C in the viewer.
- C loads in the packaged Electron build, where files are read differently than in
  the dev server.

## Not included

- Other jets, ground targets, first-person cockpits and missiles.
- Changes to the F-16's overall shape, size or flight behaviour.
- Reflections for the rest of the game.

## My calls (change any of these)

- Markings are low-visibility grey: US star-and-bar, with a made-up "FS" tail code
  rather than a real squadron's.
- Weathering is light: a used jet, not a worn-out one.
- The pilot is a static seated figure with helmet and visor, seen only from outside.

## How we decide

Compare B and C at chase-camera distance and in the hangar. If C is clearly better in
both, use the mix for the other jets. If it only wins in extreme close-ups, use
code-only. Ground targets get their own design either way.
