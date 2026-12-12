import { useEffect, useState } from 'react';
import { ClipboardCheck, Download, Printer } from 'lucide-react';
import { apiRequest, downloadCsv, formatMoney } from '../lib/api';
import type { ProductionLog, ProductionPlan, Recipe } from '../types';

interface ReportsViewProps {
  token: string;
  currency: string;
  businessName: string;
  plans: ProductionPlan[];
  recipes: Recipe[];
  logs: ProductionLog[];
  preselectedPlan?: ProductionPlan | null;
  onClearPreselected?: () => void;
  onRefreshAll: () => Promise<void>;
}

export function ReportsView({
  token,
  currency,
  businessName,
  plans,
  recipes,
  logs,
  preselectedPlan,
  onClearPreselected,
  onRefreshAll,
}: ReportsViewProps) {
  const activePlans = plans.filter((p) => p.status === 'planned');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    preselectedPlan ? String(preselectedPlan.id) : activePlans[0] ? String(activePlans[0].id) : 'standalone'
  );
  const [foodName, setFoodName] = useState<string>(
    preselectedPlan?.foodName || activePlans[0]?.foodName || recipes[0]?.name || ''
  );
  const [plannedQty, setPlannedQty] = useState<number>(
    preselectedPlan?.targetQty || activePlans[0]?.targetQty || 20
  );
  const [actualQty, setActualQty] = useState<number>(
    preselectedPlan?.targetQty || activePlans[0]?.targetQty || 20
  );
  const [wastageQty, setWastageQty] = useState<number>(0);
  const [actualCost, setActualCost] = useState<string>('');
  const [actualRevenue, setActualRevenue] = useState<string>('');
  const [loggedDate, setLoggedDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [deductStock, setDeductStock] = useState(true);

  const [period, setPeriod] = useState<'all' | 'daily' | 'weekly' | 'monthly'>('all');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (preselectedPlan) {
      setSelectedPlanId(String(preselectedPlan.id));
      setFoodName(preselectedPlan.foodName);
      setPlannedQty(preselectedPlan.targetQty);
      setActualQty(preselectedPlan.targetQty);
      setLoggedDate(new Date().toISOString().slice(0, 10));
      onClearPreselected?.();
    }
  }, [preselectedPlan, onClearPreselected]);

  const handlePlanSelect = (val: string) => {
    setSelectedPlanId(val);
    const p = plans.find((pl) => String(pl.id) === val);
    if (p) {
      setFoodName(p.foodName);
      setPlannedQty(p.targetQty);
      setActualQty(p.targetQty);
    }
  };

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await apiRequest(
        '/api/logs',
        {
          method: 'POST',
          body: JSON.stringify({
            planId: selectedPlanId === 'standalone' ? null : Number(selectedPlanId),
            foodName,
            plannedQty,
            actualQty,
            wastageQty,
            actualCost: actualCost ? Number(actualCost) : 0,
            actualRevenue: actualRevenue ? Number(actualRevenue) : 0,
            loggedDate,
            notes,
            deductStock,
          }),
        },
        token
      );
      await onRefreshAll();
      setSuccess(`Recorded actual output for ${actualQty} ${foodName}.`);
      setNotes('');
      setActualCost('');
      setActualRevenue('');
      setWastageQty(0);
    } catch (err: any) {
      setError(err.message || 'Failed to record production log.');
    } finally {
      setSaving(false);
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();
  const filteredLogs = logs.filter((l) => {
    if (period === 'all') return true;
    const diffDays = (nowMs - new Date(l.loggedDate).getTime()) / (1000 * 60 * 60 * 24);
    if (period === 'daily') return l.loggedDate === todayStr;
    if (period === 'weekly') return diffDays <= 7;
    if (period === 'monthly') return diffDays <= 31;
    return true;
  });

  const totalPlanned = filteredLogs.reduce((s, l) => s + l.plannedQty, 0);
  const totalActual = filteredLogs.reduce((s, l) => s + l.actualQty, 0);
  const totalWastage = filteredLogs.reduce((s, l) => s + l.wastageQty, 0);
  const totalCost = filteredLogs.reduce((s, l) => s + l.actualCost, 0);
  const totalRevenue = filteredLogs.reduce((s, l) => s + l.actualRevenue, 0);
  const netProfit = totalRevenue - totalCost;
  const accuracyPct =
    totalPlanned > 0
      ? Math.max(0, Math.round((1 - Math.abs(totalActual - totalPlanned) / totalPlanned) * 100))
      : 100;

  const handleExportCsv = () => {
    downloadCsv(
      `smart-foodplan-report-${period}-${todayStr}.csv`,
      filteredLogs.map((l) => ({
        Date: l.loggedDate,
        FoodItem: l.foodName,
        PlannedQty: l.plannedQty,
        ActualQty: l.actualQty,
        VarianceUnits: l.actualQty - l.plannedQty,
        WastageUnits: l.wastageQty,
        ActualCost: l.actualCost.toFixed(2),
        ActualRevenue: l.actualRevenue.toFixed(2),
        NetProfit: (l.actualRevenue - l.actualCost).toFixed(2),
        Notes: l.notes,
      }))
    );
  };

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Log Actual Production */}
        <div className="xl:col-span-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 no-print">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Record Actual Production
              </h2>
              <p className="text-xs text-slate-500">
                Compare forecast vs actual output and deduct used ingredients
              </p>
            </div>
          </div>

          <form onSubmit={handleLogSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Linked Production Plan
              </label>
              <select
                value={selectedPlanId}
                onChange={(e) => handlePlanSelect(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                {activePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.foodName} ({p.targetQty}u · {p.plannedDate})
                  </option>
                ))}
                <option value="standalone">Standalone / Unplanned Batch</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Food Product Name
              </label>
              <input
                type="text"
                required
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Planned</label>
                <input
                  type="number"
                  min={0}
                  value={plannedQty}
                  onChange={(e) => setPlannedQty(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Actual</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={actualQty}
                  onChange={(e) => setActualQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Wastage</label>
                <input
                  type="number"
                  min={0}
                  value={wastageQty}
                  onChange={(e) => setWastageQty(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Actual Cost ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Auto from recipe"
                  value={actualCost}
                  onChange={(e) => setActualCost(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Actual Revenue ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Auto from price"
                  value={actualRevenue}
                  onChange={(e) => setActualRevenue(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Production Date
              </label>
              <input
                type="date"
                required
                value={loggedDate}
                onChange={(e) => setLoggedDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Batch quality or demand notes"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={deductStock}
                onChange={(e) => setDeductStock(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              <span>Automatically deduct used ingredients from stock</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Recording...' : 'Save Production Log'}
            </button>
          </form>
        </div>

        {/* Right: Forecast vs Actual Reports */}
        <div className="xl:col-span-8 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Production Tracking & Variance Report · {businessName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily, weekly, and monthly actuals vs forecasted production
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  {(['all', 'daily', 'weekly', 'monthly'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize cursor-pointer ${
                        period === p
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredLogs.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {/* Summary KPI row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              <div>
                <p className="text-xs text-slate-500">Forecast Accuracy</p>
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {accuracyPct}%
                </p>
                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {totalActual} vs {totalPlanned} planned
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Wastage Units</p>
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {totalWastage} units
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Actual Cost</p>
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {formatMoney(totalCost, currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Net Profit</p>
                <p
                  className={`font-mono text-lg font-semibold tabular-nums mt-0.5 ${
                    netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatMoney(netProfit, currency)}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No production logs recorded in this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Date</th>
                      <th className="py-3 px-4 font-semibold">Product</th>
                      <th className="py-3 px-4 font-semibold text-right">Planned</th>
                      <th className="py-3 px-4 font-semibold text-right">Actual</th>
                      <th className="py-3 px-4 font-semibold text-right">Variance</th>
                      <th className="py-3 px-4 font-semibold text-right">Waste</th>
                      <th className="py-3 px-4 font-semibold text-right">Actual Cost</th>
                      <th className="py-3 px-4 font-semibold text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLogs.map((l) => {
                      const variance = l.actualQty - l.plannedQty;
                      return (
                        <tr key={l.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                            {l.loggedDate}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{l.foodName}</p>
                            {l.notes && <p className="text-[11px] text-slate-500">{l.notes}</p>}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            {l.plannedQty}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {l.actualQty}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                              variance >= 0 ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {variance >= 0 ? '+' : ''}
                            {variance}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            {l.wastageQty}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                            {formatMoney(l.actualCost, currency)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-emerald-700">
                            {formatMoney(l.actualRevenue, currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
