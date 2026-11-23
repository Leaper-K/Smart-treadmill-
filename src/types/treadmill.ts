export type NavSection = 'simulator' | 'wiring' | 'protocol' | 'firmware' | 'guide';

export type ControlAuthority = 'CONSOLE' | 'BLE_FTMS' | 'MANUAL_OVERRIDE' | 'SAFETY_HALT';

export type BridgeMode = 'ACTIVE_MITM' | 'TRANSPARENT_SNIFF';

export type FrameDirection =
  | 'CONSOLE_TO_ESP'
  | 'ESP_TO_MOTOR'
  | 'MOTOR_TO_ESP'
  | 'ESP_TO_CONSOLE'
  | 'BLE_RX_2AD9'
  | 'BLE_TX_2ACD';

export interface TelemetryPoint {
  timestamp: number;
  elapsedSec: number;
  speedKmh: number;
  inclinePct: number;
  authority: ControlAuthority;
  safetyEngaged: boolean;
}

export interface CapturedFrame {
  id: string;
  timestamp: string;
  direction: FrameDirection;
  channel: 'UART1' | 'UART2' | 'BLE';
  rawHex: string;
  bytes: number[];
  checksumValid: boolean;
  summary: string;
  overridden?: boolean;
}

export interface FtmsTreadmillFlags {
  moreData: boolean; // Bit 0: 0 = Instantaneous Speed present (FTMS spec inverted bit!)
  averageSpeed: boolean; // Bit 1
  totalDistance: boolean; // Bit 2
  inclinationAndRamp: boolean; // Bit 3
  elevationGain: boolean; // Bit 4
  instantaneousPace: boolean; // Bit 5
  averagePace: boolean; // Bit 6
  expendedEnergy: boolean; // Bit 7
  heartRate: boolean; // Bit 8
  metabolicEquivalent: boolean; // Bit 9
  elapsedTime: boolean; // Bit 10
  remainingTime: boolean; // Bit 11
  forceOnBeltAndPower: boolean; // Bit 12
}

export interface FirmwareConfig {
  deviceName: string;
  consoleRxPin: number;
  consoleTxPin: number;
  motorRxPin: number;
  motorTxPin: number;
  uartBaud: number;
  minSpeedKmh: number;
  maxSpeedKmh: number;
  speedStepKmh: number;
  minInclinePct: number;
  maxInclinePct: number;
  inclineStepPct: number;
  overrideHoldMode: 'COOLDOWN_MS' | 'UNTIL_BLE_START';
  overrideCooldownMs: number;
  snifferOnlyMode: boolean;
  frameHeaderHex: string;
  checksumType: 'XOR' | 'SUM8';
  ftmsNotifyIntervalMs: number;
}

export interface HardwareNet {
  id: string;
  name: string;
  wireColor: string;
  wireHex: string;
  source: string;
  levelShifter: string;
  esp32Pin: string;
  destination: string;
  voltageDomain: string;
  direction: string;
  notes: string;
  testPoint: string;
  criticalWarning?: string;
}

export interface BleLiveState {
  status: 'disconnected' | 'connecting' | 'connected' | 'unsupported' | 'error';
  deviceName: string | null;
  errorMessage: string | null;
  lastSpeedKmh: number | null;
  lastInclinePct: number | null;
  lastRawHex: string | null;
  controlGranted: boolean;
}
