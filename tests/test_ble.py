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
            self.assertTrue(await ble.subscribe(self.client, self.lost))
        self.assertEqual([call.args[0] for call in self.client.start_notify.await_args_list],
                         [ble.POWER, ble.CONTROL, ble.BIKE])
        emit.assert_called_once_with(ready=True, control=True, warning="")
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
            self.assertFalse(await ble.subscribe(self.client, self.lost))
        self.assertEqual(self.client.start_notify.await_args.args[0], ble.BIKE)
        self.assertIn("failed", emit.call_args.kwargs["warning"])
