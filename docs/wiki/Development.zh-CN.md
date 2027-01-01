# 开发

[Wiki](Home.zh-CN.md) · [项目首页](../../README.zh-CN.md) · [English](Development.md)

## 用 Codex 制作地图

[VirtualBike Map Builder 技能](../../skills/virtualbike-map-builder/SKILL.md)介绍如何制作可复用的 3D 地图、适配其他地区、打包和检查骑行画面。

在项目根目录执行一次以下命令，然后新开 Codex 会话。链接依赖当前项目路径。

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
ln -s "$PWD/skills/virtualbike-map-builder" "${CODEX_HOME:-$HOME/.codex}/skills/"
```

> 用 $virtualbike-map-builder 从缓存重建华盛顿湖环线，校验地形，预览 76.4 公里处的桥面。

## 开发

```sh
git clone https://github.com/virtual-bike/virtualbike.git
cd virtualbike
npm ci
npm test
# 安装 Bleak 后可运行蓝牙桥接测试
.venv/bin/python -m unittest discover -s tests
npm run build
npx playwright install chromium
npm run test:browser
npm run preview
```

浏览器测试需要可用的 WebGPU 硬件。用已安装的 Chrome 运行时，执行 `VB_BROWSER=chrome npm run test:browser`。

在同一端口启动预览前，请先停止开发服务。浏览器测试使用模拟骑行台，不会上传真实活动。

## 发布 npm 包

在干净的仓库中执行 `npm ci`、`npm pack` 和 `npm run test:package`。打包时会构建网页并将服务端编译为 JavaScript。测试会在临时目录中离线安装生成的包，验证个人模式和比赛服务。用 `npm run dev` 从源码启动开发环境。

正式发布时，更新 `package.json` 和 `package-lock.json` 的版本并推送到 GitHub。创建正式 Release，标签为 `v` 加包版本号。[发布工作流](../../.github/workflows/npm.yml) 会校验标签、构建并测试发布包，然后通过 [npm 可信发布](https://docs.npmjs.com/trusted-publishers/) 上传到注册表。仓库为 `virtual-bike/virtualbike`，工作流文件名为 `npm.yml`。用 `npm view virtualbike version` 检查公开版本。

## 代码结构

| 模块 | 职责 |
| --- | --- |
| [语言切换](../../src/i18n.ts)与[中文翻译](../../src/zh-CN.ts) | 界面、消息与电视窗口的本地化 |
| [地理生成](../../src/atlas.ts)与[后台线程](../../src/atlas.worker.ts) | 投影 GPS 轨迹，按需读取高程、土地覆盖、街道、水域和建筑 |
| [地理数据](../../src/geography.ts)与[地形渲染](../../src/northwest.ts) | 校验地形并生成网格，与道路坡度和骑行物理分离 |
| [地图](../../src/world.ts)与[加载器](../../src/load.ts) | 校验和遍历路网、投影轨迹、读取本地压缩包及锁定版本的数据集 |
| [骑行](../../src/ride.ts) | 模拟功率、风阻、滚阻、重力和惯性，以及虚拟变速 |
| [训练](../../src/workout.ts)、[提示](../../src/coach.ts) | 训练分段与功率渐变、编辑训练，比较功率和踏频与目标 |
| [FIT 导出](../../src/fit.ts) | 编码 GPS、海拔、传感器读数和汇总数据 |
| [其他设备](../../src/sensors.ts) | 独立于骑行台连接功率计和 Zwift Click 遥控器 |
| [骑行台](../../src/trainer.ts) | 解码 FTMS 数据包，通过两种蓝牙连接方式依次发送控制指令 |
| [场景](../../native/main.ts)、[景观](../../native/scenery.ts)与[骑手](../../src/cyclist-rig.ts) | 使用 Three.js 渲染，按需载入道路和景观，依据踏板和车把位置计算骑手关节姿态 |
| [比赛客户端](../../src/race.ts)、[房间](../../server/races.mjs)与[比赛服务器](../../server/race-server.mjs) | 处理多人比赛、校验房主权限并计算排名，详见 [WebSocket API](Racing.md#api-and-limits) |
| [本地服务](../../server/api.mjs) | 在服务端管理账号凭据，提供可选的 Linux 蓝牙桥接 |

## 许可

项目代码采用 [Apache-2.0](../../LICENSE)，原创美术和 Pine Ridge 示例数据采用 [CC BY 4.0](../../LICENSE-ART)。第三方素材遵循各自的使用条款，详见[素材来源](../credits.md)。
