# Dedicated session server

The multiplayer relay is a standalone module (`src/server/GameServer.ts`) with a
head-less entry point (`src/server/standalone.ts`), so a session does not need
one player running the full game as host. Point it at an always-on box — a VPS,
or a Raspberry Pi with one forwarded port per session — and everyone, you
included, joins as a client.

The in-app **HOST** button in the multiplayer lobby runs the exact same code,
inside the Electron main process.

## Concurrent sessions: one process per session

**A session is a process. Several sessions are several processes, each on its
own port.** There is no room or lobby concept inside the server; a client picks
a session by typing its port.

This is why the port field in the lobby is editable and remembered, and why
saved addresses exist — `192.168.1.50:45454` and `192.168.1.50:45455` are two
independent sessions on one Pi. Give each one a `--name` and the lobby's `TEST`
and `REFRESH` buttons will tell them apart at a glance.

The cost is one forwarded TCP port per session (and one TLS route each, if you
want `wss://`). The benefit is that the server needs no routing, and a crash in
one session cannot touch another.

## What the server does

It relays and validates messages and keeps the match. It simulates nothing: no
flight, no weapons, no AI.

It holds:

- the match: phase, rules, scores, team points, the score and time limits
- each ground unit's health and remaining ammunition, so that wrecks and empty
  magazines stay when the player running the battlefield changes
- in a close air support (CAS) match, the team's task, mark, passes and lost jets
  (see [Close air support missions](#close-air-support-missions))
- who is the room host and who runs the battlefield (see
  [AI in a session](#ai-in-a-session))

It passes on:

- `join`, `state` and `profile-update`, between all players
- `combat-batch`, a player's hits. Hits on aircraft go on as `combat-hits` to
  the one game that owns the target. Hits on ground units go into the server's
  own tally of their health, and everyone gets the result as `ground-delta`
- `ai-state`, `ai-death`, `ground-manifest` and `ground-fire`, only from the
  player who runs the battlefield
- `weapon-fx`, each player's bombs and rockets as they leave the jet and burst.
  These are pictures only: the damage comes in `combat-batch`
- in a CAS match, `cas-report`, a pilot's damage report, to which the server
  adds the targets that remain, and `cas-check-fire`, a near miss on friendlies,
  without the name of the pilot

It also:

- assigns `peer_N` ids and tracks profiles and last-known state
- validates every inbound message (`src/shared/network/validation.ts`) and drops
  malformed, out-of-range or implausible ones
- answers `query` with a `server-info` summary, without taking a player slot
- refuses a join with a reason (`full`, `bad-password`, `version`, `build`)
  instead of dropping the socket silently
- compresses with `permessage-deflate`
- terminates sockets that stop answering its heartbeat
- limits each player's inbound messages, caps the players (`maxPeers`) and
  closes sockets that connect and never join

State is in-memory only; restarting the server drops the session.

## Versions

Run the server and every game from the same version and build.

- **A server from an earlier version must be updated.** It refuses new games,
  and a new server refuses old games. Both say `version`.
- This is protocol version 3. It covers the weapon and CAS messages as well.
- All players need the same build. The first to join sets it and a different
  one is refused with `build`.

## Running it

```bash
npm run build:server        # tsc -> dist-server/
node dist-server/server/standalone.js --port 45454 --max-peers 12 --name "Alpha"
```

Options (flag or environment variable):

| Flag            | Env                 | Default            | Meaning                                  |
|-----------------|---------------------|--------------------|------------------------------------------|
| `--port`        | `FSIM_PORT`         | `45454`            | TCP port to listen on                    |
| `--host`        | `FSIM_HOST`         | `0.0.0.0`          | bind address                             |
| `--max-peers`   | `FSIM_MAX_PEERS`    | `16`               | hard cap on joined players               |
| `--name`        | `FSIM_NAME`         | `FSim session :<port>` | shown to anyone who probes the address |
| `--description` | `FSIM_DESCRIPTION`  | none               | second line in the probe readout          |
| `--password`    | `FSIM_PASSWORD`     | none               | required to join, when set               |

`npm run server` builds and starts in one step.

> **Set the password through the environment, not the flag.** A password on the
> command line is visible to every user on the box via `ps`. The systemd unit
> below reads it from a root-only file.

The default port matches `DEFAULT_SESSION_PORT` in
`src/shared/network/MultiplayerTypes.ts`, which is also what the lobby starts
with — so a player who changes nothing and a server started with no flags will
find each other.

Only `dist-server/`, `node_modules/ws`, and Node ≥ 18 are needed on the target
machine.

## Raspberry Pi setup

A Pi 3 or newer handles a dozen peers comfortably: the relay is I/O bound, not
CPU bound, because it runs no simulation. The practical ceiling across several
concurrent sessions is bandwidth, so pick the number of instances deliberately
rather than starting twenty.

1. Install Node 18+ (`sudo apt install nodejs npm`, or nodesource for a current
   arm64 build).
2. Deploy with `scripts/deploy-pi.sh pi@raspberrypi.local` from a checkout, or
   copy `dist-server/` + `package.json` by hand and run `npm install --omit=dev`.
3. Install the **template** unit — one file, any number of sessions:

   ```ini
   # /etc/systemd/system/fsim-server@.service
   [Unit]
   Description=FSim session server on port %i
   After=network-online.target

   [Service]
   # %i is the port, taken from the instance name after the @.
   ExecStart=/usr/bin/node /home/pi/fsim/dist-server/server/standalone.js --port %i
   # Per-session name / password / cap. The dash means "carry on if absent".
   EnvironmentFile=-/etc/fsim/%i.env
   Restart=always
   RestartSec=3
   User=pi

   [Install]
   WantedBy=multi-user.target
   ```

4. Give each session its own environment file, readable only by root so the
   password does not leak to other users on the box:

   ```bash
   sudo mkdir -p /etc/fsim
   printf 'FSIM_NAME=Alpha\nFSIM_MAX_PEERS=12\nFSIM_PASSWORD=changeme\n' \
     | sudo tee /etc/fsim/45454.env > /dev/null
   printf 'FSIM_NAME=Bravo\nFSIM_MAX_PEERS=8\n' \
     | sudo tee /etc/fsim/45455.env > /dev/null
   sudo chmod 600 /etc/fsim/*.env
   ```

5. Start as many as you want:

   ```bash
   sudo systemctl enable --now fsim-server@45454 fsim-server@45455
   systemctl status 'fsim-server@*'
   journalctl -u 'fsim-server@*' -f       # live logs from every session
   ```

   Stopping one leaves the other running:
   `sudo systemctl stop fsim-server@45455`.

## Is it up?

From any machine with Node, ask the server what it is — the same `query` the
lobby's `TEST` button sends:

```bash
node -e "const W=require('ws'),s=new W('ws://raspberrypi.local:45454');\
s.on('open',()=>s.send(JSON.stringify({type:'query'})));\
s.on('message',m=>{console.log(m.toString());process.exit(0)});\
s.on('error',e=>{console.error(e.message);process.exit(1)});\
setTimeout(()=>{console.error('no answer');process.exit(1)},4000)"
```

A healthy session answers with a `server-info` frame carrying its name, player
count and whether it wants a password.

## Playing over the internet

The client accepts a bare IP, `host:port`, or a full `ws://` / `wss://` URL in
the lobby's join field (see `resolveSessionUrl` in
`src/renderer/network/MultiplayerClient.ts`).

- **Port forwarding**: forward one TCP port per session to the Pi's LAN address.
  Players connect to `your.public.ip:45454`. Use a dynamic-DNS name if your ISP
  rotates your address.
- **TLS (recommended for anything public)**: terminate `wss://` at a reverse
  proxy and forward plaintext to localhost. One route per session:

  ```
  alpha.fsim.example.com {
      reverse_proxy 127.0.0.1:45454
  }
  bravo.fsim.example.com {
      reverse_proxy 127.0.0.1:45455
  }
  ```

  Players then join with `wss://alpha.fsim.example.com`.
- **Access control is the password and nothing else.** Message validation, rate
  limiting and `--max-peers` blunt abuse but are not access control. A publicly
  routable port with no password is a public server. Damage to a player is
  decided by that player's own game, and damage to a ground unit by the server's
  tally of the hits players report. The server range-checks and team-checks hits
  but does not simulate, so a modified client can cheat, which is fine among
  friends and is not fine on an open port.

## AI in a session

AI aircraft and the ground units' air defences run in one player's game, not on
the server, and are copied to everyone else. A box hosting several sessions
could not simulate several worlds. A copied aircraft is treated like any other
player's: the same interpolation, team filtering, radar and HUD.

Two roles, often held by the same player:

- **Room host**: sets the rules, starts the match and calls the rematch. The
  first to join holds it; if he leaves, the longest-connected player takes it.
- **Battlefield owner**: runs the AI and the air defences. It is the room host if
  he is flying, else the flying player who has been connected longest. He keeps
  the role for as long as he flies.

**Handover.** When the battlefield owner's connection drops or he goes back to
the lobby, the next flying player takes over.

- Wrecks, unit health and remaining ammunition stay.
- In a live match, players see `Host left. Battlefield handed over.`, ground fire
  still in the air is removed and no unit fires for 5 seconds.
- The old owner's AI aircraft are removed. *Head-On BVR* and *CAP with Wingman*
  send their next wave after the usual pause. A co-op mission sends the bandits
  that were still to be beaten. An AI wingman does not come back.
- A player who returns does not take the battlefield back.
- A link that dies without closing keeps the role until the heartbeat removes
  it, up to about 30 seconds. Air defences and AI stand still until then.

**Joining late.** A new player receives the rules, the match state, the other
players with their scores, both roles, and the health of every ground unit that
has been damaged or destroyed. AI aircraft and ground fire arrive with the
battlefield owner's next updates.

**Damage.** Damage to a player is decided by that player's own game, and damage
to a ground unit by the server's tally. Damage to an AI aircraft is decided by
the battlefield owner. AI aircraft kills give personal credit and a kill-feed
line but no team score, so that a match cannot be won without meeting anyone.
*Head-On BVR* and *CAP with Wingman* are the exception: every aircraft lost, AI
or player, is a point for the other side, and the score or time limit decides
who wins.

## Co-op missions

Strike Package, Operation Long Reach, Iron Hand, Valley Shield, Sea Lane
Interdiction, Scramble: Base Defense, Barrier CAP and Scramble: Unknown Contact are flown by the whole
session together, from the first leg to a shared ending.

- **One side.** Everyone flies BLUE. The server moves a pilot who picks RED.
- **The server keeps the progress.** It counts ground units from its own tally
  and bandits from the battlefield owner's reports, crashes included. Pilots
  report only what their own game can see: takeoff, reaching a waypoint and
  landing. Every game then follows the server's leg.
- **Team size.** An air fight has its solo number of bandits for one or two
  pilots, and one more for each further pilot. The number is fixed when the leg
  begins. They come from the north of where the leg takes place, wherever the
  battlefield owner is.
- **Lost jets.** Respawns are unlimited. A pilot comes back near the leg the
  others are flying, and so does one who joins late.
- **The ending.** The last objective ends the mission for everyone. Where that is
  a landing, the others have 3 minutes to land once a pilot is down and the
  leg's other objectives are met.
- **Time limit.** 45 minutes, 15 for Strike Package. Running out of time is the
  only way to fail, and the host can change the limit in the lobby.

Nobody can launch before the host starts the match.

The server has its own list of these missions. Update the server and every game
to the same version; a server from before this feature runs them as an ordinary
match that has no legs.

## Close air support missions

Open Field, Timber Edge and Depot Ridge are flown by the whole session as one
team with one JTAC. As in the co-op missions, everyone flies BLUE, respawns are
unlimited and nobody can launch before the host starts the match.

- **The server keeps the progress**: the open task, the targets left and the
  JTAC's mark. There is one mark for the team. The first pilot to head in gets
  it, and a new one is given only once it has burnt out or was withdrawn.
- **The ending.** The server ends the match for everyone at once.
  - Success: all targets of the last task are destroyed. The match ends 15
    seconds later, so that the last report is heard.
  - Failure: a friendly unit is destroyed, also within those 15 seconds. The
    match ends 4 seconds later.
  - Failure: the time limit runs out before the last target falls. It is 45
    minutes, and the host can change it in the lobby.
- **One grade for the team.** The server counts the lost jets and collects every
  pilot's passes (`cas-passes`). After the end it sends them to everyone in
  `cas-result`, and each game works out the same grade. It waits up to 2 seconds
  for the last of them. The passes of a pilot who has left count too.
- **Mistakes stay private.** The server passes on no pilot's mistakes during the
  mission. `cas-result` lists them without names. When a friendly or a neutral
  unit is hit, only the pilot who hit it is told that it was him.
- **Handover and joining late.** The progress stays when the battlefield changes
  owner. A pilot who joins late, or gets a new jet, takes up the open task.

## Netcode notes (for tuning latency)

- Clients send state at 20 Hz; countermeasure payloads go out only on change
  plus a 2 Hz re-sync, and remote clients age flares and chaff locally between.
- Snapshots are quantised on the wire
  (`src/shared/network/serialization.ts`) and deflated by the transport.
- `NetworkAircraft` renders each peer in the past by a delay that **follows the
  measured arrival jitter of that peer** (`interpolationDelay.ts`), clamped to
  100–400 ms, with up to 400 ms of velocity extrapolation to cover loss. A fixed
  LAN-sized delay is what caused rubber-banding over the internet: the
  interpolator ran out of future and started guessing.
- Round-trip time is measured with an application-level `ping`/`pong` at 1 Hz,
  because a browser `WebSocket` cannot observe the protocol-level pong. It is
  shown bottom-left in flight as `LINK <n>ms`, turning amber past 120 ms and red
  past 250 ms or whenever snapshots stop arriving.
- A server that is stopped or restarted ends the session, and so does an in-game
  host who quits. The other players read `The host ended the session.` and get a
  debrief up to that point, marked incomplete and without a grade. A match that
  was already over keeps its result.
- A server that crashes or becomes unreachable, or an in-game host whose game
  crashes, ends the sortie with the reason on screen and returns to the lobby
  with the address still filled in. After an unexpected network drop during a
  live match, keep FSim open and rejoin the same address within 60 seconds. The
  running server reserves the pilot's ID, team and score; one that crashed has
  forgotten them. The recovery key stays in memory and is lost when you reload
  or close the game. Leaving deliberately, ending the match or restarting the
  server releases the seat. Other pilots see drop, recovery and expiry notices
  in the lobby and in flight.
