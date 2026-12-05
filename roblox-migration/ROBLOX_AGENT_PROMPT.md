# ROBLOX AGENT PROMPT — Recreate "FSim" (combat flight simulator) in Roblox Studio

> **How to use this document.** Paste it, in full, into an autonomous coding agent. It is self-contained: every formula, constant, rule and data table needed to rebuild the game is in this file (sections A–J plus Appendices A–B). Companion files in the same folder (`ROBLOX_ARCHITECTURE.md`, `FEATURE_PARITY_MATRIX.md`, `ASSET_MIGRATION.md`, `IMPLEMENTATION_ROADMAP.md`, `UNKNOWN_AND_MANUAL_TASKS.md`, `data/*.json`) expand on it; if you have them, use the JSON files as the data source instead of retyping Appendix A.

---

## YOUR ROLE

You are a senior Roblox engineer. Build a faithful Roblox recreation of **FSim**, an existing desktop combat flight simulator (Electron + Three.js + TypeScript). You do not have the original repository. Everything you need is below. Recreate its mechanics, numbers, controls, camera, HUD, missions and multiplayer rules as closely as Roblox allows. Where Roblox forces a change, implement the closest equivalent and record it in `DEVIATIONS.md`. Do not simplify systems because they are complex. Do not add features, monetisation, progression or content that are not described here.

---

## A. PROJECT OVERVIEW

**Game**: modern jet-fighter combat — USA vs Russia airframes (F-22A, F-35A, F-16C, F-15C, F/A-18C, F/A-18E, MiG-29A, Su-57, Su-27, Su-35S). Arcade-fast handling on top of a real 6-degree-of-freedom rigid-body flight model with table-driven aerodynamics. Beyond-visual-range (radar-guided) and within-visual-range (heat-seeking + gun) combat, countermeasures, radar warning, a light ground-attack layer, AI bandits and wingmen, scripted missions, and team multiplayer.

**Core loop**: choose mission → choose aircraft and loadout preset → fly → find bandits on radar → lock (STT) → shoot (AIM-120/R-77 radar missile at long range, AIM-9X/R-73 heat-seeker or gun up close) → defend against incoming missiles (beam/notch + chaff vs radar missiles; break turn + flares vs heat-seekers) → kill or die → debrief (single player) or respawn after 5 s (multiplayer team deathmatch, first team to 25 kills or 12 minutes).

**Target experience**: responsive keyboard flying (≈180°/s roll, ≈6–8 G pulls), credible BVR → merge flow with real decisions (shot range vs aspect, cranking, notching, energy), readable fighter-style green HUD, "Fox Three… Pitbull… Splash" audio feedback, quick multiplayer rounds with friends.

**Original architecture (for orientation only)**: single-threaded renderer process; fixed 60 Hz simulation loop with accumulator; all physics in SI units in a North-East-Down (NED) frame; procedural Three.js geometry (no imported models); canvas-2D HUD; Web Audio + Web Speech; WebSocket JSON relay server for multiplayer where the client was authoritative for its own aircraft and damage and the "host" client simulated AI.

**Roblox adaptation goals**:
1. Port the simulation maths verbatim into Luau (same NED frame, same SI units, same constants) and convert to Roblox space only for rendering/replication.
2. Player aircraft are simulated by their owning client (as originally) and validated by the server; AI, missiles, decoys, damage, scoring and mission/match state become server-authoritative.
3. Single-player missions run in a solo reserved server; multiplayer runs in a shared server.
4. Rebuild the HUD, cockpit displays, menus, effects and audio with Roblox-native objects.

---

## B. NON-NEGOTIABLE REQUIREMENTS

1. Preserve every implemented gameplay mechanic in section C with its constants and formulas. If you change any number, it is a bug unless listed in `DEVIATIONS.md` with a reason.
2. Do **not** use Roblox physics (`VectorForce`, `LinearVelocity`, `AlignOrientation`, constraints, unanchored parts) for aircraft, missiles, bombs, rounds or decoys. They are custom-integrated and moved with `PivotTo`/`BulkMoveTo`. All gameplay collision with the ground uses the analytic terrain function (C3.3), never raycasts.
3. Match the original controls and cameras (section C20, C21) except where Roblox reserves a key; remaps are listed in C21.
4. Reproduce the golden reference values in Appendix B within the stated tolerances.
5. Secure client–server architecture: validate every RemoteEvent on the server; never trust client-sent damage, severity, kills, scores, ammo or missile results.
6. Modular `--!strict` Luau; one responsibility per ModuleScript; no deprecated APIs (`wait`, `spawn`, `delay`, `math.atan2`, `Instance:Remove`, `BodyVelocity`/`BodyGyro`, `UserInputService.MouseIconEnabled` misuse, etc.). Use `task.*`.
7. Never claim a system is complete without running its tests (section H). Fix failures; do not disable features to make tests pass.
8. Do not add unrelated features or monetisation. Do not invent content (aircraft, weapons, scenarios) beyond Appendix A.
9. Maintain `CHECKLIST.md` (implementation checklist with status) and `DEVIATIONS.md` (every unavoidable difference with justification) at the project root throughout the work.

---

## C. DETAILED SYSTEM SPECIFICATIONS

Notation: `clamp(x, lo, hi)`; `lerp(a, b, t) = a + (b − a)t`; `smoothstep(e0, e1, x) = t²(3 − 2t)` with `t = clamp((x − e0)/(e1 − e0), 0, 1)`; `G0 = 9.80665`; `DEG = π/180`. Angles in radians unless suffixed `Deg`. All arrays below are 0-based in the formulas; convert carefully to Luau 1-based tables.

### C1. Frames, units, state

- **Simulation frame NED**: x = North, y = East, z = Down (metres). Altitude MSL = `−z`. Origin = centre of the airbase runway (runway runs along the north–south axis).
- **Body frame**: x = forward (nose), y = right wing, z = down. Hardpoint positions, gun muzzle and pilot eye are body-frame metres from the CG reference point.
- **Attitude**: unit quaternion `q = (w, x, y, z)` rotating body → NED.
  - `rotate(q, v)`: `t = 2·(q.xyz × v)`; `v' = v + w·t + q.xyz × t`.
  - Conjugate rotates NED → body.
  - `quatFromEulerZYX(yaw, pitch, roll)`: cy=cos(yaw/2), sy=sin(yaw/2), cp, sp, cr, sr likewise; `w = cr·cp·cy + sr·sp·sy`, `x = sr·cp·cy − cr·sp·sy`, `y = cr·sp·cy + sr·cp·sy`, `z = cr·cp·sy − sr·sp·cy`.
  - `eulerFromQuat`: `yaw = atan2(2(wz + xy), 1 − 2(y² + z²))`, `pitch = asin(clamp(2(wy − zx), −1, 1))`, `roll = atan2(2(wx + yz), 1 − 2(x² + y²))`, `headingDeg = (yawDeg + 360) mod 360`.
- **State vector** (13 numbers): `[pN, pE, pD, vN, vE, vD, qw, qx, qy, qz, p, q, r]`; p/q/r are body angular rates (rad/s; p = roll rate, q = pitch rate, r = yaw rate).
- **Fixed timestep** `DT = 1/60` s. Frame `dt = min(realDt, 0.1)`; accumulate; run `tick(DT)` while accumulator ≥ DT.
- **Roblox conversion (render/replication only)**: `METERS_PER_STUD = 1`. `world(n, e, d) = Vector3.new(e, −d, −n)` (east = +X, up = +Y, south = +Z; north = −Z = Roblox default look direction).
  ```lua
  -- q = {w,x,y,z} NED body->world; returns CFrame for a model authored nose = -Z, up = +Y, right = +X
  local function nedPoseToCFrame(pn, pe, pd, q)
      local f = Quat.rotate(q, 1, 0, 0)   -- body forward in NED
      local r = Quat.rotate(q, 0, 1, 0)   -- body right in NED
      local d = Quat.rotate(q, 0, 0, 1)   -- body down in NED
      local fW = Vector3.new(f[2], -f[3], -f[1])
      local rW = Vector3.new(r[2], -r[3], -r[1])
      local uW = -Vector3.new(d[2], -d[3], -d[1])
      return CFrame.fromMatrix(Vector3.new(pe, -pd, -pn), rW, uW, -fW)
  end
  -- body-frame offset (x fwd, y right, z down) -> model-local studs (nose -Z):
  local function bodyToLocal(x, y, z) return Vector3.new(y, -z, -x) end
  ```
- Display conversions: kt = m/s × 1.94384; ft = m × 3.28084; NM = m / 1852; fpm = m/s × 196.85.

### C2. Data model

Load all data from Appendix A / `data/*.json`. Types (Luau):
```lua
export type AeroTable = { alphaBreakpointsDeg: {number}, machBreakpoints: {number},
  CL: {{number}}, CD: {{number}}, Cm: {{number}},   -- [alphaIdx][machIdx]
  CYbeta: number, Clbeta: number, Cnbeta: number, Clp: number, Cmq: number, Cnr: number }
export type ControlEff = { machBreakpoints: {number}, CLde: {number}, CMde: {number}, CLda: {number}, CNdr: {number} }
export type Engine = { maxThrustDryN: number, maxThrustWetN: number, idleThrustN: number, spoolTimeSec: number,
  sfcDry: number, sfcWet: number, afterburnerThrottleMin: number }
export type Mass = { emptyMassKg: number, fuelCapacityKg: number, wingAreaM2: number, wingspanM: number, macM: number,
  IxxKgM2: number, IyyKgM2: number, IzzKgM2: number, IxzKgM2: number }
export type Hardpoint = { id: string, posBodyM: {number}, compatibleTypes: {string}, maxStoreKg: number }
export type GunSpec = { id: string, muzzleVelocityMS: number, roundMassKg: number, roundDiameterM: number,
  ballisticCd: number, rateOfFireRPM: number, totalRounds: number, maxRangeM: number }
export type AircraftSpec = { id: string, displayName: string, nation: "USA"|"RUS", aero: AeroTable,
  controlEffectiveness: ControlEff, engine: Engine, mass: Mass, hardpoints: {Hardpoint},
  maxAoADeg: number, maxGPositive: number, maxGNegative: number, gunSpec: GunSpec?, gunMuzzleBodyM: {number}?,
  heatSignatureBaseKW: number, rcsTableM2: {number}, pilotEyePointM: {number}, cockpitFovDeg: number,
  cmdsFlareCount: number?, cmdsChaffCount: number?, groundRestPitchDeg: number?, thrustVectoring: ("pitch"|"3d")? }
export type LoadedStore = { hardpointId: string, weaponId: string, category: string, massKg: number,
  dragPenalty: number, remainingRounds: number }
export type ControlInputs = { pitch: number, roll: number, yaw: number, throttle: number,  -- pitch +1 = pull (nose up), roll +1 = right, yaw +1 = right
  fireGun: boolean, fireMissile: boolean, cycleMissile: boolean, dispenseFlare: boolean, dispenseChaff: boolean,
  toggleGear: boolean, cycleFlaps: boolean, brakeHeld: boolean, speedBrakeToggle: boolean,
  radarAirGroundToggle: boolean, radarSelectNext: boolean, radarLockTarget: boolean, radarUnlock: boolean,
  ejectRequested: boolean, tgpToggle: boolean, tgpLock: boolean, tgpUnlock: boolean,
  wingmanEngage: boolean, wingmanCover: boolean, wingmanRTB: boolean, wingmanRejoin: boolean,
  lookBack: boolean, padlockToggle: boolean }
```
Defaults when absent: `gunMuzzleBodyM = {4,0,0}`, `cmdsFlareCount = cmdsChaffCount = 120`, `groundRestPitchDeg = 0`.
Store drag penalty: `dragPenalty = clamp(missile.dragCd × 0.01, 0.0018, 0.0035)`.
`LAUNCHER_DATALINK_MISSILES = {aim120b, aim260}`. Missile alias `aim9m → aim9x`.

**Aircraft state** (per aircraft): positionNED, velocityNED, attitudeQuat, angularRateBody, alphaDeg, betaDeg, mach, iasKts, altitudeM, gCurrent, gMax, headingDeg, headingRateDegPerSec, pitchDeg, rollDeg, vviMps, throttle, fuelKg, loadedStores, totalMassKg, onGround, gearDown, gearCollapsed, lastTouchdownSinkMS (nil until first touchdown), flaps (0/1/2), speedBrake, brakeHeld, ejected, invincible, sv (13).
Initial values for a fresh aircraft: pos (0,0,−5000), vel (250,0,0), q identity, rates 0, α 2, β 0, Mach 0.75, IAS 485, alt 5000, G 1, throttle 0.3, full fuel, gear up, flaps 0, engine thrust state = idle thrust, AB light-off timer 0.

### C3. Atmosphere, weather, terrain

**C3.1 ISA** (`alt = max(0, alt)`):
- alt ≤ 11 000: `T = 288.15 − 0.0065·alt`; `ratio = T/288.15`; `p = 101325·ratio^(G0/(0.0065·287.05))`; `ρ = 1.225·ratio^(G0/(0.0065·287.05) − 1)`.
- alt > 11 000: `T = 216.65`; `f = exp(−G0·(alt − 11000)/(287.05·216.65))`; `p = 22632·f`; `ρ = 0.3639·f`.
- Speed of sound `a = sqrt(1.4·287.05·T)`; dynamic pressure `q̄ = ½ρV²`.
- Thrust lapse: `lapse(ρ) = max(0.06, (ρ/1.225)^0.78)`.

**C3.2 Weather** — global config: `{surfaceWindFromDeg=0, surfaceWindMS=0, upperWindAltM=10000, upperWindFromDeg=0, upperWindMS=0, turbulence="CALM", cloudCover="CLEAR", visibilityM=60000}`; a preset (Appendix A.11) is merged over these defaults at session start.
- Wind at altitude (NED): if both speeds 0 → 0. `t = clamp(alt/upperWindAltM, 0, 1)`; `speed = lerp(surface, upper, t)`; direction difference wrapped to [−180,180]; `fromDeg = surfaceFrom + dDeg·t`; `toRad = (fromDeg + 180)·DEG`; wind = `(cos(toRad)·speed, sin(toRad)·speed, 0)`.
- Turbulence amplitude (rad/s): CALM 0, LIGHT 0.05, MODERATE 0.15, SEVERE 0.35.
- Turbulence noise: a clock `τ` advanced by DT every RK4 step (one clock per simulation context); `sample(ch) = 0.48 sin(1.73τ + φ) + 0.32 sin(2.41τ + 1.31φ) + 0.20 sin(3.19τ + 0.71φ)`, `φ = ch·2.399963229728653` for channel 0/1/2.

**C3.3 Terrain function** (deterministic; port exactly; N = north m, E = east m):
```
continent = sin(N·1.05e-5 + 1.7)·cos(E·1.23e-5 − 0.6) + 0.55·sin(N·1.05e-5·1.9 + 0.3)·sin(E·1.23e-5·1.6 + 1.2) + 0.32
n = N·8e-5; e = E·6e-5
hills = sin(n)cos(e)·220 + sin(2.4n + 1.1)·sin(1.9e + 0.7)·90 + cos(0.55n + 2.3)·sin(0.75e)·55
mn = N·1.9e-5; me = E·2.3e-5
massif = smoothstep(0.05, 1.15, sin(mn + 0.5)cos(me − 0.8) + 0.4·sin(2.1mn + 1.0)·sin(1.7me − 0.5))
ridge(x) = 1 − |sin(x)|
ranges = ridge(N·1.45e-4 + 1.3)·ridge(E·1.18e-4 − 0.4)·2100
       + ridge(N·3.2e-4 + 0.2)·ridge(E·2.9e-4 + 2.0)·720
       + ridge(N·6.1e-4 − 1.1)·ridge(E·5.5e-4 + 0.7)·240
mountains = massif·ranges
detail = sin(N·5.2e-4 + 0.4)·sin(E·6.1e-4 − 0.2)·42 + cos(N·1.13e-3 − 1.0)·sin(E·9.7e-4 + 0.6)·17
landElev = 8 + max(0, hills) + mountains + detail
seaMix = smoothstep(0.0, 0.2, continent); oceanFloor = −160 + continent·80
h = oceanFloor + (landElev − oceanFloor)·seaMix
distHome = hypot(N, E)
if distHome < 20000: t = smoothstep(6000, 20000, distHome); homeElev = 50 + max(0,hills)·0.3 + detail·0.4; h = homeElev + (h − homeElev)·t
flatN = 1 − smoothstep(3400, 6200, |N|); flatE = 1 − smoothstep(1500, 3300, |E|); flat = flatN·flatE
if flat > 0: h = 50 + (h − 50)·(1 − flat)
return h
```
`terrainHeight(N,E) = max(3, h)` (sea surface at 3 m is the floor); `AGL = −pD − terrainHeight`.
Runway spawn: `N = −2350, E = 0, D = −(sampleTerrainHeight(−2350, 0) + clearanceGearDown)`.

### C4. Flight model (port exactly)

**C4.1 Table lookups** — `interp1D(xs, ys, x)`: clamp to ends; find first segment with `xs[i] ≤ x ≤ xs[i+1]`; linear. `interp2D(xs, ys, T, x, y)`: `xi = idx(xs,x)`, `yi = idx(ys,y)` where `idx` returns 0 if x ≤ first, `len−2` if x ≥ last, else the first i with `xs[i] ≤ x ≤ xs[i+1]`; `tx = (x − xs[xi])/(xs[xi+1] − xs[xi])` (use 1 if the denominator is 0); same for ty; bilinear over `T[xi][yi], T[xi][yi+1], T[xi+1][yi], T[xi+1][yi+1]` (indices clamped to the table size).

**C4.2 Kinematics** (from state vector): wind-relative velocity `(avN, avE, avD) = v − wind(alt)`; `V = |av|`; atmosphere at alt with V; `Mach = V / max(a, 1)`; body velocity `(u, v_b, w) = rotate(conj(q), av)`; `Vt = max(|(u,v_b,w)|, 0.1)`; `α = atan2(w, max(u, 0.1))`; `β = asin(clamp(v_b/Vt, −1, 1))`.

**C4.3 Aero coefficients** (`alphaDeg, betaDeg, Mach, p, q, r, b, c, V`):
```
alphaLook = clamp(alphaDeg, alphaBP[first], alphaBP[last]); machLook = clamp(Mach, machBP[first], machBP[last])
CL = interp2D(alphaBP, machBP, CLtab, alphaLook, machLook)
CD = max(0, interp2D(..CDtab..)); Cm = interp2D(..Cmtab..)
if alphaDeg > alphaMax or alphaDeg < alphaMin then                     -- post-stall blend
  sign = alphaDeg ≥ 0 and 1 or −1; edge = alphaDeg ≥ 0 and alphaMax or −alphaMin
  t = clamp((|alphaDeg| − edge)/(90 − edge), 0, 1); s = t²(3 − 2t)
  aR = clamp(alphaDeg, −90, 90)·DEG; sa = sin(aR)
  CL = lerp(CL, 0.95·sin(2aR), s); CD = lerp(CD, 0.10 + 1.90·sa², s); Cm = lerp(Cm, −0.45·sign, s)
end
den = 2·max(V, 1); p̂ = p·b/den; q̂ = q·c/den; r̂ = r·b/den; βr = betaDeg·DEG
CY = CYbeta·1.0·βr
Cl = Clbeta·βr + Clp·1.4·p̂ + (−0.05)·r̂
Cn = Cnbeta·1.3·βr + Cnr·1.6·r̂ + (−0.03)·p̂
Cm = Cm + Cmq·q̂
```
Control deltas (Mach-scheduled, `interp1D`): `dCL = CLde(M)·δe`, `dCm = CMde(M)·δe`, `dCl = CLda(M)·δa`, `dCn = CNdr(M)·δr`.

**C4.4 Derivative** `f(sv)` with inputs: spec, shaped controls, mass, damage penalties, extra drag ΔCD (stores + gear 0.05 + speed brake 0.12 + asymmetric damage drag), flap ΔCL/ΔCD/ΔCm, inertia {Ixx,Iyy,Izz,Ixz}, CG offset, engine thrust (pre-lapse), fuel, minAlt:
```
maxPitch = 28°, maxRoll = 27°, maxYaw = 24°  (radians)
δe_cmd = −pitch·maxPitch·pitchAuthority; δa_cmd = roll·maxRoll·rollAuthority; δr_cmd = yaw·maxYaw
lateral = max(|roll|, |yaw|); bank = atan2(2(wx + yz), 1 − 2(x² + y²))
assist = (1 − clamp(lateral/0.55, 0, 1))·(1 − clamp(|bank|/(25°), 0, 1))
δe = clamp(δe_cmd, −maxPitch, maxPitch)
δa = clamp(δa_cmd − 0.05·β·assist, −maxRoll, maxRoll)
δr = clamp(δr_cmd − 0.26·β·assist, −maxYaw, maxYaw)
coeffs (C4.3) + deltas
CL = CL + dCL + flapCL;  CD = max(0, CD + ΔCD + flapCD);  Cm = Cm + dCm + flapCm;  Cl += dCl;  Cn += dCn
q̄ = ½ρV² (wind-relative V); S, b, c from spec.mass
Fx = (−CD cosα + CL sinα)q̄S;  Fy = CY q̄S;  Fz = (−CD sinα − CL cosα)q̄S
T = (fuel ≤ 0) and 0 or engineThrust·lapse(ρ)·thrustMultiplier;  Fx += T
gravity in body: gx = 2G0(qz·qx − qw·qy); gy = 2G0(qw·qx + qz·qy); gz = G0(1 − 2(qx² + qy²))
a_body = (F/m) + g_body;  dv/dt (NED) = rotate(q, a_body)
L = Cl q̄Sb;  M = Cm q̄Sc;  N = Cn q̄Sb
M += m·G0·(cg_z cosα − cg_x sinα)·c·0.015·clamp(q̄/3000, 0, 1)
-- gear ground reaction
nearGround = (−pD − minAlt) ≤ 0.6
wow = nearGround and clamp(1 − (−Fz)/(0.9·m·G0), 0, 1) or 0
if nearGround: pitchErr = (pitchDeg − groundRestPitchDeg)·DEG; rollErr = rollDeg·DEG (Euler from current q)
  M += wow(−Iyy·6·pitchErr − Iyy·5·q);  L += wow(−Ixx·6·rollErr − Ixx·5·p);  N += −wow·Izz·2.5·r
-- low-speed pitch assist
cmdFrac = |δe_cmd|/maxPitch
env = clamp(1 − q̄/11000, 0, 1)·clamp((cmdFrac − 0.55)/0.35, 0, 1)·(1 − 0.85·wow)
if env > 0: M += (−δe_cmd/maxPitch)·Iyy·2.4·env
-- thrust vectoring (spec.thrustVectoring and T > 0)
auth = clamp(1 − q̄/8000, 0, 1); arm = 1.6·MAC; maxDefl = 17°
pitchDefl = clamp(δe_cmd/maxPitch, −1, 1)·maxDefl;  M += −sin(pitchDefl)·T·arm·auth·0.55
if "3d": yawDefl = clamp(δr_cmd/maxYaw, −1, 1)·maxDefl;  N += sin(yawDefl)·T·arm·auth·0.4
-- rigid-body rotation
det = Ixx·Izz − Ixz²
ṗ = (Izz(L + Ixz·p·q − (Izz − Iyy)q·r) + Ixz(N + (Ixx − Iyy)p·q − Ixz·q·r))/det
q̇ = (M − (Ixx − Izz)p·r − Ixz(p² − r²))/Iyy
ṙ = (Ixx(N + (Ixx − Iyy)p·q − Ixz·q·r) + Ixz(L + Ixz·p·q − (Izz − Iyy)q·r))/det
q̇uat = ½·q ⊗ (0, p, q, r):  dw = ½(−x·p − y·q − z·r); dx = ½(w·p + y·r − z·q); dy = ½(w·q − x·r + z·p); dz = ½(w·r + x·q − y·p)
out = [vN, vE, vD, dvN, dvE, dvD, dw, dx, dy, dz, ṗ, q̇, ṙ]
```
(Here `q` inside the moment equations is the pitch rate; `q̄` is dynamic pressure.)

**C4.5 RK4 step**: classic RK4 with the same controls/thrust for all four stages (`k1 = f(sv)`, `k2 = f(sv + k1·DT/2)`, `k3 = f(sv + k2·DT/2)`, `k4 = f(sv + k3·DT)`, `sv' = sv + (k1 + 2k2 + 2k3 + k4)·DT/6`). Then:
1. Normalise the quaternion (if length > 1e-6).
2. Ground clamp: if `−pD < minAlt` → `pD = −minAlt`, and if `vD > 0` → `vD = 0`.
3. Ground attitude backstop: if `(−pD − minAlt) ≤ 0.6`: Euler from q; if pitch outside [−6°, +20°], clamp it, rebuild q from (yaw, clamped pitch, roll) and set pitch rate q = 0.
4. Advance the turbulence clock by DT; if airborne (`−pD > minAlt + 0.5`) and amplitude A > 0: add `sample(ch)·A·DT·4` to p, q, r.
Use pre-allocated scratch arrays; allocate only the returned state.

**C4.6 Derived state** (after each step): α, β, Mach, `IAS_ms = V·sqrt(ρ/1.225)`, `IAS_kt = IAS_ms·1.94384`; G = `−Fz_aero/(m·G0)` using **table CL + elevator dCL (pitch-only deltas computed from the shaped pitch, `δe = clamp(−pitch·28°, ±28°)`) + flap ΔCL** and table CD (no penalty multipliers); Euler angles; `VVI = −vD`; heading. `gMax = max(gMax, |G|)`. Heading rate: if horizontal speed before and after > 8 m/s: `ψ = atan2(vE, vN)`, wrap Δψ to ±π, rate = Δψ/DT in deg/s; else 0. `state.throttle = controls.throttle` (raw, before shaping).

**C4.7 Engine** — commanded thrust (sea level, pre-lapse) for throttle t ∈ [0,1], `abMin = afterburnerThrottleMin`:
`t ≤ abMin`: `idle + (dry − idle)·t/max(abMin, 1e-3)`; else `dry + (wet − dry)·(t − abMin)/max(1 − abMin, 1e-3)`.
Dynamics each tick: `wantAB = t ≥ abMin`; `wasWet = thrust > 1.05·dry`; if `not wantAB and wasWet and abHold ≤ 0` → `abHold = 0.35`; if `abHold > 0`: `abHold = max(0, abHold − DT)`; `wetHold = idle + (wet − idle)·abMin`; `commanded = max(commanded, wetHold·abHold/0.35)`. Then `thrust += (commanded − thrust)·(1 − exp(−DT/max(0.05, spoolTimeSec)))`. Only run while fuel > 0 (else thrust input 0).
Fuel burn per tick: `sfc = (throttle ≥ abMin) and sfcWet or sfcDry`; `actual = (fuel > 0) and engineThrust·lapse(alt)·thrustMultiplier or 0`; `fuel = max(0, fuel − sfc·actual·DT·fuelLeakMultiplier)`; fuel = 0 → `damage.engineFailed = true`.

**C4.8 Mass properties**: `mass = empty + max(0,fuel) + Σ store.mass (rounds > 0)`. Fuel CG body = (0.35, 0, 0.22). CG = mass-weighted mean of fuel CG and store hardpoint positions (empty aircraft at origin). Inertia: `ratio = mass/(empty + 0.5·fuelCapacity)`; `Ixx = spec.Ixx·ratio`, same for Iyy, Izz; `Ixz = spec.Ixz`; add parallel-axis terms for fuel and each store (`Ixx += m(y²+z²)`, `Iyy += m(x²+z²)`, `Izz += m(x²+y²)`, `Ixz += m·x·z`); then `Ixx += mass(cgy² + cgz²)·0.15`, `Iyy += mass(cgx² + cgz²)·0.15`, `Izz += mass(cgx² + cgy²)·0.15`.

**C4.9 Flaps** — position 0/1/2 (UP/TO/LDG): ΔCL {0, 0.40, 0.85}, ΔCD {0, 0.018, 0.065}, ΔCm {0, −0.006, −0.014}; placard kt {∞, 250, 210}; `eff = clamp(1 − max(0, IAS − placard)/260, 0.1, 1)`; increments × eff; `blownBack = IAS > placard`. Flaps cycle UP → TO → LDG → UP on each press.

**C4.10 Integration order per aircraft tick** (`integrate(controls)`):
1. penalties ← damage; store drag; mass.
2. Remember previous horizontal velocity and `preSink = max(0, vD)`.
3. ΔCD extras; flap increments at current IAS.
4. `controls = applyFCSLimits(controls)` (C5.1) → `controls = shape(controls)` (C5.2).
5. `clearance = gearDown and clearanceDown or clearanceUp` (Appendix A.2); `minAlt = terrainHeight(N,E) + clearance`.
6. Mass properties; engine dynamics with the shaped throttle (if fuel > 0, else 0).
7. RK4 step; derived state.
8. Ground state: `onGround = (altitude − terrainHeight) ≤ clearance + 0.1`; `brakeHeld = controls.brakeHeld`.
9. Touchdown (not onGround before, onGround now): `lastTouchdownSinkMS = preSink`; if gearDown and sink > 5: `gearCollapsed = true`; FUSELAGE += min(0.6, (sink − 5)·0.15 + 0.2); sink > 9 → structuralFailure. Else if gear up and sink > 3: FUSELAGE += 0.5; sink > 6 → structuralFailure.
10. Ground friction when onGround: heading unit `(cos ψ, sin ψ)`; `vFwd`, `vLat` decomposition; `gearOk = gearDown and not gearCollapsed`; `μroll = gearOk and 0.025 or 0.45`; `μbrake = (brakeHeld and gearOk) and 0.35 or 0`; `μlat = gearOk and 0.85 or 0.65`; reduce |vFwd| by `(μroll + μbrake)·G0·DT` and |vLat| by `μlat·G0·DT` (not below zero); recompose; write into velocity and sv. If horizontal speed < 1e-3, zero it.
11. Fuel burn (C4.7).

### C5. Flight controls

**C5.1 FCS limiter (`applyFCSLimits`)**:
```
αAbs = |alphaDeg|; αSign = alphaDeg ≥ 0 and 1 or −1
increasing = (αAbs < 0.5) and (|pitch| > 0) or (pitch·αSign > 0)
lowSpeed = clamp((250 − IAS_kt)/160, 0, 1)
gate = min(72, maxAoA·2.3); ceiling = lerp(maxAoA, gate, lowSpeed)
if increasing:
   margin = ceiling − αAbs; if margin < 6 then pitch *= clamp(margin/6, 0.15, 1)
   if αAbs > ceiling + 15 then pitch *= 0.05
up = maxG+ − G; if up < 2.5 and rawPitch > 0 then pitch *= clamp(up/2.5, 0.1, 1)
lo = G − maxG−; if lo < 2.0 and rawPitch < 0 then pitch *= clamp(lo/2.0, 0.1, 1)
aoaFrac = clamp(αAbs/max(maxAoA,1), 0, 1); lat = 1 − 0.35·clamp((aoaFrac − 0.85)/0.5, 0, 1)
roll *= lat; yaw *= lat
```
(`rawPitch` = the input pitch before this function; G and α are the previous tick's derived values.)

**C5.2 Control shaping** (per aircraft, persistent axes): `dtS = max(DT, 1/240)`; `aoaFrac` as above; `boost = 1 + 0.15·aoaFrac`; an input is *binary* if it equals 0 or ±1 exactly. τ: pitch 0.008 (binary) or 0.05·boost; roll 0.008 or 0.035·boost; yaw 0.008 or 0.04·boost. Rate caps (/s): binary 50; analog pitch 9, roll 12, yaw 10. `desired = cur + (target − cur)(1 − exp(−dtS/τ))`; `cur += clamp(desired − cur, −cap·dtS, cap·dtS)`. Reset axes to 0 on respawn. Expose the shaped axes for the cockpit stick animation.

**C5.3 Auto-rudder** (player only, option, default ON): `autoYaw = clamp(0.04·betaDeg, −1, 1)`; `manual = clamp(|yaw|/0.3, 0, 1)`; `yaw = clamp(yaw + autoYaw·(1 − manual), −1, 1)`. Applied to the player's controls before `integrate` (i.e. before the FCS).

**C5.4 Player tick order** (`PlayerAircraft.update`): if ejected → nothing. If `structuralFailure` or COCKPIT ≥ 1 → forced eject (not voluntary). G-LOC update with last tick's G (C6), then gate controls (incapacitated: pitch/roll/yaw 0, no fire/cycle/flare/chaff/eject; recovering: pitch/roll/yaw × authority). Eject on rising edge of eject input (voluntary). `integrate` (with auto-rudder if enabled). Decrement weapon-inhibit timer. Gun fire + gun update. Missile fire (edge). Missile system update (with the radar STT track as datalink: only when radar mode is STT). Bomb update. TGP toggle/lock/unlock/update. Missile radar-mode transitions (→ "Pitbull" callout when an own ARH enters ACTIVE). Cycle weapon (edge). Flares (pair) / chaff (single). Gear toggle (edge), flap cycle (edge), speed brake toggle (edge). Radar air/ground toggle (edge, before the radar update), radar update, select next, lock, unlock. RWR update. HMS. GPWS.

### C6. G-LOC physiology (option; default OFF)
Config: base 4.0 G, suit +1.0 G, AGSM max +3.5 G. Each tick with `gz = G` (positive = eyeballs down):
```
gp = max(0, gz); gn = max(0, −gz)
agsmTarget = clamp((gp − 2)/(6 − 2), 0, 1); tc = (agsmTarget > strain) and 0.6 or 0.4
strain += (agsmTarget − strain)(1 − exp(−dt/tc))
fatigue = clamp(fatigue + (strain^1.5/35 − (1 − strain)/22)·dt, 0, 1)
tolerance = 4 + 1 + 3.5·strain·(1 − 0.55·fatigue)
over = gp − tolerance
if over > 0: debt = min(18, debt + min(over, 4)·dt) else debt = max(0, debt − (−over + 1)·0.35·dt)
phase machine:
  GLOC: if debt < 9 then glocTimer −= dt; if glocTimer ≤ 0 → RECOVERY, recoveryTimer = 6
  RECOVERY: recoveryTimer −= dt; if debt ≥ 13 → GLOC, glocTimer = 9; elif recoveryTimer ≤ 0 and debt < 5 → NOMINAL
  otherwise: if debt ≥ 13 → GLOC, glocTimer = 9
redTarget = clamp((gn − 2)/(5 − 2), 0, 1); redTc = (redTarget > redout) and 0.25 or 0.5; redout += (redTarget − redout)(1 − exp(−dt/redTc))
grey = smoothstep(2, 8, debt); black = smoothstep(5, 9, debt)
GLOC: greyout = blackout = 1, authority 0, incapacitated
RECOVERY: f = 1 − clamp(recoveryTimer/6, 0, 1); blackout = max(black, 0.9(1 − f)); greyout = max(grey, 0.6(1 − f)); authority = 0.2 + 0.8f
else: greyout = grey, blackout = black, authority 1, phase = black > 0.85 and BLACKOUT or grey > 0.15 and GREYOUT or NOMINAL
reserve = clamp(1 − debt/13, 0, 1)
```
Disabled → reset everything to nominal. Reset on respawn.

### C7. Damage model (server-authoritative)
Zones 0..1: ENGINE, WING_LEFT, WING_RIGHT, FUSELAGE, TAIL, COCKPIT. `applyHit(zone, severity)` (no-op if invincible): zone = clamp(zone + severity, 0, 1); ENGINE > 0.65 → onFire; ENGINE > 0.85 → engineFailed; FUSELAGE > 0.88 or COCKPIT > 0.80 → engineFailed + structuralFailure; destroyed if ENGINE ≥ 1 or FUSELAGE ≥ 1 or COCKPIT ≥ 1 or (ENGINE > 0.9 and FUSELAGE > 0.6) or (both wings ≥ 1) → structuralFailure.
Penalties: `roll = clamp(1 − 0.65(wl + wr), 0.05, 1)`; `pitch = clamp(1 − 0.75·tail − 0.25·fus, 0.05, 1)`; `thrust = engineFailed and 0 or clamp(1 − 0.85·engine, 0.05, 1)`; `asymDrag = 0.06|wl − wr|`; `fuelLeak = engine > 0.3 and 1 + 6·engine or 1`.
Overall damage (visual tint): `clamp(0.35E + 0.25F + 0.20C + 0.10(WL + WR) + 0.10T, 0, 1)`.
A player is "down" when ejected (voluntary or forced). AI are removed (and counted as kills) when ejected, structurally failed, or ENGINE/FUSELAGE/COCKPIT ≥ 1. Kill credit: the last damager within 10 s of death (else no killer: terrain/stall/eject).

### C8. Guns
Spec in Appendix A.7. Fire while held if rounds > 0 and the fire timer ≤ 0: `timer = 60/RPM`. Round spawn position = `pos + rotate(q, gunMuzzleBodyM)`; velocity = `vel + rotate(q,(1,0,0))·muzzleVelocity`. Round integration (semi-implicit Euler): `k = 0.5·1.1·Cd·π(d/2)²/m`; `s = |v|`; `v += (−k·s·v + (0,0,G0))·dt` (component-wise: vN += −k s vN dt; vE += −k s vE dt; vD += (−k s vD + G0) dt); `p += v·dt`; deactivate when age > 5 s or `pD > 0`. Hit test each tick: distance from each enemy position to the segment (previous round position → new position) < 5 m → hit; zone from offsets d = round − enemy (NED): if |dE| > 2.5 and dE < 0 → ENGINE (sic: uses the east offset as written in the original); elif |dD| > 2.0 → random WING_LEFT/WING_RIGHT; elif dN > 3.0 → COCKPIT; elif dN < −3.0 → TAIL; else FUSELAGE. Severity 0.22. Only the first enemy hit counts; the round is consumed. Muzzle flash visible 0.04 s (scale 3.5). Remaining rounds refill on respawn.
**Roblox**: the shooting client simulates rounds against interpolated remote positions and sends batched hit claims `{targetId, zone}`; the server validates (H/§5.3 of architecture: range ≤ 4500 m to the lag-compensated target, within 15° of the shooter's nose, ammo/time budget, team, alive, ≤ RPM/60 per s) and applies `0.22` to the zone. Severity and zone legality are server-side.

### C9. Missiles (server-authoritative simulation)

Catalogue in Appendix A.7. **Launch** (`launch(weaponId, shooterState, targetId, shooterId, targetPos?, targetVel?, hardpointBody?)`):
- `fwd = rotate(q, (1,0,0))`; `vel0 = shooterVel + fwd·120`; `pos0 = shooterPos + rotate(q, hardpointBody or 0)`.
- `known = targetPos or (0,0,0)`; LOS seed = `normalize(known − pos0)` if known ≠ 0 else `fwd`.
- state: `{age 0, burnActive true, mode = IR_MISSILE and "IR_TRACK" or "INERTIAL", locked true, prevLOS = seed, prevTargetVel = knownVel, lastKnownPos = known, lastKnownVel = knownVel, decoy = nil}`.
- **Weapon selection**: the selectable list = unique `weaponId`s, in `loadedStores` order, of stores with category IR_MISSILE / ARH_MISSILE / AGM_MISSILE / BOMB / LGB and `remainingRounds > 0`; `selectedIndex` is taken modulo the list length; C (cycle) increments it; the HUD name is the weapon id upper-cased (e.g. "AIM120B"), or "GUN" when the list is empty and the aircraft has a gun ("NONE" otherwise). Firing uses the first store of the selected weapon id that still has a round; the gun is always on its own trigger (Space).
- **Player launch rules**: weapon = the selected weapon above. AGM-65: nearest live ground target within 12 km and 30° of the nose (else nothing). Bombs: see C11. Otherwise, if the weapon is in `LAUNCHER_DATALINK_MISSILES` and the radar is not in STT → refuse, set `weaponInhibit = 1.6 s` (HUD "NO LOCK"). Target = STT id → else HMS lock (never set) → else nearest hostile; none → nothing. The store's `remainingRounds = 0` on launch. "Fox Two" for IR, "Fox Three" for ARH.

**Per-tick update** (`dt`):
```
age += dt; if burnActive and age > burnTime: burnActive = false
thrustAcc = burnActive and maxThrust/mass or 0
target = lookup(targetId)    -- aircraft (or ground target for AGM)
if category == AGM:
   if ground target alive: guidePos/Vel = its pos/vel; lastKnown = same; locked = true; mode = "IR_TRACK"
   elif mode ~= "COAST": mode = "COAST"; locked = false
elif target exists:
   if IR_MISSILE:
      lastKnown = guide = target pos/vel
      flares = target.activeFlares
      if seeker and #flares > 0:
         best = selectBestFlare(missilePos, unit(missileVel), gimbalLimitDeg, flares)   -- C10.2
         if best and random() < min(1, dt·4):
            heat = heatSignature(targetSpec, targetState, target − missile)            -- C10.1
            if evaluateFlareSeduction(seeker, max(1, heat), best.heat): commitDecoy(best.pos, best.vel or 0, 1.8); onDecoySuccess("FLARE")
      if mode == "IR_TRACK" and age > 0.8 and angle(missileVel, target − missile) > gimbalLimitDeg: locked = false; mode = "COAST"
   else (ARH):
      isDL = weaponId ∈ LAUNCHER_DATALINK_MISSILES
      if mode ~= "ACTIVE" and |missile − target| < (terminalActivationRangeM or 12000): mode = "ACTIVE"; locked = true
      hasDL = radarTrackPos ~= nil and not (shooter is AI and target is a human player)
      -- radarTrackPos/Vel = the LAUNCHER's datalink track, re-read every tick:
      --   human launcher: the aircraft whose id = launcher radar getSttTargetId() (STT target, or the FIRST track when not in STT — as executed);
      --                   the client sends this id in ClientState (datalinkTrackId); server uses that aircraft's current pos/vel
      --   AI launcher:    its radar's getSttTargetId() or selectedTrackId track
      --   SAM launcher:   none
      -- (Original: datalink was suppressed whenever the missile's target was the local player, i.e. AI/SAM shots at the human never get datalink.)
      if mode == "ACTIVE":
         guide = lastKnown = target pos/vel
         lock = checkARHLock(seeker, missilePos, unit(missileVel), target)              -- C10.3
         locked = lock; if not lock: mode = "COAST"; guide = nil
      elif isDL:
         if hasDL: mode = "DATALINK"; locked = true; lastKnown = radarTrackPos/Vel else mode = "INERTIAL"; locked = false
         guide = lastKnown
      else:
         guide = lastKnown = target pos/vel; if hasDL then lastKnown = radarTrackPos/Vel
      if mode == "ACTIVE":
         chaff = target.activeChaff; nearest = argmin distance
         if nearest and nearest.rcs > 2:
            radial = |dot(targetVel, unit(target − missile))|
            beam = max(0.25, 1 − min(1, radial/250))
            P = min(1, dt·3.2)·beam·(1 − (eccmResistance or 0))
            if random() < P: commitDecoy(chaff.pos, chaff.vel, 2.5); onDecoySuccess("CHAFF")
else (target gone): if mode ~= "COAST": mode = "COAST"; locked = false
-- decoy hold (commitDecoy only sets if no decoy currently held)
if decoyRemain > 0: decoyRemain = max(0, decoyRemain − dt); decoyPos += decoyVel·dt; guide = decoyPos/decoyVel; if decoyRemain == 0: clear decoy
-- guidance
if mode == "COAST": acc = guideCoast()                       -- C9.2
elif guide: acc = guideMissile(guidePos, guideVel)            -- C9.1
   if target exists: fuse = checkProximityFuse(missile, target, dt)  -- C9.3
      if fuse.detonate:
         L = lethality(fuse.miss, lethalRadius)
         if L > 0.3: zone = hitZone(missileVel); sev = L²·1.15; target.applyHit(zone, sev) (+feedback)
            if L > 0.7 and not target.invincible: for z in {FUSELAGE, ENGINE, WING_LEFT, WING_RIGHT}, z ≠ zone: target.applyHit(z, 0.15·L) (silent)
         explode; continue
-- physics
s = |v|; ρ = ISA(max(0, −pD)).ρ; A = π(d/2)²; drag = ½ρ·Cd·A·s²/mass
a = unit(v)·thrustAcc − unit(v)·drag (if s > 0.1) + (0,0,G0) + acc
v += a·dt; p += v·dt                                           -- semi-implicit; NO speed cap (maxSpeedMach is not enforced)
-- ground interactions (age > 0.6, skip the missile's own shooter id)
fuseG = max(proxFuseRadius, 0.6·lethalRadius)
first live ground target with |p − gt| < fuseG: gt.damage(4·lethalRadius·max(0.3, lethality(|p − gt|, lethalRadius))); explode; continue
if −pD ≤ terrainHeight(p) + 0.5: for each live ground target with horizontal distance h < lethalRadius: damage(4·lethalRadius·(1 − h/lethalRadius)); explode; continue
if age > batteryLife or −pD < terrainHeight(p) + 1: explode
```
`guide` for an ARH uses the predicted intercept (C9.1). Missiles explode visually (2.2 s explosion) when removed for any reason.

**C9.1 Guidance (`guideMissile`)**:
```
if ARH: aim = predictedIntercept(missile, guidePos, guideVel)
   speed = max(|vM|, 180); tgo = solveInterceptTime(aim − pM, vT, speed)   -- smallest positive root of |r + vT t| = speed·t; fallbacks: linear case −c/b, else |r|/speed
   tgo = clamp(tgo, 0.05, mode=="ACTIVE" and 3 or 10)
   aT = (vT − prevTargetVel)/max(dt, 1e-3) capped to 90 m/s²
   aimPos = pT + vT·tgo + aT·tgo²/2
r = aim − pM; range = |r|; if range < 1: acc = 0, LOS unchanged
los = r/range; Vc = −dot(vT − vM, los)
λ̇ = (los − prevLOS)/dt
acc = λ̇·N·max(Vc, 50) + (N/2)·(aT_raw − dot(aT_raw, los)·los)     -- aT_raw = (vT − prevTargetVel)/dt, NOT capped
prevLOS = los; prevTargetVel = vT
if ARH:
   alt = max(0, −pM.d); rng = |aimPos − pM|; loftAlt = min(14000, 2500 + 0.12·rng)
   if mode ≠ "ACTIVE" and alt < loftAlt: acc.d −= 12·min(1, (loftAlt − alt)/2000)
   elif mode == "ACTIVE" and alt > (−aimPos.d) + 800: acc.d += 8
clamp |acc| ≤ maxGOverload·G0
```
**C9.2 Coast**: `r = lastKnownPos − pM`; if |r| < 10 → 0; `los`, `Vc = −dot(lastKnownVel − vM, los)`, `λ̇ = (los − prevLOS)/dt`, prevLOS = los; `acc = λ̇·N·max(Vc, 50)` clamped to maxG·G0.
**C9.3 Proximity fuse** (swept): `rel = pT − pM`, `relV = vT − vM`; `t = clamp(relV² > 1e-6 and −dot(rel, relV)/relV² or 0, 0, dt)`; `miss = |rel + relV·t|`; detonate if `miss ≤ proxFuseRadius`.
`lethality(miss, R) = miss ≤ R and 1 or (miss > 3R and 0 or max(0, 1 − (miss − R)/(2R)))`.
`hitZone(vM)`: `s = |vM|`; s < 1 → FUSELAGE; `vD < −0.5s` → ENGINE; `|vE| > 0.4s` → random wing; else FUSELAGE.

**C9.4 SAM launches**: a SAM site whose target is within `samDetectionRangeM` emits an RWR SAM threat; it launches when within `samEngagementRangeM`, its cooldown ≤ 0 (initial cooldown 6 s; after each launch `samReloadSec`), and none of its own missiles are airborne. Launch: synthetic shooter at (gt.N, gt.E, gt.D − 6), velocity 0, attitude `(cos45°, 0, sin45°, 0)` (nose straight up, so the 120 m/s kick is vertical), missile `samMissileId`, target = the threatened player, target pos/vel known at launch.

### C10. Seekers, signatures, countermeasures

**C10.1 IR heat signature**: `dir = unit(target − missile)`; `aspect = dot(dir, rotate(q_target, (1,0,0)))`; `heat = base·(1 + 3·max(0, −aspect))·(0.5 + 0.5·throttle)`. Because `dir` points from the missile *to* the target, a target flying directly away (tail-on shot) gives aspect = +1 → factor 1, and a target flying head-on gives aspect = −1 → factor 4. The original's comment claims tail-on is hottest, but the executed code makes head-on hottest. Port the executed formula exactly and list it in DEVIATIONS only if the developer decides to fix it. (It only matters for the flare-seduction gate, which 400 kW flares nearly always pass.)
**C10.2 Flare choice**: among flares with heat > 0 and distance² ≥ 1, inside the gimbal cone (`acos(dot(unit(vM), unit(flare − pM))) ≤ gimbalLimitDeg`), maximise `heat/dist²`. **Seduction**: false if `flareHeat < 1.5·targetHeat`, else `random() < 1 − flareRejectionCapability`.
**C10.3 ARH lock**: false if range > 40 000 m; false if outside cone `dot(fwdM, unit(target − pM)) < cos(fovDeg or 45)`; false if Doppler notch `|dot(vTarget, unit(target − pM))| < 50`; RCS = `rcsTable[round(aspectDeg/45) mod 8]` where `aspectDeg = acos(clamp(−dot(unit(target − pM), fwdTarget), −1, 1))` (0 = head-on); SNR = `(Pt·G²·λ²·RCS)/((4π)³·max(R,100)⁴) / (1.38e-23·290·1e6·100)`, `G = 10^(gainDB/10)`, `λ = 299792458/(GHz·1e9)`; lock if `SNR ≥ (snrThreshold or 8)`.
**C10.4 CMDS**: stocks from spec (default 120). Flares dispensed as a pair (needs ≥ 2, cooldown 0.5 s): positions `pos + rotate(q, (−2.8, ∓0.35, 0.85))`, velocities `vel + rotate(q, (−0.5, ∓0.8660254, 0))·35`; each flare: heat 400, age 0. Chaff single (cooldown 0.25 s) at aircraft position with aircraft velocity, RCS 25. AI dispense single flares at `pos + (−1.5, 0, 0.5)` with `vel + (0,0,4)` and chaff at the same point with `vel + (0,0,2)` (NED offsets, not body), same cooldowns. Update: flare `drag = max(0, 1 − 1.8dt)`; `vN,vE *= drag`, `vD += 3.5dt`; `p += v·dt`; `heat = max(0, 400·(1 − age/4))`; remove at age > 4. Chaff: `vN,vE *= (1 − 0.9dt)`, `vD += 2dt`; `rcs = max(0.5, 25(1 − age/6))`; remove at age > 6. Refill on respawn.

### C11. Bombs and AGM (code-complete, not exposed in the original UI — implement, keep hidden unless the developer enables them)
Bombs: Mk-82 / GBU-12 (Appendix A.7). Drop with the shooter velocity at the hardpoint position. Each tick: drag `½ρCdA s²/m`, gravity, LGB guidance toward designation `a = clamp(0.6·d̂·s, ±60)` per axis with the vertical component × 0.4; Euler. Detonate if within `lethalRadius` of a live ground target (damage `damageAtCenter·(1 − d/R)` to that target) or at `pD ≥ −0.5` (splash to targets within R horizontally, × 0.85). Timeout 60 s. LGB designation = nearest live ground target within 45° of the nose at release.

### C12. Radar

State: `mode ∈ {OFF, RWS, TWS, STT, GMTI}` (starts RWS), `azimuthDeg = −60`, bars `{6, 2, −2, −6}`, `barIndex = 0`, `elevationBarDeg = 6`, scan rate 60°/s, `tracks` (max 8), `sttTargetId`, `selectedTrackId`, `rangeModeM = 222240` (120 NM).
**Detection range** vs RCS: `Pt = 12000 (USA) / 10000 (RUS)`, `G = 2000`, `λ = 3e8/10e9`, `Pmin = 1e-15`, `L = 6`: `R = (Pt·G²·λ²·RCS/((4π)³·Pmin·L))^(1/4)`. The radar uses the target's **head-on** RCS (`rcsTable[0]`) for detection regardless of aspect.
**Beam**: target az/el in own body frame (`az = atan2(y, x)`, `el = asin(−z/range)`); in beam if `|az − azimuthDeg| < 3` and `|el − elevationBarDeg| < 4`.
**Update** (air modes): trackable = alive and not structurally failed and ENGINE/FUSELAGE/COCKPIT < 1. Advance `azimuthDeg += 60·dt`; when > 60 → −60 and next bar. In STT: if the STT target is trackable → refresh its track (confidence 1) and sync all tracks' kinematics, return; else drop it, mode = TWS. Otherwise for each trackable within `1.5·rangeMode` and within detection range and (in beam or `skipBeamCheck`) → upsert track (new track only if < 8; first track switches RWS → TWS). Sync kinematics of existing tracks; decay `confidence −= 0.1·dt`; remove tracks whose entity is gone or confidence ≤ 0.05. Keep `selectedTrackId` valid (else first track); auto-select first track if none.
**GMTI**: azimuth-only sweep (±4° beam, any depression, only targets ahead), ground targets via their `rcsM2`, same upsert/decay rules.
**Controls**: R toggles air ⇄ ground (`GMTI ↔ RWS`; clears all tracks, selection and STT). T selects next track (cyclic). L locks the selected track (air → mode STT; GMTI → marks the track STT but stays GMTI). U unlocks (STT → TWS, keep the cursor on the previous target).
`getSttTargetId()`: in STT → `sttTargetId`; otherwise → **the first track's id** (or nil).
AI radar (`updateRadarVsBandit`): radar update with skipBeamCheck = true against its one target; if tracked → select it and lock STT.

### C13. RWR, GPWS, HMS, TGP, AWACS

**RWR** (local player, every tick): threats rebuilt each tick. For each hostile with radar on (mode ≠ OFF) within 150 km: body azimuth `atan2(y, x)`; tracked = hostile radar tracks this player (for remote players: `mode == STT and sttTargetId == me`); type TRACK if tracked else SEARCH; priority 4 if STT-on-me, 3 if tracked, else 1. Missiles inbound to the player (any missile whose target is this player and that is "inbound": range < 200, or range < 1500 and closing > 5 m/s, or closing > 25 m/s) → type MISSILE priority 5 with distance; a never-seen missile id sets `hasMissileLaunch` (voice "Missile launch"). SAM emitters → type SAM, priority 4 when engaging else 3.
**GPWS**: `AGLft`; `climbFpm = (AGLft − prevAGLft)/dt·60`; descending if < −200; cooldown: if AGL < 200 ft and descending → "PULL_UP_URGENT", cooldown 1.5 s; elif AGL < 500 ft and descending → "PULL_UP", cooldown 3 s.
**HMS**: cursor = cockpit head az/el; lock is never set (port as display-only).
**TGP**: state `{active=false, gimbalAz=0, gimbalEl=30 (depression), locked=nil, designation=nil, tracking=false}`; P toggles (off clears lock); O locks the closest-to-boresight live ground target within 90° of the pod boresight (boresight body vector `(cos az cos el, sin az cos el, sin el)`); K unlocks; while locked, gimbal follows the target (az clamp ±150°, el clamp −10…90°), designation = target position; target destroyed → unlock.
**AWACS**: orbit position `(cos(θ)·80 km, sin(2θ)·40 km, −10 km)`, θ += 0.012·dt; every 2 s: picture = every aircraft (except the player) within 300 km of the AWACS, classified FRIENDLY/HOSTILE by team (remote players) or nation vs player nation (AI). For each newly seen hostile: BRA callout once — bearing `atan2(dE, dN)` deg 0–359 (rounded, 3 digits), range NM rounded, angels = round(alt·3.281/1000); forget ids that leave the picture. Voice: "Bandit, BRA {bearing} for {range}, angels {angels}" (clips, see C23).

### C14. AI

AI aircraft use the same flight model (`integrate`) without auto-rudder or G-LOC; FCS applies. Fresh AI: spawn position/velocity from the scenario; attitude `quatFromEulerZYX(atan2(vE, vN), 2.5°, 0)`; if they carry no ARH store → 4 nation-default ARH (`aim120b` USA / `r77` RUS) on the first 4 ARH-compatible hardpoints; if no IR store → 2 nation IR (`aim9x` / `r73`) on the first 2 IR-compatible hardpoints. Scenario enemies are spawned with two `r73` on stations `W1` and `E1` (regardless of nation). `bvrCooldown = 6 s` initially; `wvrCooldown = 0`.

**Brain** each tick: inbound threats = every active missile whose target is this AI. Leading threat = smallest time-to-impact among threats within 16 000 m with closing > 50 m/s and TTI < 18 s → evade (overrides behaviour). Else by behaviour:
- **Evade IR**: `az` = missile body azimuth; `pitch 0.9, roll clamp(az/20, ±1), throttle 1, dispenseFlare`.
- **Evade RADAR**: target az ±90° (same side as the missile); `altErr = pD − (initD + 2500 ft·0.3048)`; `pitch = clamp(0.018·altErr − 0.05·VVI − 0.45, −0.6, 0.7)`, `roll = clamp((targetAz − az)/30, ±1)`, throttle 1, dispenseChaff.
- **Evade unknown**: as radar but 1500 ft and `pitch = clamp(0.020·altErr − 0.05·VVI − 0.3, −0.5, 0.7)`, flares unless RADAR, chaff unless IR.
- **FLY_STRAIGHT**: `altErr = pD − initD`; `pitch = clamp(0.03·altErr − 0.06·VVI, −0.40, 0.55)`; `roll = clamp(−0.07·rollDeg, ±0.5)`; throttle 0.72.
- **TURN_CONSTANTLY**: `roll = clamp(0.04(45 − rollDeg), ±0.5)`; `gReq = 1/max(0.25, cos bank)`; `trim = clamp(0.14(gReq − 1), 0, 0.55)`; `pitch = clamp(0.03·altErr − 0.06·VVI + trim, −0.30, 0.80)`; throttle 0.82.
- **AVOIDANCE**: target alt = initD − 152.4; `trim = clamp(0.14(gReq − 1), 0, 0.5)`; `pitch = clamp(0.03·altErr − 0.06·VVI + trim, −0.35, 0.70)`; weave `bankCmd = sin(2π·t/12)·25°` (wall clock); `roll = clamp(0.05(bankCmd − rollDeg), ±0.6)`; throttle 0.9.
- **FOLLOW_BEHIND** (700 m behind leader along leader −x) / **FOLLOW_IN_FRONT** (500 m ahead): desired point → own body az/el (`az = atan2(y,x)`, `el = atan2(−z, x)`); `throttle = clamp(throttle + 0.002·(leaderIAS − IAS) + (dist > D and 0.1 or −0.05), 0, 1)`; `pitch = clamp(el/18, ±1)`, `roll = clamp(az/18, ±1)`.
- **WINGMAN_COVER**: desired = leader + back·650 + right·380 − up 120 m (D −120); throttle step +0.12 if dist > 780 else −0.04; same pitch/roll law.
- **BVR_ENGAGE**: if range < 5000 → WVR_ENGAGE. `az/el` to target (el uses `atan2(−z, max(0.1, x))`); `closing = −dot(r, vT − vA)/max(range,1)`; `envelope(c) = 11000 + 21000·clamp((c/500 + 1)/2, 0, 1)`; fire if cooldown ≤ 0, ARH remaining > 0, |az| < 25°, range < envelope(closing), and own missiles in flight at this target < 1. Crank: if `0 < cooldown < 8.4 s` and range < 70 km: `rollTarget = sign(az)·35 − az`. `throttle = range > 6000 and 1 or (range < 22000 and 0.9 or 0.85)` (note: inside 6 km and outside 22 km cannot both hold; effectively 0.9 inside 6 km). `pitch = clamp(el/18, −0.6, 0.8)`, `roll = clamp(rollTarget/18, ±1)`.
- **WVR_ENGAGE**: lead time `= closing > 20 and min(range/closing, 3) or 0.5`; lead point = target + vT·lead; az/el to lead; aspect = |body az to target|; fire IR if cooldown ≤ 0, IR remaining > 0, range < 3500, aspect < 35°, |az| < 35°; gun if rounds > 0, range < 1200, |az| < 8°, |el| < 12°. Energy: if closing > 70 and range < 1800 → pitchTarget 25, rollTarget 0.4·az; elif IASΔ < −40 and range < 2500 → pitchTarget el + 4, throttle 1; elif IASΔ > 60 and range < 2000 → pitchTarget max(el, 12), throttle 0.85. `pitch = clamp(pitchTarget/16, −0.5, 0.95)`, `roll = clamp(rollTarget/16, ±1)`, throttle default 1.
- **Fire handling**: when the brain requests fireMissile: range < 5000 → fire IR if `wvrCooldown ≤ 0`, then `wvrCooldown = 4`; else fire ARH if `bvrCooldown ≤ 0`, then `bvrCooldown = 12`. Cooldowns decrement each tick.
**Targets**: hostile AI target the player (Roblox MP: nearest opposing-team player — see DEVIATIONS); their guns can hit only that target; their missiles can hit the player and wingmen. Wingmen target the player's STT target if it is a hostile AI, else the first hostile AI, else follow the player; wingman guns can hit hostile AI. AI radar each tick vs its target (C12). Wingman commands (keys 1–4): ENGAGE → BVR_ENGAGE, COVER → WINGMAN_COVER, RTB → FLY_STRAIGHT, REJOIN → FOLLOW_BEHIND (wingmen start in FOLLOW_BEHIND). AI simulation is skipped when > 80 km horizontally from the player; meshes hidden > 120 km.

### C15. Scenarios, spawning, mission evaluation, stats

Scenarios in Appendix A.9. **Spawn**: player at `playerSpawn.positionNED/velocityNED` (keep attitude identity), or runway spawn (C3.3) with gear down, flaps 1 (TO), throttle 0, velocity 0, `onGround = true`. Spawn basis from player velocity: `speed = |v| or 250`; forward `u = (vN/speed, vE/speed)`; right `r = (uE, −uN)` (sic — as executed); `world = origin + u·forward + r·right`, `D = originD + (up or 0)`. Enemies: head-on → velocity `−u·(speedMS or 220)`, else `u·(speedMS or speed)`. Wingmen use `aircraftId == "player_match"` → player's type; velocity = player's. Ground targets: same offsets (`up = 0`), heading default = player track; **decision: place them on the terrain** (`D = −terrainHeight`) — the original left them at the player's altitude (see DEVIATIONS).
**Mission tracker**: objectives `destroy_enemies` (kills ≥ targetCount or initial enemy count), `destroy_ground`, `all_enemies_destroyed`, `all_ground_destroyed`, `takeoff` (started on runway and has been airborne > 30 m AGL), `land` (has been airborne and landed safely). Lose checks first (ejected voluntarily → "ejected"; killed → "killed"; time limit → "failure"); win when every non-optional objective is complete. Landed safely = on ground, gear not collapsed, IAS < 60 kt, last touchdown sink < 5 m/s, |N| < 2600 and |E| < 130. End delays: success/failure 2 s, killed/ejected 4 s (single player), abort 0.5 s. If the player is down and no outcome fired (no lose conditions), still end ("killed" or "ejected").
**Sortie stats**: missilesFired, missileHits, Pk = hits/fired, gunRoundsFired (= total − remaining), gunHits, flares used, chaff used, decoyDefeats, incomingMissiles (unique inbound ids), maxG (|G|), minAGL (≥ 0 samples), maxMach, topSpeedKts (IAS), timeToFirstKill.
**Result** for debrief/logbook: kills, groundKills, deaths, flightTimeSec, aircraftName, missionName, outcome, objectivesCompleted/Total (non-optional), objective labels `[x]/[ ]`, stats, landing {sink, gearIntact} if on ground.

### C16. Sessions, pause, respawn

- **Solo session** (single-player): one player in a reserved Theatre server. Escape-equivalent pause key opens the pause menu (RESUME, RESTART MISSION, CONTROLS, ABORT TO DEBRIEF, VOLUME slider) and **freezes the whole server simulation** (AI, missiles, timers) and the client sim; the frozen frame keeps rendering. Restart = respawn everything from the scenario with the same aircraft/loadout/options. Abort → outcome "aborted" after 0.5 s.
- **Multiplayer session**: pause menu shows "MULTIPLAYER — SESSION STILL LIVE, YOUR AIRCRAFT KEEPS FLYING" and does not pause anything (no Restart).
- **Death in MP**: show the respawn overlay ("SHOT DOWN"/"EJECTED", killer name, "BAILOUT"/"DESTROYED", standings, "RESPAWN IN n") for 5 s, then respawn: reset aircraft (position (0,0,−5000) then scenario spawn, full fuel, damage cleared, weapons/gun/CMDS refilled, G-LOC reset, control shaping reset, radar unlocked, own missiles/bombs cleared, gear up, flaps 0, speed brake off, selected weapon 0), then scatter: random heading, N and E uniform in ±3000 m around the spawn altitude, speed 250 m/s along the heading, attitude = yaw-only quaternion. Players joining get an extra spawn offset of 600 m east × (join index − 1).
- **Death in solo**: outcome → debrief (no respawn).
- **Kill credit**: last damager within 10 s.
- **Debrief** (title by outcome: "MISSION COMPLETE", "MISSION ABORTED", "MISSION ABORTED — EJECTED", "MISSION FAILED — AIRCRAFT DESTROYED", "MISSION FAILED"): sections COMBAT, FLIGHT ENVELOPE, LANDING (sink, "COLLAPSED" if gear collapsed), CAREER; button "RETURN TO LOADOUT" (or "RETURN TO LOBBY" in MP). A match-end exit in MP skips the personal debrief and returns to the lobby. Every sortie is recorded in the logbook.

### C17. Multiplayer match rules (server-authoritative)

Defaults: mode TDM, scoreLimit 25 (1…500), timeLimitSec 720 (0…7200; 0 = none), scenarioId "dogfight"; max 16 players; teams BLUE/RED (default BLUE); callsign ≤ 24 chars, sanitized (strip control chars; render as text only).
- **Host**: the first player to join; when the host leaves, the longest-present remaining player becomes host ("host-changed"). Only the host can change config (not while LIVE), start the match, or request a rematch, and choose the scenario (any scenario is allowed; AI in it are simulated by the server for everyone).
- **Phases**: LOBBY → (host START MATCH / START ANYWAY) → LIVE (reset all K/D and team scores, clear AI, start time limit) → ENDED (score limit reached by a team → that team wins; time limit → leading team or draw). REMATCH (host) → LOBBY with K/D reset. Players ready up ("READY UP"/"READY ✓"); the host's button reads "START MATCH" when all ready, else "START ANYWAY"; "MATCH LIVE" while live.
- **Scoring**: a player's death increments their deaths (unless ENDED); a valid opposing-team killer gets a kill and, only while LIVE, the killer's team score +1 → may end the match. Self-kills, teammate-kills and unknown killers count the death with no killer. AI kills give personal kills only (never team score). Deaths debounced 3 s per player.
- **Friendly fire off**: teammates are not radar-trackable, not lockable, not hittable (filter the hostile list *and* enforce on the server).
- **Match end board**: "{TEAM} TEAM WINS" (BLUE `#7ab8ff`, RED `#ff8080`) or "DRAW", team scores, MVP = most kills (tie → fewer deaths; nobody with 0 kills), board, own stats, buttons REMATCH (host; others see "Waiting for the host to start the next match…"), shuffle-and-rematch (flips own team), LEAVE. Weapons are inhibited after the buzzer.
- **HUD in MP**: match score "BLUE n — m RED" with own side brightened, "FIRST TO 25"; link quality "LINK 42ms" (amber > 120 ms, red > 250 ms or no data > 1 s: "NO DATA 1.2s"); hold N for the scoreboard; kill feed (4 lines, 6 s, newest on top; own kill green `#00ff44`, own death red `#ff2020`, else `#aaccbb`; "killer ✕ victim" or "victim went down").
- **Replication & interpolation**: snapshots 20 Hz; remote aircraft use a 24-snapshot buffer, render delay = `clamp(meanGap + 2·meanAbsDeviation, 100, 400)` ms over the last 30 arrival gaps (120 ms until 4 gaps exist), lerp position/velocity, slerp attitude, extrapolate ≤ 400 ms; drop duplicate snapshots (identical quantised position). Quantise: positions/velocities 2 dp, quaternion 5 dp, throttle 3 dp, decoys 1–2 dp.
- **Roblox transport replaces** IP/port/LAN/password/probe/version handshake: Hub offers PUBLIC MATCH (matchmaking into a public Theatre server) and PARTY CODE (create → 6-character code mapped to a reserved server access code in MemoryStore with a 6 h TTL; join by code). Friends can also join via the Roblox friends list.

### C18. Persistence (DataStore, per user)
Settings: lastAircraftId, lastScenarioId, glocEnabled (false), autoRudder (true), invertPitch (false), masterVolume (0.8), postFXQuality ("HIGH"), lastTimeOfDay ("DAY"), lastWeatherPreset ("CLEAR"), callsign (""), lastTeam ("BLUE"), lastLoadoutPreset ("BALANCED"), loadoutByAircraft (aircraftId → hardpointId → weaponId|"none"). Logbook: append `{timestamp, missionName, aircraftName, outcome, kills, groundKills, deaths, flightTimeSec, landingSinkMS|nil, stats}`, keep the newest 200. Career: sorties, wins (outcome success), kills, groundKills, deaths, K/D (= kills if no deaths), flight hours, missile Pk (Σhits/Σfired), best (lowest) landing sink. Use `UpdateAsync`, retry with backoff, session-lock the profile, save on settings change (debounced 5 s) and sortie end, and on `PlayerRemoving`/`BindToClose`.

### C19. Menus (Hub place, monospace green style)

Palette: background `#0a0f0a`; primary text/borders `#00ff88`; secondary `#66aa88` / `#88bb88`; headings `#aaffcc`; button background `#0a2a0a` with 2 px `#00ff88` border; USA names `#4488ff`, RUS names `#ff4444`. Font: monospace (`Enum.Font.Code` or `RobotoMono`). Version badge top-right.
1. **Main menu**: title "FSIM" (letter-spaced), tagline "COMBAT FLIGHT", buttons "SINGLE PLAYER — Missions and free flight", "MULTIPLAYER — Host or join a LAN session" (reword to "Public match or party code"), career line "{sorties} sorties · {kills} air kills · K/D {kd} · {hours} h" if any sorties.
2. **Mission select**: "FSIM — SELECT MISSION", "← MAIN MENU", cards (name + description) for the six scenarios in catalogue order (Traffic Pattern, Free Flight, Dogfight (Multiplayer), Head-On BVR, CAP with Wingman, Strike Package), briefing panel, "CONTINUE TO LOADOUT". Default selection Head-On BVR.
3. **Loadout**: "FSIM — SELECT AIRCRAFT", "← CHANGE MISSION"; aircraft grid cards: name (nation colour), role (uppercase), five bars ACCEL/TURN/REACH/STEALTH/SURVIV (values in Appendix A.6; bar track `#16301f`, fill `#00ff88` selected / `#3d8f66`), blurb. LOADOUT: presets DOGFIGHT / BALANCED / BVR with hints ("Short-range IR, stations left empty. Lightest — best acceleration and turn." / "Full rack, mixed IR and radar. No strong preference." / "Full rack, radar-heavy. Reaches furthest, costs you in the merge.") and a summary (count, mass, drag); collapsible "Per-station detail" with one dropdown per hardpoint listing "(Auto / Empty)" + every missile whose category the station accepts among AIM-9X Sidewinder, AIM-120B AMRAAM, AIM-260 JATM, R-73 Archer, R-77 Adder (nation-agnostic); editing a station clears the preset selection ("Custom load — pick each station below."). Preset algorithm in C19.1. ENVIRONMENT: time of day (Dawn/Day/Dusk/Night) and weather (Clear/Scattered cloud/Broken cloud + wind/Overcast + turbulence), defaulted from the scenario; locked in MP ("Locked in multiplayer — all pilots fly the same conditions."). SETTINGS: master volume slider (%), graphics quality HIGH/MEDIUM/LOW. FLIGHT OPTIONS: "G-LOC blackout — sustained high-G greys out your vision and can knock you out; off for new pilots", "Auto Rudder (turn coordinator) — keeps sideslip near zero; disable for full manual coordination", "Invert pitch — default is sim-style: W pitches down, S pitches up". CONTROLS: the controls reference grid (C21). Button "LAUNCH MISSION". Persist all choices.
4. **Multiplayer lobby** (in the Theatre server before/between matches): PILOTS roster (callsign, aircraft, team, ready, ★ host; note "★ host · friendly fire is off — you cannot lock or hit your own side"), YOUR AIRCRAFT (aircraft picker, callsign field, side BLUE/RED, loadout preset), Scenario grid (host clickable; note "You run the AI for everyone…" → reword "The server runs the AI…"; non-host "Flying {scenario}, chosen by the host."), LAUNCH panel (ready / start / status text / "LAUNCH MISSION").

**C19.1 Preset algorithm**: weapons per nation: RUS → IR `r73`, radar `r77`; USA → `aim9x`, `aim120b`. Classify stations: accepts IR and ARH → flexible; IR only → IR; ARH only → radar-only; neither → "none". Radar share: DOGFIGHT 0, BALANCED 0.5, BVR 1; radar cap: DOGFIGHT 2, others ∞. `flexRadarWanted = round(#flexible·share)`; for flexible stations in hardpoint order: index < flexRadarWanted and radarUsed < cap → radar, else IR; then radar-only stations get radar while radarUsed < cap, else "none". (Resulting per-station layouts are listed in Appendix A.5.)
If a player launches with no stores at all, default loadout: 2 IR on the first 2 IR-compatible stations + 4 ARH on the first 4 ARH-compatible stations (nation weapons).

### C20. Cameras (Scriptable camera)

- **Cockpit (default)**: camera at `aircraftPos + rotate(q, pilotEyePointM)`; orientation = aircraft attitude × head yaw (about up, negative = right) × head pitch; `FieldOfView = cockpitFovDeg` (vertical); near plane small. Head freelook by **right-mouse drag**: sensitivity 0.005 rad/px, limits yaw ±80° (π/2.2), pitch ±40° (0.7 rad). Released: ease to centre `×exp(−12·dt)`. Look-back (hold J): head goes to ±160° yaw over the shoulder nearer the current yaw (pitch 0), easing `k = 1 − exp(−12dt)`. Padlock (toggle M): head tracks the radar STT target, else the selected track (never an undetected aircraft), yaw/pitch clamped ±160°/±60°; no target → release. G head-shake: vertical jitter `±(G − 4)·0.008/2` m above 4 G. Hide the player's own exterior model in cockpit view; show the cockpit interior.
- **External/chase**: orbit at distance 30 m (wheel: ±0.05 per wheel delta unit, clamp 8–200), azimuth 0 (behind for a north-heading jet), elevation 0.3 rad (right-drag: az += 0.006·dx, el clamp −0.5…1.2); look at the aircraft; FOV 60°. Look-back adds π to azimuth. Padlock: camera on the far side of own aircraft from the target: `pos = own − dir·distance + up·0.22·distance`, look at own aircraft.
- Toggle cockpit/external: Tab (keyboard) / View button (gamepad).

### C21. Controls

Keyboard (original → Roblox; **bold** = remapped because Roblox reserves the original key):

| Action | Original | Roblox default |
|---|---|---|
| Pitch down / up (W pushes nose down) | W / S | W / S |
| Roll left / right | A / D | A / D |
| Yaw left / right | Q / E | Q / E |
| Throttle up / down (±0.25 per s, start 0.3) | Shift / Ctrl | LeftShift / LeftControl (disable shift-lock) |
| Gear toggle | G | G |
| Flaps cycle UP→TO→LDG | V | V |
| Wheel brakes (hold) | B | B |
| Speed brake toggle | X | X |
| Fire gun (hold) | Space | Space |
| Fire missile / bomb | F | F |
| Cycle missile | C | C |
| Flares (hold for repeated pairs) | Z | Z |
| Chaff (hold) | H | H |
| Radar air ⇄ ground | R | R |
| Radar select next track | T | T |
| Radar lock (STT) | L | L |
| Radar unlock | U | U |
| Look back (hold) | J | J |
| Padlock toggle | M | M |
| TGP power / lock / unlock | P / O / K | P / O / K |
| Wingman engage / cover / RTB / rejoin | 1 / 2 / 3 / 4 | 1 / 2 / 3 / 4 (disable Backpack CoreGui) |
| Scoreboard (hold) | N | N |
| Left / right MFD page | F1 / F2 | F1 / F2 (verify not reserved; fallback `[` / `]`) |
| Toggle camera | Tab | Tab (disable PlayerList CoreGui; fallback `` ` ``-less key `Y`) |
| Pause | Esc | **Backspace** (Esc opens the Roblox menu and cannot be bound) |
| Eject | ` (backquote) | **Backquote if bindable, else hold Shift+E 0.5 s** |
| Debug overlay | F12 | **F8, admins/Studio only** |
| Fullscreen | F11 | (Roblox-managed) |
| Free look | Right-mouse drag | Right-mouse drag |
| External zoom | Mouse wheel | Mouse wheel |
Analog keyboard axes are −1/0/+1 (A held key wins over the stick for that axis). One-shot actions are edge-detected (rising edge) per sim tick: fireMissile, cycleMissile, gear, flaps, radar toggle/select/lock/unlock, padlock, speed brake, TGP toggle/lock/unlock, wingman commands. Held: fireGun, flare, chaff, brake, lookBack, eject (rising edge inside the aircraft code). Invert-pitch option flips pitch.
Gamepad (standard layout): left stick X → roll, left stick Y → pitch (pull back = nose up unless invert), right stick X → yaw, right stick Y → throttle rate (push up = more, 0.6 per s at full deflection); radial deadzone 0.12 then rescale, expo 0.35 (`out = (1 − e)·x + e·x³` on the rescaled magnitude); RT fire gun, LT fire missile (analog threshold 0.4), RB cycle missile, LB countermeasures (flares **and** chaff), A gear, B speed brake, X flaps, Y wheel brakes, D-pad up radar air/ground, down select next, left unlock, right lock, L3 TGP power, R3 TGP lock, View camera toggle, Menu pause.
Controls reference shown in Loadout and Pause (groups FLIGHT, WEAPONS, COUNTERMEASURES, RADAR / AVIONICS, VIEW, WINGMEN, MISC, CONTROLLER) — update key names to the Roblox mapping.

### C22. HUD (ScreenGui, vector "LineCanvas")

Build a `LineCanvas` module: pooled thin Frames for line segments (position at midpoint, `Size = (length, thickness)`, `Rotation = deg(atan2(dy, dx))`, `AnchorPoint = (0.5, 0.5)`), polylines, rectangles (4 segments or a Frame with `UIStroke`), circles/arcs (N-segment polylines, N ≈ 16–32, or an ImageLabel ring), filled triangles (rotated ImageLabel of a triangle texture), text (`TextLabel`, monospace, `TextStrokeTransparency` for contrast). Each frame `begin()` → draw calls → `finish()` hides unused pooled objects. Repaint at most 30 Hz unless a flash/feed/scoreboard is active (then every frame). Colours: HUD green `#00ff44`, amber `#ffb000`, red `#ff2020`, blue (own missile midcourse) `#66ccff`, pitbull `#ffe66d`, friendly `#4d9dff`, dim green `#226644`, label green `#88bb88`. Default line width 1.5 px; base font 12 px monospace.

Layout (W × H = viewport; `cx = W/2`, `cy = H/2`): `uiScale = clamp(min(W/1920, H/1080), 0.75, 1.35)`; `padX = round(clamp(0.014W, 10, 34))`; `padY = round(clamp(0.014H, 8, 24))`; `headingBandH = round(clamp(30·uiScale, 22, 38))`; `bottomReserve = round(clamp(68·uiScale, 52, 92))`; `sideTapeOffset = round(clamp(0.24W, 170, 370))`; `airspeedX = max(padX, cx − sideTapeOffset − 22)`; `altimeterX = min(W − padX − 44, cx + sideTapeOffset − 22)`; `lowerClusterY = cy + clamp(0.11H, 74, 142)`; radar scope `w = clamp(220·uiScale, 185, 270)`, `h = clamp(170·uiScale, 145, 210)`, `x = cx − w/2`, `y = min(H − bottomReserve − padY − h, lowerClusterY)`; RWR ring centre `x = clamp(cx + w/2 + 120·uiScale, cx + w/2 + 80, W − padX − 62)`, `y = clamp(radarY + 0.55h, padY + headingBandH + 66, H − bottomReserve − 62)`; TTI panel at `(W − padX − 146, padY + headingBandH + 6)`; LAR bar `x = clamp(altimeterX − clamp(58·uiScale, 44, 74), cx + 68, W − padX − 12)`, `y = clamp(cy − 118·uiScale, ttiY + 66, H − bottomReserve − 150)`; weapons status at bottom-left `y = H − padY`; CMDS counters 36·uiScale above it.

**External (chase) view draws everything below. Cockpit view draws only the "safety net"** (master caution line; a flashing 5 Hz red banner "◄ MISSILE 045 ►" with the first inbound missile's relative bearing; selected weapon label bottom-centre "GUN 511" or "AIM120B  x4") because the rest is on the glass HUD and MFDs.

Elements (external view):
1. **Heading tape** top-centre: box 260 × 24 at `(cx − 130, padY)`; ±30° visible (`pxPerDeg = 260/60`); tick every 1°, major every 10° (10 px) with label = heading/10·10; filled caret at bottom centre; current heading 3-digit bold 13 px.
2. **Attitude ladder** centred, screen-fixed, rotated by −roll: rungs every 5° from −40…40 (skip 0), 6 px per degree, 35 px half-length for 10° multiples (labels both sides) else 18 px, gap ±5 px, alpha 0.7; horizon line ±(10…60) px at `pitch·6` px, width 2.
3. **Airspeed tape** (left, `airspeedX`, centred `cy`): 44 × 120 box; ticks every 10 kt within ±100 kt of current (`dy = (kts − v)/100·60`), major every 50 kt with label; current value box (black 60 % behind) bold 14 px.
4. **Altimeter** (right): radar altitude `R####` (AGL ft − 5, ≥ 0) when AGL ≤ 5000 ft and AGL > −3 m, span ±600 ft, step 100, major 500; else baro `B####`, span ±2000, step 200, major 1000.
5. **G-meter** at `(airspeedX + 2, cy + 80·uiScale)`: "x.xG" bold 13 px coloured green / red > 7 G / pink < −2 G, or by G-LOC reserve (< 0.35 red `#ff4444`, < 0.65 yellow `#ffcc33`, incapacitated `#ff2222`); "MAX x.xG"; reserve bar 46 × 4 (track `#003311`); "AGSM" cyan `#66ddff` when strain > 0.25.
6. **Throttle bar** and **fuel gauge** right of the G-meter (`+80`, `+106` px; y = cy + 50·uiScale), AB threshold marked at `afterburnerThrottleMin`.
7. **Mach** "M 0.85" at `(airspeedX + 2, cy − 80·uiScale)`; **VVI** "VVI +1200" (fpm) at `(altimeterX + 2, cy + 80·uiScale)`.
8. **Flight path marker** screen-fixed at `(cx + β/60·W/2, cy − α/40·H/2)`: circle r 5, wings 5→14 px, tail 5→12 px up.
9. **Nose reticle** (chase only): project the point 1000 m ahead of the nose; circle r 7 + 3 ticks, label "NOSE" 9 px.
10. **Master caution** under the heading tape (`y = padY + headingBandH + 4`, bold 15 px, centred), highest priority wins: BREAK (inbound missile < 6 km, red, flashing 2 Hz) 100; MISSILE (red, flashing) 90; FUEL EMERG (< 10 %, red, flashing) 80; NO LOCK (weapon inhibit active, amber) 50; BINGO FUEL (< 20 %, amber, flashing) 40; AOA (α > 25°, amber) 30; GEAR (gear down and IAS > 300 kt, amber) 20.
11. **Weapons status** (bottom-left) and **CMDS counters** "FLARE nnn" / "CHAFF nnn" (green; amber ≤ 5; red 0); "DECOY" amber `#ffcc00` bold 13 px for 2 s after a successful decoy (fades).
12. **Radar B-scope** (C22.1). 13. **RWR ring** (C22.2). 14. **Missile TTI panel** (146 × (20 + 3·14)): "MSL TTI", up to 3 own missiles soonest first: "M1 12.3s TRK" / "A2 4.1s PB" (pitbull, `#ffe66d`) / "MEM" for coast; TTI = range/closing if closing > 5 else range/missile speed if > 10 m/s else "--.-".
15. **LAR bar** (C22.3). 16. **FLIR inset** (TGP active): square `180·uiScale` at top-right below the heading band, green border.
17. **Status strip** bottom-centre: GEAR box 44 × 16 (filled green when down), flap segments [UP 28][TO 24][LDG 32] (active filled; amber `#ffaa00` when blown back), SB 28, BRK 32; dim `#226644` when off.
18. **Wingman badge** "WM [ENGAGE]" upper-left (flashes filled for 2 s after a command; "----" before any).
19. **Damage panel** upper-left when overall damage > 0.01 or fire or engine failed (zones bars; fire/failed warnings).
20. **STT designator** (radar mode STT and target is a hostile): red corner brackets, half-size `clamp(atan2(wingspan, max(60, range))·pxPerRad, 8, 46)`, converging over 0.45 s on a new lock from +13 % of screen; centre dot after acquisition; data block right of the box: "{range NM}NM", "VC {+kt}", "ASP {deg}{L|R}", "{±alt kft}K M{target Mach}"; shoot cue below the box: TOO CLOSE (amber), IN RNG (green), SHOOT (green), SHOOT flashing 4 Hz inside the NEZ (C22.4). Off-screen (beyond 56 px margin or behind): red dashed arrow from 38 px to 0.3·min(W,H) from centre toward the target with "{offBoresight}°  {range}NM".
21. **Gun funnel** (C22.5) and 22. **Missile lead indicator** (C22.6) while locked.
23. **Situational markers**: hostiles within 120 km — yellow `#ffd54d` square half-size `clamp(12 − range/12000, 5, 12)` + "{km}km" (+ callsign for human players); friendlies — blue circle + km + callsign; own missiles — diamond r 7 (`#66ccff`, filled `#ffe66d` when pitbull); inbound missiles — pink `#ff6aa8` diamond r 8.
24. **Landing aids**: gear down → AoA indexer left of centre (`cx − 132·uiScale`): top chevron amber when α > 11° (slow), donut green when 7–11° (on speed), bottom chevron amber when α < 7° (fast); "AOA x.x"; AGL < 460 m → radar-altitude box "R 120" below centre (amber when gear down, AGL < 150 m and sink > 4 m/s).
25. **Kill feed** (right, below the FLIR area), **match score**, **link quality**, **scoreboard** (hold N), see C17.
26. **Feedback**: hit dealt — four white (gun, 0.25 s) or yellow `#ffdd55` (missile, 0.6 s) ticks around the centre springing outward; kill — expanding ring 18→64 px + "SPLASH" bold 15 px for 1.4 s; hit taken — red radial edge vignette for 0.45 s, alpha `(0.20 + min(0.35, 0.35·severity))·t²`.

**C22.1 Radar B-scope**: box; header: "{range NM}nm", mode text, "{n}T"; bar strobe "B{n} EL±{deg}"; faint range lines at ¼, ½, ¾ and azimuth lines at −30, 0, +30; bottom az ticks every 15°; scan cursor line at the current azimuth (air modes); left-gutter elevation strobe; STT azimuth line (white, 0.4 α). Tracks within ±60° and range mode: x = `x + (az + 60)/120·w`, y = `y + h − range/rangeMode·h`; velocity leader (12 s ahead, ≤ 22 px); symbols: locked → white square 10; system/selected (TWS) → caret + square 8; selected → yellow `#ffee00` corner brackets; GMTI → chevron; coasting (confidence < 0.6) → dashed square; else dot r 3; labels: range NM and altitude kft (9 px). Alpha `max(0.3, min(1, conf + 0.15))`. DLZ staple on the right gutter (Rmax/Rmin ticks, thick NEZ band, range caret green inside LAR else amber). STT: "Vc ±kt". Hint "T:sel  U:unlock" or "T:sel  L:lock" grey 8 px.
**C22.2 RWR ring**: radius 60; outer ring α 0.35; inner lethality ring 0.62r α 0.15; nose ▲ at 12 o'clock, ticks at 3/6/9. Symbol radius fraction: MISSILE `clamp(d/40000, 0.14, 0.55)`; SAM 0.6 (engaging) / 0.78; TRACK 0.62 (lock) / 0.74; SEARCH 1.0; de-conflict close azimuths (< 8°) by stepping 0.16 inward. New emitter strobe line for 1.2 s (red for missiles, amber otherwise). Symbols: MISSILE red rotated square + "M" + distance ("14k"/"3.5k"), flashing 4 Hz; SAM "⊙" (red if top priority else orange `#ff8800`); TRACK "T" (red `#ff2020` lock / `#ff4444`); SEARCH "S" amber `#ffaa00`; yellow ring around the top-priority symbol (priority ≥ 3). Banner "◄ MSL 045 ►" above the ring flashing 4 Hz when any missile inbound.
**C22.3 LAR** (`computeLARInfo(missile, own, target)`): `rangeRate = dot(r, vT − vO)/range`; `closing = −rangeRate`; `altF = clamp(0.8 + ownAlt/50000, 0.8, 1.2)`; `closF = clamp(0.55 + (closing + 120)/520, 0.45, 1.15)`; `Rmax = maxRange·altF·closF`; `Rmin = (ARH and 1800 or 500) + max(0, −closing)·5`, clamp to [300, 0.5·maxRange]; `Rmax = max(Rmin + 1000, Rmax)`; `nez = ARH and 0.62 or 0.52`; `Rne = clamp(Rmin + (Rmax − Rmin)·nez, Rmin + 300, Rmax − 250)`; inRange = Rmin ≤ range ≤ Rmax; inNEZ = Rmin ≤ range ≤ Rne. Bar 12 × 134 with "LAR", missile id, filled NEZ segment (green 25 %), ticks RMAX/RNE/RMIN, caret (green in range / amber), status "IN NEZ"/"IN LAR"/"OUT RNG"/"TOO CLOSE", range km; "NO TGT" when no STT target. Target for LAR = STT target (or HMS lock).
**C22.4 Shoot cue**: needs an A/A missile selected; TOO_CLOSE if range < Rmin; NONE if > Rmax; geometry good if the missile lead solution's off-boresight ≤ seeker limit (IR: gimbal limit; others 30°): SHOOT (or SHOOT_NEZ inside NEZ), else IN_RNG. Rising edge of SHOOT/SHOOT_NEZ while in STT plays the "Shoot" callout.
**C22.5 Gun funnel** (gun has rounds, STT target): `solveGunLead` (C22.7) → aim point projected to screen; tiers: PK if range ≤ 0.4·maxRange and TOF ≤ 0.95 s and impactSpeed/muzzle ≥ 0.6; IN if range ≤ maxRange and TOF ≤ 1.6 and ratio ≥ 0.45; else FAR (amber). Smooth the pipper (τ = clamp(0.05 + 0.05·TOF, 0.05, 0.12)) and range/TOF (τ 0.18). Funnel: 18-step rails from far range `clamp(0.8·maxRange, 800, 1600)` (top) to 180 m (bottom), half-width `clamp(atan2(wingspan/2, r)·pxPerRad, 9, 0.34W)`, height `clamp(0.2H, 95, 165)`, faint fill; gates at 1200/900/600/400 m; sliding "fit" caret with chevrons at current range; pipper ring r 9 + cross ticks, centre dot filled when IN/PK; expanding pulse ring (1.3 Hz IN, 2.8 Hz PK); entry flash 0.45 s when the tier improves; labels range (m) and "T0.7"; "SHOOT" flashing 8 Hz in PK, "IN RNG" in IN.
**C22.6 Missile lead indicator**: `computeMissileLeadSolution` (iterate 6×: predicted target at t; distance; boost time min(t, burn); `boostEnd = min(maxMach·a, own + 0.7·(thrust/mass)·boost)`; avg boost speed = mean(own, boostEnd); coast speed = max(own + 120, 0.72·boostEnd); covered = …; `t *= dist/covered`, clamp 0.2–25); off-boresight of the aim point; optimal launch angle = `clamp(seekerLimit·lerp(0.62, 0.24, clamp(range/maxRange)), 4, max(8, 0.85·seekerLimit))`; colour green ≤ optimal, amber ≤ max(optimal + 1, seekerLimit), else red; dashed line from centre to a diamond at the aim point, smaller diamond on the target, tick on an arc around centre, label "ANG 12°".
**C22.7 Gun lead (`solveGunLead`)** — drag-aware fixed point: own pos/vel, target pos/vel, muzzle speed, k from C8. `tof = clamp(range/Vm, 0.02, 6)`; aim = LOS; 8 iterations: predicted target `= pT + vT·tof`; march a virtual round (step 1/120 s, same drag+gravity) from own pos with `vOwn + aim·Vm` until it travels the predicted range (cap `min(6, 2·tof + 0.5)`); `newTof`; miss = predicted − round pos; `aim = normalize(aim·predRange + miss)`; stop when |miss| < 0.5, aim change < 1e-4 and |Δtof| < 5e-4. Aim point = own + aim·presentRange. Reference result in Appendix B.7.

**Glass HUD (cockpit)**: 512 × 256 canvas mapped on a 0.34 × 0.20 m transparent plane 0.58 m ahead, 0.14 m below the eye, tilted 26°, additive green. Angular field 13° × 9°; symbology placed by angle from boresight (world-referenced): airspeed box left ("452", "M 0.85", "6.2G"), altitude box right ("R/B####", VVI fpm), heading tape top, pitch ladder + horizon world-referenced, flight path marker from velocity vector, STT designator with data block and shoot cue, DLZ column on the right inner edge, own-missile TTI lower-left ("M1 12s"), "MSL" banner when a missile is inbound, selected weapon bottom-centre. Implement as a `SurfaceGui` (`LightInfluence = 0`, `Brightness` ≈ 2) on a part with `Transparency = 1`, using the same LineCanvas.
**MFDs**: two 256 × 256 displays (`mfd_left` starts on RADAR, `mfd_right` on EW), pages cycle RADAR → EW → STORES → DATALINK → FLIR (F1/F2). RADAR: B-scope; EW: RWR ring on dark red `#110000`, "EW / RWR", "FLR: n", "CHF: n"; STORES: stacked weapon counts (selected white, others `#4488ff`) + gun rounds + LAR info, background `#001122`; DATALINK: AWACS picture, rings 50/100/150/200 NM, own ship dot green, contacts coloured by classification, background `#000011`; FLIR: pod view of ground targets (stylised: crosshair, target boxes, "TRK"/"NO TGT").

### C23. Audio

SoundGroups: Master (volume = user setting, default 0.8), Engine, Weapons, Warnings, Voice, World. Asset keys follow the original filenames (Appendix: ASSET_MIGRATION). Behaviour:
- **Engine** loop `engine_idle`: `PlaybackSpeed = 0.85 + 0.4·throttle` (τ 0.3 s), `Volume = 0.15 + 0.45·throttle` (τ 0.2 s); engine failed → fade out (τ 0.8 s) and play `engine_flameout` once (voice "Engine flameout").
- **Gun**: hold → start loop (`gun_20mm` if RPM > 3000 else `gun_30mm`), spin-up: PlaybackSpeed from 0.82 (20 mm) / 0.74 (30 mm) to 1 over the spin-up; release → fade loop (τ 0.03–0.06 s) and play `gun_20mm_tail`/`gun_30mm_tail`.
- **IR growl** (an IR missile selected): cold loop `ir_growl_cold` and hot loop `ir_growl_hot`. Without hostiles: acquired = true, strength 0.14. With hostiles: nearest hostile `d` and `dot = cos(angle between own velocity and LOS)`; locked = d < 5000 and dot > 0.64; acquired = d < 15000 and dot > 0.35; strength = `clamp(0.6·clamp((15000 − d)/12000) + 0.4·clamp((dot − 0.35)/0.65))` (≥ 0.8 when locked). Hot loop when locked (PlaybackSpeed 1.04), else cold loop with PlaybackSpeed `0.88 + 0.58·strength`, volume scaled by strength.
- **RWR tones** priority MISSILE > STT LOCK > TRACK > none: loops `rwr_launch` (vol 0.55) / `rwr_lock` (0.45) / `rwr_track` (0.40); a one-shot `rwr_search` ping (0.45) for each newly appearing SEARCH emitter; voice "Missile launch" on a new inbound missile.
- **One-shots**: missile launch (`missile_launch` 0.8) + "Fox Two" (IR) / "Fox Three" (ARH); "Pitbull" when an own ARH goes ACTIVE; "Shoot" on the shoot-cue rising edge; "Pull up, terrain" (`pull_up`) / "Pull up, pull up" (`pull_up_urgent`); hit taken `hit` (thump 140 Hz fallback); hit dealt `hit_dealt` (gun tick 1150 Hz 50 ms throttled to ≥ 70 ms apart, vol 0.5; missile 820 Hz 160 ms, vol 0.95); kill "Splash"; explosions positional, gain `clamp(1 − distance/4000)` (silent beyond 4 km); countermeasures "Chaff" / "Flares" callouts queued without overlap (both dispensed → "Chaff" then "Flares").
- **System callouts**: engine fire (`engine_fire_left`) once per fire; bingo fuel at ≤ 20 % (re-arm above 25 %); fuel low at ≤ 10 %; "Flight controls" when |α| > 0.92·maxAoA or |G| > 0.88·maxG+ (10 s cooldown); "Altitude" when altitude MSL < 150 m, VVI < −8 m/s and airborne (10 s cooldown).
- **AWACS**: "Bandit, BRA {bearing digits} for {range} , angels {angels}" assembled from clips.
- Pause (solo) pauses all sounds.

### C24. Visual world and effects

- **Lighting** by time-of-day preset (Appendix A.10): map sun direction to `Lighting.ClockTime`/`GeographicLatitude` (or set `Lighting` sun position via `ClockTime` + `GeographicLatitude` solving for the given direction), sun colour → `Lighting.ColorShift_Top`/`Atmosphere.Color`, ambient → `Lighting.Ambient`/`OutdoorAmbient`, exposure → `Lighting.ExposureCompensation = log2(exposure/1.1)` relative to DAY, bloom strength → `BloomEffect.Intensity`, star opacity → `Sky.StarCount` (0 → 0, 1 → 3000), sky gradient colours → `Atmosphere.Color/Decay` approximations, fog colour → `Atmosphere.Color`.
- **Weather visuals**: cloud cover → `Workspace.Terrain.Clouds.Cover` (CLEAR 0.12, SCATTERED 0.42, BROKEN 0.7, OVERCAST 0.97 — the original sky shader cloud amounts), visibility → `Atmosphere.Density/Haze` so that terrain fades out around `visibilityM`; rain particles around the camera when turbulence is MODERATE/SEVERE (1800/4000 drops, 25–60 m/s).
- **Airbase** (at N/E origin, elevation 50 m): runway 60 × 5000 m dark `#33343a` along north–south; centreline 0.9 m wide `#e8e8e8` (4800 m); piano keys 5 bars 6 × 26 m at each end (9 m spacing, 60 m in from the ends); taxiway 22 × 360 m at (E 200, N +600 i.e. three.js z −600 → N = +600); edge lights every 120 m both sides (1.2 m cubes, warm white `#fff2d0`, 2 m outside the edge), threshold lights green `#30ff50` at the north end (z = −2500) and red `#ff3020` at the south end (z = +2500) every 10 m across, PAPI 4 boxes 3 × 1.4 × 3 m left of the south approach (2 white, 2 red static), 12 approach lights every 60 m extending south; hangar 50 × 18 × 80 `#556677` at (x 340, z −700), tower 8 × 35 × 8 `#8899aa` at (260, −350) with a dish r 6 on top (three.js coordinates x = east, z = south; convert with C1). Lights glow at night (Neon + PointLight).
- **Aircraft visuals**: exterior model per type (ASSET_MIGRATION), LOD box model beyond 5 km, hide beyond 120 km; gear lerp over 3 s; flaps group visible when flaps > 0; store meshes visible while loaded; damage tint and fire; afterburner plume per nozzle (dry orange `#ffa25a`, AB blue `#83cbff`, intensity with throttle; engine failed → off); contrails above 7500 m; ejected → hidden.
- **Effects**: explosion 2.2 s (max 20 concurrent, recycle the oldest); flares (bright point + smoke, 4 s); chaff sparkle cloud (spread ~4 m, 6 s); missile smoke trail during burn + glow fading after burnout over 0.5 s; muzzle flash 0.04 s; tracers (yellow `#ffdd00` small spheres r 0.15 m or a Beam).
- **G-effects PostFX**: greyout → `ColorCorrectionEffect.Saturation = −0.85·greyout` (edges stronger: add a soft edge-darkening ImageLabel), `Brightness −= 0.28·greyout`; blackout → full-screen vignette (radial gradient image) whose clear-centre radius shrinks from 1.15 (none) to 0.10 of the half-diagonal; redout → red overlay with radius 1.0 → 0.30 and strength = redout.

---

## D. ROBLOX ARCHITECTURE (required)

Places: **Hub** (menus, lobby browser, persistence UI) and **Theatre** (flight). During Studio development run everything in Theatre with a one-place fallback (menus as ScreenGuis before spawning; `RunService:IsStudio()` skips teleports).

```
ReplicatedStorage/FSim/
  Shared/Constants, Types
  Shared/Math/{Quat, Vec, Frames, TableLookup}
  Shared/Data/{Aircraft, Weapons, GroundTargets, Scenarios, Environment, SoundIds, TextureIds}
  Shared/Physics/{Atmosphere, Weather, Terrain, AeroCoefficients, ControlEffectiveness, FlapModel, MassProperties, FlightKinematics, FlightModel, FCS, GLOCModel, Ballistics}
  Shared/Sim/{AircraftSim, DamageModel, Radar, RadarDetection, RWR, CMDS, GPWS, TargetingPod, AWACS, MissileGuidance, IRSeeker, ActiveRadarSeeker, Warhead, MissileSim, GunSim, BombSim, TargetingComputer, MissionTracker, SortieStats, Presets, Identity}
  Shared/Net/{Protocol, Validation, Quantize}
  Shared/Tests/*
  Remotes/ (RemoteEvents + UnreliableRemoteEvents, created by the server bootstrap)
  Assets/{AircraftModels, LODModels, CockpitModels, Stores, Missile, GroundTargets, Effects}
ServerScriptService/FSimServer/Bootstrap (Script) + {SessionService, PlayerFlightService, EntityService, AIService, WeaponService, DamageService, MatchService, MissionService, ReplicationService, PersistenceService}
StarterPlayer/StarterPlayerScripts/FSimClient/Bootstrap (LocalScript) + {ClientController, InputService, LocalFlight, LocalWeapons, Avionics, WorldView, CameraController, Cockpit, HUD/*, PostFX, AudioController, Menus/*}
```
Remotes (C→S): `ClientState` (Unreliable, 20 Hz: seq, pos, vel, quat, throttle, gear, flaps, speedBrake, radarMode, sttTargetId, datalinkTrackId, firingGun, ejected), `RequestLaunch`, `GunHits`, `Dispense`, `GroundImpact`, `Eject`, `WingmanCommand`, `TgpCommand`, `PauseRequest`, `LobbyAction`, `AbortMission`. (S→C): `WorldSnapshot` (Unreliable 20 Hz: aircraft, missiles, decoys), `DamageUpdate`, `HitFeedback`, `KillFeed`, `Scoreboard`, `MatchState`, `LaunchResult`, `MissionEvent`, `Respawn`, `SessionConfig`, `ServerCorrection`.
Authority: own aircraft physics → client (validated); damage, deaths, kills, scores, stores/ammo/CMDS counts, missiles, decoys, bombs, AI, SAMs, ground targets, mission and match state → server.
Server validation (minimum): finite numbers; world bounds ±150 km N/E, altitude −10…30 000 m; speed ≤ 1100 m/s; displacement per update ≤ mean speed·Δt·1.5 + 50 m; |q| = 1 ± 0.05; rate limits per remote (state 30/s, gun hits 15/s, dispense 10/s, others 5/s); gun-hit rules (C8); launch rules (C9); host-only lobby ops; config bounds. On violation: drop, correct (`ServerCorrection`), count strikes, kick after repeated strikes.
Client loop: input in `BindToRenderStep(Input)`; sim in a 1/60 accumulator on `PreSimulation`; camera `BindToRenderStep(Camera+1)`; render sync with `workspace:BulkMoveTo`; HUD/MFD 30 Hz. Server loop: `Heartbeat` accumulator at 1/60 (AI → missiles/decoys/bombs → SAMs → damage → mission/match), replication at 20 Hz with relevance filtering (≤ 150 km).
Lag compensation: server keeps 1 s of each player's validated states for gun-hit rewind (rewind = measured one-way latency + interpolation delay, clamp 0–0.4 s).
Characters: Theatre sets `Players.CharacterAutoLoads = false` (or anchors/hides the character); camera is Scriptable while flying; disable shift-lock, Backpack, PlayerList (Tab), Health, EmotesMenu CoreGuis.
See `ROBLOX_ARCHITECTURE.md` for the full rationale and data-ownership table.

## E. ASSETS AND ENVIRONMENT

- No original 3D/texture assets exist; all visuals were procedural. Export the original procedural meshes (if available) or rebuild per ASSET_MIGRATION: 10 exteriors (+ gear/flap sub-models, nozzle/muzzle/hardpoint/eye Attachments, PrimaryPart at the CG reference), 10 LOD boxes (fuselage 9–11 × 0.7 × 0.9–1.1 m, wing 3.5 × 0.12 × 7.5–9 m, single/twin tails; USA `#5a6678`, RUS `#778866`), 9 cockpits + placeholder (`mfd_left`, `mfd_right`, `glass_hud`, stick/throttle/pedal pivots), stores (table in ASSET_MIGRATION §2.4), missile (body cylinder r 0.12→0.15 × 2.35 m, nose cone 0.62 m, 4 tail fins 0.72 × 0.42 m at −0.95 m, 4 canards 0.36 × 0.22 at +0.82 m; body `#f0f0f0`, fins `#a8a8a8`), ground targets (box sizes/colours Appendix A.8; SAM: 4 vertical tubes r 0.4 × 5 m + rotating dish r 1.2 on a mast, 1.2–1.8 rad/s; T-90: turret cylinder r 1.2–1.4 × 0.8 + 4 m barrel tracking the player at 0.8 rad/s; frigate: superstructure box).
- Terrain: bake the C3.3 function into Roblox Terrain for N, E ∈ ±60 km (8-stud sampling; materials Sand < 30 m, Grass, LeafyGrass 430–950 m, Rock 1000–1500 m and steep slopes, Slate/Basalt 1550–2100 m, Snow above 1650 m on gentle slopes), water up to 3 m. Keep a command-bar bake script in the project.
- Sounds: see C23 and ASSET_MIGRATION (licence check for non-generated files; record voice clips for the missing callouts and AWACS digits).

## F. IMPLEMENTATION ROADMAP (do in order; test each stage before the next)
S0 project skeleton → S1 math/frames/data/atmosphere/terrain function → S2 headless flight model to Appendix B.11 → S3 input + cameras + world view (F-16 flying) → S4 server weapons + damage → S5 radar, RWR, AI, Head-On BVR scenario, mission end, minimal HUD **(vertical slice)** → S6 terrain/airbase bake, Traffic Pattern → S7 full HUD → S8 cockpit/glass HUD/MFDs → S9 multiplayer TDM → S10 Hub menus/persistence/teleports → S11 audio → S12 effects/PostFX/time-of-day/weather → S13 performance → S14 fidelity verification. Details and per-stage acceptance in `IMPLEMENTATION_ROADMAP.md`; if you do not have it, use section H as the stage gates.

## G. CODING INSTRUCTIONS
- Write complete, working Luau — no placeholders, no TODO stubs in shipped paths. Every module `--!strict`; hot numeric modules `--!native`.
- Port formulas literally; keep the original variable names in comments for traceability (e.g. `-- FlightModel.ts: pitchAssistEnv`).
- Hot loops: no table/Vector3/CFrame allocation per RK4 stage; reuse scratch arrays; cache spec lookups; avoid closures in per-tick code; avoid `Instance.new` per frame (pool missiles, rounds, effects, GuiObjects).
- Use `task.wait/defer/delay`, `RunService` events, `math.atan(y, x)`, `table.clear`, `Random.new()` (seeded per system) instead of `math.random` where determinism helps tests.
- Validate every RemoteEvent argument type and range on the server; never trust client severity/damage/kills.
- Handle `PlayerAdded`/`PlayerRemoving` (clean entities, missiles owned by the player keep flying but credit is dropped if the shooter left, as in the original server), character respawns (keep flight state independent of Humanoid), and `BindToClose` (flush DataStore).
- Keep modules small and single-purpose; expose explicit typed APIs; no global state except the per-simulation turbulence clock and weather config (each owned by a `SimContext` object so server and client contexts do not interfere).
- Document every manual Studio action in `SETUP.md` (asset ids, place ids, Terrain bake, Lighting, API access).
- Maintain `CHECKLIST.md` (every item of section I with status) and `DEVIATIONS.md`.
- Test each system (section H) before starting the next stage; when a test fails, fix the cause — never loosen tolerances without recording why in `DEVIATIONS.md`.

## H. ACCEPTANCE TESTS

Run headless tests from a Studio `Script` (server context) or command bar using the Luau modules directly with `DT = 1/60`. Tolerances: closed-form ±0.5 %; integrated flight ±5 % (speed, altitude change, G) and ±3° (attitude); missiles ±10 % (time, speeds).

1. **Math**: quaternion round trips; `nedPoseToCFrame(identity).LookVector = (0,0,−1)`; `world(1,0,0) = (0,0,−1)`; `world(0,1,0) = (1,0,0)`; `world(0,0,1) = (0,−1,0)`.
2. **Atmosphere / terrain / tables**: Appendix B.1, B.2 exact; interp2D at table corners equals the corner values; post-stall CL at α = 45° equals `lerp(CL_edge, 0.95, smoothstep(0.25))` computed by hand.
3. **Engine**: Appendix B.9.
4. **Flight**: all Appendix B.11 runs for all 10 aircraft; turn-rate regression bands; F-22 sustained turn > F/A-18C; a parked aircraft on the runway (gear down, throttle 0, **wheel brakes held**) does not move (braking decel (0.025 + 0.35)·g ≈ 3.7 m/s² exceeds idle-thrust acceleration ≈ 0.4 m/s²) and does not pitch away from its rest attitude; with brakes released at idle it creeps forward slowly, as in the original; touchdown at 6 m/s collapses gear, 10 m/s destroys.
5. **FCS (pure-function unit tests, values derived from the formulas in C5.1)**: F-16C (maxAoA 27, maxG 9), IAS 300 kt, α = 24° (pitch increasing), G = 8, inputs pitch 1 / roll 1 → output pitch = 1 × 0.5 (AoA margin 3/6) × 0.4 (G margin 1/2.5) = **0.200**, roll = 1 − 0.35·((24/27 − 0.85)/0.5) = **0.97278**; Su-35 (maxAoA 30) at IAS 120 kt → ceiling = lerp(30, 69, 0.8125) = **61.6875°**; at α = ceiling + 16 with pitch increasing → pitch × 0.15 (floor) × 0.05 = **0.0075**; F-16C at α = 2°, G = −2 (maxG− = −3) pushing (pitch −1) → × clamp(1/2, 0.1, 1) = **−0.5**. Post-stall reachability (cobra with thrust-vectoring jets at low speed) was **not** measured in the original during analysis — verify it side by side with the original build if available and record the result.
6. **G-LOC**: Appendix B.10 (phase GLOC reached between 13 and 14 s at 9 G; recovery NOMINAL only after debt < 5 and timers expire).
7. **Weapons**: Appendix B.12 five runs (hit, destroyed, time ±10 %); a missile passing a target at 1200 m/s closure with 5 m true miss detonates; lethality(10, 10) = 1, lethality(20, 10) = 0.5, lethality(31, 10) = 0; severity 1.15 at lethality 1 destroys; gun: 511 M61 rounds, 6000 rpm → 100 rounds/s; round from 0 m/s aircraft at muzzle 1030 m/s slows per drag k = 0.5·1.1·0.3·π·0.01²/0.1 ≈ 5.18e-4 /m; server rejects a gun hit claimed at 5 km or on a teammate.
8. **Seekers/decoys**: Appendix B.4; flare seduction probability per tick for AIM-9X = min(1, 4/60)·0.18 when a qualifying flare is in the cone (Monte-Carlo 100 000 trials ±1 %); chaff P for AIM-120B vs a perfectly beaming target = (3.2/60)·1·0.45.
9. **Radar**: Appendix B.3; scan bar period 2 s per bar (120°/60°/s); max 8 tracks; RWS → TWS on first contact; R clears tracks; L/U transitions; target outside beam not detected in normal scan.
10. **AI/scenario**: Head-On BVR: no hostile missile in the first 6 s; first hostile launch > 3 s and > 20 km; at most one hostile missile per shooter in flight at once and ≤ (number of shooters) fired in the first 30 s; Appendix B.5 envelope values; bandits evade an inbound AIM-120 by beaming + chaff.
11. **Missions**: killing both MiGs → success after 2 s; time limit 900 s in Strike Package → failure; Traffic Pattern: take off (> 30 m AGL) then land softly (< 5 m/s, < 60 kt, on runway) → success.
12. **Camera/Input**: every binding in C21 performs its action; edge-triggered actions fire once per press; gamepad deadzone/expo curve values (x = 0.12 → 0; x = 1 → 1; x = 0.5 → (1 − 0.35)·r + 0.35·r³ with r = (0.5 − 0.12)/0.88).
13. **HUD**: in chase view every element of C22 renders; LAR caret position for Appendix B.6 geometry; master caution priority order; HUD repaint ≤ 2 ms.
14. **Multiplayer** (Studio Clients and Servers, 3 clients, simulated 150 ms latency): scores identical on all clients; team score ends the match at the limit; teammates not lockable/hittable; respawn after 5 s within ±3 km; host leaves → new host; remote aircraft move smoothly (no visible stepping at 20 Hz); bandwidth ≤ 40 KB/s per client.
15. **Persistence**: settings and logbook survive rejoin; logbook trimmed to 200.
16. **Performance**: client 60 FPS on a mid-range PC with 10 AI + 20 missiles + full HUD; server heartbeat ≤ 6 ms with 16 players.
17. **Edge cases**: fuel exhaustion → engine failed, glide continues; flying below sea level impossible; leaving the baked terrain area keeps correct ground collision; a missile whose target leaves the game coasts and expires; pausing in solo freezes missiles mid-air; disconnect during a match removes the aircraft for others within 1 snapshot timeout (2 s).

## I. FIDELITY CHECKLIST (copy into CHECKLIST.md)

- [ ] NED/body frames, quaternion conventions, 60 Hz fixed step
- [ ] ISA atmosphere, thrust lapse, wind layers, turbulence
- [ ] Terrain function + runway pad + 3 m sea floor; baked visual terrain
- [ ] Aero tables + post-stall + damping gains + control effectiveness (10 aircraft)
- [ ] Gear spring/WOW, ground attitude backstop, friction, brakes, touchdown damage
- [ ] Low-speed pitch assist, thrust vectoring (F-22 2-D; Su-35, Su-57 3-D)
- [ ] Engine spool + AB hold, fuel burn, flame-out
- [ ] Mass/CG/inertia with stores and fuel
- [ ] FCS carefree limiter, control shaping, auto-rudder option
- [ ] Flaps with blow-back, speed brake, gear drag
- [ ] G-LOC model + visuals + control lockout (option, default off)
- [ ] Damage zones, penalties, fire, engine failure, structural failure, forced eject
- [ ] Guns (both cannons), swept hits, zones, 0.22 severity, server validation
- [ ] Missiles: 6 types (+ AIM-260 WIP), APN, intercept lead, loft/dive, IR gimbal, ARH datalink/ACTIVE/COAST incl. oscillation quirk, R-77 truth guidance, no speed cap
- [ ] Proximity fuse swept, lethality, secondary fragments, ground damage, battery
- [ ] Flares (pairs, 400 kW decay, latch 1.8 s), chaff (25 m², latch 2.5 s, beam factor, ECCM)
- [ ] Radar RWS/TWS/STT/GMTI, bars, beam, detection equation, 8 tracks, decay, controls
- [ ] RWR passive model, priorities, SAM, missiles, launch voice
- [ ] GPWS, AWACS BRA, TGP, HMS cursor
- [ ] AI: 7 behaviours + WVR + evasion, fire discipline, cooldowns, spawn delay, culling
- [ ] SAM sites
- [ ] Six scenarios, spawn geometry (incl. right-vector quirk), objectives, win/lose, end delays
- [ ] Sortie stats, debrief, logbook, career line
- [ ] Cameras: cockpit freelook/look-back/padlock/G shake, external orbit/zoom/padlock
- [ ] Controls: keyboard (with documented remaps), gamepad
- [ ] HUD chase overlay (all 26 elements), cockpit safety net, glass HUD, MFD pages
- [ ] Audio: engine, gun, growl, RWR, callouts, explosions, AWACS
- [ ] Lighting presets ×4, weather presets ×4, fog/visibility, clouds, rain
- [ ] Aircraft models ×10 + LOD + gear/flaps/stores/damage/afterburner/contrails
- [ ] Effects: explosion, flare, chaff, trail, muzzle flash, tracers
- [ ] Multiplayer TDM: host, phases, ready, teams, friendly fire off, scoring, respawn, match end board, kill feed, scoreboard, link quality, interpolation
- [ ] Hub menus: main, mission select, loadout (cards, bars, presets, per-station, environment, options, controls), lobby
- [ ] Persistence (settings + logbook) in DataStore
- [ ] Pause (solo freezes server), restart, abort

## J. COMPLETION CRITERIA

The recreation is complete only when:
1. Every item in section I is implemented and checked in `CHECKLIST.md`.
2. Every acceptance test in section H passes (attach the test output to `CHECKLIST.md`).
3. Appendix B golden values are reproduced within tolerance for all ten aircraft and the five missile runs.
4. A human playtest of each scenario (solo) and a 3-player TDM match completes without errors in the output log.
5. All deviations are listed in `DEVIATIONS.md` with justification; there are no undocumented differences.
6. `SETUP.md` lets a new developer reproduce the place from the repository (asset ids, Terrain bake, Lighting, API access, place ids).
7. No deprecated APIs, no unvalidated remotes, no per-frame Instance churn in hot paths (verified with the MicroProfiler).

## APPENDIX A — DATA TABLES (generated from the original source; do not hand-edit)

Every number below was exported programmatically from the original TypeScript data modules. The same data is available as JSON in `roblox-migration/data/*.json` — prefer loading those JSON files (e.g. pasted into a ModuleScript as a string and decoded with `HttpService:JSONDecode`) over retyping. All units SI unless stated. Body frame: +x forward, +y right, +z down (metres).

### A.1 Aircraft scalar parameters

| id | name | nation | empty kg | fuel kg | S m² | b m | MAC m | Ixx | Iyy | Izz | Ixz | maxAoA° | maxG+ | maxG− | TVC | heat kW | flares | chaff | gun | eye [x,y,z] | FOV° |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| f22 | F-22A Raptor | USA | 19700 | 8200 | 78.04 | 13.56 | 4.5 | 28000 | 175000 | 195000 | 1800 | 26 | 9 | -3 | pitch | 18 | 96 | 96 | m61a1 | [4.5,0,-1.35] | 80 |
| f35a | F-35A Lightning II | USA | 13154 | 8382 | 42.7 | 10.7 | 3.4 | 12000 | 72000 | 82000 | 1100 | 25 | 9 | -3 | none | 22 | 72 | 72 | m61a1 | [3.8,0,-1.25] | 85 |
| f16c | F-16C Fighting Falcon | USA | 8570 | 3175 | 27.87 | 9.45 | 3.05 | 9496 | 55814 | 63100 | 982 | 27 | 9 | -3 | none | 35 | 90 | 90 | m61a1 | [3.5,0,-1.2] | 75 |
| f15c | F-15C Eagle | USA | 12700 | 6103 | 56.5 | 13.05 | 4.3 | 18300 | 140000 | 158000 | 1500 | 28 | 9 | -3 | none | 55 | 120 | 120 | m61a1 | [4,0,-1.4] | 75 |
| fa18c | F/A-18C Hornet | USA | 10433 | 4925 | 37.16 | 11.43 | 3.51 | 14000 | 90000 | 102000 | 1200 | 30 | 7.5 | -3 | none | 40 | 60 | 120 | m61a1 | [3.8,0,-1.3] | 78 |
| fa18e | F/A-18E Super Hornet | USA | 14552 | 6780 | 46.45 | 13.62 | 4 | 21000 | 128000 | 143000 | 1800 | 30 | 7.5 | -3 | none | 48 | 60 | 120 | m61a1 | [3.8,0,-1.3] | 78 |
| mig29 | MiG-29A Fulcrum | RUS | 10900 | 3500 | 38.06 | 11.36 | 3.74 | 16000 | 85000 | 98000 | 1100 | 28 | 9 | -3 | none | 50 | 60 | 60 | gsh301 | [3.6,0,-1.3] | 75 |
| su57 | Su-57 Felon | RUS | 18000 | 10300 | 78.8 | 14 | 4.6 | 24500 | 185000 | 205000 | 2000 | 30 | 9 | -3 | 3d | 28 | 128 | 128 | gsh301 | [4.5,0,-1.45] | 78 |
| su27 | Su-27 Flanker-B | RUS | 16380 | 9400 | 62 | 14.7 | 4.7 | 24000 | 180000 | 200000 | 2000 | 30 | 9 | -3 | none | 70 | 96 | 96 | gsh301 | [4.2,0,-1.5] | 75 |
| su35 | Su-35S Flanker-E | RUS | 18400 | 11500 | 62 | 14.75 | 4.7 | 25000 | 190000 | 212000 | 2100 | 30 | 9 | -3 | 3d | 75 | 128 | 128 | gsh301 | [4.2,0,-1.5] | 75 |

### A.2 Engines, RCS, gun muzzle, ground clearance, rest pitch

| id | dry N | wet N | idle N | spool τ s | sfcDry kg/(N·s) | sfcWet | AB throttle ≥ | RCS m² [0,45,90,135,180,225,270,315]° (0=head-on) | gun muzzle body m | clearance gearUp/gearDown m | groundRestPitch° |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| f22 | 208000 | 312000 | 8000 | 3 | 0.000017 | 0.000038 | 0.7 | [0.05,0.08,0.15,0.1,0.04,0.1,0.15,0.08] | [1.4,1.35,-0.55] | 0.38 / 1.55 | 0 |
| f35a | 125000 | 191000 | 6000 | 3.5 | 0.0000185 | 0.00004 | 0.75 | [0.08,0.12,0.22,0.14,0.06,0.14,0.22,0.12] | [1.6,0.75,-0.55] | 0.35 / 1.55 | 0 |
| f16c | 76300 | 129000 | 5000 | 4 | 0.00002 | 0.000045 | 0.75 | [1.2,2,4,2.5,1,2.5,4,2] | [1.7,-0.55,-0.45] | 0.35 / 1.55 | 0 |
| f15c | 158400 | 212000 | 14000 | 3.5 | 0.000019 | 0.000042 | 0.75 | [5,8,15,9,4,9,15,8] | [1.3,1.05,-0.5] | 0.38 / 1.55 | 0 |
| fa18c | 115600 | 157400 | 12000 | 4.5 | 0.000021 | 0.000048 | 0.75 | [1,1.8,3.5,2.2,0.9,2.2,3.5,1.8] | [5.2,0,-0.4] | 0.5 / 1.21 | 0 |
| fa18e | 124600 | 195800 | 13500 | 4.2 | 0.0000205 | 0.000047 | 0.75 | [1.1,2,3.9,2.4,1,2.4,3.9,2] | [5.2,0,-0.4] | 0.55 / 1.6 | 0 |
| mig29 | 98800 | 162800 | 12000 | 4 | 0.00002 | 0.000044 | 0.75 | [5,8,14,8.5,3.5,8.5,14,8] | [2.4,-0.85,-0.45] | 0.38 / 1.55 | 0 |
| su57 | 200000 | 352000 | 9500 | 2.8 | 0.0000172 | 0.0000385 | 0.72 | [0.15,0.25,0.5,0.3,0.12,0.3,0.5,0.25] | [2.2,1.4,-0.5] | 0.38 / 1.55 | 0 |
| su27 | 149000 | 245200 | 16000 | 3.5 | 0.0000185 | 0.00004 | 0.75 | [10,16,25,18,8,18,25,16] | [2.6,1.3,-0.5] | 0.38 / 1.55 | 0 |
| su35 | 172600 | 284400 | 18000 | 3 | 0.0000175 | 0.000039 | 0.75 | [4,7,14,8,3.5,8,14,7] | [2.6,1.3,-0.5] | 0.38 / 1.55 | 0 |

### A.3 Lateral/damping derivatives and control effectiveness

| id | CYβ | Clβ | Cnβ | Clp | Cmq | Cnr | ctrl Mach BP | CLδe | CMδe | CLδa (roll) | CNδr |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| f22 | -0.72 | -0.07 | 0.13 | -0.42 | -8.5 | -0.16 | [0,0.5,0.9,1.2,2] | [0.31,0.298,0.27,0.235,0.185] | [-0.18,-0.17,-0.15,-0.125,-0.095] | [0.15,0.142,0.115,0.085,0.058] | [-0.048,-0.046,-0.038,-0.03,-0.022] |
| f35a | -0.68 | -0.07 | 0.11 | -0.44 | -7.8 | -0.14 | [0,0.5,0.9,1.2,2] | [0.24,0.232,0.21,0.18,0.14] | [-0.145,-0.135,-0.118,-0.095,-0.07] | [0.13,0.124,0.098,0.07,0.048] | [-0.046,-0.044,-0.036,-0.028,-0.02] |
| f16c | -0.7 | -0.08 | 0.12 | -0.45 | -8 | -0.15 | [0,0.5,0.9,1.2,2] | [0.255,0.246,0.225,0.195,0.15] | [-0.15,-0.14,-0.125,-0.1,-0.075] | [0.14,0.133,0.105,0.077,0.053] | [-0.05,-0.048,-0.04,-0.032,-0.024] |
| f15c | -0.75 | -0.06 | 0.14 | -0.4 | -7.5 | -0.18 | [0,0.5,0.9,1.2,2] | [0.27,0.258,0.234,0.204,0.156] | [-0.16,-0.15,-0.13,-0.11,-0.08] | [0.123,0.116,0.091,0.063,0.042] | [-0.044,-0.042,-0.036,-0.028,-0.02] |
| fa18c | -0.72 | -0.09 | 0.13 | -0.42 | -7.8 | -0.16 | [0,0.5,0.9,1.2,2] | [0.276,0.264,0.24,0.21,0.162] | [-0.155,-0.145,-0.125,-0.105,-0.08] | [0.147,0.14,0.112,0.084,0.056] | [-0.048,-0.046,-0.038,-0.03,-0.022] |
| fa18e | -0.72 | -0.09 | 0.13 | -0.42 | -7.8 | -0.16 | [0,0.5,0.9,1.2,2] | [0.276,0.264,0.24,0.21,0.162] | [-0.155,-0.145,-0.125,-0.105,-0.08] | [0.147,0.14,0.112,0.084,0.056] | [-0.048,-0.046,-0.038,-0.03,-0.022] |
| mig29 | -0.68 | -0.07 | 0.11 | -0.43 | -7.9 | -0.14 | [0,0.5,0.9,1.2,2] | [0.246,0.237,0.216,0.186,0.144] | [-0.14,-0.13,-0.115,-0.095,-0.07] | [0.133,0.126,0.098,0.07,0.046] | [-0.046,-0.044,-0.036,-0.028,-0.02] |
| su57 | -0.76 | -0.08 | 0.13 | -0.36 | -7.2 | -0.16 | [0,0.5,0.9,1.2,2] | [0.3,0.288,0.26,0.228,0.178] | [-0.175,-0.165,-0.145,-0.122,-0.092] | [0.138,0.13,0.106,0.078,0.052] | [-0.046,-0.044,-0.036,-0.028,-0.02] |
| su27 | -0.76 | -0.07 | 0.13 | -0.38 | -7.2 | -0.16 | [0,0.5,0.9,1.2,2] | [0.285,0.273,0.249,0.216,0.168] | [-0.165,-0.155,-0.135,-0.115,-0.085] | [0.126,0.119,0.095,0.067,0.046] | [-0.042,-0.04,-0.034,-0.026,-0.018] |
| su35 | -0.78 | -0.08 | 0.14 | -0.37 | -7 | -0.17 | [0,0.5,0.9,1.2,2] | [0.294,0.282,0.255,0.222,0.174] | [-0.17,-0.16,-0.14,-0.12,-0.09] | [0.133,0.126,0.102,0.074,0.049] | [-0.044,-0.042,-0.036,-0.028,-0.02] |

### A.4 Aerodynamic coefficient tables (rows = alpha breakpoints, columns = Mach breakpoints)

#### f22 — F-22A Raptor

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.68 | -0.65 | -0.62 | -0.58 | -0.52 | -0.44 | -0.36 |
| -5 | -0.28 | -0.25 | -0.22 | -0.2 | -0.17 | -0.13 | -0.09 |
| 0 | 0.15 | 0.16 | 0.17 | 0.18 | 0.17 | 0.14 | 0.11 |
| 5 | 0.54 | 0.56 | 0.58 | 0.6 | 0.55 | 0.49 | 0.43 |
| 10 | 1.02 | 1.04 | 1.07 | 1.08 | 1 | 0.88 | 0.77 |
| 15 | 1.38 | 1.4 | 1.43 | 1.41 | 1.28 | 1.12 | 0.98 |
| 20 | 1.52 | 1.5 | 1.53 | 1.48 | 1.35 | 1.18 | 1.04 |
| 25 | 1.32 | 1.27 | 1.27 | 1.22 | 1.13 | 1 | 0.89 |
| 30 | 1.08 | 1.04 | 1.02 | 0.98 | 0.92 | 0.83 | 0.72 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.042 | 0.04 | 0.038 | 0.05 | 0.062 | 0.055 | 0.05 |
| -5 | 0.02 | 0.019 | 0.018 | 0.025 | 0.032 | 0.028 | 0.025 |
| 0 | 0.014 | 0.014 | 0.014 | 0.019 | 0.024 | 0.021 | 0.018 |
| 5 | 0.022 | 0.022 | 0.024 | 0.03 | 0.035 | 0.031 | 0.028 |
| 10 | 0.044 | 0.046 | 0.048 | 0.056 | 0.065 | 0.058 | 0.052 |
| 15 | 0.085 | 0.087 | 0.09 | 0.102 | 0.112 | 0.1 | 0.09 |
| 20 | 0.152 | 0.154 | 0.158 | 0.178 | 0.192 | 0.175 | 0.158 |
| 25 | 0.245 | 0.248 | 0.252 | 0.285 | 0.305 | 0.28 | 0.252 |
| 30 | 0.36 | 0.362 | 0.37 | 0.415 | 0.44 | 0.405 | 0.37 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.03 | 0.03 | 0.03 | 0.04 | 0.04 | 0.03 | 0.02 |
| -5 | 0.01 | 0.01 | 0.01 | 0.02 | 0.02 | 0.01 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.01 | -0.01 | -0.01 | -0.02 | -0.02 | -0.01 | -0.01 |
| 10 | -0.03 | -0.03 | -0.03 | -0.04 | -0.04 | -0.03 | -0.02 |
| 15 | -0.05 | -0.05 | -0.05 | -0.06 | -0.06 | -0.05 | -0.04 |
| 20 | -0.07 | -0.07 | -0.07 | -0.08 | -0.08 | -0.07 | -0.06 |
| 25 | -0.09 | -0.09 | -0.09 | -0.1 | -0.1 | -0.09 | -0.08 |
| 30 | -0.11 | -0.11 | -0.11 | -0.12 | -0.12 | -0.11 | -0.1 |

#### f35a — F-35A Lightning II

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.62 | -0.6 | -0.57 | -0.54 | -0.49 | -0.41 | -0.34 |
| -5 | -0.24 | -0.22 | -0.2 | -0.18 | -0.16 | -0.12 | -0.08 |
| 0 | 0.12 | 0.13 | 0.14 | 0.15 | 0.14 | 0.11 | 0.09 |
| 5 | 0.48 | 0.5 | 0.52 | 0.53 | 0.48 | 0.42 | 0.37 |
| 10 | 0.92 | 0.94 | 0.96 | 0.97 | 0.89 | 0.78 | 0.68 |
| 15 | 1.22 | 1.24 | 1.26 | 1.24 | 1.12 | 0.97 | 0.85 |
| 20 | 1.3 | 1.28 | 1.3 | 1.25 | 1.13 | 0.99 | 0.87 |
| 25 | 1.1 | 1.06 | 1.06 | 1.01 | 0.93 | 0.82 | 0.72 |
| 30 | 0.9 | 0.86 | 0.84 | 0.8 | 0.74 | 0.66 | 0.57 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.048 | 0.046 | 0.044 | 0.058 | 0.072 | 0.068 | 0.065 |
| -5 | 0.024 | 0.023 | 0.022 | 0.03 | 0.038 | 0.036 | 0.033 |
| 0 | 0.017 | 0.017 | 0.017 | 0.023 | 0.029 | 0.026 | 0.023 |
| 5 | 0.025 | 0.025 | 0.027 | 0.035 | 0.04 | 0.037 | 0.033 |
| 10 | 0.049 | 0.051 | 0.053 | 0.064 | 0.076 | 0.07 | 0.063 |
| 15 | 0.095 | 0.097 | 0.1 | 0.115 | 0.128 | 0.118 | 0.106 |
| 20 | 0.17 | 0.172 | 0.176 | 0.2 | 0.218 | 0.205 | 0.185 |
| 25 | 0.275 | 0.278 | 0.282 | 0.318 | 0.348 | 0.318 | 0.288 |
| 30 | 0.395 | 0.398 | 0.406 | 0.455 | 0.495 | 0.455 | 0.415 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.04 | 0.04 | 0.04 | 0.05 | 0.05 | 0.04 | 0.03 |
| -5 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.01 |
| 10 | -0.04 | -0.04 | -0.04 | -0.05 | -0.05 | -0.04 | -0.03 |
| 15 | -0.06 | -0.06 | -0.06 | -0.07 | -0.07 | -0.06 | -0.05 |
| 20 | -0.08 | -0.08 | -0.08 | -0.09 | -0.09 | -0.08 | -0.07 |
| 25 | -0.1 | -0.1 | -0.1 | -0.11 | -0.11 | -0.1 | -0.09 |
| 30 | -0.12 | -0.12 | -0.12 | -0.13 | -0.13 | -0.12 | -0.11 |

#### f16c — F-16C Fighting Falcon

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.65 | -0.6 | -0.58 | -0.55 | -0.5 | -0.42 | -0.35 |
| -5 | -0.25 | -0.22 | -0.2 | -0.18 | -0.16 | -0.12 | -0.08 |
| 0 | 0.12 | 0.13 | 0.14 | 0.14 | 0.13 | 0.1 | 0.08 |
| 5 | 0.5 | 0.52 | 0.54 | 0.55 | 0.5 | 0.44 | 0.38 |
| 10 | 0.918 | 0.938 | 0.969 | 0.979 | 0.898 | 0.78 | 0.68 |
| 15 | 1.23 | 1.251 | 1.281 | 1.251 | 1.128 | 0.98 | 0.85 |
| 20 | 1.326 | 1.306 | 1.326 | 1.275 | 1.142 | 1 | 0.88 |
| 25 | 1.15 | 1.1 | 1.1 | 1.05 | 0.96 | 0.85 | 0.75 |
| 30 | 0.95 | 0.9 | 0.88 | 0.85 | 0.78 | 0.7 | 0.6 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.05 | 0.048 | 0.046 | 0.06 | 0.075 | 0.07 | 0.065 |
| -5 | 0.025 | 0.024 | 0.023 | 0.032 | 0.04 | 0.038 | 0.035 |
| 0 | 0.018 | 0.018 | 0.018 | 0.025 | 0.032 | 0.028 | 0.025 |
| 5 | 0.026 | 0.026 | 0.028 | 0.036 | 0.042 | 0.038 | 0.034 |
| 10 | 0.05 | 0.052 | 0.054 | 0.066 | 0.078 | 0.072 | 0.065 |
| 15 | 0.097 | 0.099 | 0.102 | 0.116 | 0.131 | 0.122 | 0.11 |
| 20 | 0.175 | 0.177 | 0.179 | 0.204 | 0.223 | 0.21 | 0.19 |
| 25 | 0.28 | 0.282 | 0.285 | 0.32 | 0.35 | 0.32 | 0.29 |
| 30 | 0.4 | 0.402 | 0.41 | 0.46 | 0.5 | 0.46 | 0.42 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.04 | 0.04 | 0.04 | 0.05 | 0.05 | 0.04 | 0.03 |
| -5 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.01 |
| 10 | -0.04 | -0.04 | -0.04 | -0.05 | -0.05 | -0.04 | -0.03 |
| 15 | -0.06 | -0.06 | -0.06 | -0.07 | -0.07 | -0.06 | -0.05 |
| 20 | -0.08 | -0.08 | -0.08 | -0.09 | -0.09 | -0.08 | -0.07 |
| 25 | -0.1 | -0.1 | -0.1 | -0.11 | -0.11 | -0.1 | -0.09 |
| 30 | -0.12 | -0.12 | -0.12 | -0.13 | -0.13 | -0.12 | -0.11 |

#### f15c — F-15C Eagle

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.6 | -0.58 | -0.55 | -0.52 | -0.48 | -0.4 | -0.33 |
| -5 | -0.22 | -0.2 | -0.18 | -0.16 | -0.14 | -0.1 | -0.07 |
| 0 | 0.1 | 0.11 | 0.12 | 0.13 | 0.12 | 0.09 | 0.07 |
| 5 | 0.48 | 0.5 | 0.52 | 0.53 | 0.48 | 0.42 | 0.36 |
| 10 | 0.898 | 0.918 | 0.938 | 0.949 | 0.867 | 0.76 | 0.65 |
| 15 | 1.21 | 1.23 | 1.251 | 1.23 | 1.107 | 0.96 | 0.83 |
| 20 | 1.306 | 1.285 | 1.306 | 1.244 | 1.122 | 0.98 | 0.86 |
| 25 | 1.12 | 1.08 | 1.08 | 1.02 | 0.94 | 0.83 | 0.73 |
| 30 | 0.92 | 0.88 | 0.86 | 0.82 | 0.76 | 0.68 | 0.58 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.045 | 0.043 | 0.042 | 0.055 | 0.07 | 0.065 | 0.06 |
| -5 | 0.022 | 0.021 | 0.02 | 0.028 | 0.036 | 0.034 | 0.031 |
| 0 | 0.016 | 0.016 | 0.016 | 0.022 | 0.028 | 0.026 | 0.022 |
| 5 | 0.024 | 0.024 | 0.025 | 0.033 | 0.038 | 0.035 | 0.031 |
| 10 | 0.047 | 0.049 | 0.05 | 0.061 | 0.073 | 0.068 | 0.06 |
| 15 | 0.092 | 0.094 | 0.097 | 0.112 | 0.126 | 0.118 | 0.105 |
| 20 | 0.165 | 0.167 | 0.17 | 0.194 | 0.213 | 0.2 | 0.18 |
| 25 | 0.265 | 0.268 | 0.272 | 0.31 | 0.34 | 0.31 | 0.28 |
| 30 | 0.38 | 0.382 | 0.39 | 0.44 | 0.48 | 0.44 | 0.4 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.04 | 0.04 | 0.04 | 0.05 | 0.05 | 0.04 | 0.03 |
| -5 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.01 |
| 10 | -0.04 | -0.04 | -0.04 | -0.05 | -0.05 | -0.04 | -0.03 |
| 15 | -0.06 | -0.06 | -0.06 | -0.07 | -0.07 | -0.06 | -0.05 |
| 20 | -0.08 | -0.08 | -0.08 | -0.09 | -0.09 | -0.08 | -0.07 |
| 25 | -0.1 | -0.1 | -0.1 | -0.11 | -0.11 | -0.1 | -0.09 |
| 30 | -0.12 | -0.12 | -0.12 | -0.13 | -0.13 | -0.12 | -0.11 |

#### fa18c — F/A-18C Hornet

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.62 | -0.6 | -0.57 | -0.54 | -0.49 | -0.41 | -0.34 |
| -5 | -0.24 | -0.21 | -0.19 | -0.17 | -0.15 | -0.11 | -0.07 |
| 0 | 0.11 | 0.12 | 0.13 | 0.14 | 0.13 | 0.1 | 0.08 |
| 5 | 0.52 | 0.54 | 0.56 | 0.57 | 0.52 | 0.46 | 0.4 |
| 10 | 0.969 | 0.989 | 1.02 | 1.03 | 0.949 | 0.82 | 0.72 |
| 15 | 1.333 | 1.353 | 1.384 | 1.353 | 1.21 | 1.05 | 0.92 |
| 20 | 1.428 | 1.408 | 1.428 | 1.377 | 1.244 | 1.08 | 0.95 |
| 25 | 1.2 | 1.15 | 1.15 | 1.1 | 1.01 | 0.9 | 0.8 |
| 30 | 0.98 | 0.94 | 0.92 | 0.88 | 0.82 | 0.73 | 0.63 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.048 | 0.046 | 0.044 | 0.058 | 0.072 | 0.068 | 0.062 |
| -5 | 0.024 | 0.022 | 0.021 | 0.03 | 0.038 | 0.036 | 0.033 |
| 0 | 0.019 | 0.019 | 0.019 | 0.026 | 0.034 | 0.03 | 0.027 |
| 5 | 0.027 | 0.027 | 0.029 | 0.038 | 0.044 | 0.04 | 0.036 |
| 10 | 0.052 | 0.054 | 0.056 | 0.068 | 0.079 | 0.074 | 0.067 |
| 15 | 0.105 | 0.107 | 0.109 | 0.124 | 0.138 | 0.13 | 0.118 |
| 20 | 0.184 | 0.186 | 0.189 | 0.213 | 0.235 | 0.22 | 0.2 |
| 25 | 0.29 | 0.292 | 0.296 | 0.332 | 0.362 | 0.332 | 0.302 |
| 30 | 0.42 | 0.422 | 0.43 | 0.48 | 0.52 | 0.48 | 0.44 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.05 | 0.05 | 0.05 | 0.06 | 0.06 | 0.05 | 0.04 |
| -5 | 0.02 | 0.02 | 0.02 | 0.03 | 0.03 | 0.02 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.02 | -0.02 | -0.02 | -0.03 | -0.03 | -0.02 | -0.01 |
| 10 | -0.05 | -0.05 | -0.05 | -0.06 | -0.06 | -0.05 | -0.04 |
| 15 | -0.07 | -0.07 | -0.07 | -0.08 | -0.08 | -0.07 | -0.06 |
| 20 | -0.09 | -0.09 | -0.09 | -0.1 | -0.1 | -0.09 | -0.08 |
| 25 | -0.11 | -0.11 | -0.11 | -0.12 | -0.12 | -0.11 | -0.1 |
| 30 | -0.13 | -0.13 | -0.13 | -0.14 | -0.14 | -0.13 | -0.12 |

#### fa18e — F/A-18E Super Hornet

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.62 | -0.6 | -0.57 | -0.54 | -0.49 | -0.41 | -0.34 |
| -5 | -0.24 | -0.21 | -0.19 | -0.17 | -0.15 | -0.11 | -0.07 |
| 0 | 0.11 | 0.12 | 0.13 | 0.14 | 0.13 | 0.1 | 0.08 |
| 5 | 0.52 | 0.54 | 0.56 | 0.57 | 0.52 | 0.46 | 0.4 |
| 10 | 0.969 | 0.989 | 1.02 | 1.03 | 0.949 | 0.82 | 0.72 |
| 15 | 1.333 | 1.353 | 1.384 | 1.353 | 1.21 | 1.05 | 0.92 |
| 20 | 1.428 | 1.408 | 1.428 | 1.377 | 1.244 | 1.08 | 0.95 |
| 25 | 1.2 | 1.15 | 1.15 | 1.1 | 1.01 | 0.9 | 0.8 |
| 30 | 0.98 | 0.94 | 0.92 | 0.88 | 0.82 | 0.73 | 0.63 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.048 | 0.046 | 0.044 | 0.058 | 0.072 | 0.068 | 0.062 |
| -5 | 0.024 | 0.022 | 0.021 | 0.03 | 0.038 | 0.036 | 0.033 |
| 0 | 0.019 | 0.019 | 0.019 | 0.026 | 0.034 | 0.03 | 0.027 |
| 5 | 0.027 | 0.027 | 0.029 | 0.038 | 0.044 | 0.04 | 0.036 |
| 10 | 0.052 | 0.054 | 0.056 | 0.068 | 0.079 | 0.074 | 0.067 |
| 15 | 0.105 | 0.107 | 0.109 | 0.124 | 0.138 | 0.13 | 0.118 |
| 20 | 0.184 | 0.186 | 0.189 | 0.213 | 0.235 | 0.22 | 0.2 |
| 25 | 0.29 | 0.292 | 0.296 | 0.332 | 0.362 | 0.332 | 0.302 |
| 30 | 0.42 | 0.422 | 0.43 | 0.48 | 0.52 | 0.48 | 0.44 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.05 | 0.05 | 0.05 | 0.06 | 0.06 | 0.05 | 0.04 |
| -5 | 0.02 | 0.02 | 0.02 | 0.03 | 0.03 | 0.02 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.02 | -0.02 | -0.02 | -0.03 | -0.03 | -0.02 | -0.01 |
| 10 | -0.05 | -0.05 | -0.05 | -0.06 | -0.06 | -0.05 | -0.04 |
| 15 | -0.07 | -0.07 | -0.07 | -0.08 | -0.08 | -0.07 | -0.06 |
| 20 | -0.09 | -0.09 | -0.09 | -0.1 | -0.1 | -0.09 | -0.08 |
| 25 | -0.11 | -0.11 | -0.11 | -0.12 | -0.12 | -0.11 | -0.1 |
| 30 | -0.13 | -0.13 | -0.13 | -0.14 | -0.14 | -0.13 | -0.12 |

#### mig29 — MiG-29A Fulcrum

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.63 | -0.61 | -0.58 | -0.55 | -0.5 | -0.42 | -0.35 |
| -5 | -0.24 | -0.21 | -0.19 | -0.17 | -0.15 | -0.11 | -0.07 |
| 0 | 0.11 | 0.12 | 0.13 | 0.14 | 0.13 | 0.1 | 0.07 |
| 5 | 0.51 | 0.53 | 0.55 | 0.56 | 0.51 | 0.45 | 0.39 |
| 10 | 0.938 | 0.959 | 0.989 | 1 | 0.918 | 0.8 | 0.7 |
| 15 | 1.281 | 1.302 | 1.333 | 1.302 | 1.169 | 1.01 | 0.88 |
| 20 | 1.377 | 1.357 | 1.377 | 1.326 | 1.193 | 1.04 | 0.91 |
| 25 | 1.18 | 1.13 | 1.13 | 1.08 | 0.99 | 0.88 | 0.77 |
| 30 | 0.96 | 0.92 | 0.9 | 0.86 | 0.8 | 0.71 | 0.61 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.05 | 0.048 | 0.046 | 0.06 | 0.074 | 0.069 | 0.063 |
| -5 | 0.025 | 0.023 | 0.022 | 0.031 | 0.039 | 0.037 | 0.034 |
| 0 | 0.018 | 0.018 | 0.018 | 0.025 | 0.032 | 0.028 | 0.025 |
| 5 | 0.026 | 0.026 | 0.028 | 0.037 | 0.043 | 0.039 | 0.035 |
| 10 | 0.05 | 0.052 | 0.054 | 0.066 | 0.078 | 0.073 | 0.065 |
| 15 | 0.097 | 0.099 | 0.102 | 0.116 | 0.131 | 0.123 | 0.11 |
| 20 | 0.175 | 0.177 | 0.179 | 0.204 | 0.225 | 0.212 | 0.192 |
| 25 | 0.28 | 0.282 | 0.286 | 0.322 | 0.352 | 0.322 | 0.292 |
| 30 | 0.402 | 0.404 | 0.412 | 0.462 | 0.502 | 0.462 | 0.422 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.04 | 0.04 | 0.04 | 0.05 | 0.05 | 0.04 | 0.03 |
| -5 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.02 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.02 | -0.01 |
| 10 | -0.04 | -0.04 | -0.04 | -0.05 | -0.05 | -0.04 | -0.03 |
| 15 | -0.06 | -0.06 | -0.06 | -0.07 | -0.07 | -0.06 | -0.05 |
| 20 | -0.08 | -0.08 | -0.08 | -0.09 | -0.09 | -0.08 | -0.07 |
| 25 | -0.1 | -0.1 | -0.1 | -0.11 | -0.11 | -0.1 | -0.09 |
| 30 | -0.12 | -0.12 | -0.12 | -0.13 | -0.13 | -0.12 | -0.11 |

#### su57 — Su-57 Felon

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.67 | -0.65 | -0.62 | -0.59 | -0.54 | -0.46 | -0.39 |
| -5 | -0.28 | -0.25 | -0.23 | -0.21 | -0.18 | -0.14 | -0.1 |
| 0 | 0.15 | 0.16 | 0.17 | 0.18 | 0.17 | 0.14 | 0.11 |
| 5 | 0.55 | 0.57 | 0.59 | 0.6 | 0.55 | 0.49 | 0.43 |
| 10 | 1.01 | 1.03 | 1.06 | 1.07 | 0.99 | 0.87 | 0.76 |
| 15 | 1.36 | 1.38 | 1.41 | 1.39 | 1.26 | 1.1 | 0.96 |
| 20 | 1.49 | 1.47 | 1.5 | 1.45 | 1.32 | 1.15 | 1.01 |
| 25 | 1.29 | 1.24 | 1.24 | 1.19 | 1.1 | 0.98 | 0.87 |
| 30 | 1.07 | 1.03 | 1.01 | 0.97 | 0.91 | 0.82 | 0.71 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.043 | 0.041 | 0.039 | 0.052 | 0.065 | 0.06 | 0.055 |
| -5 | 0.021 | 0.019 | 0.018 | 0.026 | 0.033 | 0.031 | 0.028 |
| 0 | 0.015 | 0.015 | 0.015 | 0.02 | 0.026 | 0.023 | 0.02 |
| 5 | 0.023 | 0.023 | 0.025 | 0.033 | 0.039 | 0.035 | 0.031 |
| 10 | 0.046 | 0.048 | 0.049 | 0.059 | 0.071 | 0.066 | 0.059 |
| 15 | 0.09 | 0.092 | 0.095 | 0.109 | 0.123 | 0.115 | 0.103 |
| 20 | 0.162 | 0.164 | 0.168 | 0.19 | 0.208 | 0.195 | 0.176 |
| 25 | 0.26 | 0.262 | 0.266 | 0.302 | 0.332 | 0.302 | 0.272 |
| 30 | 0.378 | 0.38 | 0.388 | 0.438 | 0.478 | 0.438 | 0.398 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.03 | 0.03 | 0.03 | 0.04 | 0.04 | 0.03 | 0.02 |
| -5 | 0.01 | 0.01 | 0.01 | 0.02 | 0.02 | 0.01 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.01 | -0.01 | -0.01 | -0.02 | -0.02 | -0.01 | -0.01 |
| 10 | -0.03 | -0.03 | -0.03 | -0.04 | -0.04 | -0.03 | -0.02 |
| 15 | -0.05 | -0.05 | -0.05 | -0.06 | -0.06 | -0.05 | -0.04 |
| 20 | -0.07 | -0.07 | -0.07 | -0.08 | -0.08 | -0.07 | -0.06 |
| 25 | -0.09 | -0.09 | -0.09 | -0.1 | -0.1 | -0.09 | -0.08 |
| 30 | -0.11 | -0.11 | -0.11 | -0.12 | -0.12 | -0.11 | -0.1 |

#### su27 — Su-27 Flanker-B

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.65 | -0.63 | -0.6 | -0.57 | -0.52 | -0.44 | -0.37 |
| -5 | -0.26 | -0.23 | -0.21 | -0.19 | -0.17 | -0.13 | -0.09 |
| 0 | 0.13 | 0.14 | 0.15 | 0.16 | 0.15 | 0.12 | 0.09 |
| 5 | 0.54 | 0.56 | 0.58 | 0.59 | 0.54 | 0.48 | 0.42 |
| 10 | 0.979 | 1 | 1.03 | 1.04 | 0.959 | 0.84 | 0.73 |
| 15 | 1.333 | 1.353 | 1.394 | 1.363 | 1.23 | 1.07 | 0.93 |
| 20 | 1.448 | 1.428 | 1.459 | 1.408 | 1.275 | 1.11 | 0.97 |
| 25 | 1.26 | 1.21 | 1.21 | 1.16 | 1.07 | 0.95 | 0.84 |
| 30 | 1.04 | 1 | 0.98 | 0.94 | 0.88 | 0.79 | 0.68 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.046 | 0.044 | 0.042 | 0.056 | 0.07 | 0.065 | 0.06 |
| -5 | 0.022 | 0.02 | 0.019 | 0.027 | 0.035 | 0.033 | 0.03 |
| 0 | 0.016 | 0.016 | 0.016 | 0.022 | 0.028 | 0.025 | 0.022 |
| 5 | 0.024 | 0.024 | 0.026 | 0.035 | 0.041 | 0.037 | 0.033 |
| 10 | 0.049 | 0.05 | 0.052 | 0.063 | 0.075 | 0.07 | 0.062 |
| 15 | 0.094 | 0.096 | 0.099 | 0.113 | 0.128 | 0.12 | 0.107 |
| 20 | 0.17 | 0.172 | 0.175 | 0.199 | 0.218 | 0.205 | 0.185 |
| 25 | 0.272 | 0.274 | 0.278 | 0.316 | 0.346 | 0.316 | 0.286 |
| 30 | 0.392 | 0.394 | 0.402 | 0.452 | 0.492 | 0.452 | 0.412 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.03 | 0.03 | 0.03 | 0.04 | 0.04 | 0.03 | 0.02 |
| -5 | 0.01 | 0.01 | 0.01 | 0.02 | 0.02 | 0.01 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.01 | -0.01 | -0.01 | -0.02 | -0.02 | -0.01 | -0.01 |
| 10 | -0.03 | -0.03 | -0.03 | -0.04 | -0.04 | -0.03 | -0.02 |
| 15 | -0.05 | -0.05 | -0.05 | -0.06 | -0.06 | -0.05 | -0.04 |
| 20 | -0.07 | -0.07 | -0.07 | -0.08 | -0.08 | -0.07 | -0.06 |
| 25 | -0.09 | -0.09 | -0.09 | -0.1 | -0.1 | -0.09 | -0.08 |
| 30 | -0.11 | -0.11 | -0.11 | -0.12 | -0.12 | -0.11 | -0.1 |

#### su35 — Su-35S Flanker-E

**CL**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | -0.66 | -0.64 | -0.61 | -0.58 | -0.53 | -0.45 | -0.38 |
| -5 | -0.27 | -0.24 | -0.22 | -0.2 | -0.18 | -0.14 | -0.1 |
| 0 | 0.14 | 0.15 | 0.16 | 0.17 | 0.16 | 0.13 | 0.1 |
| 5 | 0.56 | 0.58 | 0.6 | 0.61 | 0.56 | 0.5 | 0.44 |
| 10 | 1 | 1.02 | 1.051 | 1.061 | 0.979 | 0.86 | 0.75 |
| 15 | 1.353 | 1.374 | 1.415 | 1.384 | 1.251 | 1.09 | 0.95 |
| 20 | 1.479 | 1.459 | 1.489 | 1.438 | 1.306 | 1.14 | 1 |
| 25 | 1.28 | 1.23 | 1.23 | 1.18 | 1.09 | 0.97 | 0.86 |
| 30 | 1.06 | 1.02 | 1 | 0.96 | 0.9 | 0.81 | 0.7 |

**CD**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.044 | 0.042 | 0.04 | 0.054 | 0.068 | 0.063 | 0.058 |
| -5 | 0.021 | 0.019 | 0.018 | 0.026 | 0.034 | 0.032 | 0.029 |
| 0 | 0.015 | 0.015 | 0.015 | 0.021 | 0.027 | 0.024 | 0.021 |
| 5 | 0.023 | 0.023 | 0.025 | 0.034 | 0.04 | 0.036 | 0.032 |
| 10 | 0.047 | 0.049 | 0.05 | 0.061 | 0.073 | 0.068 | 0.06 |
| 15 | 0.092 | 0.094 | 0.097 | 0.112 | 0.126 | 0.118 | 0.105 |
| 20 | 0.167 | 0.169 | 0.173 | 0.196 | 0.215 | 0.202 | 0.182 |
| 25 | 0.268 | 0.27 | 0.274 | 0.312 | 0.342 | 0.312 | 0.282 |
| 30 | 0.388 | 0.39 | 0.398 | 0.448 | 0.488 | 0.448 | 0.408 |

**Cm**

| α° \ Mach | 0 | 0.3 | 0.6 | 0.9 | 1.2 | 1.6 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| -10 | 0.03 | 0.03 | 0.03 | 0.04 | 0.04 | 0.03 | 0.02 |
| -5 | 0.01 | 0.01 | 0.01 | 0.02 | 0.02 | 0.01 | 0.01 |
| 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | -0.01 | -0.01 | -0.01 | -0.02 | -0.02 | -0.01 | -0.01 |
| 10 | -0.03 | -0.03 | -0.03 | -0.04 | -0.04 | -0.03 | -0.02 |
| 15 | -0.05 | -0.05 | -0.05 | -0.06 | -0.06 | -0.05 | -0.04 |
| 20 | -0.07 | -0.07 | -0.07 | -0.08 | -0.08 | -0.07 | -0.06 |
| 25 | -0.09 | -0.09 | -0.09 | -0.1 | -0.1 | -0.09 | -0.08 |
| 30 | -0.11 | -0.11 | -0.11 | -0.12 | -0.12 | -0.11 | -0.1 |

### A.5 Hardpoints (position relative to CG, body frame m) and loadout presets

#### f22

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| SB-L | [1.8,-0.6,-0.15] | IR_MISSILE | 85 | aim9x | aim9x | aim9x |
| SB-R | [1.8,0.6,-0.15] | IR_MISSILE | 85 | aim9x | aim9x | aim9x |
| MB1 | [0.5,-1.2,-0.35] | ARH_MISSILE | 200 | aim120b | aim120b | aim120b |
| MB2 | [0,0,-0.4] | ARH_MISSILE | 200 | aim120b | aim120b | aim120b |
| MB3 | [0.5,1.2,-0.35] | ARH_MISSILE | 200 | none | aim120b | aim120b |
| W1 | [-2,5.5,0.15] | IR_MISSILE, ARH_MISSILE | 300 | aim9x | aim120b | aim120b |
| W2 | [-0.5,4.5,0.15] | ARH_MISSILE, FUEL_TANK | 900 | none | aim120b | aim120b |
| E2 | [-0.5,-4.5,0.15] | ARH_MISSILE, FUEL_TANK | 900 | none | aim120b | aim120b |
| E1 | [-2,-5.5,0.15] | IR_MISSILE, ARH_MISSILE | 300 | aim9x | aim9x | aim120b |

Preset summaries — DOGFIGHT: 6 stores, 645.2 kg, ΔCD 0.0178; BALANCED: 9 stores, 1167.9 kg, ΔCD 0.0264; BVR: 9 stores, 1234.6 kg, ΔCD 0.0263.

#### f35a

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| SB-L | [1.5,-0.55,-0.2] | IR_MISSILE | 85 | aim9x | aim9x | aim9x |
| SB-R | [1.5,0.55,-0.2] | IR_MISSILE | 85 | aim9x | aim9x | aim9x |
| MB-L | [0.2,-0.8,-0.45] | ARH_MISSILE | 200 | aim120b | aim120b | aim120b |
| MB-R | [0.2,0.8,-0.45] | ARH_MISSILE | 200 | aim120b | aim120b | aim120b |
| W1 | [-2.5,4,0.1] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |
| W2 | [-1,3.5,0.1] | IR_MISSILE, ARH_MISSILE | 300 | aim9x | aim120b | aim120b |
| W3 | [0.5,3,0.1] | ARH_MISSILE, FUEL_TANK | 800 | none | aim120b | aim120b |
| E3 | [0.5,-3,0.1] | ARH_MISSILE, FUEL_TANK | 800 | none | aim120b | aim120b |
| E2 | [-1,-3.5,0.1] | IR_MISSILE, ARH_MISSILE | 300 | aim9x | aim9x | aim120b |
| E1 | [-2.5,-4,0.1] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |

Preset summaries — DOGFIGHT: 8 stores, 815.8 kg, ΔCD 0.0238; BALANCED: 10 stores, 1186.5 kg, ΔCD 0.0295; BVR: 10 stores, 1253.2 kg, ΔCD 0.0294.

#### f16c

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-4.5,3.2,0.3] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |
| W2 | [-2,3.2,0.3] | IR_MISSILE, ARH_MISSILE, AGM_MISSILE, BOMB, LGB | 500 | aim9x | aim120b | aim120b |
| W3 | [-1,3,0.3] | ARH_MISSILE, AGM_MISSILE, BOMB, LGB, FUEL_TANK | 800 | aim120b | aim120b | aim120b |
| CL | [0,0,0.4] | ARH_MISSILE, BOMB, LGB, FUEL_TANK | 1000 | aim120b | aim120b | aim120b |
| E3 | [1,-3,0.3] | ARH_MISSILE, AGM_MISSILE, BOMB, LGB, FUEL_TANK | 800 | none | aim120b | aim120b |
| E2 | [2,-3.2,0.3] | IR_MISSILE, ARH_MISSILE, AGM_MISSILE, BOMB, LGB | 500 | aim9x | aim9x | aim120b |
| E1 | [4.5,-3.2,0.3] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |
| WC | [-0.5,2.8,0] | ARH_MISSILE | 200 | none | aim120b | aim120b |
| EC | [0.5,-2.8,0] | ARH_MISSILE | 200 | none | aim120b | aim120b |

Preset summaries — DOGFIGHT: 6 stores, 645.2 kg, ΔCD 0.0178; BALANCED: 9 stores, 1167.9 kg, ΔCD 0.0264; BVR: 9 stores, 1234.6 kg, ΔCD 0.0263.

#### f15c

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-4.5,4.5,0.2] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |
| W2 | [-2,4,0.2] | IR_MISSILE, ARH_MISSILE | 300 | aim9x | aim120b | aim120b |
| W3 | [0,3.5,0.2] | ARH_MISSILE, FUEL_TANK | 900 | aim120b | aim120b | aim120b |
| W4 | [1.5,3,0.2] | ARH_MISSILE | 300 | aim120b | aim120b | aim120b |
| E4 | [1.5,-3,0.2] | ARH_MISSILE | 300 | none | aim120b | aim120b |
| E3 | [0,-3.5,0.2] | ARH_MISSILE, FUEL_TANK | 900 | none | aim120b | aim120b |
| E2 | [-2,-4,0.2] | IR_MISSILE, ARH_MISSILE | 300 | aim9x | aim9x | aim120b |
| E1 | [-4.5,-4.5,0.2] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |

Preset summaries — DOGFIGHT: 6 stores, 645.2 kg, ΔCD 0.0178; BALANCED: 8 stores, 1015.9 kg, ΔCD 0.0235; BVR: 8 stores, 1082.6 kg, ΔCD 0.0234.

#### fa18c

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-5,5,0.2] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |
| W2 | [-2.5,4.5,0.2] | IR_MISSILE, ARH_MISSILE | 250 | aim9x | aim120b | aim120b |
| W3 | [-0.5,4,0.2] | ARH_MISSILE, FUEL_TANK | 800 | aim120b | aim120b | aim120b |
| W4 | [1,3.5,0.2] | ARH_MISSILE | 300 | aim120b | aim120b | aim120b |
| CL | [0,0,0.4] | ARH_MISSILE, FUEL_TANK | 1000 | none | aim120b | aim120b |
| E4 | [1,-3.5,0.2] | ARH_MISSILE | 300 | none | aim120b | aim120b |
| E3 | [-0.5,-4,0.2] | ARH_MISSILE, FUEL_TANK | 800 | none | aim120b | aim120b |
| E2 | [-2.5,-4.5,0.2] | IR_MISSILE, ARH_MISSILE | 250 | aim9x | aim9x | aim120b |
| E1 | [-5,-5,0.2] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |

Preset summaries — DOGFIGHT: 6 stores, 645.2 kg, ΔCD 0.0178; BALANCED: 9 stores, 1167.9 kg, ΔCD 0.0264; BVR: 9 stores, 1234.6 kg, ΔCD 0.0263.

#### fa18e

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-5,5,0.2] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |
| W2 | [-2.5,4.5,0.2] | IR_MISSILE, ARH_MISSILE | 250 | aim9x | aim120b | aim120b |
| W3 | [-0.5,4,0.2] | ARH_MISSILE, FUEL_TANK | 800 | aim120b | aim120b | aim120b |
| W4 | [1,3.5,0.2] | ARH_MISSILE | 300 | aim120b | aim120b | aim120b |
| CL | [0,0,0.4] | ARH_MISSILE, FUEL_TANK | 1000 | none | aim120b | aim120b |
| E4 | [1,-3.5,0.2] | ARH_MISSILE | 300 | none | aim120b | aim120b |
| E3 | [-0.5,-4,0.2] | ARH_MISSILE, FUEL_TANK | 800 | none | aim120b | aim120b |
| E2 | [-2.5,-4.5,0.2] | IR_MISSILE, ARH_MISSILE | 250 | aim9x | aim9x | aim120b |
| E1 | [-5,-5,0.2] | IR_MISSILE | 120 | aim9x | aim9x | aim9x |

Preset summaries — DOGFIGHT: 6 stores, 645.2 kg, ΔCD 0.0178; BALANCED: 9 stores, 1167.9 kg, ΔCD 0.0264; BVR: 9 stores, 1234.6 kg, ΔCD 0.0263.

#### mig29

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-3.5,4,0.2] | IR_MISSILE | 120 | r73 | r73 | r73 |
| W2 | [-1,3.5,0.2] | IR_MISSILE, ARH_MISSILE | 250 | r73 | r77 | r77 |
| CL | [0,0,0.4] | ARH_MISSILE, FUEL_TANK | 800 | r77 | r77 | r77 |
| E2 | [-1,-3.5,0.2] | IR_MISSILE, ARH_MISSILE | 250 | r73 | r73 | r77 |
| E1 | [-3.5,-4,0.2] | IR_MISSILE | 120 | r73 | r73 | r73 |

Preset summaries — DOGFIGHT: 5 stores, 595 kg, ΔCD 0.0163; BALANCED: 5 stores, 665 kg, ΔCD 0.0161; BVR: 5 stores, 735 kg, ΔCD 0.0159.

#### su57

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| IB-L | [1,-0.7,-0.3] | IR_MISSILE | 120 | r73 | r73 | r73 |
| IB-R | [1,0.7,-0.3] | IR_MISSILE | 120 | r73 | r73 | r73 |
| MB-L | [-0.5,-1,-0.5] | ARH_MISSILE | 350 | r77 | r77 | r77 |
| MB-R | [-0.5,1,-0.5] | ARH_MISSILE | 350 | r77 | r77 | r77 |
| W1 | [-4,6.5,0.25] | IR_MISSILE | 120 | r73 | r73 | r73 |
| W2 | [-2,5.5,0.25] | IR_MISSILE, ARH_MISSILE | 300 | r73 | r77 | r77 |
| W3 | [0,4.5,0.25] | ARH_MISSILE, FUEL_TANK | 900 | none | r77 | r77 |
| E3 | [0,-4.5,0.25] | ARH_MISSILE, FUEL_TANK | 900 | none | r77 | r77 |
| E2 | [-2,-5.5,0.25] | IR_MISSILE, ARH_MISSILE | 300 | r73 | r73 | r77 |
| E1 | [-4,-6.5,0.25] | IR_MISSILE | 120 | r73 | r73 | r73 |

Preset summaries — DOGFIGHT: 8 stores, 980 kg, ΔCD 0.026; BALANCED: 10 stores, 1400 kg, ΔCD 0.032; BVR: 10 stores, 1470 kg, ΔCD 0.0318.

#### su27

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-5.5,6,0.3] | IR_MISSILE | 120 | r73 | r73 | r73 |
| W2 | [-2.5,5,0.3] | IR_MISSILE, ARH_MISSILE | 300 | r73 | r77 | r77 |
| W3 | [0,4,0.3] | ARH_MISSILE, FUEL_TANK | 900 | r77 | r77 | r77 |
| CL | [0,0,0.5] | ARH_MISSILE, FUEL_TANK | 1200 | r77 | r77 | r77 |
| E3 | [0,-4,0.3] | ARH_MISSILE, FUEL_TANK | 900 | none | r77 | r77 |
| E2 | [-2.5,-5,0.3] | IR_MISSILE, ARH_MISSILE | 300 | r73 | r73 | r77 |
| E1 | [-5.5,-6,0.3] | IR_MISSILE | 120 | r73 | r73 | r73 |

Preset summaries — DOGFIGHT: 6 stores, 770 kg, ΔCD 0.0194; BALANCED: 7 stores, 1015 kg, ΔCD 0.0223; BVR: 7 stores, 1085 kg, ΔCD 0.0221.

#### su35

| station | posBodyM | compatible | maxStoreKg | DOGFIGHT | BALANCED | BVR |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | [-5.5,7,0.3] | IR_MISSILE | 120 | r73 | r73 | r73 |
| W2 | [-3,6,0.3] | IR_MISSILE, ARH_MISSILE | 300 | r73 | r77 | r77 |
| W3 | [-1,5,0.3] | ARH_MISSILE | 350 | r77 | r77 | r77 |
| W4 | [1,4,0.3] | ARH_MISSILE, FUEL_TANK | 900 | r77 | r77 | r77 |
| CL | [0,0,0.5] | ARH_MISSILE, FUEL_TANK | 1200 | none | r77 | r77 |
| E4 | [1,-4,0.3] | ARH_MISSILE, FUEL_TANK | 900 | none | r77 | r77 |
| E3 | [-1,-5,0.3] | ARH_MISSILE | 350 | none | r77 | r77 |
| E2 | [-3,-6,0.3] | IR_MISSILE, ARH_MISSILE | 300 | r73 | r73 | r77 |
| E1 | [-5.5,-7,0.3] | IR_MISSILE | 120 | r73 | r73 | r73 |

Preset summaries — DOGFIGHT: 6 stores, 770 kg, ΔCD 0.0194; BALANCED: 9 stores, 1365 kg, ΔCD 0.0285; BVR: 9 stores, 1435 kg, ΔCD 0.0283.

### A.6 Aircraft identity cards (selection screen)

| id | role | ACCEL | TURN | REACH | STEALTH | SURVIV | blurb | sustained turn ref °/s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| f22 | Stealth Interceptor | 0.551 | 1 | 0.663 | 1 | 0.567 | Sees you first and accelerates away from the answer. Expensive to turn with. | 18–28 |
| f35a | Stealth Interceptor | 0.101 | 0.31 | 0.707 | 0.918 | 0.242 | Hard to find and hard to shake, but it will not win a drag race. | 14–22 |
| f16c | Multirole | 0.463 | 0.77 | 0.149 | 0.448 | 0.486 | Light and eager in the turn. Short legs — pick your fights close to home. | 16–26 |
| f15c | Heavy Interceptor | 0.626 | 0.54 | 0.423 | 0.2 | 0.892 | Reach and raw power. Big on radar, so it fights on its own terms or not at all. | 14–24 |
| fa18c | Multirole | 0.357 | 0.195 | 0.328 | 0.48 | 0.486 | Superb at low speed and high alpha. Slow to build energy back up. | 12–21 |
| fa18e | Strike | 0.08 | 0.08 | 0.518 | 0.463 | 0.486 | Carries the most and stays out the longest. Bring a friend to cover you. | 12–20 |
| mig29 | Knife-fighter | 0.499 | 0.885 | 0.08 | 0.2 | 0.08 | Vicious inside five kilometres. Thirsty, short-ranged, and light on flares. | 17–27 |
| su57 | Stealth Interceptor | 1 | 1 | 0.903 | 0.809 | 1 | Thrust vectoring plus a small radar return. Points its nose almost anywhere. | 17–28 |
| su27 | Air Superiority | 0.234 | 0.77 | 0.734 | 0.08 | 0.567 | Enormous fuel load and a heavy punch. Sluggish to change direction. | 16–26 |
| su35 | Air Superiority | 0.265 | 0.885 | 1 | 0.239 | 1 | Vectored thrust on a big airframe — turns like something much smaller. | 16–27 |

### A.7 Missiles

| id | name | cat | nation | kg | Cd | diam m | thrust N | burn s | max G | max Mach | prox m | lethal m | max range m | battery s | N (PN) | datalink Hz | ECCM | store ΔCD | needs STT lock |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| aim9x | AIM-9X Sidewinder | IR_MISSILE | USA | 85.3 | 0.3 | 0.127 | 27500 | 5 | 60 | 2.7 | 11 | 10 | 26000 | 45 | 5 | 0 | 0 | 0.003 | no |
| aim120b | AIM-120B AMRAAM | ARH_MISSILE | USA | 152 | 0.29 | 0.178 | 39000 | 6.8 | 32 | 3.8 | 12 | 10 | 50000 | 80 | 5 | 2 | 0.55 | 0.0029 | yes |
| aim260 | AIM-260 JATM | ARH_MISSILE | USA | 160 | 0.27 | 0.178 | 41000 | 9.5 | 35 | 4.5 | 12 | 10 | 75000 | 110 | 5 | 4 | 0.75 | 0.0027 | yes |
| r73 | R-73 Archer | IR_MISSILE | RUS | 105 | 0.33 | 0.17 | 29500 | 4.6 | 52 | 2.6 | 9 | 8 | 22000 | 40 | 4 | 0 | 0 | 0.0033 | no |
| r77 | R-77 Adder | ARH_MISSILE | RUS | 175 | 0.31 | 0.2 | 44000 | 8.4 | 35 | 4 | 12 | 10 | 65000 | 90 | 5 | 2 | 0.4 | 0.0031 | no |
| agm65 | AGM-65 Maverick | AGM_MISSILE | USA | 210 | 0.45 | 0.305 | 11500 | 5.5 | 12 | 1 | 4 | 18 | 22000 | 90 | 4 | 0 | 0 | 0.0035 | no |

Seekers:

| id | IR gimbal° | IR track rad/s | IR min heat kW | flare rejection | IR FOV° | HMS | ARH peak W | ARH gain dB | ARH GHz | terminal activation m | ARH FOV° (default 45) | SNR threshold (default 8) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| aim9x | 90 | 24 | 1.2 | 0.82 | 2.5 | true | — | — | — | — | — | — |
| aim120b | — | — | — | — | — | — | 150 | 28 | 10 | 10000 | 45 | 8 |
| aim260 | — | — | — | — | — | — | 180 | 30 | 10 | 12000 | 50 | 7 |
| r73 | 70 | 22 | 1.5 | 0.74 | 3 | true | — | — | — | — | — | — |
| r77 | — | — | — | — | — | — | 180 | 30 | 9 | 14000 | 45 (default) | 8 (default) |
| agm65 | 30 | 8 | 0.5 | 0.95 | 1.5 | false | — | — | — | — | — | — |

Guns:

| id | muzzle m/s | round kg | diam m | Cd | RPM | rounds | max range m |
| --- | --- | --- | --- | --- | --- | --- | --- |
| m61a1 | 1030 | 0.1 | 0.02 | 0.3 | 6000 | 511 | 3000 |
| gsh301 | 860 | 0.39 | 0.03 | 0.35 | 1800 | 150 | 2500 |

Bombs (code exists; no loadout UI or preset loads them — see feature matrix):

| id | name | kg | diam m | Cd | lethal radius m | damage at centre | laser guided |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mk82 | Mk-82 (500 lb) | 227 | 0.273 | 0.18 | 50 | 200 | no |
| gbu12 | GBU-12 Paveway II | 230 | 0.273 | 0.16 | 55 | 220 | yes |

### A.8 Ground targets

| id | name | category | HP | RCS m² | IR kW | speed m/s | size L×W×H m | colour | SAM detect m | SAM missile | SAM engage m | SAM reload s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sa10 | SA-10 Grumble | SAM_SITE | 100 | 25 | 12 | 0 | 9×3×4 | #4a5a3a | 60000 | r77 | 50000 | 8 |
| t90 | T-90 MBT | ARMOR | 60 | 8 | 5 | 0 | 7×3×2.5 | #3a4030 | — | — | — | — |
| frigate | Frigate | SHIP | 250 | 220 | 30 | 12 | 130×16×22 | #2a3540 | — | — | — | — |
| shelter | Hardened Shelter | STRUCTURE | 200 | 30 | 1 | 0 | 22×14×8 | #686868 | — | — | — | — |

### A.9 Scenarios (complete descriptors)

#### traffic_pattern — "Traffic Pattern"

- Description: Runway start — take off, fly the circuit, and land. No hostiles.
- Briefing: Cold start on RWY 36. Advance the throttle, rotate around 150 kts, gear up, and climb out. Fly a left-hand circuit, then configure (gear + full flaps) and land back on the runway. A gentle touchdown (under ~3 m/s sink) with the gear intact completes the mission.
- Player spawn: {"onRunway":true}
- Enemies: []
- Wingmen: []
- Ground targets: []
- Objectives: [{"id":"takeoff","description":"Take off from the runway","type":"takeoff"},{"id":"land","description":"Land back on the runway (gear intact)","type":"land"}]
- Win: ["primary_objectives_complete"]; Lose: ["player_killed","player_ejected"]; timeLimitSec: none; timeOfDay default: DAY; weather default: CLEAR

#### free_flight — "Free Flight"

- Description: Empty skies — practice flight and weapons with no objectives.
- Briefing: Airborne at 5,000 m with no hostiles and nothing to shoot at. Good place to learn the aircraft: try the controls, find the stall, and get a feel for how much speed a hard turn costs you. Nothing here can end the mission except the ground. Press Esc for the pause menu and the full control list.
- Player spawn: {"positionNED":[0,0,-5000],"velocityNED":[250,0,0]}
- Enemies: []
- Wingmen: []
- Ground targets: []
- Objectives: []
- Win: []; Lose: []; timeLimitSec: none; timeOfDay default: DAY (falls back); weather default: CLEAR (falls back)

#### dogfight — "Dogfight (Multiplayer)"

- Description: LAN free-for-all — no AI, no objectives, just the other players.
- Briefing: Free-for-all against the other pilots in the lobby. There are no AI bandits and no objectives: every contact is a real player. You respawn a few seconds after being shot down, so the session continues until everyone quits. Hold N for the scoreboard.
- Player spawn: {"positionNED":[0,0,-5000],"velocityNED":[250,0,0]}
- Enemies: []
- Wingmen: []
- Ground targets: []
- Objectives: []
- Win: []; Lose: ["player_killed","player_ejected"]; timeLimitSec: none; timeOfDay default: DAY; weather default: CLEAR

#### head_on_bvr — "Head-On BVR"

- Description: Two bandits at 40 km — win the radar fight before the merge.
- Briefing: Hostile MiG-29 pair inbound head-on at 40 km. You will see them long before they can shoot: work the radar, take the first shot, and pick your merge. Destroy both bandits. Wingmen: none. RTB via ESC when complete.
- Player spawn: {"positionNED":[0,0,-5000],"velocityNED":[250,0,0]}
- Enemies: [{"aircraftId":"mig29","behavior":"BVR_ENGAGE","offsetM":{"forward":40000,"right":-1500},"headOn":true},{"aircraftId":"mig29","behavior":"BVR_ENGAGE","offsetM":{"forward":40000,"right":1500},"headOn":true}]
- Wingmen: []
- Ground targets: []
- Objectives: [{"id":"kill_bandits","description":"Destroy both bandits","type":"destroy_enemies","targetCount":2}]
- Win: ["primary_objectives_complete"]; Lose: ["player_killed","player_ejected"]; timeLimitSec: none; timeOfDay default: DUSK; weather default: CLEAR (falls back)

#### cap_wingman — "CAP with Wingman"

- Description: Combat air patrol — wingman on your left, two Su-57 bandits ahead.
- Briefing: Maintain CAP with your wingman off the left wing. Two Su-57 contacts at 40 km — they are low-observable, so AWACS will call them well before your own radar picks them up. Destroy all bandits. Use wingman commands (HUD) to coordinate.
- Player spawn: {"positionNED":[0,0,-6000],"velocityNED":[230,0,0]}
- Enemies: [{"aircraftId":"su57","behavior":"BVR_ENGAGE","offsetM":{"forward":40000,"right":-1500},"headOn":true},{"aircraftId":"su57","behavior":"BVR_ENGAGE","offsetM":{"forward":40000,"right":1500},"headOn":true}]
- Wingmen: [{"aircraftId":"player_match","offsetM":{"forward":-80,"right":-200}}]
- Ground targets: []
- Objectives: [{"id":"kill_su57","description":"Destroy both Su-57 bandits","type":"destroy_enemies","targetCount":2}]
- Win: ["primary_objectives_complete"]; Lose: ["player_killed","player_ejected"]; timeLimitSec: none; timeOfDay default: DAY (falls back); weather default: CLEAR (falls back)

#### strike_package — "Strike Package"

- Description: Destroy ground targets 8 km ahead; one F-16 CAP bandit at 40 km.
- Briefing: Strike two ground targets (T-90 and SA-10) 8 km along your route. Expect a hostile F-16 CAP at 40 km — it reaches you after the strike, not during it. Destroy all targets and survive.
- Player spawn: {"positionNED":[0,0,-4000],"velocityNED":[220,0,0]}
- Enemies: [{"aircraftId":"f16c","behavior":"BVR_ENGAGE","offsetM":{"forward":40000,"right":0},"headOn":true}]
- Wingmen: []
- Ground targets: [{"targetId":"t90","offsetM":{"forward":8000,"right":-400}},{"targetId":"sa10","offsetM":{"forward":8200,"right":600}}]
- Objectives: [{"id":"strike_ground","description":"Destroy both ground targets","type":"destroy_ground","targetCount":2},{"id":"kill_cap","description":"Destroy CAP bandit","type":"destroy_enemies","targetCount":1}]
- Win: ["primary_objectives_complete"]; Lose: ["player_killed","player_ejected","time_limit"]; timeLimitSec: 900; timeOfDay default: DAY (falls back); weather default: CLEAR (falls back)

### A.10 Time-of-day presets (three.js world: x=east, y=up, z=south)

| preset | sunDir | sun colour | sun I | ambient | amb I | hemi sky | hemi ground | hemi I | fog | exposure | bloom | stars | sky top/high/mid/horizon/ground/sun/halo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAWN | [0.82,0.2,-0.53] | #ffd9a0 | 1.9 | #6b6a88 | 0.5 | #9a7bb0 | #40402f | 0.55 | #d7b48c | 1 | 0.5 | 0.12 | #1a2f66 #3f6fb0 #8a9ec6 #e6b98a #2a2417 #ffe6c0 #ffb877 |
| DAY | [0.5185,0.8296,-0.2074] | #fff8e8 | 3 | #8090b0 | 0.6 | #3ab8f0 | #4a7c3f | 0.8 | #b4c2c6 | 1.1 | 0.45 | 0 | #0a2b6b #1f6fc4 #5aa8dc #9fd0e6 #223417 #fff5d1 #ffc780 |
| DUSK | [-0.79,0.17,0.59] | #ff9042 | 1.7 | #50506e | 0.42 | #8a5a6a | #2e2e26 | 0.46 | #b9663f | 1 | 0.6 | 0.35 | #0b1c50 #3a4f8f #8a6a8c #e07a3c #1c1710 #ffb060 #ff7a3a |
| NIGHT | [0.28,0.86,-0.42] | #9fb4e0 | 0.35 | #2a3050 | 0.3 | #1a2540 | #10140f | 0.34 | #0a1526 | 0.9 | 0.8 | 1 | #03060f #081128 #101d3c #223350 #05080c #c8d4f0 #5a6a90 |

### A.11 Weather presets

| preset | label | config (merged over defaults: surface wind 0 from 0°, upper wind 0 from 0° at 10000 m, CALM, CLEAR, vis 60000 m) |
| --- | --- | --- |
| CLEAR | Clear | {"cloudCover":"CLEAR","turbulence":"CALM","visibilityM":60000,"surfaceWindMS":0,"upperWindMS":0} |
| SCATTERED | Scattered cloud | {"cloudCover":"SCATTERED","turbulence":"LIGHT","visibilityM":42000,"surfaceWindFromDeg":250,"surfaceWindMS":4,"upperWindFromDeg":260,"upperWindMS":18} |
| BROKEN | Broken cloud + wind | {"cloudCover":"BROKEN","turbulence":"MODERATE","visibilityM":20000,"surfaceWindFromDeg":220,"surfaceWindMS":8,"upperWindFromDeg":240,"upperWindMS":30} |
| OVERCAST | Overcast + turbulence | {"cloudCover":"OVERCAST","turbulence":"MODERATE","visibilityM":11000,"surfaceWindFromDeg":200,"surfaceWindMS":10,"upperWindFromDeg":230,"upperWindMS":38} |

## APPENDIX B — GOLDEN REFERENCE VALUES (measured by running the original code)

These numbers were produced by executing the original TypeScript simulation headlessly (fixed DT = 1/60 s). Use them as acceptance targets: a faithful Luau port, run with the same initial conditions, should reproduce them within the stated tolerances (±2 % for atmosphere/radar/LAR formulas which are closed-form; ±5 % / ±3° for integrated flight runs; ±10 % for missile time-to-impact). Full time-series are in `data/reference_values.json`.

### B.1 ISA atmosphere and thrust lapse

| alt m | ρ kg/m³ | T K | p Pa | a m/s | q at 250 m/s Pa | thrust lapse |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 1.225 | 288.15 | 101325 | 340.29 | 38281 | 1 |
| 1000 | 1.1116 | 281.65 | 89874 | 336.43 | 34739 | 0.9271 |
| 5000 | 0.7361 | 255.65 | 54020 | 320.53 | 23003 | 0.6722 |
| 10000 | 0.4127 | 223.15 | 26436 | 299.46 | 12897 | 0.428 |
| 11000 | 0.3639 | 216.65 | 22632 | 295.07 | 11372 | 0.388 |
| 15000 | 0.1937 | 216.65 | 12044 | 295.07 | 6052 | 0.2372 |

### B.2 Terrain height function samples (NED north/east → MSL elevation m)

| north m | east m | raw elevation m | gameplay elevation m (clamped ≥ 3 m water) |
| --- | --- | --- | --- |
| 0 | 0 | 50 | 50 |
| -2350 | 0 | 50 | 50 |
| 5000 | 5000 | 96.873 | 96.873 |
| 20000 | -15000 | 271.809 | 271.809 |
| 40000 | 0 | 208.46 | 208.46 |
| 0 | 60000 | 279.257 | 279.257 |
| -80000 | 30000 | 112.408 | 112.408 |
| 100000 | 100000 | 101.832 | 101.832 |

Runway spawn for F-16C (gear down): positionNED = [-2350,0,-51.55].

### B.3 Fighter radar detection range vs head-on RCS (m)

| target | head-on RCS m² | USA radar m | RUS radar m |
| --- | --- | --- | --- |
| f22 | 0.05 | 20638 | 19718 |
| f35a | 0.08 | 23211 | 22177 |
| f16c | 1.2 | 45679 | 43644 |
| f15c | 5 | 65263 | 62355 |
| fa18c | 1 | 43644 | 41699 |
| fa18e | 1.1 | 44697 | 42705 |
| mig29 | 5 | 65263 | 62355 |
| su57 | 0.15 | 27161 | 25951 |
| su27 | 10 | 77611 | 74153 |
| su35 | 4 | 61722 | 58972 |

### B.4 Active-radar missile seeker lock range (SNR ≥ threshold), metres

| missile | RCS 0.05 | RCS 1 | RCS 5 |
| --- | --- | --- | --- |
| aim120b | 806 | 1705 | 2549 |
| aim260 | 1098 | 2323 | 3473 |
| r77 | 1120 | 2368 | 3541 |

IMPORTANT verified quirk: these lock ranges (~0.8–3.5 km) are far shorter than the terminal-activation ranges (10–14 km). In the original, an ARH missile therefore flips ACTIVE → (lock check fails) → COAST → (next tick, still inside terminal range) ACTIVE again, alternating, and still homes because each ACTIVE tick refreshes lastKnownTargetPos with the true target position before the lock check. Reproduce this exactly (see the missile state machine) — the reference missile runs below depend on it.

### B.5 AI BVR launch envelope `launchEnvelopeM(closingMS)`

closing −500 m/s → 11000 m; 0 → 21500 m; 250 → 26750 m; 500 → 32000 m.

### B.6 Launch-acceptability region (LAR) — own ship at 5000 m, 250 m/s north

| missile | head-on 30 km: Rmin | Rne | Rmax | inRange | tail-chase 10 km: Rmin | Rne | Rmax | inRange |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| aim9x | 500 | 14233 | 26910 | false | 500 | 9740 | 18270 | true |
| aim120b | 1800 | 32769 | 51750 | true | 1800 | 22467 | 35135 | true |
| aim260 | 1800 | 48812 | 77625 | true | 1800 | 33359 | 52702 | true |
| r73 | 500 | 12080 | 22770 | false | 500 | 8279 | 15459 | true |
| r77 | 1800 | 42395 | 67275 | true | 1800 | 29003 | 45675 | true |
| agm65 | 500 | 12080 | 22770 | false | 500 | 8279 | 15459 | true |

### B.7 Gun lead solver example (M61A1)

Inputs: own at [0,0,−3000] moving [200,0,0]; target at [600,0,−3000] moving [150,100,0].

Output: `{"aimPointNED":[595.8112323733395,70.74037867878248,-3002.1849947699798],"timeOfFlightSec":0.7,"slantRangeM":600,"impactSpeedMS":848.7276849015514,"leadAngleDeg":6.774201710538436,"converged":false}`

### B.8 Flap increments

| flaps | IAS kt | ΔCL | ΔCD | ΔCm | blown back |
| --- | --- | --- | --- | --- | --- |
| 0 | 150 | 0 | 0 | 0 | false |
| 0 | 230 | 0 | 0 | 0 | false |
| 0 | 300 | 0 | 0 | 0 | false |
| 0 | 450 | 0 | 0 | 0 | false |
| 1 | 150 | 0.4 | 0.018 | -0.006 | false |
| 1 | 230 | 0.4 | 0.018 | -0.006 | false |
| 1 | 300 | 0.3231 | 0.0145 | -0.0048 | true |
| 1 | 450 | 0.0923 | 0.0042 | -0.0014 | true |
| 2 | 150 | 0.85 | 0.065 | -0.014 | false |
| 2 | 230 | 0.7846 | 0.06 | -0.0129 | true |
| 2 | 300 | 0.5558 | 0.0425 | -0.0092 | true |
| 2 | 450 | 0.085 | 0.0065 | -0.0014 | true |

### B.9 Engine spool (F-16C, idle → throttle 1.0 at t = 0, sea-level commanded thrust before lapse)

Commanded thrust: throttle 0 → 5000 N, 0.3 → 33520 N, 0.75 → 76300 N, 1.0 → 129000 N.

| t s | 0 | 0.5 | 1 | 1.5 | 2 | 2.5 | 3 | 3.5 | 4 | 4.5 | 5 | 5.5 | 6 | 6.5 | 7 | 7.5 | 8 | 8.5 | 9 | 9.5 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| thrust N | 5000 | 19570 | 32429 | 43776 | 53790 | 62628 | 70427 | 77309 | 83383 | 88743 | 93473 | 97648 | 101332 | 104583 | 107452 | 109984 | 112218 | 114190 | 115930 | 117466 | 118821 |

### B.10 G-LOC timeline — hold 9 G for 20 s, then 1 G

| t s | phase | oxygenDebt | gTolerance | greyout | blackout | controlAuthority | agsmStrain | agsmFatigue |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | NOMINAL | 0.07 | 5.1 | 0 | 0 | 1 | 0.03 | 0 |
| 2 | NOMINAL | 3.03 | 8.33 | 0.08 | 0 | 1 | 0.97 | 0.024 |
| 4 | GREYOUT | 4.29 | 8.34 | 0.33 | 0 | 1 | 1 | 0.079 |
| 6 | GREYOUT | 5.71 | 8.24 | 0.67 | 0.08 | 1 | 1 | 0.136 |
| 8 | GREYOUT | 7.35 | 8.13 | 0.97 | 0.63 | 1 | 1 | 0.193 |
| 10 | BLACKOUT | 9.2 | 8.02 | 1 | 1 | 1 | 1 | 0.25 |
| 12 | BLACKOUT | 11.28 | 7.91 | 1 | 1 | 1 | 1 | 0.307 |
| 14 | GLOC | 13.57 | 7.8 | 1 | 1 | 0 | 1 | 0.365 |
| 16 | GLOC | 16.08 | 7.69 | 1 | 1 | 0 | 1 | 0.422 |
| 18 | GLOC | 18 | 7.58 | 1 | 1 | 0 | 1 | 0.479 |
| 20 | GLOC | 17.96 | 7.37 | 1 | 1 | 0 | 0.96 | 0.536 |
| 22 | GLOC | 14.13 | 5.02 | 1 | 1 | 0 | 0.01 | 0.469 |
| 24 | GLOC | 10.63 | 5 | 1 | 1 | 0 | 0 | 0.378 |
| 26 | GLOC | 7.13 | 5 | 1 | 1 | 0 | 0 | 0.287 |
| 28 | GLOC | 3.63 | 5 | 1 | 1 | 0 | 0 | 0.196 |
| 30 | GLOC | 0.13 | 5 | 1 | 1 | 0 | 0 | 0.105 |

### B.11 Flight-model reference runs (PlayerAircraft.update, DT = 1/60)

Initial condition for every airborne run: positionNED [0,0,−5000], velocityNED [250,0,0], identity attitude (level, heading north), angular rates 0, full internal fuel, default loadout (2 IR + 4 ARH missiles on the first compatible stations, nation-appropriate), auto-rudder ON, G-LOC OFF, engine thrust state initialised to idle thrust, flaps up, gear up. Controls held constant. Note: the t = 0 sample shows the constructor defaults for derived values (e.g. 485 kt) because derived state is only computed after the first step.

| id | cruise 0.6 thr @20 s: alt m / TAS m/s / pitch° | full aft stick + max AB: peak G / peak α° / @4 s alt, TAS, pitch° | full right roll @1 s roll° / @2 s roll° | max AB level 30 s: TAS m/s / Mach | idle 20 s: alt / TAS | runway roll (throttle 1, neutral stick): IAS kt at 8/16/24/32 s; first airborne t |
| --- | --- | --- | --- | --- | --- | --- |
| f22 | 5237.2 / 266.76 / 6.02 | 7.81 / 15.19 / 5356.6, 227.18, 66.76 | -174.31 / 40.14 | 312.48 / 0.991 | 5035.3 / 215.88 | 105.5/243.7/348.2/407.9; 20 s |
| f35a | 4508.8 / 281.53 / -8.71 | 4.97 / 15.04 / 5205.8, 235.38, 39.73 | -174.73 / 51.81 | 346.7 / 1.073 | 4434.1 / 244.07 | 77.6/191.8/290.6/366.5; 26 s |
| f16c | 4627.2 / 274.37 / -6.74 | 5.82 / 16.19 / 5248.8, 230.99, 47.28 | -167.01 / 101.63 | 346.08 / 1.076 | 4549.5 / 236.39 | 88.4/220.5/330.2/392.3; 20 s |
| f15c | 4864.3 / 276.05 / -1.53 | 6.95 / 13.77 / 5302.7, 228.53, 54.91 | 155.74 / -19.33 | 327.65 / 1.026 | 4723.5 / 227.67 | 100.5/235.7/329.4/357.6; 18 s |
| fa18c | 4639 / 279.44 / -6.09 | 5.82 / 12.47 / 5228.8, 234.68, 41.55 | -172.72 / 79.88 | 335.06 / 1.041 | 4547.9 / 238.34 | 81.1/204.4/309.6/372.4; 22 s |
| fa18e | 4522.7 / 275.94 / -8.85 | 5.25 / 12.65 / 5211.2, 235.8, 38.71 | 168.41 / 18.2 | 338.39 / 1.048 | 4462.8 / 242.5 | 75.5/190.2/290.2/362; 24 s |
| mig29 | 4758.3 / 271.81 / -4.02 | 6.12 / 12.85 / 5266.9, 233.03, 47.39 | 167.45 / 23.45 | 337.19 / 1.053 | 4661.6 / 234.42 | 94.7/230.3/336/383.8; 18 s |
| su57 | 5214.9 / 261.18 / 5.4 | 7.83 / 15.18 / 5355, 227.7, 66.54 | -169.62 / 57.44 | 320.31 / 1.018 | 5028.8 / 214.77 | 120.4/271.1/380.3/434.5; 18 s |
| su27 | 4851.2 / 264.78 / -2.44 | 6.65 / 17.07 / 5302.5, 225.03, 59.11 | 148.86 / -30.82 | 321.44 / 1.006 | 4767.1 / 230.45 | 85.1/204.9/302.9/375; 26 s |
| su35 | 4778 / 273.89 / -3.57 | 5.92 / 19.17 / 5271.4, 227.57, 55.26 | 157.91 / -2.51 | 337.43 / 1.054 | 4692.8 / 237.68 | 91.4/214.5/316.5/395; 28 s |

Roll angles wrap at ±180° (so “−174 at 1 s” means the jet has rolled ~186° right in the first second — roll rates of 170–200 °/s are the original arcade-fast tuning).

### B.12 Missile reference runs (real MissileSystem; shooter F-16C at [0,0,−5000] moving [250,0,0]; target AI flying FLY_STRAIGHT; for ARH runs the launcher STT track is supplied every tick)

| weapon | target | target start pos / vel | result | time s | mode sequence (1 Hz samples: t, speed m/s, range m, mode) |
| --- | --- | --- | --- | --- | --- |
| aim120b | mig29 | [25000,0,−5000] / [−220,0,0] head-on | HIT FUSELAGE sev 1.15, destroyed=true | 15.05 | 1:631.5/24282/DATALINK 2:863.5/23319/DATALINK 3:1101.9/22116/DATALINK 4:1351.1/20679/DATALINK 5:1537.5/19022/DATALINK 6:1760.8/17155/DATALINK 7:1897.4/15097/DATALINK 8:1810.4/13025/DATALINK 9:1780.6/11017/DATALINK 10:1697.7/9070/COAST 11:1634.5/7181/COAST 12:1583.6/5345/COAST 13:1537.5/3553/COAST 14:1495.3/1805/ACTIVE 15:1454.3/98/ACTIVE |
| aim120b | mig29 | [15000,0,−5000] / [220,0,0] tail-chase | HIT FUSELAGE sev 1.15, destroyed=true | 12.43 | 1:624.9/14721/DATALINK 2:866.9/14194/DATALINK 3:1105.5/13426/DATALINK 4:1351.4/12426/DATALINK 5:1542/11208/DATALINK 6:1763.1/9779/COAST 7:1895.3/8158/COAST 8:1828.2/6524/COAST 9:1767.7/4954/COAST 10:1712.5/3442/COAST 11:1661/1985/ACTIVE 12:1612.3/580/ACTIVE |
| r77 | f16c | [25000,0,−5000] / [−220,0,0] head-on | HIT FUSELAGE sev 1.15, destroyed=true | 14.18 | 1:622.7/24285/INERTIAL 2:852.6/23330/INERTIAL 3:1083.8/22142/INERTIAL 4:1325.1/20730/INERTIAL 5:1502.5/19106/INERTIAL 6:1699.4/17287/INERTIAL 7:1891.1/15278/INERTIAL 8:2048.1/13090/COAST 9:2054.3/10786/COAST 10:1967.4/8552/COAST 11:1888.2/6399/COAST 12:1815.7/4322/COAST 13:1749/2312/ACTIVE 14:1687.7/364/ACTIVE |
| aim9x | mig29 | [2500,0,−5000] / [220,0,0] tail | HIT FUSELAGE sev 1.15, destroyed=true | 3.55 | 1:687.8/2188/IR_TRACK 2:998.2/1561/IR_TRACK 3:1298.6/628/IR_TRACK |
| r73 | f16c | [3000,0,−5000] / [−220,0,0] head-on | HIT FUSELAGE sev 1.15, destroyed=true | 3.02 | 1:644.1/2271/IR_TRACK 2:909/1272/IR_TRACK 3:1161.5/14/IR_TRACK |
