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
        self.assertEqual(main.parse_btn_message("BTN:11:DOWN"), (11, "DOWN"))
        for line in ("BTN:0:DOWN", "BTN:20:TAP", "BTN:14:UP", "BTN:13:TAP", "BTN:01:UP"):
            self.assertIsNone(main.parse_btn_message(line))
        self.assertEqual(main.default_button_map()["10"], "0")
        self.assertTrue(all(not main.default_button_map()[str(i)] for i in range(11, 20)))

    def test_existing_profile_and_new_bindings(self):
        old = {str(i): f"f{i}" for i in range(1, 11)}
        main.save_profiles_file(self.path, {"Race": {"buttons": old}})
        state = main.AppState(self.path)
        config = state.get_config()
        buttons = config["profiles"]["Race"]["buttons"]
        self.assertEqual(buttons, {**old, **{str(i): "" for i in range(11, 20)}})
        buttons["19"] = "ctrl+b"
        state.apply_config(config)
        self.assertEqual(main.AppState(self.path).get_active_button_map(), buttons)

    def test_all_inputs(self):
        bindings = {str(i): chr(96 + i) for i in range(1, 20)}
        self.state.apply_config({"profiles": {"Race": {"buttons": bindings}}})
        for i in range(1, 14):
            for action in ("DOWN", "UP"):
                self.bridge.handle(*main.parse_btn_message(f"BTN:{i}:{action}"))
        for i in range(14, 20):
            for _ in range(2):
                self.bridge.handle(*main.parse_btn_message(f"BTN:{i}:TAP"))
        expected = [fn(chr(96 + i)) for i in range(1, 14) for fn in (call.press, call.release)]
        expected += [call.send(chr(96 + i)) for i in range(14, 20) for _ in range(2)]
        self.assertEqual(self.keyboard.mock_calls, expected)
        self.assertFalse(self.bridge.held)

    def test_tap_does_not_release_held_key(self):
        self.state.apply_config({"profiles": {"Race": {"buttons": {"13": "a", "14": "a"}}}})
        self.bridge.handle(13, "DOWN")
        self.bridge.handle(14, "TAP")
        self.bridge.handle(13, "UP")
        self.assertEqual(self.keyboard.mock_calls, [call.press("a"), call.release("a")])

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

    def test_live_status_keeps_short_press_between_frames(self):
        revision = self.bridge.status()["revision"]
        self.assertIsNone(self.bridge.status(after=revision, timeout=0))
        self.bridge.handle(2, "DOWN")
        self.bridge.handle(2, "UP")
        status = self.bridge.status(after=revision, timeout=0)
        self.assertEqual(status["held"], [])
        self.assertEqual([e["action"] for e in status["events"]], ["UP", "DOWN"])
        self.assertGreater(status["revision"], revision)

    def test_live_status_changes_on_disconnect_without_release(self):
        self.bridge.handle(3, "DOWN")
        revision = self.bridge.status()["revision"]
        serial = MagicMock()
        serial.readline.side_effect = OSError("Unplugged")
        self.bridge.listen(serial)
        status = self.bridge.status(after=revision, timeout=0)
        self.assertEqual(status["held"], [])
        self.assertEqual(status["error"], "Unplugged")
