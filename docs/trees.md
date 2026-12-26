# Roadside trees

The tree artwork in `public/art/trees/` is based on tevy v1 LOD0 assets released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The derived models and texture bakes are available under the same terms. All four files ship locally.

| File | Source | Use |
| --- | --- | --- |
| `aspen.glb` | [tevy Aspen](https://tevy.dev/models/aspen) | 2,767 triangles for the wood and 4,706 for the leaves |
| `young-spruce.glb` | [tevy Young Norway Spruce](https://tevy.dev/models/young-spruce) | 1,387 triangles for the wood and 5,872 for the needles |
| `layers.webp` | Orthographic renders of the two derived models | Intermediate canopy and shadow silhouettes |
| `bark.webp` | [tevy Norway Spruce](https://tevy.dev/models/norway-spruce) | 512 × 512 color texture derived from the trunk material |

## Geometry and textures

The offline conversion used glTF Transform 4.5.1 and meshoptimizer 1.3.0. Both meshes retain the original embedded KTX2 base colors, alpha masks, bark normals and vertex shading. The conversion removed the wind attribute and foliage normal maps, baked wood color factors into vertex colors, and combined trunks and branches into a single draw per species. The exported models use meshopt compression and quantized attributes.

The aspen preserves all 2,353 leaf clusters. Each bent strip was reduced to a quad using the four outer UV corners. Wood simplification used a target ratio of 0.57 for the trunk and 0.26 for branches, with a maximum relative error of 0.014. The spruce retains its original triangle count.

The canopy atlas has four columns and two rows of 448 × 768 pixels. Aspen occupies the lower row and spruce the upper row in UV space. Each row contains front and back half-depth renders seen from positive Z, followed by the same pair seen from positive X. Only the foliage is rendered. The solid tapered trunks and branches are built separately. This lets the renderer offset the slices in depth while preserving the tree's rotation, lean, width and tint.

## Runtime budget

The renderer selects up to eight trees within 30 meters of the rider, or four in Eco mode. Closer trees receive preference with a small bias toward retaining the current selection. Screen-space dithering blends the two representations over roughly half a second. Up to three extra trees can fade out at once, or two in Eco mode. The two species share four instanced draws for the entire route. Intermediate meshes cast shadows at all distances, including during the blend, and remain usable when a model fails to load.

## Original GLB checksums

| Source | SHA-256 |
| --- | --- |
| Aspen | `28eee34f667fefcfcedbc8952ee29d9d40845d1b01f3438501d07ddf1c6eaefc` |
| Young Norway Spruce | `13b6e8804fca9fc62bac48634dc8978c49855c692ecefdf03f7d69ebc6739fe3` |
| Norway Spruce | `63d364cdec9bbcef366c25ed0397d17f3cff57d3e62cf8aff2ce06fc987fbbf7` |
