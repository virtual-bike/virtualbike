"""Local FTMS and heart rate transport over BlueZ."""
import asyncio
import contextlib
import json
import sys

from bleak import BleakClient, BleakScanner


def uuid(short):
    return f"0000{short}-0000-1000-8000-00805f9b34fb"


HEART = uuid("180d")
MEASUREMENT = uuid("2a37")
FTMS = uuid("1826")
POWER = uuid("2a63")
BIKE = uuid("2ad2")
CONTROL = uuid("2ad9")
FEATURE = uuid("2acc")


def emit(**fields):
    print(json.dumps(fields), flush=True)


async def scan(heart=False):
    results = await BleakScanner.discover(timeout=8, return_adv=True)
    devices = []
    for device, ad in results.values():
        name = ad.local_name or device.name or ""
        if heart:
            if HEART in ad.service_uuids:
                devices.append(dict(name=name or "Heart rate monitor", address=device.address))
        elif FTMS in ad.service_uuids or "KICKR" in name.upper():
            devices.append(dict(name=name or "FTMS trainer", address=device.address))
    emit(devices=devices)


LINK_LOST = ("Linux lost the Bluetooth link to the trainer. Wake it and scan again. "
             "If this repeats, check the adapter for a controller reset (hci0 timeout).")


async def subscribe(client, lost):
    """Start telemetry before probing the optional FTMS control point."""
    has = client.services.get_characteristic
    power = False
    if has(POWER):
        try:
            await client.start_notify(POWER, lambda _, data: emit(cps=list(data)))
            power = True
        except Exception:
            if not has(BIKE):
                raise
    if not power:
        if not has(BIKE):
            raise RuntimeError("Missing cycling data")
        await client.start_notify(BIKE, lambda _, data: emit(data=list(data)))

    # Leave time for the initial BLE connection parameter update. With some
    # Intel controllers, probing FTMS immediately races a BlueZ link reset.
    try:
        await asyncio.wait_for(lost.wait(), timeout=3)
        return None
    except TimeoutError:
        pass

    control = erg = False
    warning = ""
    if has(CONTROL) and has(FEATURE):
        try:
            features = await client.read_gatt_char(FEATURE)
            if len(features) < 8:
                raise ValueError("Truncated FTMS features")
            settings = int.from_bytes(features[4:8], "little")
            if settings & (1 << 13 | 1 << 3):
                await client.start_notify(CONTROL, lambda _, data: emit(reply=list(data)))
                control = bool(settings & (1 << 13))
                erg = bool(settings & (1 << 3))
        except Exception as exc:
            warning = f"FTMS capability check failed ({type(exc).__name__}). Slope control unavailable."

    # Keep CPS as a fallback for trainers that omit watts in Indoor Bike Data.
    if power and has(BIKE) and client.is_connected:
        with contextlib.suppress(Exception):
            await client.start_notify(BIKE, lambda _, data: emit(data=list(data)))
    if lost.is_set() or not client.is_connected:
        return None
    emit(ready=True, control=control, erg=erg, warning=warning)
    return control, erg


async def monitor(client, reader, lost):
    """Subscribe to Heart Rate Measurement only. No control commands."""
    await client.start_notify(MEASUREMENT, lambda _, data: emit(heart=list(data)))
    emit(ready=True)
    while not lost.is_set():
        try:
            if not await asyncio.wait_for(reader.readline(), timeout=1):
                return
        except TimeoutError:
            continue
    emit(error="Heart rate monitor disconnected.")


async def ride(address, heart=False):
    reader = asyncio.StreamReader()
    loop = asyncio.get_running_loop()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    lost = asyncio.Event()
    async with BleakClient(address, disconnected_callback=lambda _: lost.set(), timeout=16) as client:
        if heart:
            return await monitor(client, reader, lost)
        modes = await subscribe(client, lost)
        if modes is None:
            emit(error=LINK_LOST)
            return
        control, erg = modes
        requested = False
        try:
            while not lost.is_set():
                try:
                    line = await asyncio.wait_for(reader.readline(), timeout=1)
                except TimeoutError:
                    continue
                if not line:
                    break
                cmd = bytes(json.loads(line))
                slope = (len(cmd) == 7 and cmd[:3] == b"\x11\0\0" and
                         -600 <= int.from_bytes(cmd[3:5], "little", signed=True) <= 800 and
                         cmd[5:] == bytes([40, 51]))
                target = (len(cmd) == 3 and cmd[0] == 5 and
                          int.from_bytes(cmd[1:], "little", signed=True) in range(1001))
                if (control and slope or erg and target or
                        (control or erg) and cmd in (b"\0", b"\x07", b"\x08\x01")):
                    requested = cmd != b"\x08\x01"
                    await client.write_gatt_char(CONTROL, cmd, response=True)
            if lost.is_set():
                emit(error=LINK_LOST)
        finally:
            if requested and client.is_connected:
                if control:
                    with contextlib.suppress(Exception):
                        await client.write_gatt_char(CONTROL, bytes([17, 0, 0, 0, 0, 40, 51]), response=True)
                        await asyncio.sleep(.3)
                with contextlib.suppress(Exception):
                    await client.write_gatt_char(CONTROL, bytes([8, 1]), response=True)


if __name__ == "__main__":
    heart = "--heart" in sys.argv
    args = sys.argv[2:] if heart else sys.argv[1:]
    try:
        asyncio.run(ride(args[0], heart) if args else scan(heart))
    except Exception as exc:
        if heart:
            emit(error="Heart rate monitor unavailable. Scan again.")
        else:
            emit(error=f"Bluetooth unavailable ({type(exc).__name__}). Wake the trainer, check BlueZ and close other apps.")
