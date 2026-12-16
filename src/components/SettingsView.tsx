import { useState } from 'react';
import { LogOut, Plus, RefreshCw, Shield, Trash2, Utensils } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import { matchKekBatikVariant } from '../lib/kekBatikCatalog';
import type { Ingredient, Recipe, RecipeItem, UserProfile } from '../types';

interface SettingsViewProps {
  token: string;
  user: UserProfile;
  ingredients: Ingredient[];
  recipes: Recipe[];
  onUserUpdated: (user: UserProfile) => void;
  onRefreshAll: () => Promise<void>;
  onLogout: () => void;
}

export function SettingsView({
  token,
  user,
  ingredients,
  recipes,
  onUserUpdated,
  onRefreshAll,
  onLogout,
}: SettingsViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [businessName, setBusinessName] = useState(user.businessName);
  const [businessType, setBusinessType] = useState(user.businessType);
  const [currency, setCurrency] = useState(user.currency);
  const [defaultBudget, setDefaultBudget] = useState(user.defaultBudget);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  // Add Recipe form
  const [recipeName, setRecipeName] = useState('');
  const [recipeCategory, setRecipeCategory] = useState('Signature Cake');
  const [yieldUnit, setYieldUnit] = useState('bekas');
  const [overheadPerUnit, setOverheadPerUnit] = useState(0.75);
  const [sellingPrice, setSellingPrice] = useState(15);
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>(
    ingredients[0]
      ? [
          {
            ingredientId: ingredients[0].id,
            ingredientName: ingredients[0].name,
            qtyPerUnit: 80,
            unit: ingredients[0].unit,
          },
        ]
      : []
  );
  const [savingRecipe, setSavingRecipe] = useState(false);
  const [syncingKekBatik, setSyncingKekBatik] = useState(false);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>(
        '/api/auth/profile',
        {
          method: 'PATCH',
          body: JSON.stringify({
            fullName,
            businessName,
            businessType,
            currency,
            defaultBudget,
          }),
        },
        token
      );
      onUserUpdated(res.user);
      setNotice('Business profile and currency preferences saved.');
    } catch (err: any) {
      setError(err.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setChangingPass(true);
    try {
      const res = await apiRequest<{ message: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        },
        token
      );
      setNotice(res.message);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: any) {
      setError(err.message || 'Failed to change password.');
    } finally {
      setChangingPass(false);
    }
  };

  const handleAddRecipeItem = () => {
    const first = ingredients[0];
    if (!first) return;
    setRecipeItems((prev) => [
      ...prev,
      {
        ingredientId: first.id,
        ingredientName: first.name,
        qtyPerUnit: 50,
        unit: first.unit,
      },
    ]);
  };

  const handleCreateRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeName.trim() || recipeItems.length === 0) return;
    setError('');
    setNotice('');
    setSavingRecipe(true);
    try {
      await apiRequest(
        '/api/recipes',
        {
          method: 'POST',
          body: JSON.stringify({
            name: recipeName,
            category: recipeCategory,
            yieldUnit,
            overheadPerUnit,
            defaultSellingPrice: sellingPrice,
            items: recipeItems,
          }),
        },
        token
      );
      await onRefreshAll();
      setRecipeName('');
      setNotice(`Added recipe "${recipeName}" to your catalog.`);
    } catch (err: any) {
      setError(err.message || 'Unable to create recipe.');
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleDeleteRecipe = async (id: number) => {
    await apiRequest(`/api/recipes/${id}`, { method: 'DELETE' }, token);
    await onRefreshAll();
  };

  const handleSyncKekBatik = async () => {
    setError('');
    setNotice('');
    setSyncingKekBatik(true);
    try {
      const res = await apiRequest<{ addedIngredients: number; syncedRecipes: number }>(
        '/api/recipes/sync-kek-batik',
        { method: 'POST' },
        token
      );
      await onRefreshAll();
      setNotice(
        `Synced 4 Kek Batik catalog (${res.syncedRecipes} recipe(s) updated, ${res.addedIngredients} ingredient(s) added).`
      );
    } catch (err: any) {
      setError(err.message || 'Unable to sync Kek Batik catalog.');
    } finally {
      setSyncingKekBatik(false);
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
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Profile & Business Settings */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                User Profile & Business Settings
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Owner Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Business Name
                </label>
                <input
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Food Business Type
              </label>
              <select
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option>Bakery & Kuih Tradisional</option>
                <option>Home-Based Pastry & Dessert</option>
                <option>Catering & Packed Meals</option>
                <option>Frozen Food & Ready-to-Cook</option>
                <option>Cafe & Beverage Kitchen</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Currency Setting
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="RM">RM (Malaysian Ringgit)</option>
                  <option value="SGD">SGD (Singapore Dollar)</option>
                  <option value="USD">USD (US Dollar)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Batch Budget ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="10"
                  value={defaultBudget}
                  onChange={(e) => setDefaultBudget(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {savingProfile ? 'Saving...' : 'Save Profile Settings'}
            </button>
          </form>

          {/* Security / Change Password */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-slate-600" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Account Security · Change Password
              </h3>
            </div>
            {user.isDemo ? (
              <p className="text-xs text-slate-500">
                Password updates are disabled in the shared Sample Bakery workspace. Register your
                own account to manage private credentials.
              </p>
            ) : (
              <form onSubmit={handleChangePassword} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={changingPass}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  {changingPass ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Recipe Catalog Manager */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Utensils className="h-4 w-4 text-emerald-700" />
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Product Recipes & BOM Catalog ({recipes.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Manage standard ingredient quantities per unit for the Planner & Cost Calculator
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSyncKekBatik}
              disabled={syncingKekBatik}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingKekBatik ? 'animate-spin' : ''}`} />
              <span>{syncingKekBatik ? 'Syncing...' : 'Sync 4 Kek Batik'}</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
            {recipes.map((r) => {
              const variant = matchKekBatikVariant(r.name);
              return (
                <div key={r.id} className="flex items-start justify-between px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 pr-3 space-y-0.5">
                    <p className="font-semibold text-slate-900">{r.name}</p>
                    <p className="text-slate-500">
                      {r.yieldUnit} · Price {formatMoney(r.defaultSellingPrice, currency)} ·{' '}
                      {r.items.length} ingredients
                    </p>
                    {variant && (
                      <p className="text-[11px] text-slate-500">
                        {variant.tiers
                          .map((t) => `${t.label}: ${currency} ${t.minPrice}–${t.maxPrice}`)
                          .join(' | ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteRecipe(r.id)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0 pt-0.5"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreateRecipe} className="space-y-3 border-t border-slate-200 pt-4">
            <h4 className="text-xs font-semibold text-slate-800">Add New Product Recipe</h4>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={recipeName}
                onChange={(e) => setRecipeName(e.target.value)}
                placeholder="Product name (e.g. Kek Batik Nestum)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={recipeCategory}
                onChange={(e) => setRecipeCategory(e.target.value)}
                placeholder="Category"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Yield Unit</label>
                <input
                  type="text"
                  value={yieldUnit}
                  onChange={(e) => setYieldUnit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Overhead ({currency})
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={overheadPerUnit}
                  onChange={(e) => setOverheadPerUnit(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Selling Price ({currency})
                </label>
                <input
                  type="number"
                  step="0.50"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-600">
                  Ingredients per 1 {yieldUnit}
                </span>
                <button
                  type="button"
                  onClick={handleAddRecipeItem}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Ingredient
                </button>
              </div>
              {recipeItems.map((it, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={it.ingredientId ?? ''}
                    onChange={(e) => {
                      const ing = ingredients.find((i) => i.id === Number(e.target.value));
                      if (!ing) return;
                      setRecipeItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                ingredientId: ing.id,
                                ingredientName: ing.name,
                                unit: ing.unit,
                              }
                            : row
                        )
                      );
                    }}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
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
                    value={it.qtyPerUnit}
                    onChange={(e) =>
                      setRecipeItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, qtyPerUnit: Number(e.target.value) || 0 } : row
                        )
                      )
                    }
                    className="w-20 rounded border border-slate-300 px-2 py-1.5 text-right font-mono text-xs tabular-nums"
                  />
                  <span className="font-mono text-xs text-slate-500 w-7">{it.unit}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRecipeItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={savingRecipe || ingredients.length === 0}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {savingRecipe ? 'Saving Recipe...' : 'Save Product Recipe'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
