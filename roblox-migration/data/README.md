# Extracted data (machine-generated — do not hand-edit)

These JSON files were exported programmatically from the original FSim TypeScript modules (working tree of 2026-10-19, including the uncommitted AIM-260 data) by running the real code headlessly. They are the authoritative data source for the Roblox port; `ROBLOX_AGENT_PROMPT.md` Appendix A/B is a rendered copy of the same values.

| File | Contents |
|---|---|
| `aircraft.json` | 10 `AircraftSpec` objects (aero tables, control effectiveness, engine, mass/inertia, hardpoints, limits, gun, RCS, eye point, FOV, CMDS, thrust vectoring) plus derived `identity` (role, 5 bars, blurb), `sustainedTurnRateRefDegS`, `groundClearanceM`, and `loadoutPresets` (DOGFIGHT/BALANCED/BVR station maps + summaries). |
| `weapons.json` | Missiles (with `storeDragPenaltyCD`, `launcherDatalinkRequired`), alias `aim9m→aim9x`, guns (M61A1, GSh-30-1), bombs (Mk-82, GBU-12). |
| `ground_targets.json` | SA-10, T-90, frigate, hardened shelter. |
| `scenarios.json` | The six scenario descriptors in catalogue order. |
| `environment.json` | Time-of-day presets, weather presets + labels, G-LOC defaults. |
| `reference_values.json` | Golden outputs of the original code: ISA table, terrain samples, radar detection ranges, ARH seeker lock ranges, AI launch envelope, LAR, gun lead, flap increments, engine spool, G-LOC timeline, per-aircraft flight runs (full time series), missile engagement runs. |

Conventions: SI units; NED world frame (x north, y east, z down); body frame (x forward, y right, z down); quaternions `[w, x, y, z]`; aero tables indexed `[alphaIndex][machIndex]` (0-based in JSON — convert to 1-based Luau tables). Colours are integers (`0xRRGGBB`).

Loading in Roblox: with Rojo, a `.json` file becomes a ModuleScript returning the decoded table. Without Rojo, paste the file into a ModuleScript as `return game:GetService("HttpService"):JSONDecode([==[ <json> ]==])`.
