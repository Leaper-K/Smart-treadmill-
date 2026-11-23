import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, FileCode2, ShieldCheck } from 'lucide-react';
import { FirmwareConfig } from '../types/treadmill';
import {
  CydScopeConfig,
  generateCydScopeMainCpp,
  generateCydScopePlatformioIni,
  generateMainCpp,
  generatePlatformioIni,
  generateProtocolHeader,
} from '../lib/firmwareGenerator';

type FirmwareMode = 'MITM_BRIDGE' | 'CYD_SCOPE';
type MitmFileKey = 'main.cpp' | 'xv9_protocol.h' | 'platformio.ini';
type CydFileKey = 'cyd_scope_main.cpp' | 'platformio.ini';

export const FirmwareStudio: React.FC = () => {
  const [mode, setMode] = useState<FirmwareMode>('MITM_BRIDGE');

  const [config, setConfig] = useState<FirmwareConfig>({
    deviceName: 'Everlast XV9 FTMS',
    consoleRxPin: 16,
    consoleTxPin: 17,
    motorRxPin: 27,
    motorTxPin: 26,
    uartBaud: 9600,
    minSpeedKmh: 0.8,
    maxSpeedKmh: 18.0,
    speedStepKmh: 0.1,
    minInclinePct: 0.0,
    maxInclinePct: 15.0,
    inclineStepPct: 1.0,
    overrideHoldMode: 'UNTIL_BLE_START',
    overrideCooldownMs: 5000,
    snifferOnlyMode: false,
    frameHeaderHex: '0x5A',
    checksumType: 'XOR',
    ftmsNotifyIntervalMs: 500,
  });

  const [cydConfig, setCydConfig] = useState<CydScopeConfig>({
    probeGpio: 35,
    rTopKohm: 10,
    rBottomKohm: 10,
    triggerVolts: 2.5,
    sampleWindowUs: 10000,
  });

  const [measuredPulseUs, setMeasuredPulseUs] = useState<number>(104);
  const [activeMitmFile, setActiveMitmFile] = useState<MitmFileKey>('main.cpp');
  const [activeCydFile, setActiveCydFile] = useState<CydFileKey>('cyd_scope_main.cpp');
  const [copied, setCopied] = useState(false);

  const mitmFiles = useMemo(
    () => ({
      'main.cpp': generateMainCpp(config),
      'xv9_protocol.h': generateProtocolHeader(config),
      'platformio.ini': generatePlatformioIni(),
    }),
    [config]
  );

  const cydFiles = useMemo(
    () => ({
      'cyd_scope_main.cpp': generateCydScopeMainCpp(cydConfig),
      'platformio.ini': generateCydScopePlatformioIni(),
    }),
    [cydConfig]
  );

  const activeFileName = mode === 'MITM_BRIDGE' ? activeMitmFile : activeCydFile;
  const activeSource =
    mode === 'MITM_BRIDGE' ? mitmFiles[activeMitmFile] : cydFiles[activeCydFile];

  const dividerRatio = (cydConfig.rTopKohm + cydConfig.rBottomKohm) / cydConfig.rBottomKohm;
  const maxSafeInputV = 3.3 * dividerRatio;
  const voltageAtAdcFor5V = 5.0 / dividerRatio;

  const estimatedBaud = useMemo(() => {
    if (measuredPulseUs <= 0) return { raw: 0, nearest: 'Invalid' };
    const raw = Math.round(1_000_000 / measuredPulseUs);
    const standards = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
    let nearest = standards[0];
    let minDiff = Math.abs(raw - standards[0]);
    for (const s of standards) {
      const diff = Math.abs(raw - s);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = s;
      }
    }
    const errPct = ((Math.abs(raw - nearest) / nearest) * 100).toFixed(1);
    return { raw, nearest: `${nearest} baud (${errPct}% delta)` };
  }, [measuredPulseUs]);

  const handleCopy = () => {
    navigator.clipboard.writeText(activeSource);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadFile = () => {
    const blob = new Blob([activeSource], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {mode === 'MITM_BRIDGE'
              ? 'ESP32-WROOM-32 Firmware Generator'
              : 'ESP32 CYD Bench Oscilloscope Firmware'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {mode === 'MITM_BRIDGE'
              ? 'PlatformIO & Arduino C++ · NimBLE FTMS 0x1826 · HardwareSerial 1 (GPIO 16/17) & HardwareSerial 2 (GPIO 27/26)'
              : 'ESP32-2432S028R (Cheap Yellow Display) · GPIO 35 ADC Probe · Peak Voltage & UART Auto-Baud Detector'}
          </p>
        </div>

        {/* Interactive Firmware Target Switcher */}
        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('MITM_BRIDGE')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'MITM_BRIDGE'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ESP32 MitM Bridge
          </button>
          <button
            type="button"
            onClick={() => setMode('CYD_SCOPE')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'CYD_SCOPE'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            CYD Oscilloscope Probe
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Parameter Configuration Column */}
        {mode === 'MITM_BRIDGE' ? (
          <aside className="space-y-4 lg:col-span-4">
            <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
                Hardware &amp; UART Parameters
              </h2>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">BLE Advertised Name</span>
                <input
                  type="text"
                  value={config.deviceName}
                  onChange={(e) => setConfig((c) => ({ ...c, deviceName: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="text-slate-600">UART1 RX (Console)</span>
                  <input
                    type="number"
                    value={config.consoleRxPin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, consoleRxPin: Number(e.target.value) || 16 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">UART1 TX (Motor RX)</span>
                  <input
                    type="number"
                    value={config.consoleTxPin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, consoleTxPin: Number(e.target.value) || 17 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">UART2 RX (Motor TX)</span>
                  <input
                    type="number"
                    value={config.motorRxPin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, motorRxPin: Number(e.target.value) || 27 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">UART2 TX (Console RX)</span>
                  <input
                    type="number"
                    value={config.motorTxPin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, motorTxPin: Number(e.target.value) || 26 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="text-slate-600">UART Baud Rate</span>
                  <select
                    value={config.uartBaud}
                    onChange={(e) => setConfig((c) => ({ ...c, uartBaud: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value={1200}>1200</option>
                    <option value={4800}>4800</option>
                    <option value={9600}>9600</option>
                    <option value={19200}>19200</option>
                    <option value={38400}>38400</option>
                    <option value={115200}>115200</option>
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">Checksum Mode</span>
                  <select
                    value={config.checksumType}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        checksumType: e.target.value as 'XOR' | 'SUM8',
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="XOR">XOR8</option>
                    <option value="SUM8">SUM8</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
                Kinematics &amp; Safety Arbitration
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="text-slate-600">Min Speed (km/h)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={config.minSpeedKmh}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, minSpeedKmh: Number(e.target.value) || 0.8 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">Max Speed (km/h)</span>
                  <input
                    type="number"
                    step={0.5}
                    value={config.maxSpeedKmh}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, maxSpeedKmh: Number(e.target.value) || 18 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">Max Incline (%)</span>
                  <input
                    type="number"
                    step={1}
                    value={config.maxInclinePct}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, maxInclinePct: Number(e.target.value) || 15 }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">FTMS Notify (ms)</span>
                  <input
                    type="number"
                    step={100}
                    min={200}
                    max={2000}
                    value={config.ftmsNotifyIntervalMs}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        ftmsNotifyIntervalMs: Number(e.target.value) || 500,
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
              </div>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">Manual Console Override Policy</span>
                <select
                  value={config.overrideHoldMode}
                  onChange={(e) =>
                    setConfig((c) => ({
                      ...c,
                      overrideHoldMode: e.target.value as 'COOLDOWN_MS' | 'UNTIL_BLE_START',
                    }))
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="UNTIL_BLE_START">
                    Latch override until fresh BLE Start (0x07)
                  </option>
                  <option value="COOLDOWN_MS">Hold override for cooldown window (ms)</option>
                </select>
              </label>

              {config.overrideHoldMode === 'COOLDOWN_MS' && (
                <label className="block text-xs">
                  <span className="text-slate-600">Cooldown Window (ms)</span>
                  <input
                    type="number"
                    step={500}
                    min={1000}
                    value={config.overrideCooldownMs}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        overrideCooldownMs: Number(e.target.value) || 5000,
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
              )}

              <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.snifferOnlyMode}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, snifferOnlyMode: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong className="block text-slate-900">Enable SNIFFER_ONLY_MODE</strong>
                  <span className="text-slate-600">
                    Zero-latency transparent UART pass-through with USB Serial hex logging for
                    initial SW-3010 protocol discovery.
                  </span>
                </span>
              </label>

              <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                  Safety Key Interlock Enforced
                </div>
                <p className="mt-1 text-emerald-800">
                  Generated firmware never drives or overrides the safety key circuit; BLE motion
                  opcodes are unconditionally rejected whenever hardware feedback indicates key open.
                </p>
              </div>
            </section>
          </aside>
        ) : (
          <aside className="space-y-4 lg:col-span-4">
            <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
                CYD Voltage Divider &amp; Probe Setup
              </h2>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="block text-xs">
                  <span className="text-slate-600">CYD ADC Pin</span>
                  <select
                    value={cydConfig.probeGpio}
                    onChange={(e) =>
                      setCydConfig((c) => ({ ...c, probeGpio: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900"
                  >
                    <option value={35}>GPIO 35</option>
                    <option value={34}>GPIO 34</option>
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">R1 Top (kΩ)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cydConfig.rTopKohm}
                    onChange={(e) =>
                      setCydConfig((c) => ({ ...c, rTopKohm: Math.max(1, Number(e.target.value) || 10) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">R2 Gnd (kΩ)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cydConfig.rBottomKohm}
                    onChange={(e) =>
                      setCydConfig((c) => ({
                        ...c,
                        rBottomKohm: Math.max(1, Number(e.target.value) || 10),
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Scale Multiplier</span>
                  <strong className="text-slate-900">{dividerRatio.toFixed(2)}x</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">5.0V Signal at GPIO {cydConfig.probeGpio}</span>
                  <strong
                    className={
                      voltageAtAdcFor5V <= 3.1 ? 'text-emerald-700' : 'text-red-700'
                    }
                  >
                    {voltageAtAdcFor5V.toFixed(2)} V
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Max Safe Probe Input</span>
                  <strong className="text-blue-700">{maxSafeInputV.toFixed(1)} V</strong>
                </div>
              </div>

              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <div className="flex items-center gap-1.5 font-semibold text-red-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Floating Ground &amp; 12V Warning
                </div>
                <p className="mt-1 leading-relaxed">
                  Power the CYD from a <strong>USB battery bank</strong> (not a grounded PC) when
                  probing the treadmill, and never touch the <strong>12V Red wire</strong> with a
                  2:1 divider. Probe only White/Green relative to Black GND.
                </p>
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
                Pulse-Width to UART Baud Lookup
              </h2>
              <p className="text-xs text-slate-600">
                Enter the shortest bit pulse (`MinBit`) displayed on the CYD screen to identify the
                SW-3010 baud rate:
              </p>

              <label className="block text-xs">
                <span className="text-slate-600">Measured Shortest Pulse (µs)</span>
                <input
                  type="number"
                  min={8}
                  max={2000}
                  value={measuredPulseUs}
                  onChange={(e) => setMeasuredPulseUs(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                />
              </label>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Calculated Rate</span>
                  <span className="text-slate-900">{estimatedBaud.raw} bps</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Nearest Standard</span>
                  <strong className="text-blue-700">{estimatedBaud.nearest}</strong>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  ['833 µs (1200)', 833],
                  ['208 µs (4800)', 208],
                  ['104 µs (9600)', 104],
                  ['52 µs (19200)', 52],
                ].map(([label, us]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setMeasuredPulseUs(Number(us))}
                    className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-50"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
          </aside>
        )}

        {/* Right Code Viewer Panel */}
        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-8 flex flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="flex items-center gap-1">
              {mode === 'MITM_BRIDGE'
                ? (['main.cpp', 'xv9_protocol.h', 'platformio.ini'] as const).map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setActiveMitmFile(name)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeMitmFile === name
                          ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-slate-400" />
                      {name}
                    </button>
                  ))
                : (['cyd_scope_main.cpp', 'platformio.ini'] as const).map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setActiveCydFile(name)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeCydFile === name
                          ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-slate-400" />
                      {name}
                    </button>
                  ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadFile}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download {activeFileName}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto bg-slate-950 p-4 text-slate-100 max-h-[680px]">
            <pre className="font-mono text-xs leading-relaxed">
              <code>{activeSource}</code>
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
};

