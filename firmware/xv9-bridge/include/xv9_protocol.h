#pragma once
#include <Arduino.h>

// ============================================================================
// Everlast XV9 (SW-3010-REV1.0) Confirmed Protocol Definitions
//
// 100% BENCH-VERIFIED VIA ARDUINO UNO 0.5us LOGIC ANALYZER CAPTURE:
//
// 1. CONSOLE -> MOTOR (White Wire):
//    - Polarity   : IDLE-HIGH (~3.82V high / 0.28V low; use BSS138 shifter)
//    - Modulation : 16-Bit Pulse-Distance Modulation (PDM-16b), 33 durations:
//                   17 fixed 500 us LOW pulses framing 16 HIGH bit-gaps:
//                     * Bit 1 = 500 us LOW +  500 us HIGH (1.0 ms cell)
//                     * Bit 0 = 500 us LOW + 1500 us HIGH (2.0 ms cell)
//                     * Ends with 1 trailing 500 us LOW stop pulse -> IDLE-HIGH
//    - Cadence    : 1 frame every 100 ms (10 Hz)
//    - Bit Order  : Two 8-bit bytes transmitted LSB-first: [Register, Value]
//
//    A) Power-On / Safety-Key-In Handshake (7 frames x 3 repeats = 21 frames):
//       0xE1:0x3A (58), 0xE2:0x32 (50), 0xE3:0x32 (50),
//       0xE4:0x0A (10 = 1.0 km/h min speed), 0xE5:0x07 (7 = accel),
//       0xE6:0x07 (7 = decel), 0xEE:0xB6 (8-bit sum checksum = 182)
//
//    B) Runtime Alternating Loop (every 100 ms -> 5 Hz Speed + 5 Hz Incline):
//       - 0xF1 (Speed)   : Value = round(speed_kmh * 10)  [0=stop, 10..160]
//                          Confirmed range: 1.0 km/h (0x0A) to 16.0 km/h (0xA0)
//                          Ramped smoothly (~5 units per 600 ms = ~0.83 km/h/s)
//       - 0xF2 (Incline) : Value = round(incline_level)   [0=flat, 1-step 0..12]
//                          Confirmed range: Level 0 (0x00) to Level 12 (0x0C)
//                          Auto-zeros to 0 when belt stops (Speed == 0)
//
// 2. MOTOR -> CONSOLE (Green Wire):
//    - Polarity   : IDLE-LOW (0.28V idle, pulses HIGH to ~3.82V)
//    - Waveform   : Single ~969 us HIGH heartbeat pulse every ~99.5 ms (10 Hz)
//                   confirming MCB alive & fault-free. Stops on KEY_OUT.
// ============================================================================

constexpr uint16_t XV9_PDM_LOW_US           = 500;
constexpr uint16_t XV9_PDM_HIGH_ONE_US      = 500;
constexpr uint16_t XV9_PDM_HIGH_ZERO_US     = 1500;
constexpr uint16_t XV9_PDM_BIT_THRESH_US    = 1000;  // < 1000 us = 1, >= 1000 us = 0

constexpr size_t   XV9_PDM_BITS             = 16;
constexpr size_t   XV9_PDM_PULSE_COUNT      = 33;    // 17 LOW pulses + 16 HIGH gaps
constexpr uint32_t XV9_BURST_IDLE_GAP_MS    = 12;    // >= 12 ms idle marks frame end

// Safety & Heartbeat Timeouts
constexpr uint32_t XV9_SAFETY_KEY_TIMEOUT_MS = 350;  // >350 ms without CON frame = KEY_OUT
constexpr uint16_t XV9_MCB_PULSE_MIN_US      = 650;  // Nominal 969 us HIGH
constexpr uint16_t XV9_MCB_PULSE_MAX_US      = 1350;
constexpr uint32_t XV9_MCB_TIMEOUT_MS        = 450;

// Confirmed LSB-First Register IDs
constexpr uint8_t  XV9_REG_INIT_MIN         = 0xE1;
constexpr uint8_t  XV9_REG_INIT_CHECKSUM    = 0xEE;
constexpr uint8_t  XV9_REG_SPEED            = 0xF1;  // raw MSB byte = 0x8F
constexpr uint8_t  XV9_REG_INCLINE          = 0xF2;  // raw MSB byte = 0x4F

struct Xv9PdmFrame {
  bool     valid         = false;
  bool     isInitFrame   = false; // 0xE1..0xEE startup / KEY_IN handshake
  bool     isSpeedFrame  = false; // 0xF1
  bool     isInclineFrame = false; // 0xF2
  uint8_t  reg           = 0;     // LSB-first register ID (e.g. 0xF1, 0xF2, 0xE1..0xEE)
  uint8_t  val           = 0;     // LSB-first value (e.g. speed_kmh*10 or incline_level)
  uint8_t  rawMsb[2]     = {0, 0}; // Wire capture order (e.g. 8F 50 for F1:0A)
};

// Reverse bit order of an 8-bit byte (MSB-captured wire order <-> LSB-first XV9 register/value)
inline uint8_t xv9Reverse8(uint8_t x) {
  x = static_cast<uint8_t>(((x & 0xF0) >> 4) | ((x & 0x0F) << 4));
  x = static_cast<uint8_t>(((x & 0xCC) >> 2) | ((x & 0x33) << 2));
  x = static_cast<uint8_t>(((x & 0xAA) >> 1) | ((x & 0x55) << 1));
  return x;
}

// Decode a captured 33-element pulse duration array (even=LOW, odd=HIGH) into an Xv9PdmFrame
inline bool xv9DecodePdm16(const uint16_t* pulsesUs, size_t nPulses, Xv9PdmFrame& out) {
  out = Xv9PdmFrame{};
  // Require at least 32 durations (16 LOW + 16 HIGH gaps; 33 includes final 500us LOW stop)
  if (nPulses < 32 || nPulses > 35) {
    return false;
  }

  for (size_t b = 0; b < XV9_PDM_BITS; ++b) {
    const uint16_t lowUs  = pulsesUs[b * 2];
    const uint16_t highUs = pulsesUs[b * 2 + 1];

    // Validate ~500 us LOW pulse and ~500/1500 us HIGH bit-gap
    if (lowUs < 220 || lowUs > 850 || highUs < 220 || highUs > 2300) {
      return false;
    }

    const uint8_t bitVal = (highUs < XV9_PDM_BIT_THRESH_US) ? 1 : 0;
    if (bitVal) {
      out.rawMsb[b >> 3] |= static_cast<uint8_t>(1U << (7 - (b & 7)));
    }
  }

  out.reg            = xv9Reverse8(out.rawMsb[0]);
  out.val            = xv9Reverse8(out.rawMsb[1]);
  out.isInitFrame    = ((out.reg & 0xF0) == 0xE0);
  out.isSpeedFrame   = (out.reg == XV9_REG_SPEED);
  out.isInclineFrame = (out.reg == XV9_REG_INCLINE);
  out.valid          = (out.isInitFrame || out.isSpeedFrame || out.isInclineFrame);
  return out.valid;
}

// Encode LSB-first [reg, val] into the exact 33-duration microsecond waveform for GPIO TX
inline void xv9BuildPdmPulses(uint8_t reg, uint8_t val, uint16_t outPulsesUs[XV9_PDM_PULSE_COUNT]) {
  const uint8_t msb0 = xv9Reverse8(reg);
  const uint8_t msb1 = xv9Reverse8(val);

  for (size_t b = 0; b < 8; ++b) {
    const bool bit0 = ((msb0 >> (7 - b)) & 1U) != 0;
    outPulsesUs[b * 2]     = XV9_PDM_LOW_US;
    outPulsesUs[b * 2 + 1] = bit0 ? XV9_PDM_HIGH_ONE_US : XV9_PDM_HIGH_ZERO_US;
  }
  for (size_t b = 0; b < 8; ++b) {
    const bool bit1 = ((msb1 >> (7 - b)) & 1U) != 0;
    outPulsesUs[(8 + b) * 2]     = XV9_PDM_LOW_US;
    outPulsesUs[(8 + b) * 2 + 1] = bit1 ? XV9_PDM_HIGH_ONE_US : XV9_PDM_HIGH_ZERO_US;
  }
  // Trailing 17th 500 us LOW stop pulse
  outPulsesUs[32] = XV9_PDM_LOW_US;
}
