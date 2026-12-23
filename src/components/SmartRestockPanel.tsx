import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  PackagePlus,
  ShoppingCart,
  Sparkles,
  Store,
} from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import type { RestockItem, RestockPlanResult, RestockPriority } from '../types';

interface SmartRestockPanelProps {
  token: string;
  currency: string;
  defaultBudget: number;
  lowStockCount: number;
  dataSignature: string;
  onError: (msg: string) => void;
}

const PRIORITY_META: Record<
  RestockPriority,
  { label: string; badgeClass: string; icon: typeof AlertTriangle }
> = {
  urgent: {
    label: 'Urgent (Buy Today)',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: AlertTriangle,
  },
  upcoming: {
    label: 'Upcoming (Within 3 Days)',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Clock,
  },
  bulk_save: {
    label: 'Optional / Bulk Save',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: PackagePlus,
  },
};

export function SmartRestockPanel({
  token,
  currency,
  defaultBudget,
  lowStockCount,
  dataSignature,
  onError,
}: SmartRestockPanelProps) {
  const [budgetInput, setBudgetInput] = useState(String(defaultBudget || 550));
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<RestockPlanResult | null>(null);
  const [checkedSignature, setCheckedSignature] = useState<string>('');
  const [meta, setMeta] = useState<{
    inventoryCount: number;
    upcomingPlansCount: number;
    budgetLimitMyr: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const isStale = Boolean(plan && checkedSignature && checkedSignature !== dataSignature);

  const handleGenerate = async () => {
    const parsedBudget = Number(budgetInput);
    if (!Number.isFinite(parsedBudget) || parsedBudget <= 0) {
      onError('Please enter a valid restock budget greater than 0.');
      return;
    }

    onError('');
    setLoading(true);
    setCopied(false);
    try {
      const res = await apiRequest<{
        restockPlan: RestockPlanResult;
        meta: { inventoryCount: number; upcomingPlansCount: number; budgetLimitMyr: number };
      }>(
        '/api/inventory/restock-plan',
        {
          method: 'POST',
          body: JSON.stringify({ restockBudget: parsedBudget }),
        },
        token
      );
      setPlan(res.restockPlan);
      setMeta(res.meta);
      setCheckedSignature(dataSignature);
    } catch (err: any) {
      onError(err.message || 'Unable to generate AI smart restock plan.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!plan?.whatsapp_shopping_list_text) return;
    try {
      await navigator.clipboard.writeText(plan.whatsapp_shopping_list_text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      onError('Could not copy to clipboard. Please select and copy the text manually.');
    }
  };

  const sortOrder: Record<RestockPriority, number> = {
    urgent: 0,
    upcoming: 1,
    bulk_save: 2,
  };

  const sortedItems: RestockItem[] = plan
    ? [...plan.restock_items].sort((a, b) => sortOrder[a.priority] - sortOrder[b.priority])
    : [];

  return (
    <div className="space-y-5">
      {/* Control Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-emerald-700" />
              <span>AI Smart Restock Plan & Shopping List</span>
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Analyzes current stock ({lowStockCount} low/critical item{lowStockCount === 1 ? '' : 's'}),
              upcoming 7-day production schedule, and usage history to prioritize low-cost Malaysian
              wholesale & market purchases with a ready-to-share WhatsApp list.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="restock-budget-input"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Restock Budget ({currency})
              </label>
              <input
                id="restock-budget-input"
                type="number"
                min={1}
                step="10"
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>{loading ? 'Analyzing Stock...' : 'Generate Restock Plan'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {!plan && !loading && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-10 text-center space-y-2">
          <ShoppingCart className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No restock plan generated yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Set your available restock budget in {currency} and click{' '}
            <span className="font-semibold text-slate-700">Generate Restock Plan</span> to build a
            prioritized shopping list for your suppliers.
          </p>
        </div>
      )}

      {/* Results */}
      {plan && (
        <>
          {isStale && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-amber-900">
                Inventory or prices changed since this restock plan was generated. Re-run to check
                the latest database records.
              </p>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60 cursor-pointer shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Re-check Live Data</span>
              </button>
            </div>
          )}

          {/* Summary Strip */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Items to Restock</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {plan.restock_summary.total_items_to_restock}
              </p>
              {meta && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  From {meta.inventoryCount} tracked · {meta.upcomingPlansCount} active plan
                  {meta.upcomingPlansCount === 1 ? '' : 's'}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Estimated Restock Cost</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {formatMoney(plan.restock_summary.estimated_restock_cost_myr, currency)}
              </p>
              {meta && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Budget: {formatMoney(meta.budgetLimitMyr, currency)}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Budget Status</p>
              <div className="mt-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${
                    plan.restock_summary.budget_status === 'within_budget'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {plan.restock_summary.budget_status === 'within_budget'
                    ? 'Within Budget'
                    : 'Over Budget'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
              <p className="text-[11px] font-semibold text-emerald-900">AI Priority Advice</p>
              <p className="mt-1 text-xs text-emerald-950 leading-relaxed">
                {plan.restock_summary.ai_priority_advice}
              </p>
            </div>
          </div>

          {/* Prioritized Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900">Prioritized Restock Items</h3>
              <span className="text-[11px] text-slate-500">
                Sorted: Urgent → Upcoming → Bulk Save
              </span>
            </div>

            {sortedItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                All stock levels appear sufficient for your upcoming schedule.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Priority</th>
                      <th className="py-3 px-4 font-semibold">Ingredient</th>
                      <th className="py-3 px-4 font-semibold">Current Stock</th>
                      <th className="py-3 px-4 font-semibold">7-Day Need</th>
                      <th className="py-3 px-4 font-semibold">Recommended Buy</th>
                      <th className="py-3 px-4 font-semibold">Supplier Type</th>
                      <th className="py-3 px-4 font-semibold text-right">Est. Cost ({currency})</th>
                      <th className="py-3 px-4 font-semibold">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedItems.map((item, idx) => {
                      const pMeta = PRIORITY_META[item.priority];
                      const Icon = pMeta.icon;
                      return (
                        <tr key={`${item.ingredient_name}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${pMeta.badgeClass}`}
                            >
                              <Icon className="h-3 w-3" />
                              {pMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            {item.ingredient_name}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {item.current_stock}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {item.projected_7day_need}
                          </td>
                          <td className="py-3 px-4 font-semibold text-emerald-800 whitespace-nowrap">
                            {item.recommended_buy_qty}
                          </td>
                          <td className="py-3 px-4 text-slate-700 capitalize whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <Store className="h-3 w-3 text-slate-400" />
                              {item.suggested_supplier_type}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatMoney(item.estimated_cost_myr, currency)}
                          </td>
                          <td className="py-3 px-4 text-slate-600 min-w-[200px]">
                            {item.reason}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* WhatsApp Shopping List */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  Ready-to-Share WhatsApp Shopping List
                </h3>
                <p className="text-[11px] text-slate-500">
                  Copy and send directly to suppliers or keep handy at the market.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyWhatsApp}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy List</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs text-slate-800 bg-slate-50 whitespace-pre-wrap font-sans leading-relaxed max-h-96 overflow-y-auto">
              {plan.whatsapp_shopping_list_text}
            </pre>
          </div>
        </>
      )}
    </div>
  );
}
