# ESP32 CYD Bench Oscilloscope & UART Auto-Baud Detector

Standalone PlatformIO firmware for the **ESP32-2432S028R (Cheap Yellow Display)** to safely measure peak voltage (`3.3V` vs `5.0V`), idle polarity (`IDLE-HI` vs `IDLE-LO`), and UART baud rate on the Everlast XV9 (`SW-3010-REV1.0`) White and Green serial lines.

## 1. Mandatory Probe Wiring (2:1 Voltage Divider)

**NEVER connect >3.3V directly to `GPIO 35`, and NEVER touch the `12.0V` Red wire.**

```text
[Probe Tip: White or Green wire] ---> R1 (10 kΩ) ---+---> CYD GPIO 35 (P3 / CN1 header)
                                                    |
                                               R2 (10 kΩ)
                                                    |
[Treadmill Black GND] ------------------------------+---> CYD GND
```

- **Scale factor**: `2.00×` (safe up to `6.6V` at probe tip).
- **Floating Ground Rule**: Power the CYD from a **USB battery bank** (never a grounded PC) whenever the probe GND is clipped to the treadmill's Black wire.

## 2. Build & Flash

Requires [PlatformIO](https://platformio.org/) (VS Code extension or CLI `pio`).

```powershell
cd firmware/cyd-scope
pio run -t upload
```

To verify on your desk before moving to battery power, open the serial monitor (`115200` baud):

```powershell
pio device monitor
```

## 3. Controls & Reading the Display

- **BOOT button (short press)**: Toggle **HOLD / RUN** to freeze a burst waveform on screen.
- **BOOT button (long press > 0.8 s)**: Clear **PkHold** and **LastBaud**.
- **Reference lines**: Dotted cyan = `3.3V`, dotted magenta = `5.0V`.
- **What to record for Step 2**:
  - White wire (`Console TX`): `Vpk`, `Pol` (`IDLE-HI` / `IDLE-LO`), and `Baud`.
  - Green wire (`Motor TX`): `Vpk`, `Pol`, and `Baud`.

## 4. CYD Display Variant Troubleshooting

- **Standard single micro-USB CYD**: Uses `-D ILI9341_2_DRIVER=1` (already configured in `platformio.ini`).
- **Dual-USB (USB-C + micro-USB) CYD**: If the screen stays white or garbled, replace `-D ILI9341_2_DRIVER=1` with `-D ST7789_DRIVER=1` in `platformio.ini`.
- **Inverted colors**: Add `tft.invertDisplay(true);` right after `tft.init();` in `src/main.cpp`.
