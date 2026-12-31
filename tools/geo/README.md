# Build a VirtualBike world from a route

Use `build.py` for an open course or a section of a longer track. Use `loop.py` for a closed lap. Both accept GPX and Ride with GPS routes across regions and produce a self-contained [VirtualBike world](../../docs/world-format.md). The Seattle survey is an optional high-resolution provider.

## Setup

Run from the repository root with Python 3.11 or later. The commands use a separate virtual environment for the GIS packages.

```sh
python3 -m venv .local/geo-venv
source .local/geo-venv/bin/activate
python -m pip install -r tools/geo/requirements.txt
python -m unittest discover -s tools/geo
```

For the first uncached Ride with GPS import, configure the [local connection](../../docs/wiki/Connections.md#ride-with-gps) and run `npm run dev` in another terminal. The builder requests the track from the app at `127.0.0.1:5173`. It does not need a copy of your credentials.

## Build your route

Put a continuous GPX track or route in `.local/ride.gpx`. The following examples are independent. Supply the name and output directory you want. The folder name becomes the world ID and accepts 1–96 letters, digits, hyphens or underscores. Rebuilding into the same folder replaces generated files.

```sh
# Entire open route
python tools/geo/build.py --gpx .local/ride.gpx --output .local/worlds/my-ride

# A 12 km section beginning 2 km into the route
python tools/geo/build.py --gpx .local/ride.gpx --start-km 2 --length-km 12 \
  --name "Valley road" --output .local/worlds/valley

# Closed route with endpoints at most 10 m apart
python tools/geo/loop.py --gpx .local/loop.gpx --output .local/worlds/my-loop

# Replace the numeric ID with the desired public or authorized route
python tools/geo/loop.py --rwgps 42329875 --provider global --output .local/worlds/loop-global
```

With Node 22.18+ and npm dependencies installed, run `node tools/geo/check.mjs .local/worlds/my-ride`. Open **Change route → Import world** or [preview my-ride](http://127.0.0.1:5173/?world=my-ride). See [the map builder skill](../../skills/virtualbike-map-builder/SKILL.md) for archive packaging and screenshot checks.

| Option | Behaviour |
| --- | --- |
| `--provider auto` | Default. Uses global data for custom routes. Preserves the two historical survey examples below for route 42329875. |
| `--provider global` | Downloads [Mapzen elevation](https://registry.opendata.aws/terrain-tiles/) and [OpenFreeMap](https://openfreemap.org/) vector tiles near the route. Requires Web Mercator coverage including the surrounding terrain, approximately 85° S to 85° N. |
| `--provider track` | Approximates the surroundings from the track alone. No map requests. Vegetation is synthetic. Without elevations, the road is flat. Use a local GPX with `--offline` for a completely disconnected build. |
| `--provider seattle` | Uses the regional survey for the Lake Washington lap or a Seattle surface-road segment. Requires the regional layers below. |
| `--elevation auto` | Uses at least two valid source heights, interpolates gaps and smooths the profile. Falls back to DEM heights with the global provider. The Seattle survey uses its own DEM. |
| `--elevation track` or `--elevation dem` | Require the selected height source. Inspect bridges and tunnels when deriving grades from the ground surface. |
| `--offline` | Forbids downloads. A missing required cache entry fails the build. Use a new `--cache` directory for a fresh map snapshot. |

The global builder uses a local azimuthal equidistant projection anchored near the selected start and WGS84 geodesic distances. It resamples the road, smooths the lap seam only for closed routes, and creates 320 m square terrain tiles with shared 4 m grid samples. The terrain follows the road's vertical reference. Map features include buildings, water masks, tree distributions, nearby roads and estimated bridge spans where available. A 4 m grid interpolates the underlying elevation source. Individual trees, building heights and water surfaces are approximate.

The global and track providers accept 2–150,000 input points, require a continuous selection of at least 20 m and reject gaps over 3 km. For a lap, supply at least three vertices and a closing point. Split long rides when they exceed the 10,000-tile format limit. Use a folder or Hugging Face dataset when an archive exceeds client limits.

## Seattle survey examples

### Ride the full Lake Washington Loop

```sh
python tools/geo/loop.py
```

Select **Lake Washington Loop** from the local world library. The output directory is `.local/worlds/lake-washington-loop`. The full lap and short sample can coexist. To regenerate the lap from an existing cache, use `python tools/geo/loop.py --offline`. Allow about 650 MiB of disk space for the working cache and generated world. On the tested snapshot, 804 tiles and the route occupied about 57 MiB.

Validate the finished world offline using the client parsers. The checker compares shared tile borders and inspects the terrain beneath the rider at 1 m intervals.

```sh
node tools/geo/check.mjs .local/worlds/lake-washington-loop
```

This recipe targets [Ride with GPS route 42329875](https://ridewithgps.com/routes/42329875). The recorded path is 77.56 km long. It covers the same 11 m approach twice and finishes about 4.5 m beyond the start. The builder joins the lap at the nearby intersection and rounds sharp corners, moving the start about 13 m. The resulting continuous lap is about **77.36 km with 588 m of ascent**. Modeled grades range from −9.5% to 12.9%. The source track remains unchanged in the cache.

| Part of the build | Implementation |
| --- | --- |
| Terrain | Select every 320 m cell touching a 360 m buffer around the track. Group cells into 4 × 4 blocks and download 1 m DEM windows with a one-pixel overlap at every edge. Each block uses the same local coordinate frame and lake level. |
| Grade | Sample at 2 m spacing. Interpolate steep elevation discontinuities and low points near water in the bare-earth model. Smooth the profile continuously across the lap boundary. About 1.9% of the example profile was interpolated. Deck elevations and gradients are estimates. |
| Bridges | Match OpenStreetMap bridge centerlines to nearby road samples with similar headings. Group contiguous matches into `environment.bridges` entries, each with `startM` and `endM` measured along the three-dimensional ride. The tested snapshot yielded 17 spans including Montlake Bridge near 76.4 km. Short, untagged and ambiguous crossings may be missing. |
| Bike paths | Use 3.4 m for sustained matches to Arboretum Loop Trail, Eastrail, Lake Washington Trail and Burke-Gilman Trail. Short transition edges change width over about 16 m. They share the same elevation samples and asphalt surface as the rest of the lap. Widths are approximations. |
| Structures | Read closed building ways from the regional extract. Use mapped heights, approximate from tagged story counts, then fall back to footprint area. Small tall bridge structures are omitted from the housing layer. Complex multipolygon relations and interiors are unsupported. |

The same renderer reads both worlds. The terrain and route files use the [geographic world format](../../docs/world-format.md). The route does not require a simultaneous Ride with GPS or GIS connection once built.

### Ride the short Seattle sample

```sh
python tools/geo/build.py --rwgps 42329875 \
  --start-km 9.78 --length-km 3.7 \
  --name "Lake Washington Boulevard" --output .local/worlds/lake-washington
```

Open the local route library, then select **Lake Washington Boulevard**. You can also select the output folder using **World folder**. Expect about 3.68 km of riding and 51 m of ascent. Look left at the start for lake views. The ride follows Lake Washington Boulevard S, climbs S Juneau Street at 2.83 km and joins Seward Park Avenue S. The steepest modeled section reaches about 13%. These estimates come from the terrain model. Review the profile before using trainer resistance.

### Use a local GPX with the Seattle survey

Supply a single continuous GPX track segment or route. No Ride with GPS account or running app is needed for this build. Adjust the offset and length for your track.

```sh
python tools/geo/build.py --provider seattle --gpx my-seattle-ride.gpx \
  --start-km 0 --length-km 1.5 \
  --name "Morning ride" --output .local/worlds/morning
```

Use an output folder dedicated to this world. Rebuilding replaces its generated files. The local library uses the directory name as the ID. Use letters, digits, hyphens or underscores. The Seattle survey segment provider supports a 20 m to 8 km selection, a maximum bounding area of 32 km² including scenery and at most 150,000 source points. Stay on roads at ground level. A bare-earth model may put a bridge deck at water level or follow the hillside above a tunnel.

## Privacy and offline operation

Global builds request elevation and vector tiles for the route corridor. Seattle survey builds download elevation windows from USGS and query ArcGIS by bounding box. Those requests disclose the general area of the selected segment. The GIS providers receive neither the GPX file nor a Ride with GPS token. The local cache includes the full source track for Ride with GPS imports and responses from each GIS service. The world includes the selected geometry, geographic origin and source route ID.

Repeat the same command with `--offline` to rebuild from cache, even with the local server stopped. Missing data stops the build. Use a new `--cache .local/cache/geo-fresh` for a fresh snapshot. The default cache lives in `.local/cache/geo`. Leave private routes, caches and generated worlds under the ignored `.local/` directory. Keep both generated worlds private until their sources and redistribution permissions have been reviewed.

## Seattle survey geometry

- **Coordinates** use NAD83 / UTM zone 10N (EPSG 26910). Local X points east, Z south and Y up in meters. Y uses NAVD88 elevations with zero at the vertical datum. The manifest stores the origin longitude and latitude in WGS84.
- **Roads** use the input track for the horizontal course. The builder resamples at about 2 m, smooths the line over about 5 m and samples 1 m bare-earth LiDAR elevations. A median filter and a Gaussian filter with a 12 m standard deviation suppress small elevation spikes. The smoothed line shortens sharp corners slightly. Asphalt and a 7.6 m road width are defaults. Street names come from sustained matches to the nearest street centerline. They are approximate near intersections.
- **Terrain** uses a shared 4 m sample grid across 320 m square tiles, with identical edge heights. The modal elevation within the Lake Washington polygon sets the water surface. Underwater grid vertices sit 0.85 m below it. This depth is for drawing the shoreline. The loop includes Lake Union, Mercer Slough and the local reach of Sammamish River at the same modeled level. Tidal water is unsupported.
- **Buildings and trees** use mapped footprints and LiDAR-derived canopy points. The short-route builder estimates building height from footprint area. Tree height is converted from feet to meters and tree type is estimated from return intensity. It removes trees inside buildings, on the lake or in the road corridor. The browser provides the visual models.
- **Output** consists of `world.json`, `roads.json` and `terrain/*.json`. The short sample produces 104 tiles. The CLI prints horizontal distance, ascent, grade range and feature counts. The rider travels a slightly longer distance because the game also accounts for elevation change.

## Data provenance and reuse

The repository license covers the builder code. Global maps use [OpenFreeMap](https://openfreemap.org/), [© OpenMapTiles](https://openmaptiles.org/), [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and [Mapzen Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Check applicable terms and route permissions before sharing a world. The Seattle survey examples use the following sources.

| Source | Use and terms |
| --- | --- |
| [Ride with GPS route 42329875](https://ridewithgps.com/routes/42329875) or a user GPX | Track geometry. Obtain the route author's permission and review provider terms before redistribution. |
| [USGS 3DEP](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services), [King County 2021 LiDAR](https://www.fisheries.noaa.gov/inport/item/78465) | Public-domain USGS 1 m DEM, project `WA_KingCounty_2021_B21`. |
| [King County Open Water](https://www.arcgis.com/home/item.html?id=2a4c8808713946d8ac22e9b7b27b284f) and [Tree Canopy 2021](https://www.arcgis.com/home/item.html?id=0c93efe355fb4c418d8153ce3f781998) | Shoreline and [tree-point estimates](https://www.arcgis.com/sharing/rest/content/items/0c93efe355fb4c418d8153ce3f781998/info/metadata/metadata.xml?format=default&output=html). [County terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights) restrict sale without an agreement and cover only rights the county holds. Check third-party rights. |
| [Seattle Building Outlines 2023](https://www.arcgis.com/home/item.html?id=1ea2f226716e417e8a554476f4337c51) and [Seattle Streets](https://www.arcgis.com/home/item.html?id=f91318f1cc43489fb0e7aca2fde22899) | Footprints traced from EagleView imagery and city street centerlines. The city disclaims accuracy. Review each layer's terms before publishing. |
| [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via the [BBBike Seattle extract](https://download.bbbike.org/osm/bbbike/Seattle/) | Full loop only. Roads, trails, bridge spans, street names and building footprints. OpenStreetMap data is licensed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Preserve attribution and review the license’s share-alike provisions before distributing a derived database. |

### Lake Washington relief

The [relief builder](washington_relief.py) generates the bundled `public/terrain/washington.png` from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). Run `python tools/geo/washington_relief.py --fetch` from the checkout root with the geo dependencies. Omit `--fetch` to use only the local cache in `.local/far/dem`.

The two 2048 × 2048 grids use the same UTM 10N centre at 553763 E, 5274576 N. Red stores 108 m regional samples in 18 m vertical increments. Green stores 20 m shoreline samples in 2.5 m increments above the 4.98 m water surface. These are output sample spacings. They do not increase source accuracy. Preserve [source attribution](../../docs/credits.md#lake-washington-relief) in derivative worlds.

The [survey lookup](../../src/washington.ts) registers the public and historical Lake Washington origins and the short boulevard survey. The client uses the bundled grid only when the world lacks a custom background. For a portable archive, copy the PNG into the world's terrain directory and include the returned relief object in `environment.background`. A different survey needs its own grid offsets.
