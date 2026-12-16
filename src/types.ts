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
  dailyCapacityHours?: number | null;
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
  maxDailyCapacity?: number | null;
  prepHoursPerUnit?: number | null;
  shelfLifeDays?: number | null;
  shelfLifeIsEstimate?: boolean;
  shelfLifeNote?: string;
  fixedBatchOverhead?: number;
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
  planningHorizonDays?: number;
  demandSource?: 'wma' | 'manual_override' | 'cold_start' | 'manual';
  wmaBaselineQty?: number | null;
  estimatedFixedOverhead?: number;
  hasIncompleteCost?: boolean;
  constraintSummary?: Record<string, unknown>;
  recordSource?: 'user' | 'seed_demo';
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
  soldQty?: number | null;
  carryoverQty?: number | null;
  sampleConsumptionQty?: number | null;
  otherUnclassifiedQty?: number | null;
  costIsEstimated?: boolean;
  recordSource?: 'user' | 'seed_demo';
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

export type SavedLocationRole = 'kitchen' | 'supplier' | 'delivery' | 'bazaar';

export interface SavedLocation {
  id: number;
  userId: number;
  label: string;
  role: SavedLocationRole;
  placeId: string;
  placeName: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  notes: string;
  updatedAt: string;
}

export interface CostFactorImpact {
  id: string;
  factor: string;
  category: 'Material' | 'Operational' | 'Inventory' | 'Market';
  elasticityPct: number;
  impactWeightPct: number;
  currentMetric: string;
  riskLevel: 'Low' | 'Moderate' | 'High';
  finding: string;
}

export interface SvmModelMetrics {
  algorithm: string;
  kernel: string;
  trainingSamples: number;
  supportVectorsCount: number;
  cParam: number;
  epsilon: number;
  gamma: number;
  r2Score: number;
  mae: number;
  rmse: number;
  mapePct: number;
  classificationAccuracyPct: number;
}

export interface SvmCurvePoint {
  qty: number;
  svmPredictedCost: number;
  linearBaselineCost: number;
  costPerUnit: number;
  projectedProfit: number;
  withinBudget: boolean;
}

export interface SvmPredictionResult {
  foodName: string;
  targetQty: number;
  predictedTotalCost: number;
  predictedUnitCost: number;
  baselineTotalCost: number;
  baselineUnitCost: number;
  projectedRevenue: number;
  projectedProfit: number;
  predictedMarginPct: number;
  svcDecisionScore: number;
  svcClassification: 'Cost-Effective' | 'High-Cost / Constrained';
  svcConfidencePct: number;
  optimalLowCostQty: number;
  optimalTotalCost: number;
  optimalProfit: number;
  recommendation: string;
  curve: SvmCurvePoint[];
}

export interface EfficiencyMetrics {
  predictionAccuracyPct: number;
  avgCostVariancePct: number;
  actualWastageRatePct: number;
  baselineWastageRatePct: number;
  wastageSavedUnits: number;
  estimatedSavingsAmount: number;
  budgetAdherencePct: number;
  stockSafetyCoveragePct: number;
  avgGrossMarginPct: number;
  overallEfficiencyScorePct: number;
  planComparisons: Array<{
    id: number;
    foodName: string;
    date: string;
    plannedQty: number;
    actualQty: number;
    estimatedCost: number;
    actualCost: number;
    svmCostErrorPct: number;
    wastageQty: number;
    profit: number;
  }>;
}

export interface SvmOverviewResponse {
  modelMetrics: SvmModelMetrics;
  keyFactors: CostFactorImpact[];
  defaultPrediction: SvmPredictionResult | null;
  efficiency: EfficiencyMetrics;
}

