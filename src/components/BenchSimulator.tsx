import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Download,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  BridgeMode,
  CapturedFrame,
  ControlAuthority,
  FrameDirection,
  TelemetryPoint,
} from '../types/treadmill';
import {
  FTMS_OPCODES,
  FTMS_RESULT_CODES,
  buildXv9ConsoleFrame,
  buildXv9MotorTelemetryFrame,
  bytesToHex,
  encodeFtmsControlPoint,
  encodeFtmsTreadmillData,
  toHexByte,
} from '../lib/ftmsProtocol';

interface BenchSimulatorProps {
  onSendLiveBleCommand?: (bytes: number[]) => Promise<boolean>;
  bleLiveConnected?: boolean;
}

const MAX_POINTS = 60;
const MAX_FRAMES = 120;

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export const BenchSimulator: React.FC<BenchSimulatorProps> = ({
  onSendLiveBleCommand,
  bleLiveConnected,
}) => {
  // Core hardware & arbitration state
  const [safetyEngaged, setSafetyEngaged] = useState(true);
  const [bridgeMode, setBridgeMode] = useState<BridgeMode>('ACTIVE_MITM');
  const [baudRate, setBaudRate] = useState<number>(9600);

  const [beltRunning, setBeltRunning] = useState(false);
  const [targetSpeed, setTargetSpeed] = useState(0);
  const [actualSpeed, setActualSpeed] = useState(0);
  const [targetIncline, setTargetIncline] = useState(0);
  const [actualIncline, setActualIncline] = useState(0);

  const [authority, setAuthority] = useState<ControlAuthority>('CONSOLE');
  const [bleControlGranted, setBleControlGranted] = useState(false);
  const [bleDesiredSpeed, setBleDesiredSpeed] = useState(6.0);
  const [bleDesiredIncline, setBleDesiredIncline] = useState(3.0);
  const [lastFtmsIndication, setLastFtmsIndication] = useState<string>('No control response yet');

  // Session counters
  const [elapsedSec, setElapsedSec] = useState(0);
  const [totalDistanceM, setTotalDistanceM] = useState(0);

  // Stream & inspection state
  const [streamPaused, setStreamPaused] = useState(false);
  const [frameFilter, setFrameFilter] = useState<'ALL' | 'UART1' | 'UART2' | 'BLE'>('ALL');
  const [frames, setFrames] = useState<CapturedFrame[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryPoint[]>(() => {
    const now = Date.now();
    return Array.from({ length: 24 }, (_, idx) => ({
      timestamp: now - (24 - idx) * 500,
      elapsedSec: idx * 0.5,
      speedKmh: 0,
      inclinePct: 0,
      authority: 'CONSOLE' as ControlAuthority,
      safetyEngaged: true,
    }));
  });

  // Active pulse tracking for signal schematic (numeric timestamps)
  const [lastPulse, setLastPulse] = useState<{
    uart1: number;
    uart2: number;
    ble: number;
  }>({ uart1: 0, uart2: 0, ble: 0 });

  // Interactive chart hover index
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Refs for interval closure freshness
  const stateRef = useRef({
    safetyEngaged,
    bridgeMode,
    beltRunning,
    targetSpeed,
    actualSpeed,
    targetIncline,
    actualIncline,
    authority,
    elapsedSec,
    totalDistanceM,
    streamPaused,
  });
  stateRef.current = {
    safetyEngaged,
    bridgeMode,
    beltRunning,
    targetSpeed,
    actualSpeed,
    targetIncline,
    actualIncline,
    authority,
    elapsedSec,
    totalDistanceM,
    streamPaused,
  };

  const pushFrame = (
    direction: FrameDirection,
    channel: 'UART1' | 'UART2' | 'BLE',
    bytes: number[],
    summary: string,
    overridden = false
  ) => {
    if (stateRef.current.streamPaused) return;
    const item: CapturedFrame = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: formatClock(new Date()),
      direction,
      channel,
      rawHex: bytesToHex(bytes),
      bytes,
      checksumValid: true,
      summary,
      overridden,
    };
    setFrames((prev) => [item, ...prev].slice(0, MAX_FRAMES));
    const now = Date.now();
    setLastPulse((prev) => ({
      uart1: channel === 'UART1' ? now : prev.uart1,
      uart2: channel === 'UART2' ? now : prev.uart2,
      ble: channel === 'BLE' ? now : prev.ble,
    }));
  };

  // Physics + periodic UART/BLE heartbeat loop (500 ms)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const s = stateRef.current;

      // Belt kinematic ramp towards target (or rapid hardware coast-down if safety pulled)
      const effectiveTargetSpd = s.safetyEngaged && s.beltRunning ? s.targetSpeed : 0;
      const effectiveTargetInc = s.safetyEngaged ? s.targetIncline : s.actualIncline;

      const speedDelta = effectiveTargetSpd - s.actualSpeed;
      const maxAccel = s.safetyEngaged ? 0.45 : 1.4; // Fast stop when safety cut
      const nextSpeed =
        Math.abs(speedDelta) <= maxAccel
          ? effectiveTargetSpd
          : Number((s.actualSpeed + Math.sign(speedDelta) * maxAccel).toFixed(2));

      const incDelta = effectiveTargetInc - s.actualIncline;
      const maxIncStep = 0.5;
      const nextIncline =
        Math.abs(incDelta) <= maxIncStep
          ? effectiveTargetInc
          : Number((s.actualIncline + Math.sign(incDelta) * maxIncStep).toFixed(1));

      setActualSpeed(nextSpeed);
      setActualIncline(nextIncline);

      const nextElapsed = s.safetyEngaged && nextSpeed > 0.05 ? s.elapsedSec + 0.5 : s.elapsedSec;
      const nextDist =
        s.safetyEngaged && nextSpeed > 0.05
          ? s.totalDistanceM + (nextSpeed / 3.6) * 0.5
          : s.totalDistanceM;

      if (nextElapsed !== s.elapsedSec) setElapsedSec(nextElapsed);
      if (nextDist !== s.totalDistanceM) setTotalDistanceM(nextDist);

      setTelemetry((prev) => {
        const lastSec = prev.length > 0 ? prev[prev.length - 1].elapsedSec : 0;
        const next: TelemetryPoint = {
          timestamp: Date.now(),
          elapsedSec: Number((lastSec + 0.5).toFixed(1)),
          speedKmh: nextSpeed,
          inclinePct: nextIncline,
          authority: s.safetyEngaged ? s.authority : 'SAFETY_HALT',
          safetyEngaged: s.safetyEngaged,
        };
        return [...prev.slice(-(MAX_POINTS - 1)), next];
      });

      // Emit realistic periodic UART1 / UART2 / BLE FTMS 0x2ACD frames
      const consoleFrame = buildXv9ConsoleFrame({
        running: s.beltRunning,
        speedKmh: s.targetSpeed,
        inclinePct: s.targetIncline,
        safetyEngaged: s.safetyEngaged,
      });

      const motorFrame = buildXv9MotorTelemetryFrame({
        running: nextSpeed > 0.05,
        actualSpeedKmh: nextSpeed,
        actualInclinePct: nextIncline,
        safetyEngaged: s.safetyEngaged,
      });

      const ftmsPayload = encodeFtmsTreadmillData({
        flags: {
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
        },
        speedKmh: nextSpeed,
        avgSpeedKmh: nextSpeed,
        totalDistanceM: nextDist,
        inclinePct: nextIncline,
        rampAngleDeg: Math.atan(nextIncline / 100) * (180 / Math.PI),
        elevationGainM: 0,
        elapsedSec: Math.floor(nextElapsed),
        kcal: 0,
      });

      if (!s.streamPaused) {
        if (s.authority === 'BLE_FTMS' && s.bridgeMode === 'ACTIVE_MITM' && s.safetyEngaged) {
          pushFrame(
            'ESP_TO_MOTOR',
            'UART1',
            consoleFrame,
            `MitM inject -> Motor: ${s.targetSpeed.toFixed(1)} km/h, ${s.targetIncline.toFixed(1)}%`
          );
        } else {
          pushFrame(
            'CONSOLE_TO_ESP',
            'UART1',
            consoleFrame,
            !s.safetyEngaged
              ? 'Console poll: SAFETY KEY PULLED (0x0F)'
              : `Console poll: ${s.beltRunning ? 'RUN' : 'IDLE'} ${s.targetSpeed.toFixed(1)} km/h, ${s.targetIncline.toFixed(1)}%`
          );
        }

        pushFrame(
          'MOTOR_TO_ESP',
          'UART2',
          motorFrame,
          !s.safetyEngaged
            ? 'MCB feedback: HARDWARE INTERLOCK OPEN (0xE0)'
            : `MCB echo: actual ${nextSpeed.toFixed(1)} km/h, ${nextIncline.toFixed(1)}%`
        );

        pushFrame(
          'BLE_TX_2ACD',
          'BLE',
          ftmsPayload.bytes,
          `FTMS 0x2ACD notify: ${nextSpeed.toFixed(2)} km/h, ${nextIncline.toFixed(1)}%, ${Math.round(nextDist)} m`
        );
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, []);

  // --- Physical Magnetic Safety Key Toggle ---
  const handleToggleSafetyKey = () => {
    const next = !safetyEngaged;
    setSafetyEngaged(next);
    if (!next) {
      setBeltRunning(false);
      setTargetSpeed(0);
      setAuthority('SAFETY_HALT');
      const cutFrame = buildXv9ConsoleFrame({
        running: false,
        speedKmh: 0,
        inclinePct: targetIncline,
        safetyEngaged: false,
      });
      pushFrame(
        'CONSOLE_TO_ESP',
        'UART1',
        cutFrame,
        'SAFETY KEY PULLED — Hardware circuit cut motor drive; BLE locked out',
        true
      );
      setLastFtmsIndication('0x80 0x08 0x01 · Status 0x03 (Stopped by Safety Key)');
    } else {
      setAuthority('CONSOLE');
      const readyFrame = buildXv9ConsoleFrame({
        running: false,
        speedKmh: 0,
        inclinePct: 0,
        safetyEngaged: true,
      });
      pushFrame('CONSOLE_TO_ESP', 'UART1', readyFrame, 'Safety key inserted — Console idle ready');
      setLastFtmsIndication('Safety interlock restored · Ready');
    }
  };

  // --- Physical SW-3010 Console Button Handlers (ALWAYS override BLE!) ---
  const triggerManualConsoleAction = (
    actionLabel: string,
    nextRunning: boolean,
    nextSpd: number,
    nextInc: number
  ) => {
    if (!safetyEngaged) {
      pushFrame(
        'CONSOLE_TO_ESP',
        'UART1',
        buildXv9ConsoleFrame({
          running: false,
          speedKmh: 0,
          inclinePct: targetIncline,
          safetyEngaged: false,
          isManualButton: true,
        }),
        `Physical "${actionLabel}" ignored — Safety Key disengaged`
      );
      return;
    }

    const wasBle = authority === 'BLE_FTMS';
    setBeltRunning(nextRunning);
    setTargetSpeed(nextSpd);
    setTargetIncline(nextInc);
    setAuthority(wasBle ? 'MANUAL_OVERRIDE' : 'CONSOLE');

    const frame = buildXv9ConsoleFrame({
      running: nextRunning,
      speedKmh: nextSpd,
      inclinePct: nextInc,
      safetyEngaged: true,
      isManualButton: true,
    });

    pushFrame(
      'CONSOLE_TO_ESP',
      'UART1',
      frame,
      wasBle
        ? `MANUAL OVERRIDE (${actionLabel}) — Preempted active BLE command immediately`
        : `Console button: ${actionLabel} -> ${nextSpd.toFixed(1)} km/h, ${nextInc.toFixed(1)}%`,
      wasBle
    );

    if (wasBle) {
      setLastFtmsIndication('FTMS Status 0x05 · Local Console Override Preempted BLE');
    }
  };

  // --- BLE FTMS Control Point (0x2AD9) Command Injector ---
  const handleBleCommand = async (opcode: number, paramVal?: number) => {
    const encoded = encodeFtmsControlPoint(opcode, paramVal);
    pushFrame('BLE_RX_2AD9', 'BLE', encoded.bytes, `FTMS 0x2AD9 write: ${encoded.label}`);

    // If user is connected via real Web Bluetooth, forward command to actual ESP32 too
    if (bleLiveConnected && onSendLiveBleCommand) {
      await onSendLiveBleCommand(encoded.bytes);
    }

    // 1. Hardware Safety Key Interlock ALWAYS rejects motion
    if (
      !safetyEngaged &&
      (opcode === FTMS_OPCODES.SET_TARGET_SPEED ||
        opcode === FTMS_OPCODES.SET_TARGET_INCLINATION ||
        opcode === FTMS_OPCODES.START_OR_RESUME)
    ) {
      const code = 0x04;
      setLastFtmsIndication(
        `0x80 0x${toHexByte(opcode)} 0x${toHexByte(code)} · Rejected (Safety Key Pulled)`
      );
      return;
    }

    // 2. Transparent Sniff mode rejects active BLE writes
    if (bridgeMode === 'TRANSPARENT_SNIFF') {
      setLastFtmsIndication(
        `0x80 0x${toHexByte(opcode)} 0x04 · Rejected (Sniff-Only Mode active)`
      );
      return;
    }

    // 3. Request Control (0x00)
    if (opcode === FTMS_OPCODES.REQUEST_CONTROL) {
      setBleControlGranted(true);
      setLastFtmsIndication(`0x80 0x00 0x01 · ${FTMS_RESULT_CODES[0x01]} (Control Granted)`);
      return;
    }

    // Check control permission
    if (!bleControlGranted) {
      setLastFtmsIndication(
        `0x80 0x${toHexByte(opcode)} 0x05 · ${FTMS_RESULT_CODES[0x05]} (Send 0x00 first)`
      );
      return;
    }

    // 4. Start/Resume (0x07) releases manual override and engages BLE authority
    if (opcode === FTMS_OPCODES.START_OR_RESUME) {
      const startSpeed = Math.max(0.8, bleDesiredSpeed || 2.0);
      setAuthority('BLE_FTMS');
      setBeltRunning(true);
      setTargetSpeed(startSpeed);
      setLastFtmsIndication(`0x80 0x07 0x01 · Success (BLE Started @ ${startSpeed.toFixed(1)} km/h)`);
      return;
    }

    // 5. Stop/Pause (0x08)
    if (opcode === FTMS_OPCODES.STOP_OR_PAUSE) {
      setBeltRunning(false);
      setTargetSpeed(0);
      setAuthority('CONSOLE');
      setLastFtmsIndication('0x80 0x08 0x01 · Success (Stopped via BLE)');
      return;
    }

    // 6. Set Target Speed (0x02) or Inclination (0x03) blocked if Manual Override is latched
    if (authority === 'MANUAL_OVERRIDE') {
      setLastFtmsIndication(
        `0x80 0x${toHexByte(opcode)} 0x04 · Deferred (Manual Console Override active — send Start 0x07 to reclaim)`
      );
      return;
    }

    if (opcode === FTMS_OPCODES.SET_TARGET_SPEED) {
      const spd = paramVal ?? bleDesiredSpeed;
      setAuthority('BLE_FTMS');
      setBeltRunning(spd >= 0.8);
      setTargetSpeed(spd);
      setLastFtmsIndication(`0x80 0x02 0x01 · Success (Target ${spd.toFixed(1)} km/h)`);
    } else if (opcode === FTMS_OPCODES.SET_TARGET_INCLINATION) {
      const inc = paramVal ?? bleDesiredIncline;
      setAuthority('BLE_FTMS');
      setTargetIncline(inc);
      setLastFtmsIndication(`0x80 0x03 0x01 · Success (Incline ${inc.toFixed(1)}%)`);
    }
  };

  const handleResetSession = () => {
    setBeltRunning(false);
    setTargetSpeed(0);
    setActualSpeed(0);
    setTargetIncline(0);
    setActualIncline(0);
    setElapsedSec(0);
    setTotalDistanceM(0);
    setAuthority(safetyEngaged ? 'CONSOLE' : 'SAFETY_HALT');
  };

  const handleExportCsv = () => {
    const header = 'Timestamp,Channel,Direction,Checksum,RawHex,Summary\n';
    const rows = frames
      .map(
        (f) =>
          `"${f.timestamp}","${f.channel}","${f.direction}","${f.checksumValid ? 'OK' : 'ERR'}","${f.rawHex}","${f.summary.replace(/"/g, '""')}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xv9-uart-ftms-capture-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredFrames = useMemo(() => {
    if (frameFilter === 'ALL') return frames;
    return frames.filter((f) => f.channel === frameFilter);
  }, [frames, frameFilter]);

  // SVG Chart Geometry
  const chartW = 760;
  const chartH = 210;
  const padL = 42;
  const padR = 42;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const speedPath = useMemo(() => {
    if (telemetry.length < 2) return '';
    return telemetry
      .map((pt, i) => {
        const x = padL + (i / (telemetry.length - 1)) * plotW;
        const y = padT + plotH - (Math.min(18, pt.speedKmh) / 18) * plotH;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [telemetry, plotW, plotH]);

  const inclinePath = useMemo(() => {
    if (telemetry.length < 2) return '';
    return telemetry
      .map((pt, i) => {
        const x = padL + (i / (telemetry.length - 1)) * plotW;
        const y = padT + plotH - (Math.min(15, pt.inclinePct) / 15) * plotH;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [telemetry, plotW, plotH]);

  const hoveredPoint = hoverIdx !== null ? telemetry[hoverIdx] : null;
  const hoveredX =
    hoverIdx !== null && telemetry.length > 1
      ? padL + (hoverIdx / (telemetry.length - 1)) * plotW
      : 0;

  const authorityDisplay = (() => {
    if (!safetyEngaged || authority === 'SAFETY_HALT') {
      return {
        label: '✖ Safety Halt',
        sub: 'Magnetic safety key open',
        colorClass: 'text-red-700',
      };
    }
    if (authority === 'MANUAL_OVERRIDE') {
      return {
        label: '▲ Manual Override',
        sub: 'Physical console preempted BLE',
        colorClass: 'text-amber-700',
      };
    }
    if (authority === 'BLE_FTMS') {
      return {
        label: '● BLE FTMS Active',
        sub: 'ESP32 MitM injecting 0x2AD9',
        colorClass: 'text-blue-700',
      };
    }
    return {
      label: '● Console Pass-Through',
      sub: bridgeMode === 'TRANSPARENT_SNIFF' ? 'Passive UART sniff' : 'Stock SW-3010 control',
      colorClass: 'text-emerald-700',
    };
  })();

  const nowTs = Date.now();
  const uart1Active = nowTs - lastPulse.uart1 < 900;
  const uart2Active = nowTs - lastPulse.uart2 < 900;
  const bleActive = nowTs - lastPulse.ble < 900;

  return (
    <div className="space-y-6">
      {/* Compact context ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Hardware-in-the-Loop MitM Bench Simulator
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            SW-3010-REV1.0 Console · ESP32-WROOM-32 UART1/UART2 Bridge · BLE FTMS 0x1826 Arbitration
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Bridge Mode segmented control */}
          <div className="flex items-center rounded-lg bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setBridgeMode('ACTIVE_MITM')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                bridgeMode === 'ACTIVE_MITM'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active MitM
            </button>
            <button
              type="button"
              onClick={() => {
                setBridgeMode('TRANSPARENT_SNIFF');
                if (authority === 'BLE_FTMS') setAuthority('CONSOLE');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                bridgeMode === 'TRANSPARENT_SNIFF'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Transparent Sniff
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600">
            <span>Baud</span>
            <select
              value={baudRate}
              onChange={(e) => setBaudRate(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value={4800}>4800 8N1</option>
              <option value={9600}>9600 8N1</option>
              <option value={19200}>19200 8N1</option>
              <option value={38400}>38400 8N1</option>
              <option value={115200}>115200 8N1</option>
            </select>
          </label>

          <button
            type="button"
            onClick={handleResetSession}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Run
          </button>
        </div>
      </div>

      {/* Asymmetric Split Console */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Control Column (360px / 4 cols) */}
        <div className="space-y-4 lg:col-span-4">
          {/* 1. Physical Magnetic Safety Key */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Magnetic Safety Key Circuit
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Direct hardware interlock to motor controller (never bypassed)
                </p>
              </div>
              {safetyEngaged ? (
                <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-red-600 shrink-0" />
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="text-xs font-medium">
                {safetyEngaged ? (
                  <span className="text-emerald-700">● Key Inserted — Circuit Closed</span>
                ) : (
                  <span className="text-red-700">✖ Key Pulled — Motor Power Cut</span>
                )}
              </div>
              <button
                type="button"
                onClick={handleToggleSafetyKey}
                className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  safetyEngaged
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {safetyEngaged ? 'Pull Safety Key' : 'Insert Safety Key'}
              </button>
            </div>
          </section>

          {/* 2. Physical SW-3010-REV1.0 Console Buttons */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                SW-3010 Physical Console Deck
              </h2>
              <span className="font-mono text-xs text-slate-500">UART1 GPIO 16/17</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Any physical console button press immediately overrides active BLE commands.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!safetyEngaged}
                onClick={() =>
                  triggerManualConsoleAction(
                    'Start',
                    true,
                    Math.max(1.0, targetSpeed || 2.0),
                    targetIncline
                  )
                }
                className="rounded-md bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
              >
                Start Belt
              </button>
              <button
                type="button"
                disabled={!safetyEngaged}
                onClick={() => triggerManualConsoleAction('Stop', false, 0, 0)}
                className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 transition-colors"
              >
                Stop Belt
              </button>
              <button
                type="button"
                disabled={!safetyEngaged}
                onClick={() => {
                  const next = Number(Math.min(18.0, (beltRunning ? targetSpeed : 0.8) + 0.5).toFixed(1));
                  triggerManualConsoleAction('Speed +0.5', true, next, targetIncline);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 transition-colors"
              >
                Speed +0.5 km/h
              </button>
              <button
                type="button"
                disabled={!safetyEngaged}
                onClick={() => {
                  const next = Number(Math.max(0.8, targetSpeed - 0.5).toFixed(1));
                  triggerManualConsoleAction('Speed -0.5', beltRunning, next, targetIncline);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 transition-colors"
              >
                Speed −0.5 km/h
              </button>
              <button
                type="button"
                disabled={!safetyEngaged}
                onClick={() => {
                  const next = Math.min(15, Math.round(targetIncline + 1));
                  triggerManualConsoleAction('Incline +1%', beltRunning, targetSpeed, next);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 transition-colors"
              >
                Incline +1%
              </button>
              <button
                type="button"
                disabled={!safetyEngaged}
                onClick={() => {
                  const next = Math.max(0, Math.round(targetIncline - 1));
                  triggerManualConsoleAction('Incline -1%', beltRunning, targetSpeed, next);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 transition-colors"
              >
                Incline −1%
              </button>
            </div>
          </section>

          {/* 3. BLE FTMS Control Point (0x2AD9) Injector */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                BLE FTMS Control Point
              </h2>
              <span className="font-mono text-xs text-blue-700">0x2AD9</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Simulate Zwift or Kinomap GATT writes to the ESP32 peripheral.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleBleCommand(FTMS_OPCODES.REQUEST_CONTROL)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
              >
                {bleControlGranted ? (
                  <Unlock className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-slate-500" />
                )}
                Request Control (0x00)
              </button>
              <button
                type="button"
                onClick={() => handleBleCommand(FTMS_OPCODES.START_OR_RESUME)}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                Start (0x07)
              </button>
              <button
                type="button"
                onClick={() => handleBleCommand(FTMS_OPCODES.STOP_OR_PAUSE)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Stop (0x08)
              </button>
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Target Speed (0x02)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {bleDesiredSpeed.toFixed(1)} km/h
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2.5">
                  <input
                    type="range"
                    min={0.8}
                    max={18.0}
                    step={0.2}
                    value={bleDesiredSpeed}
                    onChange={(e) => setBleDesiredSpeed(Number(e.target.value))}
                    className="lab-slider flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => handleBleCommand(FTMS_OPCODES.SET_TARGET_SPEED, bleDesiredSpeed)}
                    className="rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Write 0x02
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Target Inclination (0x03)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {bleDesiredIncline.toFixed(1)} %
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2.5">
                  <input
                    type="range"
                    min={0}
                    max={15}
                    step={1}
                    value={bleDesiredIncline}
                    onChange={(e) => setBleDesiredIncline(Number(e.target.value))}
                    className="lab-slider flex-1"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleBleCommand(FTMS_OPCODES.SET_TARGET_INCLINATION, bleDesiredIncline)
                    }
                    className="rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Write 0x03
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-3 rounded-md bg-slate-50 border border-slate-200 px-3 py-2 font-mono text-[11px] text-slate-700">
              <div className="text-[10px] text-slate-500">Last 0x2AD9 Indication</div>
              <div className="mt-0.5 truncate" title={lastFtmsIndication}>
                {lastFtmsIndication}
              </div>
            </div>
          </section>
        </div>

        {/* Main Viewport Stage (8 cols) */}
        <div className="space-y-4 lg:col-span-8">
          {/* Primary Metric Telemetry Strip */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Belt Speed</div>
              <div className="mt-1.5 flex items-baseline">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {actualSpeed.toFixed(2)}
                </span>
                <span className="ml-1.5 font-mono text-xs text-slate-400">km/h</span>
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                Target: {safetyEngaged && beltRunning ? targetSpeed.toFixed(1) : '0.0'}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Deck Incline</div>
              <div className="mt-1.5 flex items-baseline">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {actualIncline.toFixed(1)}
                </span>
                <span className="ml-1.5 font-mono text-xs text-slate-400">%</span>
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                Ramp: {(Math.atan(actualIncline / 100) * (180 / Math.PI)).toFixed(1)} deg
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Control Authority</div>
              <div className={`mt-2 text-sm font-semibold ${authorityDisplay.colorClass}`}>
                {authorityDisplay.label}
              </div>
              <div className="mt-1 text-xs text-slate-500">{authorityDisplay.sub}</div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Session Integration</div>
              <div className="mt-1.5 flex items-baseline">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {Math.round(totalDistanceM)}
                </span>
                <span className="ml-1.5 font-mono text-xs text-slate-400">m</span>
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                Time: {Math.floor(elapsedSec / 60)}m {String(Math.floor(elapsedSec % 60)).padStart(2, '0')}s
              </div>
            </div>
          </div>

          {/* Live Signal Architecture Flow Diagram */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">
                Real-Time MitM Signal Path &amp; Safety Interlock
              </h2>
              <div className="font-mono text-xs text-slate-500">
                {baudRate} baud · 5V TTL ↔ 3.3V CMOS · FTMS 0x1826
              </div>
            </div>

            <div className="mt-3 overflow-x-auto">
              <svg
                viewBox="0 0 760 195"
                className="w-full min-w-[640px] h-auto"
                role="img"
                aria-label="Live MitM UART bridge signal flow diagram"
              >
                {/* Console Node */}
                <rect
                  x="12"
                  y="24"
                  width="168"
                  height="90"
                  rx="6"
                  fill="#F8FAFC"
                  stroke={authority === 'MANUAL_OVERRIDE' ? '#D97706' : '#CBD5E1'}
                  strokeWidth={authority === 'MANUAL_OVERRIDE' ? '2' : '1.2'}
                />
                <text x="24" y="46" fontSize="11" fontWeight="700" fill="#0F172A">
                  SW-3010-REV1.0
                </text>
                <text x="24" y="62" fontSize="10" fill="#475569">
                  Console PCB (5V TTL)
                </text>
                <text x="24" y="82" fontSize="9.5" fontFamily="JetBrains Mono" fill="#64748B">
                  JST-XH: Red/Wht/Grn/Blk
                </text>
                <text x="24" y="99" fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F172A">
                  Priority: Highest
                </text>

                {/* UART1 Console <-> ESP32 Links */}
                <line
                  x1="180"
                  y1="52"
                  x2="290"
                  y2="52"
                  stroke={uart1Active ? '#2563EB' : '#94A3B8'}
                  strokeWidth="2"
                />
                <polygon
                  points="290,52 282,48 282,56"
                  fill={uart1Active ? '#2563EB' : '#94A3B8'}
                />
                <text x="190" y="44" fontSize="9" fontFamily="JetBrains Mono" fill="#334155">
                  Wht TX → HV1/LV1 → G16
                </text>

                <line
                  x1="290"
                  y1="88"
                  x2="180"
                  y2="88"
                  stroke={uart2Active ? '#0D9488' : '#94A3B8'}
                  strokeWidth="2"
                />
                <polygon
                  points="180,88 188,84 188,92"
                  fill={uart2Active ? '#0D9488' : '#94A3B8'}
                />
                <text x="190" y="103" fontSize="9" fontFamily="JetBrains Mono" fill="#334155">
                  G26 → LV4/HV4 → Con RX
                </text>

                {/* ESP32 MitM Bridge Node */}
                <rect
                  x="292"
                  y="18"
                  width="180"
                  height="102"
                  rx="6"
                  fill="#EFF6FF"
                  stroke={authority === 'BLE_FTMS' ? '#2563EB' : '#93C5FD'}
                  strokeWidth="1.5"
                />
                <text x="305" y="40" fontSize="11" fontWeight="700" fill="#0F172A">
                  ESP32-WROOM-32
                </text>
                <text x="305" y="56" fontSize="10" fill="#1E40AF">
                  {bridgeMode === 'ACTIVE_MITM' ? 'Active MitM Bridge' : 'Transparent Sniffer'}
                </text>
                <text x="305" y="76" fontSize="9.5" fontFamily="JetBrains Mono" fill="#334155">
                  Serial1: RX16 / TX17
                </text>
                <text x="305" y="91" fontSize="9.5" fontFamily="JetBrains Mono" fill="#334155">
                  Serial2: RX27 / TX26
                </text>
                <text x="305" y="108" fontSize="9.5" fontFamily="JetBrains Mono" fill="#1D4ED8">
                  3.3V Logic (MP1584EN 5V)
                </text>

                {/* UART2 ESP32 <-> Motor Links */}
                <line
                  x1="472"
                  y1="52"
                  x2="580"
                  y2="52"
                  stroke={authority === 'BLE_FTMS' ? '#2563EB' : '#64748B'}
                  strokeWidth="2"
                />
                <polygon
                  points="580,52 572,48 572,56"
                  fill={authority === 'BLE_FTMS' ? '#2563EB' : '#64748B'}
                />
                <text x="480" y="44" fontSize="9" fontFamily="JetBrains Mono" fill="#334155">
                  G17 → LV2/HV2 → MCB RX
                </text>

                <line
                  x1="580"
                  y1="88"
                  x2="472"
                  y2="88"
                  stroke={uart2Active ? '#059669' : '#94A3B8'}
                  strokeWidth="2"
                />
                <polygon
                  points="472,88 480,84 480,92"
                  fill={uart2Active ? '#059669' : '#94A3B8'}
                />
                <text x="480" y="103" fontSize="9" fontFamily="JetBrains Mono" fill="#334155">
                  Grn TX → HV3/LV3 → G27
                </text>

                {/* Motor Controller Node */}
                <rect
                  x="582"
                  y="24"
                  width="166"
                  height="90"
                  rx="6"
                  fill={!safetyEngaged ? '#FEF2F2' : '#F8FAFC'}
                  stroke={!safetyEngaged ? '#DC2626' : '#CBD5E1'}
                  strokeWidth={!safetyEngaged ? '2' : '1.2'}
                />
                <text x="594" y="46" fontSize="11" fontWeight="700" fill="#0F172A">
                  Motor Controller
                </text>
                <text x="594" y="62" fontSize="10" fill="#475569">
                  Lower MCB + Drive Stage
                </text>
                <text x="594" y="82" fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F172A">
                  Belt: {actualSpeed.toFixed(1)} km/h
                </text>
                <text
                  x="594"
                  y="99"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono"
                  fill={safetyEngaged ? '#059669' : '#DC2626'}
                >
                  Relay: {safetyEngaged ? 'ARMED' : 'CUT (OPEN)'}
                </text>

                {/* BLE FTMS Bidirectional Arrow below ESP32 */}
                <line
                  x1="382"
                  y1="120"
                  x2="382"
                  y2="148"
                  stroke={bleActive ? '#2563EB' : '#94A3B8'}
                  strokeWidth="2"
                  strokeDasharray="4 3"
                />
                <rect
                  x="275"
                  y="148"
                  width="214"
                  height="38"
                  rx="6"
                  fill="#FFFFFF"
                  stroke="#CBD5E1"
                  strokeWidth="1.2"
                />
                <text x="290" y="164" fontSize="10.5" fontWeight="600" fill="#0F172A">
                  BLE FTMS 0x1826 Client
                </text>
                <text x="290" y="178" fontSize="9.2" fontFamily="JetBrains Mono" fill="#2563EB">
                  0x2ACD Notify · 0x2AD9 Control
                </text>

                {/* Physical Magnetic Safety Key Direct Bypass Line (Untouched by ESP32!) */}
                <path
                  d="M 96 114 L 96 170 L 250 170"
                  fill="none"
                  stroke={safetyEngaged ? '#DC2626' : '#991B1B'}
                  strokeWidth="2"
                  strokeDasharray={safetyEngaged ? 'none' : '5 4'}
                />
                <path
                  d="M 508 170 L 665 170 L 665 114"
                  fill="none"
                  stroke={safetyEngaged ? '#DC2626' : '#991B1B'}
                  strokeWidth="2"
                  strokeDasharray={safetyEngaged ? 'none' : '5 4'}
                />
                <text x="22" y="186" fontSize="9.5" fontWeight="600" fill="#B91C1C">
                  Magnetic Safety Key Interlock (Direct Hardware Path — Isolated from ESP32)
                </text>
              </svg>
            </div>
          </div>

          {/* Dual-Axis Telemetry SVG Chart with Crosshair Probe */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Kinematics Telemetry (30 s Window)
                </h2>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-4 bg-blue-600" />
                  Speed (km/h)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-600" />
                  Incline (%)
                </span>
              </div>
            </div>

            <div className="relative mt-3">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-auto cursor-crosshair select-none"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const relX = ((e.clientX - rect.left) / rect.width) * chartW;
                  const norm = Math.max(0, Math.min(1, (relX - padL) / plotW));
                  const idx = Math.round(norm * (telemetry.length - 1));
                  setHoverIdx(idx);
                }}
                onMouseLeave={() => setHoverIdx(null)}
              >
                {/* Horizontal Grid Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + plotH * (1 - t);
                  const speedTick = (t * 18).toFixed(0);
                  const inclineTick = (t * 15).toFixed(0);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fontFamily="JetBrains Mono"
                        fill="#64748B"
                      >
                        {speedTick}
                      </text>
                      <text
                        x={chartW - padR + 8}
                        y={y + 3}
                        textAnchor="start"
                        fontSize="10"
                        fontFamily="JetBrains Mono"
                        fill="#B45309"
                      >
                        {inclineTick}%
                      </text>
                    </g>
                  );
                })}

                {/* Axis Titles */}
                <text x={padL} y={11} fontSize="9.5" fontFamily="JetBrains Mono" fill="#475569">
                  km/h
                </text>
                <text
                  x={chartW - padR}
                  y={11}
                  textAnchor="end"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono"
                  fill="#B45309"
                >
                  Incline %
                </text>

                {/* Incline Dashed Curve */}
                <path
                  d={inclinePath}
                  fill="none"
                  stroke="#D97706"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />

                {/* Speed Solid Curve */}
                <path d={speedPath} fill="none" stroke="#2563EB" strokeWidth="2.2" />

                {/* Crosshair Probe */}
                {hoveredPoint && (
                  <g>
                    <line
                      x1={hoveredX}
                      y1={padT}
                      x2={hoveredX}
                      y2={padT + plotH}
                      stroke="#475569"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={hoveredX}
                      cy={padT + plotH - (Math.min(18, hoveredPoint.speedKmh) / 18) * plotH}
                      r="4"
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx={hoveredX}
                      cy={padT + plotH - (Math.min(15, hoveredPoint.inclinePct) / 15) * plotH}
                      r="3.5"
                      fill="#D97706"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  </g>
                )}

                {/* Bottom Time Axis Label */}
                <text
                  x={padL}
                  y={chartH - 6}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono"
                  fill="#64748B"
                >
                  -30.0 s
                </text>
                <text
                  x={chartW - padR}
                  y={chartH - 6}
                  textAnchor="end"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono"
                  fill="#64748B"
                >
                  Now
                </text>
              </svg>

              {hoveredPoint && (
                <div className="pointer-events-none absolute top-2 right-14 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1.5 font-mono text-[11px] text-slate-800 shadow-xs">
                  <div>
                    Speed: <strong>{hoveredPoint.speedKmh.toFixed(2)} km/h</strong> · Incline:{' '}
                    <strong>{hoveredPoint.inclinePct.toFixed(1)}%</strong>
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Authority: {hoveredPoint.authority}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Live UART & BLE Frame Capture Tray */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Live UART &amp; BLE Hex Capture
            </h2>
            <div className="flex items-center rounded-md bg-slate-100 p-0.5 border border-slate-200">
              {(['ALL', 'UART1', 'UART2', 'BLE'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFrameFilter(tab)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    frameFilter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'ALL'
                    ? 'All Channels'
                    : tab === 'UART1'
                    ? 'UART1 Console'
                    : tab === 'UART2'
                    ? 'UART2 Motor'
                    : 'BLE FTMS'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStreamPaused((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              {streamPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {streamPaused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={() => setFrames([])}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={frames.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="max-h-64 overflow-y-auto">
          <table className="w-full border-collapse text-left font-mono text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-4 py-2 font-medium">Bus</th>
                <th className="px-4 py-2 font-medium">Direction</th>
                <th className="px-4 py-2 font-medium">Raw Hex Bytes</th>
                <th className="px-4 py-2 font-medium">Decoded Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFrames.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center font-sans text-slate-500">
                    No frames captured yet. Trigger console controls or resume stream.
                  </td>
                </tr>
              ) : (
                filteredFrames.map((f) => (
                  <tr
                    key={f.id}
                    className={f.overridden ? 'bg-amber-50/70' : 'hover:bg-slate-50'}
                  >
                    <td className="px-4 py-1.5 text-slate-500 whitespace-nowrap tabular-nums">
                      {f.timestamp}
                    </td>
                    <td className="px-4 py-1.5 font-semibold text-slate-700 whitespace-nowrap">
                      {f.channel}
                    </td>
                    <td className="px-4 py-1.5 text-slate-600 whitespace-nowrap">
                      {f.direction.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-1.5 text-slate-900 whitespace-nowrap">{f.rawHex}</td>
                    <td className="px-4 py-1.5 font-sans text-slate-700">
                      {f.overridden && (
                        <AlertTriangle className="mr-1.5 inline h-3.5 w-3.5 text-amber-600" />
                      )}
                      {f.summary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
