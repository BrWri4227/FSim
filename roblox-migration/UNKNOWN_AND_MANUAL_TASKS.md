# Unknowns, Assumptions and Manual Tasks

Legend: **[V]** verified fact (code read or executed) · **[I]** inference · **[R]** Roblox platform fact to re-verify against current Roblox documentation before relying on it · **[DEC]** decision the developer must make.

## 1. Behaviours in the original that look like bugs (decide: preserve or fix)

| # | Finding | Evidence | Recommendation |
|---|---|---|---|
| 1 | **Ground targets spawn at the player's spawn altitude**, not on the terrain. In Strike Package (player at 4000 m) the T-90 and SA-10 float 4 km up. | [V] `ScenarioSpawner.offsetToWorld` uses `origin[2] + up` with `up: 0`; `GroundTarget` never snaps to terrain. | [DEC] Default: **fix** — place at `−terrainHeight(N,E)` and log in `DEVIATIONS.md`. Bombs already assume sea-level ground, AGM/ARH ground fuses work in 3-D either way. |
| 2 | **ARH seeker SNR lock range (~0.8–3.5 km) is far below terminal activation range (10–14 km)**, so ACTIVE ↔ COAST alternates every tick inside terminal range. | [V] executed: `computeSeekerSNR` thresholds (Appendix B.4) and missile timelines (B.12). | Preserve exactly — missile lethality and AI evasion balance depend on it. |
| 3 | **R-77 (and any ARH not in `LAUNCHER_DATALINK_MISSILES`) guides on the target's true position with no lock or datalink requirement** until terminal range. | [V] `MissileSystem` non-AIM-120 branch. | Preserve (affects AI and SAM lethality). |
| 4 | **Missile `maxSpeedMach` is never enforced in flight**; measured peaks ~1900–2050 m/s (≈ Mach 6). Used only by the HUD lead solver. | [V] executed. | Preserve. |
| 5 | **Remote flares age with 60 kW peak** (`NetworkAircraft.ageCountermeasures`) while local flares use 400 kW. | [V] | Not applicable on Roblox (decoys are server-authoritative, single source of truth); use 400 kW everywhere. Note as a resolved inconsistency. |
| 6 | **Hostile AI only ever target the local player** (`runAIBrain(ai, player…)`), so in multiplayer they only attack the host. | [V] `EntityManager.update`. | [DEC] Default: AI target the nearest opposing-team player (adaptation required because there is no single "local player" on a server). |
| 7 | **HMS lock never set**; `targetingPod.slew` never called. | [V] grep. | Port as-is (cursor only, no slew). |
| 8 | **Bombs / AGM-65 unreachable from the UI**; only the debug helper loads them. | [V] | [DEC] Keep unreachable (faithful) or expose in loadout (feature addition). Default: keep code, hide from UI. |
| 9 | **AIM-260 JATM is uncommitted work-in-progress** (data + dropdown option, not in presets). | [V] `git status`. | [DEC] Include as in the working tree (default) or drop until the original commits it. |
| 10 | **Gun rounds deactivate only below sea level (z > 0)**, not at terrain; bombs detonate at sea level (z ≥ −0.5) rather than terrain height. | [V] | Preserve for rounds (harmless). For bombs: if ground targets are moved onto terrain (#1), bombs must use terrain height or they will pass through hills — default: use terrain height, record deviation. |
| 11 | **`Radar.getSttTargetId()` returns the first track when not in STT.** Used as a fallback target for non-datalink missiles and as the AI's datalink source. | [V] | Preserve. |
| 12 | Player loadout dropdown is **nation-agnostic** (a MiG can carry AIM-120s). | [V] `LoadoutScreen` filters only by hardpoint category. | Preserve. |
| 13 | Flare seduction gate uses the target's **instant aspect heat** vs flare heat ×1.5 — with 400 kW flares virtually every flare passes, so seduction is governed by `flareRejectionCapability` only. | [V] comment in CMDS + code. | Preserve. |
| 15 | **IR heat aspect is inverted relative to its comment**: `computeHeatSignatureKW` multiplies by 4 for a *head-on* missile geometry and by 1 for tail-on, although the comment says tail-on is hottest. | [V] code: `dir = target − missile`, `aspect = dot(dir, targetForward)`, factor `1 + 3·max(0, −aspect)`. | [DEC] Default: preserve (faithful); impact is small because the flare gate rarely binds. |
| 16 | **Scenario "right" offsets point to the pilot's left.** `horizontalBasis` returns right = (uE, −uN), i.e. west when heading north; so `right: −200` (labelled "wingman on your left") actually spawns the wingman 200 m to the east (pilot's right). Pair splits are symmetric, so only the wingman and Strike Package ground targets are affected. | [V] `ScenarioSpawner.horizontalBasis`. | [DEC] Default: preserve the executed geometry. |
| 17 | **AI- and SAM-launched missiles at the human player never receive datalink** (the original suppressed datalink when `targetEntityId === 'player'`), so a US AI's AIM-120 flies to the player's launch-time position until 10 km from the player's true position. | [V] `MissileSystem` `hasDatalinkTrack`. | Preserve. |
| 18 | **The player's AIM-120 datalink source is `radar.getSttTargetId()`**, which returns the *first* track when not in STT — so after an unlock, the missile can be fed another contact's position. | [V] `PlayerAircraft.update` → `MissileSystem.update`. | Preserve; client sends `datalinkTrackId`. |
| 14 | `FlightSession.applyPeerSpawnOffset` offsets peers 600 m east by peer number; Roblox players have no peer numbers. | [V] | Adapt: offset by join index within team; respawns use the random ±3 km scatter as original. |

## 2. Unverified assumptions about the original

- [I] Design intent beyond code (e.g. "arcade-fast handling", "friends session") taken from comments and `PRODUCT_FEATURE_AUDIT.md`; the code is the source of truth wherever they differ.
- [I] Visual appearance of each procedural aircraft was not rendered during this analysis; descriptions come from builder code. Export the meshes (ASSET_MIGRATION §2.1) and review them visually.
- [I] Audio content of the 18 non-generated WAVs (voice text, tone character) inferred from filenames and usage.
- [V] Executed reference runs use `PlayerAircraft` with the default constructor state (engine thrust starts at idle; first sample shows constructor-default derived values).

## 3. Roblox platform items to verify [R]

| Item | Why it matters | What to check |
|---|---|---|
| `UnreliableRemoteEvent` payload size limit (believed ~900 bytes per call) | 20 Hz world snapshots | Split snapshots per entity group if larger; measure with the Network stats. |
| Remote bandwidth budget per player (~50 KB/s is the commonly cited soft limit) | Snapshot design | Profile in a 16-player test. |
| Maximum practical Terrain size / memory for a ±60 km bake at 4-stud voxels | Map size | Bake progressively; watch place file size and client memory; reduce to ±40 km or coarser materials if needed. |
| Render distance of parts and terrain at distance (quality-level dependent) | Seeing bandits at 5–20 km | Rely on HUD markers beyond visible range (as original); test at quality levels 1, 5, 10. |
| Float precision jitter far from origin | Cockpit stability at 40–60 km | Implement floating origin if jitter is visible. |
| Reserved keys: Esc (Roblox menu), F9 (dev console), F10/F11 (graphics/fullscreen), Tab (player list), backtick/` (possibly chat/console bindings on some platforms), `/` (chat), Shift (shift-lock) | Control mapping | Disable CoreGui elements where possible; remap pause/eject/debug keys (see prompt §8). |
| Audio upload formats, duration and monthly upload quotas | 30+ sound clips | Check Creator Hub limits; batch uploads. |
| EditableImage / EditableMesh availability and memory budgets | Optional HUD/terrain techniques | Not required by the recommended design (LineCanvas + baked Terrain). |
| `TeleportService:ReserveServer` + `MemoryStoreService` quotas | Party codes | Check per-experience limits. |
| `Camera.FieldOfView` range (1–120°) and vertical-FOV convention | Cockpit FOV 75–85° | Within range. |
| Luau `--!native` code generation availability on all client platforms | Physics performance | Falls back to interpreter; budget accordingly (still feasible: ~10 RK4 aircraft at 60 Hz). |
| `workspace:BulkMoveTo` behaviour with anchored models / `PivotTo` cost | Mesh sync | Benchmark 30 aircraft + 40 missiles. |
| DataStore request budgets | Settings/logbook writes | Write on sortie end and on settings change (debounced), not per tick. |

## 4. Missing assets (must be produced)

- 3D: all aircraft exteriors, LODs, cockpits, stores, missile, ground targets, airbase (export or rebuild).
- Textures: glow/smoke/spark particles, radial vignette, red vignette, cloud (if not using `Clouds`), HUD circle/arc images (optional; LineCanvas can approximate arcs with segments).
- Audio: voice callouts with no file (Fox Two/Three, Pitbull, Shoot, Splash, Missile launch, Chaff, Flares, AWACS words + digits), `hit_dealt`, tone fallbacks; licence confirmation for the 18 non-generated WAVs.

## 5. Manual Roblox Studio work

1. Create the experience, Hub place and Theatre place; record place ids in `Constants`.
2. Enable API services for Studio testing (DataStore), set `Players.CharacterAutoLoads` per place, StarterPlayer settings, disable unused CoreGuis.
3. Import / build aircraft, cockpit, store, missile and ground-target models; set PrimaryParts and Attachments (names listed in ASSET_MIGRATION §2.1).
4. Run the terrain bake script from the command bar; save the place; build the airbase.
5. Upload sounds and textures; paste asset ids into `SoundIds` / `TextureIds`.
6. Configure Lighting (Atmosphere, Sky, Bloom, ColorCorrection) defaults; time-of-day presets are applied at runtime.
7. Configure teleports (allow third-party teleports not needed; same-experience teleports work by default) and test with published places (teleports do not work in Studio — use the one-place fallback while developing).
8. Multiplayer testing via Studio "Clients and Servers" with network simulation.

## 6. Developer decisions (summary)

| Decision | Default chosen in the docs |
|---|---|
| Fix floating ground targets? | Fix (place on terrain). |
| Ship AIM-260? | Yes, as in working tree (dropdown only). |
| Expose bombs/AGM in loadout? | No (faithful). |
| AI targeting in MP | Nearest opposing player. |
| Scale | 1 stud = 1 m; floating origin only if needed. |
| Terrain extent | ±60 km baked; analytic function everywhere for gameplay. |
| Pause key | `P` is taken (TGP) → pause on `Backspace` (Esc is reserved by Roblox). TGP keeps P/O/K. |
| Eject key | Original backtick; if unavailable on the platform use `Shift+E` hold 0.5 s (prevents accidental eject). |
| Debug overlay | Studio / whitelisted admins only, key F8 (F12 may be captured). |
| Party code system vs public servers | Both: public matchmaking pool + 6-character party codes. |
| One place vs two places | Two places (Hub + Theatre); one-place fallback for Studio development. |
