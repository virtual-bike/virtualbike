# 账号与本地服务

[Wiki](Home.zh-CN.md) · [项目首页](../../README.zh-CN.md) · [English](Connections.md)

请从可信文件夹[启动单人模式](Riding.zh-CN.md)。应用会读取启动目录中的本地配置和地图。静态构建可使用模拟器、本地或公开地图、浏览器直连蓝牙和 FIT 导出。Ride with GPS、Strava 和 Linux 蓝牙需要本地服务。

和朋友[在线比赛](Racing.zh-CN.md)时，只分享比赛服务器的地址。个人账号和蓝牙桥接服务留在各自的电脑上。

以 [.env.example](../../.env.example) 为模板，将凭据放入权限为 `600` 的 `.env.local`，修改后重启服务。各项设置依次从进程环境变量、项目的 `.env.local`、`~/.env.local` 读取。请勿将凭据写入地图或前端环境变量。

## Ride with GPS

在 [API clients](https://ridewithgps.com/api/api_clients) 获取 `RWGPS_API_KEY` 和用户身份验证令牌 `RWGPS_AUTH_TOKEN`。请勿使用 API secret 代替用户令牌。服务器仅读取指定路线并返回名称与轨迹点。参见[身份验证文档](https://ridewithgps.com/api/v1/doc/getting_started/authentication)。

## Strava

在 [My API Application](https://www.strava.com/settings/api) 创建应用。本地安装时，Website 可填写[项目地址](https://github.com/virtual-bike/virtualbike)，Authorization Callback Domain 填写 `localhost`。Strava [允许使用两个回环主机名](https://developers.strava.com/docs/authentication/)。请始终通过同一个地址打开 VirtualBike，便于浏览器找到之前的活动。

将 `STRAVA_CLIENT_ID` 和 `STRAVA_CLIENT_SECRET` 写入启动目录或主目录下的 `.env.local`。

要[导入路线](Routes.zh-CN.md)，打开 **换路线 → 导入路线 → 我的路线**，或粘贴路线链接并点击 **导入**。公开路线使用 `read` 权限。勾选 **包含我的 Strava 私密路线** 会请求 [`read_all` 权限](https://developers.strava.com/docs/authentication/)，该权限还涵盖私密路段和赛事。VirtualBike 仅将它用于[读取路线](https://developers.strava.com/docs/reference/#api-Routes-getRouteAsGPX)。导入路线不会同步或上传活动。

要导入历史骑行，打开 **历史记录 → 同步 Strava**。点击 **检查凭据** 可以读取新添加的配置。初次同步会请求 `activity:read` 权限，读取[骑行活动](https://developers.strava.com/docs/reference/#api-Activities-getLoggedInAthleteActivities)和[采样数据](https://developers.strava.com/docs/reference/#api-Streams-getActivityStreams)，不包括私密活动和隐私区域内的数据。

令牌只保存在本地服务的内存中，断开连接或重启后清除。可在 **设置 → 连接 Strava → 断开连接** 中结束会话，已导入的记录仍保留在本地。

要[上传](https://developers.strava.com/docs/uploads/)虚拟骑行，请在骑行总结里点击 **上传至 Strava**。首次上传按提示授予 `activity:write` 权限，回到 VirtualBike 后再次点击按钮确认。每次上传都需要手动操作。[FIT 文件](Activities.zh-CN.md#fit-文件)包含路线的 GPS 坐标。模拟骑行的功率与踏频来自模拟器。
