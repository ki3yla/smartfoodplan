import {
  AlertTriangle,
  CheckCircle2,
  CircleDollarSign,
  PackageX,
  TrendingUp,
} from 'lucide-react';
import type { FeasibilityStatus } from '../types';

export function FeasibilityBadge({ status }: { status: FeasibilityStatus }) {
  const config: Record<
    FeasibilityStatus,
    { bg: string; text: string; border: string; Icon: typeof CheckCircle2 }
  > = {
    Feasible: {
      bg: 'bg-emerald-50',
      text: 'text-emerald-800',
      border: 'border-emerald-200',
      Icon: CheckCircle2,
    },
    Moderate: {
      bg: 'bg-amber-50',
      text: 'text-amber-800',
      border: 'border-amber-200',
      Icon: AlertTriangle,
    },
    'High Cost': {
      bg: 'bg-orange-50',
      text: 'text-orange-800',
      border: 'border-orange-200',
      Icon: TrendingUp,
    },
    'Insufficient Stock': {
      bg: 'bg-red-50',
      text: 'text-red-800',
      border: 'border-red-200',
      Icon: PackageX,
    },
    'Over Budget': {
      bg: 'bg-rose-50',
      text: 'text-rose-800',
      border: 'border-rose-200',
      Icon: CircleDollarSign,
    },
  };

  const c = config[status] || config.Moderate;
  const Icon = c.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${c.bg} ${c.text} ${c.border}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}

export function StockLevelLabel({
  stockQty,
  minStockQty,
}: {
  stockQty: number;
  minStockQty: number;
}) {
  if (stockQty <= minStockQty * 0.5) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
        <PackageX className="h-3.5 w-3.5" aria-hidden="true" />
        Critical
      </span>
    );
  }
  if (stockQty <= minStockQty) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Low Stock
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      Healthy
    </span>
  );
}
