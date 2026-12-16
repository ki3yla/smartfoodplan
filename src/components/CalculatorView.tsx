import { useEffect, useState } from 'react';
import { Calculator, Plus, Save, Trash2 } from 'lucide-react';
import { apiRequest, formatMoney, formatQty, formatUnitCost } from '../lib/api';
import { matchKekBatikVariant, type KekBatikSizeTier } from '../lib/kekBatikCatalog';
import type {
  FeasibilityStatus,
  Ingredient,
  PlanIngredientRequirement,
  Recipe,
  RecipeItem,
} from '../types';
import { FeasibilityBadge } from './StatusBadge';

interface CalculatorViewProps {
  token: string;
  currency: string;
  defaultBudget: number;
  recipes: Recipe[];
  ingredients: Ingredient[];
  onPlanSaved: () => Promise<void>;
}

interface CalcResult {
  estimatedIngredientCost: number;
  estimatedOverheadCost: number;
  estimatedTotalCost: number;
  costPerUnit: number;
  projectedRevenue: number;
  projectedProfit: number;
  profitMarginPct: number;
  feasibilityStatus: FeasibilityStatus;
  feasibilityReasons: string[];
  ingredientsSnapshot: PlanIngredientRequirement[];
}

export function CalculatorView({
  token,
  currency,
  defaultBudget,
  recipes,
  ingredients,
  onPlanSaved,
}: CalculatorViewProps) {
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    recipes[0] ? String(recipes[0].id) : 'custom'
  );
  const [foodName, setFoodName] = useState<string>(
    recipes[0]?.name || 'Kek Batik Biasa / Klasik'
  );
  const [targetQty, setTargetQty] = useState<number>(50);
  const [overheadPerUnit, setOverheadPerUnit] = useState<number>(
    recipes[0]?.overheadPerUnit ?? 0.75
  );
  const [sellingPrice, setSellingPrice] = useState<number>(
    recipes[0]?.defaultSellingPrice ?? 15.0
  );
  const [budgetLimit, setBudgetLimit] = useState<number>(defaultBudget || 550);
  const [customItems, setCustomItems] = useState<RecipeItem[]>(
    recipes[0]?.items || []
  );
  const initialVariant = matchKekBatikVariant(recipes[0]?.name || '');
  const [selectedTierId, setSelectedTierId] = useState<string>(
    initialVariant?.tiers[0]?.id || ''
  );

  const [evaluation, setEvaluation] = useState<CalcResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  const selectedRecipe = recipes.find((r) => String(r.id) === selectedRecipeId);
  const activeKekBatikVariant =
    selectedRecipeId !== 'custom' && selectedRecipe
      ? matchKekBatikVariant(selectedRecipe.name)
      : undefined;
  const activeTier = activeKekBatikVariant?.tiers.find((t) => t.id === selectedTierId);

  const handleSelectRecipe = (id: string) => {
    setSelectedRecipeId(id);
    setSavedNotice('');
    if (id === 'custom') {
      setFoodName('Custom Batch');
      setSelectedTierId('');
      return;
    }
    const rec = recipes.find((r) => String(r.id) === id);
    if (rec) {
      setFoodName(rec.name);
      setOverheadPerUnit(rec.overheadPerUnit);
      setSellingPrice(rec.defaultSellingPrice);
      setCustomItems(rec.items);
      const variant = matchKekBatikVariant(rec.name);
      setSelectedTierId(variant?.tiers[0]?.id || '');
    }
  };

  const handleSelectSizeTier = (tier: KekBatikSizeTier) => {
    if (!selectedRecipe || !activeKekBatikVariant) return;
    setSelectedTierId(tier.id);
    setSavedNotice('');
    setSellingPrice(tier.suggestedPrice);
    setOverheadPerUnit(tier.overheadPerUnit);
    setFoodName(
      tier.scaleFactor === 1 ? selectedRecipe.name : `${selectedRecipe.name} (${tier.label})`
    );
    setCustomItems(
      selectedRecipe.items.map((item) => ({
        ...item,
        qtyPerUnit: item.ingredientName.toLowerCase().includes('bekas')
          ? 1
          : item.unit === 'pcs'
            ? Math.max(1, Math.round(item.qtyPerUnit * tier.scaleFactor))
            : Number((item.qtyPerUnit * tier.scaleFactor).toFixed(1)),
      }))
    );
  };

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await apiRequest<{ evaluation: CalcResult }>(
          '/api/calculator/evaluate',
          {
            method: 'POST',
            body: JSON.stringify({
              recipeId: selectedRecipeId === 'custom' ? null : Number(selectedRecipeId),
              targetQty: Math.max(1, targetQty),
              overheadPerUnit,
              sellingPricePerUnit: sellingPrice,
              budgetLimit,
              customItems,
            }),
          },
          token
        );
        if (active) setEvaluation(res.evaluation);
      } catch {
        // Ignore transient calc errors while typing
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [selectedRecipeId, targetQty, overheadPerUnit, sellingPrice, budgetLimit, customItems, token]);

  const handleAddRow = () => {
    const first = ingredients[0];
    setCustomItems((prev) => [
      ...prev,
      {
        ingredientId: first?.id ?? null,
        ingredientName: first?.name || 'Biskut Marie',
        qtyPerUnit: 50,
        unit: first?.unit || 'g',
      },
    ]);
  };

  const handleSaveAsPlan = async () => {
    setError('');
    setSavedNotice('');
    setSaving(true);
    try {
      await apiRequest(
        '/api/plans',
        {
          method: 'POST',
          body: JSON.stringify({
            recipeId: selectedRecipeId === 'custom' ? null : Number(selectedRecipeId),
            foodName,
            targetQty,
            plannedDate: new Date().toISOString().slice(0, 10),
            budgetLimit,
            sellingPricePerUnit: sellingPrice,
            overheadPerUnit,
            customItems,
            useAiForecast: false,
          }),
        },
        token
      );
      await onPlanSaved();
      setSavedNotice(`Saved "${foodName}" (${targetQty} units) to your Production Plans.`);
    } catch (err: any) {
      setError(err.message || 'Unable to save calculation as plan.');
    } finally {
      setSaving(false);
    }
  };

  const breakEvenUnits =
    evaluation && sellingPrice > overheadPerUnit && evaluation.estimatedTotalCost > 0
      ? Math.ceil(evaluation.estimatedTotalCost / sellingPrice)
      : 0;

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
      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {savedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Calculator Inputs & Recipe Ratios */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Production & Cost Calculator
              </h2>
              <p className="text-xs text-slate-500">
                Simulate any batch size (e.g. 50 bekas Kek Batik) to compute raw quantities, RM
                cost, and margin.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Recipe Preset
              </label>
              <select
                value={selectedRecipeId}
                onChange={(e) => handleSelectRecipe(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                <option value="custom">Custom Recipe Simulation</option>
              </select>
            </div>

            {selectedRecipeId === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Product Name
                </label>
                <input
                  type="text"
                  value={foodName}
                  onChange={(e) => setFoodName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            )}

            {activeKekBatikVariant && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Saiz & Anggaran Harga Pasaran (Malaysia)
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {activeKekBatikVariant.description}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {activeKekBatikVariant.tiers.map((tier) => {
                    const isSelected = tier.id === selectedTierId;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => handleSelectSizeTier(tier)}
                        className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-950 font-semibold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate pr-2">{tier.label}</span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0 text-slate-700">
                          {currency} {tier.minPrice}–{tier.maxPrice} (cadangan {currency}{' '}
                          {tier.suggestedPrice})
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="border-t border-slate-200 pt-2 space-y-1 text-[11px] text-slate-600">
                  {activeKekBatikVariant.layersSummary.map((layer) => (
                    <p key={layer.layer}>
                      <span className="font-semibold text-slate-800">{layer.layer}:</span>{' '}
                      {layer.ingredientsText}
                    </p>
                  ))}
                  <p className="text-slate-500">{activeKekBatikVariant.optionalNotes}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Batch Quantity (units)
                </label>
                <input
                  type="number"
                  min={1}
                  value={targetQty}
                  onChange={(e) => setTargetQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold text-slate-900 tabular-nums"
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                />
                {activeTier && (
                  <p
                    className={`mt-1 font-mono text-[11px] tabular-nums ${
                      sellingPrice < activeTier.minPrice
                        ? 'text-amber-700'
                        : sellingPrice > activeTier.maxPrice
                          ? 'text-slate-600'
                          : 'text-emerald-700'
                    }`}
                  >
                    Pasaran: {currency} {activeTier.minPrice}–{activeTier.maxPrice}
                    {sellingPrice < activeTier.minPrice
                      ? ' (di bawah julat)'
                      : sellingPrice > activeTier.maxPrice
                        ? ' (atas julat)'
                        : ' (dalam julat)'}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Overhead / Unit ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.05"
                  value={overheadPerUnit}
                  onChange={(e) => setOverheadPerUnit(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Budget Limit ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="10"
                  value={budgetLimit}
                  onChange={(e) => setBudgetLimit(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
            </div>

            {/* Editable Ingredient Per-Unit Ratios */}
            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  Ingredient Ratios (per 1 unit)
                </span>
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Row
                </button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {customItems.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={row.ingredientId ?? ''}
                      onChange={(e) => {
                        const ing = ingredients.find((i) => i.id === Number(e.target.value));
                        if (!ing) return;
                        setCustomItems((prev) =>
                          prev.map((it, i) =>
                            i === idx
                              ? {
                                  ...it,
                                  ingredientId: ing.id,
                                  ingredientName: ing.name,
                                  unit: ing.unit,
                                }
                              : it
                          )
                        );
                      }}
                      className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      {ingredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0.01}
                      step="0.1"
                      value={row.qtyPerUnit}
                      onChange={(e) =>
                        setCustomItems((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, qtyPerUnit: Number(e.target.value) || 0 } : it
                          )
                        )
                      }
                      className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-right font-mono text-xs tabular-nums"
                    />
                    <span className="font-mono text-xs text-slate-500 w-8">{row.unit}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Real-Time Calculation Results */}
        <div className="xl:col-span-7 space-y-5">
          {evaluation && (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Simulation Summary · {targetQty} {foodName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Break-even point: {breakEvenUnits} units sold at{' '}
                      {formatMoney(sellingPrice, currency)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <FeasibilityBadge status={evaluation.feasibilityStatus} />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveAsPlan}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saving ? 'Saving...' : 'Save as Plan'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-slate-500">Raw Materials</p>
                    <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                      {formatMoney(evaluation.estimatedIngredientCost, currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Total Production Cost</p>
                    <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                      {formatMoney(evaluation.estimatedTotalCost, currency)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatMoney(evaluation.costPerUnit, currency)} / unit
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Projected Revenue</p>
                    <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                      {formatMoney(evaluation.projectedRevenue, currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Estimated Profit</p>
                    <p
                      className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                        evaluation.projectedProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatMoney(evaluation.projectedProfit, currency)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      Margin: {evaluation.profitMarginPct}%
                    </p>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
                  {evaluation.feasibilityReasons.map((r, i) => (
                    <p key={i}>· {r}</p>
                  ))}
                </div>
              </div>

              {/* Required Ingredients Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h4 className="font-display text-sm font-semibold text-slate-900">
                    Ingredient Quantities & Cost Breakdown ({targetQty} units)
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Ingredient</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Per Unit</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Total Needed</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Unit Price</th>
                        <th className="py-2.5 px-4 font-semibold text-right">In Stock</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Cost ({currency})</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {evaluation.ingredientsSnapshot.map((item, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            {item.ingredientName}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-slate-600 tabular-nums">
                            {formatQty(item.qtyPerUnit, item.unit)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatQty(item.requiredQty, item.unit)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-slate-500 tabular-nums">
                            {formatUnitCost(item.unitCost, currency, item.unit)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-slate-600 tabular-nums">
                            {formatQty(item.availableQty, item.unit)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatMoney(item.totalCost, currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-medium">
                            {item.shortfallQty > 0 ? (
                              <span className="text-red-700">
                                Buy {formatQty(item.shortfallQty, item.unit)}
                              </span>
                            ) : (
                              <span className="text-emerald-700">OK</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
