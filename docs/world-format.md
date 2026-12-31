# VirtualBike world format 0.1 (draft)

A **world** contains a road network, one or more routes, and optional 3D scenery. A **road** connects two nodes. A **route** tells the client which roads to follow and in which direction.

Authors can use Blender, GIS software, drawing tools, AI agents, or a text editor. A minimal world needs just two files, [world.json](../examples/worlds/ridge/world.json) and [roads.json](../examples/worlds/ridge/roads.json). To try a world without custom scenery, set `tiles` to `[]` in the [Pine Ridge example](../examples/worlds/ridge/README.md). The client should still generate a road surface and a default environment.

## Prototype support

This is the authoring target. The current client loads directories, ZIP archives and public datasets. It resolves the Hub commit via dataset metadata before fetching the manifest. It relies on the HTTP cache. Persistent full-revision downloads and cancellation of in-flight Hub requests are future work. Each file is limited to 24 MiB. Offline archives are limited to 100 MiB compressed and 150 MiB expanded. Community GLB tiles must be self-contained static GLBs with untextured materials, no extensions, skins or animations. Only load worlds from authors you trust.

## Opening a world

| Source | Entry point |
| --- | --- |
| Hugging Face | A public dataset at `https://huggingface.co/datasets/<owner>/<world>`. Each author maintains their own world. No central registry or official listing is required. |
| Local library | Save under `.local/worlds/<id>/` and use **Change route → Import world** or `?world=<id>` on the local server. IDs use 1–96 letters, digits, underscores or hyphens. |
| Local directory | Select the directory containing `world.json` and preserve its subdirectories. Private routes stay local by default. |
| Offline archive | A ZIP file with the `.vbike` extension and `world.json` at the archive root. It contains the same directory tree and works without a Hub connection. |

The loader exposes an asynchronous read operation for relative paths. It handles Hub revisions, caching, and ZIP extraction internally.

The client treats world content as data. Reject executable scripts in the runtime asset graph, absolute paths, external URIs, symbolic links, and path traversal. GLB files must embed all their resources. Enforce limits on decompressed size, texture dimensions, geometry counts, and memory use before allocating resources. Authoring tools in `source/` stay outside the runtime asset graph.

## Manifest

The entry point is `world.json`.

| Field | Meaning |
| --- | --- |
| `formatVersion` | The string `"0.1"` for this draft. Report unsupported versions explicitly. |
| `id`, `name` | A stable world identifier and a display name. Cache entries must also distinguish the source and revision. |
| `origin` | Use `null` for fictional worlds. For geographic worlds, supply WGS84 `longitudeDeg` and `latitudeDeg`, the origin elevation `heightM`, and its `verticalDatum`. |
| `roads` | Relative path to the road network JSON. Load it in full before starting a ride. |
| `routes` | Each route has a unique `id`, a `name`, and ordered `steps`. Each step specifies an `edge` and a Boolean `reverse`. A route can traverse the same edge more than once. |
| `tiles` | Optional scenery tiles. Each entry gives a GLB `path`, a local origin `positionM`, and a bounding radius `radiusM`. |
| `environment` | Optional [geographic environment](#geographic-environments) with streamed JSON terrain tiles. |
| `credits` | Source, author, license, and covered files for each asset. Review every entry before publishing. Keep assets with unresolved permissions local. |

A route may also carry a [RideSplat index](ridesplat.md) for continuous Gaussian scenery. Use `"layer": "roadside"` for streamed RSP1 scenery or `"layer": "horizon"` for an experimental shared terrain page. Leave the layer unset for tools-only data.

## Coordinates and elevation

Use a right-handed coordinate system in meters. Positions follow `[east, up, south]`, with north along negative Z and up along positive Y, consistent with glTF.

For a geographic world, project horizontal coordinates onto a local plane near the origin. Store road elevation separately as the Y offset from the origin. For long routes, compute cumulative horizontal distance from geodesic distances during authoring so Earth's curvature does not distort road grades. Fictional worlds need no latitude or longitude.

## Road network

In `roads.json`, the `nodes` object maps node IDs to 3D positions. The `edges` object maps road IDs to records containing `from`, `to`, `widthM`, `surface`, `bidirectional`, and `samples`.

Each sample has the form `[cumulativeHorizontalMeters, east, up, south]`. Horizontal distance starts at zero on each edge and increases strictly. The first and last positions must match the corresponding nodes. Roads that cross without sharing a node remain disconnected, as at an overpass or tunnel.

### Following a route

The exit node of each step must match the entry node of the next. A reverse step requires a bidirectional edge. Read its samples in reverse order and replace each cumulative distance with the edge's total horizontal length minus the original distance. At junctions, the first client will automatically follow `steps`.

In Pine Ridge, the main route climbs 8 m over the first 200 horizontal meters and descends 8 m over the next 200 m. The spur turns east at the summit and runs level for 100 m. The return route starts by traversing the descent in reverse. All three routes share the same geometry.

### Computing grade and distance

During authoring, remove elevation spikes and correct road heights on bridges and in tunnels while preserving genuine short climbs. Interpolate elevation linearly by horizontal distance between consecutive samples.

For each segment, let `run` be the change in cumulative horizontal distance and `rise` the signed change in elevation, both in meters.

- Grade in percent is `100 × rise / run`.
- Distance along the road is `sqrt(run² + rise²)`. Sum these lengths to obtain ride distance.

Road rendering, wheel placement, and physics use the same samples. Resistance smoothing affects only the commands sent to the trainer.

## Scenery

Use local coordinates in meters for each GLB. Translate its root to `positionM`. Index tiles by spatial location so several routes can share the same scenery.

The engine generates the default road surface. Keep trees and buildings clear of the roadway and align terrain with the shoulders. Detailed models, soft fog, and directional tree shadows shape the scene. The road network determines grade independently of the scenery.

## Geographic environments

A builder can supply map features separately from the rideable road network. Add this optional object to the manifest. The [route builders](../tools/geo/README.md) produce self-contained maps. Imported worlds load their own assets without contacting live GIS services.

```json
{
  "environment": {
    "kind": "geographic",
    "waterLevelM": 2,
    "attribution": "Example survey",
    "roadNames": [{"startM": 0, "name": "Lake Road"}],
    "bridges": [{"startM": 20, "endM": 60}],
    "tiles": [{"path": "terrain/0.json", "positionM": [0, 0, 0], "radiusM": 226.3}]
  }
}
```

Optional street details for geographic worlds

- Set `environment.sidewalkM` to a width from 0.6 to 6 metres for raised sidewalks on both sides of the road. It applies throughout the world except on bridges.
- A geographic **tile reference** may include `"facadeAtlas": "fronts.png"`. Supply a local PNG up to 4096 × 2048. For a quadrilateral building in that tile, add `"frontUV": [u0, v0, u1, v1]` to project a rectangle from the atlas onto the first edge of its ring. Coordinates run from 0 to 1 with the origin at the top left. The bottom edge goes from `[u0,v1]` at ring vertex 0 to `[u1,v1]` at vertex 1. Put the remaining two corners behind that face. Provide padding for mipmaps. The current renderer uses road elevation for these street-facing buildings and generates roofs and trim.
- The normal procedural buildings remain available if the PNG is missing or `?facades=off` is selected. The [local experiment](../tools/splats/README.md#street-mesh) uses a terrain tile and atlas. Static GLB restrictions are unchanged.

Each reference locates a tile by its center and horizontal bounding radius for streaming. Coordinates **inside** the tile are already in world meters. Do not add the tile center to them. Use distinct JSON paths for up to 10,000 tiles. The optional `roadNames` entries are ordered by increasing ride distance in meters from the start, including elevation change. Use these labels only when the distances apply to every route in that world.

An optional `bridges` array marks deck intervals in the same distance units. Each interval includes `startM` and excludes `endM`. Supply up to 10,000 non-overlapping intervals in ascending order with `0 ≤ startM < endM`. The renderer replaces roadside planting with a curb and guardrail and preserves lower terrain under each deck. Set the road elevation to the deck height in `roads.json`. These spans affect scenery only and must apply to all routes in the world.

A minimal grid with optional features looks like this. Real worlds should cover the whole road corridor, preferably with at least 265 m of surrounding terrain.

```json
{
  "x": -4, "z": -4, "step": 4, "cols": 3, "rows": 3,
  "heights": [1, 3, 4, 1, 3, 5, 1, 3, 6],
  "water": [[[-4,-4],[-2,-4],[-2,4],[-4,4]]],
  "trees": [[3, 3, 12, "conifer"]],
  "streets": [[[0,-4],[0,4]]],
  "buildings": [{"ring": [[1,-3],[3,-3],[3,-1],[1,-1]], "height": 5}]
}
```

- The northwest corner is `[x,z]`. Each row runs east, with rows advancing south. Supply exactly `rows × cols` finite heights, in the road's vertical datum. Each dimension spans 2–513 vertices. The sample interval `step` is 0.25–100 m. Adjacent tiles share their border samples.
- By default the renderer draws a horizontal plane at `waterLevelM`. Lower the submerged grid points below that level. For a dry world, set the plane below all terrain. Minimap water polygons use rings of `[x,z]` points.
- Set `environment.mappedWater` to `true` to disable the single plane and draw local water over the terrain grid. Supply a `cover` array in every terrain tile and keep `waterLevelM` below the entire map. Use `water` polygons for the minimap. This mode approximates water height from the mesh.
- Optional `cover` contains one integer per height in the same order. Codes are 0 unknown, 1 developed, 2 grass, 3 farmland, 4 forest, 5 sand, 6 rock, 7 ice, 8 water, 9 building and 10 road. Water cells use the northwest corner code.
- Each tree uses `[x,z,heightM,kind?]`. The renderer recognizes `conifer` and `deciduous`. Use up to 15,000 trees per tile. A building supplies a simple exterior footprint ring and a height above ground, in meters. Use up to 2,000 buildings per tile with at most 1,024 vertices per footprint.
- Street polylines are scenery. Rideable streets belong in `roads.json`. Keep the combined vertex count for street lines, water and building rings at or below 60,000 per tile.
- The client blends the terrain into a road bed and clears vegetation at the road. Grade and ride distance always come from the network. Heights at stacked roads, tunnel entrances and bridge decks need separate modeling. A missing tile can leave a visible gap while the road remains rideable.

### Custom terrain backgrounds

Set `environment.background` once for a geographic world. An individual entry in `environment.tiles` can override it with the same `background` field. The closest tile center within its horizontal radius wins. Ties follow manifest order. Tiles without an override inherit the world setting. Switching depends on the rider's position, so turning the camera or receiving a tile late does not change the selection.

```json
{
  "environment": {
    "kind": "geographic",
    "waterLevelM": -12000,
    "attribution": "Example survey",
    "background": {
      "kind": "relief", "path": "olympics.png",
      "x": -40800, "z": -11400, "step": 60,
      "baseM": 0, "scaleM": 10, "snowLineM": 1530
    },
    "tiles": [
      {"path": "terrain/0.json", "positionM": [0, 0, 0], "radiusM": 226.3},
      {"path": "terrain/1.json", "positionM": [320, 0, 0], "radiusM": 226.3,
       "background": {"kind": "panorama", "path": "sky/town.png", "yawDeg": 90}}
    ]
  }
}
```

- **Panorama** uses a full 360° × 180° equirectangular sRGB PNG. The top is the zenith. The center faces north by default and `yawDeg` rotates it clockwise. Use a 2:1 image.
- **Relief** uses an opaque PNG with 8-bit channels as a regional elevation grid. A grayscale image is sufficient for a single grid. The northwest pixel is at `[x, z]` in world meters. Samples advance east and rows advance south by `step` meters (1–1,000). Elevation equals `baseM + scaleM × red byte`, with `0 < scaleM ≤ 100`. Use the same vertical datum as the road. The renderer draws a distant terrain mesh around the rider. Optional `snowLineM` adds simulated snow to the regional slopes and the nearby ground. The road grade stays unchanged. See [Hurricane Ridge](https://huggingface.co/datasets/virtualbike/hurricane-ridge).
- An optional `rangeM` sets the drawing radius from 1,000 to 150,000 m. The default is 41,115 m. For a finer grid centred on the same pixel, supply `inset` with `step`, `baseM` and `scaleM`. The green channel supplies its elevation bytes. Its step must be smaller than the regional step. Both grids share the pixel at column width/2, row height/2. The renderer blends the two at the edge of the inset.
- Use relative `.png` paths inside the world, up to 4096 × 2048 pixels and 24 MiB per file. Include the images in the dataset and list their sources in `credits`. The offline packer follows both world and tile references. Old clients ignore these optional fields. A background does not disable a water plane. For dry terrain keep the plane below the ground.

## Publishing and loading on Hugging Face

### Prepare the dataset

Place the manifest, road file, scenery, and `README.md` in the dataset repository. Use the [dataset card](https://huggingface.co/docs/hub/datasets-cards) to document coordinates, sources, licenses, generation methods, previews, intended uses, and reusable source assets. Editable files can live in `source/`. Riders can skip that directory. Follow the [Hub storage and community reuse guidelines](https://huggingface.co/docs/hub/storage-limits).

### Pin a revision for each ride

1. Validate the repository identifier from the rider's URL. For the default branch, request `https://huggingface.co/datasets/<owner>/<world>/resolve/main/world.json`. Riders may also specify a known commit directly.
2. Read `X-Repo-Commit` from the successful response. If the header is missing, obtain the full commit hash from Hub metadata and fetch the manifest again at that commit.
3. Fetch all remaining files from `/datasets/<owner>/<world>/resolve/<commit>/<path>`. Key the cache by repository, full commit hash, and relative path. Discard temporary signed redirect URLs. Pick up new releases the next time the rider opens the world.

### Stream scenery

Validate the road network before prefetching tiles near the start and along the road ahead. Limit concurrent downloads, combine duplicate requests, and release GPU resources for distant tiles. Back off and retry when the Hub [rate limits requests](https://huggingface.co/docs/hub/rate-limits).

Use the default environment if scenery is missing. If road data is incomplete, block the start of the ride to avoid guessing grades. Riders should also be able to download a complete revision for offline use.

### Protect rider data

Keep ride records, account tokens, and private tracks near riders' homes out of public datasets. Strava uploads require separate authorization. Omit real-world GPS positions from activities in fictional worlds.

## Pre-release checks

- Open the same revision from a local directory, an offline archive, and the Hub. Compare route names, distances, grades, and scenery placement.
- Verify that invalid nodes, disconnected steps, illegal reverse travel, non-finite numbers, and unsafe asset paths are rejected before a ride starts.
- Update `main` during a ride and confirm that the active session keeps its original commit. Simulate a missing tile and a network outage. Trainer control should continue using the loaded road network.
- Include documentation and license records that let others reuse the dataset. Exclude source assets that cannot be redistributed.
