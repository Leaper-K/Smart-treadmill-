#include <Arduino.h>
#include <SPI.h>
#include <TFT_eSPI.h>
#include <XPT2046_Touchscreen.h>

// ============================================================================
// ESP32 CYD (ESP32-2432S028R) Bench Oscilloscope & UART Auto-Baud Detector
// Purpose: Measure true peak voltage (3.3V vs 5.0V), idle polarity, and exact
//          UART baud rate on Everlast XV9 SW-3010-REV1.0 White & Green wires.
//
// MANDATORY PROBE VOLTAGE DIVIDER (NEVER CONNECT >3.3V DIRECTLY TO GPIO 35!):
//   [Probe Tip: White or Green wire] ---> R1 (10 kOhm) ---+---> CYD GPIO 35 (P3/CN1)
//                                                         |
//                                                    R2 (10 kOhm)
//                                                         |
//   [Treadmill Black GND] --------------------------------+---> CYD GND
//
// Divider Scale Factor: 2.00x (Safe input range: 0V to 6.6V DC)
// NEVER probe the 12.0V Red wire!
// FLOATING GROUND RULE: Power the CYD from a USB battery bank (NOT a grounded PC)
//                       whenever the probe is connected to the treadmill!
//
// Controls (on-board BOOT button, GPIO 0):
//   - Short press : Freeze / Resume waveform capture (HOLD)
//   - Long press  : Reset Peak-Hold / latched baud reading
// ============================================================================

constexpr int      PIN_PROBE_ADC   = 35;    // CYD Expansion IO1 Pin 2 (ADC1_CH7, input-only)
constexpr int      PIN_TFT_BL      = 21;    // CYD LCD backlight
constexpr int      PIN_BOOT_BTN    = 0;     // On-board BOOT button (active LOW)

// XPT2046 Resistive Touch Controller (dedicated VSPI bus on ESP32-2432S028)
constexpr int      PIN_TP_CLK      = 25;
constexpr int      PIN_TP_MISO     = 39;    // TP OUT
constexpr int      PIN_TP_MOSI     = 32;    // TP DIN
constexpr int      PIN_TP_CS       = 33;
constexpr int      PIN_TP_IRQ      = 36;

// On-screen touch button geometry (top bar)
constexpr int      BTN_CLR_X       = 192;
constexpr int      BTN_CLR_W       = 60;
constexpr int      BTN_HOLD_X      = 256;
constexpr int      BTN_HOLD_W      = 60;
constexpr int      BTN_Y           = 2;
constexpr int      BTN_H           = 17;

// Resistive divider: V_probe = V_adc * (R1 + R2) / R2
constexpr float    R_TOP_KOHM      = 10.0f;
constexpr float    R_BOTTOM_KOHM   = 10.0f;
constexpr float    DIVIDER_RATIO   = (R_TOP_KOHM + R_BOTTOM_KOHM) / R_BOTTOM_KOHM; // 2.000f

// Scope geometry & sampling
constexpr int      SCREEN_W        = 320;
constexpr int      SCREEN_H        = 240;
constexpr int      PLOT_LEFT       = 28;
constexpr int      PLOT_RIGHT      = SCREEN_W - 4;
constexpr int      PLOT_TOP        = 46;
constexpr int      PLOT_BOTTOM     = 202;
constexpr int      V_SCALE_MAX_CV  = 650;   // 6.50V full-scale (in centivolts)
constexpr int      SAMPLES         = 288;   // 1 px per sample across plot width

// Trigger & detection thresholds
constexpr float    TRIGGER_VOLTS   = 2.20f; // Trigger midpoint (~1.10V at ADC)
constexpr uint32_t TRIGGER_WAIT_MS = 120;   // Max wait before auto-rolling
constexpr float    MIN_SWING_VOLTS = 1.20f; // Minimum Vpp to count as digital UART activity

TFT_eSPI tft = TFT_eSPI();
XPT2046_Touchscreen ts(PIN_TP_CS, PIN_TP_IRQ);

uint16_t rawSamplesMv[SAMPLES];
uint32_t sampleTimestampsUs[SAMPLES];

bool     gHoldFrozen      = false;
float    gLatchedVpk      = 0.0f;
uint32_t gLatchedBaud     = 0;
uint32_t gLastSerialLogMs = 0;
uint32_t gLastTouchMs     = 0;

static inline float mvToProbeVolts(uint32_t mv) {
  return (static_cast<float>(mv) / 1000.0f) * DIVIDER_RATIO;
}

static inline int voltsToY(float volts) {
  const int cv = lroundf(volts * 100.0f);
  const int y  = map(cv, 0, V_SCALE_MAX_CV, PLOT_BOTTOM, PLOT_TOP);
  return constrain(y, PLOT_TOP, PLOT_BOTTOM);
}

static uint32_t snapStandardBaud(float bitUs) {
  if (bitUs < 5.0f) return 0;
  const float rawBaud = 1000000.0f / bitUs;
  static constexpr uint32_t STANDARDS[] = {
      1200, 2400, 4800, 9600, 14400, 19200, 38400, 57600, 115200
  };
  uint32_t best = 0;
  float bestErr = 0.18f; // 18% tolerance for ADC polling jitter
  for (uint32_t b : STANDARDS) {
    const float err = fabsf(rawBaud - static_cast<float>(b)) / static_cast<float>(b);
    if (err < bestErr) {
      bestErr = err;
      best    = b;
    }
  }
  return best;
}

static void drawGrid() {
  tft.fillRect(0, PLOT_TOP, SCREEN_W, PLOT_BOTTOM - PLOT_TOP + 1, TFT_BLACK);

  // Horizontal grid lines at 0V, 2V, 4V, 6V
  for (int v = 0; v <= 6; v += 2) {
    const int y = voltsToY(static_cast<float>(v));
    tft.drawFastHLine(PLOT_LEFT, y, PLOT_RIGHT - PLOT_LEFT, 0x3186); // dark grey
    tft.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
    tft.setCursor(2, y - 4);
    tft.printf("%dV", v);
  }

  // Logic rail reference markers: 3.3V (cyan dotted) and 5.0V (magenta dotted)
  const int y33 = voltsToY(3.3f);
  const int y50 = voltsToY(5.0f);
  for (int x = PLOT_LEFT; x < PLOT_RIGHT; x += 6) {
    tft.drawPixel(x, y33, 0x03EF); // dim cyan
    tft.drawPixel(x, y50, 0x780F); // dim magenta
  }

  // Vertical time divisions
  for (int x = PLOT_LEFT; x < PLOT_RIGHT; x += 48) {
    tft.drawFastVLine(x, PLOT_TOP, PLOT_BOTTOM - PLOT_TOP, 0x2104);
  }
}

static void drawHeaderBanner(bool clrFlash = false) {
  tft.fillRect(0, 0, SCREEN_W, 21, 0x10A2);
  tft.setTextSize(1);
  tft.setTextColor(TFT_CYAN, 0x10A2);
  tft.setCursor(6, 7);
  tft.printf("XV9 Scope IO%d (%.1fx)", PIN_PROBE_ADC, DIVIDER_RATIO);

  // Touch button 1: CLR (Clear Peak Hold & LastBaud)
  const uint16_t clrBg = clrFlash ? TFT_WHITE : 0xA800; // red-ish button, flashes white on tap
  const uint16_t clrFg = clrFlash ? TFT_BLACK : TFT_WHITE;
  tft.fillRoundRect(BTN_CLR_X, BTN_Y, BTN_CLR_W, BTN_H, 3, clrBg);
  tft.drawRoundRect(BTN_CLR_X, BTN_Y, BTN_CLR_W, BTN_H, 3, TFT_LIGHTGREY);
  tft.setTextColor(clrFg, clrBg);
  tft.setCursor(BTN_CLR_X + 12, BTN_Y + 5);
  tft.print("CLR PK");

  // Touch button 2: HOLD / RUN
  const uint16_t holdBg = gHoldFrozen ? TFT_ORANGE : 0x04A0;
  const uint16_t holdFg = gHoldFrozen ? TFT_BLACK : TFT_WHITE;
  tft.fillRoundRect(BTN_HOLD_X, BTN_Y, BTN_HOLD_W, BTN_H, 3, holdBg);
  tft.drawRoundRect(BTN_HOLD_X, BTN_Y, BTN_HOLD_W, BTN_H, 3, TFT_LIGHTGREY);
  tft.setTextColor(holdFg, holdBg);
  tft.setCursor(BTN_HOLD_X + 18, BTN_Y + 5);
  tft.print(gHoldFrozen ? "HOLD" : "RUN ");
}

static void clearPeakHold() {
  gLatchedVpk  = 0.0f;
  gLatchedBaud = 0;
  drawHeaderBanner(true);
  delay(110);
  drawHeaderBanner(false);
}

static void handleTouch() {
  if (!ts.tirqTouched() || !ts.touched()) return;
  const uint32_t now = millis();
  if (now - gLastTouchMs < 280) return;

  TS_Point p = ts.getPoint();
  if (p.z < 200) return; // ignore light noise
  gLastTouchMs = now;

  // Map raw XPT2046 coordinates (rotation 1) to 320x240 screen pixels
  const int tx = constrain(map(p.x, 200, 3700, 0, SCREEN_W), 0, SCREEN_W - 1);
  const int ty = constrain(map(p.y, 240, 3800, 0, SCREEN_H), 0, SCREEN_H - 1);
  Serial.printf("[TOUCH] raw=(%d,%d,z=%d) -> screen=(%d,%d)\n", p.x, p.y, p.z, tx, ty);

  // Generous vertical hit zone (top 52px) so finger taps always hit cleanly
  if (ty <= 52) {
    if (tx >= BTN_CLR_X - 10 && tx < BTN_HOLD_X) {
      clearPeakHold();
      // Immediately refresh PkHold readout if currently frozen in HOLD mode
      if (gHoldFrozen) {
        tft.fillRect(0, 34, 112, 11, TFT_BLACK);
        tft.setTextColor(TFT_CYAN, TFT_BLACK);
        tft.setCursor(6, 35);
        tft.printf("PkHold:%.2fV", gLatchedVpk);
      }
      return;
    }
    if (tx >= BTN_HOLD_X) {
      gHoldFrozen = !gHoldFrozen;
      drawHeaderBanner();
      return;
    }
  }
}

static void handleBootButton() {
  if (digitalRead(PIN_BOOT_BTN) == LOW) {
    const uint32_t pressStart = millis();
    while (digitalRead(PIN_BOOT_BTN) == LOW) {
      delay(10);
      if (millis() - pressStart > 800) {
        // Long press: clear Peak-Hold and latched baud
        gHoldFrozen = false;
        clearPeakHold();
        while (digitalRead(PIN_BOOT_BTN) == LOW) delay(10);
        return;
      }
    }
    if (millis() - pressStart > 35) {
      // Short press: toggle HOLD / RUN
      gHoldFrozen = !gHoldFrozen;
      drawHeaderBanner();
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== XV9 CYD Oscilloscope & UART Auto-Baud Detector ===");
  Serial.printf("Probe: GPIO %d | Divider: %.2fx (R1=%.1fk, R2=%.1fk)\n",
                PIN_PROBE_ADC, DIVIDER_RATIO, R_TOP_KOHM, R_BOTTOM_KOHM);
  Serial.println("SAFETY: Use 10k/10k divider, battery bank power, NEVER probe 12V Red wire.");

  pinMode(PIN_TFT_BL, OUTPUT);
  digitalWrite(PIN_TFT_BL, HIGH);
  pinMode(PIN_BOOT_BTN, INPUT_PULLUP);
  pinMode(PIN_PROBE_ADC, INPUT);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PROBE_ADC, ADC_11db); // Accurate up to ~3.1V at pin (~6.2V probe)

  tft.init();
  tft.setRotation(1); // Landscape 320x240
  tft.fillScreen(TFT_BLACK);

  // Initialize XPT2046 touchscreen on default VSPI bus (TFT_eSPI uses HSPI)
  SPI.begin(PIN_TP_CLK, PIN_TP_MISO, PIN_TP_MOSI, PIN_TP_CS);
  ts.begin();
  ts.setRotation(1);

  // Brief startup safety reminder
  tft.setTextSize(1);
  tft.setTextColor(TFT_YELLOW, TFT_BLACK);
  tft.setCursor(16, 56);
  tft.println("XV9 BENCH SCOPE READY");
  tft.setTextColor(TFT_WHITE, TFT_BLACK);
  tft.setCursor(16, 80);
  tft.println("1. 10k/10k divider on IO35 (max 6.6V)");
  tft.setCursor(16, 98);
  tft.println("2. Power CYD from USB battery bank");
  tft.setCursor(16, 116);
  tft.println("3. NEVER touch 12V Red wire!");
  tft.setTextColor(TFT_CYAN, TFT_BLACK);
  tft.setCursor(16, 144);
  tft.println("Touch top-right: [CLR PK]  [RUN/HOLD]");
  tft.setCursor(16, 160);
  tft.println("BOOT btn: Short=HOLD | Long=Clear Peak");
  delay(1500);

  tft.fillScreen(TFT_BLACK);
  drawHeaderBanner();
  drawGrid();
}

void loop() {
  handleTouch();
  handleBootButton();
  if (gHoldFrozen) {
    delay(25);
    return;
  }

  // 1. Wait briefly for an edge trigger (falling preferred for standard UART idle-HIGH,
  //    or rising fallback if probing an idle-LOW line)
  const uint32_t trigMv    = static_cast<uint32_t>((TRIGGER_VOLTS / DIVIDER_RATIO) * 1000.0f);
  const uint32_t waitStart = millis();
  bool armedHigh = false;
  bool armedLow  = false;
  bool triggered = false;

  while (millis() - waitStart < TRIGGER_WAIT_MS) {
    const uint32_t mv = analogReadMilliVolts(PIN_PROBE_ADC);
    if (mv > trigMv + 120) {
      if (armedLow) { triggered = true; break; }
      armedHigh = true;
    } else if (mv < trigMv) {
      if (armedHigh) { triggered = true; break; }
      armedLow = true;
    }
  }

  // 2. Burst ADC capture (~30-40 kSa/s)
  const uint32_t t0 = micros();
  for (int i = 0; i < SAMPLES; ++i) {
    sampleTimestampsUs[i] = micros() - t0;
    rawSamplesMv[i]       = analogReadMilliVolts(PIN_PROBE_ADC);
  }
  const uint32_t totalSpanUs = sampleTimestampsUs[SAMPLES - 1];

  // 3. Voltage statistics & idle polarity detection
  float vMin = 99.0f;
  float vMax = 0.0f;
  float vSum = 0.0f;
  for (int i = 0; i < SAMPLES; ++i) {
    const float v = mvToProbeVolts(rawSamplesMv[i]);
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
    vSum += v;
  }
  const float vAvg         = vSum / static_cast<float>(SAMPLES);
  const float vSwing       = vMax - vMin;
  const float midThreshold = (vMin + vMax) * 0.5f;

  if (vMax > gLatchedVpk) gLatchedVpk = vMax;

  int highCount = 0;
  for (int i = 0; i < SAMPLES; ++i) {
    if (mvToProbeVolts(rawSamplesMv[i]) > midThreshold) highCount++;
  }

  const char* polarityStr = "DC";
  if (vSwing > MIN_SWING_VOLTS) {
    // UART spends >50% of time in idle state between frames / stop bits
    polarityStr = (highCount >= (SAMPLES / 2)) ? "IDLE-HI" : "IDLE-LO";
  } else if (vAvg > 2.5f) {
    polarityStr = "HI-DC";
  } else if (vAvg < 0.5f) {
    polarityStr = "LO-DC";
  }

  // 4. Shortest logic pulse width -> estimated UART baud rate
  float minPulseUs = 999999.0f;
  int   edgeCount  = 0;
  if (vSwing > MIN_SWING_VOLTS) {
    bool     prevHigh   = mvToProbeVolts(rawSamplesMv[0]) > midThreshold;
    uint32_t lastEdgeUs = sampleTimestampsUs[0];
    for (int i = 1; i < SAMPLES; ++i) {
      const bool curHigh = mvToProbeVolts(rawSamplesMv[i]) > midThreshold;
      if (curHigh != prevHigh) {
        edgeCount++;
        const float dt = static_cast<float>(sampleTimestampsUs[i] - lastEdgeUs);
        if (dt > 12.0f && dt < minPulseUs) {
          minPulseUs = dt;
        }
        lastEdgeUs = sampleTimestampsUs[i];
        prevHigh   = curHigh;
      }
    }
  }

  const uint32_t estBaud = (edgeCount >= 2 && minPulseUs < 10000.0f)
                               ? snapStandardBaud(minPulseUs)
                               : 0;
  if (estBaud > 0) gLatchedBaud = estBaud;

  // 5. Render waveform trace
  drawGrid();
  const int plotW = PLOT_RIGHT - PLOT_LEFT;
  for (int i = 1; i < SAMPLES; ++i) {
    const int x0 = PLOT_LEFT + ((i - 1) * plotW) / SAMPLES;
    const int x1 = PLOT_LEFT + (i * plotW) / SAMPLES;
    const int y0 = voltsToY(mvToProbeVolts(rawSamplesMv[i - 1]));
    const int y1 = voltsToY(mvToProbeVolts(rawSamplesMv[i]));
    tft.drawLine(x0, y0, x1, y1, TFT_YELLOW);
  }

  // 6. Top telemetry bar (Vpk, Vavg, Vmin, Polarity)
  tft.fillRect(0, 21, SCREEN_W, 24, TFT_BLACK);
  tft.setTextColor(TFT_WHITE, TFT_BLACK);
  tft.setCursor(6, 24);
  tft.printf("Vpk:%.2fV  Avg:%.2fV  Min:%.2fV", vMax, vAvg, vMin);

  tft.setCursor(6, 35);
  tft.setTextColor(TFT_CYAN, TFT_BLACK);
  tft.printf("PkHold:%.2fV", gLatchedVpk);
  tft.setCursor(116, 35);
  tft.setTextColor(vSwing > MIN_SWING_VOLTS ? TFT_GREEN : TFT_LIGHTGREY, TFT_BLACK);
  tft.printf("Pol:%-7s %s", polarityStr, triggered ? "TRIG" : "AUTO");

  // 7. Bottom timing & auto-baud bar
  tft.fillRect(0, 206, SCREEN_W, 34, TFT_BLACK);
  tft.setCursor(6, 210);
  if (estBaud > 0) {
    tft.setTextColor(TFT_GREEN, TFT_BLACK);
    tft.printf("Baud:%lu  MinBit:%.0fus  Edges:%d", estBaud, minPulseUs, edgeCount);
  } else if (gLatchedBaud > 0) {
    tft.setTextColor(TFT_ORANGE, TFT_BLACK);
    tft.printf("LastBaud:%lu  (No edges in window)", gLatchedBaud);
  } else {
    tft.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
    tft.printf("No UART edges  (Vpp:%.2fV)", vSwing);
  }

  tft.setCursor(6, 224);
  tft.setTextColor(TFT_DARKGREY, TFT_BLACK);
  tft.printf("Span:%luus (%.1fkSa/s)  Ref:3.3V(C) 5V(M)",
             totalSpanUs,
             totalSpanUs > 0 ? (SAMPLES * 1000.0f / static_cast<float>(totalSpanUs)) : 0.0f);

  // Periodic USB Serial telemetry (useful on bench before switching to battery bank)
  if (millis() - gLastSerialLogMs >= 500) {
    gLastSerialLogMs = millis();
    Serial.printf("Vpk=%.2fV Vavg=%.2fV Vmin=%.2fV Pol=%s Edges=%d MinBit=%.0fus EstBaud=%lu\n",
                  vMax, vAvg, vMin, polarityStr, edgeCount,
                  (minPulseUs < 99999.0f) ? minPulseUs : 0.0f,
                  estBaud);
  }

  delay(60);
}
