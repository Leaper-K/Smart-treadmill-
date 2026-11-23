import { HardwareNet } from '../types/treadmill';

export const HARDWARE_NETS: HardwareNet[] = [
  {
    id: 'net-vcc',
    name: 'Power Rail (12V Measured -> 5.0V Regulated)',
    wireColor: 'Red',
    wireHex: '#DC2626',
    source: 'SW-3010-REV1.0 JST-XH Pin 1 (Red +12.0V DC)',
    levelShifter: 'HV Pin (5.0V from MP1584EN OUT+)',
    esp32Pin: 'VIN / 5V Pin',
    destination: 'MP1584EN IN+ (12V) -> Trimmed 5.00V OUT+',
    voltageDomain: '12.0V DC In -> 5.00V DC Out',
    direction: 'Power Supply',
    notes:
      'Confirmed 12.0V DC on the Red wire of the top-left 4-pin JST-XH harness. Feed this 12V rail into MP1584EN IN+ to step down to 5.00V for ESP32 VIN and Level Shifter HV. Never wire the 12V Red rail directly to the ESP32.',
    testPoint: 'Confirmed 12.0V DC at JST-XH Pin 1 (Red). Trim MP1584EN OUT+ to 5.00V ± 0.05V before connecting ESP32.',
    criticalWarning:
      'Red wire is 12.0V DC — connecting it directly to ESP32 VIN or Level Shifter HV will immediately destroy both boards. Trim MP1584EN OUT+ to 5.00V first with the ESP32 disconnected.',
  },
  {
    id: 'net-gnd',
    name: 'Common Reference Ground (GND)',
    wireColor: 'Black',
    wireHex: '#1E293B',
    source: 'SW-3010-REV1.0 JST-XH Pin 4 (GND)',
    levelShifter: 'HV GND & LV GND (Bonded)',
    esp32Pin: 'GND',
    destination: 'MCB GND & MP1584EN IN-/OUT-',
    voltageDomain: '0V Reference',
    direction: 'Common Return',
    notes:
      'Star-tie ground across the Console PCB, Motor Controller, MP1584EN IN-/OUT-, Level Shifter both sides, and ESP32 GND to avoid UART framing errors.',
    testPoint: 'Continuity check (< 0.5 Ω) between ESP32 GND and SW-3010 JST-XH Pin 4.',
  },
  {
    id: 'net-console-tx',
    name: 'Console TX -> ESP32 UART1 RX',
    wireColor: 'White (Cut & Intercept)',
    wireHex: '#64748B',
    source: 'SW-3010-REV1.0 JST-XH Pin 2 (White ~3.5V DC avg)',
    levelShifter: 'HV1 (5V side) -> LV1 (3.3V clamped)',
    esp32Pin: 'GPIO 16 (HardwareSerial 1 RX)',
    destination: 'ESP32 Serial1 RX Buffer',
    voltageDomain: '~3.5V DC Avg (5V Peak TTL) -> 3.3V CMOS',
    direction: 'Console -> ESP32',
    notes:
      'Measured 3.5V DC on White Console TX. A DC multimeter averages an actively pulsing 5V UART line (or series-resistor limited 5V TX) down to ~3.5V, and even steady 3.5V sits near the ESP32 3.6V absolute max. Routing White through Level Shifter HV1 -> LV1 cleanly clamps GPIO 16 to safe 3.3V logic.',
    testPoint: 'Confirmed ~3.5V DC average on White (HV1); verify LV1 at GPIO 16 never exceeds 3.30V.',
    criticalWarning:
      'Keep the 4-channel level shifter in series on White & Green even though White reads 3.5V DC—oscilloscope peaks on active UART bursts commonly hit 5.0V.',
  },
  {
    id: 'net-esp-to-motor',
    name: 'ESP32 UART1 TX -> Motor Controller RX',
    wireColor: 'White (Motor Side)',
    wireHex: '#2563EB',
    source: 'ESP32 GPIO 17 (HardwareSerial 1 TX)',
    levelShifter: 'LV2 (3.3V) -> HV2 (5V)',
    esp32Pin: 'GPIO 17 (HardwareSerial 1 TX)',
    destination: 'MCB Harness White Wire (Motor RX)',
    voltageDomain: '3.3V CMOS -> 5.0V TTL',
    direction: 'ESP32 -> Motor',
    notes:
      'Connect ESP32 GPIO 17 to LV2, and route HV2 to the lower motor controller side of the cut White wire. Transmits transparent console frames or injected BLE FTMS frames.',
    testPoint: 'Verify 5.0V logic swing on HV2 during active MitM packet forwarding.',
  },
  {
    id: 'net-motor-tx',
    name: 'Motor TX -> ESP32 UART2 RX',
    wireColor: 'Green (Cut & Intercept)',
    wireHex: '#059669',
    source: 'MCB Harness Green Wire (Motor TX)',
    levelShifter: 'HV3 (5V) -> LV3 (3.3V)',
    esp32Pin: 'GPIO 27 (HardwareSerial 2 RX)',
    destination: 'ESP32 Serial2 RX Buffer',
    voltageDomain: '5.0V TTL -> 3.3V CMOS',
    direction: 'Motor -> ESP32',
    notes:
      'Intercept the Green Motor TX conductor. Feed motor controller side into HV3; route LV3 into ESP32 GPIO 27 to parse actual belt speed, incline, and safety status.',
    testPoint: 'Verify ~3.3V max peak on GPIO 27; never exceed 3.6V on ESP32 GPIO pins.',
  },
  {
    id: 'net-esp-to-console',
    name: 'ESP32 UART2 TX -> Console RX',
    wireColor: 'Green (Console Side)',
    wireHex: '#0D9488',
    source: 'ESP32 GPIO 26 (HardwareSerial 2 TX)',
    levelShifter: 'LV4 (3.3V) -> HV4 (5V)',
    esp32Pin: 'GPIO 26 (HardwareSerial 2 TX)',
    destination: 'SW-3010-REV1.0 JST-XH Pin 3 (Console RX)',
    voltageDomain: '3.3V CMOS -> 5.0V TTL',
    direction: 'ESP32 -> Console',
    notes:
      'Connect ESP32 GPIO 26 to LV4, and route HV4 back to the Console PCB Pin 3. Keeps the physical Everlast XV9 LED display synchronized with live speed and incline.',
    testPoint: 'Console LCD/LED should boot with zero E1/E7 communication error codes.',
  },
  {
    id: 'net-3v3-ref',
    name: 'Logic Level Reference (3.3V LV)',
    wireColor: 'Orange (Internal)',
    wireHex: '#D97706',
    source: 'ESP32 3V3 Output Pin',
    levelShifter: 'LV Pin (3.3V Reference)',
    esp32Pin: '3V3',
    destination: 'Level Shifter LV Rail',
    voltageDomain: '3.30V DC Regulated',
    direction: 'Reference Rail',
    notes:
      'Supplies the BSS138 MOSFET gate reference voltage on the low-voltage side of the 4-channel bi-directional level shifter.',
    testPoint: 'Measure LV to GND: must read 3.30V ± 0.05V.',
  },
  {
    id: 'net-safety-key',
    name: 'Physical Magnetic Safety Key Interlock',
    wireColor: 'Dedicated Factory Harness (Untouched)',
    wireHex: '#B91C1C',
    source: 'Console Magnetic Safety Tether Switch',
    levelShifter: 'NOT CONNECTED TO ESP32',
    esp32Pin: 'ISOLATED (Read-Only via UART Status)',
    destination: 'Motor Controller Hardware Enable / Relay Cut',
    voltageDomain: 'Hardware Safety Circuit',
    direction: 'Direct Hardware Interlock',
    notes:
      'Leave the factory magnetic safety key wiring 100% unmodified. Pulling the tether physically severs motor drive power regardless of ESP32 software state.',
    testPoint: 'Pull magnetic key during bench test: motor drive relay must click open immediately.',
    criticalWarning:
      'NEVER bridge, jumper, or route the magnetic safety key through an ESP32 GPIO or relay. Firmware only observes safety state passively via UART.',
  },
];

export interface BomItem {
  part: string;
  spec: string;
  qty: number;
  purpose: string;
}

export const BILL_OF_MATERIALS: BomItem[] = [
  {
    part: 'ESP32-WROOM-32 DevKit (30/38-pin)',
    spec: 'Dual-core 240MHz, BLE 4.2, 3x HardwareSerial',
    qty: 1,
    purpose: 'MitM UART bridge & BLE FTMS 0x1826 peripheral',
  },
  {
    part: '4-Channel Bi-Directional Logic Level Shifter',
    spec: 'BSS138 MOSFET, 3.3V LV <-> 5.0V HV',
    qty: 1,
    purpose: 'Protects ESP32 3.3V GPIOs from SW-3010 5V UART lines',
  },
  {
    part: 'MP1584EN Step-Down Buck Converter',
    spec: '12.0V In (Red wire) -> 5.00V Out, 3A max',
    qty: 1,
    purpose: 'Steps confirmed 12V console rail down to clean 5.0V for ESP32 VIN & Shifter HV',
  },
  {
    part: 'JST-XH 4-Pin Plug & Receptacle Pigtails',
    spec: '2.54mm pitch, 22–24 AWG (Red/White/Green/Black)',
    qty: 2,
    purpose: 'Solderless plug-and-play inline Y-tap on SW-3010-REV1.0 top-left header',
  },
  {
    part: '220 µF 16V Low-ESR Electrolytic Capacitor',
    spec: 'Radial, placed across MP1584EN 5V OUT+ / GND',
    qty: 1,
    purpose: 'Absorbs ESP32 BLE TX current spikes (~250mA) and suppresses motor noise',
  },
  {
    part: 'Heat-Shrink Tubing & ABS Mini Enclosure',
    spec: 'Flame-retardant enclosure mounted inside console shroud',
    qty: 1,
    purpose: 'Prevents shorts against treadmill steel frame & vibration chafing',
  },
];

export interface CommissioningStep {
  id: string;
  phase: string;
  title: string;
  detail: string;
  passCriteria: string;
  safetyCritical?: boolean;
}

export const COMMISSIONING_STEPS: CommissioningStep[] = [
  {
    id: 'step-power-off',
    phase: '01. Isolation',
    title: 'Unplug AC Mains & Wait for Bus Capacitor Discharge',
    detail:
      'Disconnect the Everlast XV9 from wall power and wait 3 minutes before opening the upper console shroud around SW-3010-REV1.0.',
    passCriteria: '0V measured across JST-XH Pin 1 (Red) and Pin 4 (Black).',
    safetyCritical: true,
  },
  {
    id: 'step-measure-v',
    phase: '02. Power Rail',
    title: 'Confirm 12.0V Red / 3.5V White Readings & Trim MP1584EN to 5.00V',
    detail:
      'Bench readings confirmed: Red (+V) = 12.0V DC, White (Console TX) = ~3.5V DC avg (pulsing 5V TTL UART or near-3.6V rail). Feed the 12.0V Red wire into MP1584EN IN+ and turn the brass potentiometer until OUT+ reads exactly 5.00V with ESP32 disconnected. Also measure the Green wire (Motor TX) to GND to confirm its idle/pulsing voltage.',
    passCriteria: 'MP1584EN IN+ = 12.0V, OUT+ = 4.95V–5.05V DC; Level Shifter LV outputs stay <= 3.30V.',
    safetyCritical: true,
  },
  {
    id: 'step-safety-key',
    phase: '03. Safety Circuit',
    title: 'Verify Physical Magnetic Safety Key Remains Unmodified',
    detail:
      'Confirm the magnetic safety key harness runs directly to its factory circuit and has zero electrical splices into the ESP32 or level shifter.',
    passCriteria: 'Pulling safety key immediately cuts motor relay & displays safety error on console.',
    safetyCritical: true,
  },
  {
    id: 'step-level-shifter',
    phase: '04. Logic Domains',
    title: 'Verify 5V HV / 3.3V LV Rails & UART Continuity',
    detail:
      'Connect MP1584EN 5V OUT+ to ESP32 VIN and Shifter HV; ESP32 3V3 to Shifter LV. Confirm White (Console TX) -> HV1/LV1 -> GPIO 16, GPIO 17 -> LV2/HV2 -> Motor RX, Green (Motor TX) -> HV3/LV3 -> GPIO 27, GPIO 26 -> LV4/HV4 -> Console RX.',
    passCriteria: 'HV = 5.0V, LV = 3.3V, shared GND < 0.5 Ω, and no shorts between TX/RX.',
  },
  {
    id: 'step-sniff',
    phase: '05. Protocol Capture',
    title: 'Flash SNIFFER_ONLY_MODE & Capture Raw UART Frames',
    detail:
      'Enable Sniffer-Only Mode in Firmware Studio, flash the ESP32, and log USB Serial at 115200 baud while pressing Start, Speed +/-, Incline +/-, and Stop on the physical console.',
    passCriteria: 'Console operates identically to stock with zero E1/E7 comms errors; raw frames decoded in Protocol Lab.',
  },
  {
    id: 'step-mitm-override',
    phase: '06. Active Arbitration',
    title: 'Validate Active BLE FTMS Control & Manual Console Preemption',
    detail:
      'Disable Sniffer-Only Mode, pair Zwift or this Workbench via Web Bluetooth (FTMS 0x1826), command 4.0 km/h over BLE, then physically press SPEED - or STOP on the XV9 console.',
    passCriteria: 'Physical console press overrides BLE within 1 UART frame (< 100 ms); safety key pull halts belt unconditionally.',
    safetyCritical: true,
  },
];
