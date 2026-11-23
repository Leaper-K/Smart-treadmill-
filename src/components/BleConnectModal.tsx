import React from 'react';
import { Bluetooth, BluetoothConnected, BluetoothOff, X } from 'lucide-react';
import { BleLiveState } from '../types/treadmill';

interface BleConnectModalProps {
  open: boolean;
  onClose: () => void;
  bleState: BleLiveState;
  onConnect: () => Promise<void>;
  onDisconnect: () => void;
}

export const BleConnectModal: React.FC<BleConnectModalProps> = ({
  open,
  onClose,
  bleState,
  onConnect,
  onDisconnect,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ble-modal-title"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            {bleState.status === 'connected' ? (
              <BluetoothConnected className="h-5 w-5 text-blue-600" />
            ) : (
              <Bluetooth className="h-5 w-5 text-slate-700" />
            )}
            <h2 id="ble-modal-title" className="text-base font-semibold text-slate-900">
              Web Bluetooth FTMS Connection
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs text-slate-600">
          <p className="leading-relaxed">
            Pair directly with your flashed ESP32-WROOM-32 advertising Fitness Machine Service{' '}
            <span className="font-mono font-semibold text-slate-900">0x1826</span>. Subscribes to{' '}
            <span className="font-mono text-slate-900">0x2ACD</span> Treadmill Data notifications
            and forwards Bench Simulator Control Point writes to{' '}
            <span className="font-mono text-slate-900">0x2AD9</span>.
          </p>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Adapter State</span>
              <span
                className={`font-semibold ${
                  bleState.status === 'connected'
                    ? 'text-emerald-700'
                    : bleState.status === 'error' || bleState.status === 'unsupported'
                    ? 'text-red-700'
                    : 'text-slate-800'
                }`}
              >
                {bleState.status.toUpperCase()}
              </span>
            </div>
            {bleState.deviceName && (
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-slate-500">Device</span>
                <span className="text-slate-900">{bleState.deviceName}</span>
              </div>
            )}
            {bleState.lastSpeedKmh !== null && (
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-slate-500">Live 0x2ACD Speed</span>
                <span className="text-blue-700">{bleState.lastSpeedKmh.toFixed(2)} km/h</span>
              </div>
            )}
            {bleState.lastRawHex && (
              <div className="mt-1.5 border-t border-slate-200 pt-1.5 text-[11px] text-slate-700 break-all">
                Last Frame: {bleState.lastRawHex}
              </div>
            )}
          </div>

          {bleState.errorMessage && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
              {bleState.errorMessage}
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Close
          </button>

          {bleState.status === 'connected' ? (
            <button
              type="button"
              onClick={onDisconnect}
              className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
            >
              <BluetoothOff className="h-3.5 w-3.5" />
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              disabled={bleState.status === 'connecting'}
              onClick={onConnect}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              <Bluetooth className="h-3.5 w-3.5" />
              {bleState.status === 'connecting' ? 'Scanning 0x1826...' : 'Scan & Pair FTMS'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
