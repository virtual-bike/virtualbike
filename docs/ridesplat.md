# RideSplat corridors for VirtualBike

**English** · [简体中文](ridesplat.zh-CN.md) · [World format](world-format.md)

**VirtualBike keeps the roads, riders and DEM terrain.** [RideSplat](https://github.com/virtual-bike/RideSplat) can add a streamed roadside layer. Lake Washington and Hurricane Ridge use DEM by default. The separate Gaussian terrain previews remain available for comparison.

## Residential street experiment

Follow the [RideSplat build steps](https://github.com/virtual-bike/RideSplat/blob/main/docs/Corridor.md#residential-street-experiment) with a local KITTI 0039 model. Compare [the street at 54 m](http://127.0.0.1:5173/?world=karlsruhe-roadside&previewM=54) with [the same camera without splats](http://127.0.0.1:5173/?world=karlsruhe-roadside&previewM=54&roadside=off). The road follows the estimated camera path. A flat ground tile, trees and 34 approximate building footprints keep the scene usable when a page is missing. The reconstruction is for non-commercial use under KITTI’s CC BY-NC-SA 3.0 licence.

Set `"layer": "roadside"` on the index. Use sRGB colours and list the active slabs from near to far in each span. The renderer sorts points within each slab and draws slabs back to front. Opacity rises at 7–16 m of camera depth and falls at 54–72 m. Two reads may run concurrently. The next span can prefetch one extra page on the CPU. Leaving a span releases obsolete meshes. An index with no layer remains available to tools.

The 135.05 m demo retains 396,902 points across 10 pages and 14 spans. The index and data total 6,786,395 bytes, including 4.37 MB for the index and first five active pages. At peak, 315,108 active points use 20.28 MB for GPU parameter textures alone. At this sample density, a 77.80 km route would take 3.91 GB for the roadside layer. Density on real lake and mountain roads is unknown.

With Vite running locally and Playwright Chromium installed, run `node tools/geo/roadside-check.mjs`. On the test machine, four cameras at 151 positions each matched full-scene draw-list coverage with at most six pages mounted. This checks availability on localhost. It does not measure image quality, slow networks or frame rate. Doorways can overlap, roofs have gaps and parked cars can leave fragments. The near-straight test street cannot validate curved routes or global transparency sorting.

## Ride a terrain horizon

After local installation, preview [Lake Washington at 70.3 km](http://127.0.0.1:5173/?world=lake-washington-ridesplat&previewM=70300) or [Hurricane Ridge at 30.85 km](http://127.0.0.1:5173/?world=hurricane-ridge-ridesplat&previewM=30850). Append `&horizon=off` to compare the base scenery. The horizon covers the full route. The base background remains available during loading and on failure. Changing routes releases the model.

Set `"layer": "horizon"` on the index, with a single page and one span covering the entire route. Use linear RGB in world coordinates. The shader fades splats in from 135 to 215 m and compresses depth for peaks tens of kilometres away. VirtualBike retains riders, roads, nearby trees and water.

Set `WORLD` to the local directory of either published survey. Use RideSplat's CUDA environment with pyproj installed. Ensure the output parent exists. The first command downloads [Mapzen elevation tiles](https://registry.opendata.aws/terrain-tiles/). Omit `--fetch` for an existing cache and retain the [source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

```sh
python3 tools/geo/horizon.py "$WORLD" .local/far/fit --fetch
python3 ../RideSplat/tools/train_horizon.py .local/far/fit --steps 2400
node tools/geo/horizon-world.mjs "$WORLD" .local/far/fit .local/worlds/my-horizon
```

Measured elevations drive the terrain. Snow, forest colours and light are synthetic. Each fit used 176 synthetic training views and 16 validation views. The horizon and index total 10.40 MB for 608,601 lake points and 10.81 MB for 632,272 ridge points. Roads and nearby scenery are separate. These sizes only apply to distant terrain.

## Ownership and coverage

VirtualBike owns the coordinate frame, roads, route direction, rider, collision, distance, grade, trainer control, weather and fallback scenery. A broken or missing visual layer must leave the entire ride usable. RideSplat owns image registration, training, deduplication, quantization and page placement. The exporter currently requires already trained and aligned inputs.

Cover every metre visible from the supported cycling camera. The same mountain range or opposite lakeshore can be visible in hundreds of spans. Store it once and reference its page repeatedly. Each span can also include street or forest pages. Keep the moving water surface, sky and rideable deck in the base world. Avoid baking duplicate surfaces, cars or riders. A reverse ride or a camera outside the calibrated envelope needs its own validation. Use the base world for unsupported views.

## Wire format

Keep world version `0.1`. Add the optional field `"rideSplat": "ridesplat/index.json"` to the matching object in `routes`. Old clients ignore it. All asset paths are relative to the world root. Include sources and redistribution rights in the world's `credits`. This example shares page 0 across two spans.

```json
{
  "version": 1, "routeId": "outbound", "lengthM": 200, "loop": false,
  "pages": [
    {"path": "ridesplat/0.rsp", "count": 150000, "positionM": [0, 0, 0], "rotation": [0, 0, 0, 1]},
    {"path": "ridesplat/1.rsp", "count": 500000, "positionM": [0, 0, 0], "rotation": [0, 0, 0, 1]},
    {"path": "ridesplat/2.rsp", "count": 500000, "positionM": [0, 0, -100], "rotation": [0, 0, 0, 1]}
  ],
  "spans": [{"endM": 100, "ids": [0, 1]}, {"endM": 200, "ids": [0, 2]}]
}
```

- The route ID must match. Use cumulative **3D ride metres** from the start, within 1 cm of the route length. Rebuild the index after any route change. Equal lengths alone cannot verify alignment.
- Each span starts at the previous end, initially zero. The next span owns the boundary. The last includes the finish. No gaps or empty spans. `loop` controls wraparound prefetch only. IDs index the page array from zero.
- Apply the unit quaternion `rotation` in **xyzw** order to page-local coordinates and axes, then add `positionM` in world metres [east, up, south]. Include any source basis conversion exactly once. Both source and target must already use metres.
- Maximum index size 4 MiB, 10,000 pages and 10,000 spans. Up to 8 distinct pages per span, 1 million points per page and 1.5 million active points. Existing 24 MiB file and 100/150 MiB archive limits still apply. Stream large worlds from a directory or a pinned Hub revision.
- Each RSP1 file uses little-endian numbers. Start with ASCII `RSP1`, uint32 count N, then two float32 triples for per-axis minimum and maximum natural log of scale. Each consecutive group of up to 256 records starts with two float32 triples for local XYZ minimum and maximum. Each record stores 3 × uint16 XYZ, 3 × uint8 log scale, RGBA8 and 4 quaternion bytes in **wxyz** order. Decode each quantized field by linear interpolation over its bounds, exponentiate log scales and normalize quaternion components after subtracting 128. Total bytes equal `32 + 24 × ceil(N/256) + 17 × N`.

## Verify both checkouts

From VirtualBike with Node 22.18+ and a sibling RideSplat checkout, run the following commands.

```sh
npm test
node tools/geo/ridesplat-check.mjs
node tools/geo/ridesplat-check.mjs ../RideSplat .local/worlds/lake-washington-loop
```

The last command needs a local world. The check creates temporary synthetic pages for the first route, exports them through RideSplat, reads every page and compares the original road samples. The [reader](../src/ridesplat.ts) exposes `openRideSplat(course)`, `at(s)` and `read(id)`. An absent reference yields undefined. Handle index or page errors separately from road loading. Prefetch returns only the new IDs of the next span.

| Published route tested | Distance | 100 m spans | Synthetic pages | At finish |
| --- | ---: | ---: | ---: | --- |
| [Lake Washington](https://huggingface.co/datasets/virtualbike/lake-washington-loop) | 77,799.07 m | 778 | 779 | Prefetch the first span |
| [Hurricane Ridge](https://huggingface.co/datasets/virtualbike/hurricane-ridge/tree/a71598d62960c73fa5aab5f0f16860c3c3a03c6c) | 30,865.89 m | 309 | 310 | Stop prefetching |

These checks exercise the real road geometry with synthetic scenery. See the [RideSplat capacity estimate](https://github.com/virtual-bike/RideSplat/blob/main/docs/Corridor.md) for the separate 135 m reconstruction experiment.

## Next acceptance test

Use 1–2 km of continuous, authorized imagery per terrain type. Include a shoreline, bridge, houses and occluding trees around the lake. Include a tunnel exit, switchback and snow skyline in the mountains. Verify camera registration and contact shadows against held-out photos. During a 60 km/h descent, seek and simulate a missing page. Measure first frame, transfer per kilometre, frame-time percentiles, RAM and VRAM through repeated laps. Check for cross-page sorting errors, late loads after seeks and stale GPU allocations. Check the loop seam and the final climb separately.
