# VirtualBike Linux 和 macOS 原生客户端 · ThreeRT 预览版

如需骑行台、训练、联机与历史记录，请使用[桌面客户端](../desktop/README.zh-CN.md)。本页介绍独立渲染预览版。

[English](README.md)

## 开始骑行

解压后保留整个目录，在里面运行 `./VirtualBike`。在源码仓库根目录也可直接运行 `.local/VirtualBike/VirtualBike`。默认窗口为 1280 × 720。用 `./VirtualBike --size 1920x1080` 调整分辨率，用 `./VirtualBike --mode raster` 直接进入光栅模式。

Linux 版需要兼容的系统、Vulkan 显卡驱动、桌面显示环境、系统字体和 JavaScriptCoreGTK 6.0。可用 `ldd ./threert-hybrid` 检查动态库。无需打开浏览器、安装 Node.js 或启动本地服务。macOS arm64 版使用系统 JavaScriptCore 和 Metal，已在 Apple M5 上验证混合光追和光栅模式。

| 按键 | 功能 |
| --- | --- |
| ↑ / ↓ | 模拟功率加减 20 W |
| 空格 / C | 暂停或继续 / 切换视角 |
| ← / → | 后退或前进 100 米 |
| Page Down / Page Up | 后退或前进 1 公里 |
| End / R | 跳到最后 1 公里 / 从头开始 |
| 1–3 / N | 按 routes.json 顺序选路线 / 下一条 |
| B | 切换车架颜色 |
| L | 切换日光、低角度夕阳和阴天 |
| F6 / F7 | 切换光追 / 调整射线分辨率 |
| Esc | 退出 |

默认以 180 W、75 kg 开始模拟骑行。跳转会重置骑行统计。面板显示主画面实际采用的渲染模式。地形和植被根据骑手位置加载。两个客户端共享路线解析、地形平整、骑行物理、道路横断面、骑手动画、建筑几何和路边植被生成。原生版使用 [ThreeRT Hybrid](https://github.com/meshy-dev/ThreeRT/blob/5a0fa8e94d2bc350d9e447fed499ad8b5a880c72/webgpu/HYBRID.md)，另行实现材质、相机和数据面板。此版本尚未覆盖网页端的自定义着色器、照片立面、隧道模型、RideSplat、骑行台、联机和骑行记录保存。

默认按窗口原始分辨率渲染。显卡负载较高时可尝试 `./VirtualBike --render-scale 0.67`。每个加载区段中心 36 米内最多使用 24 棵高精度树。窗户、庭院围栏、人行道和入户小径根据房屋轮廓推算，实际位置和样式可能有差异。三种光照使用不同的 HDR 实拍天空，独立于当地天气和时间。

## 从源码构建

准备 Node 24、npm、Git、Rust 1.100.0 和 Cargo、本地编译工具链、字体和 tar。macOS 可安装 Xcode Command Line Tools。Linux 还需要 pkg-config、FreeType、Fontconfig 和 JavaScriptCoreGTK 6.0 开发文件。首次构建需要联网下载依赖。

```sh
npm ci
npm run native:setup
npm run native:package
npm run native:run
```

安装脚本将指定版本的 ThreeRT 放在 `.local/ThreeRT`，单独使用 Three.js r188。也可以通过 `THREERT_ROOT` 指定相同提交的源码目录。浏览器端继续使用 r180。只更新应用时可用 `npm run native:build`。x64 压缩包位于 `.local/VirtualBike-linux-x64.tar.gz`，包内的 `licenses/` 收录许可和来源。

构建脚本依次读取 `.local/worlds/` 下的 `lake-washington`、`hurricane-ridge` 和 `lake-washington-loop`，每个地图只取第一条路线。没有这些本地数据时使用程序生成的 Lake Aurora。可以用 `VB_WORLD=hurricane-ridge VB_START=28000 npm run native:build` 仅打包雪山路线，从 28 公里处出发。地图数据和解码后的模型都在包内。对外分发前请核对本地地图的使用权限。

## 在显卡上验证

```sh
npm run native:check
npm run native:bench
VB_REQUIRE_RT=1 npm run native:check
.local/VirtualBike/VirtualBike --window-test
.local/VirtualBike/VirtualBike --window-bench --frames 600
```

截图和日志保存在 `.local/previews/threert`。严格模式会检查硬件光追、骨骼动画和加速结构复用。隐藏窗口基准记录两次提交显示之间的时间，统计时应排除启动阶段，注明帧耗时分位数、显卡和分辨率。离屏吞吐量与实际可见窗口帧率会有差异。
