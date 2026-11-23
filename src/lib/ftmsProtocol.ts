import { FtmsTreadmillFlags } from '../types/treadmill';

// Standard Bluetooth SIG Fitness Machine Service (FTMS) UUIDs
export const FTMS_SERVICE_UUID = 0x1826;
export const FTMS_FEATURE_UUID = 0x2acc;
export const FTMS_TREADMILL_DATA_UUID = 0x2acd;
export const FTMS_SPEED_RANGE_UUID = 0x2ad4;
export const FTMS_INCLINE_RANGE_UUID = 0x2ad5;
export const FTMS_CONTROL_POINT_UUID = 0x2ad9;
export const FTMS_STATUS_UUID = 0x2ada;

export const FTMS_OPCODES = {
  REQUEST_CONTROL: 0x00,
  RESET: 0x01,
  SET_TARGET_SPEED: 0x02,
  SET_TARGET_INCLINATION: 0x03,
  START_OR_RESUME: 0x07,
  STOP_OR_PAUSE: 0x08,
  RESPONSE_CODE: 0x80,
} as const;

export const FTMS_RESULT_CODES: Record<number, string> = {
  0x01: 'Success',
  0x02: 'OpCode Not Supported',
  0x03: 'Invalid Parameter',
  0x04: 'Operation Failed',
  0x05: 'Control Not Permitted',
};

export function toHexByte(val: number): string {
  return (val & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

export function bytesToHex(bytes: number[] | Uint8Array): string {
  return Array.from(bytes).map(toHexByte).join(' ');
}

export function parseHexString(input: string): number[] {
  const cleaned = input.replace(/0x/gi, '').replace(/[^0-9a-fA-F]/g, ' ').trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => parseInt(token.slice(0, 2), 16))
    .filter((n) => !Number.isNaN(n));
}

export function calcXorChecksum(bytes: number[]): number {
  return bytes.reduce((acc, b) => acc ^ (b & 0xff), 0);
}

export function calcSum8Checksum(bytes: number[]): number {
  return bytes.reduce((acc, b) => (acc + (b & 0xff)) & 0xff, 0);
}

export function calcCrc8Maxim(bytes: number[]): number {
  let crc = 0x00;
  for (const byte of bytes) {
    let extract = byte & 0xff;
    for (let i = 0; i < 8; i++) {
      const sum = (crc ^ extract) & 0x01;
      crc >>= 1;
      if (sum) crc ^= 0x8c;
      extract >>= 1;
    }
  }
  return crc & 0xff;
}

/**
 * Encodes an Everlast XV9 (SW-3010-REV1.0) UART command frame.
 * Standard 8-byte treadmill serial frame model (header 0x5A, cmd, speed*10, incline, status, reserved, XOR, footer 0xA5).
 * Byte offsets are configurable in xv9_protocol.h once exact console traffic is sniffed.
 */
export function buildXv9ConsoleFrame(params: {
  running: boolean;
  speedKmh: number;
  inclinePct: number;
  safetyEngaged: boolean;
  isManualButton?: boolean;
}): number[] {
  const header = 0x5a;
  const cmd = !params.safetyEngaged ? 0x0f : params.running ? 0x02 : 0x01;
  const speedDeci = params.safetyEngaged && params.running ? Math.round(params.speedKmh * 10) : 0;
  const inclineInt = params.safetyEngaged ? Math.round(params.inclinePct) : 0;
  const flags = (params.safetyEngaged ? 0x01 : 0x00) | (params.isManualButton ? 0x80 : 0x00);
  const body = [header, cmd, speedDeci & 0xff, inclineInt & 0xff, flags, 0x00];
  const xor = calcXorChecksum(body.slice(1));
  return [...body, xor, 0xa5];
}

export function buildXv9MotorTelemetryFrame(params: {
  running: boolean;
  actualSpeedKmh: number;
  actualInclinePct: number;
  safetyEngaged: boolean;
}): number[] {
  const header = 0x5b;
  const state = !params.safetyEngaged ? 0xe0 : params.running ? 0x12 : 0x10;
  const speedDeci = params.safetyEngaged && params.running ? Math.round(params.actualSpeedKmh * 10) : 0;
  const inclineInt = Math.round(params.actualInclinePct);
  const motorCurrentDeciA = params.running && params.safetyEngaged
    ? Math.min(95, Math.round(14 + params.actualSpeedKmh * 3.1 + params.actualInclinePct * 1.4))
    : 0;
  const body = [header, state, speedDeci & 0xff, inclineInt & 0xff, motorCurrentDeciA & 0xff, 0x00];
  const xor = calcXorChecksum(body.slice(1));
  return [...body, xor, 0xa5];
}

export interface DecodedFtmsField {
  label: string;
  offset: number;
  length: number;
  rawHex: string;
  valueText: string;
}

/**
 * Encodes a Bluetooth SIG compliant FTMS Treadmill Data (0x2ACD) characteristic payload.
 */
export function encodeFtmsTreadmillData(params: {
  flags: FtmsTreadmillFlags;
  speedKmh: number;
  avgSpeedKmh: number;
  totalDistanceM: number;
  inclinePct: number;
  rampAngleDeg: number;
  elevationGainM: number;
  elapsedSec: number;
  kcal: number;
}): { bytes: number[]; fields: DecodedFtmsField[] } {
  const { flags } = params;
  // Note: Per FTMS spec 4.9.1.1, Bit 0 ("More Data") is 0 when Instantaneous Speed IS present.
  let flagWord = 0;
  if (flags.moreData) flagWord |= 1 << 0;
  if (flags.averageSpeed) flagWord |= 1 << 1;
  if (flags.totalDistance) flagWord |= 1 << 2;
  if (flags.inclinationAndRamp) flagWord |= 1 << 3;
  if (flags.elevationGain) flagWord |= 1 << 4;
  if (flags.instantaneousPace) flagWord |= 1 << 5;
  if (flags.averagePace) flagWord |= 1 << 6;
  if (flags.expendedEnergy) flagWord |= 1 << 7;
  if (flags.heartRate) flagWord |= 1 << 8;
  if (flags.metabolicEquivalent) flagWord |= 1 << 9;
  if (flags.elapsedTime) flagWord |= 1 << 10;
  if (flags.remainingTime) flagWord |= 1 << 11;
  if (flags.forceOnBeltAndPower) flagWord |= 1 << 12;

  const bytes: number[] = [];
  const fields: DecodedFtmsField[] = [];

  const pushUint16 = (val: number, label: string, valueText: string) => {
    const clamped = Math.max(0, Math.min(65535, Math.round(val)));
    const lo = clamped & 0xff;
    const hi = (clamped >> 8) & 0xff;
    const offset = bytes.length;
    bytes.push(lo, hi);
    fields.push({ label, offset, length: 2, rawHex: bytesToHex([lo, hi]), valueText });
  };

  const pushSint16 = (val: number, label: string, valueText: string) => {
    const clamped = Math.max(-32768, Math.min(32767, Math.round(val)));
    const unsigned = clamped < 0 ? 0x10000 + clamped : clamped;
    const lo = unsigned & 0xff;
    const hi = (unsigned >> 8) & 0xff;
    const offset = bytes.length;
    bytes.push(lo, hi);
    fields.push({ label, offset, length: 2, rawHex: bytesToHex([lo, hi]), valueText });
  };

  const pushUint24 = (val: number, label: string, valueText: string) => {
    const clamped = Math.max(0, Math.min(16777215, Math.round(val)));
    const b0 = clamped & 0xff;
    const b1 = (clamped >> 8) & 0xff;
    const b2 = (clamped >> 16) & 0xff;
    const offset = bytes.length;
    bytes.push(b0, b1, b2);
    fields.push({ label, offset, length: 3, rawHex: bytesToHex([b0, b1, b2]), valueText });
  };

  pushUint16(flagWord, 'Flags (16-bit LE)', `0x${flagWord.toString(16).toUpperCase().padStart(4, '0')}`);

  // Bit 0 == 0 means Instantaneous Speed is included (uint16, resolution 0.01 km/h)
  if (!flags.moreData) {
    pushUint16(
      params.speedKmh * 100,
      'Instantaneous Speed',
      `${params.speedKmh.toFixed(2)} km/h (raw ${Math.round(params.speedKmh * 100)})`
    );
  }

  if (flags.averageSpeed) {
    pushUint16(
      params.avgSpeedKmh * 100,
      'Average Speed',
      `${params.avgSpeedKmh.toFixed(2)} km/h`
    );
  }

  if (flags.totalDistance) {
    pushUint24(
      params.totalDistanceM,
      'Total Distance',
      `${Math.round(params.totalDistanceM)} m`
    );
  }

  if (flags.inclinationAndRamp) {
    pushSint16(
      params.inclinePct * 10,
      'Inclination',
      `${params.inclinePct.toFixed(1)} % (0.1% res)`
    );
    pushSint16(
      params.rampAngleDeg * 10,
      'Ramp Angle Setting',
      `${params.rampAngleDeg.toFixed(1)} deg`
    );
  }

  if (flags.elevationGain) {
    pushUint16(
      params.elevationGainM * 10,
      'Positive Elevation Gain',
      `${params.elevationGainM.toFixed(1)} m`
    );
    pushUint16(0, 'Negative Elevation Gain', '0.0 m');
  }

  if (flags.expendedEnergy) {
    pushUint16(params.kcal, 'Total Energy', `${Math.round(params.kcal)} kcal`);
    pushUint16(Math.round(params.speedKmh * 68), 'Energy Per Hour', `${Math.round(params.speedKmh * 68)} kcal/h`);
    const perMin = Math.min(255, Math.round((params.speedKmh * 68) / 60));
    const offset = bytes.length;
    bytes.push(perMin);
    fields.push({
      label: 'Energy Per Minute',
      offset,
      length: 1,
      rawHex: toHexByte(perMin),
      valueText: `${perMin} kcal/min`,
    });
  }

  if (flags.elapsedTime) {
    pushUint16(params.elapsedSec, 'Elapsed Time', `${Math.round(params.elapsedSec)} s`);
  }

  return { bytes, fields };
}

export function encodeFtmsControlPoint(
  opcode: number,
  paramValue?: number
): { bytes: number[]; label: string } {
  switch (opcode) {
    case FTMS_OPCODES.REQUEST_CONTROL:
      return { bytes: [0x00], label: 'Request Control (0x00)' };
    case FTMS_OPCODES.RESET:
      return { bytes: [0x01], label: 'Reset (0x01)' };
    case FTMS_OPCODES.SET_TARGET_SPEED: {
      const raw = Math.max(0, Math.min(65535, Math.round((paramValue ?? 0) * 100)));
      return {
        bytes: [0x02, raw & 0xff, (raw >> 8) & 0xff],
        label: `Set Target Speed ${(paramValue ?? 0).toFixed(1)} km/h`,
      };
    }
    case FTMS_OPCODES.SET_TARGET_INCLINATION: {
      const raw = Math.max(-32768, Math.min(32767, Math.round((paramValue ?? 0) * 10)));
      const unsigned = raw < 0 ? 0x10000 + raw : raw;
      return {
        bytes: [0x03, unsigned & 0xff, (unsigned >> 8) & 0xff],
        label: `Set Target Inclination ${(paramValue ?? 0).toFixed(1)}%`,
      };
    }
    case FTMS_OPCODES.START_OR_RESUME:
      return { bytes: [0x07], label: 'Start / Resume (0x07)' };
    case FTMS_OPCODES.STOP_OR_PAUSE:
      return { bytes: [0x08, 0x01], label: 'Stop Belt (0x08 0x01)' };
    default:
      return { bytes: [opcode & 0xff], label: `OpCode 0x${toHexByte(opcode)}` };
  }
}

export function decodeFtmsTreadmillNotification(dataView: DataView): {
  speedKmh: number;
  inclinePct: number | null;
  rawHex: string;
} {
  const bytes: number[] = [];
  for (let i = 0; i < dataView.byteLength; i++) {
    bytes.push(dataView.getUint8(i));
  }
  if (dataView.byteLength < 2) {
    return { speedKmh: 0, inclinePct: null, rawHex: bytesToHex(bytes) };
  }
  const flags = dataView.getUint16(0, true);
  let offset = 2;
  let speedKmh = 0;
  let inclinePct: number | null = null;

  if ((flags & (1 << 0)) === 0 && offset + 2 <= dataView.byteLength) {
    speedKmh = dataView.getUint16(offset, true) / 100;
    offset += 2;
  }
  if ((flags & (1 << 1)) !== 0) offset += 2; // Avg Speed
  if ((flags & (1 << 2)) !== 0) offset += 3; // Total Distance
  if ((flags & (1 << 3)) !== 0 && offset + 4 <= dataView.byteLength) {
    inclinePct = dataView.getInt16(offset, true) / 10;
    offset += 4;
  }

  return { speedKmh, inclinePct, rawHex: bytesToHex(bytes) };
}
