# Routes and worlds

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Routes.zh-CN.md)

Select **Change route** beside the course name. Pick a ride from **Ride now**, choose **Import route** for GPX, Ride with GPS or Strava, or open **Import world** for a prepared 3D map.

| Mode | What you'll see |
| --- | --- |
| **Procedural** | The default for GPS tracks. Elevation and slope guide the mix of simulated streets, meadows, forests and rocky climbs. It works offline. |
| **Geographic** | Local relief, water, woodland, nearby streets and buildings generated from public map data as you ride. Requires internet access for new areas. |
| **Import world** | A prepared world with its own roads and scenery from Hugging Face, a local folder, a `.vbike` archive or the library. |

To compare scenery, load a GPS track, move the preview slider, then open **Change route → Import route**, select the other generation mode and choose **Use current GPS track**. Preview distance and grade stay the same. Finish or discard an active ride before changing scenery.

Compare the [procedural landscape](../lake-washington-procedural.jpg) and the [geographic scene](../lake-washington-geographic.jpg) at the same spot on Lake Washington Loop. The grade is 1.5% at 53 km in both screenshots.

**Location privacy.** Geographic mode requests nearby tile coordinates from [OpenFreeMap](https://openfreemap.org/) and [AWS terrain tiles](https://registry.opendata.aws/terrain-tiles/) during preview and riding. Those requests reveal your approximate route. They omit the track file, its name and account credentials. Choose **Procedural** to avoid these requests.

## Sources

| Source | How to load it |
| --- | --- |
| Pine Ridge | Choose one of three routes through the [sample road network](../../examples/worlds/ridge/README.md). |
| GPX | Select a local file with a continuous track or route. Missing heights are interpolated. Tracks with no elevation are flat. |
| Strava | [Connect Strava](Connections.md#strava). Paste a link like `strava.com/routes/123` or a numeric route ID and select **Import**. **My routes** lists routes you created. To include private routes, check **Include my private Strava routes** first. |
| Ride with GPS | [Configure credentials](Connections.md#ride-with-gps). Select Lake Washington Loop or enter a route ID or URL. |
| Hugging Face | Enter a public dataset URL, `owner/world`, or `owner/world@<full-commit-hash>`. The loader resolves a revision once and reads roads and nearby terrain and GLB tiles from that revision. |
| Local library | Place each built world under `.local/worlds/<id>/` and open **Change route → Import world**. The folder name is the ID used in `?world=<id>`. |
| World folder | Select a directory containing `world.json`. |
| Offline map | Load a ZIP renamed to `.vbike` with `world.json` at the root. The app itself still needs to be served. |

Have a Strava activity link (`/activities/…`)? Go to **History → Sync Strava**, import the activity, then select **Ride recorded GPS route** if a track is available.

## Geographic scenery

Both generation modes use the track geometry and filtered elevation for the road, slope and trainer. The surrounding terrain model never changes the grade. A track without elevation stays flat. Smoothing and sampling can change total ascent.

A browser worker reads [OpenStreetMap](https://www.openstreetmap.org/copyright) features via [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/), plus [Mapzen elevation](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). It builds nearby 256 m tiles, caches recent source tiles in memory and releases them when you change routes. Coverage is limited to 85° S through 85° N.

Trees are placed according to land cover. Species, heights, building facades, shorelines and the distant panorama are approximate. Bridges, switchbacks and overlapping roads can clip. **Geographic · partial** means some data could not be loaded. Missing terrain is estimated from the track, and unmapped buildings and water may be absent. To retry, reopen **Geographic** and select **Use current GPS track**.

## Build a map from any region

Follow the [builder setup](../../tools/geo/README.md#setup). For a continuous GPX, choose one command and open **Change route → Import world** after the build. Either command accepts `--rwgps ID` instead of a GPX.

```sh
python tools/geo/build.py --gpx .local/ride.gpx --output .local/worlds/my-ride
python tools/geo/loop.py --gpx .local/loop.gpx --output .local/worlds/my-loop
```

Use `build.py` for an open route or select a section with `--start-km` and `--length-km`. Use `loop.py` for a lap whose endpoints are within 10 m. Global data needs an initial download. For a local approximation without map requests, use `--provider track --offline` with a GPX.

## Try the new landscapes

| [Harbor Coast · waterfront at the start](../harbor-coast.jpg) | [Hurricane Ridge · snowy bend at 29.91 km](../hurricane-ridge.jpg) |
| --- | --- |
| ![Harbor Coast · waterfront at the start](../harbor-coast.jpg) | ![Hurricane Ridge · snowy bend at 29.91 km](../hurricane-ridge.jpg) |

Select **Change route → Ride now → Harbor Coast** for a fictional 5.0 km offline ride. Preview the waterfront buildings at the start, the beach around 0.9 km and the cliffs around 2.3 km. Lake Aurora also passes through lakeside sand, town streets, open meadows and forest. For an imported GPS track, choose **Geographic** to place beaches and buildings using mapped features. Elevation alone cannot identify a coastline.

Select **Change route → Ride now → Hurricane Ridge** for the [public 3D ascent](https://huggingface.co/datasets/virtualbike/hurricane-ridge) from Port Angeles. It climbs 1,614 m over 30.87 km. Preview the three tunnels from 16.8 km or the snow-covered Olympic Mountains near 30.85 km. Snow is simulated. The [world format](../world-format.md#custom-terrain-backgrounds) supports separate panoramas and terrain backgrounds for individual tiles.

## Ride Lake Washington

Choose **Change route → Ride now → Lake Washington Loop**. The [public world](https://huggingface.co/datasets/virtualbike/lake-washington-loop) follows the [OpenStreetMap cycling loop](https://www.openstreetmap.org/relation/6736531) clockwise for 77.80 km with about 656 m of climbing. No account or local build is required.

| 9.45 km · Woodland | 70.30 km · Lakeshore |
| --- | --- |
| ![Sunlight through the trees on Lake Washington Loop](../lake-washington-woodland.jpg) | ![Riders following the shore with hills across Lake Washington](../lake-washington-shore.jpg) |

At 70.3 km, look across the water toward the opposite shore. A regional elevation grid supplies the distant hills and mountain ranges. Forest colour and snow are simulated. Road grades still come from the route survey.

The [optional Seattle survey provider](../../tools/geo/README.md) creates two local worlds from Ride with GPS route 42329875. After building, choose the entry marked **Local 3D terrain** under **Change route → Import world** or open one of these links.

| World | Ride |
| --- | --- |
| [Lake Washington Loop](http://127.0.0.1:5173/?world=lake-washington-loop) · [Light rain](http://127.0.0.1:5173/?world=lake-washington-loop&weather=light-rain) | One lap of about 77.36 km with 588 m of ascent and 804 terrain tiles. Try the lakefront around 10.5 km, Juanita Drive around 53 km and Montlake Bridge around 76.4 km. |
| [Lake Washington Boulevard](http://127.0.0.1:5173/?world=lake-washington) | A 3.68 km sample beginning 9.78 km into the original track, with about 51 m of climbing up to S Juneau Street. |

The loop uses USGS elevation, King County tree and shoreline data, and road and building geometry from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The browser streams nearby 320 m tiles with a 4 m terrain grid. Road elevations come from a 1 m ground model with smoothing and interpolation across gaps and bridge approaches. Lap closure and corner smoothing shorten the raw track slightly. Bridge decks, street names, building heights, [facades](../buildings.md), tree species and the skyline are approximate. To compare with the original track, choose **Procedural** or **Geographic** and select **Lake Washington Loop** under Ride with GPS.

Generated worlds and caches stay local. Review the [source terms](../../tools/geo/README.md#data-provenance-and-reuse) before sharing any map. Other regions can use the [same world format](../world-format.md#geographic-environments) with their own data sources.

## Make a world

Copy [Pine Ridge](../../examples/worlds/ridge) and edit the roads and routes according to the [world format](../world-format.md). Start with an empty tile list. The client generates a rideable road and default scenery. Add geographic tiles or static GLB scenery, check the route locally, then publish the world directory as a dataset on your own Hugging Face account. There is no central registration step. The project's [Hugging Face organization](https://huggingface.co/virtualbike) is reserved for shared assets and worlds.

To build a sample offline archive with Python, run this from the repository root.

```sh
python3 -m zipfile -c ridge.vbike examples/worlds/ridge/world.json examples/worlds/ridge/roads.json examples/worlds/ridge/pines.glb
```
