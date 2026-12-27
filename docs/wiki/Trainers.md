# Trainers

[Wiki](Home.md) · [Project home](../../README.md) · [简体中文](Trainers.zh-CN.md)

Wake the trainer and close other apps controlling it. Select **Connect trainer**. Pairing starts in read-only mode. Pedal and verify the live watts and cadence before starting a ride.

- **Web Bluetooth** — Select **Choose trainer** in a browser that supports Web Bluetooth on your platform. Select a trainer advertising the FTMS service.
- **Linux with BlueZ** — Install the optional local bridge below, then select **Scan via Linux Bluetooth**. Select your trainer from the eight-second scan. The bridge runs on the computer hosting VirtualBike. It works even when the browser has no Web Bluetooth API.

Enable Bluetooth and use Python 3.11 or newer. Run these commands once in the folder where you start VirtualBike. Use the default port 5173 for the bridge.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install 'bleak>=1.1,<4'
```

Alternatively, use `uv venv .venv` followed by `uv pip install 'bleak>=1.1,<4'`. The server looks for `.venv/bin/python`. BlueZ must be running and accessible to the current Linux user.

The Linux bridge subscribes to Cycling Power when available, allows three seconds for the connection to settle, then checks FTMS capability and adds Indoor Bike Data. A live **0 W** means the trainer has sent a power reading. A stalled signal means the browser has received no power for five seconds.

If Linux drops the connection seconds after pairing, check `journalctl -k --since "5 minutes ago" | grep -E "hci[0-9]+: (command|Resetting)"`. A controller timeout followed by a USB reset interrupts all links on that adapter. Close other Bluetooth discovery tools and try again. If resets persist, try a different Bluetooth adapter or run the client in desktop Chrome on another computer.

**Optional slope control** appears only when the trainer reports support for FTMS indoor bike simulation. It requires explicit opt-in after pairing. The prototype sends at most one grade adjustment per second, limited to one percentage point per update and a range of −6% to +8%. The physics engine still uses the road's actual grade. Pausing requests a return to flat and a stop. A broken Bluetooth link cannot guarantee a reset. Stop pedaling and check the trainer if resistance behaves unexpectedly. Hardware compatibility is still being tested.

## Power meters

Select **Connect trainer → Other sensors → Power meter → Pair** and choose your pedals or cranks. Any sensor with the Bluetooth Cycling Power service works, including Favero Assioma. Its power and cadence replace the trainer's in the HUD, physics, races and FIT files. The trainer still controls resistance. It supplies cadence only if the meter does not measure it. If the meter disconnects, the ride pauses and returns to trainer power. A [heart rate monitor](Activities.md) pairs separately.

Power meters and the Zwift Click need Web Bluetooth. The Linux bridge does not carry them.

## ERG mode

ERG appears when the trainer reports support for FTMS target power. Set 50–600 W and select **Enable ERG mode**, then start the ride. The trainer adjusts resistance as your cadence changes. Use **− / +** or **↑ / ↓** to change the target by 5 W while riding. The app moves the target by at most 25 W per second, starting near your current power. The gradient changes neither resistance nor speed. Your power and weight set the speed, as on a flat road. Pausing turns ERG off.

Add a **Target cadence** of 40–130 rpm to practise holding both. While you ride, the top of the screen and the TV view compare a three-second average with each target:

| | Too low | In range | Too high |
| --- | --- | --- | --- |
| Power, ±15% or at least ±30 W | Push harder | On target | Ease off |
| Cadence, ±5 rpm | Spin faster | On target | Spin slower |

Power naturally moves around the target, so small changes stay **On target**. Power prompts wait five seconds after the target changes, while the trainer adjusts. Leave the cadence empty to see power prompts only.

The trainer holds the target using its own power measurement. With a power meter paired, VirtualBike compares both readings over eight seconds and corrects the trainer's target, so that the power meter reads yours. It lowers the target by up to 30% or raises it by up to 10%. Select **Trainer paired** to see the trainer's reading and corrected target.

The large number is your current power. The prompt shows a three-second average next to the target.

## Power zones

Enter your FTP under **Settings**. The graph above the route bar shows the last ten minutes, with power filled in the color of its zone and heart rate as a red line. It uses [Zwift's zones and colors](https://zwiftinsider.com/power-zone-colors):

| Zone | Share of FTP | Color |
| --- | --- | --- |
| 1 | Below 60% | Gray |
| 2 | 60–75% | Blue |
| 3 | 76–89% | Green |
| 4 | 90–104% | Yellow |
| 5 | 105–118% | Orange |
| 6 | Above 118% | Red |

Colors follow a three-second average. The TV display does not show the graph yet.

## Custom workouts

Select **More → Workouts → New workout** to build a session from timed segments. Each segment has:

| Field | Meaning |
| --- | --- |
| Minutes | 0.25–180 |
| Start W | Target power, 50–600 W in 5 W steps |
| End W | Leave empty for steady power. Set another value to ramp in 5 W steps, for example in a warm-up or cool-down |
| rpm | Leave empty to ride at any cadence. Set 40–130 for cadence prompts in this segment |

Connect a trainer with ERG mode, start pedaling and select **Start workout**. The screen shows the time left and the next segment. **− / +** moves every remaining target by 5 W. Pausing also pauses the workout, and resuming turns ERG back on. Open **Workouts** while riding to skip a segment or end the workout. ERG turns off after the last segment, and the ride continues.

Workouts are saved in the current browser. Importing Zwift `.zwo` files is not supported yet.

## Virtual gears and Zwift Click v2

Slope control adds 24 virtual gears, starting in the neutral gear 12, which sends the road grade unchanged. Each step changes the simulated gear ratio by 9%. Shift with **− / +** or **↑ / ↓**. The −6% to +8% limit still applies, so harder gears may have no effect on steep climbs.

To shift with the remotes, close Zwift and Zwift Companion, press a button to wake them and pair **Zwift Click v2** under **Other sensors**. In slope control, **+** shifts up and **−** or **B** shifts down. In ERG mode, they change the target by 5 W. The remotes sleep when idle. Press a button to reconnect.

Both remotes appear as "Zwift Click". The left one relays both, but [may stop sending buttons after about a minute](https://bikecontrol.app/blog/zwift-click-v2-with-other-trainer-apps/) unless it recently connected to the Zwift app. If that happens, pair the right remote and use **+** and **B**. Zwift publishes no specification for these remotes, and a firmware update may break support.

![Chase view of the group climbing toward a bend, with the 205 W pacer seven meters ahead](../lake-aurora-chase.jpg)
