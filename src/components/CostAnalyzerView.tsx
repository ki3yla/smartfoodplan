import { useState } from 'react';
import { AlertCircle, Plus, Sparkles, Trash2 } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import type { BudgetSetting, ProductionPlan } from '../types';
import { FeasibilityBadge } from './StatusBadge';

interface CostAnalyzerViewProps {
  token: string;
  currency: string;
  plans: ProductionPlan[];
  budgets: BudgetSetting[];
  onRefreshAll: () => Promise<void>;
}

export function CostAnalyzerView({
  token,
  currency,
  plans,
  budgets,
  onRefreshAll,
}: CostAnalyzerViewProps) {
  const [newBudgetName, setNewBudgetName] = useState('');
  const [newBudgetPeriod, setNewBudgetPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [newBudgetAmount, setNewBudgetAmount] = useState<number>(500);
  const [savingBudget, setSavingBudget] = useState(false);

  const [aiInsights, setAiInsights] = useState<{
    insights: string[];
    savingActions: string[];
  } | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [error, setError] = useState('');

  // Aggregate top cost-driving ingredients across all plans
  const ingSpendMap = new Map<string, number>();
  let totalIngredientSpend = 0;
  for (const p of plans) {
    for (const s of p.ingredientsSnapshot) {
      ingSpendMap.set(s.ingredientName, (ingSpendMap.get(s.ingredientName) || 0) + s.totalCost);
      totalIngredientSpend += s.totalCost;
    }
  }
  const topCostDrivers = Array.from(ingSpendMap.entries())
    .map(([name, spend]) => ({
      name,
      spend,
      sharePct: totalIngredientSpend > 0 ? Math.round((spend / totalIngredientSpend) * 100) : 0,
    }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 7);

  const overBudgetPlans = plans.filter(
    (p) => p.budgetLimit > 0 && p.estimatedTotalCost > p.budgetLimit
  );

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBudgetName.trim() || newBudgetAmount <= 0) return;
    setSavingBudget(true);
    setError('');
    try {
      await apiRequest(
        '/api/budgets',
        {
          method: 'POST',
          body: JSON.stringify({
            name: newBudgetName,
            period: newBudgetPeriod,
            amountLimit: newBudgetAmount,
          }),
        },
        token
      );
      setNewBudgetName('');
      await onRefreshAll();
    } catch (err: any) {
      setError(err.message || 'Unable to save budget ceiling.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleDeleteBudget = async (id: number) => {
    await apiRequest(`/api/budgets/${id}`, { method: 'DELETE' }, token);
    await onRefreshAll();
  };

  const handleGenerateInsights = async () => {
    setLoadingInsights(true);
    setError('');
    try {
      const res = await apiRequest<{ analysis: { insights: string[]; savingActions: string[] } }>(
        '/api/analytics/cost-insights',
        { method: 'POST' },
        token
      );
      setAiInsights(res.analysis);
    } catch (err: any) {
      setError(err.message || 'Unable to generate AI cost insights.');
    } finally {
      setLoadingInsights(false);
    }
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

      {/* Top Grid: Cost Drivers + Budget Optimization */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Cost-Driving Ingredients */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Top Cost-Driving Ingredients
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ingredients contributing most to total production spend
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
              {formatMoney(totalIngredientSpend, currency)} total
            </span>
          </div>

          {topCostDrivers.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              Create production plans to analyze ingredient cost concentration.
            </p>
          ) : (
            <div className="space-y-3.5">
              {topCostDrivers.map((item) => (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">{item.name}</span>
                    <span className="font-mono text-slate-700 tabular-nums">
                      {formatMoney(item.spend, currency)} ({item.sharePct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(4, item.sharePct)}%` }}
                      className="h-full rounded-full bg-slate-800"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Budget Ceilings & Cost Awareness */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Budget Ceilings & Cost Awareness
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track configured production budgets and spot plans that exceed spending limits
            </p>
          </div>

          <form onSubmit={handleAddBudget} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={newBudgetName}
              onChange={(e) => setNewBudgetName(e.target.value)}
              placeholder="Budget label (e.g. Weekend Batch)"
              className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <select
              value={newBudgetPeriod}
              onChange={(e) => setNewBudgetPeriod(e.target.value as any)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            <input
              type="number"
              min={1}
              required
              value={newBudgetAmount}
              onChange={(e) => setNewBudgetAmount(Number(e.target.value) || 0)}
              className="w-24 rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
            />
            <button
              type="submit"
              disabled={savingBudget}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {budgets.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">No budgets set yet.</p>
            ) : (
              budgets.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{b.name}</p>
                    <p className="text-slate-500 capitalize">{b.period} limit</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(b.amountLimit, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteBudget(b.id)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {overBudgetPlans.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{overBudgetPlans.length} plan(s) currently exceed batch budget</span>
              </div>
              {overBudgetPlans.map((p) => (
                <p key={p.id} className="font-mono tabular-nums">
                  · {p.foodName} ({p.plannedDate}): {formatMoney(p.estimatedTotalCost, currency)} vs{' '}
                  {formatMoney(p.budgetLimit, currency)} ceiling
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Plan-by-Plan Cost & Margin Comparison Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Production Plan Cost Comparison
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare raw material share, unit cost, and gross margin across batches
            </p>
          </div>
          <button
            type="button"
            disabled={loadingInsights || plans.length === 0}
            onClick={handleGenerateInsights}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{loadingInsights ? 'Analyzing...' : 'Analyze Cost-Saving Opportunities'}</span>
          </button>
        </div>

        {aiInsights && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 bg-emerald-50/50 border-b border-emerald-200">
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-emerald-900">Cost Concentration Findings</h4>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {aiInsights.insights.map((ins, i) => (
                  <li key={i}>· {ins}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-emerald-900">
                Recommended Cost-Reduction Actions
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {aiInsights.savingActions.map((act, i) => (
                  <li key={i}>· {act}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold">Food Item & Date</th>
                <th className="py-3 px-4 font-semibold text-right">Qty</th>
                <th className="py-3 px-4 font-semibold text-right">Ingredients</th>
                <th className="py-3 px-4 font-semibold text-right">Total Cost</th>
                <th className="py-3 px-4 font-semibold text-right">Cost / Unit</th>
                <th className="py-3 px-4 font-semibold text-right">Selling / Unit</th>
                <th className="py-3 px-4 font-semibold text-right">Margin</th>
                <th className="py-3 px-4 font-semibold">Feasibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plans.map((p) => {
                const marginPct =
                  p.sellingPricePerUnit > 0
                    ? Math.round(
                        ((p.sellingPricePerUnit - p.costPerUnit) / p.sellingPricePerUnit) * 100
                      )
                    : 0;
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{p.foodName}</p>
                      <p className="font-mono text-[11px] text-slate-500">{p.plannedDate}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {p.targetQty}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatMoney(p.estimatedIngredientCost, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatMoney(p.estimatedTotalCost, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatMoney(p.costPerUnit, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatMoney(p.sellingPricePerUnit, currency)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                        marginPct >= 35
                          ? 'text-emerald-700'
                          : marginPct >= 20
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {marginPct}%
                    </td>
                    <td className="py-3 px-4">
                      <FeasibilityBadge status={p.feasibilityStatus} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
