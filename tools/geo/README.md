# Build a Seattle riding world

Generate a local [VirtualBike world](../../docs/world-format.md) from one Ride with GPS route or GPX track. The builder runs separately from the browser and trainer. A complete world works without a GIS service at ride time.

Use `loop.py` for a complete lap around Lake Washington or `build.py` for a short Seattle route. Both use King County layers, a local elevation project and one lake level. The loop uses OpenStreetMap for buildings and streets throughout the region. The short-route builder uses city data and targets surface streets on the Seattle side of the lake. Other regions need their own sources.

## Setup

Run from the repository root with Python 3.11 or later. The commands use a separate virtual environment for the GIS packages.

```sh
python3 -m venv .local/geo-venv
source .local/geo-venv/bin/activate
python -m pip install -r tools/geo/requirements.txt
python -m unittest discover -s tools/geo
```

For the first import, configure the [local Ride with GPS connection](../../README.md) and run `npm run dev` in another terminal. The builder requests the track from the app at `127.0.0.1:5173`. It does not need a copy of your credentials.

## Ride the full Lake Washington Loop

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

## Ride the short Seattle sample

```sh
python tools/geo/build.py --rwgps 42329875 \
  --start-km 9.78 --length-km 3.7 \
  --name "Lake Washington Boulevard" --output .local/worlds/lake-washington
```

Open the local route library, then select **Lake Washington Boulevard**. You can also select the output folder using **World folder**. Expect about 3.68 km of riding and 51 m of ascent. Look left at the start for lake views. The ride follows Lake Washington Boulevard S, climbs S Juneau Street at 2.83 km and joins Seward Park Avenue S. The steepest modeled section reaches about 13%. These estimates come from the terrain model. Review the profile before using trainer resistance.

## Use your own GPX

Supply a single continuous GPX track segment or route. No Ride with GPS account or running app is needed for this build. Adjust the offset and length for your track.

```sh
python tools/geo/build.py --gpx my-seattle-ride.gpx \
  --start-km 0 --length-km 1.5 \
  --name "Morning ride" --output .local/worlds/morning
```

Use an output folder dedicated to this world. Rebuilding replaces its generated files. The local library uses the directory name as the ID. Use letters, digits, hyphens or underscores. The short-route builder supports a 20 m to 8 km selection, a maximum bounding area of 32 km² including scenery and at most 150,000 source points. Stay on roads at ground level. A bare-earth model may put a bridge deck at water level or follow the hillside above a tunnel.

## Privacy and offline operation

The first build downloads elevation windows from USGS and queries ArcGIS by bounding box. Those requests disclose the general area of the selected segment. The GIS providers receive neither the GPX file nor a Ride with GPS token. The local cache includes the full source track for Ride with GPS imports and responses from each GIS service. The world includes the selected geometry, geographic origin and source route ID.

Repeat the same command with `--offline` to rebuild from cache, even with the local server stopped. Missing data stops the build. Use a new `--cache .local/cache/geo-fresh` for a fresh snapshot. The default cache lives in `.local/cache/geo`. Leave private routes, caches and generated worlds under the ignored `.local/` directory. Keep both generated worlds private until their sources and redistribution permissions have been reviewed.

## How geometry is generated

- **Coordinates** use NAD83 / UTM zone 10N (EPSG 26910). Local X points east, Z south and Y up in meters. Y uses NAVD88 elevations with zero at the vertical datum. The manifest stores the origin longitude and latitude in WGS84.
- **Roads** use the input track for the horizontal course. The builder resamples at about 2 m, smooths the line over about 5 m and samples 1 m bare-earth LiDAR elevations. A median filter and a Gaussian filter with a 12 m standard deviation suppress small elevation spikes. The smoothed line shortens sharp corners slightly. Asphalt and a 7.6 m road width are defaults. Street names come from sustained matches to the nearest street centerline. They are approximate near intersections.
- **Terrain** uses a shared 4 m sample grid across 320 m square tiles, with identical edge heights. The modal elevation within the Lake Washington polygon sets the water surface. Underwater grid vertices sit 0.85 m below it. This depth is for drawing the shoreline. The loop includes Lake Union, Mercer Slough and the local reach of Sammamish River at the same modeled level. Tidal water is unsupported.
- **Buildings and trees** use mapped footprints and LiDAR-derived canopy points. The short-route builder estimates building height from footprint area. Tree height is converted from feet to meters and tree type is estimated from return intensity. It removes trees inside buildings, on the lake or in the road corridor. The browser provides the visual models.
- **Output** consists of `world.json`, `roads.json` and `terrain/*.json`. The short sample produces 104 tiles. The CLI prints horizontal distance, ascent, grade range and feature counts. The rider travels a slightly longer distance because the game also accounts for elevation change.

## Data provenance and reuse

The repository license covers the builder code. Review the following sources before sharing any derived world.

| Source | Use and terms |
| --- | --- |
| [Ride with GPS route 42329875](https://ridewithgps.com/routes/42329875) or a user GPX | Track geometry. Obtain the route author's permission and review provider terms before redistribution. |
| [USGS 3DEP](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services), [King County 2021 LiDAR](https://www.fisheries.noaa.gov/inport/item/78465) | Public-domain USGS 1 m DEM, project `WA_KingCounty_2021_B21`. |
| [King County Open Water](https://www.arcgis.com/home/item.html?id=2a4c8808713946d8ac22e9b7b27b284f) and [Tree Canopy 2021](https://www.arcgis.com/home/item.html?id=0c93efe355fb4c418d8153ce3f781998) | Shoreline and [tree-point estimates](https://www.arcgis.com/sharing/rest/content/items/0c93efe355fb4c418d8153ce3f781998/info/metadata/metadata.xml?format=default&output=html). [County terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights) restrict sale without an agreement and cover only rights the county holds. Check third-party rights. |
| [Seattle Building Outlines 2023](https://www.arcgis.com/home/item.html?id=1ea2f226716e417e8a554476f4337c51) and [Seattle Streets](https://www.arcgis.com/home/item.html?id=f91318f1cc43489fb0e7aca2fde22899) | Footprints traced from EagleView imagery and city street centerlines. The city disclaims accuracy. Review each layer's terms before publishing. |
| [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via the [BBBike Seattle extract](https://download.bbbike.org/osm/bbbike/Seattle/) | Full loop only. Roads, trails, bridge spans, street names and building footprints. OpenStreetMap data is licensed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Preserve attribution and review the license’s share-alike provisions before distributing a derived database. |
