"""Local FTMS transport over BlueZ. Print only trainer data on the JSON pipe."""
import asyncio
import contextlib
import json
import sys

from bleak import BleakClient, BleakScanner


def uuid(short):
    return f"0000{short}-0000-1000-8000-00805f9b34fb"


FTMS = uuid("1826")
BIKE = uuid("2ad2")
CONTROL = uuid("2ad9")
FEATURE = uuid("2acc")


def emit(**fields):
    print(json.dumps(fields), flush=True)


async def scan():
    results = await BleakScanner.discover(timeout=5, return_adv=True)
    devices = []
    for device, ad in results.values():
        name = ad.local_name or device.name or ""
        if FTMS in ad.service_uuids or "KICKR" in name.upper():
            devices.append(dict(name=name or "FTMS trainer", address=device.address))
    emit(devices=devices)


async def ride(address):
    reader = asyncio.StreamReader()
    loop = asyncio.get_running_loop()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    lost = asyncio.Event()
    async with BleakClient(address, disconnected_callback=lambda _: lost.set(), timeout=16) as client:
        if not client.services.get_characteristic(BIKE):
            emit(error="No FTMS Indoor Bike Data. Check trainer firmware and disconnect other apps.")
            return
        await client.start_notify(BIKE, lambda _, data: emit(data=list(data)))
        control = False
        if client.services.get_characteristic(CONTROL):
            with contextlib.suppress(Exception):
                features = await client.read_gatt_char(FEATURE)
                if int.from_bytes(features[4:8], "little") & (1 << 13):
                    await client.start_notify(CONTROL, lambda _, data: emit(reply=list(data)))
                    control = True
        emit(ready=True, control=control)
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
                if control and (slope or cmd in (b"\0", b"\x07", b"\x08\x01")):
                    requested = cmd != b"\x08\x01"
                    await client.write_gatt_char(CONTROL, cmd, response=True)
        finally:
            if requested and client.is_connected:
                with contextlib.suppress(Exception):
                    await client.write_gatt_char(CONTROL, bytes([17, 0, 0, 0, 0, 40, 51]), response=True)
                    await asyncio.sleep(.3)
                    await client.write_gatt_char(CONTROL, bytes([8, 1]), response=True)


if __name__ == "__main__":
    try:
        asyncio.run(scan() if len(sys.argv) == 1 else ride(sys.argv[1]))
    except Exception as exc:
        emit(error=f"Bluetooth unavailable ({type(exc).__name__}). Wake the trainer, check BlueZ and close other apps.")
