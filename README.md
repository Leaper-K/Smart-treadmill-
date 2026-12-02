# Smart Treadmill — Everlast XV9 BLE FTMS Bridge

Turns an **Everlast XV9** treadmill (console PCB `SW-3010-REV1.0`) into a **Bluetooth FTMS smart treadmill**. An ESP32-S3 sits between the console and the motor controller (man-in-the-middle). It passes the factory console signals through untouched, and lets phone apps or training apps set **speed and incline** over Bluetooth.

> **Status: working on the real treadmill.** The ESP32-S3 bridge controls speed (1.0–16.0 km/h) and incline (levels 0–12) over BLE FTMS. The physical console buttons and the magnetic safety key still work.

---

## What's in this repo

| Folder | What it is |
| :--- | :--- |
| [`firmware/xv9-bridge`](firmware/xv9-bridge) | **Main firmware.** ESP32-S3 PlatformIO project: PDM-16b MitM + BLE FTMS server (`Everlast-XV9-FTMS`) |
| [`mobile-controller`](mobile-controller) | Phone web app (Web Bluetooth PWA) that replaces the console display: speed, incline, pace, distance, time, start/stop |
| [`android-app`](android-app) | Native Android controller app (Java, no Gradle). Includes a prebuilt `Everlast-XV9-Controller.apk` |
| [`firmware/uno-sniffer`](firmware/uno-sniffer) | Arduino Uno bench tool used to reverse-engineer the bus. Also a laptop "virtual console" |
| [`firmware/cyd-scope`](firmware/cyd-scope) | ESP32 "Cheap Yellow Display" mini-oscilloscope for checking voltage, polarity and timing |
| [`src/`](src) | React + Vite workbench: bench simulator, wiring diagrams, protocol lab, firmware notes |
| [`video/`](video) | Animated 1080p YouTube explainer generator (Canvas + Puppeteer + ffmpeg + AI voice-over) |

---

## How it works

```mermaid
flowchart LR
  Console["XV9 Console<br/>SW-3010-REV1.0"] -- "White: PDM-16b<br/>speed/incline frames" --> ESP["ESP32-S3<br/>xv9-bridge"]
  ESP -- "White: PDM-16b<br/>(mirrored or BLE-overridden)" --> MCB["Motor Controller<br/>(MCB)"]
  MCB -- "Green: 969 µs<br/>heartbeat" --> ESP
  ESP -- "Green: heartbeat" --> Console
  Phone["Phone / Training App"] <-- "BLE FTMS 0x1826" --> ESP
```

### The XV9 bus (measured on the bench with a logic analyser)

- **4-pin JST-XH harness:** Red `+12 V`, Black `GND`, White (console → motor), Green (motor → console).
- **White (console → motor):** idle-high, about 3.8 V, **16-bit pulse-distance modulation** at **10 Hz**.
  - Each bit is a 500 µs LOW followed by a HIGH gap: 500 µs = `1`, 1500 µs = `0`.
  - Each frame is two bytes sent LSB-first: `[register, value]`.
  - Power-on / key-in handshake: `E1:3A E2:32 E3:32 E4:0A E5:07 E6:07 EE:B6` (each sent ×3).
  - Running: frames alternate between `0xF1` speed (`km/h × 10`, 10–160) and `0xF2` incline (level 0–12).
- **Green (motor → console):** idle-low, one ~969 µs HIGH "MCB alive" pulse every ~100 ms.

All of these constants are in [`xv9_protocol.h`](firmware/xv9-bridge/include/xv9_protocol.h).

### BLE FTMS interface

| Item | Value |
| :--- | :--- |
| Device name | `Everlast-XV9-FTMS` |
| Service | Fitness Machine `0x1826` |
| Treadmill Data | `0x2ACD` (notify): speed, incline, distance, elapsed time |
| Control Point | `0x2AD9` (write/indicate) |
| Supported opcodes | `0x00` Request Control, `0x01` Reset, `0x02` Set Target Speed (0.01 km/h), `0x03` Set Target Incline, `0x07` Start/Resume, `0x08` Stop/Pause |
| Speed range | 1.0–16.0 km/h, 0.1 km/h steps |
| Incline range | Level 0–12, integer steps |

Speed changes are ramped smoothly (about 0.8 km/h per second) to match the factory feel.

---

## Safety design

> [!CAUTION]
> **Never bypass, splice, jumper or emulate the magnetic safety key circuit.**

- **Lockstep gating:** the ESP32 only sends a motor frame when it has just received a real console frame. Pulling the safety key stops the console frames, so the motor stops immediately and BLE control is disarmed.
- **Console override wins:** pressing any speed or incline button on the physical console takes control back from BLE straight away (with a 5 s cooldown).
- **Passive by default when idle:** while BLE isn't controlling the treadmill, the console signal is mirrored to the motor in under 1 µs. Boot and handshake sequences pass through unchanged, so there are no error beeps.
- **Incline auto-zeros** when the belt stops, matching factory behaviour.

---

## Hardware & wiring

- **MCU:** ESP32-S3-WROOM-1 (DevKitC-1)
- **Power:** treadmill Red `12 V` → **MP1584EN buck trimmed to 5.00 V** → ESP32 `5V/VIN`
- **Ground:** Black, star-grounded to the ESP32 `GND`

| Signal | Treadmill side | Interface | ESP32-S3 pin |
| :--- | :--- | :--- | :--- |
| Console TX | Console **White** (cut, console side) | 2.2 kΩ / 3.3 kΩ divider to GND | `GPIO 4` (in) |
| Motor RX | Motor **White** (cut, motor side) | 74AHCT125 3.3 V → 5 V push-pull buffer | `GPIO 5` (out) |
| Motor TX | **Green** heartbeat | 2.2 kΩ / 3.3 kΩ divider to GND | `GPIO 6` (in) |
| Console RX | **Green** to console (optional relay) | buffer | `GPIO 7` (out) |

> [!IMPORTANT]
> Do **not** use a BSS138 level shifter on the White line. The console White output is a high-side PNP switch that needs a pull-down. The motor input is an optocoupler that needs real push-pull drive current. Full details are in [`firmware/xv9-bridge/README.md`](firmware/xv9-bridge/README.md).

---

## Getting started

### 1. Flash the bridge firmware

Requires [PlatformIO](https://platformio.org/).

```powershell
pio run -d firmware/xv9-bridge -t upload
pio device monitor -d firmware/xv9-bridge     # 115200 baud
```

Serial commands: `STATUS`, `SNIFF` (pass-through only), `MITM` (enable BLE control).

### 2. Control it

- **Training apps:** any app that supports FTMS treadmills (e.g. Zwift, Kinomap) can pair with `Everlast-XV9-FTMS`.
- **Phone web controller:** run `mobile-controller/start_controller.bat` (or `node mobile-controller/serve.mjs`), then open the page in Chrome on Android. Web Bluetooth needs HTTPS or `localhost`.
- **Android app:** install [`android-app/Everlast-XV9-Controller.apk`](android-app/Everlast-XV9-Controller.apk). To rebuild it, run `android-app/build_apk.ps1` (needs the Android SDK build-tools 35 and Android Studio's JBR).

### 3. Workbench web app (optional)

```powershell
npm install
npm run dev        # http://localhost:3000
```

---

## Reverse-engineering tools

- **`firmware/cyd-scope`:** measures peak voltage, idle polarity and pulse timing on the White and Green lines. Power the CYD from a battery bank when it's clipped to treadmill ground.
- **`firmware/uno-sniffer`:** Arduino Uno MitM controller and capture tool. `start_capture.bat` logs the bus, and `start_virtual_console.bat` lets a laptop drive the treadmill (`START`, `SPD <km/h>`, `INC <0-12>`, `STOP`, `CON`). Run the laptop on battery only when it's tapped into the harness.

---

## Roadmap

- Structured running workouts: threshold-pace test, pace zones, and pace/incline interval control

## Credits

Protocol analysis, firmware, controller apps, and the explainer video were decoded and built with AI assistance.

## Disclaimer

This is a hobby modification of mains-powered exercise equipment. It may void your warranty and it carries a risk of injury. You use it at your own risk. Always keep the safety key clipped on while running.
