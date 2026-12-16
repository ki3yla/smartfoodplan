import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Cpu,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, formatMoney, formatQty } from '../lib/api';
import { matchKekBatikVariant, type KekBatikSizeTier } from '../lib/kekBatikCatalog';
import type {
  AlternativePlanOption,
  Ingredient,
  ProductionPlan,
  Recipe,
  SvmPredictionResult,
} from '../types';
import { FeasibilityBadge } from './StatusBadge';

interface PlannerViewProps {
  token: string;
  currency: string;
  defaultBudget: number;
  recipes: Recipe[];
  ingredients: Ingredient[];
  plans: ProductionPlan[];
  onRefreshAll: () => Promise<void>;
  onLogActualFromPlan: (plan: ProductionPlan) => void;
}

export function PlannerView({
  token,
  currency,
  defaultBudget,
  recipes,
  plans,
  onRefreshAll,
  onLogActualFromPlan,
}: PlannerViewProps) {
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    recipes[0] ? String(recipes[0].id) : 'custom'
  );
  const [customFoodName, setCustomFoodName] = useState('');
  const [targetQty, setTargetQty] = useState<number>(30);
  const [plannedDate, setPlannedDate] = useState<string>(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [budgetLimit, setBudgetLimit] = useState<number>(defaultBudget || 500);
  const [sellingPrice, setSellingPrice] = useState<number>(
    recipes[0]?.defaultSellingPrice || 15
  );
  const [useAiForecast, setUseAiForecast] = useState<boolean>(true);

  const [forecastPreview, setForecastPreview] = useState<{
    predictedDemand: number;
    recommendedQty: number;
    confidenceLabel: string;
    demandDrivers: string[];
    rationale: string;
  } | null>(null);

  const [forecastLoading, setForecastLoading] = useState(false);
  const [svmPreview, setSvmPreview] = useState<SvmPredictionResult | null>(null);
  const [svmLoading, setSvmLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [expandedPlanId, setExpandedPlanId] = useState<number | null>(plans[0]?.id ?? null);

  // Regeneration Engine state
  const [regenPlan, setRegenPlan] = useState<ProductionPlan | null>(null);
  const [regenReason, setRegenReason] = useState<string>('insufficient_stock');
  const [alternatives, setAlternatives] = useState<AlternativePlanOption[]>([]);
  const [regenLoading, setRegenLoading] = useState(false);
  const [applyingAlt, setApplyingAlt] = useState(false);

  const activeRecipe = recipes.find((r) => String(r.id) === selectedRecipeId);
  const activeVariant =
    selectedRecipeId !== 'custom' && activeRecipe
      ? matchKekBatikVariant(activeRecipe.name)
      : undefined;
  const [selectedTierId, setSelectedTierId] = useState<string>(
    matchKekBatikVariant(recipes[0]?.name || '')?.tiers[0]?.id || ''
  );
  const activeTier: KekBatikSizeTier | undefined = activeVariant?.tiers.find(
    (t) => t.id === selectedTierId
  );

  const scaledCustomItems =
    activeRecipe && activeTier && activeTier.scaleFactor !== 1
      ? activeRecipe.items.map((item) => ({
          ...item,
          qtyPerUnit: item.ingredientName.toLowerCase().includes('bekas')
            ? 1
            : item.unit === 'pcs'
              ? Math.max(1, Math.round(item.qtyPerUnit * activeTier.scaleFactor))
              : Number((item.qtyPerUnit * activeTier.scaleFactor).toFixed(1)),
        }))
      : undefined;

  const effectiveFoodName =
    selectedRecipeId === 'custom'
      ? customFoodName
      : activeRecipe
        ? activeTier && activeTier.scaleFactor !== 1
          ? `${activeRecipe.name} (${activeTier.label})`
          : activeRecipe.name
        : '';

  const effectiveOverhead =
    activeTier?.overheadPerUnit ?? activeRecipe?.overheadPerUnit ?? 0.75;

  const handleRecipeChange = (val: string) => {
    setSelectedRecipeId(val);
    const rec = recipes.find((r) => String(r.id) === val);
    if (rec) {
      setSellingPrice(rec.defaultSellingPrice);
      const variant = matchKekBatikVariant(rec.name);
      setSelectedTierId(variant?.tiers[0]?.id || '');
    } else {
      setSelectedTierId('');
    }
    setForecastPreview(null);
    setSvmPreview(null);
  };

  const handleTierSelect = (tier: KekBatikSizeTier) => {
    setSelectedTierId(tier.id);
    setSellingPrice(tier.suggestedPrice);
    setSvmPreview(null);
  };

  const handlePreviewSvm = async () => {
    if (!effectiveFoodName.trim()) {
      setError('Please select or enter a food item name first.');
      return;
    }
    setError('');
    setSvmLoading(true);
    try {
      const res = await apiRequest<{ prediction: SvmPredictionResult }>(
        '/api/svm/predict',
        {
          method: 'POST',
          body: JSON.stringify({
            recipeId: activeRecipe?.id ?? null,
            foodName: effectiveFoodName,
            targetQty,
            overheadPerUnit: effectiveOverhead,
            sellingPricePerUnit: sellingPrice,
            budgetLimit,
            plannedDate,
          }),
        },
        token
      );
      setSvmPreview(res.prediction);
    } catch (err: any) {
      setError(err.message || 'Unable to run SVM cost prediction.');
    } finally {
      setSvmLoading(false);
    }
  };

  const handlePreviewForecast = async () => {
    if (!effectiveFoodName.trim()) {
      setError('Please select or enter a food item name first.');
      return;
    }
    setError('');
    setForecastLoading(true);
    try {
      const res = await apiRequest<{ forecast: typeof forecastPreview }>(
        '/api/plans/forecast',
        {
          method: 'POST',
          body: JSON.stringify({
            foodName: effectiveFoodName,
            targetQty,
            plannedDate,
          }),
        },
        token
      );
      setForecastPreview(res.forecast);
    } catch (err: any) {
      setError(err.message || 'Unable to generate AI demand forecast.');
    } finally {
      setForecastLoading(false);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveFoodName.trim()) {
      setError('Please choose a recipe or enter a food item.');
      return;
    }
    setError('');
    setCreating(true);
    try {
      const res = await apiRequest<{ plan: ProductionPlan }>(
        '/api/plans',
        {
          method: 'POST',
          body: JSON.stringify({
            recipeId: activeRecipe?.id ?? null,
            foodName: effectiveFoodName,
            targetQty,
            plannedDate,
            budgetLimit,
            sellingPricePerUnit: sellingPrice,
            overheadPerUnit: effectiveOverhead,
            customItems: scaledCustomItems,
            useAiForecast,
          }),
        },
        token
      );
      await onRefreshAll();
      setExpandedPlanId(res.plan.id);
      setForecastPreview(null);
    } catch (err: any) {
      setError(err.message || 'Failed to create production plan.');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenRegenerate = async (plan: ProductionPlan) => {
    const defaultReason =
      plan.feasibilityStatus === 'Insufficient Stock'
        ? 'insufficient_stock'
        : plan.feasibilityStatus === 'Over Budget'
          ? 'over_budget'
          : plan.feasibilityStatus === 'High Cost'
            ? 'cost_too_high'
            : 'quantity_too_high';

    setRegenPlan(plan);
    setRegenReason(defaultReason);
    setRegenLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ alternatives: AlternativePlanOption[] }>(
        `/api/plans/${plan.id}/regenerate`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: defaultReason, budgetLimit: plan.budgetLimit }),
        },
        token
      );
      setAlternatives(res.alternatives);
    } catch (err: any) {
      setError(err.message || 'Failed to generate alternative plans.');
    } finally {
      setRegenLoading(false);
    }
  };

  const handleRegenerateWithReason = async (reason: string) => {
    if (!regenPlan) return;
    setRegenReason(reason);
    setRegenLoading(true);
    try {
      const res = await apiRequest<{ alternatives: AlternativePlanOption[] }>(
        `/api/plans/${regenPlan.id}/regenerate`,
        {
          method: 'POST',
          body: JSON.stringify({ reason, budgetLimit: regenPlan.budgetLimit }),
        },
        token
      );
      setAlternatives(res.alternatives);
    } catch (err: any) {
      setError(err.message || 'Failed to regenerate alternatives.');
    } finally {
      setRegenLoading(false);
    }
  };

  const handleApplyAlternative = async (alt: AlternativePlanOption) => {
    if (!regenPlan) return;
    setApplyingAlt(true);
    try {
      await apiRequest(
        `/api/plans/${regenPlan.id}/apply-alternative`,
        {
          method: 'PUT',
          body: JSON.stringify({
            targetQty: alt.targetQty,
            budgetLimit: regenPlan.budgetLimit,
            label: alt.label,
          }),
        },
        token
      );
      await onRefreshAll();
      setExpandedPlanId(regenPlan.id);
      setRegenPlan(null);
      setAlternatives([]);
    } catch (err: any) {
      setError(err.message || 'Failed to apply alternative plan.');
    } finally {
      setApplyingAlt(false);
    }
  };

  const handleDeletePlan = async (planId: number) => {
    try {
      await apiRequest(`/api/plans/${planId}`, { method: 'DELETE' }, token);
      await onRefreshAll();
    } catch (err: any) {
      setError(err.message || 'Failed to delete plan.');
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: AI Production Planner Builder */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              AI Production Planner
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Forecast customer demand with AI, then verify raw ingredient stock, RM cost, and
              deterministic feasibility rules.
            </p>
          </div>

          <form onSubmit={handleCreatePlan} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Food Product / Recipe
              </label>
              <select
                value={selectedRecipeId}
                onChange={(e) => handleRecipeChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.yieldUnit} · {formatMoney(r.defaultSellingPrice, currency)})
                  </option>
                ))}
                <option value="custom">Custom Food Item (Forecast Only)</option>
              </select>
            </div>

            {selectedRecipeId === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Custom Food Name
                </label>
                <input
                  type="text"
                  required
                  value={customFoodName}
                  onChange={(e) => setCustomFoodName(e.target.value)}
                  placeholder="e.g. Kek Batik Salted Caramel"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
            )}

            {activeVariant && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Saiz & Anggaran Harga Pasaran
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {activeVariant.tiers.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => handleTierSelect(tier)}
                      className={`rounded-md border px-2.5 py-1.5 text-[11px] transition-colors cursor-pointer ${
                        tier.id === selectedTierId
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-950 font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {tier.label} · {currency} {tier.minPrice}–{tier.maxPrice}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Target Quantity
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={targetQty}
                  onChange={(e) => setTargetQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Production Date
                </label>
                <input
                  type="date"
                  required
                  value={plannedDate}
                  onChange={(e) => setPlannedDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Batch Budget ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={budgetLimit}
                  onChange={(e) => setBudgetLimit(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Selling Price / Unit ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.10"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useAiForecast}
                onChange={(e) => setUseAiForecast(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Include AI demand forecast & recommendation when saving plan</span>
            </label>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={handlePreviewSvm}
                disabled={svmLoading}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Cpu className="h-3.5 w-3.5 text-emerald-700" />
                <span>{svmLoading ? 'Predicting...' : 'SVM Cost Predict'}</span>
              </button>
              <button
                type="button"
                onClick={handlePreviewForecast}
                disabled={forecastLoading}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                <span>{forecastLoading ? 'Forecasting...' : 'AI Demand'}</span>
              </button>
              <button
                type="submit"
                disabled={creating}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <span>{creating ? 'Generating Plan...' : 'Generate & Save Plan'}</span>
              </button>
            </div>
          </form>

          {svmPreview && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  SVM Prediction · {svmPreview.svcClassification} ({svmPreview.svcConfidencePct}%)
                </span>
                {svmPreview.optimalLowCostQty !== targetQty && (
                  <button
                    type="button"
                    onClick={() => setTargetQty(svmPreview.optimalLowCostQty)}
                    className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-900 cursor-pointer"
                  >
                    Use optimal {svmPreview.optimalLowCostQty}u
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-md bg-white border border-slate-200 p-2.5">
                  <p className="text-slate-500">SVR Predicted Cost</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {formatMoney(svmPreview.predictedTotalCost, currency)}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatMoney(svmPreview.predictedUnitCost, currency)} / unit
                  </p>
                </div>
                <div className="rounded-md bg-white border border-slate-200 p-2.5">
                  <p className="text-slate-500">Projected Profit</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-emerald-700 tabular-nums">
                    {formatMoney(svmPreview.projectedProfit, currency)}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                    Margin {svmPreview.predictedMarginPct}%
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">{svmPreview.recommendation}</p>
            </div>
          )}

          {forecastPreview && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-900">
                  AI Demand Forecast · {forecastPreview.confidenceLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setTargetQty(forecastPreview.recommendedQty)}
                  className="text-xs font-semibold text-emerald-800 underline hover:text-emerald-950 cursor-pointer"
                >
                  Apply {forecastPreview.recommendedQty} units
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-md bg-white border border-emerald-100 p-2.5">
                  <p className="text-slate-500">Predicted Demand</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {forecastPreview.predictedDemand} units
                  </p>
                </div>
                <div className="rounded-md bg-white border border-emerald-100 p-2.5">
                  <p className="text-slate-500">Recommended Qty</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-emerald-700 tabular-nums">
                    {forecastPreview.recommendedQty} units
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">{forecastPreview.rationale}</p>
              {forecastPreview.demandDrivers.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-600">
                  {forecastPreview.demandDrivers.map((d, idx) => (
                    <li key={idx}>· {d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Right: Saved Production Plans & Feasibility Ledger */}
        <div className="xl:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Production Plans & Feasibility Status
              </h3>
              <p className="text-xs text-slate-500">
                Rule-based stock & budget classification. Regenerate alternatives on constrained
                batches.
              </p>
            </div>
          </div>

          {plans.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">No production plans yet</p>
              <p className="text-xs text-slate-500">
                Select a recipe on the left to calculate raw ingredients, cost, and feasibility.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {plans.map((plan) => {
                const isExpanded = expandedPlanId === plan.id;
                const needsRegen =
                  plan.status === 'planned' && plan.feasibilityStatus !== 'Feasible';
                const estRevenue = plan.targetQty * plan.sellingPricePerUnit;
                const estProfit = estRevenue - plan.estimatedTotalCost;

                return (
                  <div
                    key={plan.id}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                  >
                    <div className="p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h4 className="font-display text-base font-semibold text-slate-900">
                              {plan.foodName}
                            </h4>
                            <FeasibilityBadge status={plan.feasibilityStatus} />
                          </div>
                          <p className="text-xs text-slate-500 tabular-nums">
                            Date: {plan.plannedDate} · Target: {plan.targetQty} units · AI Demand:{' '}
                            {plan.predictedDemand} units · Status: {plan.status}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                            {formatMoney(plan.estimatedTotalCost, currency)}
                          </p>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            {formatMoney(plan.costPerUnit, currency)} / unit
                          </p>
                        </div>
                      </div>

                      {/* Rule Classification Reasons */}
                      <div className="mt-3 space-y-1 text-xs text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100">
                        {plan.feasibilityReasons.map((reason, idx) => (
                          <p key={idx}>· {reason}</p>
                        ))}
                        {plan.aiRationale && (
                          <p className="text-slate-500 pt-1 border-t border-slate-200/70 mt-1.5">
                            Forecast note: {plan.aiRationale}
                          </p>
                        )}
                      </div>

                      {/* Actions Row */}
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedPlanId(isExpanded ? null : plan.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="h-3.5 w-3.5" />
                                <span>Hide Ingredients</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-3.5 w-3.5" />
                                <span>
                                  Ingredients ({plan.ingredientsSnapshot.length})
                                </span>
                              </>
                            )}
                          </button>

                          {plan.status === 'planned' && (
                            <button
                              type="button"
                              onClick={() => handleOpenRegenerate(plan)}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                needsRegen
                                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Regenerate Alternative</span>
                            </button>
                          )}

                          {plan.status === 'planned' && (
                            <button
                              type="button"
                              onClick={() => onLogActualFromPlan(plan)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 text-emerald-800 bg-emerald-50 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              <span>Log Actual</span>
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeletePlan(plan.id)}
                          aria-label={`Delete plan ${plan.foodName}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Ingredient & Margin Table */}
                    {isExpanded && (
                      <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div>
                            <p className="text-slate-500">Ingredient Cost</p>
                            <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                              {formatMoney(plan.estimatedIngredientCost, currency)}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">Overhead & Packaging</p>
                            <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                              {formatMoney(plan.estimatedOverheadCost, currency)}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">Projected Revenue</p>
                            <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                              {formatMoney(estRevenue, currency)}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">Estimated Profit</p>
                            <p
                              className={`font-mono font-semibold tabular-nums mt-0.5 ${
                                estProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {formatMoney(estProfit, currency)}
                            </p>
                          </div>
                        </div>

                        {plan.ingredientsSnapshot.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                                <tr>
                                  <th className="py-2.5 px-3 font-semibold">Ingredient</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">Required</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">In Stock</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">Est. Cost</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {plan.ingredientsSnapshot.map((ing, i) => (
                                  <tr key={i}>
                                    <td className="py-2 px-3 font-medium text-slate-900">
                                      {ing.ingredientName}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                      {formatQty(ing.requiredQty, ing.unit)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                      {formatQty(ing.availableQty, ing.unit)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                                      {formatMoney(ing.totalCost, currency)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-medium">
                                      {ing.stockState === 'insufficient' ? (
                                        <span className="text-red-700">
                                          Short {formatQty(ing.shortfallQty, ing.unit)}
                                        </span>
                                      ) : ing.stockState === 'low_after' ? (
                                        <span className="text-amber-700">Low after batch</span>
                                      ) : (
                                        <span className="text-emerald-700">Sufficient</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Regeneration Engine Modal / Panel */}
      {regenPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Regeneration Engine · {regenPlan.foodName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Current plan: {regenPlan.targetQty} units ({formatMoney(regenPlan.estimatedTotalCost, currency)} ·{' '}
                  {regenPlan.feasibilityStatus}). Choose a constraint reason to generate viable
                  alternatives.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegenPlan(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>

            {/* Regeneration Reason Selector */}
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'insufficient_stock', label: 'Insufficient Ingredients' },
                { id: 'over_budget', label: 'Over Budget Ceiling' },
                { id: 'cost_too_high', label: 'Production Cost Too High' },
                { id: 'quantity_too_high', label: 'Batch Quantity Too Large' },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleRegenerateWithReason(r.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                    regenReason === r.id
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {regenLoading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Calculating optimal alternative batches...
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {alternatives.map((alt) => (
                  <div
                    key={alt.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-slate-900">
                          {alt.label}
                        </h4>
                      </div>
                      <FeasibilityBadge status={alt.feasibilityStatus} />
                      <p className="text-xs text-slate-600">{alt.strategy}</p>

                      <div className="border-t border-slate-200 pt-2.5 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">New Quantity</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {alt.targetQty} units
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Total Cost</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatMoney(alt.estimatedTotalCost, currency)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Cost / Unit</span>
                          <span className="font-mono text-slate-700 tabular-nums">
                            {formatMoney(alt.costPerUnit, currency)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Est. Profit</span>
                          <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatMoney(alt.projectedProfit, currency)}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-600 bg-white rounded-md border border-slate-200 p-2">
                        {alt.recommendationNote}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={applyingAlt}
                      onClick={() => handleApplyAlternative(alt)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Apply This Plan</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
