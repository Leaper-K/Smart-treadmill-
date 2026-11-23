import React, { useMemo, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { FtmsTreadmillFlags } from '../types/treadmill';
import {
  FTMS_OPCODES,
  bytesToHex,
  calcCrc8Maxim,
  calcSum8Checksum,
  calcXorChecksum,
  encodeFtmsControlPoint,
  encodeFtmsTreadmillData,
  parseHexString,
  toHexByte,
} from '../lib/ftmsProtocol';

const SAMPLE_UART_FRAMES = [
  { label: 'Console Idle', hex: '5A 01 00 00 01 00 00 A5' },
  { label: 'Run 6.5 km/h · 4% Inc', hex: '5A 02 41 04 01 00 46 A5' },
  { label: 'Manual Button Override', hex: '5A 02 32 02 81 00 B3 A5' },
  { label: 'Safety Key Pulled', hex: '5A 0F 00 00 00 00 0F A5' },
  { label: 'MCB Echo 6.5 km/h', hex: '5B 12 41 04 28 00 7F A5' },
];

export const ProtocolLab: React.FC = () => {
  // Part A: BLE FTMS 0x2ACD Builder State
  const [flags, setFlags] = useState<FtmsTreadmillFlags>({
    moreData: false,
    averageSpeed: false,
    totalDistance: true,
    inclinationAndRamp: true,
    elevationGain: false,
    instantaneousPace: false,
    averagePace: false,
    expendedEnergy: false,
    heartRate: false,
    metabolicEquivalent: false,
    elapsedTime: true,
    remainingTime: false,
    forceOnBeltAndPower: false,
  });

  const [speedKmh, setSpeedKmh] = useState(8.5);
  const [inclinePct, setInclinePct] = useState(3.0);
  const [distanceM, setDistanceM] = useState(1420);
  const [elapsedSec, setElapsedSec] = useState(612);
  const [copiedHex, setCopiedHex] = useState(false);

  // Control point encoder state
  const [cpOpcode, setCpOpcode] = useState<number>(FTMS_OPCODES.SET_TARGET_SPEED);
  const [cpParam, setCpParam] = useState<number>(10.0);

  // Part B: XV9 UART Reverse-Engineering Frame Analyzer
  const [frameAHex, setFrameAHex] = useState(SAMPLE_UART_FRAMES[0].hex);
  const [frameBHex, setFrameBHex] = useState(SAMPLE_UART_FRAMES[1].hex);

  const encoded2ACD = useMemo(
    () =>
      encodeFtmsTreadmillData({
        flags,
        speedKmh,
        avgSpeedKmh: Math.max(0, speedKmh - 0.6),
        totalDistanceM: distanceM,
        inclinePct,
        rampAngleDeg: Math.atan(inclinePct / 100) * (180 / Math.PI),
        elevationGainM: Math.round(distanceM * (inclinePct / 100)),
        elapsedSec,
        kcal: Math.round((distanceM / 1000) * 62),
      }),
    [flags, speedKmh, inclinePct, distanceM, elapsedSec]
  );

  const encoded2AD9 = useMemo(() => encodeFtmsControlPoint(cpOpcode, cpParam), [cpOpcode, cpParam]);

  const bytesA = useMemo(() => parseHexString(frameAHex), [frameAHex]);
  const bytesB = useMemo(() => parseHexString(frameBHex), [frameBHex]);

  const checksumsA = useMemo(() => {
    if (bytesA.length < 3) return null;
    const payload = bytesA.slice(1, Math.max(1, bytesA.length - 2));
    const observed = bytesA[bytesA.length - 2];
    return {
      observed,
      xor: calcXorChecksum(payload),
      sum8: calcSum8Checksum(payload),
      crc8: calcCrc8Maxim(payload),
    };
  }, [bytesA]);

  const handleCopy2ACD = () => {
    navigator.clipboard.writeText(bytesToHex(encoded2ACD.bytes));
    setCopiedHex(true);
    window.setTimeout(() => setCopiedHex(false), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          BLE FTMS 0x1826 &amp; UART Protocol Analyzer
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Binary GATT characteristic encoder (0x2ACD / 0x2AD9) and Everlast XV9 serial byte-diff
          workbench
        </p>
      </div>

      {/* Section 1: BLE FTMS 0x2ACD Binary Builder & 0x2AD9 OpCodes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Treadmill Data Characteristic (0x2ACD) Encoder
              </h2>
              <p className="text-xs text-slate-500">
                Little-endian Bluetooth SIG FTMS binary payload layout
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopy2ACD}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              {copiedHex ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedHex ? 'Copied' : 'Copy Hex'}
            </button>
          </div>

          {/* Interactive Parameters */}
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <label className="block text-xs">
              <span className="text-slate-500">Speed (km/h)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={22}
                value={speedKmh}
                onChange={(e) => setSpeedKmh(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-500">Incline (%)</span>
              <input
                type="number"
                step={0.5}
                min={-5}
                max={20}
                value={inclinePct}
                onChange={(e) => setInclinePct(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-500">Distance (m)</span>
              <input
                type="number"
                step={10}
                min={0}
                value={distanceM}
                onChange={(e) => setDistanceM(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-500">Elapsed (s)</span>
              <input
                type="number"
                step={1}
                min={0}
                value={elapsedSec}
                onChange={(e) => setElapsedSec(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
          </div>

          {/* FTMS Flag Checkboxes */}
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-xs">
            {(
              [
                ['averageSpeed', 'Bit 1: Avg Speed'],
                ['totalDistance', 'Bit 2: Total Distance'],
                ['inclinationAndRamp', 'Bit 3: Inclination & Ramp'],
                ['elevationGain', 'Bit 4: Elevation Gain'],
                ['expendedEnergy', 'Bit 7: Expended Energy'],
                ['elapsedTime', 'Bit 10: Elapsed Time'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={flags[key]}
                  onChange={(e) => setFlags((prev) => ({ ...prev, [key]: e.target.checked }))}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          {/* Raw Hex Output Strip */}
          <div className="mt-4 rounded-md border border-slate-200 bg-slate-900 p-3 font-mono text-xs text-slate-100">
            <div className="text-[10px] text-slate-400">
              Raw 0x2ACD Notification ({encoded2ACD.bytes.length} bytes)
            </div>
            <div className="mt-1 break-all tracking-wider text-blue-300">
              {bytesToHex(encoded2ACD.bytes)}
            </div>
          </div>

          {/* Field Byte-Offset Breakdown Table */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-y border-slate-200">
                <tr>
                  <th className="px-3 py-2 font-medium">Offset</th>
                  <th className="px-3 py-2 font-medium">Field</th>
                  <th className="px-3 py-2 font-medium">Hex (LE)</th>
                  <th className="px-3 py-2 font-medium">Decoded Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {encoded2ACD.fields.map((fld) => (
                  <tr key={`${fld.offset}-${fld.label}`}>
                    <td className="px-3 py-1.5 text-slate-500">
                      [{fld.offset}..{fld.offset + fld.length - 1}]
                    </td>
                    <td className="px-3 py-1.5 font-sans font-medium text-slate-800">
                      {fld.label}
                    </td>
                    <td className="px-3 py-1.5 text-blue-700">{fld.rawHex}</td>
                    <td className="px-3 py-1.5 text-slate-700">{fld.valueText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: FTMS Control Point (0x2AD9) Encoder & Service Reference */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                FTMS Control Point (0x2AD9) Encoder
              </h2>
              <p className="text-xs text-slate-500">
                Generate standard GATT writes &amp; verify 0x80 indication codes
              </p>
            </div>

            <div className="mt-4 space-y-3">
              <label className="block text-xs">
                <span className="font-medium text-slate-700">Control OpCode</span>
                <select
                  value={cpOpcode}
                  onChange={(e) => setCpOpcode(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value={FTMS_OPCODES.REQUEST_CONTROL}>0x00 — Request Control</option>
                  <option value={FTMS_OPCODES.RESET}>0x01 — Reset</option>
                  <option value={FTMS_OPCODES.SET_TARGET_SPEED}>
                    0x02 — Set Target Speed (uint16 0.01 km/h)
                  </option>
                  <option value={FTMS_OPCODES.SET_TARGET_INCLINATION}>
                    0x03 — Set Target Inclination (sint16 0.1%)
                  </option>
                  <option value={FTMS_OPCODES.START_OR_RESUME}>0x07 — Start or Resume</option>
                  <option value={FTMS_OPCODES.STOP_OR_PAUSE}>0x08 — Stop or Pause</option>
                </select>
              </label>

              {(cpOpcode === FTMS_OPCODES.SET_TARGET_SPEED ||
                cpOpcode === FTMS_OPCODES.SET_TARGET_INCLINATION) && (
                <label className="block text-xs">
                  <span className="font-medium text-slate-700">
                    {cpOpcode === FTMS_OPCODES.SET_TARGET_SPEED
                      ? 'Target Speed (km/h)'
                      : 'Target Inclination (%)'}
                  </span>
                  <input
                    type="number"
                    step={0.1}
                    value={cpParam}
                    onChange={(e) => setCpParam(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
              )}

              <div className="rounded-md border border-slate-200 bg-slate-900 p-3 font-mono text-xs text-slate-100">
                <div className="text-[10px] text-slate-400">GATT Write Payload (0x2AD9)</div>
                <div className="mt-1 text-blue-300">{bytesToHex(encoded2AD9.bytes)}</div>
                <div className="mt-2 border-t border-slate-700 pt-2 text-[11px] text-slate-300">
                  Expected Success Indication: 80 {toHexByte(cpOpcode)} 01
                </div>
              </div>
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <h3 className="text-xs font-semibold text-slate-900">
                Advertised FTMS Service UUID Map
              </h3>
              <dl className="mt-2.5 divide-y divide-slate-100 text-xs">
                {[
                  ['0x1826', 'Fitness Machine Service (Primary)'],
                  ['0x2ACC', 'Fitness Machine Feature (Read)'],
                  ['0x2ACD', 'Treadmill Data (Notify, 2–5 Hz)'],
                  ['0x2AD4', 'Supported Speed Range (Read)'],
                  ['0x2AD5', 'Supported Inclination Range (Read)'],
                  ['0x2AD9', 'FTMS Control Point (Write + Indicate)'],
                  ['0x2ADA', 'Fitness Machine Status (Notify)'],
                ].map(([uuid, desc]) => (
                  <div key={uuid} className="flex items-center justify-between py-1.5">
                    <dt className="font-mono font-semibold text-blue-700">{uuid}</dt>
                    <dd className="text-slate-600">{desc}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>
      </div>

      {/* Section 2: Everlast XV9 UART Frame Analyzer & Byte Diff Workbench */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              SW-3010-REV1.0 UART Sniffing &amp; Byte-Diff Analyzer
            </h2>
            <p className="text-xs text-slate-500">
              Paste raw hex frames from SNIFFER_ONLY_MODE to pinpoint speed, incline, and checksum
              bytes
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_UART_FRAMES.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => setFrameBHex(sample.hex)}
                className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors"
              >
                Load: {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Baseline Frame A (e.g. Console Idle)</span>
            <input
              type="text"
              value={frameAHex}
              onChange={(e) => setFrameAHex(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">
              Comparison Frame B (e.g. After Speed/Incline Press)
            </span>
            <input
              type="text"
              value={frameBHex}
              onChange={(e) => setFrameBHex(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
        </div>

        {/* Byte-by-Byte Visual Comparison Strip */}
        <div className="mt-4 overflow-x-auto">
          <div className="inline-flex min-w-full gap-2">
            {Array.from({ length: Math.max(bytesA.length, bytesB.length) }).map((_, idx) => {
              const a = bytesA[idx];
              const b = bytesB[idx];
              const changed = a !== b;
              return (
                <div
                  key={idx}
                  className={`min-w-[74px] flex-1 rounded-md border p-2 text-center font-mono text-xs ${
                    changed
                      ? 'border-amber-300 bg-amber-50/70'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] text-slate-500">Byte {idx}</div>
                  <div className="mt-1 text-slate-700">
                    A: {a !== undefined ? toHexByte(a) : '--'}
                  </div>
                  <div className={`font-semibold ${changed ? 'text-amber-800' : 'text-slate-900'}`}>
                    B: {b !== undefined ? toHexByte(b) : '--'}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {b !== undefined ? `dec ${b}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Automated Checksum Verification for Frame A */}
        {checksumsA && (
          <div className="mt-4 flex flex-wrap items-center gap-6 border-t border-slate-100 pt-3 font-mono text-xs">
            <span className="font-sans font-medium text-slate-700">
              Frame A Penultimate Byte (0x{toHexByte(checksumsA.observed)}):
            </span>
            <span
              className={
                checksumsA.xor === checksumsA.observed
                  ? 'font-semibold text-emerald-700'
                  : 'text-slate-500'
              }
            >
              XOR8 = 0x{toHexByte(checksumsA.xor)}{' '}
              {checksumsA.xor === checksumsA.observed ? '(MATCH)' : ''}
            </span>
            <span
              className={
                checksumsA.sum8 === checksumsA.observed
                  ? 'font-semibold text-emerald-700'
                  : 'text-slate-500'
              }
            >
              SUM8 = 0x{toHexByte(checksumsA.sum8)}{' '}
              {checksumsA.sum8 === checksumsA.observed ? '(MATCH)' : ''}
            </span>
            <span
              className={
                checksumsA.crc8 === checksumsA.observed
                  ? 'font-semibold text-emerald-700'
                  : 'text-slate-500'
              }
            >
              CRC8-MAXIM = 0x{toHexByte(checksumsA.crc8)}{' '}
              {checksumsA.crc8 === checksumsA.observed ? '(MATCH)' : ''}
            </span>
          </div>
        )}
      </section>
    </div>
  );
};
