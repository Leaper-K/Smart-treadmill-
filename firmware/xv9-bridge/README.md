# Everlast XV9 Smart Bridge (`ESP32-S3-WROOM-1`)

Production PlatformIO firmware for the Everlast XV9 (`SW-3010-REV1.0`) **16-Bit Pulse-Distance Modulation (`PDM-16b`)** Man-in-the-Middle + **BLE FTMS (`0x1826`)** bridge (`Everlast-XV9-FTMS`).

## 1. Confirmed XV9 Bus Specification (`1 µs` Logic Analyzer Verified)

- **White (`Console -> Motor`)**:
  - `IDLE-HIGH` (`~3.82V` high / `0.28V` low), `10 Hz` (`100 ms` frame period)
  - **16-Bit LSB-First PDM (`PDM-16b`)**: `17` × `500 µs` LOW pulses framing `16` HIGH gaps (`500 µs` HIGH = `1`, `1500 µs` HIGH = `0`)
  - **Boot / `KEY_IN` Handshake (`21` frames)**: `E1:3A`, `E2:32`, `E3:32`, `E4:0A`, `E5:07`, `E6:07`, `EE:B6`
  - **Runtime Loop**: Alternates **`0xF1` (Speed = `km/h × 10`, `1.0–16.0 km/h`)** and **`0xF2` (Incline = `0..12` integer level)** every `100 ms`
- **Green (`Motor -> Console`)**:
  - `IDLE-LOW` (`0.28V` low / `~3.82V` high), `10 Hz` (`~99.5 ms` period)
  - Single **`~969 µs` HIGH** MCB Alive/Ready heartbeat pulse
- **Power Rail**:
  - Red wire `12.0V DC` → `MP1584EN` buck converter **trimmed to `5.00V ± 0.05V`** before connecting to ESP32-S3 `5V`/`VIN` and BSS138 Shifter `HV`

## 2. Proven Wiring Table (Bench-Verified Electrical Interface)

> **Important**: Do **NOT** use a `BSS138` level shifter on `White`. Bench testing proved `Console White` is a **high-side PNP switch** requiring a **pull-down to `GND`** (a `BSS138` `10 kΩ` pull-up holds it stuck HIGH), and `Motor White` drives an optocoupler LED to `GND` requiring **active push-pull current** (`BSS138` `10 kΩ` pull-up starves it).

| Signal | Treadmill Side | Interface Circuit | ESP32-S3-WROOM-1 Pin |
| :--- | :--- | :--- | :--- |
| **Power** | Red `12.0V` *(stays bridged Console ↔ Motor)* | `MP1584EN IN+` → **trimmed `5.00V ± 0.05V` OUT+** | **`5V` (`VIN`)** |
| **Ground** | Black `GND` *(stays bridged Console ↔ Motor)* | Direct star-ground tie | **`GND`** |
| **Console TX** | **Console `White`** *(split from Motor White)* | **`2.2 kΩ` top + `3.3 kΩ` bottom divider to `GND`** (`~3.0V` peak + pull-down) | **`GPIO 4`** (`INPUT`) |
| **Motor RX** | **Motor `White`** *(mast cable)* | **`74AHCT125`** `3.3V→5V` push-pull buffer *(or direct `GPIO 5` bench test)* | **`GPIO 5`** (`OUTPUT`) |
| **Motor TX** | **`Green`** *(stays **uncut** Console ↔ Motor)* | Y-tap via **`2.2 kΩ` top + `3.3 kΩ` bottom divider to `GND`** | **`GPIO 6`** (`INPUT`) |

> **Hard Safety Rule**: NEVER touch, splice, jumper, or emulate the physical magnetic safety key circuit. Outgoing `GPIO 5` pulses mirror `GPIO 4` in `< 1 µs` during boot/idle and are strictly gated by live `GPIO 4` frames during BLE control, so pulling the safety key stops the motor immediately.

## 3. Build, Flash & Monitor

```powershell
C:\.platformio\penv\Scripts\pio.exe run -d firmware/xv9-bridge -t upload
C:\.platformio\penv\Scripts\pio.exe device monitor -d firmware/xv9-bridge
```

### Runtime Serial Commands (`115200` baud)
- `STATUS` — Print safety key state, MCB `969 µs` heartbeat status, BLE FTMS state, speed, incline, and distance
- `SNIFF` — Switch live to passive pass-through mode
- `MITM` — Switch live to active BLE FTMS control mode (`Everlast-XV9-FTMS`)
