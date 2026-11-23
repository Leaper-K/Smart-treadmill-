import { FirmwareConfig } from '../types/treadmill';

export function generatePlatformioIni(): string {
  return `; PlatformIO Project Configuration File
; Everlast XV9 Treadmill Smart Upgrade (ESP32-WROOM-32 + BLE FTMS)

[env:esp32dev]
platform = espressif32
board = esp32dev
framework = arduino
monitor_speed = 115200
build_flags =
    -D CONFIG_BT_NIMBLE_MAX_CONNECTIONS=2
    -D CONFIG_NIMBLE_CPP_LOG_LEVEL=1
lib_deps =
    h2zero/NimBLE-Arduino @ ^1.4.2
`;
}

export function generateProtocolHeader(cfg: FirmwareConfig): string {
  const checksumFn =
    cfg.checksumType === 'XOR'
      ? `inline uint8_t xv9ComputeChecksum(const uint8_t* data, size_t len) {
  uint8_t cs = 0x00;
  for (size_t i = 0; i < len; ++i) {
    cs ^= data[i];
  }
  return cs;
}`
      : `inline uint8_t xv9ComputeChecksum(const uint8_t* data, size_t len) {
  uint8_t cs = 0x00;
  for (size_t i = 0; i < len; ++i) {
    cs = static_cast<uint8_t>(cs + data[i]);
  }
  return cs;
}`;

  return `#pragma once
#include <Arduino.h>

// ============================================================================
// Everlast XV9 (SW-3010-REV1.0) UART Protocol Definitions
// Verify byte offsets using SNIFFER_ONLY_MODE before enabling Active MitM.
// ============================================================================

constexpr uint8_t  XV9_CONSOLE_HEADER = ${cfg.frameHeaderHex};
constexpr uint8_t  XV9_MOTOR_HEADER   = 0x5B;
constexpr uint8_t  XV9_FRAME_FOOTER   = 0xA5;
constexpr size_t   XV9_FRAME_LEN      = 8;

// Console Command Codes
constexpr uint8_t  XV9_CMD_IDLE       = 0x01;
constexpr uint8_t  XV9_CMD_RUN        = 0x02;
constexpr uint8_t  XV9_CMD_SAFETY_CUT = 0x0F;

// Motor State Codes
constexpr uint8_t  XV9_MCB_IDLE       = 0x10;
constexpr uint8_t  XV9_MCB_RUNNING    = 0x12;
constexpr uint8_t  XV9_MCB_SAFETY_ERR = 0xE0;

struct Xv9ConsoleFrame {
  bool    valid;
  bool    running;
  bool    safetyKeyPresent;
  bool    manualButtonEvent;
  float   targetSpeedKmh;
  float   targetInclinePct;
  uint8_t raw[XV9_FRAME_LEN];
};

struct Xv9MotorFrame {
  bool    valid;
  bool    running;
  bool    safetyKeyPresent;
  float   actualSpeedKmh;
  float   actualInclinePct;
  uint8_t motorCurrentDeciA;
  uint8_t raw[XV9_FRAME_LEN];
};

${checksumFn}

inline bool xv9ParseConsoleFrame(const uint8_t* buf, Xv9ConsoleFrame& out) {
  out.valid = false;
  if (buf[0] != XV9_CONSOLE_HEADER || buf[XV9_FRAME_LEN - 1] != XV9_FRAME_FOOTER) {
    return false;
  }
  const uint8_t expectedCs = xv9ComputeChecksum(&buf[1], XV9_FRAME_LEN - 3);
  if (buf[XV9_FRAME_LEN - 2] != expectedCs) {
    return false;
  }
  memcpy(out.raw, buf, XV9_FRAME_LEN);
  out.safetyKeyPresent  = (buf[1] != XV9_CMD_SAFETY_CUT) && ((buf[4] & 0x01) != 0);
  out.running           = out.safetyKeyPresent && (buf[1] == XV9_CMD_RUN);
  out.manualButtonEvent = (buf[4] & 0x80) != 0;
  out.targetSpeedKmh    = static_cast<float>(buf[2]) / 10.0f;
  out.targetInclinePct  = static_cast<float>(buf[3]);
  out.valid             = true;
  return true;
}

inline void xv9BuildConsoleFrame(
    uint8_t* outBuf,
    bool running,
    float speedKmh,
    float inclinePct,
    bool safetyKeyPresent) {
  outBuf[0] = XV9_CONSOLE_HEADER;
  outBuf[1] = !safetyKeyPresent ? XV9_CMD_SAFETY_CUT : (running ? XV9_CMD_RUN : XV9_CMD_IDLE);
  outBuf[2] = (safetyKeyPresent && running)
                  ? static_cast<uint8_t>(constrain(lroundf(speedKmh * 10.0f), 0, 255))
                  : 0;
  outBuf[3] = safetyKeyPresent
                  ? static_cast<uint8_t>(constrain(lroundf(inclinePct), 0, 25))
                  : 0;
  outBuf[4] = safetyKeyPresent ? 0x01 : 0x00;
  outBuf[5] = 0x00;
  outBuf[6] = xv9ComputeChecksum(&outBuf[1], XV9_FRAME_LEN - 3);
  outBuf[7] = XV9_FRAME_FOOTER;
}

inline bool xv9ParseMotorFrame(const uint8_t* buf, Xv9MotorFrame& out) {
  out.valid = false;
  if (buf[0] != XV9_MOTOR_HEADER || buf[XV9_FRAME_LEN - 1] != XV9_FRAME_FOOTER) {
    return false;
  }
  const uint8_t expectedCs = xv9ComputeChecksum(&buf[1], XV9_FRAME_LEN - 3);
  if (buf[XV9_FRAME_LEN - 2] != expectedCs) {
    return false;
  }
  memcpy(out.raw, buf, XV9_FRAME_LEN);
  out.safetyKeyPresent  = (buf[1] != XV9_MCB_SAFETY_ERR);
  out.running           = out.safetyKeyPresent && (buf[1] == XV9_MCB_RUNNING);
  out.actualSpeedKmh    = static_cast<float>(buf[2]) / 10.0f;
  out.actualInclinePct  = static_cast<float>(buf[3]);
  out.motorCurrentDeciA = buf[4];
  out.valid             = true;
  return true;
}
`;
}

export function generateMainCpp(cfg: FirmwareConfig): string {
  const overridePolicyComment =
    cfg.overrideHoldMode === 'COOLDOWN_MS'
      ? `Manual console presses preempt BLE for ${cfg.overrideCooldownMs} ms before BLE may re-command.`
      : `Manual console presses permanently preempt BLE until client sends a fresh FTMS Start/Request Control.`;

  const overrideReleaseBlock =
    cfg.overrideHoldMode === 'COOLDOWN_MS'
      ? `  if (gState.manualOverrideActive &&
      (millis() - gState.lastManualOverrideMs >= OVERRIDE_COOLDOWN_MS)) {
    gState.manualOverrideActive = false;
  }`
      : `  // Override remains latched until BLE client explicitly sends Request Control (0x00) or Start (0x07).`;

  return `#include <Arduino.h>
#include <NimBLEDevice.h>
#include "xv9_protocol.h"

// ============================================================================
// Everlast XV9 Treadmill Smart Upgrade — ESP32-WROOM-32 MitM + BLE FTMS Bridge
// Console PCB: SW-3010-REV1.0 (Top-Left 4-Pin JST-XH: Red +12V, White TX ~3.5V avg, Green RX, Black GND)
// Power: Red 12.0V -> MP1584EN trimmed to 5.00V -> ESP32 VIN & Level Shifter HV
// Safety Rule: NEVER bypass the physical magnetic safety key interlock circuit.
// ============================================================================

// HardwareSerial Pin Assignments (via 4-Ch 3.3V-5V Bi-Directional Level Shifter)
constexpr int      PIN_CONSOLE_RX       = ${cfg.consoleRxPin}; // White wire (Console TX -> HV1/LV1 -> GPIO ${cfg.consoleRxPin})
constexpr int      PIN_CONSOLE_TX       = ${cfg.consoleTxPin}; // GPIO ${cfg.consoleTxPin} -> LV2/HV2 -> Motor RX
constexpr int      PIN_MOTOR_RX         = ${cfg.motorRxPin};   // Green wire (Motor TX -> HV3/LV3 -> GPIO ${cfg.motorRxPin})
constexpr int      PIN_MOTOR_TX         = ${cfg.motorTxPin};   // GPIO ${cfg.motorTxPin} -> LV4/HV4 -> Console RX
constexpr uint32_t UART_BAUD_RATE       = ${cfg.uartBaud};

// Treadmill Kinematic Limits
constexpr float    MIN_SPEED_KMH        = ${cfg.minSpeedKmh.toFixed(1)}f;
constexpr float    MAX_SPEED_KMH        = ${cfg.maxSpeedKmh.toFixed(1)}f;
constexpr float    SPEED_STEP_KMH       = ${cfg.speedStepKmh.toFixed(1)}f;
constexpr float    MIN_INCLINE_PCT      = ${cfg.minInclinePct.toFixed(1)}f;
constexpr float    MAX_INCLINE_PCT      = ${cfg.maxInclinePct.toFixed(1)}f;
constexpr float    INCLINE_STEP_PCT     = ${cfg.inclineStepPct.toFixed(1)}f;

// Bridge Modes & Arbitration
constexpr bool     SNIFFER_ONLY_MODE    = ${cfg.snifferOnlyMode ? 'true' : 'false'};
constexpr uint32_t OVERRIDE_COOLDOWN_MS = ${cfg.overrideCooldownMs};
constexpr uint32_t FTMS_NOTIFY_MS       = ${cfg.ftmsNotifyIntervalMs};

// Bluetooth SIG FTMS UUIDs
static const NimBLEUUID UUID_FTMS_SERVICE      ((uint16_t)0x1826);
static const NimBLEUUID UUID_FTMS_FEATURE      ((uint16_t)0x2ACC);
static const NimBLEUUID UUID_TREADMILL_DATA    ((uint16_t)0x2ACD);
static const NimBLEUUID UUID_SPEED_RANGE       ((uint16_t)0x2AD4);
static const NimBLEUUID UUID_INCLINE_RANGE     ((uint16_t)0x2AD5);
static const NimBLEUUID UUID_CONTROL_POINT     ((uint16_t)0x2AD9);
static const NimBLEUUID UUID_FTMS_STATUS       ((uint16_t)0x2ADA);

HardwareSerial ConsoleSerial(1); // UART1 -> SW-3010-REV1.0 Console
HardwareSerial MotorSerial(2);   // UART2 -> Lower Motor Controller (MCB)

NimBLECharacteristic* pTreadmillDataChar = nullptr;
NimBLECharacteristic* pControlPointChar  = nullptr;
NimBLECharacteristic* pStatusChar        = nullptr;

struct BridgeState {
  bool     bleConnected         = false;
  bool     bleControlGranted    = false;
  bool     bleCommandActive     = false;
  bool     manualOverrideActive = false;
  bool     safetyKeyEngaged     = true;  // Driven strictly by hardware UART feedback; never overridden
  bool     beltRunning          = false;

  float    bleTargetSpeedKmh    = 0.0f;
  float    bleTargetInclinePct  = 0.0f;
  float    consoleSpeedKmh      = 0.0f;
  float    consoleInclinePct    = 0.0f;
  float    actualSpeedKmh       = 0.0f;
  float    actualInclinePct     = 0.0f;

  double   totalDistanceM       = 0.0;
  uint32_t elapsedSec           = 0;
  uint32_t lastManualOverrideMs = 0;
  uint32_t lastFtmsNotifyMs     = 0;
  uint32_t lastIntegrationMs    = 0;
} gState;

uint8_t consoleRxBuf[XV9_FRAME_LEN];
size_t  consoleRxIdx = 0;
uint8_t motorRxBuf[XV9_FRAME_LEN];
size_t  motorRxIdx = 0;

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

static void logHexFrame(const char* tag, const uint8_t* data, size_t len) {
  Serial.printf("[%8lu ms] %s:", millis(), tag);
  for (size_t i = 0; i < len; ++i) {
    Serial.printf(" %02X", data[i]);
  }
  Serial.println();
}

class FtmsServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* pServer) override {
    gState.bleConnected = true;
    Serial.println("[BLE] FTMS client connected");
  }
  void onDisconnect(NimBLEServer* pServer) override {
    gState.bleConnected      = false;
    gState.bleControlGranted = false;
    gState.bleCommandActive  = false;
    Serial.println("[BLE] FTMS client disconnected — returning control to console");
    NimBLEDevice::startAdvertising();
  }
};

class FtmsControlPointCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* pCharacteristic) override {
    std::string val = pCharacteristic->getValue();
    if (val.empty()) return;

    const uint8_t opCode = static_cast<uint8_t>(val[0]);

    // SAFETY INTERLOCK: Reject motion commands if physical magnetic safety key is pulled
    if (!gState.safetyKeyEngaged &&
        (opCode == 0x02 || opCode == 0x03 || opCode == 0x07)) {
      Serial.println("[SAFETY] BLE command rejected — physical magnetic safety key pulled");
      sendFtmsResponse(opCode, 0x04); // Operation Failed
      return;
    }

    if (SNIFFER_ONLY_MODE) {
      Serial.printf("[SNIFF] Ignored BLE OpCode 0x%02X in Sniffer-Only mode\\n", opCode);
      sendFtmsResponse(opCode, 0x04);
      return;
    }

    switch (opCode) {
      case 0x00: // Request Control
        gState.bleControlGranted = true;
        sendFtmsResponse(opCode, 0x01); // Success
        break;

      case 0x01: // Reset
        if (!gState.bleControlGranted) { sendFtmsResponse(opCode, 0x05); return; }
        gState.bleCommandActive    = false;
        gState.bleTargetSpeedKmh   = 0.0f;
        gState.bleTargetInclinePct = 0.0f;
        sendFtmsResponse(opCode, 0x01);
        sendFtmsStatus(0x01); // Reset
        break;

      case 0x02: { // Set Target Speed (uint16 LE, 0.01 km/h)
        if (!gState.bleControlGranted) { sendFtmsResponse(opCode, 0x05); return; }
        if (val.size() < 3)            { sendFtmsResponse(opCode, 0x03); return; }
        if (gState.manualOverrideActive) {
          Serial.println("[ARBITER] BLE speed command deferred — manual console override active");
          sendFtmsResponse(opCode, 0x04);
          return;
        }
        uint16_t raw = static_cast<uint8_t>(val[1]) | (static_cast<uint8_t>(val[2]) << 8);
        float kmh = static_cast<float>(raw) / 100.0f;
        if (kmh > 0.0f && (kmh < MIN_SPEED_KMH || kmh > MAX_SPEED_KMH)) {
          sendFtmsResponse(opCode, 0x03); // Invalid Parameter
          return;
        }
        gState.bleTargetSpeedKmh = kmh;
        gState.bleCommandActive  = true;
        sendFtmsResponse(opCode, 0x01);
        break;
      }

      case 0x03: { // Set Target Inclination (sint16 LE, 0.1 %)
        if (!gState.bleControlGranted) { sendFtmsResponse(opCode, 0x05); return; }
        if (val.size() < 3)            { sendFtmsResponse(opCode, 0x03); return; }
        if (gState.manualOverrideActive) {
          sendFtmsResponse(opCode, 0x04);
          return;
        }
        int16_t raw = static_cast<int16_t>(
            static_cast<uint8_t>(val[1]) | (static_cast<uint8_t>(val[2]) << 8));
        float pct = static_cast<float>(raw) / 10.0f;
        if (pct < MIN_INCLINE_PCT || pct > MAX_INCLINE_PCT) {
          sendFtmsResponse(opCode, 0x03);
          return;
        }
        gState.bleTargetInclinePct = pct;
        gState.bleCommandActive    = true;
        sendFtmsResponse(opCode, 0x01);
        break;
      }

      case 0x07: // Start or Resume
        if (!gState.bleControlGranted) { sendFtmsResponse(opCode, 0x05); return; }
        gState.manualOverrideActive = false;
        gState.bleCommandActive     = true;
        if (gState.bleTargetSpeedKmh < MIN_SPEED_KMH) {
          gState.bleTargetSpeedKmh = MIN_SPEED_KMH;
        }
        sendFtmsResponse(opCode, 0x01);
        sendFtmsStatus(0x04); // Started or Resumed by User
        break;

      case 0x08: // Stop or Pause
        if (!gState.bleControlGranted) { sendFtmsResponse(opCode, 0x05); return; }
        gState.bleCommandActive  = true;
        gState.bleTargetSpeedKmh = 0.0f;
        sendFtmsResponse(opCode, 0x01);
        sendFtmsStatus(0x02); // Stopped or Paused by User
        break;

      default:
        sendFtmsResponse(opCode, 0x02); // OpCode Not Supported
        break;
    }
  }
};

static void initBleFtms() {
  NimBLEDevice::init("${cfg.deviceName}");
  NimBLEDevice::setPower(ESP_PWR_LVL_P9);

  NimBLEServer* pServer = NimBLEDevice::createServer();
  pServer->setCallbacks(new FtmsServerCallbacks());

  NimBLEService* pFtms = pServer->createService(UUID_FTMS_SERVICE);

  // 0x2ACC Fitness Machine Feature:
  // Machine Features: Total Distance (bit 2) | Inclination (bit 3) | Elapsed Time (bit 12)
  // Target Features:  Speed Target (bit 0) | Inclination Target (bit 1)
  NimBLECharacteristic* pFeature = pFtms->createCharacteristic(
      UUID_FTMS_FEATURE, NIMBLE_PROPERTY::READ);
  const uint8_t featurePayload[8] = { 0x0C, 0x10, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00 };
  pFeature->setValue(featurePayload, sizeof(featurePayload));

  // 0x2AD4 Supported Speed Range (min, max, inc in 0.01 km/h uint16 LE)
  NimBLECharacteristic* pSpeedRange = pFtms->createCharacteristic(
      UUID_SPEED_RANGE, NIMBLE_PROPERTY::READ);
  const uint16_t minSpd = static_cast<uint16_t>(lroundf(MIN_SPEED_KMH * 100.0f));
  const uint16_t maxSpd = static_cast<uint16_t>(lroundf(MAX_SPEED_KMH * 100.0f));
  const uint16_t incSpd = static_cast<uint16_t>(lroundf(SPEED_STEP_KMH * 100.0f));
  const uint8_t spdRangePayload[6] = {
    (uint8_t)(minSpd & 0xFF), (uint8_t)(minSpd >> 8),
    (uint8_t)(maxSpd & 0xFF), (uint8_t)(maxSpd >> 8),
    (uint8_t)(incSpd & 0xFF), (uint8_t)(incSpd >> 8)
  };
  pSpeedRange->setValue(spdRangePayload, sizeof(spdRangePayload));

  // 0x2AD5 Supported Inclination Range (min, max sint16 LE, inc uint16 LE in 0.1%)
  NimBLECharacteristic* pIncRange = pFtms->createCharacteristic(
      UUID_INCLINE_RANGE, NIMBLE_PROPERTY::READ);
  const int16_t  minInc = static_cast<int16_t>(lroundf(MIN_INCLINE_PCT * 10.0f));
  const int16_t  maxInc = static_cast<int16_t>(lroundf(MAX_INCLINE_PCT * 10.0f));
  const uint16_t incStp = static_cast<uint16_t>(lroundf(INCLINE_STEP_PCT * 10.0f));
  const uint8_t incRangePayload[6] = {
    (uint8_t)(minInc & 0xFF), (uint8_t)((minInc >> 8) & 0xFF),
    (uint8_t)(maxInc & 0xFF), (uint8_t)((maxInc >> 8) & 0xFF),
    (uint8_t)(incStp & 0xFF), (uint8_t)(incStp >> 8)
  };
  pIncRange->setValue(incRangePayload, sizeof(incRangePayload));

  // 0x2ACD Treadmill Data (Notify)
  pTreadmillDataChar = pFtms->createCharacteristic(
      UUID_TREADMILL_DATA, NIMBLE_PROPERTY::NOTIFY);

  // 0x2AD9 Fitness Machine Control Point (Write + Indicate)
  pControlPointChar = pFtms->createCharacteristic(
      UUID_CONTROL_POINT, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::INDICATE);
  pControlPointChar->setCallbacks(new FtmsControlPointCallbacks());

  // 0x2ADA Fitness Machine Status (Notify)
  pStatusChar = pFtms->createCharacteristic(
      UUID_FTMS_STATUS, NIMBLE_PROPERTY::NOTIFY);

  pFtms->start();

  // FTMS Service Data advertisement (Flags = 0x01 Available, Machine Type = 0x0001 Treadmill)
  NimBLEAdvertising* pAdv = NimBLEDevice::getAdvertising();
  pAdv->addServiceUUID(UUID_FTMS_SERVICE);
  const uint8_t ftmsServiceData[3] = { 0x01, 0x01, 0x00 };
  pAdv->setServiceData(UUID_FTMS_SERVICE, std::string((const char*)ftmsServiceData, 3));
  pAdv->setScanResponse(true);
  pAdv->start();
}

static void publishTreadmillData() {
  if (!gState.bleConnected || !pTreadmillDataChar) return;

  // Flags: Bit0=0 (Inst Speed present), Bit2=1 (Total Distance), Bit3=1 (Inclination & Ramp), Bit10=1 (Elapsed Time)
  const uint16_t flags = (1 << 2) | (1 << 3) | (1 << 10);
  const uint16_t spd   = static_cast<uint16_t>(lroundf(gState.actualSpeedKmh * 100.0f));
  const uint32_t dist  = static_cast<uint32_t>(gState.totalDistanceM);
  const int16_t  inc   = static_cast<int16_t>(lroundf(gState.actualInclinePct * 10.0f));
  const int16_t  ramp  = static_cast<int16_t>(lroundf(atanf(gState.actualInclinePct / 100.0f) * 57.2958f * 10.0f));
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
  payload[10] = (ramp >> 8) & 0xFF;
  payload[11] = elap & 0xFF;
  payload[12] = elap >> 8;

  pTreadmillDataChar->setValue(payload, sizeof(payload));
  pTreadmillDataChar->notify();
}

// ${overridePolicyComment}
static void processConsoleFrame(const Xv9ConsoleFrame& frame) {
  // 1. Hardware safety key state always takes absolute precedence
  if (!frame.safetyKeyPresent) {
    gState.safetyKeyEngaged = false;
    gState.bleCommandActive = false;
    gState.beltRunning      = false;
    MotorSerial.write(frame.raw, XV9_FRAME_LEN);
    sendFtmsStatus(0x03); // Stopped by Safety Key
    return;
  }
  gState.safetyKeyEngaged = true;

  // 2. Detect physical console button presses -> immediate manual override
  const bool consoleChanged =
      frame.manualButtonEvent ||
      (fabsf(frame.targetSpeedKmh - gState.consoleSpeedKmh) > 0.05f) ||
      (fabsf(frame.targetInclinePct - gState.consoleInclinePct) > 0.4f);

  gState.consoleSpeedKmh   = frame.targetSpeedKmh;
  gState.consoleInclinePct = frame.targetInclinePct;

  if (consoleChanged && gState.bleCommandActive) {
    gState.manualOverrideActive = true;
    gState.bleCommandActive     = false;
    gState.lastManualOverrideMs = millis();
    Serial.println("[OVERRIDE] Physical console press detected — BLE preempted immediately");
    sendFtmsStatus(0x05); // Target Speed / Incline Changed Locally
  }

  // 3. Forward either transparent console frame or active BLE MitM frame to Motor Controller
  if (SNIFFER_ONLY_MODE || !gState.bleCommandActive || gState.manualOverrideActive) {
    MotorSerial.write(frame.raw, XV9_FRAME_LEN);
  } else {
    uint8_t injected[XV9_FRAME_LEN];
    const bool wantRun = gState.bleTargetSpeedKmh >= MIN_SPEED_KMH;
    xv9BuildConsoleFrame(
        injected, wantRun, gState.bleTargetSpeedKmh, gState.bleTargetInclinePct, true);
    MotorSerial.write(injected, XV9_FRAME_LEN);
  }
}

void setup() {
  Serial.begin(115200);
  delay(250);
  Serial.println("Everlast XV9 Smart Bridge booting...");

  // UART1: Console PCB SW-3010-REV1.0 (GPIO ${cfg.consoleRxPin} RX, GPIO ${cfg.consoleTxPin} TX)
  ConsoleSerial.begin(UART_BAUD_RATE, SERIAL_8N1, PIN_CONSOLE_RX, PIN_CONSOLE_TX);
  // UART2: Lower Motor Controller MCB (GPIO ${cfg.motorRxPin} RX, GPIO ${cfg.motorTxPin} TX)
  MotorSerial.begin(UART_BAUD_RATE, SERIAL_8N1, PIN_MOTOR_RX, PIN_MOTOR_TX);

  initBleFtms();
  gState.lastIntegrationMs = millis();
  Serial.printf("UART1(RX=%d,TX=%d) & UART2(RX=%d,TX=%d) @ %lu baud ready.\\n",
      PIN_CONSOLE_RX, PIN_CONSOLE_TX, PIN_MOTOR_RX, PIN_MOTOR_TX, UART_BAUD_RATE);
}

void loop() {
  // --- Path A: Console -> ESP32 -> Motor Controller ---
  while (ConsoleSerial.available()) {
    const uint8_t b = ConsoleSerial.read();
    if (SNIFFER_ONLY_MODE) {
      MotorSerial.write(b); // Zero-latency raw byte pass-through while sniffing
    }
    if (consoleRxIdx == 0 && b != XV9_CONSOLE_HEADER) continue;
    consoleRxBuf[consoleRxIdx++] = b;
    if (consoleRxIdx == XV9_FRAME_LEN) {
      if (SNIFFER_ONLY_MODE) {
        logHexFrame("CON->MCB", consoleRxBuf, XV9_FRAME_LEN);
      } else {
        Xv9ConsoleFrame cf;
        if (xv9ParseConsoleFrame(consoleRxBuf, cf)) {
          processConsoleFrame(cf);
        }
      }
      consoleRxIdx = 0;
    }
  }

  // --- Path B: Motor Controller -> ESP32 -> Console ---
  while (MotorSerial.available()) {
    const uint8_t b = MotorSerial.read();
    ConsoleSerial.write(b); // Always relay motor status & safety telemetry back to console
    if (motorRxIdx == 0 && b != XV9_MOTOR_HEADER) continue;
    motorRxBuf[motorRxIdx++] = b;
    if (motorRxIdx == XV9_FRAME_LEN) {
      if (SNIFFER_ONLY_MODE) {
        logHexFrame("MCB->CON", motorRxBuf, XV9_FRAME_LEN);
      }
      Xv9MotorFrame mf;
      if (xv9ParseMotorFrame(motorRxBuf, mf)) {
        gState.safetyKeyEngaged = mf.safetyKeyPresent;
        gState.beltRunning      = mf.running;
        gState.actualSpeedKmh   = mf.actualSpeedKmh;
        gState.actualInclinePct = mf.actualInclinePct;
      }
      motorRxIdx = 0;
    }
  }

  // --- Override Policy & Distance Integration ---
${overrideReleaseBlock}

  const uint32_t now = millis();
  if (now - gState.lastIntegrationMs >= 1000) {
    const float dtSec = (now - gState.lastIntegrationMs) / 1000.0f;
    gState.lastIntegrationMs = now;
    if (gState.beltRunning && gState.safetyKeyEngaged) {
      gState.totalDistanceM += (gState.actualSpeedKmh / 3.6f) * dtSec;
      gState.elapsedSec += 1;
    }
  }

  // --- Periodic BLE FTMS Treadmill Data (0x2ACD) Broadcast ---
  if (now - gState.lastFtmsNotifyMs >= FTMS_NOTIFY_MS) {
    gState.lastFtmsNotifyMs = now;
    publishTreadmillData();
  }
}
`;
}

export interface CydScopeConfig {
  probeGpio: number;
  rTopKohm: number;
  rBottomKohm: number;
  triggerVolts: number;
  sampleWindowUs: number;
}

export function generateCydScopePlatformioIni(): string {
  return `; PlatformIO Project Configuration File
; ESP32 CYD (ESP32-2432S028R) Bench Oscilloscope & UART Baud Detector
; Safe for probing Everlast XV9 SW-3010-REV1.0 White/Green UART lines via resistive divider

[env:esp32-cyd]
platform = espressif32
board = esp32dev
framework = arduino
monitor_speed = 115200
lib_deps =
    bodmer/TFT_eSPI @ ^2.5.43
build_flags =
    -D USER_SETUP_LOADED=1
    -D ILI9341_2_DRIVER=1
    -D TFT_WIDTH=240
    -D TFT_HEIGHT=320
    -D TFT_MISO=12
    -D TFT_MOSI=13
    -D TFT_SCLK=14
    -D TFT_CS=15
    -D TFT_DC=2
    -D TFT_RST=-1
    -D TFT_BL=21
    -D TFT_BACKLIGHT_ON=HIGH
    -D SPI_FREQUENCY=55000000
    -D LOAD_GLCD=1
    -D LOAD_FONT2=1
`;
}

export function generateCydScopeMainCpp(cfg: CydScopeConfig): string {
  const dividerRatio = (cfg.rTopKohm + cfg.rBottomKohm) / cfg.rBottomKohm;
  const maxSafeV = 3.3 * dividerRatio;

  return `#include <Arduino.h>
#include <TFT_eSPI.h>

// ============================================================================
// ESP32 CYD (ESP32-2432S028R) Mini Oscilloscope & UART Baud Detector
// Purpose: Measure peak voltage, polarity, and baud rate on SW-3010 White/Green lines.
//
// PROBE WIRING (MANDATORY VOLTAGE DIVIDER — NEVER CONNECT >3.3V DIRECTLY TO GPIO ${cfg.probeGpio}!):
//   [Probe Tip (White or Green wire)] ---> R1 (${cfg.rTopKohm}k) ---+---> CYD P3/CN1 GPIO ${cfg.probeGpio}
//                                                       |
//                                                   R2 (${cfg.rBottomKohm}k)
//                                                       |
//   [Treadmill Black GND] -----------------------------+---> CYD GND
//
// Divider Scale Factor: ${dividerRatio.toFixed(2)}x (Safe input range: 0V to ${maxSafeV.toFixed(1)}V DC)
// SAFETY: Power the CYD from a floating USB power bank (not a grounded PC) while probing!
// ============================================================================

constexpr int   PIN_PROBE_ADC     = ${cfg.probeGpio}; // CYD P3 / CN1 header (ADC1 input-only)
constexpr int   PIN_TFT_BL        = 21;               // CYD backlight pin
constexpr float DIVIDER_RATIO     = ${dividerRatio.toFixed(3)}f;
constexpr float TRIGGER_VOLTS     = ${cfg.triggerVolts.toFixed(2)}f;
constexpr int   SCREEN_W          = 320;
constexpr int   SCREEN_H          = 240;
constexpr int   PLOT_TOP          = 44;
constexpr int   PLOT_BOTTOM       = 206;
constexpr int   SAMPLES           = 280;

TFT_eSPI tft = TFT_eSPI();
uint16_t rawSamples[SAMPLES];
uint32_t sampleTimestampsUs[SAMPLES];

static float mvToProbeVolts(uint32_t mv) {
  return (static_cast<float>(mv) / 1000.0f) * DIVIDER_RATIO;
}

static uint32_t snapStandardBaud(float measuredUs) {
  if (measuredUs < 5.0f) return 0;
  const float rawBaud = 1000000.0f / measuredUs;
  const uint32_t standards[] = { 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200 };
  uint32_t best = 0;
  float bestErr = 0.18f; // 18% tolerance for ADC polling jitter
  for (uint32_t b : standards) {
    float err = fabsf(rawBaud - static_cast<float>(b)) / static_cast<float>(b);
    if (err < bestErr) {
      bestErr = err;
      best = b;
    }
  }
  return best;
}

void drawGrid() {
  tft.fillRect(0, PLOT_TOP, SCREEN_W, PLOT_BOTTOM - PLOT_TOP + 1, TFT_BLACK);
  // Horizontal voltage lines: 0V, 2V, 4V, 6V
  for (int v = 0; v <= 6; v += 2) {
    int y = map(v * 100, 0, 650, PLOT_BOTTOM, PLOT_TOP);
    tft.drawFastHLine(24, y, SCREEN_W - 28, TFT_DARKGREY);
    tft.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
    tft.setCursor(2, y - 4);
    tft.printf("%dV", v);
  }
  for (int x = 24; x < SCREEN_W; x += 48) {
    tft.drawFastVLine(x, PLOT_TOP, PLOT_BOTTOM - PLOT_TOP, 0x2104);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TFT_BL, OUTPUT);
  digitalWrite(PIN_TFT_BL, HIGH);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PROBE_ADC, ADC_11db); // ~0-3.1V accurate range

  tft.init();
  tft.setRotation(1); // Landscape 320x240
  tft.fillScreen(TFT_BLACK);
  tft.setTextColor(TFT_CYAN, TFT_BLACK);
  tft.setTextSize(1);
  tft.setCursor(8, 6);
  tft.print("XV9 CYD Scope  GPIO " + String(PIN_PROBE_ADC) + "  Div " + String(DIVIDER_RATIO, 2) + "x");
  drawGrid();
}

void loop() {
  // 1. Wait briefly for falling-edge trigger (standard UART idle-HIGH start bit)
  const uint32_t trigMv = static_cast<uint32_t>((TRIGGER_VOLTS / DIVIDER_RATIO) * 1000.0f);
  const uint32_t waitStart = millis();
  bool armedHigh = false;
  while (millis() - waitStart < 120) {
    uint32_t mv = analogReadMilliVolts(PIN_PROBE_ADC);
    if (mv > trigMv + 120) armedHigh = true;
    if (armedHigh && mv < trigMv) break;
  }

  // 2. High-speed burst capture (~30-45 kSa/s via analogReadMilliVolts)
  const uint32_t t0 = micros();
  for (int i = 0; i < SAMPLES; ++i) {
    sampleTimestampsUs[i] = micros() - t0;
    rawSamples[i] = analogReadMilliVolts(PIN_PROBE_ADC);
  }
  const uint32_t totalSpanUs = sampleTimestampsUs[SAMPLES - 1];

  // 3. Compute Vmin, Vpeak, Vavg, and shortest pulse width for Auto-Baud
  float vMin = 99.0f, vMax = 0.0f, vSum = 0.0f;
  for (int i = 0; i < SAMPLES; ++i) {
    float v = mvToProbeVolts(rawSamples[i]);
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
    vSum += v;
  }
  const float vAvg = vSum / SAMPLES;
  const float midThreshold = (vMin + vMax) * 0.5f;

  // Measure shortest logic pulse when signal actually toggles (> 1.2V swing)
  float minPulseUs = 999999.0f;
  if (vMax - vMin > 1.2f) {
    bool prevHigh = mvToProbeVolts(rawSamples[0]) > midThreshold;
    uint32_t lastEdgeUs = sampleTimestampsUs[0];
    for (int i = 1; i < SAMPLES; ++i) {
      bool curHigh = mvToProbeVolts(rawSamples[i]) > midThreshold;
      if (curHigh != prevHigh) {
        float dt = static_cast<float>(sampleTimestampsUs[i] - lastEdgeUs);
        if (dt > 12.0f && dt < minPulseUs) minPulseUs = dt;
        lastEdgeUs = sampleTimestampsUs[i];
        prevHigh = curHigh;
      }
    }
  }
  const uint32_t estBaud = (minPulseUs < 10000.0f) ? snapStandardBaud(minPulseUs) : 0;

  // 4. Render waveform trace & telemetry HUD
  drawGrid();
  for (int i = 1; i < SAMPLES; ++i) {
    int x0 = 24 + ((i - 1) * (SCREEN_W - 28)) / SAMPLES;
    int x1 = 24 + (i * (SCREEN_W - 28)) / SAMPLES;
    int y0 = constrain(map(lroundf(mvToProbeVolts(rawSamples[i - 1]) * 100), 0, 650, PLOT_BOTTOM, PLOT_TOP), PLOT_TOP, PLOT_BOTTOM);
    int y1 = constrain(map(lroundf(mvToProbeVolts(rawSamples[i]) * 100), 0, 650, PLOT_BOTTOM, PLOT_TOP), PLOT_TOP, PLOT_BOTTOM);
    tft.drawLine(x0, y0, x1, y1, TFT_YELLOW);
  }

  // Top telemetry bar
  tft.fillRect(0, 20, SCREEN_W, 20, TFT_BLACK);
  tft.setTextColor(TFT_WHITE, TFT_BLACK);
  tft.setCursor(8, 24);
  tft.printf("Vpk:%.2fV  Vavg:%.2fV  Vmin:%.2fV", vMax, vAvg, vMin);

  // Bottom timing & auto-baud bar
  tft.fillRect(0, 212, SCREEN_W, 28, TFT_BLACK);
  tft.setTextColor(TFT_GREEN, TFT_BLACK);
  tft.setCursor(8, 218);
  if (estBaud > 0) {
    tft.printf("Span:%luus  MinBit:%.0fus  Est:%lu baud", totalSpanUs, minPulseUs, estBaud);
  } else {
    tft.printf("Span:%luus  Steady/No Edges (Check probe)", totalSpanUs);
  }

  delay(80);
}
`;
}

