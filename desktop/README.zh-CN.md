# VirtualBike 桌面客户端

[English](README.md)

Linux 和 macOS 版用 Electron 运行与网页版相同的骑行界面、本地服务和比赛服务器。路线导入、设备连接、训练、陪骑、比赛、拍照、历史记录、FIT 导出、电视显示和语言设置沿用网页端的操作。应用只在本机监听 `127.0.0.1:5187`。如果该端口已被占用，客户端会停止启动，以保持存储地址固定。

## 使用安装包

- **Linux** — 解压 tar.gz，在解压目录内运行 `./VirtualBike`。请保留完整目录。按 Alt 可以打开应用菜单。
- **macOS** — Apple Silicon 选 arm64，Intel 选 x64。解压 ZIP 后将 VirtualBike.app 移到“应用程序”。本机构建包采用临时签名，未经 Developer ID 签名和公证。macOS 可能阻止下载的应用启动，也可以在 Mac 上按下方步骤从源码构建。

桌面端独立保存历史和设置，重启后仍可使用。可以导出、导入 FIT 文件，在浏览器和桌面端之间转移骑行活动。VirtualBike 菜单可打开数据和地图文件夹。[路线与 Strava 密钥](../docs/wiki/Routes.zh-CN.md)放在数据目录或用户主目录的 `.env.local` 中。Strava 授权会打开系统浏览器，授权期间请保持客户端运行。跨电脑比赛需要选择相同的共享 HTTPS 服务器。

从“连接骑行台”或心率入口选择设备，并允许系统使用蓝牙。Linux 可选用 [Python 蓝牙桥接](../docs/wiki/Trainers.zh-CN.md)。在桌面端数据目录建立 `.venv`，用其中的 Python 安装 `server/requirements.txt` 列出的依赖。macOS 的 AirPlay 功能需要系统允许发现和控制显示设备。

## ThreeRT 主画面

![Linux 客户端的 Lake Aurora 湖畔弯道，小地图显示 ThreeRT 混合光追已开启，渲染分辨率为 1440p](../docs/desktop-threert.zh-CN.jpg)

本机构建默认启动 ThreeRT，首帧到达前先显示 WebGL。右上角小地图的 `ThreeRT · Hybrid RT` 表示当帧启用了硬件光追，`ThreeRT · Raster` 表示 ThreeRT 正在使用光栅化。原生渲染器启动失败或失联时会退回 WebGL。“更多 → ThreeRT”或 Ctrl/Cmd + Shift + R 可在同一次骑行中切换。使用 `npm run desktop -- --webgl` 可跳过自动启动。安装新版本后请完整退出旧进程再启动。

在“设置 → ThreeRT 分辨率”中选择 1280 × 720、1920 × 1080（默认）、2560 × 1440 或 3840 × 2160，点“保存设置”后下次启动仍会沿用。打开设置会暂停骑行，切换分辨率只重启渲染进程。小地图会在新画面到达后显示实际的 ThreeRT 分辨率。窗口按屏幕像素密度和宽高比合成画面。“画质”的自适应缩放只影响 WebGL 场景。

ThreeRT 通过本机 Unix 套接字将画面交给桌面窗口，WebGL 负责画面合成和滤镜。4K 每帧传输的数据量是 1080p 的四倍，如果卡顿可降低分辨率。地图、仪表、蓝牙控制和记录由同一个骑行会话维护。原生光照、材质、天气和镜头与网页端仍有差异。未匹配本地地图的 GPX 会生成简化的道路环境。其他角度的照片使用网页场景。

## 构建与验证

使用 Node 24 和 npm，在仓库根目录执行以下命令。

```sh
npm ci
npm run desktop:setup
npm run native:setup
npm run desktop:package
npm run desktop
npm run desktop:check
```

请在目标机器上按[原生构建说明](../native/README.zh-CN.md)准备 Rust、系统依赖和驱动。打包命令会自动构建 ThreeRT。用 `VB_WEBGL=1 npm run desktop:package` 可跳过原生构建和此前的 `native:setup`。用 `VB_REQUIRE_RT=1 npm run desktop:check` 强制检查主窗口硬件光追。

打包时会读取 `.local/worlds` 下已有的 `lake-washington`、`lake-washington-loop` 和 `hurricane-ridge` 三张地图。后两张会直接出现在路线首页并标明离线可用。用户安装的同名地图优先。其他本地地图和密钥不会打包。

压缩包输出到 `.local/VirtualBike-Desktop-*`。在 Linux 上交叉构建 Mac 的 WebGL 版时，需要安装 bsdtar，执行 `npm run desktop:package -- darwin arm64` 或 `npm run desktop:package -- darwin x64`。桌面测试需要图形环境，会使用临时数据目录和模拟蓝牙设备。在 Apple M5 上可用 `VB_REQUIRE_RT=1 VB_TEST_RESOLUTIONS=1 npm run desktop:check` 检查四档分辨率的 Metal 硬件光追、骑行状态和 WebGL 切换。真实骑行台、AirPlay 和 Strava 授权需单独验证。
