import type { SalesDeliveryListItem, SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';

export function parseDecimalQty(s: string | null | undefined): number {
  const n = Number(String(s ?? '0').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

/** YYYY-MM-DD veya ISO — gün kısmı. */
export function deliveryHubIsoDatePart(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const t = value.trim();
  if (t.length >= 10) return t.slice(0, 10);
  return t;
}

export function formatTrDateFromIso(iso: string | null | undefined): string {
  const d = deliveryHubIsoDatePart(iso);
  if (!d || d.length < 10) return '—';
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return '—';
  return `${day.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

export type DeliveryDateTone = 'success' | 'warning' | 'error' | 'muted';

export function deliveryHubDateTextClass(tone: DeliveryDateTone): string {
  switch (tone) {
    case 'success':
      return 'text-emerald-700';
    case 'warning':
      return 'text-amber-700';
    case 'error':
      return 'text-rose-700';
    case 'muted':
    default:
      return 'text-text-muted';
  }
}

function addDaysIso(isoDay: string, days: number): string {
  const [y, m, d] = isoDay.split('-').map((x) => parseInt(x, 10));
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export type DeliveryHubDateCell = {
  mainLabel: string;
  tone: DeliveryDateTone;
  subLine: string | null;
};

/**
 * Teslimat tarihi sütunu: bugün / termin / gecikme kuralları (tema: success / warning / error).
 */
export function deliveryHubDeliveryDateCell(
  r: SalesDeliveryListItem,
  flow: SalesOrderFlowSummaryItem | undefined,
  todayIso: string,
): DeliveryHubDateCell {
  const st = (r.status ?? '').toUpperCase();
  const openU = parseDecimalQty(r.uninvoiced_open_total_qty);
  const dPart = deliveryHubIsoDatePart(r.delivery_date);
  const duePart = flow?.due_date ? deliveryHubIsoDatePart(flow.due_date) : null;
  const mainLabel = dPart ? formatTrDateFromIso(dPart) : '—';

  if (st === 'DRAFT' && !r.document_no?.trim()) {
    const showMain = dPart ? formatTrDateFromIso(dPart) : '—';
    const sub = duePart ? `Termin: ${formatTrDateFromIso(duePart)}` : null;
    if (duePart && duePart < todayIso) {
      return { mainLabel: showMain, tone: 'error', subLine: sub };
    }
    if (duePart && duePart >= todayIso && duePart <= addDaysIso(todayIso, 7)) {
      return { mainLabel: showMain, tone: 'warning', subLine: sub };
    }
    return { mainLabel: showMain, tone: 'muted', subLine: sub };
  }

  if (st === 'POSTED' && openU > 0) {
    if (duePart && duePart < todayIso) {
      return {
        mainLabel,
        tone: 'error',
        subLine: duePart ? `Termin: ${formatTrDateFromIso(duePart)}` : null,
      };
    }
    if (dPart && dPart < todayIso) {
      return { mainLabel, tone: 'error', subLine: null };
    }
    if (duePart && duePart >= todayIso && duePart <= addDaysIso(todayIso, 7)) {
      return {
        mainLabel,
        tone: 'warning',
        subLine: `Termin: ${formatTrDateFromIso(duePart)}`,
      };
    }
    if (dPart && dPart >= todayIso && dPart <= addDaysIso(todayIso, 7)) {
      return { mainLabel, tone: 'warning', subLine: null };
    }
  }

  if (st === 'POSTED' && openU <= 0) {
    return { mainLabel, tone: 'success', subLine: null };
  }

  return { mainLabel, tone: 'muted', subLine: null };
}

export type DeliveryInvoicePillTone = 'default' | 'warning' | 'success';

export type DeliveryInvoicePill = {
  tone: DeliveryInvoicePillTone;
  label: string;
};

export function deliveryHubInvoicePillClass(tone: DeliveryInvoicePillTone): string {
  switch (tone) {
    case 'warning':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'success':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    default:
      return 'border-border bg-slate-50 text-text-body';
  }
}

export function deliveryHubInvoicePill(
  r: SalesDeliveryListItem,
  opts: { isReturn: boolean; openUninvoiced: number; openCredit: number },
): DeliveryInvoicePill {
  const { isReturn, openUninvoiced, openCredit } = opts;
  const st = (r.status ?? '').toUpperCase();

  if (isReturn) {
    if (openCredit > 0 || openUninvoiced > 0) {
      return { tone: 'warning', label: 'İade / kredi bekliyor' };
    }
    if (r.linked_invoice_count > 0) {
      return { tone: 'default', label: 'Faturalı' };
    }
    return { tone: 'default', label: '—' };
  }

  if (st === 'DRAFT') {
    return { tone: 'default', label: '—' };
  }

  if (st === 'POSTED') {
    if (openUninvoiced <= 0 && r.linked_invoice_count > 0) {
      return { tone: 'default', label: 'Faturalı' };
    }
    if (openUninvoiced > 0) {
      return { tone: 'warning', label: 'Fatura bekliyor' };
    }
    if (r.linked_invoice_count > 0) {
      return { tone: 'default', label: 'Faturalı' };
    }
  }

  return { tone: 'default', label: '—' };
}

export function deliveryHubStatusPill(
  status: string,
): { label: string; tone: 'default' | 'info' | 'success' | 'warning' | 'danger' } {
  const s = (status ?? '').toUpperCase();
  if (s === 'POSTED') return { label: 'Gönderildi', tone: 'success' };
  if (s === 'DRAFT') return { label: 'Planlı', tone: 'warning' };
  if (s === 'POSTING') return { label: 'İşleniyor', tone: 'info' };
  return { label: status || '—', tone: 'default' };
}

export function deliveryHubKalemSummary(
  r: SalesDeliveryListItem,
  flow: SalesOrderFlowSummaryItem | undefined,
): string {
  const n = r.delivered_line_count;
  const ratio = flow?.delivery_ratio;
  if (ratio != null && ratio >= 0.999) return 'Tamamlandı';
  if (ratio != null && ratio > 0) {
    return `%${Math.round(ratio * 100)} sevk · ${n} kalem`;
  }
  return `${n} kalem`;
}

export type DeliveryHubFooterStats = {
  bekleyenFatura: number;
  süresiGeçmiş: number;
  irsaliyeFaturaBekliyor: number;
};

/** Footer sayıları — filtrelenmiş liste üzerinden. */
export function deliveryHubFooterStats(rows: SalesDeliveryListItem[], todayIso: string): DeliveryHubFooterStats {
  let bekleyenFatura = 0;
  let süresiGeçmiş = 0;
  let irsaliyeFaturaBekliyor = 0;

  for (const r of rows) {
    const st = (r.status ?? '').toUpperCase();
    const openU = parseDecimalQty(r.uninvoiced_open_total_qty);
    const dPart = deliveryHubIsoDatePart(r.delivery_date);

    if (st === 'POSTED' && openU > 0) bekleyenFatura++;
    if (st === 'POSTED' && openU > 0 && dPart && dPart < todayIso) süresiGeçmiş++;
    if (st === 'POSTED' && r.linked_invoice_count === 0 && openU > 0) irsaliyeFaturaBekliyor++;
  }

  return { bekleyenFatura, süresiGeçmiş, irsaliyeFaturaBekliyor };
}

export function deliveryHubTodayIsoLocal(): string {
  const t = new Date();
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const d = String(t.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
