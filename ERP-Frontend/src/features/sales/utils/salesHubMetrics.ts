import type {
  SalesDeliveryListItem,
  SalesInvoiceListItem,
  SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import type { SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';

export type SalesHubPeriod = 'today' | 'week' | 'month' | 'quarter' | 'year';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Takvim günü bazlı aralık (yerel saat). */
export function getPeriodDateRange(period: SalesHubPeriod, now = new Date()): { from: string; to: string } {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const to = formatIsoDate(end);

  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (period) {
    case 'today':
      break;
    case 'week':
      start.setDate(start.getDate() - 6);
      break;
    case 'month':
      start.setDate(1);
      break;
    case 'quarter': {
      const m = start.getMonth();
      start.setMonth(m - (m % 3), 1);
      break;
    }
    case 'year':
      start.setMonth(0, 1);
      break;
    default:
      break;
  }

  return { from: formatIsoDate(start), to };
}

/** ISO tarih string'i gün başına (YYYY-MM-DD karşılaştırması). */
export function isoDatePrefix(iso: string | null | undefined): string {
  const s = (iso ?? '').trim();
  if (!s) return '';
  const i = s.indexOf('T');
  return i > 0 ? s.slice(0, i) : s.slice(0, 10);
}

export function quotesInUpdatedRange(
  rows: SavedQuoteRecord[],
  fromIso: string,
  toIso: string,
): SavedQuoteRecord[] {
  const from = fromIso.trim();
  const to = toIso.trim();
  return rows.filter((r) => {
    const d = isoDatePrefix(r.updated_at);
    if (!d) return false;
    return d >= from && d <= to;
  });
}

const ACTIVE_ORDER_STATUSES = new Set([
  'CONFIRMED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'PARTIALLY_INVOICED',
  'DRAFT',
]);

export function countOpenOrdersInPeriod(flow: SalesOrderFlowSummaryItem[]): number {
  return flow.filter((r) => {
    if ((r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN') return false;
    if ((r.siparis_step ?? '') === 'cancelled') return false;
    const st = (r.status ?? '').toUpperCase();
    return ACTIVE_ORDER_STATUSES.has(st) && st !== 'INVOICED';
  }).length;
}

export function countPendingDeliveryAlerts(flow: SalesOrderFlowSummaryItem[]): number {
  let n = 0;
  for (const r of flow) {
    if ((r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN') continue;
    const pol = (r.delivery_note_policy || 'REQUIRED').trim().toUpperCase();
    if (pol !== 'REQUIRED') continue;
    if (r.teslimat_step === 'done') continue;
    const due = r.due_date?.trim();
    if (!due) continue;
    const today = formatIsoDate(new Date());
    if (due < today) n += 1;
  }
  return n;
}

function uninvoicedQty(r: SalesDeliveryListItem): number {
  const x = Number(String(r.uninvoiced_open_total_qty ?? '0').replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
}

export function countDeliveriesNeedingInvoice(deliveries: SalesDeliveryListItem[]): number {
  return deliveries.filter((r) => uninvoicedQty(r) > 0 && !hubDeliveryIsReturn(r)).length;
}

function hubDeliveryIsReturn(r: SalesDeliveryListItem): boolean {
  return (r.sales_order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
}

export function overdueDueOrdersForAttention(flow: SalesOrderFlowSummaryItem[]): SalesOrderFlowSummaryItem[] {
  const today = formatIsoDate(new Date());
  return flow.filter((r) => {
    if ((r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN') return false;
    const due = r.due_date?.trim();
    if (!due || due >= today) return false;
    return r.teslimat_step !== 'done';
  });
}

export type HubAttentionItem = {
  id: string;
  tone: 'red' | 'orange' | 'blue';
  title: string;
  sub: string;
  href: string;
  linkLabel: string;
};

export function buildAttentionItems(args: {
  flow: SalesOrderFlowSummaryItem[];
  deliveries: SalesDeliveryListItem[];
  quotes: SavedQuoteRecord[];
  invoices: SalesInvoiceListItem[];
  partnerLabel: (partnerId: string) => string;
}): HubAttentionItem[] {
  const items: HubAttentionItem[] = [];
  const overdue = overdueDueOrdersForAttention(args.flow).slice(0, 5);
  if (overdue.length > 0) {
    const nos = overdue
      .map((r) => r.document_no?.trim() || r.id.slice(0, 8))
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ');
    items.push({
      id: 'due-order',
      tone: 'red',
      title: `${overdue.length} sipariş teslim terminini geçti`,
      sub: `${nos}${overdue.length > 3 ? '…' : ''}`,
      href: '/dashboard/sales/teklif-listesi?tab=order',
      linkLabel: 'Sipariş listesine git →',
    });
  }

  const invNeed = args.deliveries.filter((d) => uninvoicedQty(d) > 0 && !hubDeliveryIsReturn(d)).slice(0, 5);
  if (invNeed.length > 0) {
    const nos = invNeed
      .map((r) => r.document_no?.trim() || r.order_document_no?.trim() || r.id.slice(0, 8))
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ');
    items.push({
      id: 'del-inv',
      tone: 'orange',
      title: `${invNeed.length} irsaliye fatura bekliyor`,
      sub: nos,
      href: '/dashboard/sales/teklif-listesi?tab=delivery',
      linkLabel: 'Teslimatlara git →',
    });
  }

  const today = formatIsoDate(new Date());
  for (const q of args.quotes) {
    const vu = q.snapshot.quote_valid_until?.trim();
    if (!vu || vu >= today) continue;
    const st = (q.status ?? '').toUpperCase();
    if (st === 'CONVERTED' || st === 'LOST') continue;
    const no = q.quote_no?.trim() || q.snapshot.document_no?.trim() || q.name;
    const part = q.snapshot.partner_id ? args.partnerLabel(q.snapshot.partner_id) : '';
    items.push({
      id: `q-exp-${q.id}`,
      tone: 'orange',
      title: `Teklif süresi doldu: ${no}`,
      sub: part,
      href: `/dashboard/sales/teklif?id=${encodeURIComponent(q.id)}`,
      linkLabel: 'Teklifi aç →',
    });
    if (items.filter((i) => i.id.startsWith('q-exp')).length >= 2) break;
  }

  for (const inv of args.invoices) {
    const k = (inv.invoice_kind ?? 'STANDARD').toUpperCase();
    if (k === 'CREDIT_NOTE') continue;
    const es = (inv.e_invoice_status ?? '').toLowerCase();
    if (!es || es.includes('gönder') || es === 'success' || es === 'delivered') continue;
    if (es.includes('hata') || es.includes('error') || es.includes('fail') || es.includes('red')) {
      const part = args.partnerLabel(inv.partner_id);
      items.push({
        id: `ef-err-${inv.id}`,
        tone: 'orange',
        title: `e-Fatura: ${inv.document_no?.trim() || inv.id.slice(0, 8)}`,
        sub: part,
        href: `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(inv.id)}&returnTo=${encodeURIComponent('/dashboard/sales')}`,
        linkLabel: 'Faturayı aç →',
      });
      break;
    }
  }

  const returnOpen = args.flow.filter((r) => (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN' && (r.status ?? '') !== 'INVOICED');
  if (returnOpen.length > 0) {
    items.push({
      id: 'return-open',
      tone: 'blue',
      title: `${returnOpen.length} açık iade siparişi`,
      sub: 'İade siparişleri ve kredi notları sekmesinden izleyin.',
      href: '/dashboard/sales/teklif-listesi?tab=return',
      linkLabel: 'İadelere git →',
    });
  }

  return items.slice(0, 8);
}

export type MonthlyInvoiceBucket = {
  key: string;
  label: string;
  count: number;
};

export function bucketPostedInvoicesByMonth(
  invoices: SalesInvoiceListItem[],
  monthsBack: number,
  now = new Date(),
): MonthlyInvoiceBucket[] {
  const buckets: MonthlyInvoiceBucket[] = [];
  for (let i = monthsBack - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    const label = d.toLocaleDateString('tr-TR', { month: 'short' });
    buckets.push({ key, label, count: 0 });
  }
  const keySet = new Set(buckets.map((b) => b.key));
  for (const inv of invoices) {
    const p = isoDatePrefix(inv.invoice_date);
    if (!p || p.length < 7) continue;
    const key = p.slice(0, 7);
    if (!keySet.has(key)) continue;
    const b = buckets.find((x) => x.key === key);
    if (b) b.count += 1;
  }
  return buckets;
}

export function funnelCounts(flow: SalesOrderFlowSummaryItem[]): {
  teklifLinked: number;
  siparis: number;
  teslimat: number;
  fatura: number;
  iade: number;
} {
  let teklifLinked = 0;
  let siparis = 0;
  let teslimat = 0;
  let fatura = 0;
  let iade = 0;
  for (const r of flow) {
    if ((r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN') {
      iade += 1;
      continue;
    }
    if (r.teklif_step === 'linked') teklifLinked += 1;
    if (r.siparis_step === 'active' || r.siparis_step === 'draft') siparis += 1;
    if (r.teslimat_step === 'partial' || r.teslimat_step === 'done') teslimat += 1;
    if (r.fatura_step === 'partial' || r.fatura_step === 'done' || (r.posted_invoice_count ?? 0) > 0) fatura += 1;
  }
  return { teklifLinked, siparis, teslimat, fatura, iade };
}
