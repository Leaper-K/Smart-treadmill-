#include <Arduino.h>
#include <NimBLEDevice.h>
#include <esp_timer.h>
#include <driver/gpio.h>
#include "xv9_protocol.h"

// ============================================================================
// Everlast XV9 Treadmill Smart Upgrade — ESP32-S3 PDM-16b MitM + BLE FTMS Bridge
// Console PCB : SW-3010-REV1.0 (Top-Left 4-Pin JST-XH)
// Confirmed   : Red +12.0V -> MP1584EN (trimmed 5.00V) -> ESP32-S3 5V/VIN & Shifter HV
//               White (CON->MCB) = PDM-16b (500us LOW + 500/1500us HIGH), IDLE-HI, 10 Hz
//               Green (MCB->CON) = 969us HIGH heartbeat pulse, IDLE-LO, 10 Hz
// Safety Rule : NEVER bypass, splice, or emulate the physical magnetic safety key.
//               Motor pulses are strictly lockstep-gated by live Console PDM frames!
// ============================================================================

// Default false = Full Active BLE FTMS MitM + Serial telemetry (can toggle at
// runtime in Serial Monitor by typing "SNIFF" or "MITM" + Enter)
static bool        gSnifferOnlyMode     = false;

// Pin Assignments — ESP32-S3-WROOM-1 (4 adjacent safe GPIOs via BSS138 Level Shifter)
constexpr int      PIN_CONSOLE_RX       = 4;  // White (Console side -> HV1/LV1 -> GPIO 4)
constexpr int      PIN_MOTOR_TX_OUT     = 5;  // GPIO 5 -> LV2/HV2 -> White (Motor side)
constexpr int      PIN_MOTOR_RX         = 6;  // Green (Motor side -> HV3/LV3 -> GPIO 6)
constexpr int      PIN_CONSOLE_RX_OUT   = 7;  // GPIO 7 -> LV4/HV4 -> Green (Console side)

// Confirmed Everlast XV9 Kinematic Limits (verified via Virtual Console capture)
constexpr float    MIN_SPEED_KMH        = 1.0f;   // 0xE4 = 10 (1.0 km/h)
constexpr float    MAX_SPEED_KMH        = 16.0f;  // 0xA0 = 160 (16.0 km/h factory max)
constexpr float    SPEED_STEP_KMH       = 0.1f;
constexpr uint8_t  MIN_SPEED_DECI       = 10;
constexpr uint8_t  MAX_SPEED_DECI       = 160;

constexpr float    MIN_INCLINE_PCT      = 0.0f;
constexpr float    MAX_INCLINE_PCT      = 12.0f;  // Quick buttons 3, 6, 9 (integer steps)
constexpr float    INCLINE_STEP_PCT     = 1.0f;
constexpr uint8_t  MAX_INCLINE_LEVEL    = 12;

// Arbitration & Telemetry Timing
constexpr uint32_t OVERRIDE_COOLDOWN_MS = 5000;
constexpr uint32_t FTMS_NOTIFY_MS       = 250;

// Bluetooth SIG FTMS UUIDs
static const NimBLEUUID UUID_FTMS_SERVICE      ((uint16_t)0x1826);
static const NimBLEUUID UUID_FTMS_FEATURE      ((uint16_t)0x2ACC);
static const NimBLEUUID UUID_TREADMILL_DATA    ((uint16_t)0x2ACD);
static const NimBLEUUID UUID_SPEED_RANGE       ((uint16_t)0x2AD4);
static const NimBLEUUID UUID_INCLINE_RANGE     ((uint16_t)0x2AD5);
static const NimBLEUUID UUID_CONTROL_POINT     ((uint16_t)0x2AD9);
static const NimBLEUUID UUID_FTMS_STATUS       ((uint16_t)0x2ADA);

static NimBLECharacteristic* pTreadmillDataChar = nullptr;
static NimBLECharacteristic* pControlPointChar  = nullptr;
static NimBLECharacteristic* pStatusChar        = nullptr;

// ----------------------------------------------------------------------------
// Bridge Runtime State
// ----------------------------------------------------------------------------
struct BridgeState {
  bool     bleConnected           = false;
  bool     bleControlGranted      = false;
  bool     bleCommandActive       = false;
  bool     manualOverrideActive   = false;
  bool     safetyKeyEngaged       = false; // True ONLY while Console sends live PDM frames
  bool     mcbHealthy             = false; // True while MCB sends ~969us pulses on Green
  bool     beltRunning            = false;

  float    bleTargetSpeedKmh      = 0.0f;
  float    bleTargetInclinePct    = 0.0f;

  uint8_t  consoleSpeedDeci       = 0;
  uint8_t  consoleIncline         = 0;
  bool     consoleStatePrimed     = false;

  // Smoothly ramped values actually transmitted to the Motor Controller
  uint8_t  commandedSpeedDeci     = 0;
  uint8_t  commandedIncline       = 0;
  uint8_t  rampPhase              = 0;     // +2, +2, +1 per 200ms = 5 units/600ms (~0.83 km/h/s)

  uint16_t lastMcbPulseUs         = 0;
  uint32_t lastConsoleFrameMs     = 0;
  uint32_t lastMcbHeartbeatMs     = 0;
  uint32_t lastManualOverrideMs   = 0;
  uint32_t lastFtmsNotifyMs       = 0;
  uint32_t lastIntegrationMs      = 0;

  double   totalDistanceM         = 0.0;
  uint32_t elapsedSec             = 0;
} gState;

// ----------------------------------------------------------------------------
// Hardware ISR Capture (GPIO 4 Console PDM-16b & GPIO 6 MCB Heartbeat)
// ----------------------------------------------------------------------------
constexpr size_t MAX_RX_PULSES = 48;

struct ConsolePdmRx {
  volatile uint16_t pulsesUs[MAX_RX_PULSES];
  volatile uint8_t  edgeCount     = 0;
  volatile uint32_t lastEdgeUs    = 0;
  volatile bool     locked        = false;
  volatile uint32_t totalEdges    = 0;
  uint8_t           lastSeenEdges = 0;
  uint32_t          lastEdgeMs    = 0;
} gConRx;

struct McbPulseRx {
  volatile uint32_t riseEdgeUs    = 0;
  volatile uint16_t lastHighUs    = 0;
  volatile bool     newPulse      = false;
  volatile uint32_t totalPulses   = 0;
} gMcbRx;

static volatile bool gBleOverrideActive = false; // Flipped cleanly between bursts
static volatile bool gTxBusy            = false;

static void IRAM_ATTR onConsoleEdgeIsr() {
  const uint32_t nowUs = static_cast<uint32_t>(esp_timer_get_time());
  const int      lvl   = gpio_get_level(static_cast<gpio_num_t>(PIN_CONSOLE_RX));
  gConRx.totalEdges++;

  // CRITICAL: Whenever BLE MitM override is NOT active (including the 140+ pulse
  // power-on sync burst & 0xE1..0xEE handshake!), mirror GPIO 4 -> GPIO 5 in <1us
  // so Console & Motor Board complete their boot sync with zero error beeps!
  if (!gBleOverrideActive && !gTxBusy) {
    gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), lvl);
  }

  if (gConRx.locked) return;

  const uint8_t ec = gConRx.edgeCount;
  if (ec == 0) {
    // Valid PDM-16b burst on IDLE-HIGH line always starts with a HIGH -> LOW edge
    if (lvl == 0) {
      gConRx.lastEdgeUs = nowUs;
      gConRx.edgeCount  = 1;
    }
  } else {
    const uint32_t dt = nowUs - gConRx.lastEdgeUs;
    // Reject short <150us float glitches (e.g. 11us noise when safety key is pulled)
    if (ec == 1 && dt < 150) {
      gConRx.edgeCount = 0;
      return;
    }
    gConRx.lastEdgeUs = nowUs;
    if (static_cast<size_t>(ec - 1) < MAX_RX_PULSES) {
      gConRx.pulsesUs[ec - 1] = (dt > 65535U) ? 65535U : static_cast<uint16_t>(dt);
      gConRx.edgeCount = ec + 1;
    }
  }
}

static void IRAM_ATTR onMotorEdgeIsr() {
  const uint32_t nowUs = static_cast<uint32_t>(esp_timer_get_time());
  const int      lvl   = gpio_get_level(static_cast<gpio_num_t>(PIN_MOTOR_RX));

  // Zero-latency (<1us) hardware mirror of Green MCB->CON heartbeat to Console RX
  gpio_set_level(static_cast<gpio_num_t>(PIN_CONSOLE_RX_OUT), lvl);

  if (lvl == 1) {
    gMcbRx.riseEdgeUs = nowUs;
  } else if (gMcbRx.riseEdgeUs != 0) {
    const uint32_t highUs = nowUs - gMcbRx.riseEdgeUs;
    if (highUs >= XV9_MCB_PULSE_MIN_US && highUs <= XV9_MCB_PULSE_MAX_US) {
      gMcbRx.lastHighUs  = static_cast<uint16_t>(highUs);
      gMcbRx.newPulse    = true;
      gMcbRx.totalPulses++;
    }
  }
}

// ----------------------------------------------------------------------------
// Non-Blocking Hardware esp_timer PDM-16b Transmitter (GPIO 5 -> Motor RX)
// ----------------------------------------------------------------------------
static esp_timer_handle_t gPdmTxTimer = nullptr;
static uint16_t           gTxPulsesUs[XV9_PDM_PULSE_COUNT];
static volatile size_t    gTxIdx  = 0;

static void onPdmTxTimerCallback(void* /*arg*/) {
  const size_t nextIdx = gTxIdx + 1;
  gTxIdx = nextIdx;

  if (nextIdx < XV9_PDM_PULSE_COUNT) {
    // Odd indices (1, 3..31) = HIGH gap; Even indices (2, 4..32) = 500us LOW pulse
    const int nextLevel = (nextIdx & 1U) ? 1 : 0;
    gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), nextLevel);
    esp_timer_start_once(gPdmTxTimer, gTxPulsesUs[nextIdx]);
  } else {
    // End of 17th 500us LOW stop pulse -> return cleanly to IDLE-HIGH
    gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), 1);
    gTxBusy = false;
  }
}

static void transmitPdmFrameToMotor(uint8_t reg, uint8_t val) {
  if (gTxBusy) {
    esp_timer_stop(gPdmTxTimer);
    gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), 1);
    gTxBusy = false;
  }

  xv9BuildPdmPulses(reg, val, gTxPulsesUs);
  gTxIdx  = 0;
  gTxBusy = true;

  // Drive initial 500 us LOW pulse and schedule remaining 32 transitions
  gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), 0);
  esp_timer_start_once(gPdmTxTimer, gTxPulsesUs[0]);
}

// ----------------------------------------------------------------------------
// BLE FTMS Service & Control Point
// ----------------------------------------------------------------------------
static void sendFtmsResponse(uint8_t reqOpCode, uint8_t resultCode) {
  if (!pControlPointChar || !gState.bleConnected) return;
  uint8_t resp[3] = { 0x80, reqOpCode, resultCode };
  pControlPointChar->setValue(resp, sizeof(resp));
  pControlPointChar->indicate();
}

static void sendFtmsStatus(uint8_t statusCode) {
  if (!pStatusChar || !gState.bleConnected) return;
  pStatusChar->setValue(&statusCode, 1);
  pStatusChar->notify();
}

class FtmsServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* /*pServer*/) override {
    gState.bleConnected = true;
    Serial.println("[BLE] FTMS client connected");
  }
  void onDisconnect(NimBLEServer* /*pServer*/) override {
    gState.bleConnected        = false;
    gState.bleControlGranted   = false;
    gState.bleCommandActive    = false;
    gState.bleTargetSpeedKmh   = 0.0f;
    gState.bleTargetInclinePct = 0.0f;
    Serial.println("[BLE] FTMS client disconnected — ramping back to Console state");
    NimBLEDevice::startAdvertising();
  }
};

class FtmsControlPointCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* pCharacteristic) override {
    std::string val = pCharacteristic->getValue();
    if (val.empty()) return;

    const uint8_t opCode = static_cast<uint8_t>(val[0]);

    // HARD SAFETY INTERLOCK: Reject motion commands whenever safety key is pulled
    if (!gState.safetyKeyEngaged &&
        (opCode == 0x02 || opCode == 0x03 || opCode == 0x07)) {
      Serial.println("[SAFETY] BLE command rejected — physical magnetic safety key pulled!");
      sendFtmsResponse(opCode, 0x04); // Operation Failed
      return;
    }

    if (gSnifferOnlyMode && opCode != 0x00) {
      Serial.printf("[SNIFF] Ignored BLE OpCode 0x%02X in SNIFFER_ONLY_MODE\n", opCode);
      sendFtmsResponse(opCode, 0x04);
      return;
    }

    switch (opCode) {
      case 0x00: // Request Control
        gState.bleControlGranted = true;
        sendFtmsResponse(opCode, 0x01);
        break;

      case 0x01: // Reset
        gState.bleControlGranted   = true;
        gState.bleCommandActive    = false;
        gState.bleTargetSpeedKmh   = 0.0f;
        gState.bleTargetInclinePct = 0.0f;
        gState.totalDistanceM      = 0.0;
        gState.elapsedSec          = 0;
        sendFtmsResponse(opCode, 0x01);
        sendFtmsStatus(0x01);
        break;

      case 0x02: { // Set Target Speed (uint16 LE, 0.01 km/h)
        if (val.size() < 3) { sendFtmsResponse(opCode, 0x03); return; }
        if (gState.manualOverrideActive) {
          Serial.println("[ARBITER] BLE speed deferred — manual console override cooldown");
          sendFtmsResponse(opCode, 0x04);
          return;
        }
        gState.bleControlGranted = true;
        const uint16_t raw = static_cast<uint8_t>(val[1]) | (static_cast<uint8_t>(val[2]) << 8);
        float kmh = static_cast<float>(raw) / 100.0f;
        if (kmh > 0.0f && kmh < MIN_SPEED_KMH) kmh = MIN_SPEED_KMH;
        if (kmh > MAX_SPEED_KMH) { sendFtmsResponse(opCode, 0x03); return; }

        gState.bleTargetSpeedKmh = kmh;
        gState.bleCommandActive  = true;
        Serial.printf("[BLE] Target Speed -> %.1f km/h\n", kmh);
        sendFtmsResponse(opCode, 0x01);
        break;
      }

      case 0x03: { // Set Target Inclination (sint16 LE, 0.1 %)
        if (val.size() < 3) { sendFtmsResponse(opCode, 0x03); return; }
        if (gState.manualOverrideActive) {
          sendFtmsResponse(opCode, 0x04);
          return;
        }
        gState.bleControlGranted = true;
        const int16_t raw = static_cast<int16_t>(
            static_cast<uint8_t>(val[1]) | (static_cast<uint8_t>(val[2]) << 8));
        const float pct = constrain(static_cast<float>(raw) / 10.0f, MIN_INCLINE_PCT, MAX_INCLINE_PCT);
        gState.bleTargetInclinePct = pct;
        gState.bleCommandActive    = true;
        Serial.printf("[BLE] Target Incline -> %.0f\n", roundf(pct));
        sendFtmsResponse(opCode, 0x01);
        break;
      }

      case 0x07: // Start or Resume
        gState.bleControlGranted    = true;
        gState.manualOverrideActive = false;
        gState.bleCommandActive     = true;
        if (gState.bleTargetSpeedKmh < MIN_SPEED_KMH) {
          gState.bleTargetSpeedKmh = MIN_SPEED_KMH;
        }
        Serial.printf("[BLE] Start/Resume -> %.1f km/h\n", gState.bleTargetSpeedKmh);
        sendFtmsResponse(opCode, 0x01);
        sendFtmsStatus(0x04);
        break;

      case 0x08: // Stop or Pause
        gState.bleControlGranted   = true;
        gState.bleCommandActive    = true;
        gState.bleTargetSpeedKmh   = 0.0f;
        gState.bleTargetInclinePct = 0.0f;
        Serial.println("[BLE] Stop -> Ramping belt to 0.0 km/h & flat incline");
        sendFtmsResponse(opCode, 0x01);
        sendFtmsStatus(0x02);
        break;

      default:
        sendFtmsResponse(opCode, 0x02);
        break;
    }
  }
};

static void initBleFtms() {
  NimBLEDevice::init("Everlast-XV9-FTMS");
  NimBLEDevice::setPower(ESP_PWR_LVL_P9);

  NimBLEServer* pServer = NimBLEDevice::createServer();
  pServer->setCallbacks(new FtmsServerCallbacks());

  NimBLEService* pFtms = pServer->createService(UUID_FTMS_SERVICE);

  // 0x2ACC Fitness Machine Feature (Total Distance + Inclination + Elapsed Time, Speed + Incline Target)
  NimBLECharacteristic* pFeature = pFtms->createCharacteristic(
      UUID_FTMS_FEATURE, NIMBLE_PROPERTY::READ);
  const uint8_t featurePayload[8] = { 0x0C, 0x10, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00 };
  pFeature->setValue(featurePayload, sizeof(featurePayload));

  // 0x2AD4 Supported Speed Range (0.01 km/h units)
  NimBLECharacteristic* pSpeedRange = pFtms->createCharacteristic(
      UUID_SPEED_RANGE, NIMBLE_PROPERTY::READ);
  const uint16_t minSpd = static_cast<uint16_t>(lroundf(MIN_SPEED_KMH * 100.0f));
  const uint16_t maxSpd = static_cast<uint16_t>(lroundf(MAX_SPEED_KMH * 100.0f));
  const uint16_t incSpd = static_cast<uint16_t>(lroundf(SPEED_STEP_KMH * 100.0f));
  const uint8_t spdRangePayload[6] = {
    static_cast<uint8_t>(minSpd & 0xFF), static_cast<uint8_t>(minSpd >> 8),
    static_cast<uint8_t>(maxSpd & 0xFF), static_cast<uint8_t>(maxSpd >> 8),
    static_cast<uint8_t>(incSpd & 0xFF), static_cast<uint8_t>(incSpd >> 8)
  };
  pSpeedRange->setValue(spdRangePayload, sizeof(spdRangePayload));

  // 0x2AD5 Supported Inclination Range (0.1 % units)
  NimBLECharacteristic* pIncRange = pFtms->createCharacteristic(
      UUID_INCLINE_RANGE, NIMBLE_PROPERTY::READ);
  const int16_t  minInc = static_cast<int16_t>(lroundf(MIN_INCLINE_PCT * 10.0f));
  const int16_t  maxInc = static_cast<int16_t>(lroundf(MAX_INCLINE_PCT * 10.0f));
  const uint16_t incStp = static_cast<uint16_t>(lroundf(INCLINE_STEP_PCT * 10.0f));
  const uint8_t incRangePayload[6] = {
    static_cast<uint8_t>(minInc & 0xFF), static_cast<uint8_t>((minInc >> 8) & 0xFF),
    static_cast<uint8_t>(maxInc & 0xFF), static_cast<uint8_t>((maxInc >> 8) & 0xFF),
    static_cast<uint8_t>(incStp & 0xFF), static_cast<uint8_t>(incStp >> 8)
  };
  pIncRange->setValue(incRangePayload, sizeof(incRangePayload));

  pTreadmillDataChar = pFtms->createCharacteristic(
      UUID_TREADMILL_DATA, NIMBLE_PROPERTY::NOTIFY);

  pControlPointChar = pFtms->createCharacteristic(
      UUID_CONTROL_POINT, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::INDICATE);
  pControlPointChar->setCallbacks(new FtmsControlPointCallbacks());

  pStatusChar = pFtms->createCharacteristic(
      UUID_FTMS_STATUS, NIMBLE_PROPERTY::NOTIFY);

  pFtms->start();

  NimBLEAdvertising* pAdv = NimBLEDevice::getAdvertising();
  pAdv->addServiceUUID(UUID_FTMS_SERVICE);
  const uint8_t ftmsServiceData[3] = { 0x01, 0x01, 0x00 }; // Available, Treadmill
  pAdv->setServiceData(UUID_FTMS_SERVICE, std::string(reinterpret_cast<const char*>(ftmsServiceData), 3));
  pAdv->setScanResponse(true);
  pAdv->start();
}

static void publishTreadmillData() {
  if (!gState.bleConnected || !pTreadmillDataChar) return;

  const float actualKmh = static_cast<float>(gState.commandedSpeedDeci) / 10.0f;
  const float actualInc = static_cast<float>(gState.commandedIncline);

  const uint16_t flags = (1 << 2) | (1 << 3) | (1 << 10);
  const uint16_t spd   = static_cast<uint16_t>(lroundf(actualKmh * 100.0f));
  const uint32_t dist  = static_cast<uint32_t>(gState.totalDistanceM);
  const int16_t  inc   = static_cast<int16_t>(lroundf(actualInc * 10.0f));
  const int16_t  ramp  = static_cast<int16_t>(lroundf(atanf(actualInc / 100.0f) * 57.2958f * 10.0f));
  const uint16_t elap  = static_cast<uint16_t>(gState.elapsedSec & 0xFFFF);

  uint8_t payload[13];
  payload[0]  = flags & 0xFF;
  payload[1]  = flags >> 8;
  payload[2]  = spd & 0xFF;
  payload[3]  = spd >> 8;
  payload[4]  = dist & 0xFF;
  payload[5]  = (dist >> 8) & 0xFF;
  payload[6]  = (dist >> 16) & 0xFF;
  payload[7]  = inc & 0xFF;
  payload[8]  = (inc >> 8) & 0xFF;
  payload[9]  = ramp & 0xFF;
  payload[10] = ramp >> 8;
  payload[11] = elap & 0xFF;
  payload[12] = elap >> 8;

  pTreadmillDataChar->setValue(payload, sizeof(payload));
  pTreadmillDataChar->notify();
}

// ----------------------------------------------------------------------------
// Factory-Matched Smooth Speed Slew-Rate Limiter (~0.83 km/h per second)
// Confirmed from xv9_capture.log:
//   - Starting from 0 jumps immediately to 10 (1.0 km/h, matching 0xE4=10).
//   - Above 10 (or ramping down to 0), steps by +2, +2, +1 every 200ms F1 slot.
// ----------------------------------------------------------------------------
static uint8_t stepSpeedRamp(uint8_t currentDeci, uint8_t targetDeci) {
  if (currentDeci == targetDeci) return currentDeci;

  // Instant start threshold: 0 -> 10 (1.0 km/h) on first active frame
  if (currentDeci == 0 && targetDeci >= MIN_SPEED_DECI) {
    return MIN_SPEED_DECI;
  }

  gState.rampPhase = (gState.rampPhase + 1) % 3;
  const uint8_t maxStep = (gState.rampPhase == 0) ? 1 : 2; // 2 + 2 + 1 = 5 units / 600ms

  if (targetDeci > currentDeci) {
    const uint8_t diff = targetDeci - currentDeci;
    return currentDeci + ((diff < maxStep) ? diff : maxStep);
  } else {
    const uint8_t diff = currentDeci - targetDeci;
    return currentDeci - ((diff < maxStep) ? diff : maxStep);
  }
}

// ----------------------------------------------------------------------------
// Console PDM-16b Frame Arbitration & Lockstep Motor Forwarding
// ----------------------------------------------------------------------------
static uint8_t gLastLoggedOutSpeed = 0xFF;
static uint8_t gLastLoggedOutInc   = 0xFF;

static void handleDecodedConsoleFrame(const Xv9PdmFrame& frame) {
  const uint32_t now = millis();
  const bool wasSafetyCut = !gState.safetyKeyEngaged;
  gState.safetyKeyEngaged   = true;
  gState.lastConsoleFrameMs = now;

  if (wasSafetyCut) {
    Serial.println("[SAFETY] Console PDM stream active — magnetic safety key ENGAGED");
  }

  // 1. Power-On / KEY_IN Handshake (0xE1..0xEE): Already mirrored live in <1us via ISR!
  if (frame.isInitFrame) {
    gBleOverrideActive         = false;
    gState.bleCommandActive    = false;
    gState.bleTargetSpeedKmh   = 0.0f;
    gState.bleTargetInclinePct = 0.0f;
    gState.commandedSpeedDeci  = 0;
    gState.commandedIncline    = 0;
    gState.consoleStatePrimed  = false;

    Serial.printf("[%8lu ms] [INIT] Mirrored handshake 0x%02X : 0x%02X (%u)\n",
                  static_cast<unsigned long>(now), frame.reg, frame.val, frame.val);
    return;
  }

  // Seamlessly engage/disengage BLE override between bursts (while line is IDLE-HIGH)
  const bool wantBleOverride = (!gSnifferOnlyMode && gState.bleCommandActive && !gState.manualOverrideActive);
  if (wantBleOverride != gBleOverrideActive && !gTxBusy) {
    gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), 1);
    gBleOverrideActive = wantBleOverride;
  }

  // 2. Speed Register (0xF1)
  if (frame.isSpeedFrame) {
    if (!gState.consoleStatePrimed) {
      gState.consoleSpeedDeci = frame.val;
    } else if (frame.val != gState.consoleSpeedDeci) {
      gState.consoleSpeedDeci = frame.val;
      if (gState.bleCommandActive) {
        gState.manualOverrideActive = true;
        gState.bleCommandActive     = false;
        gBleOverrideActive          = false;
        gState.lastManualOverrideMs = now;
        Serial.printf("[OVERRIDE] Physical Console speed change (%.1f km/h) — BLE preempted!\n",
                      frame.val / 10.0f);
        sendFtmsStatus(0x05);
      }
    }

    uint8_t outSpeedDeci = frame.val;
    if (gBleOverrideActive) {
      const uint8_t wantDeci = (gState.bleTargetSpeedKmh >= MIN_SPEED_KMH)
          ? static_cast<uint8_t>(constrain(lroundf(gState.bleTargetSpeedKmh * 10.0f), MIN_SPEED_DECI, MAX_SPEED_DECI))
          : 0;
      outSpeedDeci = stepSpeedRamp(gState.commandedSpeedDeci, wantDeci);
      transmitPdmFrameToMotor(XV9_REG_SPEED, outSpeedDeci);
    }

    gState.commandedSpeedDeci = outSpeedDeci;
    gState.beltRunning        = (outSpeedDeci > 0);

    if (outSpeedDeci != gLastLoggedOutSpeed) {
      gLastLoggedOutSpeed = outSpeedDeci;
      Serial.printf("[%8lu ms] [SPD] CON=%.1f km/h -> OUT=%.1f km/h (0xF1:%02X) [%s]\n",
                    static_cast<unsigned long>(now),
                    frame.val / 10.0f,
                    outSpeedDeci / 10.0f,
                    outSpeedDeci,
                    gBleOverrideActive ? "BLE" : "CON");
    }
    return;
  }

  // 3. Incline Register (0xF2)
  if (frame.isInclineFrame) {
    if (!gState.consoleStatePrimed) {
      gState.consoleIncline     = frame.val;
      gState.consoleStatePrimed = true;
    } else if (frame.val != gState.consoleIncline) {
      gState.consoleIncline = frame.val;
      if (gState.bleCommandActive) {
        gState.manualOverrideActive = true;
        gState.bleCommandActive     = false;
        gBleOverrideActive          = false;
        gState.lastManualOverrideMs = now;
        Serial.printf("[OVERRIDE] Physical Console incline change (%u) — BLE preempted!\n", frame.val);
        sendFtmsStatus(0x05);
      }
    }

    uint8_t outIncline = frame.val;
    if (gBleOverrideActive) {
      // Match factory STOP behavior: auto-zero incline once belt stops
      if (gState.commandedSpeedDeci == 0 && gState.bleTargetSpeedKmh < MIN_SPEED_KMH) {
        outIncline = 0;
      } else {
        outIncline = static_cast<uint8_t>(constrain(lroundf(gState.bleTargetInclinePct), 0, MAX_INCLINE_LEVEL));
      }
      transmitPdmFrameToMotor(XV9_REG_INCLINE, outIncline);
    }

    gState.commandedIncline = outIncline;

    if (outIncline != gLastLoggedOutInc) {
      gLastLoggedOutInc = outIncline;
      Serial.printf("[%8lu ms] [INC] CON=%u -> OUT=%u (0xF2:%02X) [%s]\n",
                    static_cast<unsigned long>(now),
                    frame.val,
                    outIncline,
                    outIncline,
                    gBleOverrideActive ? "BLE" : "CON");
    }
  }
}

static void pollConsoleBurst(uint32_t now) {
  const uint8_t ec = gConRx.edgeCount;
  if (ec != gConRx.lastSeenEdges) {
    gConRx.lastSeenEdges = ec;
    gConRx.lastEdgeMs    = now;
    return;
  }

  if (ec > 1 && (now - gConRx.lastEdgeMs >= XV9_BURST_IDLE_GAP_MS)) {
    uint16_t localPulses[MAX_RX_PULSES];
    size_t   nPulses = 0;

    gConRx.locked = true;
    nPulses = static_cast<size_t>(ec - 1);
    if (nPulses > MAX_RX_PULSES) nPulses = MAX_RX_PULSES;
    for (size_t i = 0; i < nPulses; ++i) {
      localPulses[i] = gConRx.pulsesUs[i];
    }
    gConRx.edgeCount = 0;
    gConRx.locked    = false;
    gConRx.lastSeenEdges = 0;

    Xv9PdmFrame decoded;
    if (xv9DecodePdm16(localPulses, nPulses, decoded)) {
      handleDecodedConsoleFrame(decoded);
    } else if (gSnifferOnlyMode) {
      Serial.printf("[%8lu ms] [WARN] Non-PDM burst (%u pulses)\n",
                    static_cast<unsigned long>(now), static_cast<unsigned>(nPulses));
    }
  } else if (ec == 1 && (now - gConRx.lastEdgeMs >= 40)) {
    gConRx.edgeCount     = 0;
    gConRx.lastSeenEdges = 0;
  }
}

static void handleSerialMonitorCommands() {
  static String cmd;
  while (Serial.available()) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r' || c == '\n') {
      cmd.trim();
      if (cmd.length() > 0) {
        if (cmd.equalsIgnoreCase("STATUS")) {
          Serial.printf("[STATUS] Mode=%s | Key=%s | MCB=%s (%uus) | BLE=%s | Spd=%.1f km/h | Inc=%u | Dist=%.0fm | G4=%d(%lu) G6=%d(%lu)\n",
                        gSnifferOnlyMode ? "SNIFF" : "ACTIVE_MITM",
                        gState.safetyKeyEngaged ? "IN" : "OUT",
                        gState.mcbHealthy ? "OK" : "NONE",
                        gState.lastMcbPulseUs,
                        gState.bleConnected ? (gBleOverrideActive ? "DRIVING" : "CONNECTED") : "ADV",
                        gState.commandedSpeedDeci / 10.0f,
                        gState.commandedIncline,
                        gState.totalDistanceM,
                        digitalRead(PIN_CONSOLE_RX),
                        static_cast<unsigned long>(gConRx.totalEdges),
                        digitalRead(PIN_MOTOR_RX),
                        static_cast<unsigned long>(gMcbRx.totalPulses));
        } else if (cmd.equalsIgnoreCase("SNIFF")) {
          gSnifferOnlyMode        = true;
          gBleOverrideActive      = false;
          gState.bleCommandActive = false;
          Serial.println("[MODE] Switched to SNIFFER_ONLY_MODE (transparent Console pass-through)");
        } else if (cmd.equalsIgnoreCase("MITM")) {
          gSnifferOnlyMode = false;
          Serial.println("[MODE] Switched to ACTIVE_MITM (BLE FTMS control enabled)");
        } else {
          Serial.printf("\n========== [%8lu ms] MARKER: %s ==========\n",
                        static_cast<unsigned long>(millis()), cmd.c_str());
          gLastLoggedOutSpeed = 0xFF;
          gLastLoggedOutInc   = 0xFF;
        }
        cmd = "";
      }
    } else if (cmd.length() < 48) {
      cmd += c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);

  // Console White is a high-side PNP driver requiring an external pull-DOWN
  // divider to GND (2.2k / 3.3k -> 3.0V max). Do NOT enable INPUT_PULLUP!
  pinMode(PIN_CONSOLE_RX, INPUT);
  pinMode(PIN_MOTOR_TX_OUT, OUTPUT);
  // Mirror initial Console White state (LOW when treadmill is off = zero backfeed!)
  digitalWrite(PIN_MOTOR_TX_OUT, digitalRead(PIN_CONSOLE_RX));

  pinMode(PIN_MOTOR_RX, INPUT);               // Green Motor TX   (IDLE-LOW)
  pinMode(PIN_CONSOLE_RX_OUT, OUTPUT);
  digitalWrite(PIN_CONSOLE_RX_OUT, LOW);      // Green Console RX (IDLE-LOW)

  // Create microsecond hardware timer for jitter-free PDM-16b output on GPIO 5
  esp_timer_create_args_t timerArgs = {};
  timerArgs.callback        = &onPdmTxTimerCallback;
  timerArgs.arg             = nullptr;
  timerArgs.dispatch_method = ESP_TIMER_TASK;
  timerArgs.name            = "xv9_pdm_tx";
  ESP_ERROR_CHECK(esp_timer_create(&timerArgs, &gPdmTxTimer));

  attachInterrupt(digitalPinToInterrupt(PIN_CONSOLE_RX), onConsoleEdgeIsr, CHANGE);
  attachInterrupt(digitalPinToInterrupt(PIN_MOTOR_RX),   onMotorEdgeIsr,   CHANGE);

  initBleFtms();

  Serial.println("\n======================================================================");
  Serial.println(" Everlast XV9 Smart Bridge — Native PDM-16b + BLE FTMS (ESP32-S3)");
  Serial.printf(" Mode      : %s\n", gSnifferOnlyMode ? "SNIFFER_ONLY_MODE" : "ACTIVE_MITM (BLE FTMS 'Everlast-XV9-FTMS')");
  Serial.printf(" White PDM : CON RX=GPIO%d -> MOTOR TX=GPIO%d (500us LOW + 500/1500us HIGH)\n",
                PIN_CONSOLE_RX, PIN_MOTOR_TX_OUT);
  Serial.printf(" Green HB  : MCB RX=GPIO%d -> CON TX=GPIO%d   (969us HIGH @ 10 Hz)\n",
                PIN_MOTOR_RX, PIN_CONSOLE_RX_OUT);
  Serial.println(" Commands  : STATUS | SNIFF | MITM | or any log marker");
  Serial.println("======================================================================\n");

  gState.lastIntegrationMs = millis();
}

void loop() {
  const uint32_t now = millis();

  // 1. Poll Console PDM-16b bursts & forward lockstep frames to Motor
  pollConsoleBurst(now);

  // 2. Track Green MCB->CON 969us heartbeat pulses
  if (gMcbRx.newPulse) {
    gMcbRx.newPulse           = false;
    gState.lastMcbPulseUs     = gMcbRx.lastHighUs;
    gState.lastMcbHeartbeatMs = now;
    gState.mcbHealthy         = true;
  } else if (gState.mcbHealthy && (now - gState.lastMcbHeartbeatMs > XV9_MCB_TIMEOUT_MS)) {
    gState.mcbHealthy = false;
  }

  // 3. HARD SAFETY KEY WATCHDOG: If Console stops sending PDM frames (>350ms),
  //    immediately drop BLE motion & mirror GPIO 4 LOW onto GPIO 5
  if (gState.safetyKeyEngaged && (now - gState.lastConsoleFrameMs > XV9_SAFETY_KEY_TIMEOUT_MS)) {
    gBleOverrideActive         = false;
    gState.safetyKeyEngaged    = false;
    gState.bleCommandActive    = false;
    gState.bleTargetSpeedKmh   = 0.0f;
    gState.bleTargetInclinePct = 0.0f;
    gState.commandedSpeedDeci  = 0;
    gState.commandedIncline    = 0;
    gState.beltRunning         = false;
    gState.consoleStatePrimed  = false;
    gLastLoggedOutSpeed        = 0xFF;
    gLastLoggedOutInc          = 0xFF;
    gpio_set_level(static_cast<gpio_num_t>(PIN_MOTOR_TX_OUT), digitalRead(PIN_CONSOLE_RX));
    Serial.println("[SAFETY] Console PDM stream stopped — SAFETY KEY PULLED / MOTOR DISARMED");
    sendFtmsStatus(0x03); // Stopped by Safety Key
  }

  // 4. Clear manual Console override lock after cooldown
  if (gState.manualOverrideActive &&
      (now - gState.lastManualOverrideMs >= OVERRIDE_COOLDOWN_MS)) {
    gState.manualOverrideActive = false;
  }

  // 5. Integrate workout distance & elapsed time (1 Hz)
  if (now - gState.lastIntegrationMs >= 1000) {
    const float dtSec = static_cast<float>(now - gState.lastIntegrationMs) / 1000.0f;
    gState.lastIntegrationMs = now;
    if (gState.beltRunning && gState.safetyKeyEngaged) {
      const float actualKmh = static_cast<float>(gState.commandedSpeedDeci) / 10.0f;
      gState.totalDistanceM += (actualKmh / 3.6f) * dtSec;
      gState.elapsedSec     += 1;
    }
  }

  // 6. Broadcast BLE FTMS Treadmill Data (4 Hz)
  if (now - gState.lastFtmsNotifyMs >= FTMS_NOTIFY_MS) {
    gState.lastFtmsNotifyMs = now;
    publishTreadmillData();
  }

  handleSerialMonitorCommands();
}
