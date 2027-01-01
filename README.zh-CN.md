# VirtualBike

[English](README.md) · **简体中文**

**从 [Ride with GPS 或 Strava](docs/wiki/Routes.zh-CN.md#路线和地图来源) 导入你最喜欢的路线，在浏览器里体验 3D 骑行。**

- **[单人训练](docs/wiki/Riding.zh-CN.md)**　在熟悉的路线上练爬坡、跟着领骑员骑，或挑战自己的上次成绩。
- **[联机对战](docs/wiki/Racing.zh-CN.md)**　支持 2–10 人同场比赛。选好赛道，发链接邀请好友，骑行中实时查看排名。

两种模式都支持 Wahoo KICKR 等蓝牙 FTMS 骑行台，也可以用模拟功率试骑。还可以连接[功率脚踏](docs/wiki/Trainers.zh-CN.md#功率计)、使用 [ERG 模式](docs/wiki/Trainers.zh-CN.md#erg-模式)，或[用 Zwift Click v2 换档](docs/wiki/Trainers.zh-CN.md#虚拟变速与-zwift-click-v2)。

**Lake Aurora · 网页端 WebGL**

![Lake Aurora 起点，骑手沿着湖岸驶向雪山](docs/lake-aurora-group.zh-CN.jpg)

| 华盛顿湖环线 · 网页端 WebGL | Lake Aurora · Linux 桌面端 ThreeRT 混合光追 |
| --- | --- |
| ![华盛顿湖环线小雨中的跟车视角，左侧显示实时功率和踏频](docs/lake-washington-rain.zh-CN.jpg) | ![Linux 客户端的 Lake Aurora 湖畔弯道，小地图显示 ThreeRT 混合光追已开启，渲染分辨率为 1440p](docs/desktop-threert.zh-CN.jpg) |

## 单人训练

安装 [Node.js 22.18 或更高版本](https://nodejs.org/)，运行以下命令即可自动打开浏览器。

```sh
npx virtualbike
```

点击 **开始骑行** 即可试骑 Lake Aurora。想骑自己的路线，先[在本机连接 Ride with GPS 或 Strava](docs/wiki/Connections.zh-CN.md)，再点 **换路线 → 导入路线**，粘贴路线链接。也可以直接打开 GPX 文件。

在 **换路线 → 精选路线** 中试骑[海岸和雪山](docs/wiki/Routes.zh-CN.md#试骑海岸和雪山)。Harbor Coast 支持离线骑行。Hurricane Ridge 需联网加载，全程 30.87 km，穿过三座隧道，爬上奥林匹克山脉。在 Mac 上按 **T** 可[投屏到电视](docs/wiki/Display.zh-CN.md#直接投屏到电视)。

## 联机对战

收到好友邀请？打开链接，点击 **加入比赛**。

想当房主？只需部署一次。打开生成的网址，选择 **更多 → 好友对战 → 创建房间**，把邀请链接发给好友。

[![在 Railway 部署](https://railway.com/button.svg)](https://railway.com/new/template/5SKtpA)

[部署与费用说明](docs/wiki/Racing.zh-CN.md#部署到-railway) · [自建服务器](docs/wiki/Racing.zh-CN.md#自己部署)

## 从源码运行

要试用本地代码改动，请安装 [Node.js 22.18 或更高版本](https://nodejs.org/)，并使用支持 WebGL 2 且已开启硬件加速的浏览器。

```sh
git clone https://github.com/virtual-bike/virtualbike.git
cd virtualbike
npm ci
npm run dev
```

打开 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。后续启动时，在项目根目录运行 `npm run dev` 即可。测试和构建步骤见[开发指南](docs/wiki/Development.zh-CN.md)。

[Linux 和 macOS 桌面客户端](desktop/README.zh-CN.md)沿用网页端的骑行界面，支持连接骑行台、训练、联机比赛和保存记录，本机构建默认在主窗口使用 ThreeRT。

[iPhone 和 iPad 预览版](ios/README.zh-CN.md)支持 CoreBluetooth 桥接和可选的 ThreeRT Metal 构建。

也可以试用 [ThreeRT Linux 和 macOS 原生客户端](native/README.zh-CN.md)，体验硬件光追和模拟功率离线骑行。

## 使用指南

- [连接骑行台](docs/wiki/Trainers.zh-CN.md)
- [生成 3D 场景或从 Hugging Face 加载地图](docs/wiki/Routes.zh-CN.md)
- [跟随领骑员或挑战历史记录](docs/wiki/Riding.zh-CN.md#骑行伙伴)
- [保存照片、下载 FIT 或上传至 Strava](docs/wiki/Activities.zh-CN.md)

[Wiki](docs/wiki/Home.zh-CN.md) · [制作地图](docs/world-format.md) · [RideSplat 格式](docs/ridesplat.zh-CN.md) · [代码许可](LICENSE) · [美术许可](LICENSE-ART) · [素材来源](docs/credits.md)
