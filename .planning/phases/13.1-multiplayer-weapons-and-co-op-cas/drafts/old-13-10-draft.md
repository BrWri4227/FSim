---
phase: 13-multiplayer-integration
plan: "10"
type: execute
wave: 9
depends_on: ["13-09", "13-02"]
files_modified:
  - src/shared/registry/ids.ts
  - src/shared/combat/groundRules.ts
  - src/shared/combat/groundRules.test.ts
  - src/shared/network/MultiplayerTypes.ts
  - src/shared/network/validation.ts
  - src/shared/network/validation.test.ts
  - src/shared/network/serialization.ts
  - src/shared/network/serialization.test.ts
  - src/server/GameServer.ts
  - src/server/GameServer.test.ts
  - src/renderer/network/MultiplayerClient.ts
  - src/renderer/network/MultiplayerClient.test.ts
  - src/renderer/network/CombatBatcher.ts
  - src/renderer/network/CombatBatcher.test.ts
  - src/renderer/network/RemoteWeapons.integration.test.ts
  - src/renderer/weapons/RemoteOrdnance.ts
  - src/renderer/weapons/RemoteOrdnance.test.ts
  - src/renderer/data/weapons/netStores.ts
  - src/renderer/data/weapons/netStores.test.ts
  - src/renderer/entities/NetworkAircraft.ts
  - src/renderer/entities/EntityManager.ts
  - src/renderer/FlightSession.ts
autonomous: true
requirements: [MP-02, MP-01]
estimate:
  tokens: 50000
  raw_tokens: 50000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - "MP-02: when a pilot drops a bomb, fires rockets, launches a Maverick or fires the gun, every other player sees the weapon leave his jet, fly and strike at the place it struck in the shooter's own game."
    - "What other players see is a picture only. It never damages anything, never counts as a hit and never adds a mark, a score or a report."
    - "A white phosphorus rocket leaves its smoke at the same place and for the same time on every machine."
    - "A guided weapon follows the laser or the coordinates of the pilot who released it. Another pilot's laser never moves it."
    - "The stores drawn on another player's jet match what he still carries, down to the number of bombs on a rack."
    - "Boundary: a message with the maximum number of releases or impacts is accepted and one more is refused. A pilot who fires faster than that has the rest sent in the next message, in order."
    - "Precision: positions sent for drawing are rounded to 0.1 m. Hits and damage never use the rounded values."
    - "Bombs, rockets and gun fire that were in the air when a pilot left or a new match began disappear from every screen."
  artifacts:
    - path: src/renderer/weapons/RemoteOrdnance.ts
      provides: "Cosmetic bombs, rockets and gun tracers of other players"
    - path: src/renderer/network/RemoteWeapons.integration.test.ts
      provides: "Every weapon family from release to impact between two real clients"
  key_links:
    - from: src/renderer/FlightSession.ts
      to: src/renderer/network/CombatBatcher.ts
      via: "RELEASE and IMPACT events of the local pilot join the batch"
    - from: src/renderer/network/MultiplayerClient.ts
      to: src/renderer/weapons/RemoteOrdnance.ts
      via: "Relayed effects are drawn and never reach the combat event bus"
    - from: src/renderer/data/weapons/netStores.ts
      to: src/renderer/entities/NetworkAircraft.ts
      via: "Rack counts are drawn on the remote jet"
---

<objective>
Let players see each other's bombs, rockets, Mavericks and gun fire.

Purpose: ground targets already blow up for everyone, but out of nowhere. In a team fight a pilot must see who attacks what.
Output: drawn copies of every weapon family that land where the shooter's own weapon landed.

Needs Phase 10: 10-03 for guided bombs, 10-04 for Mavericks and 10-05 for racks. It needs nothing from Phases 11 and 12.
</objective>

<execution_context>
@~/.claude/gsd-core/workflows/execute-plan.md
@~/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/PROJECT.md
@.planning/ROADMAP.md
@.planning/STATE.md
@.planning/phases/13-multiplayer-integration/13-CONTEXT.md
@.planning/phases/13-multiplayer-integration/13-RESEARCH.md
@.planning/phases/13-multiplayer-integration/13-09-SUMMARY.md
@.planning/phases/10-targeting-pod-precision-weapons/10-CONTEXT.md
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Watch another pilot's bomb fall and burst where it hit</name>
  <precondition>10-03-SUMMARY.md, 10-04-SUMMARY.md and 10-05-SUMMARY.md exist in .planning/phases/10-targeting-pod-precision-weapons, and their guided bombs, Mavericks and racks are in the code.</precondition>
  <files>src/shared/registry/ids.ts, src/shared/combat/groundRules.ts, src/shared/combat/groundRules.test.ts, src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/MultiplayerClient.test.ts, src/renderer/network/CombatBatcher.ts, src/renderer/network/CombatBatcher.test.ts, src/renderer/network/RemoteWeapons.integration.test.ts, src/renderer/weapons/RemoteOrdnance.ts, src/renderer/weapons/RemoteOrdnance.test.ts, src/renderer/entities/EntityManager.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - The landed results of 10-03, 10-04 and 10-05: the release snapshot of guided bombs, new weapon ids, rack inventory, and their three summaries
    - `src/shared/registry/ids.ts`: `WEAPON_IDS`
    - `src/renderer/weapons/BombBallistics.ts`: `bombAcceleration`
    - `src/renderer/weapons/BombSystem.ts`: release, mesh creation, impact effects, cluster handling
    - `src/renderer/combat/CombatEvents.ts`: RELEASE and IMPACT
    - `src/renderer/network/CombatBatcher.ts` and `src/renderer/network/RemoteGroundFire.ts` as the pattern for cosmetic objects
    - `src/shared/combat/groundRules.ts`: `MAX_RAW_DAMAGE` and its catalog test
  </read_first>
  <reversibility rating="reversible">Cosmetic messages and one drawing class.</reversibility>
  <behavior>
    - Pilot A releases a Mk-82. Pilot B sees a bomb leave A's jet and fall along the same path, and the explosion appears at the impact point A reported, once.
    - B's copy reaches the ground before A's report arrives: the body vanishes and the explosion waits for the report. The report arrives first: the explosion is shown and the copy is removed.
    - No HIT, IMPACT or DESTROYED event and no damage come from B's copy.
    - A sends a weapon id that does not exist, a non-finite position or 33 releases: the message is refused whole.
  </behavior>
  <action>First compare the landed Phase 10 code with this plan: the names of new weapons, where a guided bomb stores its aim point, and how a rack counts its stores. Use the landed names. If a guided bomb, the Maverick path or the rack inventory is missing, stop and report the missing Phase 10 plan by number. Do not build a substitute. Then make sure WEAPON_IDS holds every store that can be released, with a test against the catalogs, and rerun the MAX_RAW_DAMAGE catalog test, raising a limit only where a new weapon really does more.
    Extend CombatBatch with releases and impacts. A release holds weapon id, position, velocity and, for a guided weapon, its aim point. An impact holds weapon id and position. Limits: 32 releases and 32 impacts, positions finite and within 500 km of the origin. The batcher fills them from RELEASE and IMPACT events of the local pilot for bombs and carries the overflow to the next batch in order. The server checks them, stamps the sender's id and relays them to every other player as combat-effects. The victim and simulator routing of hits stays as it is.
    RemoteOrdnance is a render-side class with update, addReleases, addImpacts, clear and dispose. It steps bombs with bombAcceleration from the time the message arrives, toward the aim point for guided ones with the same limits as the real weapon, and keeps at most 128 bodies, each for at most 60 seconds. It pairs an impact with the oldest body of the same shooter and weapon. It uses the existing explosion effects and has no access to the event bus or to entities. Clear it for a pilot who leaves or goes to the lobby, and completely on a new match.</action>
  <acceptance_criteria>
    - Passing title "another player's bomb falls and bursts where it hit"
    - Passing title "a drawn bomb never damages or reports anything"
    - Passing title "an early or late impact report shows one explosion"
    - Passing title "accepts the largest effect list and refuses one more"
    - Passing title "every releasable store has a network id and a damage limit"
    - The summary lists the Phase 10 names that were found and any difference from this plan
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- RemoteWeapons RemoteOrdnance CombatBatcher validation groundRules GameServer MultiplayerClient --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for RemoteWeapons.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>A pilot can follow his wingman's bomb from the jet to the target.</done>
</task>

<task type="auto" tdd="true">
  <name>2. See rockets, smoke marks and gun fire from other jets</name>
  <files>src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/shared/network/serialization.ts, src/shared/network/serialization.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/MultiplayerClient.test.ts, src/renderer/network/CombatBatcher.ts, src/renderer/network/CombatBatcher.test.ts, src/renderer/network/RemoteWeapons.integration.test.ts, src/renderer/weapons/RemoteOrdnance.ts, src/renderer/weapons/RemoteOrdnance.test.ts, src/renderer/entities/NetworkAircraft.ts, src/renderer/entities/EntityManager.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/weapons/RocketSystem.ts`: `fire`, `WP_MARK_SEC`, the smoke of a white phosphorus impact
    - `src/renderer/weapons/RocketBallistics.ts`: `stepRocket`
    - `src/renderer/weapons/GunSystem.ts`: firing, tracers, muzzle position
    - `src/shared/network/MultiplayerTypes.ts`: `NetPlayerState`
    - `src/shared/network/serialization.ts`: `quantizePlayerState`
    - `src/renderer/network/MultiplayerClient.ts`: `cloneNetPlayerState`
    - `src/renderer/network/RemoteGroundFire.ts`: cosmetic tracers from 13-09
    - GUN events for bursts if 11-02 has landed, which must not be sent as releases
  </read_first>
  <reversibility rating="reversible">One optional state field and more cosmetic effects.</reversibility>
  <behavior>
    - A ripple of 14 rockets arrives as 14 bodies in order, and each bursts at its reported point.
    - A white phosphorus rocket leaves smoke for 60 seconds on both machines. A player who sees its impact 0.2 s later has it end 0.2 s later at most.
    - While A holds the trigger, B sees tracers leave A's gun along his nose at the right rate, and hears near misses from them. They stop within 0.2 s after A lets go.
    - The firing flag survives clone, rounding and checking. A state without it is valid and means not firing.
    - A's 100 rounds a second add no message.
  </behavior>
  <action>Add an optional boolean firing to NetPlayerState and handle it in all four places: the interface, cloneNetPlayerState, quantizePlayerState and isValidPlayerState. Set it from the gun actually firing, not from the trigger, so an empty gun or master arm off shows nothing. NetworkAircraft exposes it, and RemoteOrdnance makes tracers from the remote jet's interpolated position and attitude with its own gun data, limited to 512 rounds in the air, with near-miss reports for the local pilot and no hit test. Send rocket releases and impacts through the batch like bombs. White phosphorus impacts create the same smoke that RocketSystem makes, through one shared helper so both paths keep the same duration. This smoke is an effect and not a JTAC mark. Do not send releases for gun rounds or for missiles, which already travel in the flight state.</action>
  <acceptance_criteria>
    - Passing title "a rocket ripple arrives in order and bursts where it hit"
    - Passing title "white phosphorus smoke stands for the same time on every machine"
    - Passing title "gun tracers follow the firing flag of the other jet"
    - Passing title "the firing flag survives clone, rounding and validation"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- RemoteWeapons RemoteOrdnance CombatBatcher serialization validation MultiplayerClient a10Weapons HitRate --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for RemoteOrdnance.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>An A-10's gun run looks like one from every cockpit.</done>
</task>

<task type="auto" tdd="true">
  <name>3. Show Mavericks and racks, and keep each laser with its own pilot</name>
  <files>src/renderer/network/RemoteWeapons.integration.test.ts, src/renderer/weapons/RemoteOrdnance.test.ts, src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/renderer/data/weapons/netStores.ts, src/renderer/data/weapons/netStores.test.ts, src/renderer/entities/NetworkAircraft.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/FlightSession.ts`: the missiles list in `syncMultiplayer`
    - `src/renderer/weapons/RemoteMissileVisual.ts` and `src/renderer/weapons/MissileModels.ts`: which weapon ids have a model
    - `src/renderer/data/weapons/netStores.ts`, and `src/renderer/data/weapons/racks.ts` from 10-05
    - `src/renderer/battlefield/Marks.ts` from 10-02 and the laser lifecycle test `src/renderer/weapons/laserGuidance.test.ts` from 10-03
    - `src/shared/network/validation.ts`: `isNetStoreList`, `MAX_NET_STORES`
  </read_first>
  <reversibility rating="reversible">Drawing data and tests around an existing rule.</reversibility>
  <behavior>
    - A Maverick launched at a truck is drawn on the other machine from launch to impact with its own model, and the truck's loss comes only from the server.
    - Two pilots lase two different trucks with the same code. Each pilot's bomb follows his own spot.
    - A rack with three bombs shows three. After one release it shows two, on both machines.
    - An old-style store entry without a count means one full station. A count of 0, a negative count or one above the rack's capacity is refused.
  </behavior>
  <action>Confirm with a test that player Mavericks already travel in the missiles list of the flight state, which is research assumption A1, and add the missing model or id if one of the Phase 10 variants is not drawn. Extend the store tuple with a rack count, reading how 10-05 stores it. If 10-05 already sends the count, keep its format and only add the checks. Update the interface, the clone, the rounding and the validation together. State the laser rule in a comment at the place where guided weapons read their spot: a weapon may use the spot of its own pilot, or the JTAC's spot that 13-13 shares, and never one from another player. Add no message for player laser spots. Test the rule with two sessions' mark states side by side.</action>
  <acceptance_criteria>
    - Passing title "a Maverick is drawn on the other machine from launch to impact"
    - Passing title "each bomb follows its own pilot's laser"
    - Passing title "rack counts are drawn on the other jet and go down one by one"
    - Passing title "refuses a rack count outside the rack's capacity"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- RemoteWeapons RemoteOrdnance netStores validation laserGuidance racks NetworkAircraft A10Lobby --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for netStores.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>Every weapon the A-10C carries is visible to the whole team and obeys only its own pilot.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Shooter's game → every other game | Positions, weapon ids and counts become meshes, smoke and sound. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-27 | Denial of service | RemoteOrdnance | medium | mitigate | 32 releases and 32 impacts per message, 128 bodies, 512 rounds, 60 s of life and the batch rate limit from 13-03. |
| T-13-28 | Tampering | combat-effects content | medium | mitigate | Known weapon ids and finite, bounded positions only. Effects have no path to damage, score, marks or the event bus. |
| T-13-29 | Spoofing | Sender of an effect | low | mitigate | The server stamps the sender id from the connection. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npx vitest run src/server src/renderer/network src/shared src/renderer/weapons`, `npm run typecheck` and `npm run build:server`.
</verification>

<success_criteria>
Each weapon family is visible to all players from release to impact, costs no extra damage and no lost messages, and answers only to its own pilot's laser.
</success_criteria>

## Artifacts this phase produces

- `src/renderer/weapons/RemoteOrdnance.ts` (new file): `RemoteOrdnance`
- `src/shared/network/MultiplayerTypes.ts`: `releases` and `impacts` in `CombatBatch`, message `combat-effects`, `NetPlayerState.firing`, rack count in `NetStore`
- `src/shared/network/validation.ts`: `MAX_BATCH_RELEASES`, `MAX_BATCH_IMPACTS`
- `src/renderer/weapons/RemoteOrdnance.test.ts`, `src/renderer/data/weapons/netStores.test.ts`, `src/renderer/network/RemoteWeapons.integration.test.ts` (new files)

<output>
Create `.planning/phases/13-multiplayer-integration/13-10-SUMMARY.md` when done, with the Phase 10 reconciliation notes.
</output>
