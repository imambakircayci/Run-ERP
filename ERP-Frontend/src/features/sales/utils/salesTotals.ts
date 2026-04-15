/** Satış satırları: birim fiyatlar KDV hariç (ERP kartı ile uyumlu). */

export type LineMoneyInput = {
  quantity: number;
  unitPriceEx: number;
  vatRatePercent: number;
  lineDiscountPercent: number | null;
  lineDiscountAmount: number | null;
};

export function applyLineDiscounts(
  lineNetEx: number,
  pct: number | null,
  amt: number | null,
): number {
  let n = lineNetEx;
  if (pct != null && Number.isFinite(pct) && pct > 0) {
    n -= n * (pct / 100);
  }
  if (amt != null && Number.isFinite(amt) && amt > 0) {
    n -= amt;
  }
  return Math.max(0, n);
}

export function lineGrossExVat(qty: number, unitEx: number): number {
  if (!Number.isFinite(qty) || !Number.isFinite(unitEx)) return 0;
  return qty * unitEx;
}

export function lineVatAmount(netExAfterLineDiscount: number, vatPct: number): number {
  if (!Number.isFinite(netExAfterLineDiscount) || !Number.isFinite(vatPct)) return 0;
  return netExAfterLineDiscount * (vatPct / 100);
}

export type OrderTotalsInput = {
  lines: LineMoneyInput[];
  headerDiscountType: 'none' | 'percent' | 'amount';
  headerDiscountValue: number | null;
};

export type OrderTotalsResult = {
  subtotalEx: number;
  lineLevelDiscountEx: number;
  afterLineDiscountEx: number;
  headerDiscountEx: number;
  netExAfterHeader: number;
  vatTotal: number;
  grandIncVat: number;
};

export function computeOrderMoneyTotals(input: OrderTotalsInput): OrderTotalsResult {
  const lineNets = input.lines.map((l) => {
    const gross = lineGrossExVat(l.quantity, l.unitPriceEx);
    const after = applyLineDiscounts(gross, l.lineDiscountPercent, l.lineDiscountAmount);
    return { netEx: after, vat: l.vatRatePercent };
  });

  const subtotalEx = input.lines.reduce((s, l) => s + lineGrossExVat(l.quantity, l.unitPriceEx), 0);
  const afterLineDiscountEx = lineNets.reduce((s, x) => s + x.netEx, 0);
  const lineLevelDiscountEx = Math.max(0, subtotalEx - afterLineDiscountEx);

  let headerDiscountEx = 0;
  let adjusted = lineNets.map((x) => ({ ...x }));

  if (input.headerDiscountType === 'percent' && input.headerDiscountValue != null) {
    const p = input.headerDiscountValue;
    if (Number.isFinite(p) && p > 0) {
      const factor = 1 - p / 100;
      headerDiscountEx = afterLineDiscountEx * (p / 100);
      adjusted = lineNets.map((x) => ({ netEx: x.netEx * factor, vat: x.vat }));
    }
  } else if (input.headerDiscountType === 'amount' && input.headerDiscountValue != null) {
    const amt = input.headerDiscountValue;
    if (Number.isFinite(amt) && amt > 0 && afterLineDiscountEx > 0) {
      const applied = Math.min(amt, afterLineDiscountEx);
      headerDiscountEx = applied;
      adjusted = lineNets.map((x) => {
        const ratio = x.netEx / afterLineDiscountEx;
        return { netEx: Math.max(0, x.netEx - applied * ratio), vat: x.vat };
      });
    }
  }

  const netExAfterHeader = adjusted.reduce((s, x) => s + x.netEx, 0);
  const vatTotal = adjusted.reduce((s, x) => s + lineVatAmount(x.netEx, x.vat), 0);
  const grandIncVat = netExAfterHeader + vatTotal;

  return {
    subtotalEx,
    lineLevelDiscountEx,
    afterLineDiscountEx,
    headerDiscountEx,
    netExAfterHeader,
    vatTotal,
    grandIncVat,
  };
}

export function formatMoneyTr(n: number, currency = 'TRY'): string {
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: currency.length === 3 ? currency : 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}
