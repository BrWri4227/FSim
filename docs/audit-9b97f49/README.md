# FSim audit · 14 December 2026

**0.2.3 · 9b97f49 · Windows x64**

[Measurements and coverage](evidence.md) · [Cockpit capture](flight.png) · [30-minute stability results](stability.md) · [Raw samples](stability.csv)

## 1. Executive summary

**Overall health 3.0 / 5. Keep testing privately. Hold public hosting and general distribution.**

FSim already offers a short route from the menu into a mission, a keyboard-friendly control model and a working two-player session. The biggest immediate obstacle to playing with a friend was surprisingly simple. Two fresh profiles both joined BLUE and started a team dogfight with nobody to fight. Solve that before adding more content.

**Three wins**

1. Three automated button presses reached the cockpit in 3.24 seconds from the test harness start. Pause, abort, debrief and return to loadout worked. This excludes installation and human reading time.
2. Two Electron windows joined a standalone local session, readied, started and launched. Stopping the relay returned the remaining pilot to the lobby with a reason. The standalone relay already removes the need for a player to keep a hosting game open.
3. Strict TypeScript, lint, both production builds and Windows packaging worked. All 856 tests passed on rerun. The initial three failures exposed a real port-selection problem.

**Three risks**

1. Private sessions have a confidentiality gap. Broadcasts include connections that have yet to pass admission. The lobby also interprets peer text as markup. Fix both before inviting untrusted peers.
2. Team selection, stale remote aircraft and client-reported outcomes undermine match integrity. A working tunnel alone cannot resolve these.
3. The Windows installer is unsigned, the runtime dependency audit flags two high-severity packages, and the source record for some audio is incomplete. Treat these as release gates.

The score is a judgement about readiness for friends playing online. It gives extra weight to multiplayer and security. Evidence comes from source review, automated game sessions, tests and models. Human handling, combat balance and real WAN conditions remain open.

## 2. Scorecard

| Area | /5 | Reason |
|---|---:|---|
| Gameplay feel | 3.5 | Measured gradual axis response and helpful practice missions. Fixed keys and an advanced default hinder first flights. |
| Combat | 3 | Feedback and respawn systems exist. Multiplayer attribution depends on clients and fairness needs player trials. |
| Multiplayer | 2.5 | Real two-window launch and clean relay shutdown, offset by same-team starts and snapshot defects. |
| Stability | 3 | Two 30-minute runs completed. The active run reached 39 debriefs and its median working set grew by 33%. |
| Performance | 3.5 | Fast foreground sample, but substantial draw submissions and synchronous launch time. Hardware coverage is narrow. |
| Architecture | 3.5 | Shared validation and a separate relay are useful. The flight lifecycle still owns rendering, networking and game rules. |
| Security | 2 | Good renderer isolation. Admission, HTML rendering, IPC checks and dependency maintenance need work. |
| Code quality | 3.5 | Strict typing and clean lint. Several large modules concentrate decisions and lifetime management. |
| Testing | 4 | Strong simulation and socket tests. A green rerun hides a reproducible port issue and gaps across screens. |
| Build/release | 3 | Windows NSIS works. Signing, asset evidence and release smoke tests remain. |
| Product readiness | 2.5 | Good private prototype. New friends can start an empty contest, lose individual standings or see misleading connection information. |

## 3. Findings

PT = playtester, DEV = developer, PO = product owner. S1 critical, S2 major, S3 minor, S4 polish. Effort runs from XS (localized edit) to XL (multi-system redesign). Paths below use **R** for `src/renderer`, **G** for `src/server/GameServer.ts`, **V** for `src/shared/network/validation.ts` and **C** for `R/network/MultiplayerClient.ts`. Source-only findings are **static analysis only**. Runtime findings explicitly name the observation. Severity describes impact if encountered, independently of confirmation level.

| ID | Lens | Area | Severity | Effort | Evidence | Recommendation |
|---|---|---|---|---|---|---|
| A01 | DEV | Session privacy | S1 | S | G 285–291, 347–369, 452–466. A socket enters the peer collection before admission. Broadcast checks open state and excluded ID only. | Restrict gameplay broadcasts to admitted profiles. Keep public probe replies separate. |
| A02 | DEV | Lobby markup | S1 | S | V 40–66, G 384, 449, 469 and R/ui/MultiplayerLobbyScreen.ts 663–665, 693–695, 724–730. Names, fallback aircraft IDs and host events enter HTML without contextual escaping. | Build rows with text nodes and validate aircraft IDs. Markup injection risk established by code review. No script execution demonstrated. |
| A03 | PT/PO | Empty team match | S2 | S | Two fresh profiles both displayed under BLUE with RED empty. Relay logged “Match started — TDM, first to 25”. R/persistence/Settings.ts 78, R/ui/MultiplayerLobbyScreen.ts 978–1009, G 226–249. | Assign new pilots to the smaller side in team dogfights. Offer FFA or explicit practice if one side is empty. Preserve co-op. |
| A04 | PT/DEV | Ghost aircraft | S2 | S | R/ui/MultiplayerLobbyScreen.ts 169–171, G 525–529, C 301–314, 464–466, R/FlightSession.ts 1121–1144. Isolated sync test retained one hostile on null state, clearing it only when the roster entry disappeared. | Track airborne entities separately from lobby membership. Dispose on null and recreate once on relaunch. |
| A05 | PT/DEV | Stationary updates | S2 | S | R/entities/NetworkAircraft.ts 107–143. At unchanged coordinates a test aircraft ignored 0.3 → 0.8 throttle and gear extension. Both applied when it moved. | Deduplicate by snapshot sequence or identity. Test two states at the same coordinates with different flags. |
| A06 | PT/DEV | Port failures | S2 | S | First CI run failed on 6665, 6666 and 6669. Isolated loopback checks reproduced all three. 45454 worked. R/network/MultiplayerSession.integration.test.ts 27–42 and src/shared/network/MultiplayerTypes.ts 47–53. | Exclude browser-restricted ports in the lobby and retry ephemeral allocation only when the assigned port is restricted. |
| A07 | PT/DEV | Time drift | S2 | M | Hidden window recorded ~1,000 ms frame intervals. R/FlightSession.ts 605–633, 1068–1119 caps elapsed time at 100 ms and sends on ticks. G 241–245 uses wall time. | Pause solo on hide. Define a multiplayer away state, preserve heartbeat and refresh snapshots on return. |
| A08 | DEV/PO | Online trust | S2 | XL | G 532–677 and R/FlightSession.ts 1152–1164. Server owns standings but peers supply movement and hit claims, victims report deaths and host owns AI. | Limit launch to trusted friends. Move outcome verification and simulation to the server before competitive play. |
| A09 | DEV | Electron boundaries | S2 | M | src/main/index.ts 115–158, 185–215 and src/main/updater.ts 38–44. No sender-frame check or same-window navigation guard. HTTP(S) popup URLs go to the OS. | Permit only the intended main frame and app URL, deny unexpected navigation and allowlist external destinations. |
| A10 | DEV | Dependency advisories | S2 | M | Registry audit returned 45 total, 2 high in production (ws and js-yaml). Electron also flagged in development dependencies and ships as runtime. | Patch supported versions, review transitive fixes and repeat build, package, update and network tests. |
| A11 | PT/DEV | Settings recovery | S2 | S | Memory backend with JSON null throws reading loadoutByAircraft. Volume 4 and port 9 also survived. R/persistence/Storage.ts 36–46 and Settings.ts 87–99. | Validate the root and every saved field. Preserve valid values, recover defaults and add version migrations. |
| A12 | DEV | Incoming server data | S2 | M | C 214–242, 264–278. JSON parse succeeds before a type assertion and iteration of unverified peers. G 285–291 and C 671–674 send with no outbound queue budget. | Validate server envelopes, cap arrays and bytes, coalesce stale states under pressure and disconnect cleanly on invalid sessions. |
| A13 | PT/PO | Rejoin and host exit | S2 | L | Relay test returned the surviving pilot to lobby on shutdown. C 383–407, G 347–360, 697–721 and R/FlightSession.ts 585–601. Fresh identity resets personal totals. Host change clears AI. | Explain the outcome before leaving. Add short-lived resume identity and a defined co-op restart or handoff. |
| A14 | PO | Release trust | S2 | M | Authenticode returned NotSigned. package.json 19–20, 46–66 and src/main/updater.ts 33–54. Automatic Windows downloads and install on quit are enabled in packaged builds. | Sign and verify installers and updates, test rollback, sign and notarize macOS builds before broad release. |
| A15 | PO | Asset provenance | S2 | M | R/public/sounds/CREDITS.md 3–24 lists nine recordings then includes files of unrecorded origin. README.md in that folder 16, 30–35 conflicts on the 20 mm sample. | Map every shipped asset to a recorded source or reproducible generator and retain license evidence. |
| A16 | PT | Address display | S3 | XS | Loopback UI showed “Joined 127.0.0.1:3710:45454”. C 98–104 accepts an embedded port while R/ui/MultiplayerLobbyScreen.ts 212–214 appends another. | Display the resolved endpoint and use it consistently for saved entries and probes. |
| A17 | PT | Keyboard accessibility | S3 | M | 49 distinct default codes. R/input/ControlMapping.ts 59–129, InputManager.ts 119–130, 178–219 and controlsReference.ts 12–26. Left-only modifiers appear as generic Ctrl and Shift. | Correct the labels now. Add persisted rebinding, conflict checks and localized key names. |
| A18 | PT/PO | First sortie | S3 | S | Default was Head-On BVR. Unattended first sortie ended in destruction at 48 s including startup. R/mission/scenarios.ts 31–49, 674–704. | Offer Free Flight with a short keyboard exercise on first use. Keep immediate combat available. |
| A19 | DEV | Render and allocation cost | S3 | M | Scramble median 831 draw submissions per sampled frame. R/FlightSession.ts 1076–1119 builds arrays at simulation rate before C 489–539 limits sends. | Profile batching and deferred serialization under load. Reuse measured hot allocations after checking snapshot ownership. |
| A20 | DEV | Maintenance | S3 | L | AST inventory in evidence. HUD, FlightSession and AudioManager each exceed 1,100 lines. | Extract independently tested HUD panels and session controllers as related features change. |
| A21 | DEV/PO | Diagnostics | S3 | S | src/preload/index.ts 31–42 has discovery promises without rejection feedback. R/ui/MultiplayerLobbyScreen.ts 160–161 retains ten events. No crash exporter found. | Handle failed discovery while preserving manual join. Offer a local, redacted diagnostic export. |
| A22 | DEV | Contributor setup | S3 | XS | README.md 5, 18 says 0.2.0 and Node 18+. Locked ESLint 10.3.0 needs ^20.19.0, ^22.13.0 or >=24. Tested Node 22.20.0. | Derive the version, pin a supported Node version and link the server guide. |
| A23 | PO | Lobby labels | S4 | XS | R/ui/MainMenuScreen.ts 47–48 advertises LAN only. C 98–104 accepts full URLs. | Explain local discovery and direct remote join separately, including trust limits. |
| A24 | DEV/PT | Graphics quality | S3 | S | R/postfx/PostFXManager.ts 40–44, 115–131. High and Medium both allocated 800×450 bright targets at 1600×900. Composer teardown did not emit disposal on that target. | Resize the pass through setSize after composer resize, account for pixel ratio and explicitly dispose owned passes. Test actual target sizes. |
| A25 | DEV | Airspeed test units | S4 | XS | R/physics/FlightModel.test.ts 37–45 describes ~400 kt IAS. The fixture starts at 206 m/s true and computes 344.1 kt indicated. | Name true and indicated speeds explicitly. If 400 kt indicated was intended, correct the fixture and review its baselines. |
| A26 | PT/DEV | Long-session memory | S3 | M | [30-minute run](stability.md) across 40 launches. First and last interval medians rose from 412 to 547 MiB. Frame timing held steady. | Compare retained resources at matched lifecycle points. Measure a single uninterrupted flight separately before diagnosing a leak. |

## 4. Online multiplayer readiness

**Decision — private pilot after A01–A07 and dependency fixes.** Use the existing standalone relay over a private network. Keep public matchmaking out of this milestone.

- **Current path.** Electron main runs the same Node `ws` server as `src/server/standalone.ts`. A session is one process/port, default TCP 45454 on all interfaces. UDP 45453 carries local discovery only. Manual host, host with port and full WS/WSS URLs work in the resolver. The server creates a plain WebSocket listener. External TLS termination is needed for WSS. See G 114–132, 264–277, src/main/lanDiscovery.ts 12–19, C 98–104 and [server guide](../dedicated-server.md).
- **Ownership.** The server assigns IDs, elects the session host and owns rules, time and score. Profile, position, damage claims and AI outcomes rely on peers. Bounds and team checks reduce bad data. No authoritative trajectory replay, hit rewind, state checksum or input reconciliation was found. A modified client could misrepresent its position, profile, damage or outcomes. Treat the scoreboard as informal.
- **Lifecycle.** Protocol 2, build pinning with a dev wildcard, optional standalone password, 16 players, 10 s handshake deadline, 8 s client timeout, 15 s server heartbeat and 1 s client RTT sampling. Server limits incoming frames to 64 KiB and defaults to 150 messages/s per peer. A01 and A12 still apply. Host election preserves a running relay when a client leaves. Closing the machine hosting the relay ends the session.
- **Motion.** Local flight runs at 60 Hz. Quantized JSON player and AI snapshots target 20 Hz with immediate changes for selected events. Deflate threshold 256 bytes. Remote interpolation uses 24 samples, starts at 120 ms, adapts within 100–400 ms and extrapolates up to 400 ms. Stores refresh around 2 s and active countermeasures around 0.5 s. See [measurements](evidence.md#network-measurements) for bandwidth and loss sensitivity.

| Route | Benefit | Cost and decision |
|---|---|---|
| Private Tailscale network | Friends join a stable private address. Usually avoids router changes per [Tailscale’s firewall guide](https://tailscale.com/docs/reference/faq/firewall-ports). | Each player needs access. Restrict to the session port, use manual join and test direct and relayed paths. First choice for a known group. |
| playit.gg | A [custom TCP tunnel](https://playit.gg/) fits the existing transport and simplifies guest setup. | The endpoint can be public. Defer until admission, transport privacy, limits and abuse controls are verified. No dependency on remote LAN discovery. |
| Hosted relay with WSS | Always-on process, one address per session, survives a pilot quitting. | Adds hosting, TLS, operations and monitoring. Keeps the same client trust model. Best second step if onboarding is the bottleneck. |
| Authoritative dedicated simulation | Consistent rules, history and recoverable AI. | Largest engineering cost. Extract a headless world step and input protocol before promising ranked matches. |

**Friend trial.** Distribute the same verified build to both pilots. Start the standalone session on a restricted private interface, share its address privately, use TEST then JOIN, verify opposite teams for Dogfight, ready up, start and launch. Acceptance requires a complete timed match, return to lobby and rematch on separate networks without either friend changing router rules. This trial remains unverified.

## 5. Top ten actions

Ordered by expected player impact per unit of effort for the private pilot. Public release also depends on signing and provenance.

| Rank | Action | Why now |
|---:|---|---|
| 1 | Restrict broadcasts to joined pilots (A01) | Small change closes a privacy boundary. |
| 2 | Render peer text literally (A02) | Protects everyone who opens a lobby. |
| 3 | Balance team starts (A03) | Makes the first two-player match playable. |
| 4 | Remove returned pilots from the world (A04) | Keeps visible opponents consistent with the roster. |
| 5 | Preserve same-position updates (A05) | Prevents silent state loss. |
| 6 | Validate session ports in tests and UI (A06) | Fixes the observed CI failure and confusing join errors. |
| 7 | Recover settings safely (A11) | Avoids a persistent broken profile. |
| 8 | Resolve addresses once (A16) | Very small fix to an observed join problem. |
| 9 | Patch dependencies and repeat packaging (A10) | Reduces risk on every host and desktop. |
| 10 | Define hide/resume policy and test it (A07) | Protects long matches from clock divergence. |

## 6. Proposed backlog

Each numbered story doubles as a high-value regression test. Existing tests can be extended where they cover part of the behavior.

| Epic | Story | Acceptance criteria |
|---|---|---|
| Private sessions | 1. As a host I can keep a session private. | Before admission only intended handshake/probe replies arrive. After joining, normal state flows. A declined connection receives no match data. |
| Private sessions | 2. As a pilot I can trust lobby text. | Names, addresses, aircraft fallbacks and logs render literally. Unexpected frames cannot invoke IPC or navigate the app. |
| Match lifecycle | 3. As two friends we get a playable first match. | Two fresh profiles start opposite in team Dogfight, same-side co-op still works and FFA is unaffected. Timed end and rematch reset scores exactly once. |
| Match lifecycle | 4. As a pilot I can leave flight and relaunch. | Other client keeps my roster row, drops my aircraft on null and creates exactly one on re-entry. Verify host departure and relay loss separately. |
| Replication | 5. As a client I see current aircraft state. | Equal-position flag changes appear exactly once. Quantized round trip stays within declared precision. Dropped optional state recovers on refresh. Malformed frames yield a useful error. |
| Replication | 6. As a player I get consistent results. | Replay a deterministic game damage fixture. Duplicate notifications produce one score change, late joins agree and final scores freeze at match end. |
| Reliability | 7. As a host I get usable ports. | Restricted choices show a local explanation. CI repeats two-client joins 100 times without port-related failures. Occupied ports retain distinct errors. |
| Reliability | 8. As a returning player I can recover settings. | Missing, null, wrong-type, partial and previous-version data load safely. Invalid fields reset individually. Remaps persist, reject duplicates and can reset. |
| Flight feel | 9. As a keyboard pilot I can make small corrections. | Replay the same time-stamped taps, holds, reversals and blur at 30/60/144 Hz. Compare axis traces, finite quaternion norm and energy against the same fixed-tick reference. |
| Release | 10. As a friend I can finish a match on the distributed build. | Two packaged clients complete match, hide/resume, disconnect and rematch under measured network impairment. Record frame times, resource trend and score agreement. Verify signatures, updater recovery and asset manifest before promotion. |

**Risk register.** Five engineering risks in order are unadmitted broadcasts, unsafe presentation and IPC, stale or client-owned state, clock divergence and release provenance. Five risks to enjoyment are empty matches, confusing entry into a demanding default mission, fixed keyboard labels, unreliable remote feedback and progress lost on disconnect. A01–A18 give owners a specific starting point for each.

## 7. Open questions and unverified items

- Should solo practice before a timed match remain possible? Launch is available while the lobby says to wait. Label this explicitly if intentional.
- Is a match expected to survive the departure of the co-op AI owner? Decide between a restart and state migration.
- What is the supported minimum GPU, resolution and player count? Set budgets before using one desktop result as a release threshold.
- Which audio files have independent provenance, and who controls release signing and recovery? No publishing, installation, update or credential use was attempted.
- **Static analysis only** for the unexercised paths listed in [the coverage ledger](evidence.md). The tests do not establish human enjoyment, exploitability, internet playability or licensing clearance. No gameplay code was changed.

