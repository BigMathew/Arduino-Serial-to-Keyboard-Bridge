import argparse
import json
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import serial
from serial.tools import list_ports

try:
    import keyboard
except ImportError:
    keyboard = None

BUTTON_COUNT = 10
DEFAULT_PROFILE_NAME = "Default"
PROFILE_FILE = Path(__file__).with_name("profiles.json")

BTN_PATTERN = re.compile(
    r"^\s*BTN\s*:\s*(?P<button>10|[1-9])\s*:\s*(?P<action>DOWN|UP)\s*$",
    re.IGNORECASE,
)


def default_button_map() -> dict[str, str]:
    return {str(button): str(button) if button < 10 else "0" for button in range(1, BUTTON_COUNT + 1)}


def default_profiles() -> dict[str, dict[str, dict[str, str]]]:
    return {DEFAULT_PROFILE_NAME: {"buttons": default_button_map()}}


def list_serial_ports() -> list[str]:
    return [port.device for port in list_ports.comports()]


def parse_btn_message(line: str) -> tuple[int, str] | None:
    match = BTN_PATTERN.match(line)
    if not match:
        return None

    button = int(match.group("button"))
    action = match.group("action").upper()
    return button, action


def open_serial_port(port: str, baudrate: int) -> serial.Serial:
    try:
        ser = serial.Serial(port=port, baudrate=baudrate, timeout=1)
        print(f"Opened serial port {port} at {baudrate} baud")
        return ser
    except serial.SerialException as exc:
        print(f"Error opening serial port {port}: {exc}", file=sys.stderr)
        raise


def load_profiles_file(path: Path) -> dict[str, dict[str, dict[str, str]]]:
    if not path.exists():
        profiles = default_profiles()
        save_profiles_file(path, profiles)
        return profiles

    try:
        with path.open("r", encoding="utf-8") as fh:
            raw = json.load(fh)
    except (json.JSONDecodeError, OSError):
        return default_profiles()

    if not isinstance(raw, dict):
        return default_profiles()

    profiles: dict[str, dict[str, dict[str, str]]] = {}
    for name, data in raw.items():
        if not isinstance(name, str) or not isinstance(data, dict):
            continue
        buttons = data.get("buttons", {})
        if not isinstance(buttons, dict):
            buttons = {}

        normalized = {}
        for button in range(1, BUTTON_COUNT + 1):
            key_name = str(button)
            normalized[key_name] = str(buttons.get(key_name, ""))
        profiles[name] = {"buttons": normalized}

    if not profiles:
        return default_profiles()
    return profiles


def save_profiles_file(path: Path, profiles: dict[str, Any]) -> None:
    try:
        with path.open("w", encoding="utf-8") as fh:
            json.dump(profiles, fh, indent=2)
            fh.write("\n")
    except OSError as exc:
        print(f"Failed to save profiles file: {exc}", file=sys.stderr)


class AppState:
    def __init__(self, profiles_path: Path) -> None:
        self.lock = threading.Lock()
        self.profiles_path = profiles_path
        self.profiles = load_profiles_file(profiles_path)
        self.active_profile = ""
        self.active_profile = self._resolve_active_profile()

    def _resolve_active_profile(self) -> str:
        if self.active_profile in self.profiles:
            return self.active_profile
        if DEFAULT_PROFILE_NAME in self.profiles:
            return DEFAULT_PROFILE_NAME
        if self.profiles:
            return next(iter(self.profiles))
        default = default_profiles()
        self.profiles = default
        save_profiles_file(self.profiles_path, self.profiles)
        return DEFAULT_PROFILE_NAME

    def get_config(self) -> dict[str, Any]:
        with self.lock:
            return {
                "active_profile": self.active_profile,
                "profiles": self._clone_profiles(self.profiles),
            }

    def get_active_button_map(self) -> dict[str, str]:
        with self.lock:
            profile = self.profiles.get(self.active_profile, {"buttons": {}})
            return {str(button): str(value) for button, value in profile.get("buttons", {}).items()}

    def apply_config(self, payload: dict[str, Any]) -> dict[str, Any]:
        profiles = payload.get("profiles")
        if not isinstance(profiles, dict):
            raise ValueError("profiles must be an object")

        normalized = {}
        for name, value in profiles.items():
            if not isinstance(name, str) or not isinstance(value, dict):
                continue
            buttons = value.get("buttons", {})
            if not isinstance(buttons, dict):
                buttons = {}

            normalized_buttons: dict[str, str] = {}
            for button in range(1, BUTTON_COUNT + 1):
                btn_key = str(button)
                raw_value = buttons.get(btn_key, "")
                normalized_buttons[btn_key] = str(raw_value) if raw_value is not None else ""
            normalized[name] = {"buttons": normalized_buttons}

        if not normalized:
            raise ValueError("at least one profile is required")

        active = payload.get("active_profile")
        if active not in normalized:
            active = next(iter(normalized))

        with self.lock:
            self.profiles = normalized
            self.active_profile = active
            save_profiles_file(self.profiles_path, self.profiles)

        return self.get_config()

    @staticmethod
    def _clone_profiles(profiles: dict[str, Any]) -> dict[str, Any]:
        return {
            name: {"buttons": dict(data.get("buttons", {}))}
            for name, data in profiles.items()
        }


HTML_PAGE = """
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Arduino Button Profiles</title>
    <style>
        :root {
            --bg: #101828;
            --panel: #1d2939;
            --panel-alt: #0f172a;
            --border: #334155;
            --text: #e2e8f0;
            --muted: #a0aec0;
            --accent: #60a5fa;
            --danger: #f87171;
            --success: #4ade80;
        }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            font-family: Arial, sans-serif;
            background: var(--bg);
            color: var(--text);
        }
        .container {
            max-width: 980px;
            margin: 40px auto;
            padding: 24px;
        }
        .panel {
            background: var(--panel);
            border: 1px solid var(--border);
            border-radius: 14px;
            padding: 20px;
            box-shadow: 0 8px 24px rgba(0,0,0,0.2);
        }
        h1 {
            margin-top: 0;
            font-size: 2rem;
        }
        .toolbar {
            display: flex;
            gap: 12px;
            align-items: center;
            flex-wrap: wrap;
            margin-bottom: 18px;
        }
        select, input, button {
            font-size: 1rem;
            border-radius: 10px;
            border: 1px solid var(--border);
            padding: 10px 12px;
        }
        select, input {
            background: var(--panel-alt);
            color: var(--text);
        }
        button {
            background: var(--accent);
            color: #08111d;
            cursor: pointer;
            border: none;
            font-weight: 700;
        }
        button.secondary {
            background: #374151;
            color: var(--text);
        }
        button.danger {
            background: var(--danger);
            color: white;
        }
        .grid {
            display: grid;
            grid-template-columns: repeat(5, minmax(120px, 1fr));
            gap: 12px;
            margin-top: 20px;
        }
        .button-card {
            background: rgba(15, 23, 42, 0.85);
            border: 1px solid var(--border);
            border-radius: 12px;
            padding: 12px;
        }
        .button-card label {
            display: block;
            color: var(--muted);
            margin-bottom: 8px;
            font-weight: 700;
        }
        .button-card input {
            width: 100%;
        }
        @media (max-width: 760px) {
            .grid {
                grid-template-columns: repeat(2, minmax(120px, 1fr));
            }
        }
        .status {
            min-height: 24px;
            margin-top: 16px;
            color: var(--success);
            font-weight: 700;
        }
        .status.error {
            color: var(--danger);
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="panel">
            <h1>Button Mapper</h1>
            <div class="toolbar">
                <select id="profileSelect"></select>
                <input id="renameProfileName" type="text" placeholder="Rename profile" />
                <button id="renameProfileBtn" class="secondary">Rename</button>
                <button id="saveBtn">Save profile</button>
                <button id="newProfileBtn" class="secondary">New profile</button>
                <button id="deleteProfileBtn" class="danger">Delete</button>
            </div>

            <div class="toolbar">
                <input id="newProfileName" type="text" placeholder="New profile name" />
                <button id="createProfileBtn" class="secondary">Create</button>
            </div>

            <div id="status" class="status"></div>

            <div id="buttonGrid" class="grid"></div>
        </div>
    </div>

    <script>
        const state = {
            activeProfile: '',
            profiles: {}
        };

        const profileSelect = document.getElementById('profileSelect');
        const renameProfileName = document.getElementById('renameProfileName');
        const newProfileName = document.getElementById('newProfileName');
        const statusBox = document.getElementById('status');
        const buttonGrid = document.getElementById('buttonGrid');

        function showStatus(message, isError = false) {
            statusBox.textContent = message;
            statusBox.classList.toggle('error', isError);
        }

        function renderProfileOptions() {
            profileSelect.innerHTML = '';
            const names = Object.keys(state.profiles || {});
            names.forEach((name) => {
                const option = document.createElement('option');
                option.value = name;
                option.textContent = name;
                if (name === state.activeProfile) option.selected = true;
                profileSelect.appendChild(option);
            });

            if (state.activeProfile && state.profiles[state.activeProfile]) {
                renameProfileName.value = state.activeProfile;
            }
        }

        function renderButtons() {
            buttonGrid.innerHTML = '';
            const buttons = state.profiles[state.activeProfile]?.buttons || {};
            for (let i = 1; i <= 10; i++) {
                const card = document.createElement('div');
                card.className = 'button-card';
                const label = document.createElement('label');
                label.textContent = `Button ${i}`;
                const input = document.createElement('input');
                input.type = 'text';
                input.value = buttons[String(i)] || '';
                input.placeholder = 'e.g. a, space, left, ctrl+shift';
                input.addEventListener('input', () => {
                    if (!state.profiles[state.activeProfile]) return;
                    state.profiles[state.activeProfile].buttons[String(i)] = input.value;
                });
                card.appendChild(label);
                card.appendChild(input);
                buttonGrid.appendChild(card);
            }
        }

        async function refreshConfig() {
            try {
                const response = await fetch('/api/config');
                if (!response.ok) throw new Error('Failed to load config');
                const data = await response.json();
                state.activeProfile = data.active_profile || Object.keys(data.profiles || {})[0] || '';
                state.profiles = data.profiles || {};
                renderProfileOptions();
                renderButtons();
            } catch (error) {
                showStatus(error.message, true);
            }
        }

        async function saveConfig() {
            if (!state.activeProfile) {
                showStatus('Select or create a profile first.', true);
                return;
            }

            try {
                const response = await fetch('/api/config', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        active_profile: state.activeProfile,
                        profiles: state.profiles
                    })
                });

                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data.error || 'Save failed');
                }
                state.profiles = data.profiles || state.profiles;
                state.activeProfile = data.active_profile || state.activeProfile;
                renderProfileOptions();
                renderButtons();
                showStatus('Profile saved.');
            } catch (error) {
                showStatus(error.message, true);
            }
        }

        function createProfile() {
            const name = newProfileName.value.trim();
            if (!name) {
                showStatus('Enter a profile name.', true);
                return;
            }
            if (state.profiles[name]) {
                showStatus('That profile already exists.', true);
                return;
            }

            const blankButtons = {};
            for (let i = 1; i <= 10; i++) blankButtons[String(i)] = '';
            state.profiles[name] = { buttons: blankButtons };
            state.activeProfile = name;
            newProfileName.value = '';
            renderProfileOptions();
            renderButtons();
            saveConfig();
        }

        function deleteActiveProfile() {
            if (!state.activeProfile) return;
            const names = Object.keys(state.profiles);
            if (names.length <= 1) {
                showStatus('Keep at least one profile.', true);
                return;
            }
            delete state.profiles[state.activeProfile];
            state.activeProfile = Object.keys(state.profiles)[0];
            saveConfig();
        }

        function renameActiveProfile() {
            const newName = renameProfileName.value.trim();
            if (!state.activeProfile) {
                showStatus('Select a profile first.', true);
                return;
            }
            if (!newName) {
                showStatus('Enter a new profile name.', true);
                return;
            }
            if (state.profiles[newName] && newName !== state.activeProfile) {
                showStatus('That profile name already exists.', true);
                return;
            }

            const profileData = state.profiles[state.activeProfile];
            delete state.profiles[state.activeProfile];
            state.profiles[newName] = profileData;
            state.activeProfile = newName;
            renderProfileOptions();
            renderButtons();
            saveConfig();
        }

        profileSelect.addEventListener('change', (event) => {
            state.activeProfile = event.target.value;
            renderButtons();
        });

        document.getElementById('saveBtn').addEventListener('click', saveConfig);
        document.getElementById('newProfileBtn').addEventListener('click', () => {
            const name = `Profile ${Object.keys(state.profiles).length + 1}`;
            if (state.profiles[name]) {
                showStatus('Profile name already exists.', true);
                return;
            }
            const blankButtons = {};
            for (let i = 1; i <= 10; i++) blankButtons[String(i)] = '';
            state.profiles[name] = { buttons: blankButtons };
            state.activeProfile = name;
            renderProfileOptions();
            renderButtons();
            saveConfig();
        });
        document.getElementById('createProfileBtn').addEventListener('click', createProfile);
        document.getElementById('renameProfileBtn').addEventListener('click', renameActiveProfile);
        document.getElementById('deleteProfileBtn').addEventListener('click', deleteActiveProfile);

        refreshConfig();
    </script>
</body>
</html>
"""


class ButtonRequestHandler(BaseHTTPRequestHandler):
    state: AppState

    def do_GET(self) -> None:
        if self.path == "/":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(HTML_PAGE.encode("utf-8"))
            return

        if self.path == "/api/config":
            self.send_json(self.state.get_config())
            return

        self.send_error(404, "Not found")

    def do_POST(self) -> None:
        if self.path != "/api/config":
            self.send_error(404, "Not found")
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8")) if raw else {}
            if not isinstance(payload, dict):
                raise ValueError("JSON body must be an object")
            config = self.state.apply_config(payload)
            self.send_json(config)
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            self.send_json({"error": str(exc)}, status=400)

    def send_json(self, payload: dict[str, Any], status: int = 200) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format: str, *args: Any) -> None:
        return


def serial_listener(ser: serial.Serial, state: AppState) -> None:
    active_keys: set[int] = set()

    while True:
        raw = ser.readline()
        if not raw or all(b == 0 for b in raw):
            continue

        try:
            line = raw.decode("utf-8", errors="replace").strip()
        except Exception as exc:
            print(f"Failed to decode serial data: {exc}", file=sys.stderr)
            continue

        if not line:
            continue

        parsed = parse_btn_message(line)
        if parsed is None:
            continue

        button, action = parsed
        key_map = state.get_active_button_map()
        key = key_map.get(str(button), "").strip()

        if not key:
            print(f"No key configured for button {button}")
            continue

        if keyboard is None:
            print(
                "Keyboard support is not installed. "
                "Run: python -m pip install keyboard",
                file=sys.stderr,
            )
            continue

        try:
            if action == "DOWN":
                if button in active_keys:
                    continue
                keyboard.press(key)
                active_keys.add(button)
                print(f"Held key: {key}")
            elif action == "UP":
                if button not in active_keys:
                    continue
                keyboard.release(key)
                active_keys.remove(button)
                print(f"Released key: {key}")
        except Exception as exc:
            print(f"Failed to handle key {key}: {exc}", file=sys.stderr)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Arduino button reader with a local web panel.")
    parser.add_argument("--port", "-p", help="Serial port name (COMx or /dev/ttyXXX)")
    parser.add_argument("--baud", "-b", type=int, default=115200, help="Baud rate (default: 115200)")
    parser.add_argument("--host", default="127.0.0.1", help="Web host for the local UI (default: 127.0.0.1)")
    parser.add_argument("--web-port", type=int, default=8000, help="Local web UI port (default: 8000)")
    parser.add_argument("--list", action="store_true", help="List available serial ports and exit")
    return parser


def run(port: str, baudrate: int, host: str, web_port: int) -> None:
    state = AppState(PROFILE_FILE)
    print(f"Loaded profiles from {PROFILE_FILE}")

    server = ThreadingHTTPServer((host, web_port), ButtonRequestHandler)
    server.RequestHandlerClass.state = state
    print(f"Web UI is running at http://{host}:{web_port}")

    with open_serial_port(port, baudrate) as ser:
        thread = threading.Thread(target=serial_listener, args=(ser, state), daemon=True)
        thread.start()
        print("Waiting for Arduino button events... (press Ctrl+C to stop)")
        try:
            server.serve_forever()
        finally:
            server.server_close()


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    if args.list:
        ports = list_serial_ports()
        if not ports:
            print("No serial ports found.")
            return 0
        print("Available serial ports:")
        for port in ports:
            print(f"  {port}")
        return 0

    if not args.port:
        print("Error: --port is required unless --list is used.", file=sys.stderr)
        parser.print_help()
        return 1

    try:
        run(args.port, args.baud, args.host, args.web_port)
    except KeyboardInterrupt:
        print("\nStopped by user.")
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
