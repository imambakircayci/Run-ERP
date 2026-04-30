import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import type { SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';

/** Teklif no / quote_reference karşılaştırması: boşluk, ince boşluk vb. */
export function normalizeQuoteRefKey(raw: string): string {
  return String(raw ?? '')
    .replace(/[\s\u00a0\u2000-\u200b\ufeff]/g, '')
    .trim();
}

function isoDatePrefix(raw: string | null | undefined): string {
  const t = String(raw ?? '').trim();
  if (!t) return '';
  return t.slice(0, 10);
}

export function findFlowSummaryByQuoteRef(
  rows: SalesOrderFlowSummaryItem[],
  quoteDocumentNo: string,
  quoteDate?: string | null,
): SalesOrderFlowSummaryItem | null {
  const ref = normalizeQuoteRefKey(quoteDocumentNo);
  if (!ref) return null;
  const candidates = rows.filter((r) => normalizeQuoteRefKey(r.quote_reference ?? '') === ref);
  if (!candidates.length) return null;
  const qd = isoDatePrefix(quoteDate);
  if (qd) {
    const byDate = candidates.find((r) => isoDatePrefix(r.quote_date) === qd);
    if (byDate) return byDate;
  }
  return candidates[0];
}

export function findFlowSummaryByOrderId(rows: SalesOrderFlowSummaryItem[], orderId: string): SalesOrderFlowSummaryItem | null {
  if (!orderId.trim()) return null;
  return rows.find((r) => r.id === orderId) ?? null;
}

export function findLocalQuoteForOrder(
  quotes: SavedQuoteRecord[],
  quoteRef: string,
  quoteDate?: string | null,
): SavedQuoteRecord | null {
  const ref = normalizeQuoteRefKey(quoteRef);
  if (!ref) return null;
  const candidates = quotes.filter((q) => {
    const doc = normalizeQuoteRefKey(q.snapshot?.document_no ?? '') || normalizeQuoteRefKey(q.quote_no ?? '');
    return doc === ref;
  });
  if (!candidates.length) return null;
  const qd = isoDatePrefix(quoteDate);
  if (qd) {
    const byDate = candidates.find((q) => isoDatePrefix(q.snapshot?.order_date) === qd);
    if (byDate) return byDate;
  }
  return [...candidates].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
}
