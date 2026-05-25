import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import type { PartnerResponse } from '@/types';

export function partnerDisplayLabel(p: PartnerResponse): string {
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (person) return person;
  return p.code;
}

export function parseFlowGrandTotal(row: SalesOrderFlowSummaryItem | null | undefined): number | null {
  if (!row) return null;
  const v = row.grand_total_inc_vat;
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function parseApiDecimal(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const n = Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function deliveryTransportLabel(tm: string | null | undefined): string {
  const t = (tm ?? '').trim().toUpperCase();
  if (t === 'OWN_VEHICLE') return 'Kendi aracımız';
  if (t === 'CARGO_COMPANY') return 'Kargo firması';
  if (t === 'CUSTOMER_PICKUP') return 'Müşteri teslim alır';
  return tm?.trim() || '—';
}

export function deliveryNotePolicyLabel(policy: string | null | undefined): string {
  const p = (policy ?? 'REQUIRED').trim().toUpperCase();
  if (p === 'NOT_USED') return 'İrsaliyesiz';
  return 'İrsaliyeli';
}

export function formatTrDateCompact(iso: string | null | undefined): string {
  if (!iso?.trim()) return '—';
  const s = iso.trim().slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return iso;
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}
