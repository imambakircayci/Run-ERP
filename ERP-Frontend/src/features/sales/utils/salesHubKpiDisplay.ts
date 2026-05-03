import type { SalesDeliveryListItem, SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import type { SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';
import { computeQuoteSnapshotTotals } from '@/features/sales/utils/quoteSnapshotTotals';
import { parseDecimalQty } from '@/features/sales/utils/deliveryHubTableDisplay';

const QUOTE_ACTIVE = new Set(['DRAFT', 'SENT', 'FOLLOW_UP']);

/** YYYY-MM-DD */
export function isoDatePrefix(iso: string | null | undefined): string {
  const s = (iso ?? '').trim();
  if (!s) return '';
  const i = s.indexOf('T');
  return i > 0 ? s.slice(0, i) : s.slice(0, 10);
}

/** Mock tarzı kısa TRY: ₺840K, ₺3.2M */
export function formatCompactTry(amount: number): string {
  if (!Number.isFinite(amount)) return '₺0';
  const a = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (a >= 1_000_000) {
    const v = amount / 1_000_000;
    const t = v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, '');
    return `${sign}₺${t}M`;
  }
  if (a >= 1_000) {
    const v = Math.round(amount / 1_000);
    return `${sign}₺${v.toLocaleString('tr-TR')}K`;
  }
  return `${sign}₺${Math.round(amount).toLocaleString('tr-TR')}`;
}

export function quoteHubOpenTotalsTry(quotes: SavedQuoteRecord[]): { draft: number; sent: number; followUp: number; totalTry: number } {
  let draft = 0;
  let sent = 0;
  let followUp = 0;
  let totalTry = 0;

  for (const q of quotes) {
    const st = (q.status ?? '').toUpperCase();
    if (!QUOTE_ACTIVE.has(st)) continue;
    if (st === 'DRAFT') draft += 1;
    else if (st === 'SENT') sent += 1;
    else if (st === 'FOLLOW_UP') followUp += 1;

    const t = computeQuoteSnapshotTotals(q.snapshot);
    const cur = (q.snapshot.currency ?? 'TRY').trim().toUpperCase();
    const rate = Number(String(q.snapshot.exchange_rate_to_try ?? '1').replace(',', '.'));
    const fx = Number.isFinite(rate) && rate > 0 ? rate : 1;
    totalTry += cur === 'TRY' ? t.grandIncVat : t.grandIncVat * fx;
  }

  return { draft, sent, followUp, totalTry };
}

/** Sipariş kartı alt satır 1 — açık sipariş durumları (flow özeti). */
export function orderHubStatusBreakdownLine(flow: SalesOrderFlowSummaryItem[]): string {
  const rows = flow.filter(
    (r) =>
      (r.order_kind ?? 'NORMAL').toUpperCase() === 'NORMAL' &&
      (r.siparis_step ?? '') !== 'cancelled' &&
      (r.status ?? '').toUpperCase() !== 'INVOICED',
  );
  const m: Record<string, number> = {};
  for (const r of rows) {
    const s = (r.status ?? '').toUpperCase();
    m[s] = (m[s] ?? 0) + 1;
  }
  const parts: string[] = [];
  const push = (key: string, label: string) => {
    const n = m[key];
    if (n) parts.push(`${n} ${label}`);
  };
  push('DRAFT', 'taslak');
  push('CONFIRMED', 'onaylı');
  push('PARTIALLY_DELIVERED', 'kısmi teslim');
  push('DELIVERED', 'teslim');
  push('PARTIALLY_INVOICED', 'kısmen faturalı');
  return parts.length ? parts.join(' · ') : '—';
}

function hubDeliveryIsReturn(r: SalesDeliveryListItem): boolean {
  return (r.sales_order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
}

/** Pazartesi başlangıçlı hafta (yerel saat), tarih string YYYY-MM-DD */
export function weekRangeIsoToday(): { weekStart: string; weekEnd: string } {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { weekStart: fmt(mon), weekEnd: fmt(sun) };
}

export function deliveryHubBuckets(
  deliveries: SalesDeliveryListItem[],
  todayIso: string,
): { overdue: number; today: number; thisWeek: number } {
  const { weekStart, weekEnd } = weekRangeIsoToday();
  let overdue = 0;
  let today = 0;
  let thisWeek = 0;

  for (const r of deliveries) {
    if (hubDeliveryIsReturn(r)) continue;
    const st = (r.status ?? '').toUpperCase();
    const dPart = isoDatePrefix(r.delivery_date);
    const openU = parseDecimalQty(r.uninvoiced_open_total_qty);

    if (st !== 'POSTED' || !dPart) continue;

    if (dPart === todayIso) today += 1;
    if (dPart >= weekStart && dPart <= weekEnd) thisWeek += 1;
    if (dPart < todayIso && openU > 0) overdue += 1;
  }

  return { overdue, today, thisWeek };
}
