# Multiplayer racing

[Wiki](Home.md) · [Solo rides](Riding.md) · [简体中文](Racing.zh-CN.md)

**Race with 2–10 riders** on the same 3D course. Everyone connects to one race server. Friends on different networks can play together.

![Three riders on Lake Aurora with live positions and gaps above the road](../multiplayer.jpg)

## Join a friend

- **Invite link** — Open it and select **Join race**. The room and a nickname are filled in. You can change the nickname before joining.
- **Room code** — Open the host's site, choose **More → Race friends → Join race** and enter the six-character code. You can also paste a full invite link here when using the local app.
- **Trainer** — Set your weight in **Settings**. Select [Connect trainer](Trainers.md) before joining or keep the simulator.

## Host a race

1. Open your [Railway site](#deploy-on-railway) or [self-hosted server](#run-a-shared-server). Select **More → Race friends**.
2. Choose the course and a **1 or 2 hour** room. Select **Create room** and share **Copy invite link**. The region follows the server you opened.
3. Guests select **Ready** when the course loads. The host selects **Start race** for a five-second countdown.

**Only the host can pick the course or start the race.** Changing the course resets guest readiness. The course locks at countdown. The room timer runs from creation, including time spent waiting. Check the closing time in the lobby, especially for longer routes.

| Course | Distance |
| --- | --- |
| Lake Aurora sprint | 250 m |
| Lake Aurora climb | 2 km |
| Lake Aurora full route | 12.8 km |
| Lake Washington Loop | 77.8 km |

Lake Washington requires the server and each browser to reach the public Hugging Face map. For a custom GPX, Strava or Ride with GPS route, use [solo mode](Routes.md).

## During the race

- **Standings** show the leader, your position and nearby rivals in up to four rows. A gap of `+2 m` means the other rider is two metres ahead. Jersey colors match the dots on the map.
- **Pausing** stops your bike while everyone else keeps racing. Keep your tab visible. The clock keeps running when you switch tabs.
- **Finishing** saves your place and time with your [activity](Activities.md) in this browser. Open **History** to see the result again.

If someone leaves during the countdown, everyone returns to the lobby. If the host leaves before the start, the next rider becomes host. Disconnecting during a race counts as a withdrawal. Riders cannot rejoin after the start.

## Deploy on Railway

1. [Fork VirtualBike](https://github.com/virtual-bike/virtualbike/fork) into your GitHub account.
2. Open [Railway → New Project](https://railway.com/new), choose **GitHub Repo**, select your fork and click **Deploy Now**. Use the repository root. No trainer or Strava credentials are needed.
3. In the service's **Settings → Networking**, select **Generate Domain**. Open the HTTPS address and [host a race](#host-a-race). Send friends the invitation from that site.

[Railway's GitHub guide](https://docs.railway.com/quick-start) covers repository access. The [template configuration](../../.railway/railway.ts) selects Railpack, runs `npm run build` and `npm start`, and checks `/healthz`. Keep a single replica because rooms live in memory. Restarting or redeploying clears them.

**Room expiry closes the race.** The Railway service remains deployed. [Serverless sleep](https://docs.railway.com/deployments/serverless) is enabled for inactivity. Check your Railway dashboard and remove the service if you only wanted one session.

## Run a shared server

For Docker on a VPS or NAS, build from the repository root.

```sh
docker build -f deploy/docker/Dockerfile -t virtualbike .
docker run --rm -p 127.0.0.1:8787:8787 virtualbike
```

Alternatively, from the repository root with Node.js 22.18+ installed, run

```sh
npm ci
npm run server
```

This builds the game and starts a single process at [127.0.0.1:8787](http://127.0.0.1:8787/). Use `npm start` to restart after the first build. Providing `PORT` binds the standalone server to `0.0.0.0` unless you specify `HOST`. A loopback invitation works only on the same computer.

For remote play, point a domain at your server and serve the entire site over HTTPS. Keep the Node process on loopback. Forward the original Host header and WebSocket upgrades for `/race`. For example, with Caddy on the same host, replace the example domain in this Caddyfile.

```caddyfile
ride.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

Open `https://ride.example.org` to create rooms. The page and API use that domain by default. For a separately hosted web client, set `RACE_ORIGINS` on the server to the comma-separated list of permitted client origins, including the scheme. Set `VITE_RACE_SERVER` when building the client or enter the server address under **Server & privacy**. Invites open the shared server's web app.

**Keep personal integrations local.** The shared process serves the built game and the race API only. For the Linux Bluetooth bridge, Strava or Ride with GPS, run `npm run dev` on your own computer. In **More → Race friends → Server & privacy**, enter the shared HTTPS address and use the room code. Leave the local API on loopback.

## API and limits

The server announces its exact [package version](../../package.json) on WebSocket connection to `/race`. The browser checks this before sending a profile. The server checks the same version on creation and join. On mismatch refresh the page, then update the older client or server. Check `/healthz` for the running version and room size.

Each message is one JSON object. See [room implementation](../../server/races.mjs) and [course and snapshot types](../../src/race-course.ts).

| Client message | Fields |
| --- | --- |
| `create` | `version`, `minutes` (60 or 120), `name`, `kg`, `trainer`, `course` (sprint, climb, lake or washington) |
| `join` | `version`, `name`, `kg`, `trainer`, `code` |
| `course` | Host only, `course` before countdown |
| `ready` | `ready` boolean and current course `revision` |
| `start` | Host only, current `revision` once all guests are ready |
| `power` | `watts`, `rpm`, `paused` every 200 ms from countdown |

Use the message name as the `type` field. The server replies with a `slot`, then a `state` on lobby changes and every 100 ms during racing, or an `error`. It computes distance from power, weight and road grade. It stops a rider after two seconds without data. Heart rate, photos and account credentials stay on the rider's device during the race.

Use this for friendly competition. Anyone who can reach the service can create a room. Anyone with a code can join before countdown. Rider identity, input mode and watts are self-reported. Rooms live in memory in one process and disappear on restart. The limits are 64 rooms, 256 sockets and 10 riders per room.
