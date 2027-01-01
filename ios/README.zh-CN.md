# VirtualBike iPhone 和 iPad 客户端

[English](README.md)

预览版沿用网页端的骑行界面、路线、训练、历史和 FIT 记录。WKWebView 从本机 `127.0.0.1:5188` 加载资源。CoreBluetooth 用于连接 FTMS 骑行台、功率计、心率带和 Click 控制器。首次使用时允许蓝牙访问，再从骑行界面分别配对。切换应用会暂停骑行，从后台返回后可能需要重新连接设备。

可从“文件”导入 GPX，使用系统分享菜单导出 FIT 和照片。联机比赛使用共享 HTTPS 服务器，电视投屏使用系统“屏幕镜像”。当前没有本地比赛服务器、桌面端 OAuth 服务或 HealthKit 同步。

## 在 Mac 上构建

准备 Node 24、Xcode 和 XcodeGen，部署目标为 iOS 17.4 或更新版本。以下命令都在仓库根目录执行。

先在 Xcode 中完成首次启动设置并安装所需的 iOS 运行时。安装 rustup。模拟器和真机使用独立的静态库，按运行目标选择下面的一条构建命令。

```sh
npm ci
rustup toolchain install 1.100.0 --profile minimal --target aarch64-apple-ios,aarch64-apple-ios-sim,wasm32-unknown-unknown
npm run ios:setup-metal
npm run ios:build -- --check             # iPhone / iPad
npm run ios:build -- --simulator --check # Apple Silicon Simulator
open .local/ios/VirtualBike.xcodeproj
```

最后一次构建决定工程的运行目标。真机签名可在 Xcode 中配置，也可在生成前设置 `VB_IOS_TEAM` 和 `VB_IOS_ID`。修改 `ios/` 中的源码，网页或资源变化后重新生成工程。

## ThreeRT 与验证

ThreeRT 通过 Metal 渲染，输出高度为 540p。小地图显示 Hybrid RT 或 Raster。渲染失败时，可在“更多”里选择“重新启动 ThreeRT”。在 Xcode 中选择 **Product → Test** 运行骑行测试。模拟器的 Metal 支持有限，无 Metal 设备时只验证错误提示和骑行控制。请在兼容真机上检查光追、签名、相机取景、蓝牙权限、后台恢复和阻力释放。

执行 `npm run ios:build -- --assets-only`、`npx playwright install webkit` 和 `npm run ios:check` 可用模拟的原生消息测试传感器解码、ERG、暂停、渲染模式、重试、FIT 分享和历史记录。此测试不运行 UIKit、Metal 或 CoreBluetooth。Linux 只生成资源和工程配置。
