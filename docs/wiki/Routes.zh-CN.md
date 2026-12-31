# 路线与地图

[Wiki](Home.zh-CN.md) · [项目首页](../../README.zh-CN.md) · [English](Routes.md)

点击左下角的 **换路线**，从 **精选路线** 里选一条就能骑。使用 GPX、Ride with GPS 或 Strava 时选 **导入路线**，使用现成的 3D 地图时选 **导入地图**。

| 模式 | 骑行场景 |
| --- | --- |
| **随机生成** | 默认模式。根据海拔和坡度模拟街区、草甸、森林和岩坡，无需联网。 |
| **地理生成** | 根据公开地图数据生成沿途地形、水域、林地、街道和建筑。进入新区域需要联网。 |
| **导入地图** | 从 Hugging Face、本地文件夹、`.vbike` 压缩包或本地地图库加载已制作好的道路和场景。 |

想对比同一路段的效果，可以先加载 GPS 轨迹，拖动进度条预览，然后打开 **换路线 → 导入路线**，切换生成模式，点击 **使用当前 GPS 轨迹**。预览位置和坡度会保留。骑行开始后，需先结束或放弃本次骑行才能更换场景。

下图是华盛顿湖环线同一处。两张图中的预览位置都是 53.0 km，坡度都是 1.5%。

| 随机生成 | 地理生成 |
| --- | --- |
| ![随机生成的湖畔山路](../lake-washington-procedural.jpg) | ![按实际路网、林地和建筑轮廓生成的住宅区](../lake-washington-geographic.jpg) |

**位置隐私**

选择地理生成后，预览和骑行时会向 [OpenFreeMap](https://openfreemap.org/) 和 [AWS 地形服务](https://registry.opendata.aws/terrain-tiles/) 请求附近的瓦片坐标。这些请求可以反映路线的大致位置，不含轨迹文件、名称或账号凭据。选择 **随机生成** 可避免这些请求。

## 路线和地图来源

| 来源 | 加载方式 |
| --- | --- |
| Pine Ridge | 从[示例路网](../../examples/worlds/ridge/README.md)中选一条路线，共三条。 |
| GPX | 选择轨迹或路线连续的本地文件。缺失海拔会插值补齐，完全没有海拔时按平路处理。 |
| Strava | [连接 Strava](Connections.zh-CN.md#strava) 后粘贴 `strava.com/routes/123` 形式的链接或数字路线 ID，点击 **导入**。也可以从 **我的路线** 中选择自己创建的路线。如需私密路线，先勾选 **包含我的 Strava 私密路线**。 |
| Ride with GPS | [配置凭据](Connections.zh-CN.md#ride-with-gps)后，选择 Lake Washington Loop 或输入路线 ID 或链接。 |
| Hugging Face | 输入公开数据集链接、`owner/world` 或 `owner/world@<完整提交哈希>`。载入时会锁定版本，从同一版本读取道路、附近地形和 GLB 瓦片。 |
| 本地地图库 | 把生成的地图放到 `.local/worlds/<id>/`，再打开 **换路线 → 导入地图**。文件夹名即链接 `?world=<id>` 中的 ID。 |
| 地图文件夹 | 选择含有 `world.json` 的目录。 |
| 离线地图 | 选择扩展名改为 `.vbike` 的 ZIP 包，根目录必须有 `world.json`。应用本身仍需通过本地服务打开。 |

如果拿到的是 Strava 活动链接（`/activities/…`），请在 **历史记录 → 同步 Strava** 中导入那次骑行。若记录含有轨迹，可选择 **骑行记录中的 GPS 路线**。

## 地理生成

两种生成模式都使用轨迹形状和滤波后的海拔计算道路、坡度和骑行台阻力。周围地形不会改变路线坡度。完全没有海拔时按平路处理，采样和平滑方法可能导致累计爬升与原数据有差异。

浏览器后台线程通过 [OpenFreeMap](https://openfreemap.org/) 和 [OpenMapTiles](https://openmaptiles.org/) 读取 [OpenStreetMap](https://www.openstreetmap.org/copyright) 地图要素，并结合 [Mapzen 高程数据](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) 生成附近边长 256 米的地形块。近期使用的源数据缓存在内存里，切换路线后释放。支持南北纬 85° 之间的路线。

树木按土地覆盖类型分布，树种、高度、建筑立面、岸线和远景为近似效果。桥梁、发卡弯和重叠路段可能出现穿模。若显示 **地理生成 · 部分估算**，说明有数据加载失败。缺失的地形会根据轨迹估算，部分建筑或水域可能缺失。联网后可再次选择 **地理生成 → 使用当前 GPS 轨迹** 重试。

## 制作其他地区的地图

先按[建图工具说明](../../tools/geo/README.md#setup)安装依赖。准备一条连续的 GPX 轨迹，按路线类型选择一条命令。两者都可以用 `--rwgps 路线ID` 代替 `--gpx 文件路径`。完成后打开 **换路线 → 导入地图**。

```sh
python tools/geo/build.py --gpx .local/ride.gpx --output .local/worlds/my-ride
python tools/geo/loop.py --gpx .local/loop.gpx --output .local/worlds/my-loop
```

`build.py` 支持开放路线，可用 `--start-km` 和 `--length-km` 选取一段。`loop.py` 适用于起终点相距 10 米以内的闭环。全球数据首次构建需联网。只有本地 GPX 时，可加 `--provider track --offline` 生成近似地形。

## 试骑海岸和雪山

| [Harbor Coast · 起点的临海街区](../harbor-coast.zh-CN.jpg) | [Hurricane Ridge · 29.91 km 的雪山弯道](../hurricane-ridge.zh-CN.jpg) |
| --- | --- |
| ![Harbor Coast · 起点的临海街区](../harbor-coast.zh-CN.jpg) | ![Hurricane Ridge · 29.91 km 的雪山弯道](../hurricane-ridge.zh-CN.jpg) |

选择 **换路线 → 精选路线 → Harbor Coast**，离线试骑 5.0 km 的虚构滨海路线。起点是临海街区，0.9 km 附近是沙滩，2.3 km 附近是海崖。Lake Aurora 也有湖滩、街区、草甸和林地。仅凭海拔无法确定海岸线。导入 GPS 轨迹后，可选 **地理生成**，按地图数据布置沙滩和建筑。

选择 **换路线 → 精选路线 → Hurricane Ridge**，从安吉利斯港骑上奥林匹克山脉。[公开版三维地图](https://huggingface.co/datasets/virtualbike/hurricane-ridge)全长 30.87 km，累计爬升 1,614 m。可从 16.8 km 预览连续三座隧道，或在 30.85 km 远眺雪山。积雪为模拟效果。[地图格式](../world-format.md#custom-terrain-backgrounds)支持为每块地形单独设置全景图或三维远景。

## 骑行华盛顿湖

选择 **换路线 → 精选路线 → Lake Washington Loop**。[公开版地图](https://huggingface.co/datasets/virtualbike/lake-washington-loop)沿 [OpenStreetMap 自行车环线](https://www.openstreetmap.org/relation/6736531)顺时针骑行，全长 77.80 km，爬升约 656 m，无需登录或在本地构建。

| 9.45 km · 林荫路 | 70.30 km · 湖岸 |
| --- | --- |
| ![阳光穿过树冠，照在华盛顿湖环线的路面上](../lake-washington-woodland.zh-CN.jpg) | ![沿华盛顿湖岸骑行，远处可见对岸山丘](../lake-washington-shore.zh-CN.jpg) |

在 70.3 km 处可以隔湖眺望对岸。远处的山丘和山脉由区域数字高程模型（DEM）绘制，林地颜色和积雪由程序模拟。骑行坡度仍来自原路线测绘数据。

[可选的西雅图测绘数据源](../../tools/geo/README.md)可以根据 Ride with GPS 路线 42329875 生成两张本地地图。构建后在 **换路线 → 导入地图** 中选择标有“本地 3D 地形”的条目，或使用下方链接。

| 地图 | 骑行内容 |
| --- | --- |
| [Lake Washington Loop](http://127.0.0.1:5173/?world=lake-washington-loop) · [小雨](http://127.0.0.1:5173/?world=lake-washington-loop&weather=light-rain) | 环湖约 77.36 km，爬升 588 m，共 804 块地形瓦片。可预览 10.5 km 附近的湖岸、53 km 处的 Juanita Drive 和 76.4 km 处的 Montlake Bridge。 |
| [Lake Washington Boulevard](http://127.0.0.1:5173/?world=lake-washington) | 从原轨迹的 9.78 km 处开始，全长 3.68 km，爬升约 51 m，终点在 S Juneau Street。 |

环湖地图采用 USGS 高程、金县树木和岸线数据，以及[© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)提供的道路和建筑几何数据。浏览器按需加载附近边长 320 m 的瓦片，地形网格间距为 4 m。道路海拔来自 1 m 地面模型，缺口和桥梁引道经过平滑与插值。环线闭合和弯道平滑会略微缩短轨迹。桥面、街名、建筑高度、[外立面](../buildings.md)、树种和天际线均为近似重建。如需对比原始轨迹，可在 **随机生成** 或 **地理生成** 下选择标有 Ride with GPS 的环湖路线。

生成的地图和缓存留在本地。分享地图前请查看[数据来源与使用条款](../../tools/geo/README.md#data-provenance-and-reuse)。其他地区可按[相同的地图格式](../world-format.md#geographic-environments)使用当地数据。

## 制作地图

复制 [Pine Ridge](../../examples/worlds/ridge)，按照[地图格式](../world-format.md)编辑道路和路线。最初将瓦片列表留空，客户端会生成可骑行的道路和默认景观。添加地理瓦片或静态 GLB 场景后，在本地检查并将地图目录发布为自己 Hugging Face 账号下的数据集。无需集中注册。项目的 [Hugging Face 组织](https://huggingface.co/virtualbike)用于共享素材和地图。

可在仓库根目录执行以下命令，打包离线地图示例。

```sh
python3 -m zipfile -c ridge.vbike examples/worlds/ridge/world.json examples/worlds/ridge/roads.json examples/worlds/ridge/pines.glb
```
