import { GoogleGenAI, Type } from '@google/genai';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface DemandForecastInput {
  foodName: string;
  targetQty: number;
  plannedDate: string;
  businessName: string;
  businessType: string;
  historicalLogs: Array<{
    foodName: string;
    plannedQty: number;
    actualQty: number;
    wastageQty: number;
    loggedDate: string;
  }>;
}

export interface DemandForecastOutput {
  predictedDemand: number;
  recommendedQty: number;
  confidenceLabel: string;
  demandDrivers: string[];
  rationale: string;
}

export async function forecastDemandWithAI(
  input: DemandForecastInput
): Promise<DemandForecastOutput> {
  const ai = getClient();

  const historySummary =
    input.historicalLogs.length > 0
      ? input.historicalLogs
          .slice(0, 10)
          .map(
            (l) =>
              `${l.loggedDate}: ${l.foodName} (Planned ${l.plannedQty}, Actual Sold/Produced ${l.actualQty}, Wastage ${l.wastageQty})`
          )
          .join('\n')
      : 'No past production logs recorded yet for this product.';

  const prompt = `
You are a production demand analyst for a small Malaysian food business.
Business: ${input.businessName} (${input.businessType})
Product: ${input.foodName}
Target Production Quantity requested by owner: ${input.targetQty} units
Planned Production Date: ${input.plannedDate}

Recent Historical Production & Sales Performance:
${historySummary}

Analyze the day of week for ${input.plannedDate}, typical small food/bakery demand patterns (weekend spikes, mid-week orders, spoilage/wastage control), and any historical actual vs planned variance above.
Return a practical predicted demand figure, a recommended production quantity (units), a concise confidence label (e.g. "High (Historical + Day-of-Week)" or "Moderate (Seasonal Baseline)"), 2-3 short demand driver bullets, and a clear 2-sentence rationale for the business owner.
`.trim();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You provide concise, practical production demand forecasts for SME food producers in Malaysia. Output strictly valid JSON matching the schema.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          predictedDemand: {
            type: Type.INTEGER,
            description: 'Forecasted customer demand in units/containers.',
          },
          recommendedQty: {
            type: Type.INTEGER,
            description: 'Recommended production quantity in units balancing demand and waste.',
          },
          confidenceLabel: {
            type: Type.STRING,
            description: 'Short confidence description such as High or Moderate with basis.',
          },
          demandDrivers: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2-3 concise factors driving the forecast.',
          },
          rationale: {
            type: Type.STRING,
            description: '2-sentence practical explanation for the food business owner.',
          },
        },
        required: [
          'predictedDemand',
          'recommendedQty',
          'confidenceLabel',
          'demandDrivers',
          'rationale',
        ],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as DemandForecastOutput;
  return {
    predictedDemand: Math.max(1, Math.round(parsed.predictedDemand || input.targetQty)),
    recommendedQty: Math.max(1, Math.round(parsed.recommendedQty || input.targetQty)),
    confidenceLabel: parsed.confidenceLabel || 'Moderate',
    demandDrivers: Array.isArray(parsed.demandDrivers) ? parsed.demandDrivers : [],
    rationale: parsed.rationale || 'Forecast calibrated from date and target batch parameters.',
  };
}

export interface ReceiptOCRResult {
  vendorName: string;
  receiptDate: string;
  totalAmount: number;
  items: Array<{
    rawName: string;
    normalizedIngredientName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    lineTotal: number;
  }>;
}

export async function scanReceiptWithAI(
  base64Data: string,
  mimeType: string,
  existingIngredientNames: string[]
): Promise<ReceiptOCRResult> {
  const ai = getClient();

  const knownList =
    existingIngredientNames.length > 0
      ? existingIngredientNames.join(', ')
      : 'Butter, Condensed Milk, Marie Biscuits, Cocoa Powder, Cooking Chocolate, Sugar, Flour, Eggs';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        {
          text: `Extract all purchased grocery/baking raw ingredient line items from this receipt image.
Known inventory ingredient names in the user's pantry: ${knownList}.

Rules:
1. Extract vendor/store name, receipt date (YYYY-MM-DD format if visible, otherwise today's date), and total bill amount in RM.
2. For each line item, return:
   - rawName: exact item text printed on the receipt.
   - normalizedIngredientName: map to the closest matching known inventory ingredient name if it refers to the same item (e.g., "BUTTER 250G" -> "Butter (Salted)", "CONDENSED MILK" -> "Susu Pekat Manis", "MARIE BISCUITS 200G" -> "Biskut Marie", "COCOA POWDER 500G" -> "Serbuk Koko", "COOKING CHOCOLATE 1KG" -> "Coklat Masakan" if those are in the known list, otherwise a clean standard ingredient name).
   - quantity: numeric total base quantity purchased! IMPORTANT: if the receipt says "BUTTER 250G" qty 1, convert package weight into base unit quantity (e.g. quantity: 250, unit: "g") OR if it's counted in packs/tins matching the known unit, extract accurately (e.g., 3 packs of 200g biscuits = 600, unit: "g"; 2 tins condensed milk = 2, unit: "tin" or 780 "g"). Be consistent and practical for baking inventory!
   - unit: standard unit ("g", "kg", "ml", "L", "pcs", "tin", "pack").
   - lineTotal: total RM paid for that line item.
   - unitPrice: RM per single extracted unit (lineTotal / quantity).`,
        },
      ],
    },
    config: {
      systemInstruction:
        'You are an accurate OCR receipt parser for Malaysian grocery and bakery supply receipts in RM. Return strictly valid JSON matching the schema.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          vendorName: { type: Type.STRING },
          receiptDate: { type: Type.STRING },
          totalAmount: { type: Type.NUMBER },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rawName: { type: Type.STRING },
                normalizedIngredientName: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                unitPrice: { type: Type.NUMBER },
                lineTotal: { type: Type.NUMBER },
              },
              required: [
                'rawName',
                'normalizedIngredientName',
                'quantity',
                'unit',
                'unitPrice',
                'lineTotal',
              ],
            },
          },
        },
        required: ['vendorName', 'receiptDate', 'totalAmount', 'items'],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as ReceiptOCRResult;
  return {
    vendorName: parsed.vendorName || 'Grocery Supplier',
    receiptDate: parsed.receiptDate || new Date().toISOString().slice(0, 10),
    totalAmount: Number(parsed.totalAmount) || 0,
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}

export async function analyzeCostOpportunitiesWithAI(summaryPayload: {
  businessName: string;
  currency: string;
  topIngredients: Array<{ name: string; totalSpend: number; sharePct: number }>;
  plansSummary: Array<{
    foodName: string;
    costPerUnit: number;
    sellingPrice: number;
    marginPct: number;
    feasibilityStatus: string;
  }>;
}): Promise<{ insights: string[]; savingActions: string[] }> {
  const ai = getClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Analyze this food production cost breakdown for ${summaryPayload.businessName} (currency ${summaryPayload.currency}):
Top cost-driving ingredients: ${JSON.stringify(summaryPayload.topIngredients)}
Recent production plans: ${JSON.stringify(summaryPayload.plansSummary)}

Provide 3 concise cost insights and 3 actionable cost-reduction or waste-prevention steps tailored to these exact numbers.`,
    config: {
      systemInstruction:
        'You are a food manufacturing cost consultant. Give concrete, numerical, non-generic cost optimization insights based only on the supplied figures.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          insights: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          savingActions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['insights', 'savingActions'],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as { insights: string[]; savingActions: string[] };
  return {
    insights: Array.isArray(parsed.insights) ? parsed.insights : [],
    savingActions: Array.isArray(parsed.savingActions) ? parsed.savingActions : [],
  };
}

export interface RestockPlanInput {
  businessName: string;
  businessType: string;
  restockBudgetMyr: number;
  currentInventory: Array<{
    name: string;
    category: string;
    unit: string;
    stockQty: number;
    minStockQty: number;
    packSize: number;
    packPriceMyr: number;
    costPerUnitMyr: number;
    supplier: string;
  }>;
  productionScheduleNext7Days: Array<{
    foodName: string;
    plannedDate: string;
    targetQty: number;
    recommendedQty: number;
    feasibilityStatus: string;
    ingredientsNeeded: Array<{
      ingredientName: string;
      requiredQty: number;
      unit: string;
      shortfallQty: number;
    }>;
  }>;
  historicalUsageSummary: Array<{
    ingredientName: string;
    unit: string;
    totalUsed: number;
    totalWasted: number;
  }>;
  svmPrediction?: {
    costRiskClassification?: string;
    optimalLowCostQty?: number;
    keyCostFactors?: Array<{
      factor: string;
      riskLevel: string;
      finding: string;
    }>;
  } | null;
}

export interface RestockPlanOutput {
  restock_summary: {
    total_items_to_restock: number;
    estimated_restock_cost_myr: number;
    budget_status: 'within_budget' | 'over_budget';
    ai_priority_advice: string;
  };
  restock_items: Array<{
    ingredient_name: string;
    current_stock: string;
    projected_7day_need: string;
    recommended_buy_qty: string;
    priority: 'urgent' | 'upcoming' | 'bulk_save';
    estimated_cost_myr: number;
    suggested_supplier_type: 'pasar basah' | 'pemborong' | 'kedai runcit' | 'pembekal bahan kek';
    reason: string;
  }>;
  whatsapp_shopping_list_text: string;
}

const AI_OPERATIONS_SYSTEM_INSTRUCTION = `You are the AI Operations Assistant for "Smart FoodPlan", an intelligent, low-cost food production planning application designed for small-scale food producers and micro-enterprises in Malaysia (e.g., warung, home bakers, small catering, kuih & frozen food producers).

Your core mission is to automate and assist in ALL aspects of ingredient management, recipe scaling, cost optimization, and smart restocking using practical Malaysian market context (Ringgit Malaysia - MYR, local wet market/wholesale units like kg, g, liter, ml, papan, pek, ikat, tin, and local ingredient substitutes).

You must ALWAYS respond in valid JSON format only, with no markdown formatting or extra conversational text outside the JSON object. Keep recommendations practical, low-cost, and easy for small-scale producers to act on.`;

export async function generateRestockPlanWithAI(
  input: RestockPlanInput
): Promise<RestockPlanOutput> {
  const ai = getClient();

  const prompt = `Task: Analyze current stock levels, upcoming production schedule, and historical usage to generate an automated restock plan and prioritized shopping list for a small-scale food producer in Malaysia.

Business: ${input.businessName} (${input.businessType})

Input Data:
- Current Inventory List: ${JSON.stringify(input.currentInventory)}
- Upcoming Production Plan (Next 7 Days): ${JSON.stringify(input.productionScheduleNext7Days)}
- Recent Historical Ingredient Usage: ${JSON.stringify(input.historicalUsageSummary)}
- SVM Demand / Risk Prediction Output (Optional): ${input.svmPrediction ? JSON.stringify(input.svmPrediction) : 'Not provided'}
- Available Restock Budget (MYR): ${input.restockBudgetMyr.toFixed(2)}

Instructions:
1. Identify items that are out of stock, below safety threshold (stockQty <= minStockQty), or insufficient for the upcoming 7-day production plan.
2. Prioritize restocking into "urgent" (Buy Today), "upcoming" (Within 3 Days), and "bulk_save" (Optional / Bulk Save).
3. Recommend optimal restock quantities that balance low cost (wholesale/bundle sizes in Malaysia matching packSize/packPriceMyr when possible) against spoilage risk.
4. If the Available Restock Budget (${input.restockBudgetMyr.toFixed(2)} MYR) is tight, automatically adjust recommended quantities to prioritize core revenue-generating menu items first, and mark budget_status accordingly ("within_budget" if estimated_restock_cost_myr <= ${input.restockBudgetMyr.toFixed(2)}, otherwise "over_budget").
5. Generate a clean, ready-to-share shopping list summary in whatsapp_shopping_list_text suitable for WhatsApp or supplier order (in MYR, grouped by priority/supplier, using clear local units).`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: AI_OPERATIONS_SYSTEM_INSTRUCTION,
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          restock_summary: {
            type: 'object',
            properties: {
              total_items_to_restock: { type: 'integer' },
              estimated_restock_cost_myr: { type: 'number' },
              budget_status: {
                type: 'string',
                enum: ['within_budget', 'over_budget'],
              },
              ai_priority_advice: { type: 'string' },
            },
            required: [
              'total_items_to_restock',
              'estimated_restock_cost_myr',
              'budget_status',
              'ai_priority_advice',
            ],
          },
          restock_items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                ingredient_name: { type: 'string' },
                current_stock: { type: 'string' },
                projected_7day_need: { type: 'string' },
                recommended_buy_qty: { type: 'string' },
                priority: {
                  type: 'string',
                  enum: ['urgent', 'upcoming', 'bulk_save'],
                },
                estimated_cost_myr: { type: 'number' },
                suggested_supplier_type: {
                  type: 'string',
                  enum: ['pasar basah', 'pemborong', 'kedai runcit', 'pembekal bahan kek'],
                },
                reason: { type: 'string' },
              },
              required: [
                'ingredient_name',
                'current_stock',
                'projected_7day_need',
                'recommended_buy_qty',
                'priority',
                'estimated_cost_myr',
                'suggested_supplier_type',
                'reason',
              ],
            },
          },
          whatsapp_shopping_list_text: { type: 'string' },
        },
        required: ['restock_summary', 'restock_items', 'whatsapp_shopping_list_text'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI returned an empty restock plan response.');
  }

  const parsed = JSON.parse(rawText) as RestockPlanOutput;
  const items = Array.isArray(parsed.restock_items) ? parsed.restock_items : [];
  const totalCost = Number(parsed.restock_summary?.estimated_restock_cost_myr) || 0;
  const budgetStatus =
    parsed.restock_summary?.budget_status === 'over_budget' || totalCost > input.restockBudgetMyr
      ? 'over_budget'
      : 'within_budget';

  return {
    restock_summary: {
      total_items_to_restock:
        Number(parsed.restock_summary?.total_items_to_restock) || items.length,
      estimated_restock_cost_myr: Math.round(totalCost * 100) / 100,
      budget_status: budgetStatus,
      ai_priority_advice:
        parsed.restock_summary?.ai_priority_advice ||
        'Prioritize urgent low-stock items for upcoming batches first.',
    },
    restock_items: items.map((item) => ({
      ingredient_name: String(item.ingredient_name || 'Unknown ingredient'),
      current_stock: String(item.current_stock || '-'),
      projected_7day_need: String(item.projected_7day_need || '-'),
      recommended_buy_qty: String(item.recommended_buy_qty || '-'),
      priority:
        item.priority === 'urgent' || item.priority === 'upcoming' || item.priority === 'bulk_save'
          ? item.priority
          : 'upcoming',
      estimated_cost_myr: Math.max(0, Math.round((Number(item.estimated_cost_myr) || 0) * 100) / 100),
      suggested_supplier_type:
        item.suggested_supplier_type === 'pasar basah' ||
        item.suggested_supplier_type === 'pemborong' ||
        item.suggested_supplier_type === 'kedai runcit' ||
        item.suggested_supplier_type === 'pembekal bahan kek'
          ? item.suggested_supplier_type
          : 'kedai runcit',
      reason: String(item.reason || ''),
    })),
    whatsapp_shopping_list_text: String(parsed.whatsapp_shopping_list_text || ''),
  };
}

export interface LiveStockCheckInput {
  businessName: string;
  businessType: string;
  currentInventory: Array<{
    name: string;
    category: string;
    unit: string;
    stockQty: number;
    minStockQty: number;
    packSize: number;
    packPriceMyr: number;
    costPerUnitMyr: number;
    supplier: string;
    updatedAt: string;
  }>;
  activePlans: Array<{
    foodName: string;
    plannedDate: string;
    targetQty: number;
    feasibilityStatus: string;
    shortfalls: Array<{
      ingredientName: string;
      requiredQty: number;
      availableQty: number;
      shortfallQty: number;
      unit: string;
    }>;
  }>;
  recentMovements: Array<{
    ingredientName: string;
    movementType: string;
    changeQty: number;
    unit: string;
    totalCostMyr: number;
    createdAt: string;
  }>;
}

export interface LiveStockCheckOutput {
  overall_health: 'healthy' | 'attention' | 'critical';
  headline: string;
  urgent_actions: Array<{
    ingredient_name: string;
    severity: 'critical' | 'warning' | 'info';
    issue: string;
    recommended_action: string;
  }>;
  cost_saving_tips: string[];
  substitutes: Array<{
    for_ingredient: string;
    local_substitute: string;
    saving_note: string;
  }>;
}

export async function checkInventoryLiveWithAI(
  input: LiveStockCheckInput
): Promise<LiveStockCheckOutput> {
  const ai = getClient();

  const prompt = `Task: Perform an immediate real-time inventory health check for this Malaysian small-scale food producer based ONLY on the live database records below.

Business: ${input.businessName} (${input.businessType})
Current Inventory (${input.currentInventory.length} items): ${JSON.stringify(input.currentInventory)}
Active Production Plans (${input.activePlans.length} plans): ${JSON.stringify(input.activePlans)}
Recent Stock Movements (latest 20): ${JSON.stringify(input.recentMovements)}

Instructions:
1. Classify overall_health as "critical" (any item is 0 stock or blocking an active plan), "attention" (items at/below minStockQty or high wastage/cost spikes), or "healthy".
2. Write a crisp 1-sentence headline summarizing the real current stock state with exact numbers.
3. In urgent_actions, list specific items needing attention right now (up to 6 most important items), with practical exact actions (e.g., pack quantities to buy in Malaysia, waste check, or reorder threshold fix).
4. In cost_saving_tips, give 2-3 concrete, non-generic tips based on the actual prices, pack sizes, or recent wastage in this data.
5. In substitutes, suggest up to 3 practical local Malaysian ingredient substitutes only if relevant to expensive or low-stock items (return an empty array if not needed).
6. Do not invent ingredients that are not in the supplied database list.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: AI_OPERATIONS_SYSTEM_INSTRUCTION,
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overall_health: {
            type: 'string',
            enum: ['healthy', 'attention', 'critical'],
          },
          headline: { type: 'string' },
          urgent_actions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                ingredient_name: { type: 'string' },
                severity: {
                  type: 'string',
                  enum: ['critical', 'warning', 'info'],
                },
                issue: { type: 'string' },
                recommended_action: { type: 'string' },
              },
              required: ['ingredient_name', 'severity', 'issue', 'recommended_action'],
            },
          },
          cost_saving_tips: {
            type: 'array',
            items: { type: 'string' },
          },
          substitutes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                for_ingredient: { type: 'string' },
                local_substitute: { type: 'string' },
                saving_note: { type: 'string' },
              },
              required: ['for_ingredient', 'local_substitute', 'saving_note'],
            },
          },
        },
        required: [
          'overall_health',
          'headline',
          'urgent_actions',
          'cost_saving_tips',
          'substitutes',
        ],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI returned an empty live stock check response.');
  }

  const parsed = JSON.parse(rawText) as LiveStockCheckOutput;
  return {
    overall_health:
      parsed.overall_health === 'critical' ||
      parsed.overall_health === 'attention' ||
      parsed.overall_health === 'healthy'
        ? parsed.overall_health
        : 'attention',
    headline: String(parsed.headline || 'Live stock check completed.'),
    urgent_actions: Array.isArray(parsed.urgent_actions)
      ? parsed.urgent_actions.map((a) => ({
          ingredient_name: String(a.ingredient_name || ''),
          severity:
            a.severity === 'critical' || a.severity === 'warning' || a.severity === 'info'
              ? a.severity
              : 'warning',
          issue: String(a.issue || ''),
          recommended_action: String(a.recommended_action || ''),
        }))
      : [],
    cost_saving_tips: Array.isArray(parsed.cost_saving_tips)
      ? parsed.cost_saving_tips.map((t) => String(t))
      : [],
    substitutes: Array.isArray(parsed.substitutes)
      ? parsed.substitutes.map((s) => ({
          for_ingredient: String(s.for_ingredient || ''),
          local_substitute: String(s.local_substitute || ''),
          saving_note: String(s.saving_note || ''),
        }))
      : [],
  };
}


