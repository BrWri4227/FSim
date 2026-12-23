# Phase 13 deferred items

- **Old pilot scores after a new match starts** (found in 13-09, older than this plan): `GameServer.startMatch` and `returnToLobbyPhase` set every pilot's tallies to zero but send no scores, and `MultiplayerClient` only clears them on `welcome`. After a rematch a board shows the last match's kills, deaths and ground kills for a pilot until his next score event. 13-10, which shows these numbers on the boards, is the natural place to fix it.
  **Resolved in 13-11:** `MultiplayerClient` clears its scores when the server starts a match or returns to the lobby.
- **Intermittent countermeasure test** (seen in 13-16, not caused by it): `weapons/countermeasures.test.ts` "chases a decoy that falls behind and reports who it defended" uses unseeded random rolls and failed once in a full run on its `decoySpeed` assertion. Seeding the system with `setRng` would settle it.
- **Intermittent blocked port in a test** (seen in 13-17, not caused by it): one heavily loaded run failed with "Port 1719 is blocked by WebSocket clients". Some test takes an ephemeral port without `startTestSession`, which retries past blocked ports.
