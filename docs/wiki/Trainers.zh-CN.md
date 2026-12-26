# 骑行台

[Wiki](Home.zh-CN.md) · [项目首页](../../README.zh-CN.md) · [English](Trainers.md)

唤醒骑行台，关闭其他正在控制它的应用，点击 **连接骑行台**。配对后默认只读取数据。先踩踏确认实时功率和踏频，再开始骑行。

- **Web Bluetooth**。使用支持此功能的浏览器，点击 **选择骑行台**，选择广播 FTMS 服务的设备。
- **Linux 与 BlueZ**。安装下方的本地桥接服务，点击 **通过 Linux 蓝牙扫描**，等待约 8 秒并选择设备。桥接服务运行在启动 VirtualBike 的电脑上，不依赖浏览器的蓝牙接口。

## Linux 蓝牙桥接

打开蓝牙并安装 Python 3.11 或更高版本。在启动 VirtualBike 的文件夹中执行一次以下命令。蓝牙桥接使用默认端口 5173。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install 'bleak>=1.1,<4'
```

也可依次使用 `uv venv .venv` 和 `uv pip install 'bleak>=1.1,<4'`。服务器使用 `.venv/bin/python`。请确保 BlueZ 正在运行且当前用户有访问权限。

桥接服务会优先订阅 Cycling Power，等待 3 秒让连接稳定，再检查 FTMS 能力并订阅 Indoor Bike Data。实时显示 **0 W** 表示已经收到读数。信号中断表示浏览器连续 5 秒没有收到功率数据。

如果配对几秒后断连，可运行 `journalctl -k --since "5 minutes ago" | grep -E "hci[0-9]+: (command|Resetting)"` 检查控制器超时和 USB 重置。重置会中断该适配器的所有连接。关闭其他蓝牙扫描工具后重试。如仍反复重置，可更换蓝牙适配器，或在另一台电脑上使用桌面版 Chrome。

## 坡度控制

只有骑行台报告支持 FTMS 室内骑行模拟时才会显示此选项。配对后需手动开启。程序每秒最多调整一次，每次最多改变一个百分点，发送范围为 −6% 至 +8%。物理模拟仍使用实际道路坡度。暂停时会请求骑行台回到平路并停止控制。蓝牙断连时无法保证重置成功。如阻力异常，请停止踩踏并检查骑行台。硬件兼容性仍在测试中。

![跟车视角下的爬坡车队，205 W 领骑员在前方 7 米](../lake-aurora-chase.zh-CN.jpg)
