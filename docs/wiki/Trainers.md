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

![Chase view of the group climbing toward a bend, with the 205 W pacer seven meters ahead](../lake-aurora-chase.jpg)
