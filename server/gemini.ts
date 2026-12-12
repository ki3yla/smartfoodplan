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
