# Adding higher-resolution regional data

Use the existing global builder for ordinary routes. Follow this guide when local survey data would improve a specific area. Work from the VirtualBike checkout root. Keep regional acquisition and authoring in `tools/geo/`. A new map should load through the existing world format without adding a route-specific branch to the game.

## Decide which inputs can support the requested result

1. Inspect the supplied GPX or authorized export for segment breaks, coordinate order, missing heights, direction, repeated lead-ins, and actual closure. Preserve open routes. A location or link to a Strava activity may need the owner's available GPS stream. Never invent the omitted part of a private track.
2. Check coverage across the full buffered corridor before committing to a large download. For a new provider, prove the coordinate transform, terrain and feature placement on a representative short section first. Include a bridge or shoreline when relevant.
3. Record source URL, version or retrieval date, bounds, resolution, units, vertical datum, license and attribution per layer. Choose a local ground DEM or surveyed road profile when available. For broader coverage, evaluate [Mapzen terrain](https://registry.opendata.aws/terrain-tiles/) and [OpenStreetMap extracts](https://download.geofabrik.de/). Verify the provider permits the intended acquisition and reuse. A browser tile endpoint does not imply permission to bulk mirror it.
4. Prefer mapped hydrography, road centerlines, building footprints and canopy points. Where only land cover exists, distribute vegetation deterministically by habitat. Record inferred heights and species. Model distinctive landmarks with optional, licensed static GLBs under the client limits in [the format](../../../docs/world-format.md).

## Separate reusable algorithms from Seattle assumptions

| Existing code | Reuse | Replace or verify |
| --- | --- | --- |
| `tools/geo/sources.py` | Request cache, offline errors, paginated feature reads, windowed DEM access | EPSG 26910, USGS project naming, ArcGIS field names, unit conversions and source URLs |
| `tools/geo/build.py` and `loop.py` | Shared CLI, GPX parsing, open and closed route selection | Keep provider-specific configuration out of the CLI |
| `tools/geo/worldwide.py` and `global_tiles.py` | Geodesic clipping, local projection, block processing, elevation and vector tiles | Choose an appropriate survey projection, replace the layer inputs and check elevations against the road |
| `tools/geo/geometry.py` | Shared feature placement, bridge alignment, road labels, network and manifest | Supply processed canopy points in local metres and provider-specific credits |
| `tools/geo/seattle.py` and `osm.py` | DEM window overlap, deck repair and regional OSM extract handling | Route selection, lake names, named trails, local extract, units, output datum and licenses |
| `src/atlas.worker.ts` | Reference for online tile decoding and classification | Its transient 256 m tiles are separate from the offline build |

## Implementation sequence

- Transform WGS84 longitude and latitude with explicit axis order into one suitable metric frame. Subtract a shared origin. Local coordinates are `[east, up, south]` in metres. Reproject rasters and vectors consistently, align vertical datums and verify a known crossing or shoreline against the projected track.
- For a Lake Washington style build, select 320 m cells touching a 360 m corridor. The reference groups 4 × 4 cells and reads each window with a one-pixel halo. A grid at 4 m spacing has 81 × 81 vertices including both borders. Sample shared vertices identically. Check nodata before smoothing. Use a separate cache namespace per provider and snapshot.
- Resample the road by horizontal distance, starting around 2 m intervals. Review the source profile alongside DEM samples. Correct bridges, tunnels and spikes from credible anchors, keep genuine climbs, and report the interpolated fraction. Apply cyclic filtering only to closed laps. Inspect the join for duplicate samples, abrupt grades and direction reversals.
- Emit `roads.json` with connected nodes and ordered edges. Each sample is `[horizontalDistanceOnEdge, x, y, z]`. Reset distance to zero on each edge and match both endpoint nodes exactly. Use cumulative **3D ride distance** for street names and bridge spans. A bridge flag changes roadside rendering. Its deck elevation still comes from road samples.
- Write terrain in world coordinates, row-major from northwest toward the east and south. The manifest tile position identifies the streaming center. Place scenery once across tile boundaries, keep the road clear and avoid planting inside footprints or water. Separate rideable roads from decorative street lines.
- The survey renderer supports one horizontal water plane. For a dry area set it below all ground. For one lake use a supported surface level, lower submerged terrain and include shoreline polygons for the minimap. For multiple water levels use `environment.mappedWater` with the documented land cover mask, as in `worldwide.py`. Water follows the local grid, so inspect steep banks and report visible approximations.
- Write `world.json` last, with the actual origin, datum, ID, ordered steps, asset references, attribution and credits. Store no tokens, local paths or private activity metadata. Preserve any attribution required in the rendered view. Test the region with disconnected steps, missing elevations, adjacent tile borders and a representative bridge or steep section. Rebuild from cache and compare the resulting metrics.

Return to **Verify and deliver** in [the skill](../SKILL.md). If a source is unavailable, distinguish what was measured, approximated or omitted and identify the specific missing dataset or permission.
