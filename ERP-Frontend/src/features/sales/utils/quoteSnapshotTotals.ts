import type { QuoteSnapshot } from '@/features/sales/utils/quoteStorage';
import { computeOrderMoneyTotals, type LineMoneyInput } from '@/features/sales/utils/salesTotals';

function parseNum(s: string | undefined | null): number | null {
  const raw = (s ?? '').trim();
  if (raw === '') return null;
  const stripped = raw.replace(/\s/g, '');
  const hasComma = stripped.includes(',');
  const hasDot = stripped.includes('.');
  let normalized = stripped;
  if (hasComma && hasDot) {
    normalized = stripped.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = stripped.replace(',', '.');
  } else if (stripped.split('.').length > 2) {
    const parts = stripped.split('.');
    const decimal = parts.pop() ?? '';
    normalized = `${parts.join('')}.${decimal}`;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** LocalStorage teklif snapshot’ı için satır sayısı ve para toplamları (teklif ekranındaki compute ile uyumlu). */
export function computeQuoteSnapshotTotals(snapshot: QuoteSnapshot) {
  const moneyLines: LineMoneyInput[] = snapshot.lines
    .filter((l) => l.material_id?.trim() && l.unit_of_measure_id?.trim())
    .map((l) => {
      const qty = parseNum(l.quantity) ?? 0;
      const unitEx = parseNum(l.unit_price) ?? 0;
      const vat = parseNum(l.vat_rate) ?? 0;
      const otv = parseNum(l.otv_rate) ?? 0;
      return {
        quantity: qty,
        unitPriceEx: unitEx,
        vatRatePercent: vat,
        otvRatePercent: otv,
        lineDiscountPercent: parseNum(l.line_discount_percent),
        lineDiscountAmount: parseNum(l.line_discount_amount),
      };
    })
    .filter((l) => l.quantity > 0);

  const hdv = parseNum(snapshot.header_discount_value);
  return computeOrderMoneyTotals({
    lines: moneyLines,
    headerDiscountType: snapshot.header_discount_type,
    headerDiscountValue: hdv,
  });
}

export function countQuoteLinesWithMaterial(snapshot: QuoteSnapshot): number {
  return snapshot.lines.filter((l) => l.material_id?.trim() && l.unit_of_measure_id?.trim()).length;
}
