import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  DollarSign,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, formatMoney, formatQty, formatUnitCost } from '../lib/api';
import type {
  Ingredient,
  LiveStockCheckResult,
  LiveStockSnapshot,
  StockMovement,
} from '../types';
import { SmartRestockPanel } from './SmartRestockPanel';
import { StockLevelLabel } from './StatusBadge';

interface InventoryViewProps {
  token: string;
  currency: string;
  defaultBudget: number;
  ingredients: Ingredient[];
  movements: StockMovement[];
  initialRestockId?: number | null;
  onClearInitialRestock?: () => void;
  onRefreshAll: () => Promise<void>;
}

interface PriceDraftRow {
  packSize: string;
  packPrice: string;
  costPerUnit: string;
  pricingMode: 'pack' | 'unit';
  dirty: boolean;
}

export function InventoryView({
  token,
  currency,
  defaultBudget,
  ingredients,
  movements,
  initialRestockId,
  onClearInitialRestock,
  onRefreshAll,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<'stock' | 'history' | 'restock'>('stock');
  const [filterStatus, setFilterStatus] = useState<'all' | 'low' | 'healthy'>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshingLive, setRefreshingLive] = useState(false);

  // Real-time AI Stock Check state
  const [aiCheckLoading, setAiCheckLoading] = useState(false);
  const [aiCheckResult, setAiCheckResult] = useState<LiveStockCheckResult | null>(null);
  const [aiCheckSnapshot, setAiCheckSnapshot] = useState<LiveStockSnapshot | null>(null);
  const [aiCheckSignature, setAiCheckSignature] = useState('');

  // Inline Quick Price Editor state
  const [priceEditMode, setPriceEditMode] = useState(false);
  const [priceDrafts, setPriceDrafts] = useState<Record<number, PriceDraftRow>>({});
  const [savingPrices, setSavingPrices] = useState(false);

  // Add/Edit Ingredient modal (string-backed numeric inputs for smooth decimal entry)
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('Dry Goods');
  const [formUnit, setFormUnit] = useState('g');
  const [formStockQty, setFormStockQty] = useState('1000');
  const [formMinQty, setFormMinQty] = useState('500');
  const [formPricingMode, setFormPricingMode] = useState<'pack' | 'unit'>('pack');
  const [formPackSize, setFormPackSize] = useState('500');
  const [formPackPrice, setFormPackPrice] = useState('12.00');
  const [formUnitCost, setFormUnitCost] = useState('0.0240');
  const [formSupplier, setFormSupplier] = useState('');

  // Quick Stock Adjust / Restock / Usage modal
  const [adjustIng, setAdjustIng] = useState<Ingredient | null>(null);
  const [adjustMode, setAdjustMode] = useState<'purchase' | 'production' | 'wastage'>('purchase');
  const [adjustQty, setAdjustQty] = useState('500');
  const [adjustTotalPaid, setAdjustTotalPaid] = useState('');
  const [adjustUpdatePrice, setAdjustUpdatePrice] = useState(true);
  const [adjustRef, setAdjustRef] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');

  useEffect(() => {
    if (initialRestockId) {
      const target = ingredients.find((i) => i.id === initialRestockId);
      if (target) {
        setAdjustIng(target);
        setAdjustMode('purchase');
        setAdjustQty(String(target.packSize || 500));
        setAdjustTotalPaid(target.packPrice ? target.packPrice.toFixed(2) : '');
        setAdjustUpdatePrice(true);
        setAdjustRef('RESTOCK');
        setAdjustNotes('Restocking low inventory item');
      }
      onClearInitialRestock?.();
    }
  }, [initialRestockId, ingredients, onClearInitialRestock]);

  const enterPriceEditMode = () => {
    const drafts: Record<number, PriceDraftRow> = {};
    for (const ing of ingredients) {
      drafts[ing.id] = {
        packSize: String(ing.packSize),
        packPrice: ing.packPrice.toFixed(2),
        costPerUnit: String(Number(ing.costPerUnit.toFixed(6))),
        pricingMode: 'pack',
        dirty: false,
      };
    }
    setPriceDrafts(drafts);
    setPriceEditMode(true);
    setActiveTab('stock');
    setError('');
    setNotice('');
  };

  const updatePriceDraft = (
    id: number,
    field: 'packSize' | 'packPrice' | 'costPerUnit',
    value: string
  ) => {
    setPriceDrafts((prev) => {
      const current = prev[id];
      if (!current) return prev;
      const next: PriceDraftRow = { ...current, [field]: value, dirty: true };
      const sizeNum = Math.max(0.0001, Number(next.packSize) || 0);

      if (field === 'costPerUnit') {
        next.pricingMode = 'unit';
        const cpuNum = Math.max(0, Number(value) || 0);
        if (sizeNum > 0 && Number.isFinite(cpuNum)) {
          next.packPrice = (cpuNum * sizeNum).toFixed(2);
        }
      } else {
        next.pricingMode = 'pack';
        const priceNum = Math.max(0, Number(next.packPrice) || 0);
        if (sizeNum > 0 && Number.isFinite(priceNum)) {
          next.costPerUnit = String(Number((priceNum / sizeNum).toFixed(6)));
        }
      }
      return { ...prev, [id]: next };
    });
  };

  const dirtyPriceCount = Object.values(priceDrafts).filter((d) => d.dirty).length;

  const handleSaveAllPrices = async () => {
    const updates = Object.entries(priceDrafts)
      .filter(([, draft]) => draft.dirty)
      .map(([idStr, draft]) => ({
        id: Number(idStr),
        packSize: Math.max(0.0001, Number(draft.packSize) || 1),
        packPrice: Math.max(0, Number(draft.packPrice) || 0),
        costPerUnit: Math.max(0, Number(draft.costPerUnit) || 0),
        pricingMode: draft.pricingMode,
      }));

    if (updates.length === 0) {
      setPriceEditMode(false);
      return;
    }

    setError('');
    setNotice('');
    setSavingPrices(true);
    try {
      await apiRequest(
        '/api/ingredients/prices',
        {
          method: 'PATCH',
          body: JSON.stringify({ updates }),
        },
        token
      );
      await onRefreshAll();
      setPriceEditMode(false);
      setNotice(`Updated exact prices for ${updates.length} ingredient(s).`);
    } catch (err: any) {
      setError(err.message || 'Failed to save exact ingredient prices.');
    } finally {
      setSavingPrices(false);
    }
  };

  const openCreateForm = () => {
    setEditingIng(null);
    setFormName('');
    setFormCategory('Dry Goods');
    setFormUnit('g');
    setFormStockQty('1000');
    setFormMinQty('500');
    setFormPricingMode('pack');
    setFormPackSize('500');
    setFormPackPrice('12.00');
    setFormUnitCost('0.024');
    setFormSupplier('');
    setShowForm(true);
  };

  const openEditForm = (ing: Ingredient) => {
    setEditingIng(ing);
    setFormName(ing.name);
    setFormCategory(ing.category);
    setFormUnit(ing.unit);
    setFormStockQty(String(ing.stockQty));
    setFormMinQty(String(ing.minStockQty));
    setFormPricingMode('pack');
    setFormPackSize(String(ing.packSize));
    setFormPackPrice(ing.packPrice.toFixed(2));
    setFormUnitCost(String(Number(ing.costPerUnit.toFixed(6))));
    setFormSupplier(ing.supplier);
    setShowForm(true);
  };

  const handleFormPackChange = (nextSizeStr: string, nextPriceStr: string) => {
    setFormPackSize(nextSizeStr);
    setFormPackPrice(nextPriceStr);
    const s = Number(nextSizeStr);
    const p = Number(nextPriceStr);
    if (s > 0 && Number.isFinite(p) && p >= 0) {
      setFormUnitCost(String(Number((p / s).toFixed(6))));
    }
  };

  const handleFormUnitCostChange = (nextCpuStr: string) => {
    setFormUnitCost(nextCpuStr);
    const s = Number(formPackSize);
    const cpu = Number(nextCpuStr);
    if (s > 0 && Number.isFinite(cpu) && cpu >= 0) {
      setFormPackPrice((cpu * s).toFixed(2));
    }
  };

  const numericPackSize = Math.max(0.0001, Number(formPackSize) || 1);
  const numericPackPrice = Math.max(0, Number(formPackPrice) || 0);
  const numericUnitCost =
    formPricingMode === 'unit'
      ? Math.max(0, Number(formUnitCost) || 0)
      : Number((numericPackPrice / numericPackSize).toFixed(6));

  const handleSaveIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const payload = {
        name: formName,
        category: formCategory,
        unit: formUnit,
        stockQty: Math.max(0, Number(formStockQty) || 0),
        minStockQty: Math.max(0, Number(formMinQty) || 0),
        packSize: numericPackSize,
        packPrice: numericPackPrice,
        costPerUnit: numericUnitCost,
        pricingMode: formPricingMode,
        supplier: formSupplier,
      };
      if (editingIng) {
        await apiRequest(
          `/api/ingredients/${editingIng.id}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          },
          token
        );
      } else {
        await apiRequest(
          '/api/ingredients',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
          token
        );
      }
      await onRefreshAll();
      setShowForm(false);
      setNotice(`Saved "${formName.trim()}" (${formatUnitCost(numericUnitCost, currency, formUnit)}).`);
    } catch (err: any) {
      setError(err.message || 'Failed to save ingredient.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(adjustQty);
    if (!adjustIng || !Number.isFinite(qtyNum) || qtyNum <= 0) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const signedDelta = adjustMode === 'purchase' ? Math.abs(qtyNum) : -Math.abs(qtyNum);
      await apiRequest(
        `/api/ingredients/${adjustIng.id}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify({
            deltaQty: signedDelta,
            movementType: adjustMode,
            reference: adjustRef,
            notes: adjustNotes,
            ...(adjustMode === 'purchase' && adjustTotalPaid.trim() !== ''
              ? {
                  purchaseTotalCost: Math.max(0, Number(adjustTotalPaid) || 0),
                  updatePrice: adjustUpdatePrice,
                }
              : {}),
          }),
        },
        token
      );
      await onRefreshAll();
      setAdjustIng(null);
    } catch (err: any) {
      setError(err.message || 'Failed to adjust stock.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteIngredient = async (id: number) => {
    try {
      await apiRequest(`/api/ingredients/${id}`, { method: 'DELETE' }, token);
      await onRefreshAll();
    } catch (err: any) {
      setError(err.message || 'Unable to delete ingredient.');
    }
  };

  const filteredIngredients = ingredients.filter((ing) => {
    const matchesSearch =
      ing.name.toLowerCase().includes(search.toLowerCase()) ||
      ing.category.toLowerCase().includes(search.toLowerCase()) ||
      ing.supplier.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filterStatus === 'low') return ing.stockQty <= ing.minStockQty;
    if (filterStatus === 'healthy') return ing.stockQty > ing.minStockQty;
    return true;
  });

  const filteredMovements = movements.filter(
    (m) =>
      m.ingredientName.toLowerCase().includes(search.toLowerCase()) ||
      m.notes.toLowerCase().includes(search.toLowerCase()) ||
      m.reference.toLowerCase().includes(search.toLowerCase())
  );

  const dataSignature = ingredients
    .map((i) => `${i.id}:${i.stockQty}:${i.minStockQty}:${i.packPrice}:${i.costPerUnit}`)
    .join('|');
  const outOfStockCount = ingredients.filter((i) => i.stockQty <= 0).length;
  const lowCount = ingredients.filter((i) => i.stockQty > 0 && i.stockQty <= i.minStockQty).length;
  const healthyCount = ingredients.filter((i) => i.stockQty > i.minStockQty).length;
  const totalStockValue = ingredients.reduce((sum, i) => sum + i.stockQty * i.costPerUnit, 0);
  const isAiCheckStale = Boolean(
    aiCheckResult && aiCheckSignature && aiCheckSignature !== dataSignature
  );

  const handleRefreshLiveData = async () => {
    setError('');
    setRefreshingLive(true);
    try {
      await onRefreshAll();
      setNotice('Inventory refreshed from live database.');
    } catch (err: any) {
      setError(err.message || 'Unable to refresh live inventory data.');
    } finally {
      setRefreshingLive(false);
    }
  };

  const handleRunAiStockCheck = async () => {
    setError('');
    setNotice('');
    setAiCheckLoading(true);
    try {
      await onRefreshAll();
      const res = await apiRequest<{
        check: LiveStockCheckResult;
        snapshot: LiveStockSnapshot;
        dataSignature: string;
      }>(
        '/api/inventory/live-check',
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
        token
      );
      setAiCheckResult(res.check);
      setAiCheckSnapshot(res.snapshot);
      setAiCheckSignature(res.dataSignature || dataSignature);
    } catch (err: any) {
      setError(err.message || 'Unable to run real-time AI stock check.');
    } finally {
      setAiCheckLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Dismiss notice"
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'stock'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Raw Ingredients ({ingredients.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setPriceEditMode(false);
                setActiveTab('history');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Stock History ({movements.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setPriceEditMode(false);
                setError('');
                setActiveTab('restock');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'restock'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
              <span>Smart Restock</span>
            </button>
          </div>

          {activeTab === 'stock' && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'low', label: 'Low / Critical' },
                { id: 'healthy', label: 'Healthy' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterStatus(f.id as 'all' | 'low' | 'healthy')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    filterStatus === f.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeTab !== 'restock' && (
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ingredient or supplier..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            {activeTab === 'stock' && (
              <button
                type="button"
                onClick={handleRunAiStockCheck}
                disabled={aiCheckLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="h-4 w-4" />
                <span>{aiCheckLoading ? 'Checking...' : 'AI Stock Check'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRefreshLiveData}
              disabled={refreshingLive}
              title="Refresh from database"
              aria-label="Refresh from database"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${refreshingLive ? 'animate-spin' : ''}`} />
            </button>

            {activeTab === 'stock' && ingredients.length > 0 && !priceEditMode && (
              <button
                type="button"
                onClick={enterPriceEditMode}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <DollarSign className="h-4 w-4 text-emerald-700" />
                <span>Edit Exact Prices</span>
              </button>
            )}

            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add Ingredient</span>
            </button>
          </div>
        )}
      </div>

      {/* Live Inventory Summary Strip */}
      {activeTab === 'stock' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Tracked Ingredients</p>
            <p className="mt-0.5 font-display text-xl font-bold text-slate-900 tabular-nums">
              {ingredients.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Healthy Stock</p>
            <p className="mt-0.5 font-display text-xl font-bold text-emerald-700 tabular-nums">
              {healthyCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Low / Out of Stock</p>
            <p className="mt-0.5 font-display text-xl font-bold text-rose-700 tabular-nums">
              {lowCount + outOfStockCount}
              {outOfStockCount > 0 && (
                <span className="ml-1.5 text-xs font-medium text-rose-600">
                  ({outOfStockCount} empty)
                </span>
              )}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Total Stock Value</p>
            <p className="mt-0.5 font-display text-xl font-bold text-slate-900 tabular-nums">
              {formatMoney(totalStockValue, currency)}
            </p>
          </div>
        </div>
      )}

      {/* Real-Time AI Stock Check Card */}
      {activeTab === 'stock' && aiCheckResult && (
        <div
          className={`rounded-xl border p-4 space-y-3 ${
            aiCheckResult.overall_health === 'critical'
              ? 'border-rose-200 bg-rose-50/50'
              : aiCheckResult.overall_health === 'attention'
                ? 'border-amber-200 bg-amber-50/50'
                : 'border-emerald-200 bg-emerald-50/50'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                    aiCheckResult.overall_health === 'critical'
                      ? 'border-rose-300 bg-rose-100 text-rose-800'
                      : aiCheckResult.overall_health === 'attention'
                        ? 'border-amber-300 bg-amber-100 text-amber-900'
                        : 'border-emerald-300 bg-emerald-100 text-emerald-900'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  {aiCheckResult.overall_health === 'critical'
                    ? 'Critical Stock'
                    : aiCheckResult.overall_health === 'attention'
                      ? 'Needs Attention'
                      : 'Healthy'}
                </span>
                <span className="text-xs font-bold text-slate-900">AI Live Stock Check</span>
                {aiCheckSnapshot && (
                  <span className="text-[11px] text-slate-500">
                    ({aiCheckSnapshot.totalItems} items · {aiCheckSnapshot.activePlansCount} active
                    plan{aiCheckSnapshot.activePlansCount === 1 ? '' : 's'})
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-800 leading-relaxed">{aiCheckResult.headline}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isAiCheckStale && (
                <button
                  type="button"
                  onClick={handleRunAiStockCheck}
                  disabled={aiCheckLoading}
                  className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  Stock changed — Check again
                </button>
              )}
              <button
                type="button"
                onClick={() => setAiCheckResult(null)}
                aria-label="Close AI Stock Check"
                className="rounded-md p-1 text-slate-500 hover:bg-white/80 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {aiCheckResult.urgent_actions.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {aiCheckResult.urgent_actions.map((action, idx) => (
                <div
                  key={`${action.ingredient_name}-${idx}`}
                  className="rounded-lg border border-white/80 bg-white p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {action.ingredient_name}
                    </span>
                    <span
                      className={`text-[10px] font-semibold uppercase ${
                        action.severity === 'critical'
                          ? 'text-rose-700'
                          : action.severity === 'warning'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {action.severity}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">{action.issue}</p>
                  <p className="text-[11px] font-medium text-emerald-800">
                    {action.recommended_action}
                  </p>
                </div>
              ))}
            </div>
          )}

          {(aiCheckResult.cost_saving_tips.length > 0 || aiCheckResult.substitutes.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {aiCheckResult.cost_saving_tips.length > 0 && (
                <div className="rounded-lg bg-white/80 border border-slate-200/70 p-3">
                  <p className="text-[11px] font-semibold text-slate-900 mb-1.5">
                    Cost-Saving Tips
                  </p>
                  <ul className="space-y-1 text-[11px] text-slate-700 list-disc pl-4">
                    {aiCheckResult.cost_saving_tips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
              {aiCheckResult.substitutes.length > 0 && (
                <div className="rounded-lg bg-white/80 border border-slate-200/70 p-3">
                  <p className="text-[11px] font-semibold text-slate-900 mb-1.5">
                    Local Substitutes
                  </p>
                  <ul className="space-y-1 text-[11px] text-slate-700">
                    {aiCheckResult.substitutes.map((sub, i) => (
                      <li key={i}>
                        <span className="font-semibold text-slate-900">{sub.for_ingredient}</span>{' '}
                        → {sub.local_substitute}{' '}
                        <span className="text-slate-500">({sub.saving_note})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Inline Price Editor Banner */}
      {priceEditMode && activeTab === 'stock' && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-emerald-950">
            <span className="font-semibold">Exact Price Editor Active:</span> Edit{' '}
            <span className="font-semibold">Pack Price</span>,{' '}
            <span className="font-semibold">Pack Size</span>, or exact{' '}
            <span className="font-semibold">Unit Cost</span> inline — values sync automatically and
            apply to all recipes and plans.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPriceEditMode(false)}
              disabled={savingPrices}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAllPrices}
              disabled={savingPrices}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {savingPrices
                  ? 'Saving...'
                  : dirtyPriceCount > 0
                    ? `Save ${dirtyPriceCount} Price(s)`
                    : 'Done'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Main Ledger */}
      {activeTab === 'stock' ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {filteredIngredients.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800">No ingredients match your filter</p>
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Add First Ingredient
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Ingredient</th>
                    <th className="py-3 px-4 font-semibold">Category & Supplier</th>
                    <th className="py-3 px-4 font-semibold text-right">Current Stock</th>
                    {!priceEditMode && (
                      <th className="py-3 px-4 font-semibold text-right">Min Reorder</th>
                    )}
                    <th className="py-3 px-4 font-semibold text-right">
                      {priceEditMode ? `Pack Price (${currency}) / Size` : 'Pack Price'}
                    </th>
                    <th className="py-3 px-4 font-semibold text-right">
                      Unit Cost ({currency}/unit)
                    </th>
                    {!priceEditMode && <th className="py-3 px-4 font-semibold">Status</th>}
                    {!priceEditMode && (
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredIngredients.map((ing) => {
                    const draft = priceDrafts[ing.id];
                    return (
                      <tr
                        key={ing.id}
                        className={
                          priceEditMode && draft?.dirty
                            ? 'bg-emerald-50/40'
                            : 'hover:bg-slate-50/70'
                        }
                      >
                        <td className="py-3 px-4 font-semibold text-slate-900">{ing.name}</td>
                        <td className="py-3 px-4 text-slate-600">
                          {ing.category} · {ing.supplier || 'General'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatQty(ing.stockQty, ing.unit)}
                        </td>
                        {!priceEditMode && (
                          <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums">
                            {formatQty(ing.minStockQty, ing.unit)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                          {priceEditMode && draft ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                aria-label={`${ing.name} pack price`}
                                value={draft.packPrice}
                                onChange={(e) =>
                                  updatePriceDraft(ing.id, 'packPrice', e.target.value)
                                }
                                className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                              />
                              <span className="text-slate-400">/</span>
                              <input
                                type="number"
                                min={0.01}
                                step="0.01"
                                aria-label={`${ing.name} pack size`}
                                value={draft.packSize}
                                onChange={(e) =>
                                  updatePriceDraft(ing.id, 'packSize', e.target.value)
                                }
                                className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                              />
                              <span className="text-slate-500 w-7 text-left">{ing.unit}</span>
                            </div>
                          ) : (
                            <>
                              {formatMoney(ing.packPrice, currency)} /{' '}
                              {formatQty(ing.packSize, ing.unit)}
                            </>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                          {priceEditMode && draft ? (
                            <div className="inline-flex items-center justify-end gap-1">
                              <input
                                type="number"
                                min={0}
                                step="0.0001"
                                aria-label={`${ing.name} exact unit cost`}
                                value={draft.costPerUnit}
                                onChange={(e) =>
                                  updatePriceDraft(ing.id, 'costPerUnit', e.target.value)
                                }
                                className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                              />
                              <span className="text-slate-500 text-[11px]">/{ing.unit}</span>
                            </div>
                          ) : (
                            formatUnitCost(ing.costPerUnit, currency, ing.unit)
                          )}
                        </td>
                        {!priceEditMode && (
                          <td className="py-3 px-4">
                            <StockLevelLabel
                              stockQty={ing.stockQty}
                              minStockQty={ing.minStockQty}
                            />
                          </td>
                        )}
                        {!priceEditMode && (
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustIng(ing);
                                  setAdjustMode('purchase');
                                  setAdjustQty(String(ing.packSize || 500));
                                  setAdjustTotalPaid(
                                    ing.packPrice ? ing.packPrice.toFixed(2) : ''
                                  );
                                  setAdjustUpdatePrice(true);
                                  setAdjustRef('');
                                  setAdjustNotes('');
                                }}
                                title="Adjust / Restock / Log Usage"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <ArrowDownUp className="h-3.5 w-3.5" />
                                <span>Adjust</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditForm(ing)}
                                aria-label={`Edit ${ing.name}`}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteIngredient(ing.id)}
                                aria-label={`Delete ${ing.name}`}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === 'restock' ? (
        <SmartRestockPanel
          token={token}
          currency={currency}
          defaultBudget={defaultBudget}
          lowStockCount={lowCount + outOfStockCount}
          dataSignature={dataSignature}
          onError={(msg) => setError(msg)}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {filteredMovements.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No stock movement records found yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Date</th>
                    <th className="py-3 px-4 font-semibold">Ingredient</th>
                    <th className="py-3 px-4 font-semibold">Movement</th>
                    <th className="py-3 px-4 font-semibold text-right">Qty Change</th>
                    <th className="py-3 px-4 font-semibold text-right">Value ({currency})</th>
                    <th className="py-3 px-4 font-semibold">Reference & Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {m.createdAt.slice(0, 10)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{m.ingredientName}</td>
                      <td className="py-3 px-4 capitalize text-slate-700">
                        {m.movementType.replace('_', ' ')}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                          m.changeQty >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {m.changeQty >= 0 ? '+' : ''}
                        {formatQty(m.changeQty, m.unit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                        {formatMoney(m.totalCost, currency)}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {m.reference ? `${m.reference} · ` : ''}
                        {m.notes || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Ingredient Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-base font-bold text-slate-900">
                {editingIng ? `Update ${editingIng.name}` : 'Add Raw Ingredient'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveIngredient} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ingredient Name
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Serbuk Koko"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option>Dry Goods</option>
                    <option>Dairy & Fats</option>
                    <option>Chocolate & Cocoa</option>
                    <option>Fresh Produce</option>
                    <option>Packaging</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
                  <select
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="g">g (grams)</option>
                    <option value="ml">ml (milliliters)</option>
                    <option value="pcs">pcs (pieces)</option>
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                    <option value="tin">tin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Current Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={formStockQty}
                    onChange={(e) => setFormStockQty(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Min Threshold
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={formMinQty}
                    onChange={(e) => setFormMinQty(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Pricing Method Selector */}
              <div className="space-y-3 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800">
                    Exact Price Input Method
                  </label>
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setFormPricingMode('pack')}
                      className={`rounded-md px-2.5 py-1 cursor-pointer ${
                        formPricingMode === 'pack'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Pack Price
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormPricingMode('unit')}
                      className={`rounded-md px-2.5 py-1 cursor-pointer ${
                        formPricingMode === 'unit'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Exact Unit Cost
                    </button>
                  </div>
                </div>

                {formPricingMode === 'pack' ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Purchase Pack Size ({formUnit})
                        </label>
                        <input
                          type="number"
                          min={0.01}
                          step="0.01"
                          required
                          value={formPackSize}
                          onChange={(e) => handleFormPackChange(e.target.value, formPackPrice)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Exact Pack Price ({currency})
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          required
                          value={formPackPrice}
                          onChange={(e) => handleFormPackChange(formPackSize, e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                    {(formUnit === 'g' || formUnit === 'ml') && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span>Quick pack size:</span>
                        {[250, 300, 500, 1000].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleFormPackChange(String(preset), formPackPrice)}
                            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 cursor-pointer"
                          >
                            {preset === 1000
                              ? `1 ${formUnit === 'g' ? 'kg' : 'L'} (1000 ${formUnit})`
                              : `${preset} ${formUnit}`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Exact Cost per {formUnit} ({currency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.0001"
                        required
                        value={formUnitCost}
                        onChange={(e) => handleFormUnitCostChange(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Reference Pack Size ({formUnit})
                      </label>
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        required
                        value={formPackSize}
                        onChange={(e) => {
                          setFormPackSize(e.target.value);
                          const s = Number(e.target.value);
                          const cpu = Number(formUnitCost);
                          if (s > 0 && Number.isFinite(cpu)) {
                            setFormPackPrice((cpu * s).toFixed(2));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
                <input
                  type="text"
                  value={formSupplier}
                  onChange={(e) => setFormSupplier(e.target.value)}
                  placeholder="e.g. Bake With Yen"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 text-xs text-slate-700 font-mono tabular-nums flex flex-wrap items-center justify-between gap-2">
                <span>Unit cost: {formatUnitCost(numericUnitCost, currency, formUnit)}</span>
                <span className="text-slate-500">
                  Pack: {formatMoney(numericPackPrice, currency)} / {formatQty(numericPackSize, formUnit)}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingIng ? 'Save Changes' : 'Add Ingredient'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustIng && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Adjust Stock · {adjustIng.name}
                </h3>
                <p className="font-mono text-xs text-slate-500 mt-0.5 tabular-nums">
                  Current: {formatQty(adjustIng.stockQty, adjustIng.unit)} ·{' '}
                  {formatUnitCost(adjustIng.costPerUnit, currency, adjustIng.unit)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustIng(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleAdjustStock} className="space-y-4">
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
                {[
                  { id: 'purchase', label: '+ Restock' },
                  { id: 'production', label: '- Usage' },
                  { id: 'wastage', label: '- Wastage' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAdjustMode(m.id as 'purchase' | 'production' | 'wastage')}
                    className={`rounded-md py-1.5 text-xs font-semibold cursor-pointer ${
                      adjustMode === m.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantity ({adjustIng.unit})
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>

              {adjustMode === 'purchase' && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Exact Total Paid ({currency}) — Optional
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={adjustTotalPaid}
                      onChange={(e) => setAdjustTotalPaid(e.target.value)}
                      placeholder={`e.g. ${((Number(adjustQty) || 0) * adjustIng.costPerUnit).toFixed(2)}`}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adjustUpdatePrice}
                      onChange={(e) => setAdjustUpdatePrice(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Update ingredient unit cost from this purchase price</span>
                  </label>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reference (Optional)
                </label>
                <input
                  type="text"
                  value={adjustRef}
                  onChange={(e) => setAdjustRef(e.target.value)}
                  placeholder="e.g. INV-2041 or Kitchen Batch"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="Reason for stock movement"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustIng(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Recording...' : 'Confirm Movement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
