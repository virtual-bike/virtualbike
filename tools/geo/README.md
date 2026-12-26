# Build a Seattle riding world

Generate a local [VirtualBike world](../../docs/world-format.md) from one Ride with GPS route or GPX track. The builder runs separately from the browser and trainer. A complete world works without a GIS service at ride time.

This provider targets surface streets along the Seattle shore of Lake Washington. It uses Seattle and King County layers, a single local elevation project and one lake level. Other regions need their own sources. A route may extend beyond city data coverage even when its start is in Seattle.

## Reproduce the example

Run from the repository root with Python 3.11 or later. The commands use a separate virtual environment for the GIS packages.

```sh
python3 -m venv .local/geo-venv
source .local/geo-venv/bin/activate
python -m pip install -r tools/geo/requirements.txt
python -m unittest discover -s tools/geo
```

For the first import, configure the [local Ride with GPS connection](../../README.md) and run `npm run dev` in another terminal. The builder requests the track from the app at `127.0.0.1:5173`. It does not need a copy of your credentials.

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

Use an output folder dedicated to this world. Rebuilding replaces its generated files. The local library uses the directory name as the ID. Use letters, digits, hyphens or underscores. Each build supports a 20 m to 8 km selection, a maximum bounding area of 32 km² including scenery and at most 150,000 source points. Stay on roads at ground level. A bare-earth model may put a bridge deck at water level or follow the hillside above a tunnel.

## Privacy and offline operation

The first build downloads elevation windows from USGS and queries ArcGIS by bounding box. Those requests disclose the general area of the selected segment. The GIS providers receive neither the GPX file nor a Ride with GPS token. The local cache includes the full source track for Ride with GPS imports and responses from each GIS service. The world includes the selected geometry, geographic origin and source route ID.

Repeat the same command with `--offline` to rebuild from cache, even with the local server stopped. Missing data stops the build. Use a new `--cache .local/cache/geo-fresh` for a fresh snapshot. The default cache lives in `.local/cache/geo`. Leave private routes, caches and generated worlds under the ignored `.local/` directory. Do not upload this example to a public dataset.

## How geometry is generated

- **Coordinates** use NAD83 / UTM zone 10N (EPSG 26910). Local X points east, Z south and Y up in meters. Y uses NAVD88 elevations with zero at the vertical datum. The manifest stores the origin longitude and latitude in WGS84.
- **Roads** use the input track for the horizontal course. The builder resamples at about 2 m, smooths the line over about 5 m and samples 1 m bare-earth LiDAR elevations. A median filter and a Gaussian filter with a 12 m standard deviation suppress small elevation spikes. The smoothed line shortens sharp corners slightly. Asphalt and a 7.6 m road width are defaults. Street names come from sustained matches to the nearest street centerline. They are approximate near intersections.
- **Terrain** uses a shared 4 m sample grid across 320 m square tiles, with identical edge heights. The modal elevation within the Lake Washington polygon sets the water surface. Underwater grid vertices sit 0.85 m below it. This depth is for drawing the shoreline. Other lakes and tidal water are unsupported.
- **Buildings and trees** use mapped footprints and LiDAR-derived canopy points. The builder estimates building height from footprint area. Tree height is converted from feet to meters and tree type is estimated from return intensity. It removes trees inside buildings, on the lake or in the road corridor. The browser provides the visual models.
- **Output** consists of `world.json`, `roads.json` and `terrain/*.json`. The example produces 104 tiles. The CLI prints horizontal distance, ascent, grade range and feature counts. The rider travels a slightly longer distance because the game also accounts for elevation change.

## Data provenance and reuse

The repository license covers the builder code. Review the following sources before sharing any derived world.

| Source | Use and terms |
| --- | --- |
| [Ride with GPS route 42329875](https://ridewithgps.com/routes/42329875) or a user GPX | Track geometry. Obtain the route author's permission and review provider terms before redistribution. |
| [USGS 3DEP](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services), [King County 2021 LiDAR](https://www.fisheries.noaa.gov/inport/item/78465) | Public-domain USGS 1 m DEM, project `WA_KingCounty_2021_B21`. |
| [King County Open Water](https://www.arcgis.com/home/item.html?id=2a4c8808713946d8ac22e9b7b27b284f) and [Tree Canopy 2021](https://www.arcgis.com/home/item.html?id=0c93efe355fb4c418d8153ce3f781998) | Shoreline and [tree-point estimates](https://www.arcgis.com/sharing/rest/content/items/0c93efe355fb4c418d8153ce3f781998/info/metadata/metadata.xml?format=default&output=html). [County terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights) restrict sale without an agreement and cover only rights the county holds. Check third-party rights. |
| [Seattle Building Outlines 2023](https://www.arcgis.com/home/item.html?id=1ea2f226716e417e8a554476f4337c51) and [Seattle Streets](https://www.arcgis.com/home/item.html?id=f91318f1cc43489fb0e7aca2fde22899) | Footprints traced from EagleView imagery and city street centerlines. The city disclaims accuracy. Review each layer's terms before publishing. |
