---
name: virtualbike-map-builder
description: Build, rebuild, inspect or package an offline VirtualBike 3D cycling world from GPX, a Ride with GPS route or other authorized route geometry. Use for Lake Washington style maps, new regional terrain providers, road grade and scenery checks, .vbike archives or Hugging Face world preparation. For simply riding a track, use the existing Routes UI.
---

# VirtualBike map builder

Produce a rideable **Import world** asset in the VirtualBike checkout. A finished geographic world contains `world.json`, `roads.json`, terrain tiles and attribution. The browser's **Geographic** mode streams nearby public tiles during a ride and does not save a world.

Run commands from the checkout root. Find it via the working tree or the resolved location of this skill under `skills/`. Read [the world format](../../docs/world-format.md) and the relevant section of [the route builders](../../tools/geo/README.md). The checked-out parsers in `src/world.ts`, `src/geography.ts` and `src/load.ts` determine what the client accepts.

## Choose the build

Identify the track, requested extent, direction, loop status and output. Keep the original geometry and source data private under ignored `.local/`. A name alone can identify the bundled Lake Washington example. For ambiguous routes, look for a supplied track or public route ID before asking for the missing geometry.

| Request | Workflow |
| --- | --- |
| Open course or selected part of a track | Use `build.py`. Omit length for the remainder of the track. |
| Closed lap anywhere in tile coverage | Use `loop.py`. Inspect the join and confirm endpoints are within 10 m. Preserve open routes as open. |
| Offline with no map cache | Use `--provider track --offline` and disclose estimated terrain and vegetation. Missing altitude produces a flat track unless `--elevation track` requires heights. |
| Reproduce the Lake Washington survey | Use the optional regional examples below. |
| Add a higher-resolution regional survey or fix a specific coverage gap | Read [Adapting the builder](references/regional-worlds.md). Try the existing global provider before writing an adapter. |
| Validate or package an existing map | Start at **Verify and deliver**. |
| Preview a route without building assets | Use **Change route → Import route → Geographic** or **Procedural**. Use an authorized Strava route export or a GPX for a persistent build. The CLI accepts exported GPX from Strava. |

## Set up a build

Use Python 3.11+ with `tools/geo/requirements.txt`, Node.js 22.18+ and the project's npm dependencies. Reuse a working environment. For a clean checkout, run the following commands.

```sh
npm ci
python3 -m venv .local/geo-venv
. .local/geo-venv/bin/activate
python -m pip install -r tools/geo/requirements.txt
python -m unittest discover -s tools/geo
```

Work in a fresh directory so a partial rebuild cannot replace a working world. The output folder's basename becomes the world ID. Use 1–96 letters, digits, hyphens or underscores.

```sh
mkdir -p .local
stage=$(mktemp -d .local/map-build-XXXXXXXX)
skill=skills/virtualbike-map-builder
```

For cached inputs, append `--offline` to the Python builder. This requires every matching response in `.local/cache/geo`. For a fresh snapshot pass a separate `--cache` directory. An uncached Ride with GPS import uses the local app on port 5173. Reuse the running service or start `npm run dev` separately. Use the project's existing [connection setup](../../docs/wiki/Connections.md). Never copy credentials into commands, maps or logs. GIS requests disclose the selected area. Respect requests to work offline.

### Any region

Choose **one** command. Use a fresh world ID and the supplied path. Either script accepts `--rwgps ID` in place of `--gpx FILE`.

```sh
world="$stage/my-ride"
python tools/geo/build.py --gpx .local/ride.gpx --provider global --output "$world"
python tools/geo/loop.py --gpx .local/loop.gpx --provider global --output "$world"
```

For a section, pass `--start-km` and optionally `--length-km` to `build.py`. Supply one continuous GPX segment or route. Global mode downloads public elevation, streets, water, buildings and land cover for the corridor. It uses source elevations when available and falls back to terrain. Use `--elevation track` to require recorded heights or `--elevation dem` to force terrain sampling. Verify overpasses and tunnels. Road geometry and map layers may differ in age and resolution.

### Optional Lake Washington survey

```sh
world="$stage/lake-washington-loop"
python tools/geo/loop.py --output "$world"
```

The reference snapshot is about 77.36 km, 588 m ascent, 804 tiles and 17 bridge spans. Use these figures to investigate large deviations. Dataset revisions can change them. The original path is longer because the builder trims the repeated lead-in and smooths corners.

### Optional Seattle survey segment

```sh
world="$stage/lake-washington"
python tools/geo/build.py --provider seattle --rwgps 42329875 --start-km 9.78 --length-km 3.7 \
  --name "Lake Washington Boulevard" --output "$world"
```

For a personal track, replace `--rwgps 42329875` with `--gpx .local/ride.gpx`, choose a new name and ID and adjust both kilometre values. Use one continuous track segment or route. This survey segment provider accepts 20 m to 8 km, with a 32 km² limit including margins and a 500 m gap limit. It samples ground elevation from the DEM. Inspect elevated roads separately. The example yields about 3.68 km and 51 m ascent.

## Verify and deliver

1. Inspect the builder's grade range, interpolation, water level and feature counts. Compare distance, ascent and key climbs to the source. Investigate spikes, missing features and displaced shorelines. Run `node tools/geo/check.mjs "$world"` for regular geographic grids. This checks every route, terrain borders and clearance along the rider line. It cannot detect every visual defect.
2. To make an offline file, run the bundled packer. It includes only manifest references, runs the geographic checker, enforces client size limits, reopens the ZIP through the client loader and refuses to overwrite an existing archive. Use a folder for larger worlds.

```sh
archive="$stage/$(basename "$world").vbike"
node "$skill/scripts/pack-world.mjs" "$world" "$archive"
```

3. Preview through the running app with the simulator. The helper accepts a folder or archive and optional **metre** offsets on the first route. Install the headless browser with `npx playwright install chromium --only-shell` if needed. Use these offsets for the full lap.

```sh
node "$skill/scripts/preview-world.mjs" "$archive" 10500 53000 76400
```

Inspect the screenshots under `.local/previews/`. Check the shore at 10.5 km, hills at 53 km and Montlake Bridge at 76.4 km. For the short example use 2830 instead. For custom maps choose turns, steep slopes, tile boundaries, bridges and the finish. Check other routes manually. Look for terrain through asphalt, floating buildings, trees in the lane, seams and a visible drop at lap closure. Correct the source or builder and repeat affected checks.

4. Install the verified directory under `.local/worlds/<id>/` when a local map is requested. If that ID exists, keep the current map until a replacement is intended. Open **Change route → Import world** or `http://127.0.0.1:5173/?world=<id>`. Report paths, ride length, ascent, grade range, coverage, actual checks and approximations.
5. For Hugging Face preparation, stage only the manifest, its referenced assets and a dataset card. Review the track's location privacy, attribution and [each source's reuse terms](../../tools/geo/README.md#data-provenance-and-reuse). Keep unresolved data local. Publish only on explicit request to the authorized dataset. Keep `world.json` at the repository root. Verify a published revision via **Import world → Hugging Face dataset** using `owner/world@<40-character-commit>`.
