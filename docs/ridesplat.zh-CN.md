# VirtualBike 的 RideSplat 路线格式

[English](ridesplat.md) · **简体中文** · [世界格式](world-format.md)

**VirtualBike 负责道路、骑手和 DEM 地形。** [RideSplat](https://github.com/virtual-bike/RideSplat) 可按里程加载路边实景。华盛顿湖和 Hurricane Ridge 默认采用 DEM，另保留高斯远景实验供对比。

## 住宅街试验

使用 KITTI 0039 本地模型，按 [RideSplat 生成步骤](https://github.com/virtual-bike/RideSplat/blob/main/docs/Corridor.zh-CN.md#住宅街试验)安装样例。对比[骑到 54 米时的实拍中景](http://127.0.0.1:5173/?world=karlsruhe-roadside&previewM=54)和[同机位基础模型](http://127.0.0.1:5173/?world=karlsruhe-roadside&previewM=54&roadside=off)。道路按相机轨迹估算。基础场景提供平地、树木和 34 个估算的建筑轮廓，缺块时仍然可骑。KITTI 重建场景采用 CC BY-NC-SA 3.0 许可，仅限非商业使用。

在索引中指定 `"layer": "roadside"`，使用 sRGB 颜色，每段按从近到远的顺序列出数据块。渲染器在块内逐点排序，块间从远到近绘制。按相机深度在 7–16 米淡入，54–72 米淡出。最多并发读取两块，CPU 可额外预取下一段的一块。离开区间时释放已退出的模型。未指定图层的索引仍可供工具读取。

这段 135.05 米样例保留 396,902 个点，分为 10 块、14 个里程区间。实拍层和索引合计 6,786,395 字节，其中索引和起点的 5 个活动块共 4.37 MB。峰值有 315,108 个活动点，仅 GPU 参数纹理占 20.28 MB。按此密度线性估算，77.80 公里路线的中景层约需 3.91 GB。实际湖岸与山路的数据密度尚待测量。

启动本地 Vite 并安装 Playwright Chromium 后，运行 `node tools/geo/roadside-check.mjs`。本机四种相机各采样 151 个位置，同时挂载最多 6 块。与加载全部数据相比，未漏掉应提交绘制的点。此测试只检验本机加载覆盖，无法衡量画质、弱网表现或帧率。门窗仍有重影，屋顶有缺口，停车带可能残留车辆碎片。近直线路段无法验证弯道与跨块透明排序。

## 地形远景试骑

本地安装后可预览[湖岸 70.3 km](http://127.0.0.1:5173/?world=lake-washington-ridesplat&previewM=70300)和[雪山 30.85 km](http://127.0.0.1:5173/?world=hurricane-ridge-ridesplat&previewM=30850)。在链接末尾加 `&horizon=off` 可对比原版。远景覆盖整条路线。加载期间或出错时保留基础背景，切换路线后释放上一份模型。

在里程索引顶层设置 `"layer": "horizon"`，使用覆盖全程的一个路段和一个数据块。颜色使用线性 RGB，模型采用世界坐标，135–215 米逐渐显现。渲染器压缩深度以显示数十公里外的山脉。骑手、道路、近处树木和水面仍由 VirtualBike 绘制。

将环境变量 `WORLD` 设为已下载的公开版华盛顿湖或 Hurricane Ridge 地图目录。使用 RideSplat 的 CUDA 训练环境并安装 pyproj。新建输出目录时请确保父目录存在。首次采集 [Mapzen 高程瓦片](https://registry.opendata.aws/terrain-tiles/) 使用 `--fetch`，缓存齐备后可省略。请保留[数据来源](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。

```sh
python3 tools/geo/horizon.py "$WORLD" .local/far/fit --fetch
python3 ../RideSplat/tools/train_horizon.py .local/far/fit --steps 2400
node tools/geo/horizon-world.mjs "$WORLD" .local/far/fit .local/worlds/my-horizon
```

地形取自真实高程。积雪、森林颜色和光照由程序合成，每个模型用 176 个合成机位训练，另留 16 个机位验证。华盛顿湖为 608,601 点、10.40 MB，Hurricane Ridge 为 632,272 点、10.81 MB。该体积只包括远景和索引，不包括道路和近景，也不代表现场影像重建所需的容量。

## 分工与覆盖范围

VirtualBike 负责世界坐标、道路、骑行方向、骑手、碰撞、里程、坡度、骑行台控制、天气和基础场景。实景缺失或损坏时，全程仍应可骑。RideSplat 负责影像配准、训练、去重、量化和数据块定位。当前导出器要求输入已经训练并标定好。

目标是让支持的骑行视角每一米都有实景。雪山和湖对岸可以连续出现在几百个路段，存一份即可，各段重复引用。同一段还能引用住宅、林地等近景。动态水面、天空、可骑行桥面由基础世界绘制。训练时清除重复表面、车辆和骑手。反骑或超出采集范围的视角必须单独验证，未覆盖的视角使用基础场景。

## 交换格式

世界版本保留 `0.1`，在 `routes` 中对应的路线对象上增加可选字段 `"rideSplat": "ridesplat/index.json"`。旧客户端忽略该字段。所有路径均相对世界根目录。把来源和再分发许可写进世界的 `credits`。下面两段共享第 0 块远景。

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

- 路线 ID 必须相同。使用从起点累计、**包含高差的骑行距离**，与路线全长相差不超过 1 厘米。改线后重新生成索引，长度相同也可能发生错位。
- 每段起点为上一段终点，首段从零开始。边界归下一段，最后一段包含终点。各段连续且非空。`loop` 只控制预取是否绕回起点。数据块编号从零开始。
- 对块内坐标和主轴应用 **xyzw** 顺序的单位四元数 `rotation`，再将坐标平移 `positionM` 米。世界坐标为东、上、南。源坐标系到世界坐标系的转换只做一次，两端均须使用米。
- 索引最多 4 MiB，最多 10,000 个数据块和 10,000 个路段。每段最多引用 8 个不同块，每块最多 100 万点，每段合计最多 150 万点。保留单文件 24 MiB 和压缩包 100/150 MiB 上限。大型世界使用目录或固定版本的 Hub 数据集。
- RSP1 文件的数值采用小端序。开头是 ASCII `RSP1`、uint32 点数 N、两组 float32 三元组，分别表示三轴缩放自然对数的最小值和最大值。每组至多 256 个连续点，组头用两组 float32 三元组存局部 XYZ 最小值和最大值。每点依次存 3 个 uint16 坐标、3 个 uint8 对数缩放、RGBA8 和 **wxyz** 顺序的 4 个四元数字节。按各自上下界线性反量化，对数缩放取指数，四元数各分量减 128 后归一化。总字节数为 `32 + 24 × ceil(N/256) + 17 × N`。

## 双仓验证

在 VirtualBike 根目录运行以下命令，需要 Node 22.18 以上版本和同级 RideSplat 仓库。

```sh
npm test
node tools/geo/ridesplat-check.mjs
node tools/geo/ridesplat-check.mjs ../RideSplat .local/worlds/lake-washington-loop
```

最后一条需要本地地图。检查工具取第一条路线，在临时目录通过 RideSplat 导出合成场景，逐块读取并对照原始道路采样。[读取接口](../src/ridesplat.ts) 提供 `openRideSplat(course)`、`at(s)` 和 `read(id)`。没有引用时返回 undefined。索引和数据块错误应独立于道路加载处理。预取列表只含下一段新增的块。

| 已测公开路线 | 长度 | 100 米分段 | 合成数据块 | 终点行为 |
| --- | ---: | ---: | ---: | --- |
| [华盛顿湖](https://huggingface.co/datasets/virtualbike/lake-washington-loop) | 77,799.07 米 | 778 | 779 | 预取第一段 |
| [Hurricane Ridge](https://huggingface.co/datasets/virtualbike/hurricane-ridge/tree/a71598d62960c73fa5aab5f0f16860c3c3a03c6c) | 30,865.89 米 | 309 | 310 | 结束预取 |

这里使用真实道路和合成场景。独立的 135 米实景重建实验见 [RideSplat 容量估算](https://github.com/virtual-bike/RideSplat/blob/main/docs/Corridor.zh-CN.md)。

## 下一轮验收

两种地形各采集 1–2 公里连续且有授权的影像。环湖要覆盖湖岸、桥面、住宅和树木遮挡，山路要覆盖出隧道、急弯和雪山轮廓。用留出的照片核对相机配准和接触阴影。在 60 km/h 下坡时跳转里程、模拟缺块，记录首帧、每公里流量、帧耗时分位数、多圈内存和显存峰值。检查跨块排序、跳转后的迟到请求和显存释放。分别检查环线接缝和爬坡终点。
