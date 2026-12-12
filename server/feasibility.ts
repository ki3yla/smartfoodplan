import type {
  AlternativePlanOption,
  FeasibilityStatus,
  Ingredient,
  PlanIngredientRequirement,
  RecipeItem,
} from '../src/types.ts';

export interface EvaluatePlanInput {
  targetQty: number;
  overheadPerUnit: number;
  sellingPricePerUnit: number;
  budgetLimit: number;
  recipeItems: RecipeItem[];
  inventory: Ingredient[];
  avgHistoricalCostPerUnit?: number;
}

export interface EvaluatedPlanResult {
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

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function evaluateProductionPlan(input: EvaluatePlanInput): EvaluatedPlanResult {
  const qty = Math.max(1, Math.round(input.targetQty));
  const invById = new Map<number, Ingredient>();
  const invByName = new Map<string, Ingredient>();

  for (const ing of input.inventory) {
    invById.set(ing.id, ing);
    invByName.set(ing.name.trim().toLowerCase(), ing);
  }

  let ingredientCost = 0;
  const snapshot: PlanIngredientRequirement[] = [];
  const insufficientReasons: string[] = [];
  const lowAfterReasons: string[] = [];

  for (const item of input.recipeItems) {
    const matched =
      (item.ingredientId != null ? invById.get(item.ingredientId) : undefined) ||
      invByName.get(item.ingredientName.trim().toLowerCase());

    const requiredQty = round2(item.qtyPerUnit * qty);
    const availableQty = matched ? round2(matched.stockQty) : 0;
    const minStockQty = matched ? round2(matched.minStockQty) : 0;
    const unitCost = matched ? matched.costPerUnit : 0;
    const totalCost = round2(requiredQty * unitCost);
    const shortfallQty = round2(Math.max(0, requiredQty - availableQty));
    const remainingAfterPlan = round2(availableQty - requiredQty);

    let stockState: 'ok' | 'low_after' | 'insufficient' = 'ok';
    if (!matched || shortfallQty > 0) {
      stockState = 'insufficient';
      insufficientReasons.push(
        `${item.ingredientName}: need ${requiredQty}${item.unit}, available ${availableQty}${item.unit} (short ${shortfallQty}${item.unit})`
      );
    } else if (remainingAfterPlan <= minStockQty) {
      stockState = 'low_after';
      lowAfterReasons.push(
        `${item.ingredientName} drops to ${remainingAfterPlan}${item.unit} (reorder threshold ${minStockQty}${item.unit})`
      );
    }

    ingredientCost += totalCost;
    snapshot.push({
      ingredientId: matched ? matched.id : item.ingredientId,
      ingredientName: matched ? matched.name : item.ingredientName,
      unit: matched ? matched.unit : item.unit,
      qtyPerUnit: item.qtyPerUnit,
      requiredQty,
      availableQty,
      minStockQty,
      unitCost,
      totalCost,
      shortfallQty,
      remainingAfterPlan,
      stockState,
    });
  }

  const estimatedIngredientCost = round2(ingredientCost);
  const estimatedOverheadCost = round2(Math.max(0, input.overheadPerUnit) * qty);
  const estimatedTotalCost = round2(estimatedIngredientCost + estimatedOverheadCost);
  const costPerUnit = round2(estimatedTotalCost / qty);
  const projectedRevenue = round2(Math.max(0, input.sellingPricePerUnit) * qty);
  const projectedProfit = round2(projectedRevenue - estimatedTotalCost);
  const profitMarginPct =
    projectedRevenue > 0 ? round2((projectedProfit / projectedRevenue) * 100) : 0;

  // Deterministic Rule-Based Feasibility Classification
  const reasons: string[] = [];
  let feasibilityStatus: FeasibilityStatus = 'Feasible';

  const isOverBudget = input.budgetLimit > 0 && estimatedTotalCost > input.budgetLimit;
  const isHighCost =
    (input.sellingPricePerUnit > 0 && costPerUnit > input.sellingPricePerUnit * 0.72) ||
    (input.avgHistoricalCostPerUnit &&
      input.avgHistoricalCostPerUnit > 0 &&
      costPerUnit > input.avgHistoricalCostPerUnit * 1.25);

  if (insufficientReasons.length > 0) {
    feasibilityStatus = 'Insufficient Stock';
    reasons.push(...insufficientReasons);
    if (isOverBudget) {
      reasons.push(
        `Also exceeds budget ceiling of RM ${input.budgetLimit.toFixed(2)} by RM ${(estimatedTotalCost - input.budgetLimit).toFixed(2)}.`
      );
    }
  } else if (isOverBudget) {
    feasibilityStatus = 'Over Budget';
    reasons.push(
      `Estimated cost RM ${estimatedTotalCost.toFixed(2)} exceeds budget ceiling RM ${input.budgetLimit.toFixed(2)} (+RM ${(estimatedTotalCost - input.budgetLimit).toFixed(2)}).`
    );
  } else if (isHighCost) {
    feasibilityStatus = 'High Cost';
    if (input.sellingPricePerUnit > 0 && costPerUnit > input.sellingPricePerUnit * 0.72) {
      reasons.push(
        `Unit cost RM ${costPerUnit.toFixed(2)} consumes ${round2((costPerUnit / input.sellingPricePerUnit) * 100)}% of selling price RM ${input.sellingPricePerUnit.toFixed(2)} (margin ${profitMarginPct}% < 28% target).`
      );
    }
    if (
      input.avgHistoricalCostPerUnit &&
      input.avgHistoricalCostPerUnit > 0 &&
      costPerUnit > input.avgHistoricalCostPerUnit * 1.25
    ) {
      reasons.push(
        `Unit cost RM ${costPerUnit.toFixed(2)} is >25% above historical average RM ${input.avgHistoricalCostPerUnit.toFixed(2)}.`
      );
    }
  } else if (
    lowAfterReasons.length > 0 ||
    (input.budgetLimit > 0 && estimatedTotalCost > input.budgetLimit * 0.85) ||
    (input.sellingPricePerUnit > 0 && profitMarginPct < 38)
  ) {
    feasibilityStatus = 'Moderate';
    if (lowAfterReasons.length > 0) {
      reasons.push(...lowAfterReasons);
    }
    if (input.budgetLimit > 0 && estimatedTotalCost > input.budgetLimit * 0.85) {
      reasons.push(
        `Uses ${round2((estimatedTotalCost / input.budgetLimit) * 100)}% of budget ceiling (RM ${input.budgetLimit.toFixed(2)}).`
      );
    }
    if (input.sellingPricePerUnit > 0 && profitMarginPct < 38) {
      reasons.push(
        `Gross margin is ${profitMarginPct}% (healthy target is >= 38%).`
      );
    }
  } else {
    feasibilityStatus = 'Feasible';
    reasons.push('All required raw ingredients are in stock with safe buffer levels.');
    if (input.budgetLimit > 0) {
      reasons.push(
        `Within budget ceiling (RM ${estimatedTotalCost.toFixed(2)} / RM ${input.budgetLimit.toFixed(2)}).`
      );
    }
    if (input.sellingPricePerUnit > 0) {
      reasons.push(`Healthy projected gross margin of ${profitMarginPct}%.`);
    }
  }

  return {
    estimatedIngredientCost,
    estimatedOverheadCost,
    estimatedTotalCost,
    costPerUnit,
    projectedRevenue,
    projectedProfit,
    profitMarginPct,
    feasibilityStatus,
    feasibilityReasons: reasons,
    ingredientsSnapshot: snapshot,
  };
}

export function generateAlternativePlans(
  input: EvaluatePlanInput & { reason: string }
): AlternativePlanOption[] {
  const invById = new Map<number, Ingredient>();
  const invByName = new Map<string, Ingredient>();
  for (const ing of input.inventory) {
    invById.set(ing.id, ing);
    invByName.set(ing.name.trim().toLowerCase(), ing);
  }

  // 1. Compute max units possible with current stock
  let maxStockQty = input.targetQty;
  let safeBufferStockQty = input.targetQty;
  let unitIngredientCost = 0;

  for (const item of input.recipeItems) {
    const matched =
      (item.ingredientId != null ? invById.get(item.ingredientId) : undefined) ||
      invByName.get(item.ingredientName.trim().toLowerCase());
    if (item.qtyPerUnit > 0) {
      const avail = matched ? matched.stockQty : 0;
      const minKeep = matched ? matched.minStockQty : 0;
      const maxForItem = Math.floor(avail / item.qtyPerUnit);
      const safeForItem = Math.floor(Math.max(0, avail - minKeep) / item.qtyPerUnit);
      maxStockQty = Math.min(maxStockQty, maxForItem);
      safeBufferStockQty = Math.min(safeBufferStockQty, safeForItem);
      unitIngredientCost += item.qtyPerUnit * (matched ? matched.costPerUnit : 0);
    }
  }

  const totalUnitCost = unitIngredientCost + Math.max(0, input.overheadPerUnit);
  const budgetMaxQty =
    input.budgetLimit > 0 && totalUnitCost > 0
      ? Math.max(1, Math.floor((input.budgetLimit * 0.9) / totalUnitCost))
      : Math.max(1, Math.round(input.targetQty * 0.75));

  const options: AlternativePlanOption[] = [];
  const seenQtys = new Set<number>();

  const pushOption = (
    id: string,
    label: string,
    strategy: string,
    qty: number,
    note: string
  ) => {
    const clamped = Math.max(1, qty);
    if (seenQtys.has(clamped)) return;
    seenQtys.add(clamped);
    const evaluated = evaluateProductionPlan({
      ...input,
      targetQty: clamped,
    });
    options.push({
      id,
      label,
      strategy,
      targetQty: clamped,
      estimatedIngredientCost: evaluated.estimatedIngredientCost,
      estimatedOverheadCost: evaluated.estimatedOverheadCost,
      estimatedTotalCost: evaluated.estimatedTotalCost,
      costPerUnit: evaluated.costPerUnit,
      projectedRevenue: evaluated.projectedRevenue,
      projectedProfit: evaluated.projectedProfit,
      feasibilityStatus: evaluated.feasibilityStatus,
      feasibilityReasons: evaluated.feasibilityReasons,
      ingredientsSnapshot: evaluated.ingredientsSnapshot,
      recommendationNote: note,
    });
  };

  if (maxStockQty >= 1 && maxStockQty < input.targetQty) {
    pushOption(
      'alt-stock-max',
      'Zero-Purchase Stock Batch',
      'Matches maximum output achievable with current pantry inventory',
      maxStockQty,
      `Produces ${maxStockQty} units immediately without waiting for restock.`
    );
  }

  if (safeBufferStockQty >= 1 && safeBufferStockQty !== maxStockQty) {
    pushOption(
      'alt-stock-safe',
      'Safe Buffer Batch',
      'Keeps every ingredient above minimum reorder threshold',
      Math.min(safeBufferStockQty, budgetMaxQty),
      'Prevents emergency stockouts for your next production cycle.'
    );
  }

  if (input.budgetLimit > 0 && budgetMaxQty >= 1) {
    pushOption(
      'alt-budget-fit',
      'Budget-Fitted Batch (90% Cap)',
      'Scales quantity to stay comfortably inside your RM budget ceiling',
      Math.min(budgetMaxQty, Math.max(1, maxStockQty)),
      `Keeps total spend under RM ${(input.budgetLimit * 0.9).toFixed(2)} with 10% contingency reserve.`
    );
  }

  // Always offer a lean 65% and 80% batch if needed to reach 3 choices
  if (options.length < 3) {
    const leanQty = Math.max(1, Math.round(input.targetQty * 0.7));
    pushOption(
      'alt-lean',
      'Lean Demand-Aligned Batch',
      'Reduces batch size by 30% to minimize spoilage and upfront cash outlay',
      leanQty,
      'Lower working capital exposure while testing daily sell-through rate.'
    );
  }

  if (options.length < 3) {
    const splitQty = Math.max(1, Math.round(input.targetQty * 0.5));
    pushOption(
      'alt-split',
      'Two-Cycle Split Batch (50%)',
      'Splits production into two smaller fresh batches across consecutive days',
      splitQty,
      'Cuts upfront ingredient spend in half and keeps product fresher.'
    );
  }

  return options.slice(0, 3);
}
