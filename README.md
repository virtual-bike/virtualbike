# VirtualBike

**English** · [简体中文](README.zh-CN.md)

**Load your favourite route from [Ride with GPS or Strava](docs/wiki/Routes.md#sources) for a 3D ride in your browser.**

- **[Train solo](docs/wiki/Riding.md)** on familiar roads. Practise a climb, follow a pacer or race your previous ride.
- **[Race friends online](docs/wiki/Racing.md)** with 2–10 riders. Pick a race course, share an invite link and see live standings.

Connect a Wahoo KICKR or another Bluetooth FTMS trainer, or try either mode with simulated power. Add [power pedals](docs/wiki/Trainers.md#power-meters), hold a target in [ERG mode](docs/wiki/Trainers.md#erg-mode) or [shift with a Zwift Click v2](docs/wiki/Trainers.md#virtual-gears-and-zwift-click-v2).

**Lake Aurora · ThreeRT in the browser (WebGPU)**

![Riding Lake Aurora with the ThreeRT raster badge on the map](docs/browser-threert.jpg)

Use HTTPS or localhost with WebGPU and hardware acceleration enabled. ThreeRT uses rasterization in the browser and can use hybrid ray tracing on compatible native devices. Ride sessions no longer fall back to WebGL.

## Train solo

Install [Node.js 22.18+](https://nodejs.org/), then run this command to open VirtualBike in your browser.

```sh
npx virtualbike
```

Select **Start ride** to try Lake Aurora. To ride your own route, [connect Ride with GPS or Strava locally](docs/wiki/Connections.md), then select **Change route → Import route** and paste the route link. You can also open a GPX file.

Under **Settings → Frame color**, choose one of eight presets or save a custom color. The rider rocks the bike during hard efforts and tucks on fast descents. Set your FTP to tailor the standing effort to you. These animations leave ride physics unchanged.

Under **Change route → Ride now**, try [Harbor Coast or Hurricane Ridge](docs/wiki/Routes.md#try-the-new-landscapes). Harbor Coast works offline. Hurricane Ridge streams a 30.87 km climb through three tunnels to the Olympic Mountains. On a Mac, press **T** to [cast to a TV](docs/wiki/Display.md#cast-directly-to-tv).

## Race friends online

Got an invite? Open the link and select **Join race**.

**Hosting?** Deploy once, open your site and select **More → Race friends → Create room**. Send the invite link to your friends.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template/5SKtpA)

[Setup and costs](docs/wiki/Racing.md#deploy-on-railway) · [Self-hosting](docs/wiki/Racing.md#run-a-shared-server)

## Run from source

To try local changes, use [Node.js 22.18+](https://nodejs.org/) and a browser with WebGPU and hardware acceleration enabled.

```sh
git clone https://github.com/virtual-bike/virtualbike.git
cd virtualbike
npm ci
npm run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). On subsequent runs, start the server with `npm run dev` from the project root. See the [development guide](docs/wiki/Development.md) for tests and builds.

The [Linux and macOS desktop app](desktop/README.md) shares the web ride screen, trainer connections, workouts, races and ride history. Both use ThreeRT in the main window.

The [iPhone and iPad preview](ios/README.md) includes a CoreBluetooth bridge and ThreeRT on Metal.

Try the [Linux and macOS native client with ThreeRT](native/README.md) for offline riding with hardware ray tracing and simulated power.

## Guides

- [Connect a trainer](docs/wiki/Trainers.md)
- [Generate 3D scenery or load a map from Hugging Face](docs/wiki/Routes.md)
- [Ride with a pacer or race a past activity](docs/wiki/Riding.md#ride-with-others)
- [Save photos, download FIT or upload to Strava](docs/wiki/Activities.md)

[Wiki](docs/wiki/Home.md) · [Build a world](docs/world-format.md) · [RideSplat format](docs/ridesplat.md) · [Code license](LICENSE) · [Art license](LICENSE-ART) · [Credits](docs/credits.md)
