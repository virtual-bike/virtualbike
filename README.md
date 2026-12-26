# VirtualBike

**English** · [简体中文](README.zh-CN.md)

Ride in 3D in your browser. **Ride solo** on your own routes or **race online with 2–10 riders**. Connect a Wahoo KICKR or another Bluetooth FTMS trainer, or try either mode with simulated power.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template/5SKtpA)

**Hosts** deploy once, open the new site and select **More → Race friends → Create room**. **Friends** just open the invite link. [Setup and costs](docs/wiki/Racing.md#deploy-on-railway) · [Self-hosting](docs/wiki/Racing.md#run-a-shared-server)

![Lake Aurora with route distance, ascent and the Start ride button](docs/lake-aurora-group.jpg)

![Chase camera on Lake Washington Loop in light rain](docs/lake-washington-rain.jpg)

## Quick start

To run locally, use Node.js 22.18+ and a browser with WebGL 2 and hardware acceleration.

```sh
git clone https://github.com/virtual-bike/virtualbike.git
cd virtualbike
npm ci
npm run dev
```

Open [VirtualBike](http://127.0.0.1:5173/) and select **Start ride** for solo riding or **More → Race friends** to [join a room](docs/wiki/Racing.md#join-a-friend).

## Guides

- [Connect a trainer](docs/wiki/Trainers.md)
- [Generate scenery from Strava, Ride with GPS or GPX, or load a Hugging Face world](docs/wiki/Routes.md)
- [Ride with a pacer or race a past activity](docs/wiki/Riding.md#ride-with-others)
- [Save photos, download FIT or upload to Strava](docs/wiki/Activities.md)

[Wiki](docs/wiki/Home.md) · [Build a world](docs/world-format.md) · [Code license](LICENSE) · [Art license](LICENSE-ART) · [Credits](docs/credits.md)
