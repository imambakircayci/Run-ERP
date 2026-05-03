import type { QuoteStatus, SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';
import { normalizeQuoteRefKey } from '@/features/sales/utils/salesFlowDocumentResolve';

/** Sunucu eşlemesi veya statü ile «siparişe dönüştü» kabulü. */
export function quoteRowEffectiveConverted(
  r: SavedQuoteRecord,
  teklifOrderLinkMap: Record<string, string>,
): boolean {
  if (r.status === 'CONVERTED') return true;
  const qRefKey =
    normalizeQuoteRefKey(r.snapshot.document_no ?? '') || normalizeQuoteRefKey(r.quote_no ?? '');
  const pid = r.snapshot.partner_id?.trim() ?? '';
  return Boolean(pid && qRefKey && teklifOrderLinkMap[`${pid}:${qRefKey}`]);
}

/** Tek tek nokta görünümü — hub akış şeması. */
export type QuoteFlowDotKind = 'idle' | 'current' | 'done' | 'bad';

const STEP_LABELS = ['Taslak', 'Gönderildi', 'Takipte', 'Sonuç'] as const;

export function quoteFlowStepLabels(): readonly string[] {
  return STEP_LABELS;
}

export type QuoteValidityUi =
  | { kind: 'empty' }
  | { kind: 'expired' }
  | { kind: 'warn'; days: number }
  | { kind: 'date'; label: string };

function parseIsoDateLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map((x) => Number(x));
  if (!y || !m || !d) return new Date(NaN);
  return new Date(y, m - 1, d);
}

/** Geçerlilik sütunu: süre doldu, ≤7 gün kaldı uyarısı veya düz tarih. */
export function quoteValidityUi(validUntil: string, todayIso: string): QuoteValidityUi {
  const v = validUntil.trim();
  if (!v) return { kind: 'empty' };
  if (v < todayIso) return { kind: 'expired' };
  const t0 = parseIsoDateLocal(todayIso);
  const t1 = parseIsoDateLocal(v);
  if (Number.isNaN(t0.getTime()) || Number.isNaN(t1.getTime())) {
    return { kind: 'date', label: v };
  }
  const diffMs = t1.getTime() - t0.getTime();
  const days = Math.round(diffMs / 86400000);
  if (days >= 0 && days <= 7) return { kind: 'warn', days };
  return {
    kind: 'date',
    label: t1.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }),
  };
}

export function startOfWeekMonday(d: Date): Date {
  const x = new Date(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** `iso` (updated_at) geçerli hafta içinde mi (Pazartesi 00:00 – Pazar 23:59). */
export function isTimestampInCurrentCalendarWeek(iso: string, now = new Date()): boolean {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  const start = startOfWeekMonday(now).getTime();
  const end = start + 7 * 86400000;
  return t >= start && t < end;
}

/**
 * Mock ile uyumlu 4 nokta durumu:
 * - DRAFT: 1. mavi (current), diğerleri gri
 * - SENT/FOLLOW_UP: 1. yeşil (done), diğerleri gri
 * - WON: ilk iki yeşil
 * - CONVERTED: dördü yeşil
 * - LOST/EXPIRED: ilerleme yeşil; son nokta kırmızı (bad)
 */
export function getQuoteFlowDotStates(
  status: QuoteStatus,
  effectiveConverted: boolean,
): QuoteFlowDotKind[] {
  const base: QuoteFlowDotKind[] = ['idle', 'idle', 'idle', 'idle'];

  if (effectiveConverted || status === 'CONVERTED') {
    return ['done', 'done', 'done', 'done'];
  }

  switch (status) {
    case 'DRAFT':
      base[0] = 'current';
      return base;
    case 'SENT':
      base[0] = 'done';
      return base;
    case 'FOLLOW_UP':
      base[0] = 'done';
      return base;
    case 'WON':
      base[0] = 'done';
      base[1] = 'done';
      return base;
    case 'LOST':
      base[0] = 'done';
      base[1] = 'done';
      base[2] = 'done';
      base[3] = 'bad';
      return base;
    case 'EXPIRED':
      base[0] = 'done';
      base[1] = 'done';
      base[2] = 'done';
      base[3] = 'bad';
      return base;
    default:
      base[0] = 'current';
      return base;
  }
}
