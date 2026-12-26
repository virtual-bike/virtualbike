# Asset credits

VirtualBike contributors release the original project artwork and Pine Ridge data under [CC BY 4.0](../LICENSE-ART). Credit “VirtualBike contributors” and link to the [source repository](https://github.com/yzh119/virtualbike). The procedural generator and application code use [Apache-2.0](../LICENSE).

| Files in public/art | Source | Terms |
| --- | --- | --- |
| aurora.png, spruce.png, verge.png | Original mountain panorama and vegetation textures generated with OpenAI ImageGen for this project | CC BY 4.0 to the extent copyright applies |
| northwest/shore.png, northwest/maple.png | Original illustrated lakeshore and tree artwork generated with OpenAI ImageGen for this project | CC BY 4.0 to the extent copyright applies |
| northwest/leafy-grass.jpg | [Poly Haven Leafy Grass](https://polyhaven.com/a/leafy_grass), 1K diffuse | CC0 |
| canopy.webp, crowns.webp, understory.webp, fine_grained_wood.jpg, grass_ground.jpg | [Vegetation models, texture sources and processing](landscape-credits.md) | CC0 |
| cyclist.glb | [tevy Cyclist v1, LOD0](https://tevy.dev/models/cyclist) | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| road-bicycle.glb | [tevy Road Bicycle v1, LOD0](https://tevy.dev/models/road-bicycle) | CC0 |
| asphalt_01.jpg | [Poly Haven Asphalt 01](https://polyhaven.com/a/asphalt_01), 1K diffuse | [CC0](https://polyhaven.com/license) |
| rocky_terrain_03.jpg | [Poly Haven Rocky Terrain 03](https://polyhaven.com/a/rocky_terrain_03), 1K diffuse | CC0 |
| mossy_rock.jpg | [Poly Haven Mossy Rock](https://polyhaven.com/a/mossy_rock), 1K diffuse | CC0 |

The renderer fits the jersey, bib and shoes to the shipped cyclist mesh and refines its limb geometry when it loads. The helmet shell and mirrored shield are original procedural models. The vertex groups in [kit.ts](../src/kit.ts) follow the exact LOD0 vertex order. Rebuild the group table if replacing or re-exporting the cyclist. The rider pose, pedal animation, and joint constraints are computed at runtime. The browser renders the panoramic background behind a three-dimensional foreground.

The UI uses Inter and Barlow Condensed under the SIL Open Font License and Lucide icons under the ISC and MIT licenses. Three.js provides the GLTF loader, Meshopt decoder, and Basis Universal transcoder. The bicycle uses the [meshoptimizer](https://github.com/zeux/meshoptimizer) simplifier under the MIT license. See the installed packages for license notices. No Ride with GPS track or private ride data is bundled.

The optional Seattle builder documents [geographic data sources and reuse terms](../tools/geo/README.md#data-provenance-and-reuse). Generated maps have their own credits.
