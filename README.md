# VirtualBike

**English** · [简体中文](README.zh-CN.md)

Ride your own routes in 3D, right in the browser. Connect a Wahoo KICKR or another Bluetooth FTMS trainer, or try the simulator without a trainer.

![Lake Aurora with route distance, ascent and the Start ride button](docs/lake-aurora-group.jpg)

![Chase camera on Lake Washington Loop in light rain](docs/lake-washington-rain.jpg)

## Quick start

Use Node.js 22.18+ and a browser with WebGL 2 and hardware acceleration.

```sh
git clone https://github.com/yzh119/virtualbike.git
cd virtualbike
npm ci
npm run dev
```

Open [VirtualBike](http://127.0.0.1:5173/) and select **Start ride**. Press **Space** to pause or resume. The app follows your system language by default. Override it in **Settings → Language**.

- [Connect a trainer](docs/wiki/Trainers.md)
- [Generate scenery from Strava, Ride with GPS or GPX, or load a Hugging Face world](docs/wiki/Routes.md)
- [Ride with a pacer or race a past activity](docs/wiki/Riding.md#ride-with-others)
- [Save photos, download FIT or upload to Strava](docs/wiki/Activities.md)

[Wiki](docs/wiki/Home.md) · [Build a world](docs/world-format.md) · [Code license](LICENSE) · [Art license](LICENSE-ART) · [Credits](docs/credits.md)
