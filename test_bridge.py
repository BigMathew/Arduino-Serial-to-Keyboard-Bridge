import unittest
from uuid import uuid4
from pathlib import Path
from unittest.mock import patch, call, MagicMock

import main


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.path = Path(__file__).with_name(f".bridge-test-{uuid4()}.json")
        self.addCleanup(self.path.unlink, missing_ok=True)
        self.state = main.AppState(self.path)
        self.bridge = main.Bridge(self.state)
        self.keyboard = self.enterContext(patch.object(main, "keyboard"))

    def test_defaults(self):
        self.assertEqual(main.build_parser().parse_args([]).baud, 9600)
        self.assertEqual(main.parse_btn_message("btn:10:down"), (10, "DOWN"))
        self.assertIsNone(main.parse_btn_message("BTN:11:DOWN"))

    def test_switch_while_held(self):
        self.bridge.handle(1, "DOWN")
        self.bridge.handle(1, "DOWN")
        config = self.state.get_config()
        config["profiles"]["Second"] = {"buttons": {"1": "b"}}
        config["active_profile"] = "Second"
        self.state.apply_config(config)
        self.assertEqual(main.AppState(self.path).active_profile, "Second")
        self.bridge.handle(1, "UP")
        self.assertEqual(self.keyboard.mock_calls, [call.press("1"), call.release("1")])

    def test_unplug(self):
        serial = MagicMock()
        serial.readline.side_effect = [b"noise", b"BTN:2:DOWN\n", OSError("Unplugged")]
        self.bridge.listen(serial)
        self.assertEqual(self.keyboard.mock_calls, [call.press("2"), call.release("2")])
        self.assertEqual(self.bridge.status()["held"], [])
        self.assertEqual(self.bridge.error, "Unplugged")

    def test_unassigned(self):
        self.state.apply_config({"profiles": {"Blank": {}}})
        self.bridge.handle(3, "DOWN")
        self.bridge.handle(3, "UP")
        self.assertFalse(self.keyboard.mock_calls)
        self.assertEqual(len(self.bridge.events), 2)


