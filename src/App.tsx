import { useRef, useState } from 'react';
import { BleLiveState, NavSection } from './types/treadmill';
import {
  FTMS_CONTROL_POINT_UUID,
  FTMS_SERVICE_UUID,
  FTMS_TREADMILL_DATA_UUID,
  decodeFtmsTreadmillNotification,
} from './lib/ftmsProtocol';
import { BenchSimulator } from './components/BenchSimulator';
import { WiringSchematic } from './components/WiringSchematic';
import { ProtocolLab } from './components/ProtocolLab';
import { FirmwareStudio } from './components/FirmwareStudio';
import { BuildGuide } from './components/BuildGuide';
import { BleConnectModal } from './components/BleConnectModal';

interface MinimalBluetoothCharacteristic {
  startNotifications: () => Promise<MinimalBluetoothCharacteristic>;
  addEventListener: (event: string, cb: (e: Event) => void) => void;
  writeValueWithResponse?: (val: BufferSource) => Promise<void>;
  writeValue?: (val: BufferSource) => Promise<void>;
}

interface MinimalBluetoothDevice {
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: number) => Promise<{
        getCharacteristic: (uuid: number) => Promise<MinimalBluetoothCharacteristic>;
      }>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (event: string, cb: () => void) => void;
}

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'simulator', label: 'Bench Simulator' },
  { id: 'wiring', label: 'Wiring & Pinout' },
  { id: 'protocol', label: 'UART & FTMS' },
  { id: 'firmware', label: 'Firmware' },
  { id: 'guide', label: 'Build Guide' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavSection>('simulator');
  const [bleModalOpen, setBleModalOpen] = useState(false);

  const [bleState, setBleState] = useState<BleLiveState>({
    status: 'disconnected',
    deviceName: null,
    errorMessage: null,
    lastSpeedKmh: null,
    lastInclinePct: null,
    lastRawHex: null,
    controlGranted: false,
  });

  const bleDeviceRef = useRef<MinimalBluetoothDevice | null>(null);
  const controlCharRef = useRef<MinimalBluetoothCharacteristic | null>(null);

  const handleConnectBle = async () => {
    const nav = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: {
          filters: Array<{ services: number[] }>;
        }) => Promise<MinimalBluetoothDevice>;
      };
    };

    if (!nav.bluetooth) {
      setBleState((s) => ({
        ...s,
        status: 'unsupported',
        errorMessage:
          'Web Bluetooth API is unavailable in this browser or embedded frame. Use Chrome/Edge over HTTPS to pair with your ESP32 directly, or continue using the built-in Bench Simulator.',
      }));
      return;
    }

    setBleState((s) => ({ ...s, status: 'connecting', errorMessage: null }));

    try {
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: [FTMS_SERVICE_UUID] }],
      });

      bleDeviceRef.current = device;
      device.addEventListener('gattserverdisconnected', () => {
        controlCharRef.current = null;
        setBleState((s) => ({
          ...s,
          status: 'disconnected',
          controlGranted: false,
        }));
      });

      const server = await device.gatt?.connect();
      if (!server) throw new Error('Failed to open GATT server');

      const service = await server.getPrimaryService(FTMS_SERVICE_UUID);
      const dataChar = await service.getCharacteristic(FTMS_TREADMILL_DATA_UUID);
      await dataChar.startNotifications();
      dataChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as { value?: DataView } | null;
        if (!target?.value) return;
        const decoded = decodeFtmsTreadmillNotification(target.value);
        setBleState((s) => ({
          ...s,
          lastSpeedKmh: decoded.speedKmh,
          lastInclinePct: decoded.inclinePct,
          lastRawHex: decoded.rawHex,
        }));
      });

      try {
        controlCharRef.current = await service.getCharacteristic(FTMS_CONTROL_POINT_UUID);
      } catch {
        controlCharRef.current = null;
      }

      setBleState({
        status: 'connected',
        deviceName: device.name || 'FTMS Treadmill',
        errorMessage: null,
        lastSpeedKmh: 0,
        lastInclinePct: 0,
        lastRawHex: null,
        controlGranted: false,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Bluetooth pairing cancelled or blocked by browser permissions.';
      setBleState((s) => ({
        ...s,
        status: 'error',
        errorMessage: message,
      }));
    }
  };

  const handleDisconnectBle = () => {
    bleDeviceRef.current?.gatt?.disconnect();
    bleDeviceRef.current = null;
    controlCharRef.current = null;
    setBleState({
      status: 'disconnected',
      deviceName: null,
      errorMessage: null,
      lastSpeedKmh: null,
      lastInclinePct: null,
      lastRawHex: null,
      controlGranted: false,
    });
  };

  const handleSendLiveBleCommand = async (bytes: number[]): Promise<boolean> => {
    const ch = controlCharRef.current;
    if (!ch) return false;
    try {
      const buf = new Uint8Array(bytes);
      if (ch.writeValueWithResponse) {
        await ch.writeValueWithResponse(buf);
      } else if (ch.writeValue) {
        await ch.writeValue(buf);
      }
      return true;
    } catch {
      return false;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single-line brand title */}
          <button
            type="button"
            onClick={() => setActiveTab('simulator')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            XV9 Smart Bridge
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav
            aria-label="Primary workbench navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'border-blue-600 text-slate-950'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setBleModalOpen(true)}
              className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                bleState.status === 'connected'
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {bleState.status === 'connected' ? 'BLE Connected' : 'Connect BLE'}
            </button>
          </div>
        </div>

        {/* Mobile navigation strip */}
        <div className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-slate-100 px-4 py-2">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Workspace Canvas */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-6">
        {activeTab === 'simulator' && (
          <BenchSimulator
            bleLiveConnected={bleState.status === 'connected'}
            onSendLiveBleCommand={handleSendLiveBleCommand}
          />
        )}
        {activeTab === 'wiring' && <WiringSchematic />}
        {activeTab === 'protocol' && <ProtocolLab />}
        {activeTab === 'firmware' && <FirmwareStudio />}
        {activeTab === 'guide' && <BuildGuide />}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-slate-500">
          <span>
            Everlast XV9 Smart Upgrade · Console PCB SW-3010-REV1.0 · ESP32-WROOM-32 MitM Bridge
          </span>
          <span>Physical magnetic safety key interlock must remain unmodified</span>
        </div>
      </footer>

      <BleConnectModal
        open={bleModalOpen}
        onClose={() => setBleModalOpen(false)}
        bleState={bleState}
        onConnect={handleConnectBle}
        onDisconnect={handleDisconnectBle}
      />
    </div>
  );
}
