# Asset credits

VirtualBike contributors release the original project artwork and Pine Ridge data under [CC BY 4.0](../LICENSE-ART). Credit “VirtualBike contributors” and link to the [source repository](https://github.com/yzh119/virtualbike). The procedural generator and application code use [Apache-2.0](../LICENSE).

| Files in public/art | Source | Terms |
| --- | --- | --- |
| aurora.png, spruce.png, verge.png | Original mountain panorama and vegetation textures generated with OpenAI ImageGen for this project | CC BY 4.0 to the extent copyright applies |
| northwest/shore.png, northwest/maple.png | Original illustrated lakeshore and tree artwork generated with OpenAI ImageGen for this project | CC BY 4.0 to the extent copyright applies |
| northwest/leafy-grass.jpg | [Poly Haven Leafy Grass](https://polyhaven.com/a/leafy_grass), 1K diffuse | CC0 |
| canopy.webp, understory.webp, fine_grained_wood.jpg, grass_ground.jpg | [Vegetation models, texture sources and processing](landscape-credits.md) | CC0 |
| kloofendal_48d_partly_cloudy_puresky_2k.hdr | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, Poly Haven, 2K HDR | CC0 |
| trees/silver-birch.glb, trees/norway-spruce.glb | tevy v1 LOD0 [Silver Birch](https://tevy.dev/models/silver-birch) and [Norway Spruce](https://tevy.dev/models/norway-spruce) | CC0 |
| trees/ | [Roadside tree models, bark and canopy layers](trees.md) | CC0 |
| racer.glb | [VirtualBike road rider](../tools/rider/README.md) derived from [MakeHuman HM08](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.md) and [tevy Cyclist v1, LOD0](https://tevy.dev/models/cyclist) | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| road-bicycle.glb | [tevy Road Bicycle v1, LOD0](https://tevy.dev/models/road-bicycle) | CC0 |
| asphalt_01.jpg, asphalt_01_nor_gl.jpg, asphalt_01_arm.jpg | [Poly Haven Asphalt 01](https://polyhaven.com/a/asphalt_01), 1K diffuse, OpenGL normal and ambient occlusion / roughness / metallic | [CC0](https://polyhaven.com/license) |
| rocky_terrain_03.jpg | [Poly Haven Rocky Terrain 03](https://polyhaven.com/a/rocky_terrain_03), 1K diffuse | CC0 |
| mossy_rock.jpg | [Poly Haven Mossy Rock](https://polyhaven.com/a/mossy_rock), 1K diffuse | CC0 |

The athlete and kit are fitted offline. The game adds the procedural helmet, mirrored shield and [fabric shader](../src/kit.ts). The rider pose, pedal animation and joint constraints are computed at runtime. The browser renders the panoramic background behind a three-dimensional foreground.

The UI uses Inter and Barlow Condensed under the SIL Open Font License and Lucide icons under the ISC and MIT licenses. Three.js provides the GLTF loader, Meshopt decoder, and Basis Universal transcoder. The rider and bicycle use the [meshoptimizer](https://github.com/zeux/meshoptimizer) simplifier under the MIT license. See the installed packages for license notices. No Ride with GPS track or private ride data is bundled.

The optional Seattle builder documents [geographic data sources and reuse terms](../tools/geo/README.md#data-provenance-and-reuse). Generated maps have their own credits.

## Native landscape materials

The native package includes these [Poly Haven CC0](https://polyhaven.com/license) assets in `native/art`. The building and walkway layouts are simulated.

| Asset | Maps | Authors |
| --- | --- | --- |
| [Brick Wall 001](https://polyhaven.com/a/brick_wall_001) | diffuse and OpenGL normal, 1K | Dimitrios Savva, Rob Tuytel |
| [Concrete Floor 02](https://polyhaven.com/a/concrete_floor_02) | diffuse and OpenGL normal, 1K | Rob Tuytel |
| [Grass Ground](https://polyhaven.com/a/grass_ground) | OpenGL normal, 1K | Charlotte Baglioni |
| [Evening Road 01 (Pure Sky)](https://polyhaven.com/a/evening_road_01_puresky) | HDR, 1K | Sergej Majboroda, Jarod Guest |
| [Kloofendal Overcast (Pure Sky)](https://polyhaven.com/a/kloofendal_overcast_puresky) | HDR, 1K | Greg Zaal |

## Lake Washington relief

The [bundled elevation grid](../public/terrain/washington.png) was resampled from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on 2026-12-27. US 3DEP, GMTED2010 and SRTM data courtesy of the U.S. Geological Survey. ETOPO1 data from NOAA. See the [regional source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). The grid represents elevation. Vegetation colour, rock and snow are simulated.

## Geographic mode

[OpenFreeMap](https://openfreemap.org/) serves vector tiles from [© OpenMapTiles](https://openmaptiles.org/) with data from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) provide elevation. See [data sources and regional credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). The browser decodes vector data with [@mapbox/vector-tile](https://github.com/mapbox/vector-tile-js) and [pbf](https://github.com/mapbox/pbf). These third-party geographic datasets are fetched on demand and retain their own licenses.
