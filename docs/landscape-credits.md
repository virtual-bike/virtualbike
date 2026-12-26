# Landscape assets

The new landscape files in `public/art/` use [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) sources. The baked foliage atlases are released under the same terms.

## Vegetation

[Roadside trees](trees.md) combine instanced models, layered canopies and branch geometry. Distant trees use crossed planes from the canopy atlas. Grass, flower spikes, daisies, ferns and small shrubs near the road use procedural geometry in [planting.ts](../src/planting.ts). The planting pattern follows absolute distance along the route so tile boundaries do not reset it.

The two historical atlases below contain orthographic renderings of tevy v1 LOD0 models, lit with hemisphere, sun and rim lights. Each has four columns and two rows. The entries follow texture coordinates from left to right, starting with the **bottom** row.

- `canopy.webp` uses 512 × 1024 tiles. [Aspen](https://tevy.dev/models/aspen), [Silver Birch](https://tevy.dev/models/silver-birch), [Scots Pine](https://tevy.dev/models/scots-pine), [Norway Spruce](https://tevy.dev/models/norway-spruce), [Young Norway Spruce](https://tevy.dev/models/young-spruce), [Sugar Maple](https://tevy.dev/models/sugar-maple), [Common Juniper](https://tevy.dev/models/juniper-shrub), [Grey Alder](https://tevy.dev/models/grey-alder).
- `understory.webp` is retained as an artist reference and is no longer loaded by the renderer. It uses 512 × 512 tiles. [Meadow Grass Patch](https://tevy.dev/models/meadow-grass-patch), [Lupine Clump](https://tevy.dev/models/lupine-clump), [Wildflower Patch](https://tevy.dev/models/wildflower-patch), [Heather Clump](https://tevy.dev/models/heather-clump), [Lady Fern](https://tevy.dev/models/lady-fern), [Wild Grass Clump](https://tevy.dev/models/grass-clump), [Bracken Fern](https://tevy.dev/models/bracken-fern), [Hazel Shrub](https://tevy.dev/models/hazel-shrub).

## Ground and railings

[Poly Haven](https://polyhaven.com/license) provides the 1K diffuse textures.

- `grass_ground.jpg` comes from [Grass Ground](https://polyhaven.com/a/grass_ground).
- `fine_grained_wood.jpg` comes from [Fine Grained Wood](https://polyhaven.com/a/fine_grained_wood).
