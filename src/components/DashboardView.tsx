import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  ClipboardList,
  PackageCheck,
  Receipt,
  TrendingUp,
} from 'lucide-react';
import { formatMoney, formatQty } from '../lib/api';
import type { DashboardSummary } from '../types';
import { StockLevelLabel } from './StatusBadge';

interface DashboardViewProps {
  summary: DashboardSummary | null;
  currency: string;
  loading: boolean;
  onNavigate: (tab: string) => void;
  onQuickRestock: (ingredientId: number) => void;
}

export function DashboardView({
  summary,
  currency,
  loading,
  onNavigate,
  onQuickRestock,
}: DashboardViewProps) {
  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 rounded-xl border border-slate-200 bg-white p-5 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="lg:col-span-4 h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      </div>
    );
  }

  if (!summary) return null;

  const maxChartCost = Math.max(
    100,
    ...summary.costSeries.map((c) => Math.max(c.plannedCost, c.actualCost))
  );
  const maxIngValue = Math.max(10, ...summary.topIngredientsByValue.map((i) => i.value));

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Production Plans</span>
            <ClipboardList className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalPlans}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.activePlans} active · {summary.completedPlans} completed
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Estimated Active Cost</span>
            <TrendingUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(summary.totalEstimatedCost, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Actual logged: {formatMoney(summary.totalActualCost, currency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Predicted Demand</span>
            <CalendarClock className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalPredictedDemand.toLocaleString('en-MY')} units
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Actual produced: {summary.totalActualProduced.toLocaleString('en-MY')} units
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Ingredient Stock Status</span>
            <PackageCheck className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.stockSummary.healthy} / {summary.stockSummary.total} Healthy
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.stockSummary.low} low · {summary.stockSummary.critical} critical alerts
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Planned vs Actual Cost & Output Chart */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Production Cost & Output Trend
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Planned batch cost vs actual recorded production cost ({currency})
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" />
                Planned Cost
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-800" />
                Actual Cost
              </span>
            </div>
          </div>

          {summary.costSeries.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-sm text-slate-500">
                No production plans or actual production logs recorded yet.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('planner')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
              >
                Create First Production Plan
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="pt-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 items-end h-56">
                {summary.costSeries.map((point) => {
                  const plannedH = Math.max(6, Math.round((point.plannedCost / maxChartCost) * 165));
                  const actualH = Math.max(
                    point.actualCost > 0 ? 6 : 0,
                    Math.round((point.actualCost / maxChartCost) * 165)
                  );
                  return (
                    <div key={point.label} className="flex flex-col items-center gap-2">
                      <div className="flex items-end gap-1.5 h-44 w-full justify-center">
                        <div
                          title={`Planned: ${formatMoney(point.plannedCost, currency)} (${point.plannedQty} units)`}
                          style={{ height: `${plannedH}px` }}
                          className="w-4 sm:w-5 rounded-t bg-emerald-600 transition-all"
                        />
                        {actualH > 0 ? (
                          <div
                            title={`Actual: ${formatMoney(point.actualCost, currency)} (${point.actualQty} units)`}
                            style={{ height: `${actualH}px` }}
                            className="w-4 sm:w-5 rounded-t bg-slate-800 transition-all"
                          />
                        ) : (
                          <div
                            title="Awaiting actual log"
                            className="w-4 sm:w-5 h-1 rounded-t bg-slate-200"
                          />
                        )}
                      </div>
                      <div className="text-center">
                        <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                          {point.label.slice(5)}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {point.plannedQty || point.actualQty}u
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Pantry Stock Valuation */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Stock Valuation
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">Highest value raw materials</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
              >
                View Stock
              </button>
            </div>

            {summary.topIngredientsByValue.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                Add raw ingredients to track pantry inventory value.
              </p>
            ) : (
              <div className="mt-4 space-y-3.5">
                {summary.topIngredientsByValue.map((item) => {
                  const pct = Math.max(8, Math.round((item.value / maxIngValue) * 100));
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 truncate pr-2">{item.name}</span>
                        <span className="font-mono font-medium text-slate-700 tabular-nums shrink-0">
                          {formatMoney(item.value, currency)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full rounded-full bg-emerald-600"
                        />
                      </div>
                      <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                        On hand: {formatQty(item.stockQty, item.unit)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Low Stock Alerts + Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Low Stock Alerts */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Low-Stock Alerts
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              <Receipt className="h-3.5 w-3.5" />
              Scan Restock Receipt
            </button>
          </div>

          {summary.lowStockAlerts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              All raw ingredients are currently above their minimum reorder thresholds.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.lowStockAlerts.map((ing) => (
                <div
                  key={ing.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <p className="text-sm font-semibold text-slate-900 truncate">{ing.name}</p>
                      <StockLevelLabel stockQty={ing.stockQty} minStockQty={ing.minStockQty} />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                      Stock: {formatQty(ing.stockQty, ing.unit)} · Min:{' '}
                      {formatQty(ing.minStockQty, ing.unit)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onQuickRestock(ing.id)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Restock
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Production Activities */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Recent Production Activities
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              View Reports
            </button>
          </div>

          {summary.recentActivities.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No recent plans, stock updates, or production logs yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{act.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">{act.detail}</p>
                  </div>
                  <div className="text-right shrink-0">
                    {act.amount !== undefined && act.amount > 0 && (
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatMoney(act.amount, currency)}
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {act.timestamp.slice(0, 10)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
