# VirtualBike

**English** · [简体中文](README.zh-CN.md)

**Load your favourite route from [Ride with GPS or Strava](docs/wiki/Routes.md#sources) for a 3D ride in your browser.**

- **[Train solo](docs/wiki/Riding.md)** on familiar roads. Practise a climb, follow a pacer or race your previous ride.
- **[Race friends online](docs/wiki/Racing.md)** with 2–10 riders. Pick a race course, share an invite link and see live standings.

Connect a Wahoo KICKR or another Bluetooth FTMS trainer, or try either mode with simulated power.

![Lake Aurora with route distance, ascent and the Start ride button](docs/lake-aurora-group.jpg)

![Chase camera on Lake Washington Loop in light rain](docs/lake-washington-rain.jpg)

## Train solo

Install [Node.js 22.18+](https://nodejs.org/), then run this command to open VirtualBike in your browser.

```sh
npx https://github.com/virtual-bike/virtualbike/releases/download/v0.2.1/virtualbike-0.2.1.tgz
```

Select **Start ride** to try Lake Aurora. To ride your own route, [connect Ride with GPS or Strava locally](docs/wiki/Connections.md), then select **Change route → Import route** and paste the route link. You can also open a GPX file.

## Race friends online

Got an invite? Open the link and select **Join race**.

**Hosting?** Deploy once, open your site and select **More → Race friends → Create room**. Send the invite link to your friends.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template/5SKtpA)

[Setup and costs](docs/wiki/Racing.md#deploy-on-railway) · [Self-hosting](docs/wiki/Racing.md#run-a-shared-server)

## Guides

- [Connect a trainer](docs/wiki/Trainers.md)
- [Generate 3D scenery or load a map from Hugging Face](docs/wiki/Routes.md)
- [Ride with a pacer or race a past activity](docs/wiki/Riding.md#ride-with-others)
- [Save photos, download FIT or upload to Strava](docs/wiki/Activities.md)

[Wiki](docs/wiki/Home.md) · [Build a world](docs/world-format.md) · [Code license](LICENSE) · [Art license](LICENSE-ART) · [Credits](docs/credits.md)
