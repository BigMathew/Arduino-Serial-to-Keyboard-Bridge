import argparse
from collections import deque
from datetime import datetime
import webbrowser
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

SWITCH_COUNT = 13
BUTTON_COUNT = 19
DEFAULT_PROFILE_NAME = "Default"
PROFILE_FILE = Path(__file__).with_name("profiles.json")

BTN_PATTERN = re.compile(
    r"^\s*BTN\s*:\s*(?P<button>1[0-9]|[1-9])\s*:\s*(?P<action>DOWN|UP|TAP)\s*$",
    re.IGNORECASE,
)


def default_button_map() -> dict[str, str]:
    return {str(button): str(button % 10) if button <= 10 else "" for button in range(1, BUTTON_COUNT + 1)}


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
    if (action == "TAP") != (button > SWITCH_COUNT):
        return None
    return button, action


def open_serial_port(port: str, baudrate: int) -> serial.Serial:
    try:
        ser = serial.Serial(port=port, baudrate=baudrate, timeout=0.25)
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
    temp = path.with_suffix(".json.tmp")
    temp.write_text(json.dumps(profiles, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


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
            # Keep the active profile first so older profile files stay compatible.
            ordered = {active: normalized[active], **normalized}
            save_profiles_file(self.profiles_path, ordered)
            self.profiles = ordered
            self.active_profile = active

        return self.get_config()

    @staticmethod
    def _clone_profiles(profiles: dict[str, Any]) -> dict[str, Any]:
        return {
            name: {"buttons": dict(data.get("buttons", {}))}
            for name, data in profiles.items()
        }


class Bridge:
    def __init__(self, state):
        self.state = state
        self.control = threading.Lock()
        self.lock = threading.Condition()
        self.revision = 0
        self.thread = None
        self.stop = threading.Event()
        self.port = None
        self.baud = 9600
        self.held = {}
        self.events = deque(maxlen=50)
        self.sequence = 0
        self.error = ""

    def _changed(self):
        # Called while holding the condition. Never write to a browser under this lock.
        self.revision += 1
        self.lock.notify_all()

    def status(self, after=None, timeout=10):
        with self.lock:
            if after is not None and not self.lock.wait_for(lambda: self.revision != after, timeout):
                return None
            return dict(revision=self.revision, port=self.port, baud=self.baud, held=list(self.held),
                        events=list(self.events), error=self.error)

    def connect(self, port, baud):
        with self.control:
            if self.port:
                raise ValueError("Disconnect the current device first.")
            if self.thread:
                self.thread.join()
            ser = open_serial_port(port, baud)
            self.stop.clear()
            with self.lock:
                self.port, self.baud, self.error = port, baud, ""
                self._changed()
            self.thread = threading.Thread(target=self.listen, args=(ser,), daemon=True)
            self.thread.start()

    def disconnect(self):
        with self.control:
            self.stop.set()
            if self.thread:
                self.thread.join()

    def handle(self, button, action):
        with self.lock:
            key = self.state.get_active_button_map().get(str(button), "").strip()
            if action == "TAP":
                # A turn must never release a key held by a physical switch.
                if key and key not in self.held.values():
                    if keyboard is None:
                        raise ValueError("Install keyboard to enable output.")
                    keyboard.send(key)
            elif action == "DOWN":
                if button in self.held:
                    return
                if key and key not in self.held.values():
                    if keyboard is None:
                        raise ValueError("Install keyboard to enable output.")
                    keyboard.press(key)
                self.held[button] = key
            else:
                if button not in self.held:
                    return
                key = self.held[button]
                if key and list(self.held.values()).count(key) == 1:
                    keyboard.release(key)
                del self.held[button]
            self.sequence += 1
            self.events.appendleft(dict(id=self.sequence, time=datetime.now().strftime("%H:%M:%S"),
                                        button=button, action=action, key=key))
            self._changed()
            print(f"Button {button} {action} {key}")

    def listen(self, ser):
        try:
            with ser:
                while not self.stop.is_set():
                    raw = ser.readline(128)
                    event = parse_btn_message(raw.decode(errors="replace"))
                    if event:
                        try:
                            self.handle(*event)
                        except Exception as exc:
                            with self.lock:
                                self.error = f"Button {event[0]}: {exc}"
                                self._changed()
        except Exception as exc:
            with self.lock:
                self.error = str(exc)
        finally:
            with self.lock:
                for key in set(self.held.values()) - {""}:
                    try:
                        keyboard.release(key)
                    except Exception as exc:
                        self.error = str(exc)
                self.held.clear()
                self.port = None
                self._changed()


ROOT = Path(__file__).resolve().parent
ASSETS = {
    "/": ("web/index.html", "text/html"),
    "/style.css": ("web/style.css", "text/css"),
    "/board.svg": ("web/board.svg", "image/svg+xml"),
    **{f"/{name}.js": (f"web/{name}.js", "text/javascript")
       for name in ("app", "faceplate", "finish", "vendor/three")},
    "/vendor/three-LICENSE.txt": ("web/vendor/three-LICENSE.txt", "text/plain"),
    **{f"/parts/{part}.glb": (f"3dMFD/Case - {name}.glb", "model/gltf-binary")
       for part, name in {
           "face": "Face Plate", "tray": "Bottom Tray", "cover": "Back Cover",
           "interface": "Button Interface Layer", "switch": "Led casing",
           "encoder": "Ô²½Ç17",
       }.items()},
}


class ButtonRequestHandler(BaseHTTPRequestHandler):
    state: AppState
    bridge: Bridge

    def do_GET(self):
        if self.path in ASSETS:
            name, mime = ASSETS[self.path]
            try:
                data = (ROOT / name).read_bytes()
            except FileNotFoundError:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
        elif self.path == "/api/config":
            self.send_json(self.state.get_config())
        elif self.path == "/api/status":
            self.send_json(self.bridge.status())
        elif self.path == "/api/live":
            self.stream_status()
        elif self.path == "/api/ports":
            self.send_json({"ports": list_serial_ports()})
        else:
            self.send_error(404)

    def stream_status(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        revision = None
        try:
            while True:
                status = self.bridge.status(after=revision)
                if status is None:
                    self.wfile.write(b": keepalive\n\n")
                else:
                    revision = status["revision"]
                    self.wfile.write(b"data: " + json.dumps(status).encode() + b"\n\n")
                self.wfile.flush()
        except (ConnectionError, TimeoutError):
            pass  # The tab was closed or reloaded.

    def do_POST(self):
        origin = self.headers.get("Origin")
        if (self.headers.get_content_type() != "application/json" or
                origin and origin != "http://" + self.headers.get("Host", "")):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 1048576:
                raise ValueError("Invalid request size")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError("JSON body must be an object")
            if self.path == "/api/config":
                self.send_json(self.state.apply_config(payload))
                return
            if self.path == "/api/connect":
                port = payload.get("port")
                baud = int(payload.get("baud", 0))
                if port not in list_serial_ports() or not 0 < baud <= 4000000:
                    raise ValueError("Select an available port and valid baud rate.")
                self.bridge.connect(port, baud)
            elif self.path == "/api/disconnect":
                self.bridge.disconnect()
            else:
                self.send_error(404)
                return
            self.send_json(self.bridge.status())
        except (ValueError, TypeError, OSError) as exc:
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


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Arduino button reader with a local web panel.")
    parser.add_argument("--port", "-p", help="Serial port name (COMx or /dev/ttyXXX)")
    parser.add_argument("--baud", "-b", type=int, default=9600, help="Baud rate (default: 9600)")
    parser.add_argument("--host", default="127.0.0.1", help="Web host for the local UI (default: 127.0.0.1)")
    parser.add_argument("--web-port", type=int, default=8000, help="Local web UI port (default: 8000)")
    parser.add_argument("--list", action="store_true", help="List available serial ports and exit")
    parser.add_argument("--open", action="store_true", help="Open the dashboard in your browser")
    return parser


def run(port: str | None, baudrate: int, host: str, web_port: int, launch=False) -> None:
    state = AppState(PROFILE_FILE)
    bridge = Bridge(state)
    bridge.baud = baudrate
    ButtonRequestHandler.state = state
    ButtonRequestHandler.bridge = bridge
    with ThreadingHTTPServer((host, web_port), ButtonRequestHandler) as server:
        url = f"http://{host}:{server.server_port}"
        print(f"Web UI is running at {url}")
        try:
            if port:
                try:
                    bridge.connect(port, baudrate)
                except (OSError, ValueError) as exc:
                    bridge.error = str(exc)
            if launch:
                webbrowser.open(url)
            server.serve_forever()
        finally:
            bridge.disconnect()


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

    try:
        run(args.port, args.baud, args.host, args.web_port, args.open)
    except KeyboardInterrupt:
        print("\nStopped by user.")
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
