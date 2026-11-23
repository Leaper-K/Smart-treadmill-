import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckSquare, RotateCcw, Square } from 'lucide-react';
import { BILL_OF_MATERIALS, COMMISSIONING_STEPS } from '../data/hardwareData';

const STORAGE_KEY = 'xv9_commissioning_checks_v1';

export const BuildGuide: React.FC = () => {
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
  }, [completedIds]);

  const toggleStep = (id: string) => {
    setCompletedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const progressPct = Math.round((completedIds.length / COMMISSIONING_STEPS.length) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Bench Bring-Up &amp; Commissioning Guide
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pre-power safety verification, MP1584EN 5.00V calibration, and Bill of Materials for
            SW-3010-REV1.0
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right font-mono text-xs text-slate-600 tabular-nums">
            {completedIds.length} / {COMMISSIONING_STEPS.length} verified ({progressPct}%)
          </div>
          <button
            type="button"
            onClick={() => setCompletedIds([])}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Checklist
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full bg-blue-600 transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Interactive Commissioning Checklist */}
      <section className="space-y-3">
        {COMMISSIONING_STEPS.map((step) => {
          const checked = completedIds.includes(step.id);
          return (
            <div
              key={step.id}
              onClick={() => toggleStep(step.id)}
              className={`cursor-pointer rounded-lg border p-4 transition-colors ${
                checked
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <button
                  type="button"
                  aria-label={`Toggle ${step.title}`}
                  className="mt-0.5 text-slate-700 shrink-0"
                >
                  {checked ? (
                    <CheckSquare className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <Square className="h-5 w-5 text-slate-400" />
                  )}
                </button>
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-500">{step.phase}</span>
                    {step.safetyCritical && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Safety-Critical Step
                        </span>
                      </>
                    )}
                  </div>
                  <h2
                    className={`mt-1 text-sm font-semibold ${
                      checked ? 'text-slate-500 line-through' : 'text-slate-900'
                    }`}
                  >
                    {step.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{step.detail}</p>
                  <div className="mt-2 font-mono text-[11px] text-slate-700">
                    <span className="text-slate-400">Pass criteria: </span>
                    {step.passCriteria}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Bill of Materials Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Hardware Bill of Materials (BOM)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Component</th>
                <th className="px-4 py-2.5 font-medium">Specification</th>
                <th className="px-4 py-2.5 font-medium text-right">Qty</th>
                <th className="px-4 py-2.5 font-medium">Circuit Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {BILL_OF_MATERIALS.map((item) => (
                <tr key={item.part} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{item.part}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{item.spec}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                    {item.qty}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{item.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
