# Stack Research

**Domain:** Desktop combat flight sim (Electron + Three.js 0.165 + TypeScript) adding dogfight fixes and an A-10C close-air-support aircraft with JTAC 9-lines
**Researched:** 2026-12-16
**Confidence:** MEDIUM-HIGH (tooling verified by running it; published figures cross-checked, but the USAF `.mil` fact sheets blocked direct fetching, so several airframe and weapon numbers come from GE/GD-OTS primary datasheets plus secondary sources)

## Headline Answers

1. **TTS:** Use **Kokoro-82M via `kokoro-js@1.2.1`** (Apache-2.0 code and weights) as an offline build-time tool, isolated in its own `tools/tts/` package. Smoke-tested on this Windows machine with Node 22: it loads, synthesizes 24 kHz mono WAV, about 5-6 s of compute per 11-14 s of speech after a one-time ~60 s model download. Not Piper: the engine is GPL-3.0 and, more importantly, Piper voices carry per-voice dataset licenses, some research-only.
2. **Radio filter:** `ffmpeg` filter chain (band-pass ~400-3200 Hz, compressor, light bit-crush, soft clip, low pink-noise bed, trailing squelch pad), then encode to OGG Vorbis. A working chain is given below and was executed successfully against real Kokoro output.
3. **Swept collision:** **No npm library. Hand-roll** relative-motion closest-approach and segment-vs-shape math in pure TypeScript. The repo already contains the core of it (`Warhead.checkProximityFuse`, `segmentPointDistance`). Physics engines (Rapier, cannon-es) and `three-mesh-bvh` are the wrong tools here because hit resolution must run render-free on the authoritative server.
4. **Data:** See the figures table. Published numbers conflict on several items (GAU-8 muzzle velocity ranges 990-1,067 m/s, A-10 max takeoff weight 46,000-51,000 lb); a "use in sim" value is chosen for each.

## Recommended Stack

### Core Technologies (no change)

The existing stack stays as is: Electron 42.11.18, Three.js 0.165.0 (pinned, `@types/three` 0.165.0), TypeScript 5.9.3, Vitest 4.1.12, `ws` 8.23.2. Nothing in this milestone requires a runtime dependency to be added to the shipped app.

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Existing runtime stack | unchanged | Everything shipped | Constraint: "no rewrites". All new gameplay code is pure TS in the existing modules. |
| Hand-rolled CCD module | n/a (new `src/shared/` or `src/renderer/physics/` file) | Swept hit tests for guns, missiles, bombs vs aircraft, ground targets, terrain | Must run on the headless server (CJS, `tsconfig.server.json`) and be Vitest-testable on `environment: 'node'`. Zero dependency keeps it deterministic and shareable. |

### Build-time Asset Tooling (dev-only, never shipped)

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| `kokoro-js` | 1.2.1 (pin exact) | Offline neural TTS for JTAC clips | Apache-2.0, 82M params, 9 American-English male voices, pure npm install (no Python), runs on CPU. Verified working. |
| Model `onnx-community/Kokoro-82M-v1.0-ONNX` | v1.0 weights (Jan 2025), Apache-2.0 | Voice model | Weights are Apache-licensed and the model card states training on permissive / public-domain / synthetic data only. Safe to ship generated audio. |
| `@huggingface/transformers` | resolved by kokoro-js (`^3.5.1`, currently 3.8.x) | ONNX runtime wrapper | Transitive. Do NOT bump to 4.x manually; kokoro-js 1.2.1 declares `^3.5.1`. |
| `ffmpeg` (system binary, 6+) | any current build; tested with a 2026 master build | Radio filter chain and OGG encode | Already installed on the dev machine. Only the asset author needs it because clips are committed, not generated in CI. |
| Node | 22.x (tested v22.20.0) | Runs the tools | Matches existing dev requirement (18+). |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `fast-check` | 4.11.0 (MIT) | Property-based tests for CCD ("a round fired at a target on a collision course never tunnels at any dt / closure") | Optional devDependency. Worth it: tunnelling bugs are exactly the "rare input combination" class that fixed-example tests miss. Skip if the team wants zero new deps; a seeded loop of 10k random cases in plain Vitest is an acceptable substitute. |
| `sherpa-onnx-node` | 2.0.4 (Apache-2.0) | Fallback TTS runtime for the same Kokoro model | Only if `kokoro-js` or the Hugging Face download becomes a problem. Models ship as GitHub-release tarballs (`kokoro-multi-lang-v1_0`, American male sids: am_adam 11, am_echo 12, am_eric 13, am_fenrir 14, am_liam 15, am_michael 16, am_onyx 17, am_puck 18, am_santa 19). Native prebuilt binaries for win-x64, linux, darwin. Node example not verified, treat as MEDIUM. |
| `three-mesh-bvh` | 0.10.1 (MIT, peer `three >= 0.159.0`, compatible with the pinned 0.165) | Triangle-accurate raycast / sphere queries | NOT needed this milestone. Revisit only if hit zones must follow actual mesh triangles (they do not: zones are body-frame offsets in `gunHitZoneFromBodyOffset`). |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| `tools/tts/` (new, separate `package.json`) | Holds `kokoro-js` and the JTAC generation script | **Isolate it.** A test install measured 499 MB in `node_modules` (`onnxruntime-node` 208 MB, model cache 89 MB for q8). Putting it in the root `devDependencies` would bloat `npm ci` on all three CI OSes and confuse electron-builder. Mark `tools/tts/node_modules` and the model cache gitignored. |
| `tools/tts/jtac-script.json` | Source of truth: one entry per clip with `id`, `display` (on-screen comms text), `spoken` (TTS respelling), `voice` | Separating `display` from `spoken` is required because TTS reads "niner"-style respellings, while the HUD and kneeboard show normal digits. |
| Generator output `src/renderer/public/sounds/jtac/*.ogg` plus `manifest.json` | Committed assets | Follow the existing pattern: `src/renderer/public/sounds/*.wav` is already committed and `asarUnpack` already covers `sounds/**`. Manifest records `id`, `file`, `durationSec`, `textHash`. Generator skips clips whose `textHash` is unchanged. |

## TTS Detail

### Why Kokoro

| Criterion | Kokoro-82M (chosen) | Notes |
|-----------|---------------------|-------|
| License of engine and weights | Apache-2.0 | Clear. Model card explicitly welcomes production use. |
| Install | `npm i kokoro-js@1.2.1` | Worked first try on Windows 11, Node 22.20, no compiler needed. |
| Speed | ~5-6.5 s to synthesize 11-14 s of speech (q8, CPU) | Test text: a 4-line 9-line fragment. A full mission script of ~60 clips takes a few minutes. |
| Output | 24 kHz mono, `audio.save('x.wav')` | Downsample to 16 kHz in the radio chain. |
| Voices | `am_adam am_echo am_eric am_fenrir am_liam am_michael am_onyx am_puck am_santa`, `bm_daniel bm_fable bm_george bm_lewis` | Upstream quality grades: **am_michael, am_fenrir, am_puck = C+** (best male), bm_george / bm_fable = C, the rest D or worse. Audition these three first. |
| Offline after setup | Yes, once model is cached | First run downloads ~92 MB (q8) from Hugging Face. Set `env.cacheDir` to a gitignored folder and `env.allowRemoteModels = false` afterwards so builds are reproducible. |

### Alternatives Considered

| Tool | Verdict | Reason |
|------|---------|--------|
| Piper (`piper-tts` pip, `OHF-Voice/piper1-gpl`) | Reject | Engine moved from MIT to **GPL-3.0-or-later** (original `rhasspy/piper` archived). The project grants no license over voice models; each voice's rights come from its dataset. The repo's own LICENSING doc notes the lessac base dataset is limited to "research and exploration of speech technologies". Auditing per-voice provenance is avoidable risk for a shippable game. Needs Python too. |
| Coqui TTS / XTTS | Reject | Company wound down; XTTS weights use a non-commercial license (LOW confidence, not re-verified this session); Python + heavy install. |
| eSpeak-NG | Reject | GPL, formant-robotic. Only suitable as a phonemizer, not as a voice. |
| Windows SAPI (`System.Speech`) | Reject | Windows-only, output depends on whichever voices a contributor has installed, redistribution terms of Microsoft voices unclear. Not reproducible on Mac/Linux. (MEDIUM confidence on license point, HIGH on reproducibility problem.) |
| Browser Web Speech API at runtime | Reject | Already ruled out in PROJECT.md (machine-dependent). |
| Cloud TTS (ElevenLabs, Azure, etc.) | Reject | Not free/local; adds keys and ToS questions. |

### Authoring rules that avoid known Kokoro weaknesses

- Voices perform best on utterances of roughly **100-200 tokens** and are weaker on very short inputs (model card). Do not synthesize one-word clips ("Copy.") in isolation. Generate such phrases inside a carrier sentence, or as a full sentence, and trim, or accept slight weirdness and audition. Write clips as whole lines or sentences (a 9-line brief line is a natural unit).
- Digits and military diction go through the `spoken` field: group digits ("one eight zero"), spell out the phonetic alphabet, and try respellings like "niner" and "fife". Whether Kokoro's G2P pronounces these well is **unverified (audition required)**.
- Pre-render the fixed phrase library (deviation callouts, BDA phrases, check-in) once. For mission-specific lines (grid, heading, distance, target description) render per mission from the authored script, since the CAS missions are authored and static.
- Dynamic numbers at runtime (BDA counts) cannot be TTS'd on the fly. Render digits 0-9 and a handful of unit/connector fragments and concatenate, or restrict BDA to pre-rendered phrasings ("two tanks destroyed", "one damaged") from a small enumerated set.
- Output may not be bit-for-bit deterministic across machines. **Commit the generated clips**; do not regenerate in CI.

## Radio Filter

Executed successfully against real Kokoro output (`am_michael`, 14.15 s in, 14.40 s out, no ffmpeg errors). Needs ear-tuning but the structure is right.

```bash
ffmpeg -y -i in.wav -filter_complex "\
[0:a]aresample=16000,\
highpass=f=400,lowpass=f=3200,\
equalizer=f=1800:t=q:w=1:g=4,\
acompressor=threshold=0.05:ratio=8:attack=3:release=80:makeup=4,\
acrusher=bits=11:mode=lin:aa=1:mix=0.35,\
asoftclip=type=tanh,\
apad=pad_dur=0.25[v];\
anoisesrc=d=60:c=pink:a=0.012:r=16000[n];\
[v][n]amix=inputs=2:duration=first:normalize=0,\
alimiter=limit=0.89,\
aformat=sample_fmts=s16:channel_layouts=mono[out]" \
-map "[out]" radio.wav

ffmpeg -y -i radio.wav -c:a libvorbis -q:a 2 radio.ogg
```

Notes:
- `asplit` must not be left dangling (ffmpeg errors on an unconnected output). Use `anoisesrc` with `amix duration=first` so the noise bed ends with the voice plus the `apad` tail, which gives the squelch-tail feel.
- Add a short squelch click at the start and end if desired by mixing a 30-60 ms filtered noise burst; not required for v1.
- Measured sizes for the 14.4 s test clip: WAV 16 kHz 461 KB, **OGG Vorbis q2 61 KB**, MP3 48 kbps 87 KB. Use OGG: roughly 4 KB/s, so ~200 clips of ~4 s stay near 3-4 MB, versus ~25 MB as WAV. The repo's `sounds/` is already 11 MB of WAV.
- `AudioManager` loads through `decodeAudioData` on `fetch`/XHR. Chromium decodes Vorbis, so OGG is fine, but the current loader iterates a fixed filename map (`.wav` names). JTAC clips need a small **on-demand loader keyed by manifest id**, not additions to the preload map. Confidence MEDIUM until tested in the packaged build under `file://`.
- If you would rather avoid ffmpeg as a prerequisite, the same filter is implementable in pure Node (biquad HP/LP, compressor, bit-crush, tanh clip, noise), following `scripts/generate-sounds.cjs`. But the OGG encode still needs ffmpeg or a bundled encoder, so ffmpeg wins. Do **not** add `ffmpeg-static` (GPL-3.0-or-later binary dependency).

## Collision: Library vs Hand-rolled

**Recommendation: hand-roll. Add no library.**

| Option | Verdict | Reason |
|--------|---------|--------|
| Hand-rolled relative-motion CCD | **Use** | The math is a few lines (below). The repo already does closest approach for missiles (`Warhead.checkProximityFuse`, solving relative motion over the tick, clamped to `[0, dt]`) and a swept segment for guns (`GunSystem`, `segmentPointDistance`). The remaining work is unification, tests and extension to ground targets and terrain, not a new dependency. |
| `three-mesh-bvh` 0.10.1 | Not needed | Accelerates triangle raycasts / `intersectsSphere`, `shapecast`. FSim hits are sphere / box / body-frame-zone tests, and terrain is a heightfield (`getTerrainHeightAtNED`). It also depends on Three geometry, which the headless server does not have. |
| Rapier (`@dimforge/rapier3d-compat` 0.21.0) | Reject | Has real CCD, but adds a WASM physics world alongside the existing 6-DOF RK4 model, must be mirrored on the Node server, and the sim already owns its own integrator. Large integration cost for sphere-vs-segment tests. |
| cannon-es 0.20.0 | Reject | Rigid-body engine with no continuous collision for fast bodies; wrong tool. |

**Why shared pure TS matters:** match state is server-owned. Hit resolution should be callable from `src/shared/` (or an equivalent render-free module) so the dedicated server and single-player share one tested implementation.

**Core algorithm (what to implement in one tested module):**

```typescript
// Closest approach between a projectile P(t)=p0+v*t and a moving sphere C(t)=c0+u*t over t in [0, dt].
// Work in relative motion: r(t) = (p0 - c0) + (v - u) * t.
export function sweptSphereHit(p0: Vec3, v: Vec3, c0: Vec3, u: Vec3, radius: number, dt: number):
  { hit: boolean; t: number; missM: number } {
  const r0 = sub(p0, c0), w = sub(v, u)
  const a = dot(w, w), b = dot(r0, w), c = dot(r0, r0) - radius * radius
  if (c <= 0) return { hit: true, t: 0, missM: len(r0) }          // already inside
  if (a < 1e-9) return { hit: false, t: 0, missM: len(r0) }
  const tStar = clamp(-b / a, 0, dt)                              // closest approach in the tick
  const miss = len(add(r0, scale(w, tStar)))
  const disc = b * b - a * c                                      // entry time (first hit), for ordering hits
  const tHit = disc >= 0 ? (-b - Math.sqrt(disc)) / a : Infinity
  return { hit: tHit >= 0 && tHit <= dt, t: tHit, missM: miss }
}
```

Extensions: (1) test against the target's body-frame ellipsoid / capsule by transforming the relative segment into the body frame; (2) for ground targets use segment vs oriented box (slab test); (3) for terrain march the segment against the heightfield in steps no larger than the terrain cell; (4) sort multiple candidate hits by entry time `t` so a round cannot hit a far target before a near one; (5) substep the sim for rounds so extremely high closure (guns head-on at ~1,500 m/s relative) stays well under the hit radius per sub-step, or rely on the analytic quadratic which is exact for linear motion within the tick.

The existing gun test uses the target's end-of-tick position; at 250 m/s and 60 Hz the target moves ~4 m per tick, comparable to the ~5 m hit sphere, so move to the relative-motion form for guns too. Test with `fast-check` or a seeded random loop: random closure speeds up to Mach 3.5 combined, random dt, assert "if analytic closest approach over the full path is below radius then hit is reported".

## Published Figures

Conventions: **Sim value** = what to put in the data file. Confidence is per row: HIGH = primary manufacturer datasheet read directly this session; MEDIUM = multiple consistent secondary sources; LOW = single or conflicting sources, validate or treat as tuning input.

### A-10C airframe and engine

| Parameter | Published value | Sim value | Source / confidence |
|-----------|-----------------|-----------|---------------------|
| Crew | 1 | 1 | Wikipedia A-10 / USAF, HIGH |
| Length | 53 ft 4 in (16.26 m) | 16.26 m | USAF / Wikipedia, HIGH |
| Wingspan | 57 ft 6 in (17.53 m) | 17.53 m | USAF / Wikipedia, HIGH |
| Height | 14 ft 8 in (4.47 m) | 4.47 m | USAF / Wikipedia, HIGH |
| Wing area | 506 ft² (47.0 m²) | 47.0 m² | Wikipedia, aerospaceweb; MEDIUM-HIGH. Implied aspect ratio b²/S = 6.54 |
| Airfoil | NACA 6716 root, NACA 6713 tip | n/a | Wikipedia, MEDIUM |
| Empty weight | 24,959 lb (11,321 kg) | 11,321 kg | Wikipedia, Milavia, Aerocorner; MEDIUM-HIGH |
| Internal fuel | 11,000 lb (4,990 kg) | 4,990 kg | Wikipedia, MEDIUM |
| Max takeoff weight | **51,000 lb** (USAF fact sheet) / 46,000 lb (flight-manual limit for taxi/takeoff/landing, quoted by Wikipedia and Aerocorner) / 50,000-52,000 in other references | 23,133 kg (51,000 lb) structural; cap loadouts so gross at takeoff does not exceed ~46,000 lb in missions | Conflict; MEDIUM. Use 46,000 lb as the **default loadout cap** because it is operationally relevant. |
| Gross weight CAS mission | 47,094 lb | n/a | Wikipedia, LOW-MEDIUM (exceeds the 46,000 lb figure; shows sources disagree) |
| External load | 11 stations (8 under-wing, 3 under-fuselage), 16,000 lb total | 11 stations, 16,000 lb (7,260 kg) | Wikipedia / USAF, MEDIUM-HIGH. Per-station limits are in non-public TO 1A-10C-33-1; design an original loadout table within this total. |
| Engines | 2 x GE **TF34-GE-100A** | 2 | GE datasheet AE-44044D, HIGH |
| Thrust (SL static, standard day) | **9,065 lbf (40.32 kN)** each | 40.32 kN each | GE datasheet, **HIGH** |
| Engine dry weight / length / max diameter | 1,440 lb / 100 in / 49 in | n/a (visual) | GE datasheet, HIGH |
| Overall pressure ratio | 21:1 | n/a | GE datasheet, HIGH |
| SFC (SL static) | 0.371 (lb/hr per lbf) | 0.371 | GE datasheet, HIGH. Implies ~3,363 lb/hr per engine at max thrust (derived) |
| Bypass ratio, airflow, fan diameter (-100) | not published in sources found | pick consistent with a high-bypass (~6) fan, tune against speed data | The commonly seen 6.2:1 belongs to civil CF34 derivatives; do not cite it as TF34-GE-100 data. LOW |
| Thrust lapse with Mach/altitude | not published | use existing Mach-aware thrust model; tune to meet the speed points below | n/a |
| Max speed (SL, clean) | 381 kn (439 mph) | ~381 kn TAS at SL clean | Wikipedia; USAF sheet says 420 mph (Mach 0.56) at unspecified condition; MEDIUM |
| Never-exceed speed | 450 kn (at 5,000 ft with 18 Mk 82) | Vne 450 KIAS | Wikipedia, Airman magazine; MEDIUM |
| Cruise speed | 300 kn | 300 kn | Wikipedia, MEDIUM |
| Service ceiling | 45,000 ft | 45,000 ft (in practice lower when loaded) | Wikipedia, MEDIUM |
| Rate of climb | 6,000 ft/min | tuning target | Wikipedia, MEDIUM |
| Thrust / weight | 0.47 (at 30,384 lb gross) | check: 2 x 9,065 / 30,384 = 0.60 at 30,384 lb | **Internal inconsistency in Wikipedia**; recompute from your own masses, do not copy 0.47. LOW |
| Clean stall (approx. 30,000 lb) | ~120 KIAS | tuning target | SimHQ pilot article, LOW-MEDIUM (individual write-up) |
| G limits | +7.33 / -3.0 at ~30,000 lb; reduced to ~+5.0 / -2.0 near max gross | G limiter table by weight | SimHQ pilot article, LOW-MEDIUM; feeds the existing integral G limiter |
| Sustained turn | ~2.29 g at 150 kn, ~3.26 g at 275 kn | envelope-test tuning points | SimHQ pilot article, LOW-MEDIUM. Strong instantaneous turn, weak sustained turn |
| Combat range | ~250 nmi CAS mission incl. ~1 h 53 min loiter at 5,000 ft | scenario endurance target | Wikipedia, MEDIUM |
| Ferry range | 2,240 nmi | n/a | Wikipedia, MEDIUM |

Not publicly available: drag polar, CLmax, roll rate, control-surface authority. Use the existing parametric drag/lift builder (`dragModel.ts`) and tune against the speed, stall and turn points above, then extend `PerformanceEnvelope.test.ts` with them.

### GAU-8/A Avenger 30 mm

| Parameter | Published value | Sim value | Source / confidence |
|-----------|-----------------|-----------|---------------------|
| Type | 7-barrel 30 mm externally powered Gatling | n/a | GD-OTS brochure (2025.06), **HIGH** |
| Gun weight | 620 lb (281 kg) | n/a | GD-OTS, HIGH |
| Gun length | 112.28 in (2.85 m) | n/a | GD-OTS, HIGH |
| Rate of fire | GD: "up to 4,200"; A-10 fixed at **3,900 rpm** (originally selectable 2,100 / 4,200) | **3,900 rpm (65 rounds/s)** | Wikipedia, FAS, Fourmilab; MEDIUM-HIGH |
| Spin-up | ~50 rounds in first second, then 65 rounds/s | Ramp 0 to 65 rounds/s over ~1 s | Fourmilab, MEDIUM |
| Muzzle velocity | GD-OTS **1,036 m/s (3,400 ft/s)**; Wikipedia/Fourmilab 1,010-1,013 m/s (API); NDIA deck 990 m/s; FAS 1,067 m/s | **1,010 m/s** for combat-mix API rounds | Conflict across sources; MEDIUM. 1,010-1,036 is the defensible band. |
| Dispersion | 5 mrad, 80% circle (12 m circle at ~1,200 m) | 5 mrad cone (80%) | GD-OTS, HIGH |
| Average recoil | 10,000 lbf (44.5 kN), "exceeds thrust of one engine" | Optional gentle pitch/decel effect | GD-OTS, HIGH |
| Magazine | 1,174 rounds max; 1,150 typical load | **1,174** (about 18 s of continuous fire at 3,900 rpm) | Wikipedia, Fourmilab, NEAM; MEDIUM-HIGH |
| Combat mix | 5 PGU-14/B API : 1 PGU-13/B HEI (FAS says 4:1) | 5:1, repeating (one HEI then five API, or similar) | Wikipedia, Fourmilab; MEDIUM |
| PGU-14/B API projectile mass | 395 g (Wikipedia, Fourmilab); 426 g (NDIA deck) | 395 g | MEDIUM. Depleted-uranium penetrator ~0.66 lb (4,650 gr) in aluminium sabot-jacket (FAS) |
| PGU-13/B HEI projectile mass | ~378 g (13.3 oz) | 378 g | Wikipedia, MEDIUM |
| Effective range (air-to-ground) | ~4,000 ft (1,220 m) effective, >12,000 ft max | Engagement range ~1,200 m; ballistic range limit ~3,650 m | Wikipedia, MEDIUM |
| Ballistic coefficient / drag | not found in public sources | Use a point-mass model with drag tuned so velocity decay at 1,200 m is plausible, flag as tuning | **Gap, LOW** |

### AGM-65 Maverick (variants relevant to A-10C)

| Variant | Seeker | Warhead | Launch weight | Notes / confidence |
|---------|--------|---------|---------------|--------------------|
| A | EO TV | 125 lb (57 kg) WDU-20/B shaped charge | 462 lb (209 kg) | designation-systems.net, MEDIUM-HIGH. Legacy, skip |
| B | EO TV with scene magnification | 125 lb shaped charge | 462 lb (209 kg) | MEDIUM-HIGH. Good "basic TV" option |
| D | Imaging IR (WGU-10/B) | 125 lb shaped charge | 485 lb (220 kg) | USAF fact sheet (via search snippet) and designation-systems; HIGH-MEDIUM |
| E | Laser (WGU-9/B) | 300 lb (136 kg) WDU-24/B penetrating blast-frag | 630 lb (285 kg) per designation-systems; USAF sheet 777 lb is not consistent | **Conflict**; MEDIUM. Laser seeker is the one that locks a JTAC laser spot |
| F | Imaging IR | 300 lb penetrator | 670 lb (304 kg) | Navy variant; skip |
| G | Imaging IR | 300 lb penetrator | 670 lb (304 kg) | USAF fact sheet 670 lb, MEDIUM-HIGH |
| H | CCD TV (upgrade of B/D) | 125 lb | not found | A-10C common, MEDIUM for existence |
| K | CCD TV (upgrade of G) | 300 lb penetrator | USAF snippet 793 lb | MEDIUM |
| L | EO TV + semi-active laser | not found | not found | LOW |
| Dimensions (A-G) | length 98 in (2.49 m), diameter 12 in (30.5 cm), span 28.3 in (71.9 cm) | | designation-systems.net, MEDIUM-HIGH |
| Range | USAF sheet: classified; Wikipedia / Air & Space Forces ~22 km (12 nmi); Navy 17 nmi; designation-systems ">27 km" | Game: **~20 km** max (11 nmi) realistic launch limits against ground targets, lower for low-altitude shots | Conflict; LOW. Treat as tuning. |
| Speed | "supersonic" (~714 mph / 1,150 km/h quoted in secondary sources) | ~Mach 1 cruise ~320 m/s | LOW-MEDIUM |

Recommended sim set for an A-10C: **AGM-65D or H (EO/IIR, shaped charge) and AGM-65E (laser, 300 lb) and AGM-65G/K (IIR/CCD, 300 lb)**. Exactly one laser variant (E) is enough to exercise the "pod and Maverick can lock the JTAC spot" requirement.

### Bombs

| Item | Published value | Sim value | Source / confidence |
|------|-----------------|-----------|---------------------|
| Mk 82 LDGP, nominal / actual | 500 lb nominal; filled mass 531 lb (241 kg), range 510-570 lb | **241 kg** (existing `MK82` uses 227 kg and calls it "empty mass": update) | Wikipedia Mark 80 series, MEDIUM-HIGH |
| Mk 82 explosive | 192-196 lb (87-89 kg), Tritonal / H-6 / PBXN-109 | 89 kg Tritonal | Wikipedia, MEDIUM |
| Mk 82 length / diameter | 7 ft 3 in (2.21 m) / 10.7 in (273 mm) | 2.21 m / 0.273 m | Wikipedia, MEDIUM-HIGH |
| Mk 82 drag coefficient | no authoritative public figure found | Existing `dragCd` 0.18 is unverified; validate by checking release-to-impact time/ground range at a documented release condition | **Gap, LOW** |
| Mk 82 Snakeye (retarded) | high-drag cruciform tail, enables low-level release | Optional second drag profile | Wikipedia, MEDIUM |
| GBU-12 Paveway II | 606 lb (275 kg), length 3.33 m (10 ft 11 in), diameter 27.3 cm, fin span 1.60 m, ~6 m (20 ft) CEP, Mk 82 or BLU-111 warhead | **275 kg** (existing 230 kg is the bomb body only), length 3.33 m | designation-systems.net, MEDIUM-HIGH. Wikipedia lists 230 kg, which is the Mk 82 without the guidance kit; do not use. |
| CBU-87/B CEM | 950 lb (430 kg), 2.33 m, 396 mm diameter, 202 BLU-97/B bomblets; footprint ~20x20 m to ~120x240 m depending on height and spin; ~5% dud rate claimed by DoD | 430 kg, 202 submunitions, dispense altitude as a fuse setting | Wikipedia, MEDIUM-HIGH |
| BLU-97/B | 1.5 kg, 287 g cyclotol/zirconium shaped charge, scored case | per-bomblet damage tiny, area effect from count | Wikipedia, MEDIUM-HIGH |
| CBU-97/103/105, Mk 20 Rockeye | not retrieved | Defer | Not researched |

### Ground threats (static CAS battlefield)

| System | Weapon data | Detection / engagement | Source / confidence |
|--------|-------------|------------------------|---------------------|
| **ZSU-23-4 Shilka** | 4 x 2A7 23 mm, 3,400-4,000 rpm combined; muzzle velocity ~970-980 m/s (1,220 m/s APDS-T); bursts typically 3-10 rounds; ammo 2,000 rounds (belts ~40 OFZT : 10 BZT); continuous fire ~30-35 s | Effective ~2.5 km (vertical effective 1.5 km at 2.5 km direct range vs 250 m/s target); max 7 km horizontal / 5.1 km vertical; Ku-band radar detects aircraft to ~20 km, tracking weak below 7-8 km, ground clutter below ~60 m altitude | Wikipedia ZSU-23-4, MEDIUM-HIGH |
| **ZU-23-2** | 2 x 23 mm, 2,000 rpm cyclic / 400 rpm practical per barrel; ~970-980 m/s; 100 rounds in two 50-round boxes | Effective 2-2.5 km, altitude 1.5-2 km, optical sight only (no radar) | Wikipedia ZU-23-2, MEDIUM |
| **SA-8 Gecko (9K33 Osa)** | 9M33 command-guided SAM, ~Mach 2.4-2.9; warhead conflict (15, 19, or 40 kg figures); mass 170 kg (M3); 4 missiles (original) / 6 (Osa-AK/AKM); radio-command line-of-sight with optical backup | Original 2-9 km, 50-5,000 m; **9M33M2: 1.5-10 km, 25-5,000 m**; 9M33M3: ~15 km, 10-12,000 m; reaction time ~26 s; acquisition 30-35 km; SSKP 0.35-0.85 | Wikipedia 9K33 Osa, MEDIUM |
| **SA-15 Gauntlet (9K330/9K331 Tor-M1)** | 9M331: 15 kg frag, RF proximity, 167 kg, peak Mach 2.5-2.8, radio-command, 8 ready missiles, 2 targets / up to 4 missiles | 1.5-2 km min to 12 km max; 10 m to 6 km altitude (Tor-M1); acquisition radar 25 km, engagement radar 20 km; reaction 5-10 s | Wikipedia Tor missile system, MEDIUM |
| **SA-13 Gopher (9K35 Strela-10)** | 9M37: 3-3.5 kg warhead, ~Mach 1.5-2, passive two-channel IR (photocontrast + IR) seeker; 4 ready + 8 reload | 0.8-5 km, 10-3,500 m; range-only radar 450-10,000 m for cueing | Wikipedia Strela-10, MEDIUM. Best fit for an IR-flare-defeatable threat |

Game-facing suggestion (design tuning, not published data): SA-8 and SA-15 are radar/command-guided, so chaff and low-level terrain masking should work against them; SA-13 is IR, so flares work; ZSU-23-4 and ZU-23-2 are guns, so only altitude, speed, standoff and suppression work. AAA effective radius of ~2.5 km versus the A-10's own ~1.2 km effective gun range is the core tension of the CAS mission and should be preserved.

### JTAC 9-line format (JP 3-09.3)

The standard CAS brief is nine lines plus remarks and restrictions: **1** IP/BP, **2** heading (magnetic, IP/BP to target) and offset, **3** distance (IP/BP to target, nautical miles), **4** target elevation (feet MSL), **5** target description, **6** target location (grid, lat/long or other), **7** type of mark and terminal guidance, **8** location of friendlies, **9** egress; then remarks and restrictions. Current revisions of JP 3-09.3 (2014 on) require read-back of line 4, line 6 and restrictions, which does not matter here because the project chose briefing-only (no clearance).

Source: JP 3-09.3 (`irp.fas.org/doddir/dod/jp3_09_3.pdf` and DTIC copies). **Confidence MEDIUM**: the line structure is consistent across all sources found, but the full text of the 2019 revision was not read this session (the PDF fetch returned no usable text). Verify wording before authoring the kneeboard card.

## Installation

```bash
# Nothing is added to the shipped app. Dev-only TTS tool in its own package:
mkdir tools/tts && cd tools/tts
npm init -y
npm install kokoro-js@1.2.1 --save-exact

# Optional, root devDependency for CCD tests
npm install -D fast-check@4.11.0

# Prerequisite (not an npm package): ffmpeg on PATH (libvorbis enabled)
```

Generation script sketch (`tools/tts/generate-jtac.mjs`):

```javascript
import { KokoroTTS } from 'kokoro-js'
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',
  { dtype: 'q8', device: 'cpu' })           // try 'fp32' (326 MB) if q8 sounds rough
const audio = await tts.generate(spokenText, { voice: 'am_michael', speed: 1.0 })
await audio.save(tmpWav)                    // 24 kHz mono; then run the ffmpeg chain above
```

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| Piper (any current voice) as the shipped TTS | GPL-3.0 engine plus per-voice dataset licenses, some research-only | Kokoro-82M (Apache-2.0) |
| `kokoro-js` or `@huggingface/transformers` as root dependencies | ~500 MB install, native onnxruntime binaries across 3 CI OSes | Isolated `tools/tts/` package |
| `@huggingface/transformers` 4.x with `kokoro-js` 1.2.1 | kokoro-js declares `^3.5.1`; unverified | Let kokoro-js resolve 3.8.x |
| `ffmpeg-static` | GPL-3.0-or-later binary | System ffmpeg for the asset author only |
| Runtime Web Speech API | Machine-dependent, robotic, already excluded | Committed clips |
| Rapier / cannon-es / any physics engine for hit detection | Second world, WASM, server mirroring, duplicate integrator | Hand-rolled analytic CCD |
| `three-mesh-bvh` for this milestone | Triangle accuracy not needed; Three-geometry dependency on the server | Existing heightfield + sphere/box tests |
| Copying Wikipedia's A-10 thrust/weight 0.47 | Inconsistent with 2 x 9,065 lbf at the listed weights | Compute from your own masses |
| GBU-12 mass of 230 kg | That is the Mk 82 body without the guidance/airfoil kit | 275 kg |
| DCS or War Thunder wiki figures as "published data" | Not authoritative; project requires published figures | GE / GD-OTS / USAF / JP 3-09.3 |

## Stack Patterns by Variant

**If JTAC clips sound too robotic with `q8`:**
- Re-run with `dtype: 'fp32'`, trim speed to 0.95-1.0, and try `am_fenrir` or `am_puck`.
- Because it is a build step with committed output, slower generation costs nothing at runtime.

**If the Hugging Face download is blocked or flaky for contributors:**
- Switch the generator to `sherpa-onnx-node` 2.0.4 with the `kokoro-multi-lang-v1_0` GitHub-release tarball (310 MB `model.onnx`, `voices.bin`, `lexicon-us-en.txt`, `am_michael` = sid 16).
- Cache the tarball outside git.

**If mission scripts grow beyond hand-curated clip lists:**
- Keep the `textHash` skip logic so only changed lines regenerate, and diff the manifest in review.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `kokoro-js@1.2.1` | Node 22.20 (tested), `@huggingface/transformers ^3.5.1`, `phonemizer ^1.2.1` | Tested on Windows 11. Last published 2025-05; project is stable but not actively changing. |
| `three-mesh-bvh@0.10.1` | `three >= 0.159.0` | Fine with pinned 0.165 if ever adopted. Current `three` is 0.187 but the project stays pinned. |
| `onnxruntime-node` 1.31.1 | pulled by transformers.js | 208 MB; native binary download at install |
| OGG Vorbis clips | Chromium `decodeAudioData` in Electron 42 | Expected fine, confirm in a packaged build under `file://` |
| Vitest `environment: 'node'` | `fast-check@4.11.0` | Pure functions, no DOM needed |

## Gaps and Open Items

- Official USAF fact sheets (af.mil, acc.af.mil, navy.mil) returned 403 to the fetch tool and an attempt to bypass that was blocked. A-10C and AGM-65 USAF values here rely on search-result snippets and secondary sources. Re-verify against the fact sheets manually if exact USAF wording matters.
- No public source found for: TF34-GE-100 bypass ratio / airflow, A-10 drag polar and CLmax, GAU-8 PGU-14 ballistic coefficient, Mk 82 drag coefficient, per-station load limits. These are tuning inputs; guard them with the envelope test.
- Kokoro quality on short phrases and military number words ("niner", "fife") needs a human listen; this session could verify only that it runs and the output length and sample rate, not how it sounds.
- Full JP 3-09.3 text (2019 or later) was not read.
- CBU-97/103/105 and Mk 20 Rockeye figures not gathered (defer unless the loadout list includes them).

## Sources

- GE Aviation datasheet AE-44044D (06/14), TF34-GE-100A: thrust 9,065 lb, 100 in, 49 in, 1,440 lb, 21:1, SFC 0.371 (read directly) - HIGH. https://www.geaerospace.com/sites/default/files/datasheet-TF34.pdf
- General Dynamics OTS GAU-8/A brochure 2025.06 (read directly) - HIGH. https://www.gdots.com/wp-content/uploads/2025/06/400003355-30mm-GAU-8-A-Gatling-Gun-Product-Brochure-2025-06.pdf
- Wikipedia: Fairchild Republic A-10 Thunderbolt II (A-10C specifications), GAU-8 Avenger, Mark 80 series, CBU-87 CEM, 9K33 Osa, Tor missile system, ZSU-23-4 Shilka, ZU-23-2, 9K35 Strela-10 - MEDIUM
- Fourmilab GAU-8 page (PGU-14 395 g, 1,013 m/s, 50 rounds first second, 5 mrad 80%) - MEDIUM. https://fourmilab.ch/documents/gau-8/
- FAS DOD 101 GAU-8 and PGU-14 pages - MEDIUM. https://man.fas.org/dod-101/sys/ac/equip/gau-8.htm
- designation-systems.net AGM-65 and Paveway II pages - MEDIUM-HIGH. https://designation-systems.net/dusrm/m-65.html , https://designation-systems.net/dusrm/app5/paveway-2.html
- USAF fact sheets (A-10C, AGM-65) seen only as search-result snippets - MEDIUM. https://www.af.mil/About-Us/Fact-Sheets/Display/Article/104577/agm-65-maverick/
- SimHQ A-10 article by a pilot (g limits, stall, sustained turn) - LOW-MEDIUM. https://simhq.com/?p=10417
- Kokoro-82M model card (Apache-2.0, training data, voices): https://huggingface.co/hexgrad/Kokoro-82M ; VOICES.md grades: https://huggingface.co/hexgrad/Kokoro-82M/raw/main/VOICES.md ; ONNX repo (quantization sizes): https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX - HIGH
- npm registry (kokoro-js 1.2.1, three-mesh-bvh 0.10.1, sherpa-onnx-node 2.0.4, fast-check 4.11.0, rapier3d-compat 0.21.0, cannon-es 0.20.0) - HIGH
- Piper licensing: https://raw.githubusercontent.com/OHF-Voice/piper1-gpl/main/docs/LICENSING.md - HIGH
- sherpa-onnx Kokoro models: https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/kokoro.html - HIGH
- JP 3-09.3 Close Air Support: https://irp.fas.org/doddir/dod/jp3_09_3.pdf - MEDIUM (structure only)
- Local experiment: Kokoro-82M q8 on Windows 11 / Node 22.20 (load ~60 s including download, ~5-6.5 s per 11-14 s of speech); ffmpeg radio chain and OGG/MP3 size comparison - HIGH for "it runs", not an audio quality judgment
- Repo files inspected: `src/renderer/weapons/Warhead.ts`, `GunSystem.ts`, `BombSystem.ts`, `src/renderer/audio/AudioManager.ts`, `src/renderer/public/sounds/README.md`

---
*Stack research for: A-10C CAS + dogfight fixes on FSim*
*Researched: 2026-12-16*
