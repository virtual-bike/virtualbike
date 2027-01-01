# Development

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Development.zh-CN.md)

## Build maps with Codex

Use the [VirtualBike Map Builder skill](../../skills/virtualbike-map-builder/SKILL.md) for a reusable 3D world. It includes regional authoring guidance, archive packaging and browser previews.

From the checkout root, link the skill once and start a new Codex session. Keep the checkout at the same path.

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
ln -s "$PWD/skills/virtualbike-map-builder" "${CODEX_HOME:-$HOME/.codex}/skills/"
```

> Use $virtualbike-map-builder to rebuild Lake Washington Loop from cache, validate the terrain and preview the bridge at 76.4 km.

## Development

```sh
git clone https://github.com/virtual-bike/virtualbike.git
cd virtualbike
npm ci
npm test
# Optional bridge tests after installing Bleak
.venv/bin/python -m unittest discover -s tests
npm run build
npx playwright install chromium
npm run test:browser
npm run preview
```

Browser tests require hardware WebGPU. To use an installed Chrome, run `VB_BROWSER=chrome npm run test:browser`.

Stop the dev server before running preview on the same port. Browser tests use a simulated trainer and never upload activities.

## Publish the npm package

In a clean checkout run `npm ci`, `npm pack`, then `npm run test:package`. Packing builds the browser client and compiles the server to JavaScript. The package test installs the tarball offline and checks both modes. Use `npm run dev` when working from source.

For a stable release, update the version in `package.json` and `package-lock.json`, push the commit and publish a GitHub Release tagged `v` followed by the package version. The [release workflow](../../.github/workflows/npm.yml) checks the tag, builds and tests the tarball, then publishes it via [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/). The publisher uses repository `virtual-bike/virtualbike` and workflow `npm.yml`. Check the public version with `npm view virtualbike version`.

## Code map

| Module | Role |
| --- | --- |
| [Language selection](../../src/i18n.ts) and [Chinese translations](../../src/zh-CN.ts) | Localize interface labels, messages and TV controls |
| [Geographic mode](../../src/atlas.ts) and [worker](../../src/atlas.worker.ts) | Project GPS tracks and stream local elevation, land cover, roads, water and buildings |
| [Geography](../../src/geography.ts) and [terrain renderer](../../src/northwest.ts) | Validate and mesh terrain separately from road grades and trainer physics |
| [World](../../src/world.ts) and [loaders](../../src/load.ts) | Validate and traverse road networks, project tracks, load local archives and pinned datasets |
| [Ride](../../src/ride.ts) | Model power, drag, rolling resistance, gravity and inertia, and virtual gears |
| [Workouts](../../src/workout.ts), [prompts](../../src/coach.ts) | Time segments and ramps, edit workouts, and compare power and cadence with their targets |
| [FIT export](../../src/fit.ts) | Encode rides with GPS, elevation, sensor readings and totals |
| [Sensors](../../src/sensors.ts) | Pair power meters and Zwift Click remotes independently of the trainer |
| [Trainer](../../src/trainer.ts) | Decode FTMS packets and serialize control procedures over either Bluetooth transport |
| [Scene](../../native/main.ts), [landscape](../../native/scenery.ts) and [rider](../../src/cyclist-rig.ts) | Render with Three.js, stream road segments and scenery, and solve rider joints against the pedals and bars |
| [Race client](../../src/race.ts), [rooms](../../server/races.mjs) and [shared server](../../server/race-server.mjs) | Run multiplayer races, enforce host permissions and calculate standings. See the [WebSocket API](Racing.md#api-and-limits). |
| [Local server](../../server/api.mjs) | Keep account credentials server-side and broker optional Linux Bluetooth access |

## License

Project code is under [Apache-2.0](../../LICENSE). Original artwork and the Pine Ridge sample data are under [CC BY 4.0](../../LICENSE-ART). Third-party assets retain their own terms. See [asset credits](../credits.md).
