# FSim → Roblox Asset Migration

## 1. Inventory summary

FSim ships **no imported 3D models, textures or images**. Every visual is generated in code (Three.js primitives, extrusions, lofts, canvas textures, shaders). The only binary assets are **29 WAV files** in `src/renderer/public/sounds/`. Everything else must be either exported from the procedural code or rebuilt in Studio.

| Asset class | Exists in repo as | Count | Roblox target | Path |
|---|---|---|---|---|
| Aircraft exteriors | TypeScript procedural builders (`scene/PlaceholderMeshes.ts`, `aircraftmodels/*/…Exterior.ts`, `scene/FA18Exterior.ts`) | 10 | MeshPart-based Models | Export → import (preferred) or rebuild |
| Aircraft LOD models | `buildDistantAircraftMesh` (boxes) | 10 | Simple Part models | Rebuild (trivial) |
| Cockpit interiors | `cockpit/FA18Cockpit.ts`, `aircraftmodels/*/…Cockpit.ts` + `core/DetailedCockpit.ts`, `cockpit/PlaceholderCockpits.ts` | 9 + placeholder | MeshPart Models | Export → import |
| Store meshes (IR/ARH/AGM/bombs/tank) | `buildStoreMesh` (cylinders/cones/boxes) | ~7 | Part/MeshPart models | Rebuild |
| Missile in-flight mesh | `buildMissileMesh` (cylinder 0.12–0.15 r × 2.35 m, cone nose 0.62 m, 4 tail fins 0.72×0.42, 4 canards 0.36×0.22) | 1 | Model | Rebuild |
| Ground targets | `GroundTarget.buildMesh` (box + tubes/dish/turret/superstructure) | 4 | Models | Rebuild |
| Terrain | Analytic function `sampleTerrainHeightM` | 1 | Roblox Terrain (baked) | Generate via Studio command-bar script |
| Airbase scenery | `Scenery.ts` (runway slabs, markings, lights, hangar 50×18×80, tower 8×35×8, dish r6) | 1 | Parts | Rebuild |
| Sky / clouds / stars | Shader + billboards + points | — | Lighting `Sky`, `Atmosphere`, `Clouds` | Configure |
| Effects (thruster, contrail, explosion, flare, chaff, muzzle flash, rocket trail, rain) | Sprites/points with canvas-drawn radial gradients | 8 | ParticleEmitter/Beam/Trail + textures | Recreate (textures need upload) |
| HUD / MFD / glass HUD | Canvas 2D drawing | — | GuiObjects (LineCanvas) | Rebuild in code |
| Fonts | `monospace` | — | `Enum.Font.Code` / `RobotoMono` | Map |
| Sounds | WAV, 44.1 kHz 16-bit | 29 | Uploaded audio assets | Convert + upload (licence check!) |

## 2. Aircraft models

### 2.1 Recommended path: export the procedural meshes
The procedural builders already define every part (named meshes such as `SlenderFuselage`, `LeftCroppedDelta`, `SingleEngineNozzle`, `gear-group`, `flaps-group`, `nozzle`, `nozzle-1`, …). A one-off Node script can instantiate each builder headlessly (the repo's test canvas stub `src/test/canvasStub.ts` shows the minimal DOM needed) and write `.glb` or `.obj` with `three/examples/jsm/exporters/GLTFExporter.js` / `OBJExporter.js`:

1. For each id in `f22, f35a, f16c, f15c, fa18c, fa18e, mig29, su57, su27, su35`: call `createPlaceholderAircraftMesh(id, nation)` (gear down) and export. Export a second time with gear group removed for the gear-up variant, or export `gear-group` separately so it can be toggled.
2. Reset the +90° Y bias that `createPlaceholderAircraftMesh` applies (`group.rotation.y = π/2`) so the export is nose-along −Z (Roblox LookVector) **or** keep it and fix orientation on import — document whichever is chosen.
3. Units: three.js units are metres = studs at the chosen 1:1 scale; Roblox's 3D Importer may rescale — set import scale to 1 stud per unit and verify fuselage length (F-16 loft spans z −7.0…5.0 ≈ 12 m in the exterior file plus nozzle).
4. Import with the Roblox **3D Importer** (accepts `.fbx`, `.obj`, `.gltf/.glb`). Keep separate MeshParts for: body, canopy (Glass material, Transparency ≈ 0.45), nozzles (for effects attachment), gear group(s), flap surfaces, control surfaces if desired.
5. Roblox MeshPart limits: 20 000 triangles per mesh, collision fidelity irrelevant (set `CanCollide = false`, `CanQuery = false`, `CanTouch = false` — the sim never uses Roblox collisions).
6. Set `PrimaryPart` to an invisible 1×1×1 anchored part at the **CG reference point** (the body-frame origin used by hardpoints, gun muzzle and pilot eye). Add Attachments: `Eye` (pilotEyePointM), `Muzzle` (gunMuzzleBodyM), one per hardpoint (posBodyM, named by station id), `Nozzle1..N`, `FlarePortL/R` (body [−2.8, ∓0.35, 0.85]).

Body → model-local conversion for attachments (model nose = −Z, up = +Y, right = +X): `local = Vector3.new(y_body, −z_body, −x_body)`.

### 2.2 Fallback path: rebuild in Studio
If exporting is impractical, rebuild each aircraft from Parts (Block/Wedge/Cylinder/CornerWedge) and SpecialMesh/union operations, following the dimensions in the builder source (fuselage loft sections, wing planforms as XZ point lists, fin profiles). Silhouettes must remain distinct: F-16 single tail + chin intake; F-15 twin tail + box intakes; F/A-18 twin canted tails + LEX; F-22 diamond wing + canted tails + 2-D nozzles; F-35 single engine + canted tails; MiG-29 twin tail + wide gap; Su-27/35 long-tail Flanker + central boom; Su-57 blended wide body.

### 2.3 Paint
Original colours: generic US skin `0x6688aa`, RU `0x887766`; v2 models use MeshTools materials (`bodyLight 0x9aa1a5`, `body 0x7f878c`, `bodyDark 0x4d5458`, canopy `0x142838` @ 0.58 opacity, gold canopy `0xb89558`, exhaust `0x2b2b2a`). LOD colours: USA `0x5a6678`, RUS `0x778866`. Damage tint: emissive orange (0.6, 0.15, 0) when on fire, dark red (0.25, 0.05, 0) scaled by damage — in Roblox use `Color` lerp toward `Color3.fromRGB(60, 20, 10)` + a `Fire`/smoke ParticleEmitter at the nozzle when `onFire`.

### 2.4 Stores
Store meshes by category (from `buildStoreMesh`; cylinders along the body x-axis, 8 segments, 4 cruciform fins):

| Category | Body (r_front, r_rear, length m) | Nose cone (r, length) | Fins (L × t × W m) | Colours body / nose / fins |
|---|---|---|---|---|
| IR_MISSILE | 0.08, 0.09, 2.2 | 0.08, 0.5 | 0.55 × 0.016 × 0.28 | `#cccccc` / `#444444` / `#aaaaaa` |
| ARH_MISSILE | 0.10, 0.12, 2.8 | 0.10, 0.55 | 0.65 × 0.018 × 0.32 | `#bbbbcc` / `#334488` / `#999999` |
| AGM_MISSILE | 0.18, 0.20, 3.5 | 0.18, 0.7 | — | `#556644` / `#222222` |
| BOMB / LGB | 0.22, 0.22, 2.8 | 0.22, 0.6 | 0.6 × 0.015 × 0.35 | `#334433` / same / `#556655` |
| FUEL_TANK | 0.25, 0.25, 4.5 | 0.25, 0.8 | — | `#999988` |
| GUN_POD | box 2.2 × 0.35 × 0.35 | — | — | `#445544` |

Visible only while the store has rounds left.

## 3. Cockpits
Nine detailed interiors (FA-18E hand-built; others via `DetailedCockpit` + `CockpitSimAdapter`) and a placeholder. Requirements in Roblox:
- Interior Model whose origin is the **pilot eye** (the original shifts every cockpit so the eye sits at the group origin).
- Named parts: `mfd_left`, `mfd_right` (receive SurfaceGuis), `glass_hud` plane 0.34 × 0.20 m at local (0, −0.14, −0.58) tilted 26° (receives the glass-HUD SurfaceGui, `Transparency = 1` on the part, SurfaceGui `LightInfluence 0`).
- Stick pivot, throttle pivot, left/right rudder pedal pivots (FA-18: stick base (0.25, 0.34, −0.2) range ±0.22 rad pitch/±0.24 rad roll; throttle pivot (−0.53, 0.72, 0.2) swing 0.5 rad; pedals ±0.3 rad) — all in floor-origin coordinates before the −EYE (0, 1.45, 0.42) shift.
- Cockpit renders only in cockpit view; the player's own exterior is hidden in cockpit view (original uses render layers; in Roblox set exterior `LocalTransparencyModifier = 1` on the owner's client).

## 4. Terrain
Bake in Studio with a command-bar script that ports `sampleTerrainHeightM` (formula in the agent prompt) and fills columns with `Terrain:FillBlock` / `Terrain:WriteVoxels` in chunks:
- Region: recommend N, E ∈ [−60 000, 60 000] m (covers every scenario: bandits spawn 40 km ahead; ground targets 8 km). Optional coarser outer ring to ±150 km if Studio memory allows (test first).
- Material bands (from vertex shading): elevation < 30 m (+jitter) → `Sand`; meadow → `Grass`; 430–950 m → `LeafyGrass`/forest; 1000–1500 m → `Rock`; 1550–2100 m → `Slate`/`Basalt`; above 1650 m on slopes < ~0.4 → `Snow`; slopes > 0.35–0.72 → `Rock`.
- Water: fill `Water` material from the sea floor up to y = 3, or use a large flat ocean Part at y = 3 following the camera (original keeps a finite sea plane centred under the camera).
- Runway pad: function already flattens to 50 m over |N| < 3400 m, |E| < 1500 m (feathered); runway slab top flush at 50 m.
- Expect a large place file; measure memory in Studio before extending the region. Record the baked region bounds in `Constants.TERRAIN_BAKED_HALF_EXTENT_M` so gameplay can warn/limit if needed (gameplay itself uses the function everywhere).

## 5. Effects (textures to author/upload)
| Effect | Original | Roblox |
|---|---|---|
| Afterburner core/glow/plume/shock diamonds | Sprites, colours dry `0xffa25a`/AB `0x83cbff`, scale grows with throttle | `ParticleEmitter` (LightEmission 1) + `PointLight` at each nozzle Attachment; AB adds blue diamond emitter |
| Contrail | Line of points `0xddeeff` above 7500 m | `Trail` between two wingtip Attachments, enabled when alt > 7500 m |
| Explosion | 100-particle pool, lifetime 2.2 s, colour HSL 0.08→0.02 | `ParticleEmitter` burst (orange→dark smoke) + flash `PointLight` 0.2 s |
| Flare | Bright point, falls with drag | Small Neon Part + `ParticleEmitter` smoke trail, 4 s life |
| Chaff | 80-point cloud spread 4 m `0xccddee` | `ParticleEmitter` burst of tiny metallic sparkles, 6 s |
| Rocket trail | 80-point trail, lifetime 1.4 s | `Trail` on missile + smoke emitter while burning |
| Muzzle flash | 64 px radial gradient sprite, 40 ms, scale 3.5 | `ParticleEmitter`/`BillboardGui` flash at Muzzle attachment |
| Rain | Points falling 25–60 m/s around camera | `ParticleEmitter` on a camera-following part |
Textures needed: soft round glow, smoke puff, spark, radial gradient vignette (for G-LOC blackout), red vignette (hit flash). These are trivially authorable (PNG radial gradients) and must be uploaded as Decals/Images.

## 6. Audio

### 6.1 File inventory and provenance
| File | Generated by repo script? | Used by original? | Notes |
|---|---|---|---|
| engine_idle.wav (2.9 MB) | No | Yes (loop, pitch-shifted) | **Unknown provenance — verify licence** |
| engine_ab.wav | Yes | No (unused) | Owned |
| engine_flameout.wav | Yes | Yes | Owned |
| engine_fire_left.wav / engine_fire_right.wav | No | Yes (voice "engine fire") | Verify licence |
| gun_20mm / gun_30mm / *_tail (4) | Yes (regenerated every run) | Yes | Owned |
| ir_growl_cold / ir_growl_hot | No | Yes | Verify licence |
| rwr_search / rwr_lock / rwr_launch | No | Yes | Verify licence |
| rwr_track | Yes | Yes | Owned |
| missile_launch | Yes | Yes | Owned |
| pull_up | Yes | Yes | Owned (tone/voice synthesis by script) |
| pull_up_urgent | No | Yes | Verify licence |
| hit, explosion | Yes | Yes | Owned |
| chaff, flare, bingo_fuel, fuel_low, flight_controls, altitude | No | Yes (voice callouts) | Verify licence |
| roll_left, roll_right | No | Loaded, never played | Verify licence; not needed |
| apu_fire | No | No (unused) | Not needed |

Provenance rule: 11 files are produced by `scripts/generate-sounds.cjs` (repo-owned). The other 18 are stereo 44.1 kHz recordings with no source attribution in the repository; their licence is **unverified** and they must not be uploaded to Roblox until the developer confirms rights (Roblox moderation and copyright policy apply). See UNKNOWN_AND_MANUAL_TASKS.

### 6.2 Missing sounds the original synthesizes or speaks
These have no file and fall back to Web Audio tones or Web Speech in the original; Roblox needs actual clips:
`pitbull`, `shoot`, `splash`, `hit_dealt` (tick 1150 Hz 50 ms; missile 820 Hz 160 ms), voice "Fox Two", "Fox Three", "Missile launch", "Engine flameout" (fallback), "Chaff", "Flares", AWACS phrases ("Bandit", "BRA", digits zero–nine, "for", "angels"), RWR search fallback tone (660 Hz 80 ms), RWR incoming fallback (1400 Hz beeps every 150 ms), RWR track fallback (880 Hz every 333 ms), lock tone (880 Hz continuous).
Options: (a) record/commission a voice pack; (b) use a TTS tool offline to render clips (check its licence for commercial/UGC use); (c) Roblox Creator Store audio with compatible licence. Tones can be generated by extending `scripts/generate-sounds.cjs`.

### 6.3 Conversion and upload
- Convert to **OGG Vorbis or MP3** (both accepted by Roblox for upload; WAV/FLAC acceptance should be verified in the current Asset Manager before relying on it), mono, 44.1 kHz, trimmed loops with zero-crossing loop points for engine/growl/RWR/gun loops.
- Respect Roblox audio upload limits (duration/size and monthly quota per account — verify current values) — the 2.9 MB engine loop should be shortened to a clean 2–4 s loop.
- Map each uploaded asset id into a `Shared/Data/SoundIds` module (key → `rbxassetid://…`) mirroring the original `SOUND_FILES` keys so `AudioController` code matches the original structure.
- SoundGroups: Master (user volume, default 0.8), Engine, Weapons, Warnings (RWR/GPWS), Voice, World (explosions with 3D rolloff, max 4000 studs).

## 7. Asset dependencies and licences
- Three.js-generated geometry: authored in this repository → owned by the developer. Exporting it is a derivative of the developer's own code; no third-party licence issue.
- No third-party fonts/textures are used.
- Voice/engine/RWR recordings: unverified (see §6.1).
- Real-world aircraft names and designations (F-22, Su-57, AIM-120 …) appear in the original; Roblox policy generally permits real military hardware names in UGC, but logos/trademarks are not used and should not be added.
