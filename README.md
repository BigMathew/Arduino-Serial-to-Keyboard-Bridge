# Arduino Serial Button Reader

Simple Python app to read Arduino button events over serial. It expects Arduino messages like:

- `BTN:1:DOWN`
- `BTN:2:UP`
- `BTN:4:DOWN`

## Setup

1. Install the dependency:

```bash
pip install -r requirements.txt
```

2. Run the app with your serial port:

```bash
python main.py --port COM3 --baud 115200
```

3. To list available ports:

```bash
python main.py --list
```

## Keyboard mapping

Configure which key each button sends by editing `main.py` near the top:

```python
BUTTON_KEY_MAP = {
    1: "a",
    2: "b",
    3: "c",
    4: "d",
}
```

- `DOWN` events trigger the key press
- `UP` events are ignored for keyboard output

## Behavior

- Parses only `BTN:<1-4>:DOWN` or `BTN:<1-4>:UP`
- Prints button events to the console
- Ignores any other serial text
