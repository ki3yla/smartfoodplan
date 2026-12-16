import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Calculator,
  ChefHat,
  ClipboardList,
  Cpu,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  Receipt,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { CalculatorView } from './components/CalculatorView';
import { CostAnalyzerView } from './components/CostAnalyzerView';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { PlannerView } from './components/PlannerView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ReceiptScannerView } from './components/ReceiptScannerView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { SupplyMapsView } from './components/SupplyMapsView';
import { SvmAnalyticsView } from './components/SvmAnalyticsView';
import { apiRequest } from './lib/api';
import type {
  BudgetSetting,
  DashboardSummary,
  Ingredient,
  ProductionLog,
  ProductionPlan,
  ReceiptRecord,
  Recipe,
  SavedLocation,
  StockMovement,
  UserProfile,
} from './types';

type NavTab =
  | 'dashboard'
  | 'planner'
  | 'svm'
  | 'inventory'
  | 'scanner'
  | 'calculator'
  | 'analyzer'
  | 'maps'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; Icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'planner', label: 'AI Planner', Icon: Sparkles },
  { id: 'svm', label: 'SVM & Efficiency', Icon: Cpu },
  { id: 'inventory', label: 'Ingredients & Stock', Icon: Package },
  { id: 'scanner', label: 'Receipt Scanner', Icon: Receipt },
  { id: 'calculator', label: 'Cost Calculator', Icon: Calculator },
  { id: 'analyzer', label: 'Cost & Budgets', Icon: BarChart3 },
  { id: 'maps', label: 'Maps & Routes', Icon: MapPin },
  { id: 'reports', label: 'Tracking & Reports', Icon: ClipboardList },
  { id: 'settings', label: 'Profile & Settings', Icon: Settings },
];

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [plans, setPlans] = useState<ProductionPlan[]>([]);
  const [logs, setLogs] = useState<ProductionLog[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [budgets, setBudgets] = useState<BudgetSetting[]>([]);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [mapInitialSearch, setMapInitialSearch] = useState<string | null>(null);

  const [restockTargetId, setRestockTargetId] = useState<number | null>(null);
  const [preselectedPlanForLog, setPreselectedPlanForLog] = useState<ProductionPlan | null>(null);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const refreshWorkspace = useCallback(async (authToken: string) => {
    setLoadingData(true);
    try {
      const [dashRes, ingRes, movRes, recRes, planRes, logRes, rcptRes, budRes, locRes] =
        await Promise.all([
          apiRequest<DashboardSummary>('/api/dashboard', {}, authToken),
          apiRequest<{ ingredients: Ingredient[] }>('/api/ingredients', {}, authToken),
          apiRequest<{ movements: StockMovement[] }>('/api/stock-movements', {}, authToken),
          apiRequest<{ recipes: Recipe[] }>('/api/recipes', {}, authToken),
          apiRequest<{ plans: ProductionPlan[] }>('/api/plans', {}, authToken),
          apiRequest<{ logs: ProductionLog[] }>('/api/logs', {}, authToken),
          apiRequest<{ receipts: ReceiptRecord[] }>('/api/receipts', {}, authToken),
          apiRequest<{ budgets: BudgetSetting[] }>('/api/budgets', {}, authToken),
          apiRequest<{ locations: SavedLocation[] }>('/api/locations', {}, authToken),
        ]);

      setDashboard(dashRes);
      setIngredients(ingRes.ingredients);
      setMovements(movRes.movements);
      setRecipes(recRes.recipes);
      setPlans(planRes.plans);
      setLogs(logRes.logs);
      setReceipts(rcptRes.receipts);
      setBudgets(budRes.budgets);
      setSavedLocations(locRes.locations);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      refreshWorkspace(token).catch(() => {});
    }
  }, [token, refreshWorkspace]);

  const handleAuthenticated = (newToken: string, loggedUser: UserProfile) => {
    setToken(newToken);
    setUser(loggedUser);
    setActiveTab('dashboard');
  };

  const handleLogout = async () => {
    if (token) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' }, token);
      } catch {
        // Clear client session state even if network request fails
      }
    }
    setToken(null);
    setUser(null);
    setDashboard(null);
  };

  if (!token || !user) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
        <OfflineIndicator />
      </>
    );
  }

  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const lowStockCount = ingredients.filter((i) => i.stockQty <= i.minStockQty).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white no-print">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white shrink-0">
            <ChefHat className="h-4 w-4" />
          </div>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Smart FoodPlan
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-emerald-50 text-emerald-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-700' : 'text-slate-400'}`}
                  />
                  <span className="truncate">{label}</span>
                </span>
                {id === 'inventory' && lowStockCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums">
                    {lowStockCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="border-t border-slate-200 p-4 space-y-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{user.businessName}</p>
            <p className="text-xs text-slate-500 truncate">
              {user.fullName} · {user.currency}
            </p>
          </div>
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-slate-950/50"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white">
                  <ChefHat className="h-4 w-4" />
                </div>
                <span className="font-display text-base font-bold text-slate-900">
                  Smart FoodPlan
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {NAV_ITEMS.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-emerald-50 text-emerald-900 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-slate-200 p-4 space-y-2.5">
              <PWAInstallButton />
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* Top Bar Contract: Breadcrumb + 1 Primary Action */}
        <header className="sticky top-0 z-30 h-12 sm:h-16 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden rounded-lg p-2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 truncate max-w-[200px]">
                {user.businessName}
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate">
                {activeNavItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('planner')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Plan</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 pb-20 sm:p-6 sm:pb-20 lg:p-8 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              summary={dashboard}
              currency={user.currency}
              loading={loadingData}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
              onQuickRestock={(ingId) => {
                setRestockTargetId(ingId);
                setActiveTab('inventory');
              }}
            />
          )}

          {activeTab === 'planner' && (
            <PlannerView
              token={token}
              currency={user.currency}
              defaultBudget={user.defaultBudget}
              recipes={recipes}
              ingredients={ingredients}
              plans={plans}
              onRefreshAll={() => refreshWorkspace(token)}
              onLogActualFromPlan={(plan) => {
                setPreselectedPlanForLog(plan);
                setActiveTab('reports');
              }}
            />
          )}

          {activeTab === 'svm' && (
            <SvmAnalyticsView
              token={token}
              currency={user.currency}
              defaultBudget={user.defaultBudget}
              recipes={recipes}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              token={token}
              currency={user.currency}
              ingredients={ingredients}
              movements={movements}
              initialRestockId={restockTargetId}
              onClearInitialRestock={() => setRestockTargetId(null)}
              onFindSupplierOnMap={(query) => {
                setMapInitialSearch(query);
                setActiveTab('maps');
              }}
              onRefreshAll={() => refreshWorkspace(token)}
            />
          )}

          {activeTab === 'scanner' && (
            <ReceiptScannerView
              token={token}
              currency={user.currency}
              ingredients={ingredients}
              receipts={receipts}
              onRefreshAll={() => refreshWorkspace(token)}
            />
          )}

          {activeTab === 'calculator' && (
            <CalculatorView
              token={token}
              currency={user.currency}
              defaultBudget={user.defaultBudget}
              recipes={recipes}
              ingredients={ingredients}
              onPlanSaved={() => refreshWorkspace(token)}
            />
          )}

          {activeTab === 'analyzer' && (
            <CostAnalyzerView
              token={token}
              currency={user.currency}
              plans={plans}
              budgets={budgets}
              onRefreshAll={() => refreshWorkspace(token)}
            />
          )}

          {activeTab === 'maps' && (
            <SupplyMapsView
              token={token}
              currency={user.currency}
              ingredients={ingredients}
              recipes={recipes}
              savedLocations={savedLocations}
              initialSearchQuery={mapInitialSearch}
              onClearInitialSearch={() => setMapInitialSearch(null)}
              onLocationsUpdated={(locs) => setSavedLocations(locs)}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              token={token}
              currency={user.currency}
              businessName={user.businessName}
              plans={plans}
              recipes={recipes}
              logs={logs}
              preselectedPlan={preselectedPlanForLog}
              onClearPreselected={() => setPreselectedPlanForLog(null)}
              onRefreshAll={() => refreshWorkspace(token)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              token={token}
              user={user}
              ingredients={ingredients}
              recipes={recipes}
              onUserUpdated={(updated) => setUser(updated)}
              onRefreshAll={() => refreshWorkspace(token)}
              onLogout={handleLogout}
            />
          )}
        </main>

        {/* Mobile Fixed Bottom Thumb-Zone Navigation (total sticky height 48+56 = 104px < 15% viewport) */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 border-t border-slate-200 bg-white/95 backdrop-blur-md grid grid-cols-5 items-center no-print"
        >
          {(
            [
              { id: 'dashboard', label: 'Home', Icon: LayoutDashboard },
              { id: 'planner', label: 'Planner', Icon: Sparkles },
              { id: 'inventory', label: 'Stock', Icon: Package },
              { id: 'scanner', label: 'Scan', Icon: Receipt },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium transition-colors ${
                  active ? 'text-emerald-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="mt-0.5 leading-none">{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium text-slate-500"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
            <span className="mt-0.5 leading-none">More</span>
          </button>
        </nav>
      </div>
      <OfflineIndicator />
    </div>
  );
}
