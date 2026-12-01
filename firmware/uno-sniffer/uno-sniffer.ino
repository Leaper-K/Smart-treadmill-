// ============================================================================
// Everlast XV9 (SW-3010-REV1.0) — Uno v4 Option 2 Active MitM Controller
// Target Board : Arduino Uno R3 (ATmega328P, 16 MHz, 5V)
// Serial Baud  : 115200
//
// WIRING (Option 2 — Split White Wire):
//   - Console White (Pin 3) ---> [ R1: 2.2 kOhm ] ---> Uno Pin D2 (INT0 RX)
//   - Uno Pin D4 (PDM TX)   ---> [ R3: 220 Ohm  ] ---> Motor White (MCB RX)
//   - Harness Green         ---> [ R2: 2.2 kOhm ] ---> Uno Pin D3 (INT1 HB RX)
//                                (Green stays bridged Console <-> Motor!)
//   - Harness Black (GND)   -------------------------> Uno Pin GND (bridged!)
//   - Harness Red (+12.0V)  ---> Bridged Console <-> Motor ONLY (NO Uno tap!)
//
// LAPTOP COMMANDS (115200 baud / start_virtual_console.bat):
//   - START       : Start belt at 1.0 km/h (Laptop control)
//   - SPD <km/h>  : Set target speed 1.0..16.0 km/h (or SPD 0 to stop)
//   - INC <0..12> : Set motorized incline level 0..12
//   - STOP  (or 0): Smoothly ramp belt to 0.0 km/h and zero incline
//   - CON         : Release Laptop control back to physical Console buttons
//   - RESET       : Clear workout timer, distance, & peak counters
//
// HARD SAFETY INTERLOCKS:
//   1. 1:1 Lockstep Gate: D4 ONLY emits a Motor PDM frame when a valid Console
//      PDM frame arrives on D2. Pulling the magnetic safety key stops D4
//      immediately and disarms Laptop control.
//   2. Physical Console Override: Any speed/incline button press on the
//      treadmill Console immediately preempts Laptop control!
// ============================================================================

#include <Arduino.h>
#include <stdlib.h>

constexpr uint8_t  PIN_CON_RX          = 2;   // D2 (PD2 / INT0): Console White RX
constexpr uint8_t  PIN_MCB_RX          = 3;   // D3 (PD3 / INT1): Green MCB HB RX
constexpr uint8_t  PIN_MCB_TX_OUT      = 4;   // D4 (PD4)       : Motor White TX

constexpr uint8_t  MIN_SPEED_DECI      = 10;  // 1.0 km/h
constexpr uint8_t  MAX_SPEED_DECI      = 160; // 16.0 km/h confirmed factory max
constexpr uint8_t  MAX_INCLINE_LVL     = 12;  // Level 12 confirmed factory max

constexpr uint8_t  MAX_PULSES          = 40;
constexpr uint8_t  PDM_PULSE_COUNT     = 33;  // 17x 500us LOW + 16x 500/1500us HIGH
constexpr uint32_t BURST_IDLE_GAP_MS   = 12;
constexpr uint32_t SAFETY_TIMEOUT_MS   = 350;
constexpr uint32_t MCB_TIMEOUT_MS      = 450;

// ----------------------------------------------------------------------------
// Hardware Timer1 (0.5 us ticks):
//   - Free-running TCNT1 timestamps D2 (INT0) and D3 (INT1) edges
//   - Output Compare A (OCR1A) drives jitter-free PDM-16b pulses on D4 (PD4)
// ----------------------------------------------------------------------------
static volatile uint16_t gConPulsesUs[MAX_PULSES];
static volatile uint8_t  gConEdgeCount = 0;
static volatile uint16_t gConLastTicks = 0;
static volatile bool     gConLocked    = false;
static volatile uint32_t gConTotalEdges = 0;
static uint8_t           gConPrevEdges = 0;
static uint32_t          gConLastMs    = 0;

static volatile uint16_t gMcbRiseTicks  = 0;
static volatile uint16_t gMcbPulseUs    = 0;
static volatile bool     gMcbNewPulse   = false;
static volatile uint32_t gMcbTotalEdges = 0;

static volatile uint16_t gTxTicks[PDM_PULSE_COUNT];
static volatile uint8_t  gTxIdx        = 0;
static volatile bool     gTxBusy       = false;

// ----------------------------------------------------------------------------
// MitM Arbitration & Telemetry State
// ----------------------------------------------------------------------------
static bool     gSafetyKeyIn       = false;
static bool     gMcbHealthy        = false;
static uint16_t gLastMcbUs         = 0;

static volatile bool gPcControlActive = false; // Read in INT0 ISR for <1us pass-through!
static bool          gWantPcControl   = false; // Activated cleanly between bursts
static uint8_t       gPcTargetSpeedDeci = 0;
static uint8_t       gPcTargetIncline   = 0;

static bool     gConStatePrimed    = false;
static uint8_t  gConSpeedDeci      = 0;
static uint8_t  gConIncline        = 0;

static uint8_t  gOutSpeedDeci      = 0;
static uint8_t  gOutIncline        = 0;
static uint8_t  gRampPhase         = 0;

static uint8_t  gMaxSpeedDeci      = 0;
static uint8_t  gMaxIncline        = 0;
static uint32_t gDistanceCm        = 0;
static uint32_t gElapsedSec        = 0;

static uint8_t  gLastLoggedSpd     = 0xFF;
static uint8_t  gLastLoggedInc     = 0xFF;

static uint8_t  gInitRegs[7]       = {0};
static uint8_t  gInitSeenMask      = 0;
static bool     gHandshakeLogged   = false;

static uint32_t gLastConFrameMs    = 0;
static uint32_t gLastMcbPulseMs    = 0;
static uint32_t gLastIntegrateMs   = 0;
static uint32_t gLastTelPrintMs    = 0;

static inline uint8_t xv9Reverse8(uint8_t x) {
  x = static_cast<uint8_t>(((x & 0xF0) >> 4) | ((x & 0x0F) << 4));
  x = static_cast<uint8_t>(((x & 0xCC) >> 2) | ((x & 0x33) << 2));
  x = static_cast<uint8_t>(((x & 0xAA) >> 1) | ((x & 0x55) << 1));
  return x;
}

ISR(INT0_vect) {
  const uint16_t nowTicks = TCNT1;
  const bool     isHigh   = (PIND & (1 << 2)) != 0;
  gConTotalEdges++;

  // Mirror D2 -> D4 in <1 us hardware pass-through whenever Laptop override is off.
  // Enable D4 OUTPUT as soon as the Console becomes active (no 5V backfeed while off!).
  if (!gPcControlActive && !gTxBusy) {
    DDRD |= (1 << 4);
    if (isHigh) PORTD |= (1 << 4);
    else        PORTD &= ~(1 << 4);
  }

  if (gConLocked) return;

  const uint8_t ec = gConEdgeCount;
  if (ec == 0) {
    if (!isHigh) {
      gConLastTicks = nowTicks;
      gConEdgeCount = 1;
    }
  } else {
    const uint16_t dtUs = (nowTicks - gConLastTicks) >> 1;
    if (ec == 1 && dtUs < 150) {
      gConEdgeCount = 0;
      return;
    }
    gConLastTicks = nowTicks;
    if ((ec - 1) < MAX_PULSES) {
      gConPulsesUs[ec - 1] = dtUs;
      gConEdgeCount = ec + 1;
    }
  }
}

ISR(INT1_vect) {
  const uint16_t nowTicks = TCNT1;
  const bool     isHigh   = (PIND & (1 << 3)) != 0;
  gMcbTotalEdges++;
  if (isHigh) {
    gMcbRiseTicks = nowTicks;
  } else {
    const uint16_t highUs = (nowTicks - gMcbRiseTicks) >> 1;
    if (highUs >= 650 && highUs <= 1350) {
      gMcbPulseUs  = highUs;
      gMcbNewPulse = true;
    }
  }
}

// Hardware-timed PDM-16b transmitter on Pin D4 (PD4) via Timer1 Compare Match A
ISR(TIMER1_COMPA_vect) {
  const uint8_t next = gTxIdx + 1;
  gTxIdx = next;

  if (next < PDM_PULSE_COUNT) {
    if (next & 1) {
      PORTD |= (1 << 4);  // Odd index: HIGH bit-gap (500us or 1500us)
    } else {
      PORTD &= ~(1 << 4); // Even index: 500us LOW pulse
    }
    OCR1A += gTxTicks[next];
  } else {
    PORTD  |= (1 << 4);        // End of 17th LOW stop pulse -> IDLE-HIGH
    TIMSK1 &= ~(1 << OCIE1A);  // Disarm Timer1 Compare A until next frame
    gTxBusy = false;
  }
}

static void transmitPdmToMotor(uint8_t reg, uint8_t val) {
  const uint8_t msb0 = xv9Reverse8(reg);
  const uint8_t msb1 = xv9Reverse8(val);

  uint16_t localTicks[PDM_PULSE_COUNT];
  for (uint8_t b = 0; b < 8; ++b) {
    const bool one = ((msb0 >> (7 - b)) & 1U) != 0;
    localTicks[b * 2]     = 1000;               // 500 us * 2 ticks/us
    localTicks[b * 2 + 1] = one ? 1000 : 3000;  // 500 us (1) or 1500 us (0)
  }
  for (uint8_t b = 0; b < 8; ++b) {
    const bool one = ((msb1 >> (7 - b)) & 1U) != 0;
    localTicks[(8 + b) * 2]     = 1000;
    localTicks[(8 + b) * 2 + 1] = one ? 1000 : 3000;
  }
  localTicks[32] = 1000; // Final 500 us LOW stop pulse

  noInterrupts();
  TIMSK1 &= ~(1 << OCIE1A);
  for (uint8_t i = 0; i < PDM_PULSE_COUNT; ++i) {
    gTxTicks[i] = localTicks[i];
  }
  gTxIdx  = 0;
  gTxBusy = true;
  DDRD   |= (1 << 4);
  PORTD  &= ~(1 << 4);          // Start initial 500 us LOW pulse on D4
  OCR1A   = TCNT1 + localTicks[0];
  TIFR1   = (1 << OCF1A);
  TIMSK1 |= (1 << OCIE1A);
  interrupts();
}

static uint8_t stepSpeedRamp(uint8_t curDeci, uint8_t targetDeci) {
  if (curDeci == targetDeci) return curDeci;
  if (curDeci == 0 && targetDeci >= MIN_SPEED_DECI) {
    return MIN_SPEED_DECI; // Factory jump 0 -> 1.0 km/h on start
  }
  gRampPhase = (gRampPhase + 1) % 3;
  const uint8_t step = (gRampPhase == 0) ? 1 : 2; // 5 units / 600ms (~0.83 km/h/s)
  if (targetDeci > curDeci) {
    const uint8_t d = targetDeci - curDeci;
    return curDeci + ((d < step) ? d : step);
  } else {
    const uint8_t d = curDeci - targetDeci;
    return curDeci - ((d < step) ? d : step);
  }
}

static void printSpeedFixed(uint8_t deci) {
  Serial.print(deci / 10);
  Serial.write('.');
  Serial.print(deci % 10);
}

static void printHex2(uint8_t v) {
  static const char HEX_LUT[] = "0123456789ABCDEF";
  Serial.write(HEX_LUT[(v >> 4) & 0x0F]);
  Serial.write(HEX_LUT[v & 0x0F]);
}

static void emitTelemetryLine() {
  noInterrupts();
  const uint32_t e2 = gConTotalEdges;
  const uint32_t e3 = gMcbTotalEdges;
  interrupts();
  const uint8_t d2Lvl = (PIND & (1 << 2)) ? 1 : 0;
  const uint8_t d3Lvl = (PIND & (1 << 3)) ? 1 : 0;

  Serial.print(F("[TEL] MODE="));
  Serial.print(gPcControlActive ? F("LAPTOP") : F("CONSOLE"));
  Serial.print(F(" KEY="));
  Serial.print(gSafetyKeyIn ? 1 : 0);
  Serial.print(F(" MCB="));
  Serial.print(gMcbHealthy ? 1 : 0);
  Serial.print(F(" HB="));
  Serial.print(gLastMcbUs);
  Serial.print(F(" SPD="));
  printSpeedFixed(gOutSpeedDeci);
  Serial.print(F(" TGT="));
  printSpeedFixed(gPcControlActive ? gPcTargetSpeedDeci : gConSpeedDeci);
  Serial.print(F(" INC="));
  Serial.print(gOutIncline);
  Serial.print(F(" D2="));
  Serial.print(d2Lvl);
  Serial.print(F(" E2="));
  Serial.print(e2);
  Serial.print(F(" D3="));
  Serial.print(d3Lvl);
  Serial.print(F(" E3="));
  Serial.print(e3);
  Serial.print(F(" TIME="));
  Serial.print(gElapsedSec);
  Serial.print(F(" DISTM="));
  Serial.println(gDistanceCm / 100UL);
}

static void handleConsoleFrame(uint8_t reg, uint8_t val) {
  const uint32_t now = millis();
  if (!gSafetyKeyIn) {
    gSafetyKeyIn = true;
    Serial.println(F("[EVENT] SAFETY KEY INSERTED — Forwarding Console PDM stream"));
  }
  gLastConFrameMs = now;

  // 1. Boot / KEY_IN Handshake (0xE1..0xEE): Already mirrored live via INT0 ISR!
  if ((reg & 0xF0) == 0xE0) {
    gWantPcControl     = false;
    gPcControlActive   = false;
    gPcTargetSpeedDeci = 0;
    gPcTargetIncline   = 0;
    gOutSpeedDeci      = 0;
    gOutIncline        = 0;
    gConStatePrimed    = false;

    if (reg >= 0xE1 && reg <= 0xE6) {
      const uint8_t idx = reg - 0xE1;
      gInitRegs[idx] = val;
      gInitSeenMask |= (1 << idx);
    } else if (reg == 0xEE && (gInitSeenMask & 0x3F) == 0x3F && !gHandshakeLogged) {
      Serial.println(F("[EVENT] Mirrored 0xE1..0xEE Boot Handshake to Motor Board [OK]"));
      gHandshakeLogged = true;
    }
    return;
  }

  // Seamlessly engage/disengage Laptop override between bursts (while line is IDLE-HIGH)
  if (gWantPcControl != gPcControlActive && !gTxBusy) {
    noInterrupts();
    PORTD |= (1 << 4);
    gPcControlActive = gWantPcControl;
    interrupts();
  }

  // 2. Speed Register (0xF1)
  if (reg == 0xF1) {
    if (!gConStatePrimed) {
      gConSpeedDeci = val;
    } else if (val != gConSpeedDeci) {
      gConSpeedDeci = val;
      if (gPcControlActive || gWantPcControl) {
        gWantPcControl     = false;
        gPcControlActive   = false;
        gPcTargetSpeedDeci = val;
        Serial.print(F("[EVENT] OVERRIDE: Physical Console speed button ("));
        printSpeedFixed(val);
        Serial.println(F(" km/h) -> Yielded to Console!"));
      }
    }

    if (gPcControlActive) {
      gOutSpeedDeci = stepSpeedRamp(gOutSpeedDeci, gPcTargetSpeedDeci);
      transmitPdmToMotor(0xF1, gOutSpeedDeci);
    } else {
      // Already mirrored live in INT0 ISR! Unless ramping down after CON yield:
      gOutSpeedDeci = val;
    }
    if (gOutSpeedDeci > gMaxSpeedDeci) gMaxSpeedDeci = gOutSpeedDeci;

    if (gOutSpeedDeci != gLastLoggedSpd) {
      gLastLoggedSpd = gOutSpeedDeci;
      Serial.print(gPcControlActive ? F("[MITM-LAPTOP] ") : F("[PASS-CON] "));
      Serial.print(F("Motor Speed -> "));
      printSpeedFixed(gOutSpeedDeci);
      Serial.print(F(" km/h (0xF1:0x"));
      printHex2(gOutSpeedDeci);
      Serial.println(F(")"));
      emitTelemetryLine();
    }
    return;
  }

  // 3. Incline Register (0xF2)
  if (reg == 0xF2) {
    if (!gConStatePrimed) {
      gConIncline     = val;
      gConStatePrimed = true;
    } else if (val != gConIncline) {
      gConIncline = val;
      if (gPcControlActive || gWantPcControl) {
        gWantPcControl   = false;
        gPcControlActive = false;
        gPcTargetIncline = val;
        Serial.print(F("[EVENT] OVERRIDE: Physical Console incline button (Level "));
        Serial.print(val);
        Serial.println(F(") -> Yielded to Console!"));
      }
    }

    if (gPcControlActive) {
      const uint8_t wantInc = (gOutSpeedDeci == 0 && gPcTargetSpeedDeci == 0) ? 0 : gPcTargetIncline;
      gOutIncline = wantInc;
      transmitPdmToMotor(0xF2, gOutIncline);
    } else {
      gOutIncline = val;
    }
    if (gOutIncline > gMaxIncline) gMaxIncline = gOutIncline;

    if (gOutIncline != gLastLoggedInc) {
      gLastLoggedInc = gOutIncline;
      Serial.print(gPcControlActive ? F("[MITM-LAPTOP] ") : F("[PASS-CON] "));
      Serial.print(F("Motor Incline -> Level "));
      Serial.print(gOutIncline);
      Serial.print(F(" (0xF2:0x"));
      printHex2(gOutIncline);
      Serial.println(F(")"));
      emitTelemetryLine();
    }
  }
}

static void pollConsoleFrame(uint32_t now) {
  const uint8_t ec = gConEdgeCount;
  if (ec != gConPrevEdges) {
    gConPrevEdges = ec;
    gConLastMs    = now;
    return;
  }

  if (ec > 1 && (now - gConLastMs >= BURST_IDLE_GAP_MS)) {
    uint16_t localPulses[MAX_PULSES];
    uint8_t  nPulses = 0;

    gConLocked = true;
    noInterrupts();
    const uint8_t snapEc = gConEdgeCount;
    interrupts();

    if (snapEc > 1) {
      nPulses = (snapEc - 1 > MAX_PULSES) ? MAX_PULSES : (snapEc - 1);
      for (uint8_t i = 0; i < nPulses; ++i) {
        localPulses[i] = gConPulsesUs[i];
      }
    }

    noInterrupts();
    gConEdgeCount = 0;
    gConLocked    = false;
    interrupts();
    gConPrevEdges = 0;

    if (nPulses >= 32 && nPulses <= 35) {
      uint8_t msb[2] = {0, 0};
      bool valid = true;
      for (uint8_t b = 0; b < 16; ++b) {
        const uint16_t lowUs  = localPulses[b * 2];
        const uint16_t highUs = localPulses[b * 2 + 1];
        if (lowUs < 220 || lowUs > 850 || highUs < 220 || highUs > 2300) {
          valid = false;
          break;
        }
        if (highUs < 1000) {
          msb[b >> 3] |= static_cast<uint8_t>(1U << (7 - (b & 7)));
        }
      }
      if (valid) {
        handleConsoleFrame(xv9Reverse8(msb[0]), xv9Reverse8(msb[1]));
      }
    }
  } else if (ec == 1 && (now - gConLastMs >= 40)) {
    noInterrupts();
    gConEdgeCount = 0;
    interrupts();
    gConPrevEdges = 0;
  }
}

static void executeLaptopCommand(char* cmd) {
  // Trim leading spaces
  while (*cmd == ' ') cmd++;
  if (*cmd == '\0') return;

  if (strcasecmp(cmd, "STOP") == 0 || strcmp(cmd, "0") == 0) {
    gWantPcControl     = true;
    gPcTargetSpeedDeci = 0;
    gPcTargetIncline   = 0;
    Serial.println(F("[CMD] STOP -> Ramping belt to 0.0 km/h & flat incline"));
    emitTelemetryLine();
    return;
  }

  if (strcasecmp(cmd, "START") == 0) {
    if (!gSafetyKeyIn) {
      Serial.println(F("[SAFETY] Rejected START — magnetic safety key is OUT / Console off!"));
      return;
    }
    gWantPcControl = true;
    if (gPcTargetSpeedDeci < MIN_SPEED_DECI) gPcTargetSpeedDeci = MIN_SPEED_DECI;
    Serial.print(F("[CMD] START -> Target "));
    printSpeedFixed(gPcTargetSpeedDeci);
    Serial.println(F(" km/h"));
    emitTelemetryLine();
    return;
  }

  if (strcasecmp(cmd, "CON") == 0) {
    gWantPcControl = false;
    Serial.println(F("[CMD] Released control back to physical Console"));
    emitTelemetryLine();
    return;
  }

  if (strcasecmp(cmd, "RESET") == 0) {
    gDistanceCm   = 0;
    gElapsedSec   = 0;
    gMaxSpeedDeci = gOutSpeedDeci;
    gMaxIncline   = gOutIncline;
    Serial.println(F("[CMD] Timer, distance, and peak counters reset"));
    emitTelemetryLine();
    return;
  }

  // SPD <km/h> or S <km/h>
  if (strncasecmp(cmd, "SPD ", 4) == 0 || strncasecmp(cmd, "S ", 2) == 0) {
    if (!gSafetyKeyIn) {
      Serial.println(F("[SAFETY] Rejected SPD — magnetic safety key is OUT / Console off!"));
      return;
    }
    const char* arg = (strncasecmp(cmd, "SPD ", 4) == 0) ? (cmd + 4) : (cmd + 2);
    const float kmh = atof(arg);
    uint8_t deci = 0;
    if (kmh >= 0.5f) {
      long d = lroundf(kmh * 10.0f);
      if (d < MIN_SPEED_DECI) d = MIN_SPEED_DECI;
      if (d > MAX_SPEED_DECI) d = MAX_SPEED_DECI;
      deci = static_cast<uint8_t>(d);
    }
    gWantPcControl     = true;
    gPcTargetSpeedDeci = deci;
    if (deci == 0) gPcTargetIncline = 0;
    Serial.print(F("[CMD] Target Speed -> "));
    printSpeedFixed(deci);
    Serial.println(F(" km/h"));
    emitTelemetryLine();
    return;
  }

  // INC <0..12> or I <0..12>
  if (strncasecmp(cmd, "INC ", 4) == 0 || strncasecmp(cmd, "I ", 2) == 0) {
    if (!gSafetyKeyIn) {
      Serial.println(F("[SAFETY] Rejected INC — magnetic safety key is OUT / Console off!"));
      return;
    }
    const char* arg = (strncasecmp(cmd, "INC ", 4) == 0) ? (cmd + 4) : (cmd + 2);
    int lvl = atoi(arg);
    if (lvl < 0) lvl = 0;
    if (lvl > MAX_INCLINE_LVL) lvl = MAX_INCLINE_LVL;
    gWantPcControl   = true;
    gPcTargetIncline = static_cast<uint8_t>(lvl);
    Serial.print(F("[CMD] Target Incline -> Level "));
    Serial.println(gPcTargetIncline);
    emitTelemetryLine();
    return;
  }

  Serial.print(F("[CMD] Unknown command: "));
  Serial.println(cmd);
}

static void handleSerialInput() {
  static char buf[36];
  static uint8_t idx = 0;
  while (Serial.available()) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r' || c == '\n') {
      if (idx > 0) {
        buf[idx] = '\0';
        idx = 0;
        executeLaptopCommand(buf);
      }
    } else if (idx < sizeof(buf) - 1) {
      buf[idx++] = c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);

  // Console White is a High-Side (PNP) driver expecting a pull-DOWN load to GND
  // (like the MCB optocoupler LED to GND)! Disable internal pull-ups on D2 & D3!
  pinMode(PIN_CON_RX, INPUT);
  pinMode(PIN_MCB_RX, INPUT);

  // Start D4 in High-Z INPUT mode (zero 5V back-feeding into Motor White while
  // treadmill is switched off!). As soon as D2 toggles, INT0 enables D4 OUTPUT.
  pinMode(PIN_MCB_TX_OUT, INPUT);

  noInterrupts();
  TCCR1A = 0;
  TCCR1B = (1 << CS11); // Free-running 16-bit counter @ 0.5 us/tick
  TCNT1  = 0;
  TIMSK1 = 0;
  EICRA  = (1 << ISC00) | (1 << ISC10);
  EIFR   = (1 << INTF0) | (1 << INTF1);
  EIMSK  = (1 << INT0)  | (1 << INT1);
  interrupts();

  Serial.println();
  Serial.println(F("[EVENT] Everlast XV9 Option 2 Active MitM Controller Ready (D2->D4)"));
  gLastIntegrateMs = millis();
}

void loop() {
  const uint32_t now = millis();

  pollConsoleFrame(now);

  if (gMcbNewPulse) {
    noInterrupts();
    gLastMcbUs   = gMcbPulseUs;
    gMcbNewPulse = false;
    interrupts();
    if (!gMcbHealthy) {
      gMcbHealthy = true;
      Serial.print(F("[EVENT] MCB Heartbeat Online ("));
      Serial.print(gLastMcbUs);
      Serial.println(F(" us @ 10 Hz)"));
    }
    gLastMcbPulseMs = now;
  } else if (gMcbHealthy && (now - gLastMcbPulseMs > MCB_TIMEOUT_MS)) {
    gMcbHealthy = false;
    noInterrupts();
    const uint32_t d2e = gConTotalEdges;
    interrupts();
    Serial.print(F("[EVENT] MCB Heartbeat Lost (D2="));
    Serial.print((PIND & (1 << 2)) ? F("HIGH") : F("LOW"));
    Serial.print(F(" D2_edges="));
    Serial.print(d2e);
    Serial.println(F(")"));
  }

  // Hard Safety Key Watchdog (>350ms without Console PDM -> disarm & stop)
  if (gSafetyKeyIn && (now - gLastConFrameMs > SAFETY_TIMEOUT_MS)) {
    gSafetyKeyIn       = false;
    gWantPcControl     = false;
    gPcControlActive   = false;
    gPcTargetSpeedDeci = 0;
    gPcTargetIncline   = 0;
    gOutSpeedDeci      = 0;
    gOutIncline        = 0;
    gConStatePrimed    = false;
    gInitSeenMask      = 0;
    gHandshakeLogged   = false;
    gLastLoggedSpd     = 0xFF;
    gLastLoggedInc     = 0xFF;
    Serial.println(F("[EVENT] SAFETY KEY PULLED / CONSOLE OFF — Motor Disarmed!"));
    emitTelemetryLine();
  }

  if (now - gLastIntegrateMs >= 1000) {
    gLastIntegrateMs += 1000;
    if (gSafetyKeyIn && gOutSpeedDeci > 0) {
      gElapsedSec++;
      gDistanceCm += (static_cast<uint32_t>(gOutSpeedDeci) * 25UL) / 9UL;
    }
  }

  if (now - gLastTelPrintMs >= 500) {
    gLastTelPrintMs = now;
    emitTelemetryLine();
  }

  handleSerialInput();
}
