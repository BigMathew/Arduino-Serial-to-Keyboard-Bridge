# KeyBridge

Map ten Arduino buttons to keyboard keys or shortcuts from a local dashboard. Python handles the serial connection and sends keys to the focused desktop application.

## Start

On this Windows PC, double-click **Start KeyBridge.cmd**. Keep the terminal open while you use the bridge. Press Ctrl+C in the terminal to stop it.

For a fresh installation use Python 3.11 or newer and run these commands from the project folder.

```sh
python -m pip install -r requirements.txt
python main.py --open
```

Open [the dashboard](http://127.0.0.1:8000) to edit profiles even without a device. Keep the server on localhost. Anyone with access to it can change keyboard mappings.

## Connect

1. Set the Arduino sketch to `Serial.begin(9600);`. Close Arduino Serial Monitor so the port is available.
2. Select your COM port and click **Connect**. Use the refresh button if you plugged in the board after opening the page.
3. Choose a profile. Use **…** to create, rename or delete profiles.
4. Click a button to type a key name such as `space` or record a shortcut such as `ctrl+shift+a`. Click **Apply**, then **Save profile** to save all edits and activate the selected profile. The active profile is stored first in `profiles.json`.
5. Check **Live activity**. Unassigned buttons appear here without sending keys. Closing the browser leaves the bridge running. Use **Disconnect** to stop keyboard output.

Send newline-terminated messages for buttons 1 through 10. For example, send `Serial.println("BTN:1:DOWN");` on press and `Serial.println("BTN:1:UP");` on release. Repeated DOWN messages are ignored until release. Other serial text is ignored.

## Command line

```sh
python main.py --list
python main.py --port COM3 --baud 9600 --open
python main.py --web-port 8080
python -m unittest
```

The port is optional. The default baud rate is 9600. The tests simulate serial input and keyboard output.
