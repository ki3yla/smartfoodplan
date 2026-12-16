import { useCallback, useEffect, useState } from 'react';
import { Cpu, Download, RefreshCw, SlidersHorizontal, TrendingUp } from 'lucide-react';
import { apiRequest, downloadCsv, formatMoney } from '../lib/api';
import type {
  Recipe,
  SvmModelMetrics,
  SvmOverviewResponse,
  SvmPredictionResult,
} from '../types';

interface SvmAnalyticsViewProps {
  token: string;
  currency: string;
  defaultBudget: number;
  recipes: Recipe[];
}

export function SvmAnalyticsView({
  token,
  currency,
  defaultBudget,
  recipes,
}: SvmAnalyticsViewProps) {
  const [section, setSection] = useState<'all' | 'factors' | 'svm' | 'efficiency'>('all');
  const [overview, setOverview] = useState<SvmOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Interactive Objective 2 SVM Predictor controls
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    recipes[0] ? String(recipes[0].id) : ''
  );
  const [targetQty, setTargetQty] = useState<number>(35);
  const [budgetLimit, setBudgetLimit] = useState<number>(defaultBudget || 550);
  const [sellingPrice, setSellingPrice] = useState<number>(
    recipes[0]?.defaultSellingPrice ?? 15
  );
  const [overheadPerUnit, setOverheadPerUnit] = useState<number>(
    recipes[0]?.overheadPerUnit ?? 0.75
  );
  const [expectedWastagePct, setExpectedWastagePct] = useState<number>(3);
  const [plannedDate, setPlannedDate] = useState<string>(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [prediction, setPrediction] = useState<SvmPredictionResult | null>(null);
  const [modelMetrics, setModelMetrics] = useState<SvmModelMetrics | null>(null);
  const [predicting, setPredicting] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<SvmOverviewResponse>('/api/svm/overview', {}, token);
      setOverview(data);
      setModelMetrics(data.modelMetrics);
      if (data.defaultPrediction) {
        setPrediction(data.defaultPrediction);
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load SVM analytics.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleRecipeChange = (val: string) => {
    setSelectedRecipeId(val);
    const rec = recipes.find((r) => String(r.id) === val);
    if (rec) {
      setSellingPrice(rec.defaultSellingPrice);
      setOverheadPerUnit(rec.overheadPerUnit);
    }
  };

  const handleRunSvmPredict = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPredicting(true);
    setError('');
    try {
      const rec = recipes.find((r) => String(r.id) === selectedRecipeId);
      const res = await apiRequest<{
        prediction: SvmPredictionResult;
        metrics: SvmModelMetrics;
      }>(
        '/api/svm/predict',
        {
          method: 'POST',
          body: JSON.stringify({
            recipeId: rec?.id ?? null,
            foodName: rec?.name || 'Custom Batch',
            targetQty,
            overheadPerUnit,
            sellingPricePerUnit: sellingPrice,
            budgetLimit,
            plannedDate,
            expectedWastagePct,
          }),
        },
        token
      );
      setPrediction(res.prediction);
      setModelMetrics(res.metrics);
    } catch (err: any) {
      setError(err.message || 'SVM prediction failed.');
    } finally {
      setPredicting(false);
    }
  };

  const handleExportResearchCsv = () => {
    if (!overview) return;
    const rows: Array<Record<string, unknown>> = [
      ...overview.keyFactors.map((f) => ({
        Section: 'Obj 1 - Cost Factor',
        Name: f.factor,
        Category: f.category,
        WeightOrValue: `${f.impactWeightPct}%`,
        SecondaryMetric: `Elasticity ${f.elasticityPct}%`,
        Status: f.riskLevel,
        Detail: f.currentMetric,
      })),
      {
        Section: 'Obj 2 - SVM Model',
        Name: overview.modelMetrics.algorithm,
        Category: overview.modelMetrics.kernel,
        WeightOrValue: `R2=${overview.modelMetrics.r2Score}`,
        SecondaryMetric: `MAE=${overview.modelMetrics.mae} | RMSE=${overview.modelMetrics.rmse}`,
        Status: `SVC Acc ${overview.modelMetrics.classificationAccuracyPct}%`,
        Detail: `SV=${overview.modelMetrics.supportVectorsCount}/${overview.modelMetrics.trainingSamples}`,
      },
      ...overview.efficiency.planComparisons.map((c) => ({
        Section: 'Obj 3 - Batch Comparison',
        Name: c.foodName,
        Category: c.date,
        WeightOrValue: `SVM ${c.estimatedCost.toFixed(2)} vs Actual ${c.actualCost.toFixed(2)}`,
        SecondaryMetric: `Error ${c.svmCostErrorPct}%`,
        Status: `Waste ${c.wastageQty}u`,
        Detail: `Profit ${c.profit.toFixed(2)}`,
      })),
    ];
    downloadCsv(
      `smart-foodplan-svm-evaluation-${new Date().toISOString().slice(0, 10)}.csv`,
      rows
    );
  };

  if (loading && !overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        Training Support Vector Machine (SVR + SVC) model on workspace production data...
      </div>
    );
  }

  const metrics = modelMetrics || overview?.modelMetrics;
  const eff = overview?.efficiency;
  const factors = overview?.keyFactors || [];

  // SVG SVR Cost Curve computation
  const curve = prediction?.curve || [];
  const svgW = 540;
  const svgH = 210;
  const padL = 52;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;
  const maxY = Math.max(
    100,
    budgetLimit * 1.15,
    ...curve.map((pt) => Math.max(pt.svmPredictedCost, pt.linearBaselineCost))
  );
  const minQty = curve[0]?.qty ?? 10;
  const maxQty = curve[curve.length - 1]?.qty ?? 100;
  const xPos = (q: number) =>
    padL + ((q - minQty) / Math.max(1, maxQty - minQty)) * innerW;
  const yPos = (val: number) =>
    padT + innerH - (Math.max(0, val) / maxY) * innerH;

  const svmPath = curve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPos(pt.qty).toFixed(1)} ${yPos(pt.svmPredictedCost).toFixed(1)}`)
    .join(' ');
  const linearPath = curve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPos(pt.qty).toFixed(1)} ${yPos(pt.linearBaselineCost).toFixed(1)}`)
    .join(' ');
  const budgetY = yPos(budgetLimit);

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

      {/* Top Controls & Objective Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">
          {[
            { id: 'all', label: 'All Objectives' },
            { id: 'factors', label: '1. Cost Factors' },
            { id: 'svm', label: '2. SVM Cost Predictor' },
            { id: 'efficiency', label: '3. Efficiency Evaluation' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id as typeof section)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                section === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retrain SVM</span>
          </button>
          <button
            type="button"
            onClick={handleExportResearchCsv}
            disabled={!overview}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Evaluation CSV</span>
          </button>
        </div>
      </div>

      {/* Executive Summary KPI Strip */}
      {metrics && eff && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">SVM Regression Fit (R²)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.r2Score.toFixed(3)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
              MAE {formatMoney(metrics.mae, currency)} · {metrics.supportVectorsCount} SVs
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">SVC Planning Accuracy</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {metrics.classificationAccuracyPct}%
            </p>
            <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
              {metrics.trainingSamples} training batches · RBF kernel
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Cost Prediction Accuracy</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {eff.predictionAccuracyPct}%
            </p>
            <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
              Avg variance {eff.avgCostVariancePct}% vs actual logs
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Planning Efficiency Score</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {eff.overallEfficiencyScorePct}%
            </p>
            <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
              Est. savings {formatMoney(eff.estimatedSavingsAmount, currency)}
            </p>
          </div>
        </div>
      )}

      {/* OBJECTIVE 1: KEY FACTORS AFFECTING PRODUCTION COST & PLANNING */}
      {(section === 'all' || section === 'factors') && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="h-4 w-4 text-emerald-700" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Objective 1 · Key Factors Affecting Production Cost &amp; Planning
                </h2>
                <p className="text-xs text-slate-500">
                  Ranked by SVR feature sensitivity (% shift in batch cost per factor perturbation)
                  and live Malaysian SME kitchen metrics
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Rank &amp; Cost Factor</th>
                  <th className="py-3 px-4 font-semibold">Domain</th>
                  <th className="py-3 px-4 font-semibold text-right">Impact Weight</th>
                  <th className="py-3 px-4 font-semibold text-right">Cost Elasticity</th>
                  <th className="py-3 px-4 font-semibold">Workspace Observation</th>
                  <th className="py-3 px-4 font-semibold">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {factors.map((f, idx) => (
                  <tr key={f.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4 max-w-md">
                      <p className="font-semibold text-slate-900">
                        {idx + 1}. {f.factor}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                        {f.finding}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{f.category}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden hidden sm:block">
                          <div
                            style={{ width: `${Math.min(100, f.impactWeightPct * 2.2)}%` }}
                            className="h-full bg-emerald-700 rounded-full"
                          />
                        </div>
                        <span className="font-semibold text-slate-900">{f.impactWeightPct}%</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      ±{f.elasticityPct}%
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                      {f.currentMetric}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-semibold">
                      <span
                        className={
                          f.riskLevel === 'High'
                            ? 'text-red-700'
                            : f.riskLevel === 'Moderate'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }
                      >
                        {f.riskLevel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* OBJECTIVE 2: SVM COST PREDICTION & PRODUCTION PLANNING */}
      {(section === 'all' || section === 'svm') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive SVM Predictor Input Form */}
          <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-emerald-700" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Objective 2 · SVM Cost Prediction &amp; Planning
                </h2>
                <p className="text-xs text-slate-500">
                  Predict batch cost with ε-SVR and classify feasibility with Dual SVC
                </p>
              </div>
            </div>

            <form onSubmit={handleRunSvmPredict} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recipe / Food Product
                </label>
                <select
                  value={selectedRecipeId}
                  onChange={(e) => handleRecipeChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.yieldUnit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Batch Quantity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={targetQty}
                    onChange={(e) => setTargetQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Planned Date
                  </label>
                  <input
                    type="date"
                    value={plannedDate}
                    onChange={(e) => setPlannedDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Budget Cap ({currency})
                  </label>
                  <input
                    type="number"
                    min={10}
                    step="10"
                    value={budgetLimit}
                    onChange={(e) => setBudgetLimit(Math.max(10, Number(e.target.value) || 10))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Selling Price ({currency})
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    step="0.5"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(Math.max(0.5, Number(e.target.value) || 0.5))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Overhead / Unit ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.05"
                    value={overheadPerUnit}
                    onChange={(e) => setOverheadPerUnit(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Expected Wastage (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step="0.5"
                    value={expectedWastagePct}
                    onChange={(e) =>
                      setExpectedWastagePct(Math.max(0, Math.min(30, Number(e.target.value) || 0)))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={predicting}
                className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {predicting ? 'Running SVM Optimization...' : 'Run SVM Cost & Feasibility Prediction'}
              </button>
            </form>

            {metrics && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                <p className="font-semibold text-slate-800">SVM Hyperparameters &amp; Diagnostics</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-slate-600 tabular-nums">
                  <span>Kernel: RBF</span>
                  <span>Support Vectors: {metrics.supportVectorsCount}</span>
                  <span>C = {metrics.cParam} · ε = {metrics.epsilon}</span>
                  <span>γ = {metrics.gamma}</span>
                  <span>MAE: {formatMoney(metrics.mae, currency)}</span>
                  <span>RMSE: {formatMoney(metrics.rmse, currency)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right: SVM Prediction Result & Cost Curve Chart */}
          <div className="xl:col-span-7 space-y-4">
            {prediction && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      SVM Output · {prediction.targetQty} {prediction.foodName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      SVC Decision Score f(x) ={' '}
                      <span className="font-mono font-semibold text-slate-700">
                        {prediction.svcDecisionScore}
                      </span>{' '}
                      · Confidence {prediction.svcConfidencePct}%
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`text-xs font-bold ${
                        prediction.svcClassification === 'Cost-Effective'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {prediction.svcClassification}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-slate-500">SVR Predicted Cost</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                      {formatMoney(prediction.predictedTotalCost, currency)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatMoney(prediction.predictedUnitCost, currency)} / unit
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Linear Recipe Cost</p>
                    <p className="mt-1 font-mono text-lg font-semibold text-slate-700 tabular-nums">
                      {formatMoney(prediction.baselineTotalCost, currency)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatMoney(prediction.baselineUnitCost, currency)} / unit
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Projected Profit</p>
                    <p
                      className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                        prediction.projectedProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatMoney(prediction.projectedProfit, currency)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      Margin {prediction.predictedMarginPct}%
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">SVM Optimal Batch</p>
                    <p className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                      {prediction.optimalLowCostQty} units
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatMoney(prediction.optimalTotalCost, currency)} cost
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-950">
                  {prediction.recommendation}
                </div>

                {/* SVR Cost Curve Chart */}
                {curve.length > 1 && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        SVR Predicted Cost Curve Across Batch Scales (10–100 units)
                      </span>
                      <div className="flex items-center gap-4 text-[11px] text-slate-500">
                        <span>— SVR Cost ({currency})</span>
                        <span>-- Recipe Linear</span>
                        <span className="text-amber-700">·· Budget Cap ({formatMoney(budgetLimit, currency)})</span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${svgW} ${svgH}`}
                        className="w-full h-52 min-w-[420px]"
                        role="img"
                        aria-label="SVR batch cost prediction curve"
                      >
                        {/* Horizontal grid lines */}
                        {[0.25, 0.5, 0.75, 1].map((frac) => {
                          const y = padT + innerH * (1 - frac);
                          const val = Math.round(maxY * frac);
                          return (
                            <g key={frac}>
                              <line
                                x1={padL}
                                x2={svgW - padR}
                                y1={y}
                                y2={y}
                                stroke="#e2e8f0"
                                strokeWidth="1"
                              />
                              <text
                                x={padL - 6}
                                y={y + 3}
                                textAnchor="end"
                                fontSize="10"
                                fill="#64748b"
                                fontFamily="monospace"
                              >
                                {val}
                              </text>
                            </g>
                          );
                        })}

                        {/* Budget cap line */}
                        {budgetLimit <= maxY && (
                          <line
                            x1={padL}
                            x2={svgW - padR}
                            y1={budgetY}
                            y2={budgetY}
                            stroke="#d97706"
                            strokeWidth="1.5"
                            strokeDasharray="4 4"
                          />
                        )}

                        {/* Linear baseline path */}
                        <path
                          d={linearPath}
                          fill="none"
                          stroke="#64748b"
                          strokeWidth="1.75"
                          strokeDasharray="5 4"
                        />

                        {/* SVR predicted curve */}
                        <path
                          d={svmPath}
                          fill="none"
                          stroke="#047857"
                          strokeWidth="2.5"
                        />

                        {/* Data points & optimal batch marker */}
                        {curve.map((pt) => {
                          const cx = xPos(pt.qty);
                          const cy = yPos(pt.svmPredictedCost);
                          const isOptimal = pt.qty === prediction.optimalLowCostQty;
                          return (
                            <g key={pt.qty}>
                              <circle
                                cx={cx}
                                cy={cy}
                                r={isOptimal ? 5 : 3}
                                fill={isOptimal ? '#047857' : '#ffffff'}
                                stroke="#047857"
                                strokeWidth="2"
                              />
                              <text
                                x={cx}
                                y={svgH - 8}
                                textAnchor="middle"
                                fontSize="10"
                                fill="#64748b"
                                fontFamily="monospace"
                              >
                                {pt.qty}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* OBJECTIVE 3: EFFICIENCY OF SMART FOODPLAN */}
      {(section === 'all' || section === 'efficiency') && eff && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
            <TrendingUp className="h-4 w-4 text-emerald-700" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Objective 3 · Efficiency Estimation in Cost-Effective Production Planning
              </h2>
              <p className="text-xs text-slate-500">
                Quantitative evaluation of SVM cost accuracy, wastage reduction vs unoptimized SME
                baseline ({eff.baselineWastageRatePct}%), and budget compliance
              </p>
            </div>
          </div>

          <div className="p-5 grid grid-cols-2 sm:grid-cols-5 gap-4 border-b border-slate-100">
            <div>
              <p className="text-xs text-slate-500">SVM Cost Accuracy</p>
              <p className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {eff.predictionAccuracyPct}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Wastage Rate</p>
              <p className="font-mono text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                {eff.actualWastageRatePct}%
              </p>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                vs {eff.baselineWastageRatePct}% manual
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Budget Adherence</p>
              <p className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {eff.budgetAdherencePct}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Stock Safety Rate</p>
              <p className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {eff.stockSafetyCoveragePct}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. Cost Savings</p>
              <p className="font-mono text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                {formatMoney(eff.estimatedSavingsAmount, currency)}
              </p>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                {eff.wastageSavedUnits} waste units avoided
              </p>
            </div>
          </div>

          {eff.planComparisons.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Date &amp; Product</th>
                    <th className="py-3 px-4 font-semibold text-right">Planned vs Actual</th>
                    <th className="py-3 px-4 font-semibold text-right">SVM Predicted Cost</th>
                    <th className="py-3 px-4 font-semibold text-right">Actual Cost</th>
                    <th className="py-3 px-4 font-semibold text-right">SVM Error %</th>
                    <th className="py-3 px-4 font-semibold text-right">Waste</th>
                    <th className="py-3 px-4 font-semibold text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {eff.planComparisons.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{row.foodName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{row.date}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.plannedQty} → {row.actualQty} u
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatMoney(row.estimatedCost, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatMoney(row.actualCost, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {row.svmCostErrorPct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {row.wastageQty} u
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-emerald-700">
                        {formatMoney(row.profit, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
