# Multiplayer racing

[Wiki](Home.md) · [Solo rides](Riding.md) · [简体中文](Racing.zh-CN.md)

**Race with 2–4 riders** on the same 3D course. Everyone connects to one race server. Friends on different networks can play together.

![Three riders on Lake Aurora with live positions and gaps above the road](../multiplayer.jpg)

## Join a friend

- **Got a link?** Open it, enter a nickname and select **Join race**. The invitation fills in the room code. You can play in your browser without installing the server.
- **Got a code?** Open the host's VirtualBike site. Choose **More → Race friends**, enter your nickname and the six-character code, then select **Join race**.
- **Using a trainer?** Set your weight in **Settings** and [pair your trainer](Trainers.md) before joining. If the invitation is already open, close the dialog, pair, then reopen the link. Simulator riders can join the same room.

## Host a race

1. Open a [shared server](#run-a-shared-server) and choose **More → Race friends**. Enter your nickname and select **Create room**.
2. Choose a course, then select **Copy invite link** and send it to your friends. If you share the code instead, include the server address.
3. Everyone selects **Ready** once the course loads. The host selects **Start race** to begin a five-second countdown.

**Only the host can pick the course and start the race.** Changing courses resets everyone's ready status. The course locks when the countdown starts.

| Course | Distance |
| --- | --- |
| Lake Aurora sprint | 250 m |
| Lake Aurora climb | 2 km |
| Lake Aurora full route | 12.8 km |
| Lake Washington Loop | 77.8 km |

Lake Washington requires the server and each browser to reach the public Hugging Face map. For a custom GPX, Strava or Ride with GPS route, use [solo mode](Routes.md).

## During the race

- **Standings** show your position and power. A gap of `+2 m` means the other rider is two metres ahead. Jersey colors match the dots on the map.
- **Pausing** stops your bike while everyone else keeps racing. Keep your tab visible. The clock keeps running when you switch tabs.
- **Finishing** saves your place and time with your [activity](Activities.md) in this browser. Open **History** to see the result again.

If someone leaves during the countdown, everyone returns to the lobby. If the host leaves before the start, the next rider becomes host. Disconnecting during a race counts as a withdrawal. Riders cannot rejoin after the start.

## Run a shared server

From the repository root with Node.js 22.18+ installed, run

```sh
npm ci
npm run server
```

This builds the game and starts a single process at [127.0.0.1:8787](http://127.0.0.1:8787/). Use `npm start` to restart after the first build. Override `HOST` or `PORT` if needed. A loopback invitation works only on the same computer.

For remote play, point a domain at your server and serve the entire site over HTTPS. Keep the Node process on loopback. Forward the original Host header and WebSocket upgrades for `/race`. For example, with Caddy on the same host, replace the example domain in this Caddyfile.

```caddyfile
ride.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

Open `https://ride.example.org` to create rooms. The page and API use that domain by default. For a separately hosted web client, set `RACE_ORIGINS` on the server to the comma-separated list of permitted client origins, including the scheme. Set `VITE_RACE_SERVER` when building the client or enter the server address under **Race server**. Invites open the shared server's web app.

**Keep personal integrations local.** The shared process serves the built game and the race API only. For the Linux Bluetooth bridge, Strava or Ride with GPS, run `npm run dev` on your own computer. In **More → Race friends → Race server**, enter the shared HTTPS address and use the room code. Leave the local API on loopback.

## API and limits

The browser connects to `/race` over WebSocket. Each message is one JSON object. See [room implementation](../../server/races.mjs) and [course and snapshot types](../../src/race-course.ts).

| Client message | Fields |
| --- | --- |
| `create` | `name`, `kg`, `trainer`, `course` (sprint, climb, lake or washington) |
| `join` | `name`, `kg`, `trainer`, `code` |
| `course` | Host only, `course` before countdown |
| `ready` | `ready` boolean and current course `revision` |
| `start` | Host only, once all riders are ready |
| `power` | `watts`, `rpm`, `paused` every 200 ms from countdown |

Use the message name as the `type` field. The server replies with a `slot`, then a `state` on lobby changes and every 100 ms during racing, or an `error`. It computes distance from power, weight and road grade. It stops a rider after two seconds without data. Heart rate, photos and account credentials stay on the rider's device during the race.

Use this for friendly competition. Anyone who can reach the service can create a room. Anyone with a code can join before countdown. Rider identity, input mode and watts are self-reported. Rooms live in memory in one process and disappear on restart. The limits are 64 rooms, 256 sockets, 30 minutes in the lobby and 12 hours per race.
