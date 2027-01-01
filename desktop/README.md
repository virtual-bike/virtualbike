# VirtualBike Desktop

[简体中文](README.zh-CN.md)

The Linux and macOS app uses the same ride screen, local API, race server and production web build as VirtualBike. It runs inside Electron. Route imports, sensor pairing, workouts, ride partners, race rooms, photos, history, FIT export, TV and language settings follow the web controls. The local service listens on `127.0.0.1:5187`. If another program occupies that port, the app stops to protect the profile's storage origin.

## Run a package

- **Linux** — Extract the tarball and run `./VirtualBike` inside the extracted folder. Keep the folder intact. Press Alt to access the application menu.
- **macOS** — Choose arm64 for Apple Silicon or x64 for Intel. Extract the ZIP and move VirtualBike.app to Applications. Local builds use ad hoc signing and have no Developer ID signature or notarization. macOS may block a downloaded copy. You can also build from source on the Mac.

The app has its own storage. History and settings persist across launches. Use FIT export and import to move activities between the web and desktop profiles. The VirtualBike menu opens the data and worlds folders. The app reads `.env.local` from its data folder or your home directory for [route and Strava credentials](../docs/wiki/Routes.md). Strava authorization opens in the system browser. Leave the app running during authorization. To race on different computers, select the same shared HTTPS server.

Use **Connect trainer** or the heart-rate button and select the intended device. Grant Bluetooth access when prompted. On Linux the [optional Python bridge](../docs/wiki/Trainers.md) uses `.venv/bin/python` under the desktop data folder. Install the dependencies from `server/requirements.txt` in that environment. macOS AirPlay needs permission to discover and control displays.

## ThreeRT in the ride window

![Lakeside bend on Lake Aurora in the Linux desktop app with the ThreeRT Hybrid RT badge showing 1440p](../docs/desktop-threert.jpg)

Local builds start ThreeRT automatically. WebGL covers startup until the first native frame arrives. The map badge shows `ThreeRT · Hybrid RT` when hardware ray tracing is active and `ThreeRT · Raster` when ThreeRT uses rasterization. The app falls back to WebGL on a renderer failure. Use **More → ThreeRT** or Ctrl/Cmd + Shift + R to switch during a ride. Launch with `npm run desktop -- --webgl` to skip automatic startup. Fully quit an older running version before launching a new build.

In **Settings → ThreeRT resolution**, choose 1280 × 720, 1920 × 1080 (default), 2560 × 1440 or 3840 × 2160. **Save settings** keeps the choice across launches. Opening settings pauses the ride. Changing resolution restarts only the renderer. The map badge reports the actual ThreeRT render size once the first new frame arrives. The window fits that image to the display density and aspect ratio. Adaptive resolution in **Graphics** applies only to the WebGL scene.

A local Unix socket carries the pixels to the desktop window. WebGL composites the image and filters. Each 4K frame transfers four times as much data as 1080p. Choose a lower resolution if motion is uneven. One ride owns the map, HUD, sensors and recording. Native light, materials, weather and camera framing differ from the web scene. Unmatched GPX routes use simplified scenery. Alternate photo angles use the web scene.

## Build and check

Use Node 24 and npm from the repository root.

```sh
npm ci
npm run desktop:setup
npm run native:setup
npm run desktop:package
npm run desktop
npm run desktop:check
```

Install the [native build prerequisites](../native/README.md) on the target system. Packaging builds ThreeRT automatically. To omit the native runtime, skip `native:setup` and use `VB_WEBGL=1 npm run desktop:package`. Use `VB_REQUIRE_RT=1 npm run desktop:check` to require hardware ray tracing in the ride window.

The builder includes available `lake-washington`, `lake-washington-loop` and `hurricane-ridge` worlds from `.local/worlds`. The latter two appear as offline rides on the first route screen. Installed worlds take priority over bundled copies. Other local maps and credentials stay out of the archive.

Archives go to `.local/VirtualBike-Desktop-*`. To cross-package the WebGL app from Linux, install bsdtar and run `npm run desktop:package -- darwin arm64` or `npm run desktop:package -- darwin x64`. The desktop check runs the current platform's packaged executable with a temporary profile and requires a graphical session. It simulates Bluetooth discovery. On an Apple M5, run `VB_REQUIRE_RT=1 VB_TEST_RESOLUTIONS=1 npm run desktop:check` to check Metal ray tracing at all four resolutions, ride state and WebGL switching. Real trainer control, AirPlay and live Strava authorization require separate device checks.
