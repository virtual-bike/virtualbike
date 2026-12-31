# 路面与住宅立面对比

[English](README.md#street-mesh) · [本地对比页](http://127.0.0.1:5173/compare.html#mesh)

**A · 华盛顿湖路面**　沥青路面默认加载约 2.32 MB 的共享法线和粗糙度贴图。在地图链接后加 `&pavement=off` 可对比原版。沥青来自 [Poly Haven](https://polyhaven.com/a/asphalt_01)，裂缝、补丁和路边碎屑由程序生成。路线、坡度和 DEM 远景沿用原版。

**B · 德国住宅街**　按[原始数据目录说明](README.md#rebuild)准备 KITTI 0039 第 20–207 帧的左相机照片、激光雷达扫描、OXTS 定位姿态和标定文件。安装 NumPy、SciPy 和 opencv-python-headless 后，在 VirtualBike 根目录运行以下命令。请使用新的输出目录。

```sh
python3 tools/splats/street_mesh.py .local/worlds/karlsruhe-mesh
node tools/geo/check.mjs .local/worlds/karlsruhe-mesh
node skills/virtualbike-map-builder/scripts/pack-world.mjs .local/worlds/karlsruhe-mesh .local/karlsruhe-mesh.vbike
npm run dev
```

脚本在 CPU 上按 10 米区间估算墙面位置，将 188 帧扫描中的遮挡信息用于筛选 94 张照片的投影，输出一张 3968 × 1072 图集。约 92.6% 的立面像素通过深度筛选，其余使用估计的墙面颜色。该比例只反映影像覆盖。车辆残影和光照接缝仍可能存在，建筑分界、屋顶、花坛、人行道和道路均为估算或合成。样例仅限本地非商业试验，请保留 [KITTI 署名和 CC BY-NC-SA 3.0 许可](README.md#data-and-rights)。

[组合试骑](http://127.0.0.1:5173/?world=karlsruhe-mesh&pavement=scan&previewM=54)可以直接查看两项效果。开发服务器中的[对比页](http://127.0.0.1:5173/compare.html#mesh)同时渲染两个视角，拖动分隔线即可比较。Splat 对比需要本地安装 `karlsruhe-roadside`，两版的建筑和路肩也有差异。
