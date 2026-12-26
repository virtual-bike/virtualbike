# VirtualBike

**English** · [简体中文](README.zh-CN.md)

Ride in 3D in your browser. **Ride solo** on your own routes or **race online with 2–4 riders**. Connect a Wahoo KICKR or another Bluetooth FTMS trainer, or try either mode with simulated power.

![Lake Aurora with route distance, ascent and the Start ride button](docs/lake-aurora-group.jpg)

![Chase camera on Lake Washington Loop in light rain](docs/lake-washington-rain.jpg)

## Quick start

Got a [multiplayer invitation](docs/wiki/Racing.md)? Open the link in your browser to join.

To run locally, use Node.js 22.18+ and a browser with WebGL 2 and hardware acceleration.

```sh
git clone https://github.com/virtual-bike/virtualbike.git
cd virtualbike
npm ci
npm run dev
```

Open [VirtualBike](http://127.0.0.1:5173/) and choose how to ride.

- **Solo** — Select **Start ride**. Press **Space** to pause or resume.
- **Multiplayer** — Select **More → Race friends**, enter the [race server address](docs/wiki/Racing.md#run-a-shared-server), then create a room or enter a code.

## Guides

- [Connect a trainer](docs/wiki/Trainers.md)
- [Generate scenery from Strava, Ride with GPS or GPX, or load a Hugging Face world](docs/wiki/Routes.md)
- [Ride with a pacer or race a past activity](docs/wiki/Riding.md#ride-with-others)
- [Save photos, download FIT or upload to Strava](docs/wiki/Activities.md)

[Wiki](docs/wiki/Home.md) · [Build a world](docs/world-format.md) · [Code license](LICENSE) · [Art license](LICENSE-ART) · [Credits](docs/credits.md)
