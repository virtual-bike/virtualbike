# VirtualBike for iPhone and iPad

[简体中文](README.zh-CN.md)

This preview shares the ride controls, routes, training, history and FIT recording with the web app. WKWebView loads local files on `127.0.0.1:5188`. CoreBluetooth handles FTMS trainers, cycling power, heart rate and Click controls. Allow Bluetooth access, then pair each device from the ride screen. Switching apps pauses the ride. Returning from the background may require reconnecting sensors.

Import GPX files from Files and use the share sheet for FIT files and photos. Use a shared HTTPS server for races and system Screen Mirroring for TV. The app has no local race server, desktop OAuth helpers or HealthKit sync.

## Build on macOS

Use Node 24, Xcode, XcodeGen and an iOS 17.4 or newer deployment target. Run from the repository root.

```sh
npm ci
npm run ios:build -- --check
open .local/ios/VirtualBike.xcodeproj
```

Select your development team and bundle identifier in Xcode or set `VB_IOS_TEAM` and `VB_IOS_ID` before generation. Choose a device and Run. Edit sources under `ios/` and regenerate after web or resource changes. The default build uses WebGL and can run in Simulator. It includes the available Lake Washington, Lake Washington Loop and Hurricane Ridge worlds in `.local/worlds`.

## ThreeRT on a device

Install Rust 1.100.0 and its `aarch64-apple-ios` target. With a physical arm64 device, use the following commands before opening the same project.

```sh
npm run ios:setup-metal
npm run ios:metal
```

This build starts ThreeRT behind the web controls and retains WebGL for fallback. Toggle the renderer in **More → ThreeRT**. The extra runtime and scenery increase the bundle size.

## Verification

On Linux, the build scripts stage assets and the XcodeGen specification only. After staging, use `npx playwright install webkit` and `npm run ios:check` to exercise the interface with simulated native messages. The test covers sensor decoding, ERG, interruption, FIT sharing and history. It does not run CoreBluetooth, Metal or UIKit. Verify permissions, background recovery, resistance release, rendering and signing on an iPhone or iPad before distribution.
