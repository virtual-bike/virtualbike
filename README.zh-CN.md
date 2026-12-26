# VirtualBike

[English](README.md) · **简体中文**

在浏览器里把自己的路线变成 3D 骑行场景。连接 Wahoo KICKR 等支持蓝牙 FTMS 的骑行台，或直接用模拟器试骑。

![Lake Aurora 出发界面，显示距离、爬升和开始骑行按钮](docs/lake-aurora-group.zh-CN.jpg)

![小雨中的华盛顿湖环线，跟车视角下的林荫弯道](docs/lake-washington-rain.zh-CN.jpg)

## 快速开始

需要 Node.js 22.18 或更高版本，以及支持 WebGL 2 并开启硬件加速的浏览器。

```sh
git clone https://github.com/yzh119/virtualbike.git
cd virtualbike
npm ci
npm run dev
```

打开 [VirtualBike](http://127.0.0.1:5173/)，点击 **开始骑行**。按 **空格** 暂停或继续。界面默认跟随系统，可在 **设置 → 语言** 中切换。

- [连接骑行台](docs/wiki/Trainers.zh-CN.md)
- [从 Strava、Ride with GPS 或 GPX 生成场景，或导入 Hugging Face 地图](docs/wiki/Routes.zh-CN.md)
- [跟随领骑员或挑战历史记录](docs/wiki/Riding.zh-CN.md#骑行伙伴)
- [保存照片、下载 FIT 或上传至 Strava](docs/wiki/Activities.zh-CN.md)

[Wiki](docs/wiki/Home.zh-CN.md) · [制作地图](docs/world-format.md) · [代码许可](LICENSE) · [美术许可](LICENSE-ART) · [素材来源](docs/credits.md)
