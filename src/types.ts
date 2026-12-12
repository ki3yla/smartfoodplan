export type FeasibilityStatus =
  | 'Feasible'
  | 'Moderate'
  | 'High Cost'
  | 'Insufficient Stock'
  | 'Over Budget';

export interface UserProfile {
  id: number;
  email: string;
  fullName: string;
  businessName: string;
  businessType: string;
  currency: string;
  defaultBudget: number;
  isDemo?: boolean;
  createdAt: string;
}

export interface Ingredient {
  id: number;
  userId: number;
  name: string;
  category: string;
  unit: string;
  stockQty: number;
  minStockQty: number;
  costPerUnit: number;
  packSize: number;
  packPrice: number;
  supplier: string;
  updatedAt: string;
}

export interface StockMovement {
  id: number;
  userId: number;
  ingredientId: number;
  ingredientName: string;
  changeQty: number;
  unit: string;
  movementType: 'purchase' | 'production' | 'adjustment' | 'receipt_scan' | 'wastage';
  unitCost: number;
  totalCost: number;
  reference: string;
  notes: string;
  createdAt: string;
}

export interface RecipeItem {
  id?: number;
  recipeId?: number;
  ingredientId: number | null;
  ingredientName: string;
  qtyPerUnit: number;
  unit: string;
}

export interface Recipe {
  id: number;
  userId: number;
  name: string;
  category: string;
  yieldUnit: string;
  overheadPerUnit: number;
  defaultSellingPrice: number;
  prepNotes: string;
  items: RecipeItem[];
  createdAt: string;
}

export interface PlanIngredientRequirement {
  ingredientId: number | null;
  ingredientName: string;
  unit: string;
  qtyPerUnit: number;
  requiredQty: number;
  availableQty: number;
  minStockQty: number;
  unitCost: number;
  totalCost: number;
  shortfallQty: number;
  remainingAfterPlan: number;
  stockState: 'ok' | 'low_after' | 'insufficient';
}

export interface ProductionPlan {
  id: number;
  userId: number;
  recipeId: number | null;
  foodName: string;
  targetQty: number;
  recommendedQty: number;
  plannedDate: string;
  budgetLimit: number;
  sellingPricePerUnit: number;
  estimatedIngredientCost: number;
  estimatedOverheadCost: number;
  estimatedTotalCost: number;
  costPerUnit: number;
  predictedDemand: number;
  aiRationale: string;
  feasibilityStatus: FeasibilityStatus;
  feasibilityReasons: string[];
  ingredientsSnapshot: PlanIngredientRequirement[];
  status: 'planned' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface AlternativePlanOption {
  id: string;
  label: string;
  strategy: string;
  targetQty: number;
  estimatedIngredientCost: number;
  estimatedOverheadCost: number;
  estimatedTotalCost: number;
  costPerUnit: number;
  projectedRevenue: number;
  projectedProfit: number;
  feasibilityStatus: FeasibilityStatus;
  feasibilityReasons: string[];
  ingredientsSnapshot: PlanIngredientRequirement[];
  recommendationNote: string;
}

export interface ProductionLog {
  id: number;
  userId: number;
  planId: number | null;
  foodName: string;
  plannedQty: number;
  actualQty: number;
  wastageQty: number;
  actualCost: number;
  actualRevenue: number;
  notes: string;
  loggedDate: string;
  createdAt: string;
}

export interface ScannedReceiptItem {
  rawName: string;
  matchedIngredientId: number | null;
  ingredientName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
  addToInventory: boolean;
}

export interface ReceiptRecord {
  id: number;
  userId: number;
  vendorName: string;
  receiptDate: string;
  totalAmount: number;
  items: ScannedReceiptItem[];
  appliedToStock: boolean;
  createdAt: string;
}

export interface BudgetSetting {
  id: number;
  userId: number;
  name: string;
  period: 'daily' | 'weekly' | 'monthly';
  amountLimit: number;
  active: boolean;
  createdAt: string;
}

export interface DashboardSummary {
  totalPlans: number;
  activePlans: number;
  completedPlans: number;
  totalEstimatedCost: number;
  totalPredictedDemand: number;
  totalActualProduced: number;
  totalActualCost: number;
  stockSummary: {
    total: number;
    healthy: number;
    low: number;
    critical: number;
  };
  lowStockAlerts: Ingredient[];
  recentActivities: Array<{
    id: string;
    type: 'plan' | 'log' | 'stock' | 'receipt';
    title: string;
    detail: string;
    amount?: number;
    timestamp: string;
  }>;
  costSeries: Array<{
    label: string;
    plannedCost: number;
    actualCost: number;
    plannedQty: number;
    actualQty: number;
  }>;
  topIngredientsByValue: Array<{
    name: string;
    value: number;
    stockQty: number;
    unit: string;
  }>;
}
