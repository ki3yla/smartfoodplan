import { useEffect, useState } from 'react';
import { ArrowDownUp, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest, formatMoney, formatQty } from '../lib/api';
import type { Ingredient, StockMovement } from '../types';
import { StockLevelLabel } from './StatusBadge';

interface InventoryViewProps {
  token: string;
  currency: string;
  ingredients: Ingredient[];
  movements: StockMovement[];
  initialRestockId?: number | null;
  onClearInitialRestock?: () => void;
  onRefreshAll: () => Promise<void>;
}

export function InventoryView({
  token,
  currency,
  ingredients,
  movements,
  initialRestockId,
  onClearInitialRestock,
  onRefreshAll,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<'stock' | 'history'>('stock');
  const [filterStatus, setFilterStatus] = useState<'all' | 'low' | 'healthy'>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Add/Edit Ingredient modal
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('Dry Goods');
  const [formUnit, setFormUnit] = useState('g');
  const [formStockQty, setFormStockQty] = useState<number>(0);
  const [formMinQty, setFormMinQty] = useState<number>(500);
  const [formPackSize, setFormPackSize] = useState<number>(500);
  const [formPackPrice, setFormPackPrice] = useState<number>(10);
  const [formSupplier, setFormSupplier] = useState('');

  // Quick Stock Adjust / Restock / Usage modal
  const [adjustIng, setAdjustIng] = useState<Ingredient | null>(null);
  const [adjustMode, setAdjustMode] = useState<'purchase' | 'production' | 'wastage'>('purchase');
  const [adjustQty, setAdjustQty] = useState<number>(500);
  const [adjustRef, setAdjustRef] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');

  useEffect(() => {
    if (initialRestockId) {
      const target = ingredients.find((i) => i.id === initialRestockId);
      if (target) {
        setAdjustIng(target);
        setAdjustMode('purchase');
        setAdjustQty(target.packSize || 500);
        setAdjustRef('RESTOCK');
        setAdjustNotes('Restocking low inventory item');
      }
      onClearInitialRestock?.();
    }
  }, [initialRestockId, ingredients, onClearInitialRestock]);

  const openCreateForm = () => {
    setEditingIng(null);
    setFormName('');
    setFormCategory('Dry Goods');
    setFormUnit('g');
    setFormStockQty(1000);
    setFormMinQty(500);
    setFormPackSize(500);
    setFormPackPrice(12);
    setFormSupplier('');
    setShowForm(true);
  };

  const openEditForm = (ing: Ingredient) => {
    setEditingIng(ing);
    setFormName(ing.name);
    setFormCategory(ing.category);
    setFormUnit(ing.unit);
    setFormStockQty(ing.stockQty);
    setFormMinQty(ing.minStockQty);
    setFormPackSize(ing.packSize);
    setFormPackPrice(ing.packPrice);
    setFormSupplier(ing.supplier);
    setShowForm(true);
  };

  const handleSaveIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        name: formName,
        category: formCategory,
        unit: formUnit,
        stockQty: formStockQty,
        minStockQty: formMinQty,
        packSize: formPackSize,
        packPrice: formPackPrice,
        supplier: formSupplier,
      };
      if (editingIng) {
        await apiRequest(`/api/ingredients/${editingIng.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        }, token);
      } else {
        await apiRequest('/api/ingredients', {
          method: 'POST',
          body: JSON.stringify(payload),
        }, token);
      }
      await onRefreshAll();
      setShowForm(false);
    } catch (err: any) {
      setError(err.message || 'Failed to save ingredient.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustIng || adjustQty <= 0) return;
    setError('');
    setSaving(true);
    try {
      const signedDelta = adjustMode === 'purchase' ? Math.abs(adjustQty) : -Math.abs(adjustQty);
      await apiRequest(
        `/api/ingredients/${adjustIng.id}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify({
            deltaQty: signedDelta,
            movementType: adjustMode,
            reference: adjustRef,
            notes: adjustNotes,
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
              onClick={() => setActiveTab('history')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Stock History ({movements.length})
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
                  onClick={() => setFilterStatus(f.id as any)}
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

        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ingredient or supplier..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add Ingredient</span>
          </button>
        </div>
      </div>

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
                    <th className="py-3 px-4 font-semibold text-right">Min Reorder</th>
                    <th className="py-3 px-4 font-semibold text-right">Pack Price</th>
                    <th className="py-3 px-4 font-semibold text-right">Unit Cost</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredIngredients.map((ing) => (
                    <tr key={ing.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{ing.name}</td>
                      <td className="py-3 px-4 text-slate-600">
                        {ing.category} · {ing.supplier || 'General'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatQty(ing.stockQty, ing.unit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums">
                        {formatQty(ing.minStockQty, ing.unit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                        {formatMoney(ing.packPrice, currency)} / {formatQty(ing.packSize, ing.unit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                        {currency} {ing.costPerUnit.toFixed(4)}
                      </td>
                      <td className="py-3 px-4">
                        <StockLevelLabel stockQty={ing.stockQty} minStockQty={ing.minStockQty} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustIng(ing);
                              setAdjustMode('purchase');
                              setAdjustQty(ing.packSize || 500);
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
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
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-5 shadow-xl">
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
                    onChange={(e) => setFormStockQty(Number(e.target.value) || 0)}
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
                    onChange={(e) => setFormMinQty(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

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
                    onChange={(e) => setFormPackSize(Math.max(0.01, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pack Price ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={formPackPrice}
                    onChange={(e) => setFormPackPrice(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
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

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 font-mono tabular-nums">
                Computed cost per {formUnit}: {currency}{' '}
                {(formPackPrice / Math.max(0.01, formPackSize)).toFixed(4)}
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
                  Current: {formatQty(adjustIng.stockQty, adjustIng.unit)}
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
                    onClick={() => setAdjustMode(m.id as any)}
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
                  onChange={(e) => setAdjustQty(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>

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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Notes
                </label>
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
