---
pretty_name: VirtualBike Pine Ridge Test Course
license: cc-by-4.0
tags:
  - 3d
  - gltf
  - virtualbike
---

# Pine Ridge Test Course

Pine Ridge is a synthetic world for testing cycling simulators, 3D loaders, and map authoring tools. It contains no real GPS coordinates, rider tracks, or external dependencies.

The dataset is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit VirtualBike contributors when reusing these files.

## Routes

Start with [world.json](world.json). The manifest uses Chinese display names. The route IDs below identify the same routes in any language.

Each sample in [roads.json](roads.json) follows `[cumulativeHorizontalMeters, east, up, south]`. From the origin, ride north along negative Z for 200 horizontal meters to reach the summit, 8 m above the start. Continue north downhill or turn east onto a flat gravel spur.

| Route ID | Route | Horizontal distance | Approximate road distance | Grades in order |
| --- | --- | ---: | ---: | --- |
| `crossing` | Cross Pine Ridge | 400 m | 400.32 m | +4%, −4% |
| `view` | Ride to the lookout | 300 m | 300.16 m | +4%, 0% |
| `return` | Cross Pine Ridge in reverse | 400 m | 400.32 m | +4%, −4% |

## Scenery

[pines.glb](pines.glb) is a self-contained glTF 2.0 tile with three low-poly pine trees. Its origin is 7 m west of the summit. To rebuild the tile, run this command from the world directory.

```sh
python3 source/pines.py
```

The client reads only the data files. Set `tiles` to `[]` in the manifest to verify that removing scenery leaves ride results unchanged.

## Limitations

This example tests file structure and road connectivity. The summit and junction have deliberately sharp transitions. Use a smoother course to evaluate road realism, visual quality, or trainer control.
