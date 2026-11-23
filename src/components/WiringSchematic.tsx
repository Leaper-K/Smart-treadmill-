import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Search, ShieldAlert } from 'lucide-react';
import { HARDWARE_NETS } from '../data/hardwareData';

export const WiringSchematic: React.FC = () => {
  const [selectedNetId, setSelectedNetId] = useState<string>('net-console-tx');
  const [searchQuery, setSearchQuery] = useState('');

  const selectedNet = useMemo(
    () => HARDWARE_NETS.find((n) => n.id === selectedNetId) ?? HARDWARE_NETS[0],
    [selectedNetId]
  );

  const filteredNets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return HARDWARE_NETS;
    return HARDWARE_NETS.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.esp32Pin.toLowerCase().includes(q) ||
        n.wireColor.toLowerCase().includes(q) ||
        n.levelShifter.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const isSelected = (id: string) => selectedNetId === id;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Electrical Schematic &amp; Pinout Netlist
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            SW-3010-REV1.0 Top-Left 4-Pin JST-XH · MP1584EN 12V→5.0V Buck · 4-Ch 3.3V–5V Level
            Shifter · ESP32-WROOM-32
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-slate-700">
          <span>
            Red +V: <strong className="text-red-700">12.0V DC</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>
            White TX: <strong className="text-slate-900">~3.5V DC avg</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>
            Buck Out: <strong className="text-blue-700">5.00V</strong>
          </span>
        </div>
      </div>

      {/* Schematic + Net Inspector Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Interactive SVG Wiring Diagram */}
        <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive Hardware Interconnection Diagram
            </h2>
            <span className="text-xs text-slate-500">
              Click any wire or signal net to inspect test points
            </span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <svg
              viewBox="0 0 860 440"
              className="w-full min-w-[700px] h-auto"
              role="img"
              aria-label="Everlast XV9 ESP32 MitM wiring schematic"
            >
              {/* Subtle lab grid background */}
              <defs>
                <pattern id="labGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                  <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#F1F5F9" strokeWidth="1" />
                </pattern>
              </defs>
              <rect x="0" y="0" width="860" height="440" fill="url(#labGrid)" rx="6" />

              {/* Module 1: SW-3010-REV1.0 Console PCB */}
              <rect
                x="18"
                y="26"
                width="172"
                height="240"
                rx="6"
                fill="#FFFFFF"
                stroke="#94A3B8"
                strokeWidth="1.5"
              />
              <text x="30" y="48" fontSize="12" fontWeight="700" fill="#0F172A">
                SW-3010-REV1.0
              </text>
              <text x="30" y="64" fontSize="10" fill="#475569">
                Top-Left 4-Pin JST-XH
              </text>
              {/* JST-XH Pins */}
              <circle cx="190" cy="96" r="4.5" fill="#DC2626" />
              <text x="178" y="100" textAnchor="end" fontSize="10" fontFamily="JetBrains Mono" fill="#991B1B">
                1: Red +12V
              </text>

              <circle cx="190" cy="144" r="4.5" fill="#64748B" />
              <text x="178" y="148" textAnchor="end" fontSize="10" fontFamily="JetBrains Mono" fill="#334155">
                2: Wht TX (~3.5V)
              </text>

              <circle cx="190" cy="196" r="4.5" fill="#059669" />
              <text x="178" y="200" textAnchor="end" fontSize="10" fontFamily="JetBrains Mono" fill="#065F46">
                3: Grn Con RX
              </text>

              <circle cx="190" cy="244" r="4.5" fill="#1E293B" />
              <text x="178" y="248" textAnchor="end" fontSize="10" fontFamily="JetBrains Mono" fill="#0F172A">
                4: Blk GND
              </text>

              {/* Module 2: MP1584EN Buck Converter */}
              <rect
                x="266"
                y="20"
                width="180"
                height="86"
                rx="6"
                fill="#FEF2F2"
                stroke={isSelected('net-vcc') ? '#DC2626' : '#FCA5A5'}
                strokeWidth={isSelected('net-vcc') ? '2.5' : '1.4'}
                className="cursor-pointer"
                onClick={() => setSelectedNetId('net-vcc')}
              />
              <text x="278" y="42" fontSize="11.5" fontWeight="700" fill="#7F1D1D">
                MP1584EN Buck
              </text>
              <text x="278" y="58" fontSize="9.5" fontFamily="JetBrains Mono" fill="#991B1B">
                IN+ (12.0V) → OUT+ (5.00V!)
              </text>
              <text x="278" y="75" fontSize="9" fill="#7F1D1D">
                Trim to 5.00V before ESP32
              </text>
              <text x="278" y="92" fontSize="9" fontFamily="JetBrains Mono" fill="#475569">
                + 220µF cap on 5V OUT
              </text>

              {/* Module 3: 4-Ch Logic Level Shifter */}
              <rect
                x="266"
                y="126"
                width="180"
                height="168"
                rx="6"
                fill="#FFFFFF"
                stroke="#64748B"
                strokeWidth="1.5"
              />
              <text x="278" y="146" fontSize="11.5" fontWeight="700" fill="#0F172A">
                4-Ch Level Shifter
              </text>
              <text x="278" y="161" fontSize="9.5" fontFamily="JetBrains Mono" fill="#475569">
                HV (5.0V) ↔ LV (3.3V)
              </text>
              <text x="276" y="186" fontSize="9.5" fontFamily="JetBrains Mono" fill="#334155">
                HV1 ─────── LV1
              </text>
              <text x="276" y="212" fontSize="9.5" fontFamily="JetBrains Mono" fill="#1D4ED8">
                HV2 ─────── LV2
              </text>
              <text x="276" y="238" fontSize="9.5" fontFamily="JetBrains Mono" fill="#047857">
                HV3 ─────── LV3
              </text>
              <text x="276" y="264" fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F766E">
                HV4 ─────── LV4
              </text>
              <text x="276" y="284" fontSize="9" fontFamily="JetBrains Mono" fill="#B45309">
                HV=5V · LV=3.3V · GND
              </text>

              {/* Module 4: ESP32-WROOM-32 DevKit */}
              <rect
                x="528"
                y="26"
                width="174"
                height="268"
                rx="6"
                fill="#EFF6FF"
                stroke="#2563EB"
                strokeWidth="1.6"
              />
              <text x="542" y="48" fontSize="12" fontWeight="700" fill="#0F172A">
                ESP32-WROOM-32
              </text>
              <text x="542" y="64" fontSize="10" fill="#1E40AF">
                BLE FTMS 0x1826 + MitM
              </text>
              <text x="542" y="96" fontSize="10" fontFamily="JetBrains Mono" fill="#991B1B">
                VIN (5.0V)
              </text>
              <text x="542" y="122" fontSize="10" fontFamily="JetBrains Mono" fill="#B45309">
                3V3 Out → Shifter LV
              </text>
              <text x="542" y="186" fontSize="10" fontFamily="JetBrains Mono" fill="#0F172A">
                GPIO 16 (UART1 RX)
              </text>
              <text x="542" y="212" fontSize="10" fontFamily="JetBrains Mono" fill="#1D4ED8">
                GPIO 17 (UART1 TX)
              </text>
              <text x="542" y="238" fontSize="10" fontFamily="JetBrains Mono" fill="#047857">
                GPIO 27 (UART2 RX)
              </text>
              <text x="542" y="264" fontSize="10" fontFamily="JetBrains Mono" fill="#0F766E">
                GPIO 26 (UART2 TX)
              </text>
              <text x="542" y="284" fontSize="10" fontFamily="JetBrains Mono" fill="#0F172A">
                GND (Common)
              </text>

              {/* Module 5: Lower Motor Controller (MCB) */}
              <rect
                x="736"
                y="126"
                width="108"
                height="168"
                rx="6"
                fill="#FFFFFF"
                stroke="#64748B"
                strokeWidth="1.5"
              />
              <text x="748" y="148" fontSize="11" fontWeight="700" fill="#0F172A">
                Lower MCB
              </text>
              <text x="748" y="164" fontSize="9.5" fill="#475569">
                Motor Drive
              </text>
              <text x="748" y="212" fontSize="9.5" fontFamily="JetBrains Mono" fill="#1D4ED8">
                Wht RX (5V)
              </text>
              <text x="748" y="238" fontSize="9.5" fontFamily="JetBrains Mono" fill="#047857">
                Grn TX (5V)
              </text>
              <text x="748" y="284" fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F172A">
                GND / +V
              </text>

              {/* INTERACTIVE SIGNAL WIRES */}
              {/* Net 1: Red +V -> MP1584EN -> ESP32 VIN & HV */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-vcc')}>
                <path
                  d="M 190 96 L 230 96 L 230 56 L 266 56"
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth={isSelected('net-vcc') ? '4' : '2.2'}
                />
                <path
                  d="M 446 56 L 486 56 L 486 92 L 528 92"
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth={isSelected('net-vcc') ? '4' : '2.2'}
                />
                <path
                  d="M 486 92 L 486 154 L 446 154"
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth={isSelected('net-vcc') ? '3.5' : '1.8'}
                  strokeDasharray="4 3"
                />
              </g>

              {/* Net 7: 3.3V Ref ESP32 -> Shifter LV */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-3v3-ref')}>
                <path
                  d="M 528 118 L 468 118 L 468 168 L 446 168"
                  fill="none"
                  stroke="#D97706"
                  strokeWidth={isSelected('net-3v3-ref') ? '4' : '2'}
                />
              </g>

              {/* Net 3: Console TX (White) -> HV1 / LV1 -> GPIO 16 */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-console-tx')}>
                <path
                  d="M 190 144 L 224 144 L 224 182 L 266 182"
                  fill="none"
                  stroke="#475569"
                  strokeWidth={isSelected('net-console-tx') ? '4.5' : '2.2'}
                />
                <path
                  d="M 446 182 L 528 182"
                  fill="none"
                  stroke="#475569"
                  strokeWidth={isSelected('net-console-tx') ? '4.5' : '2.2'}
                />
              </g>

              {/* Net 4: ESP32 GPIO 17 -> LV2 / HV2 -> MCB White RX */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-esp-to-motor')}>
                <path
                  d="M 528 208 L 446 208"
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth={isSelected('net-esp-to-motor') ? '4.5' : '2.2'}
                />
                <path
                  d="M 266 208 L 244 208 L 244 322 L 716 322 L 716 208 L 736 208"
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth={isSelected('net-esp-to-motor') ? '4.5' : '2.2'}
                />
              </g>

              {/* Net 5: MCB Green TX -> HV3 / LV3 -> GPIO 27 */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-motor-tx')}>
                <path
                  d="M 736 234 L 724 234 L 724 342 L 230 342 L 230 234 L 266 234"
                  fill="none"
                  stroke="#059669"
                  strokeWidth={isSelected('net-motor-tx') ? '4.5' : '2.2'}
                />
                <path
                  d="M 446 234 L 528 234"
                  fill="none"
                  stroke="#059669"
                  strokeWidth={isSelected('net-motor-tx') ? '4.5' : '2.2'}
                />
              </g>

              {/* Net 6: ESP32 GPIO 26 -> LV4 / HV4 -> Console Green RX */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-esp-to-console')}>
                <path
                  d="M 528 260 L 446 260"
                  fill="none"
                  stroke="#0D9488"
                  strokeWidth={isSelected('net-esp-to-console') ? '4.5' : '2.2'}
                />
                <path
                  d="M 266 260 L 210 260 L 210 196 L 190 196"
                  fill="none"
                  stroke="#0D9488"
                  strokeWidth={isSelected('net-esp-to-console') ? '4.5' : '2.2'}
                />
              </g>

              {/* Net 2: Common Black GND bus */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-gnd')}>
                <path
                  d="M 190 244 L 200 244 L 200 364 L 790 364 L 790 294"
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth={isSelected('net-gnd') ? '4' : '2'}
                />
                <path
                  d="M 615 294 L 615 364"
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth={isSelected('net-gnd') ? '4' : '2'}
                />
                <path
                  d="M 356 294 L 356 364"
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth={isSelected('net-gnd') ? '4' : '2'}
                />
              </g>

              {/* Net 8: Untouched Physical Magnetic Safety Key Circuit */}
              <g className="cursor-pointer" onClick={() => setSelectedNetId('net-safety-key')}>
                <rect
                  x="18"
                  y="386"
                  width="826"
                  height="38"
                  rx="6"
                  fill="#FEF2F2"
                  stroke={isSelected('net-safety-key') ? '#B91C1C' : '#FCA5A5'}
                  strokeWidth={isSelected('net-safety-key') ? '2.5' : '1.4'}
                />
                <text x="34" y="409" fontSize="11" fontWeight="700" fill="#991B1B">
                  PHYSICAL MAGNETIC SAFETY KEY INTERLOCK (FACTORY HARNESS — DO NOT SPLICE OR BYPASS)
                </text>
              </g>
            </svg>
          </div>
        </div>

        {/* Selected Net Electrical Inspector */}
        <aside className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <span className="text-xs font-medium text-slate-500">Selected Signal Net</span>
              <span className="font-mono text-xs text-slate-600">{selectedNet.voltageDomain}</span>
            </div>

            <h3 className="mt-3 text-base font-semibold text-slate-900">{selectedNet.name}</h3>
            <p className="mt-1 text-xs text-slate-500">
              Wire: <strong className="text-slate-800">{selectedNet.wireColor}</strong> ·{' '}
              {selectedNet.direction}
            </p>

            <dl className="mt-4 space-y-3 text-xs border-t border-slate-100 pt-3">
              <div>
                <dt className="text-slate-500">Source Endpoint</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">{selectedNet.source}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Level Shifter Channel</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">
                  {selectedNet.levelShifter}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">ESP32-WROOM-32 Pin</dt>
                <dd className="mt-0.5 font-mono font-semibold text-blue-700">
                  {selectedNet.esp32Pin}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Destination</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">
                  {selectedNet.destination}
                </dd>
              </div>
            </dl>

            <p className="mt-4 text-xs leading-relaxed text-slate-600">{selectedNet.notes}</p>

            <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Multimeter Bench Checkpoint
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-700">{selectedNet.testPoint}</p>
            </div>

            {selectedNet.criticalWarning && (
              <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <div className="flex items-center gap-1.5 font-semibold text-red-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Hardware Safety Warning
                </div>
                <p className="mt-1 leading-relaxed">{selectedNet.criticalWarning}</p>
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap gap-1.5">
              {HARDWARE_NETS.map((net) => (
                <button
                  key={net.id}
                  type="button"
                  onClick={() => setSelectedNetId(net.id)}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    selectedNetId === net.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {net.id.replace('net-', '').replace(/-/g, ' ')}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Complete Pin-to-Pin Netlist Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Complete Pin-to-Pin Netlist (SW-3010-REV1.0 ↔ ESP32-WROOM-32)
          </h2>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter pin, color, or net..."
              className="rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Signal Net</th>
                <th className="px-4 py-2.5 font-medium">Wire Color</th>
                <th className="px-4 py-2.5 font-medium">Level Shifter</th>
                <th className="px-4 py-2.5 font-medium">ESP32 Pin</th>
                <th className="px-4 py-2.5 font-medium">Voltage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredNets.map((net) => (
                <tr
                  key={net.id}
                  onClick={() => setSelectedNetId(net.id)}
                  className={`cursor-pointer transition-colors ${
                    selectedNetId === net.id ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    {net.id === 'net-safety-key' && (
                      <ShieldAlert className="mr-1.5 inline h-3.5 w-3.5 text-red-600" />
                    )}
                    {net.name}
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{net.wireColor}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{net.levelShifter}</td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-blue-700">
                    {net.esp32Pin}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{net.voltageDomain}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
