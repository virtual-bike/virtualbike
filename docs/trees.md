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

## Photoreal preview

Open [the local comparison](http://127.0.0.1:5173/compare.html#photo) with the development server running and the Lake Washington and Hurricane Ridge worlds installed. The left side uses the foliage preview. The right side adds `?photoreal=on`, which also works on a single ride. The preview position is for inspection. Starting a ride returns to the route start.

The preview uses the original tevy v1 LOD0 [Silver Birch](https://tevy.dev/models/silver-birch) and [Norway Spruce](https://tevy.dev/models/norway-spruce) models and a shared [Kloofendal HDR sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky). These CC0 files total 14.84 MB and load only in this mode. They are reusable scenery assets. The sky and trees do not document the local species or weather at the selected station.

Up to 18 detailed trees within 46 m share instanced draws, with three slots for fading. At the midpoint of the transition the detailed tree takes over shadow casting from its layered canopy. Power saver keeps the four-tree limit, skips screen-space contact shading and uses the standard resolution budget.

## Photoreal 预览

启动开发服务器并安装华盛顿湖和 Hurricane Ridge 地图后，打开[本地对比页](http://127.0.0.1:5173/compare.html#photo)。左侧是上一版植被，右侧是 Photoreal。单独骑行时也能通过 `?photoreal=on` 开启。预览位置只用于观察画面，开始骑行后会回到路线起点。

实验版使用 tevy v1 LOD0 白桦、挪威云杉和 Kloofendal 实拍 HDR 天空。三份 CC0 素材共 14.84 MB，仅在此模式加载。各条路线共用素材，树种和天气是模拟效果。

骑手周围 46 米内最多显示 18 棵高精度树木，另留三个过渡位置。切换到高精度模型的进度过半时，投影也切换到新模型。省电模式保留四棵高精度树木的上限，关闭屏幕空间接触阴影并使用原有分辨率预算。
