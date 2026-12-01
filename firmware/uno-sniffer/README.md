# Everlast XV9 Passive UART Sniffer (`Arduino Uno R3`)

Zero-dependency Arduino IDE sketch (`uno-sniffer.ino`) that passively taps both `2400 baud` UART lines on the Everlast XV9 (`SW-3010-REV1.0`) simultaneously without cutting the Console ↔ Motor harness or needing a level shifter.

## 1. Mandatory Pre-Flight Safety Rules

1. **Laptop on Battery Power ONLY**: Unplug your laptop's AC wall charger, external HDMI/DisplayPort monitors, powered USB hubs, and Ethernet cables before connecting `Black (GND)` to the Arduino Uno `GND` (or put an `ADuM3160`/`ADuM4160` USB isolator inline).
2. **Do NOT Connect `Red (+12.0V)`**: Leave the treadmill's `12.0V` Red wire completely untouched. Power the Uno strictly from your battery-powered laptop's USB port.
3. **Never Touch the Safety Key**: Never bypass, splice, or jumper the physical magnetic safety key circuit.

## 2. Passive Y-Tap Wiring Diagram

Keep the 4-pin JST-XH harness **connected** between the Console (`SW-3010-REV1.0`) and the Lower Motor Controller (`MCB`), and Y-tap `White`, `Green`, and `Black` using back-probes, mini grabber clips, or a breadboard pass-through header:

```text
  UPPER CONSOLE (SW-3010-REV1.0)                    LOWER MOTOR CONTROLLER (MCB)
  ==============================                    ============================
  [Pin 1: Red +12.0V] ------------------------------------> [Red +12.0V] (DO NOT TAP!)

  [Pin 2: Black GND ] ---------+--------------------------> [Black GND ]
                               |
  [Pin 3: White TX  ] ---+--------------------------------> [White RX  ] (2400 8N1, ~3.82V)
                         |     |
  [Pin 4: Green RX  ] ---------+-----+--------------------> [Green TX  ] (2400 8N1, ~3.82V)
                         |     |     |
                         |     |     +---> [ R2: 2.2 kΩ ] ---> Pin D3  (MCB->CON)
                         |     |                                 |
                         +-----|---------> [ R1: 2.2 kΩ ] ---> Pin D2  (CON->MCB)
                               |                                 |
                               +-----------------------------> Pin GND
                                                            =====================
                                                             ARDUINO UNO R3 (5V)
                                                                     ||
                                                                [ USB Cable ]
                                                                     ||
                                                       [ Laptop on BATTERY ONLY ]
                                                       (AC Charger Disconnected!)
```

### Pinout Summary

| Treadmill Harness Wire | Signal Direction | Protection | Arduino Uno R3 Pin |
| :--- | :--- | :--- | :--- |
| **White** (`Console TX`) | `CON -> MCB` (`~3.82V` idle-high) | **`2.2 kΩ` series resistor** (`1 kΩ – 4.7 kΩ` OK) | **`D2`** |
| **Green** (`Motor TX`) | `MCB -> CON` (`~3.82V` idle-high) | **`2.2 kΩ` series resistor** (`1 kΩ – 4.7 kΩ` OK) | **`D3`** |
| **Black** (`GND`) | Common signal reference | Direct jumper | **`GND`** |
| **Red** (`+12.0V`) | Console 12V supply | **DO NOT CONNECT** | *Unconnected* |

## 3. Flash & Capture in Arduino IDE

1. Open `firmware/uno-sniffer/uno-sniffer.ino` in **Arduino IDE**.
2. Select **Tools → Board → Arduino AVR Boards → Arduino Uno** and select your Uno's **Port**.
3. Click **Upload** (you can flash on your desk before connecting to the treadmill).
4. Open **Tools → Serial Monitor**, set baud rate to **`115200 baud`**, and line ending to **`Newline`** or **`Both NL & CR`**.
5. Unplug your laptop's AC charger, connect the 3 tap wires (`GND` first, then `D2` and `D3`), and power on the treadmill.
6. Type each label into the Serial Monitor input box and press **Enter** right before performing the action:
   - `IDLE` — Belt stopped, magnetic safety key inserted
   - `START` — Press Start and let belt settle at minimum speed
   - `SPD_UP` — Step speed up 2–3 times (note km/h shown on console, e.g. `SPD_2.0`, `SPD_3.0`)
   - `INC_UP` — Step incline up 1–2 times (note % shown on console, e.g. `INC_1`, `INC_2`)
   - `STOP` — Press Stop and let belt come to rest
   - `KEY_OUT` / `KEY_IN` — Pull the magnetic safety key, then put it back
7. Copy the Serial Monitor output and paste it back here so we can finalize `firmware/xv9-bridge/include/xv9_protocol.h`.
