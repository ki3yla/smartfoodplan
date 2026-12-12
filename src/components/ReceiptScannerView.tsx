import { useRef, useState } from 'react';
import { Camera, CheckCircle2, FileText, ScanLine, Upload } from 'lucide-react';
import { apiRequest, formatMoney, formatQty } from '../lib/api';
import type { Ingredient, ReceiptRecord, ScannedReceiptItem } from '../types';

interface ReceiptScannerViewProps {
  token: string;
  currency: string;
  ingredients: Ingredient[];
  receipts: ReceiptRecord[];
  onRefreshAll: () => Promise<void>;
}

export function ReceiptScannerView({
  token,
  currency,
  ingredients,
  receipts,
  onRefreshAll,
}: ReceiptScannerViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Editable OCR extraction state
  const [vendorName, setVendorName] = useState('');
  const [receiptDate, setReceiptDate] = useState('');
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [items, setItems] = useState<ScannedReceiptItem[]>([]);

  const runOcrScan = async (payload: {
    imageBase64?: string;
    mimeType?: string;
    useSampleReceipt?: boolean;
  }) => {
    setError('');
    setSuccessMsg('');
    setScanning(true);
    try {
      const res = await apiRequest<{
        ocr: {
          vendorName: string;
          receiptDate: string;
          totalAmount: number;
          items: ScannedReceiptItem[];
        };
      }>(
        '/api/receipts/scan',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        token
      );
      setVendorName(res.ocr.vendorName);
      setReceiptDate(res.ocr.receiptDate);
      setTotalAmount(res.ocr.totalAmount);
      setItems(res.ocr.items);
    } catch (err: any) {
      setError(err.message || 'Receipt OCR scanning failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPreviewSrc(dataUrl);
      runOcrScan({
        imageBase64: dataUrl,
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.readAsDataURL(file);
  };

  const handleUseSampleReceipt = () => {
    setPreviewSrc('/src/assets/images/sample_grocery_receipt_1795520578596.jpg');
    runOcrScan({ useSampleReceipt: true });
  };

  const updateItem = (idx: number, patch: Partial<ScannedReceiptItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        if (patch.matchedIngredientId !== undefined) {
          const matched = ingredients.find((ing) => ing.id === patch.matchedIngredientId);
          if (matched) {
            next.ingredientName = matched.name;
            next.unit = matched.unit;
          }
        }
        return next;
      })
    );
  };

  const handleConfirmCommit = async () => {
    if (items.length === 0) return;
    setError('');
    setCommitting(true);
    try {
      await apiRequest(
        '/api/receipts/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            vendorName,
            receiptDate,
            totalAmount,
            items,
          }),
        },
        token
      );
      await onRefreshAll();
      setSuccessMsg(
        `Updated inventory stock and ingredient prices from ${vendorName} (${formatMoney(totalAmount, currency)}).`
      );
      setItems([]);
      setPreviewSrc('');
    } catch (err: any) {
      setError(err.message || 'Failed to save receipt items to inventory.');
    } finally {
      setCommitting(false);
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

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Upload / Sample Receipt */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Grocery Bill & Receipt Scanner (OCR)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Upload a supermarket or baking supplier receipt photo. OCR extracts ingredient names,
              quantities, and {currency} prices directly into your stock ledger.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center hover:border-emerald-600 hover:bg-emerald-50/30 transition-colors cursor-pointer space-y-2.5"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white border border-slate-200 text-slate-700">
              <Upload className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-slate-900">
              Upload grocery receipt photo
            </p>
            <p className="text-xs text-slate-500">Supports JPG, PNG, WEBP receipts in {currency}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={scanning}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
            >
              <Camera className="h-4 w-4" />
              <span>Take Receipt Photo</span>
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={handleUseSampleReceipt}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer min-h-[44px]"
            >
              <ScanLine className="h-4 w-4 text-emerald-700" />
              <span>{scanning ? 'Scanning...' : 'Test Sample Receipt'}</span>
            </button>
          </div>

          {previewSrc && (
            <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-100">
              <img
                src={previewSrc}
                alt="Uploaded grocery receipt preview"
                referrerPolicy="no-referrer"
                className="w-full max-h-96 object-contain mx-auto"
              />
            </div>
          )}
        </div>

        {/* Right: Extracted OCR Review & Confirm */}
        <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Extracted Line Items Review
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Verify matched ingredients, base units, and RM totals before updating pantry stock.
              </p>
            </div>
          </div>

          {scanning ? (
            <div className="py-16 text-center space-y-2">
              <ScanLine className="h-8 w-8 text-emerald-700 mx-auto animate-pulse" />
              <p className="text-sm font-medium text-slate-800">
                Reading receipt text and matching inventory items...
              </p>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <FileText className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">No active receipt scan</p>
              <p className="text-xs text-slate-500">
                Upload a grocery bill on the left or click &ldquo;Test OCR with Sample Malaysian
                Receipt&rdquo;.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier / Store
                  </label>
                  <input
                    type="text"
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Receipt Date
                  </label>
                  <input
                    type="date"
                    value={receiptDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Receipt Total ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Add</th>
                      <th className="py-2.5 px-3 font-semibold">Receipt Text & Match</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Qty</th>
                      <th className="py-2.5 px-3 font-semibold">Unit</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Total ({currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={item.addToInventory}
                            onChange={(e) =>
                              updateItem(idx, { addToInventory: e.target.checked })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                          />
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <p className="font-mono text-[11px] text-slate-500">{item.rawName}</p>
                          <select
                            value={item.matchedIngredientId ?? 'new'}
                            onChange={(e) =>
                              updateItem(idx, {
                                matchedIngredientId:
                                  e.target.value === 'new' ? null : Number(e.target.value),
                              })
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          >
                            <option value="new">
                              + Create New: {item.ingredientName}
                            </option>
                            {ingredients.map((ing) => (
                              <option key={ing.id} value={ing.id}>
                                Match: {ing.name} ({ing.unit})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min={0.01}
                            step="0.01"
                            value={item.quantity}
                            onChange={(e) =>
                              updateItem(idx, { quantity: Number(e.target.value) || 0 })
                            }
                            className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={item.unit}
                            onChange={(e) => updateItem(idx, { unit: e.target.value })}
                            className="w-14 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={item.lineTotal}
                            onChange={(e) =>
                              updateItem(idx, { lineTotal: Number(e.target.value) || 0 })
                            }
                            className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setItems([]);
                    setPreviewSrc('');
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  disabled={committing}
                  onClick={handleConfirmCommit}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {committing ? 'Updating Inventory...' : 'Confirm & Update Stock'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Receipt History */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Scanned Grocery Receipts History
          </h3>
        </div>
        {receipts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Confirmed grocery receipt scans will appear here with itemized purchase records.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {receipts.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">{r.vendorName}</p>
                  <p className="text-slate-500 mt-0.5">
                    {r.receiptDate} ·{' '}
                    {r.items
                      .map((it) => `${it.ingredientName} (${formatQty(it.quantity, it.unit)})`)
                      .join(', ')}
                  </p>
                </div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMoney(r.totalAmount, currency)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
