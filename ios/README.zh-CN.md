# VirtualBike iPhone 和 iPad 客户端

[English](README.md)

预览版沿用网页端的骑行界面、路线、训练、历史和 FIT 记录。WKWebView 从本机 `127.0.0.1:5188` 加载资源。CoreBluetooth 用于连接 FTMS 骑行台、功率计、心率带和 Click 控制器。首次使用时允许蓝牙访问，再从骑行界面分别配对。切换应用会暂停骑行，从后台返回后可能需要重新连接设备。

可从“文件”导入 GPX，使用系统分享菜单导出 FIT 和照片。联机比赛使用共享 HTTPS 服务器，电视投屏使用系统“屏幕镜像”。当前没有本地比赛服务器、桌面端 OAuth 服务或 HealthKit 同步。

## 在 Mac 上构建

准备 Node 24、Xcode 和 XcodeGen，部署目标为 iOS 17.4 或更新版本。以下命令都在仓库根目录执行。

```sh
npm ci
npm run ios:build -- --check
open .local/ios/VirtualBike.xcodeproj
```

在 Xcode 中设置开发团队和应用标识，或在生成工程前设置 `VB_IOS_TEAM` 和 `VB_IOS_ID`。选好目标设备后运行。源文件在 `ios/` 下，网页或资源变化后重新生成工程。默认使用 WebGL，支持模拟器。如果 `.local/worlds` 中已安装华盛顿湖沿岸、环湖和 Hurricane Ridge 地图，构建时会一并打包。

## 真机 ThreeRT

安装 Rust 1.100.0 及其 `aarch64-apple-ios` 目标。使用 arm64 真机时，先运行以下命令，再打开同一个 Xcode 工程。

```sh
npm run ios:setup-metal
npm run ios:metal
```

这个版本默认在网页控件下方显示 ThreeRT 画面，并保留 WebGL 回退。可在“更多 → ThreeRT”切换。另带的运行时和场景资源会增加安装包体积。

## 验证范围

Linux 上的构建脚本只准备资源和 XcodeGen 配置。生成资源后，运行 `npx playwright install webkit` 和 `npm run ios:check`，通过模拟原生消息检查传感器数据、ERG 控阻、暂停、FIT 分享和历史。测试不会运行 CoreBluetooth、Metal 或 UIKit。分发前还需在 iPhone 或 iPad 上验证权限、后台恢复、解除阻力、渲染和签名。
