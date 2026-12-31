# KeyBridge

Map 13 switches and six encoder directions to keyboard keys or shortcuts from a local dashboard. Python handles the serial connection and sends keys to the focused desktop application.

## Start

On this Windows PC, double-click **Start KeyBridge.cmd**. Keep the terminal open while you use the bridge. Press Ctrl+C in the terminal to stop it.

For a fresh installation use Python 3.11 or newer and run these commands from the project folder.

```sh
python -m pip install -r requirements.txt
python main.py --web-port 8080 --open
```

Open [the dashboard](http://127.0.0.1:8080) to edit profiles even without a device. Keep the server on localhost. Anyone with access to it can change keyboard mappings.

## Connect

1. Set the Arduino sketch to `Serial.begin(9600);`. Close Arduino Serial Monitor so the port is available.
2. Open **Connect**, select your COM port and click **Connect**. Use the refresh button if you plugged in the board after opening the page.
3. Choose a profile. Use **…** to create, rename or delete profiles.
4. Select a control to type a key name such as `space` or record a shortcut such as `ctrl+shift+a`. Click **Apply**, then **Save Changes** to save all edits and activate the selected profile. The active profile is stored first in `profiles.json`.
5. Check **Activity**. Unassigned buttons appear here without sending keys. Closing the browser leaves the bridge running. Use **Disconnect** to stop keyboard output.

## Interactive faceplate

**Map** zooms into the selected control and blurs the surrounding faceplate. Select a knob to assign its press, right (clockwise) or left (counterclockwise) turn. Use the previous and next arrows to navigate. **Apply** stages a change and returns to the front. **Save Changes** writes the profile and makes it active. Escape closes the editor.

**Test** shows local button presses and turns in Activity. Select an encoder to reveal the turn controls. On-screen tests never send system keystrokes. A connected device still sends keystrokes in both modes. The bridge streams Arduino events to the browser. Physical presses brighten the matching indicator. Turning an encoder moves its pointer.

Keep the six original Onshape files in `3dMFD` beside `web`. The app serves them locally and uses the bundled Three.js r180 renderer (see `web/vendor/three-LICENSE.txt`). A canvas front view is used if WebGL or the geometry is unavailable. The diagram respects reduced motion. The startup animation waits for the model, initial render and bridge status. When a device is already connected the indicators show live input only.

The Windows launcher uses port 8080 to avoid a conflict on this PC. Running `python main.py` without arguments still defaults to port 8000.

## Serial protocol

Send one line per event at 9600 baud. The dashboard groups the controls by physical position. The original ten button bindings stay in place when you open an existing profile. IDs 11–19 start unassigned. Back up profiles.json before saving with an older client, which only knows ten IDs.

| Control | ID | Action |
| --- | --- | --- |
| Ten illuminated buttons | 1–10 | DOWN / UP |
| Left, middle and right knob presses | 11–13 | DOWN / UP |
| Left knob clockwise / counterclockwise | 14 / 15 | TAP |
| Middle knob clockwise / counterclockwise | 16 / 17 | TAP |
| Right knob clockwise / counterclockwise | 18 / 19 | TAP |

A switch sends `BTN:1:DOWN` and `BTN:1:UP`. Repeated DOWN messages while held are ignored. Each detent sends one line such as `BTN:14:TAP`. KeyBridge taps the assigned shortcut once unless a switch already holds that same binding. Unassigned controls still appear in Live activity. Startup text and invalid events are ignored.

To check the [matching Uno firmware](https://github.com/BigMathew/Sim-Racing-Button-Box/tree/feature/keybridge-integration), bind button 1 to A, the left knob press to B and its clockwise and counterclockwise turns to C and D. Save, focus a blank editor and try those actions in order. Expect `abcd`.

## Command line

```sh
python main.py --list
python main.py --port COM3 --baud 9600 --open
python main.py --web-port 8080
python -m unittest
```

The port is optional. The default baud rate is 9600. The tests simulate serial input and keyboard output.
