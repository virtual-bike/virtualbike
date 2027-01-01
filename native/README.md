# VirtualBike for Linux and macOS · ThreeRT preview

For trainer support, workouts, races and history, use [VirtualBike Desktop](../desktop/README.md). This guide covers the standalone renderer.

[简体中文](README.zh-CN.md)

## Ride

Extract the archive and keep the directory intact. Run `./VirtualBike` from that directory or `.local/VirtualBike/VirtualBike` from the source checkout. The launcher opens a native 1280 × 720 window. Use `./VirtualBike --size 1920x1080` to change resolution or `./VirtualBike --mode raster` to skip ray tracing.

The x86-64 build needs a compatible Linux runtime, Vulkan graphics driver, desktop display, system fonts and JavaScriptCoreGTK 6.0. Check shared libraries with `ldd ./threert-hybrid`. There is no browser, Node.js or local server to run. This is a dynamically linked preview. The macOS arm64 build uses system JavaScriptCore and Metal. The GPU checks cover both hybrid and raster rendering on Apple M5.

| Keys | Action |
| --- | --- |
| ↑ / ↓ | Adjust simulated power by 20 W |
| Space / C | Pause or resume / change camera |
| ← / → | Seek 100 m back or forward |
| Page Down / Page Up | Seek 1 km back or forward |
| End / R | Jump to the last kilometre / restart |
| 1–3 / N | Select by order in routes.json / next route |
| B | Cycle through frame colors |
| L | Cycle daylight, low sun and overcast skies |
| F6 / F7 | Toggle ray tracing / change ray resolution |
| Esc | Quit |

The ride starts automatically at 180 W and 75 kg. Seeking resets ride statistics. The HUD reports the main view's actual rendering mode. Terrain and trees stream around the bike. The browser and native clients share the route parser, terrain grading, ride physics, road sections, rider animation, building geometry and roadside planting. The native client uses [ThreeRT Hybrid](https://github.com/meshy-dev/ThreeRT/blob/5a0fa8e94d2bc350d9e447fed499ad8b5a880c72/webgpu/HYBRID.md) with its own materials, camera and GPU overlay. WebGL shader customizations, photo facades, tunnel meshes, RideSplat, trainer control, online racing and ride saving are outside this preview.

The default internal render scale is 1. For slower GPUs try `./VirtualBike --render-scale 0.67`. Detailed trees share a limit of 24 within 36 m of the centre of each streamed segment. Windows, garden fences, sidewalks and paths are inferred from the surrounding footprints. They are visual approximations. The lighting presets use three HDR photographs and simulate lighting independently of location or time of day.

## Build from the source checkout

Use Node 24, npm, Git, Rust 1.100.0 with Cargo, a native build toolchain, fonts and tar. On macOS install Xcode Command Line Tools. Linux also needs pkg-config, FreeType, Fontconfig and JavaScriptCoreGTK 6.0 development files. The first build downloads dependencies.

```sh
npm ci
npm run native:setup
npm run native:package
npm run native:run
```

Setup pins ThreeRT in `.local/ThreeRT` with its own Three.js r188 dependencies. Set `THREERT_ROOT` to use a separate checkout at the same revision. The regular browser build retains r180. Use `npm run native:build` to refresh the application without compressing it. Packaging writes `.local/VirtualBike-linux-x64.tar.gz` on x64. License and attribution files are in `licenses/`.

The build looks for `lake-washington`, `hurricane-ridge` and `lake-washington-loop` under `.local/worlds/` in that order. Only the first route of each installed world is used. Without these local data sets it uses procedural Lake Aurora. Use `VB_WORLD=hurricane-ridge VB_START=28000 npm run native:build` to package one route starting 28 km in. Map assets and decoded models are bundled offline. Check permissions for local world data before redistributing a package.

## Verify on a GPU

```sh
npm run native:check
npm run native:bench
VB_REQUIRE_RT=1 npm run native:check
.local/VirtualBike/VirtualBike --window-test
.local/VirtualBike/VirtualBike --window-bench --frames 600
```

The check saves images and logs to `.local/previews/threert`. The stricter run checks hardware tracing, skinned vertices and acceleration structure reuse. The hidden window benchmark records intervals between presentations. Exclude startup and report frame time percentiles along with the GPU and resolution. Offscreen throughput and visible gameplay can differ.
