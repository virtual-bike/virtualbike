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

Select **Connect trainer → Other sensors → Power meter → Pair** and choose your pedals or cranks. Any sensor with the Bluetooth Cycling Power service works, including Favero Assioma. Its power and cadence replace the trainer's in the HUD, physics, races and FIT files. The trainer still controls resistance and supplies cadence if the meter has none. If the meter disconnects, the ride pauses and returns to trainer power. A [heart rate monitor](Activities.md) pairs separately.

Power meters and the Zwift Click need Web Bluetooth. The Linux bridge does not carry them.

## ERG mode

ERG appears when the trainer reports support for FTMS target power. Set 50–600 W and select **Enable ERG mode**, then start the ride. The trainer adjusts resistance as your cadence changes. Use **− / +** or **↑ / ↓** to change the target by 5 W while riding. The app moves the target by at most 25 W per second, starting near your current power. The route still sets your virtual speed. Pausing turns ERG off.

The trainer holds the target using its own power measurement. Pedals may read a few watts higher or lower than the target.

## Virtual gears and Zwift Click v2

Slope control adds 24 virtual gears, starting in the neutral gear 12, which sends the road grade unchanged. Each step changes the simulated gear ratio by 9%. Shift with **− / +** or **↑ / ↓**. The −6% to +8% limit still applies, so harder gears may have no effect on steep climbs.

To shift with the remotes, close Zwift and Zwift Companion, press a button to wake them and pair **Zwift Click v2** under **Other sensors**. **+** shifts up. **−** or **B** shifts down. Gears are off in ERG mode. The remotes sleep when idle. Press a button to reconnect.

Both remotes appear as "Zwift Click". The left one relays both, but [may stop sending buttons after about a minute](https://bikecontrol.app/blog/zwift-click-v2-with-other-trainer-apps/) unless it recently connected to the Zwift app. If that happens, pair the right remote and use **+** and **B**. Zwift publishes no specification for these remotes, and a firmware update may break support.

![Chase view of the group climbing toward a bend, with the 205 W pacer seven meters ahead](../lake-aurora-chase.jpg)
