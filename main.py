import argparse
import re
import sys

import serial
from serial.tools import list_ports

try:
    import keyboard
except ImportError:
    keyboard = None

# Configure the key that should be sent for each button press.
# Replace the values below with your desired keys.
# Examples: 'a', 'b', 'enter', 'space', 'left', 'right', 'ctrl+shift', etc.
BUTTON_KEY_MAP = {
    1: "1",
    2: "2",
    3: "3",
    4: "4",
    5: "5",
    6: "6",
    7: "7",
    8: "8",
    9: "9",
    10: "0",
}

BTN_PATTERN = re.compile(
    r"^\s*BTN\s*:\s*(?P<button>10|[1-9])\s*:\s*(?P<action>DOWN|UP)\s*$",
    re.IGNORECASE,
)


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


def run(port: str, baudrate: int) -> None:
    active_keys: set[int] = set()

    with open_serial_port(port, baudrate) as ser:
        print("Waiting for Arduino button events... (press Ctrl+C to stop)")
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
                print(f"Ignored: {line!r}")
                continue

            button, action = parsed
            print(f"Button {button}: {action}")

            key = BUTTON_KEY_MAP.get(button)
            if key is None:
                print(f"No key configured for button {button}", file=sys.stderr)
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
    parser = argparse.ArgumentParser(description="Read Arduino button events from a serial port.")
    parser.add_argument("--port", "-p", help="Serial port name (COMx or /dev/ttyXXX)")
    parser.add_argument("--baud", "-b", type=int, default=115200, help="Baud rate (default: 115200)")
    parser.add_argument("--list", action="store_true", help="List available serial ports and exit")
    return parser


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
        run(args.port, args.baud)
    except KeyboardInterrupt:
        print("\nStopped by user.")
        return 0
    except Exception:
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
