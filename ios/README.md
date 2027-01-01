# VirtualBike for iPhone and iPad

[简体中文](README.zh-CN.md)

This preview shares the ride controls, routes, training, history and FIT recording with the web app. WKWebView loads local files on `127.0.0.1:5188`. CoreBluetooth handles FTMS trainers, cycling power, heart rate and Click controls. Allow Bluetooth access, then pair each device from the ride screen. Switching apps pauses the ride. Returning from the background may require reconnecting sensors.

Import GPX files from Files and use the share sheet for FIT files and photos. Use a shared HTTPS server for races and system Screen Mirroring for TV. The app has no local race server, desktop OAuth helpers or HealthKit sync.

## Build on macOS

Use Node 24, Xcode, XcodeGen and an iOS 17.4 or newer deployment target. Run from the repository root.

Complete Xcode first launch, install the desired iOS runtime and install rustup. Device and Apple Silicon simulator builds use separate static libraries. Choose one build command for your destination.

```sh
npm ci
rustup toolchain install 1.100.0 --profile minimal --target aarch64-apple-ios,aarch64-apple-ios-sim,wasm32-unknown-unknown
npm run ios:setup-metal
npm run ios:build -- --check             # iPhone / iPad
npm run ios:build -- --simulator --check # Apple Silicon Simulator
open .local/ios/VirtualBike.xcodeproj
```

The last build determines the destination. Configure device signing in Xcode or set `VB_IOS_TEAM` and `VB_IOS_ID` before generation. Edit sources under `ios/` and regenerate after web or resource changes.

## ThreeRT and checks

ThreeRT renders through Metal at 540p. The map reports Hybrid RT or Raster. Use **More → Retry ThreeRT** after a failure. Run **Product → Test** in Xcode for the ride test. Simulator Metal support varies. Without a Metal device the test checks the error state and ride controls only. Check ray tracing, signing, camera capture, Bluetooth permissions, background recovery and resistance release on compatible physical hardware.

Run `npm run ios:build -- --assets-only`, `npx playwright install webkit` and `npm run ios:check` to exercise sensor decoding, ERG, interruption, renderer modes, restart, FIT sharing and history with simulated native messages. This check does not run UIKit, Metal or CoreBluetooth. Linux stages resources and project settings only.
