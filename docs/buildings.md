# Pacific Northwest buildings

The geographic renderer fills each mapped footprint with a procedural building. The outline and position come from the world tile. Building height is supplied by the author. The [Seattle builder](../tools/geo/README.md) estimates it from footprint area. Architecture, materials, entrances and landscaping are artistic interpretations.

| Family | Roof | Street details |
| --- | --- | --- |
| Craftsman | Medium gable | Painted clapboards, broad trim, covered entry, chimney |
| Tudor | Steep gable | Timber framing, narrow panes, dark shutters |
| Ranch | Low hip | Wide picture windows, pale siding, low porch |
| Cedar | Single slope | Vertical cedar, dark metal frames, broad glazing |
| Brick court | Flat | Staggered brickwork, cream trim, alternating balconies |
| Lake flats | Flat | Cedar accent panels, wide glazing, planted balconies |

## Authoring

Use the [world format](world-format.md) with a ring of local X and Z coordinates in meters and a positive height. Each building belongs to one tile. Keep the full perimeter together at tile boundaries. Use a simple polygon in either winding. Rings can be concave. Courtyard holes are unsupported.

The implementation in [buildings.ts](../src/buildings.ts) assigns one of the first four styles to buildings below three estimated stories and one of the last two to taller buildings. It estimates story count by rounding height divided by 3.2 m. It uses the first corner as a stable seed. Reordering corners can change the design.

Each roof follows planes aligned to the longest wall. The renderer clips triangulated footprints at the intersections of the roof planes. Small dormers and chimneys appear on suitable street-facing gables. Adjacent walls share a common level for their windows. Foundations extend down to account for local relief.

## Performance and testing

The renderer generates a single mesh and one material per populated tile. The material draws glass, trim, blinds and siding. Within about 35 m of the route, eligible walls gain modeled sills, fascia, balconies and entrances until the tile's detail budget is reached. Low shrubs share the vegetation batch. Distant buildings retain their silhouettes and window patterns.

Run `node --test tests/buildings.test.mjs` to check all six families on synthetic sites. The tests cover repeatability, level of detail, footprint area, both windings and clearance at road edges.
