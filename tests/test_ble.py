"""Run with .venv/bin/python -m unittest discover -s tests on Linux."""
import asyncio
import unittest
from unittest.mock import AsyncMock, Mock, patch

from server import ble


class Subscriptions(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.client = Mock(is_connected=True)
        self.client.start_notify = AsyncMock()
        self.client.read_gatt_char = AsyncMock(return_value=bytes.fromhex("034000000c600000"))
        self.lost = asyncio.Event()

    @patch.object(ble, "emit")
    async def test_power_precedes_optional_control(self, emit):
        with patch.object(ble.asyncio, "wait_for", self.settled):
            self.assertEqual((True, True), await ble.subscribe(self.client, self.lost))
        self.assertEqual([call.args[0] for call in self.client.start_notify.await_args_list],
                         [ble.POWER, ble.CONTROL, ble.BIKE])
        emit.assert_called_once_with(ready=True, control=True, erg=True, warning="")
        self.client.write_gatt_char.assert_not_called()

    @staticmethod
    async def settled(coro, timeout):
        coro.close()
        raise TimeoutError

    @patch.object(ble, "emit")
    async def test_reset_before_feature_probe(self, emit):
        self.lost.set()
        self.assertIsNone(await ble.subscribe(self.client, self.lost))
        self.client.read_gatt_char.assert_not_called()
        emit.assert_not_called()

    @patch.object(ble, "emit")
    async def test_ftms_only_keeps_reading_when_control_probe_fails(self, emit):
        self.client.services.get_characteristic.side_effect = lambda uuid: uuid != ble.POWER
        self.client.read_gatt_char.side_effect = RuntimeError
        with patch.object(ble.asyncio, "wait_for", self.settled):
            self.assertEqual((False, False), await ble.subscribe(self.client, self.lost))
        self.assertEqual(self.client.start_notify.await_args.args[0], ble.BIKE)
        self.assertIn("failed", emit.call_args.kwargs["warning"])

    @patch.object(ble, "emit")
    async def test_read_only_monitor(self, emit):
        reader = asyncio.StreamReader()
        reader.feed_eof()
        await ble.monitor(self.client, reader, self.lost)
        self.client.start_notify.assert_awaited_once()
        characteristic, notify = self.client.start_notify.await_args.args
        self.assertEqual(characteristic, ble.uuid("2a37"))
        notify(None, bytes([6, 143]))
        emit.assert_called_with(heart=[6, 143])
        self.client.write_gatt_char.assert_not_called()

    @patch.object(ble, "emit")
    @patch.object(ble.BleakScanner, "discover", new_callable=AsyncMock)
    async def test_monitor_scan_excludes_trainer(self, discover, emit):
        discover.return_value = {
            "1": (Mock(address="a"), Mock(local_name="KICKR", service_uuids=[ble.FTMS])),
            "2": (Mock(address="b"), Mock(local_name="Watch", service_uuids=[ble.HEART])),
        }
        await ble.scan(heart=True)
        emit.assert_called_once_with(devices=[{"name": "Watch", "address": "b"}])
