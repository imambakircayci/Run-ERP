import { bumpDocumentSequenceFromExisting } from '@/features/sales/utils/documentNumbering';
import { randomUUID } from '@/utils/randomUUID';

export type QuoteStatus = 'DRAFT' | 'SENT' | 'FOLLOW_UP' | 'WON' | 'LOST' | 'EXPIRED' | 'CONVERTED';

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: 'Taslak',
  SENT: 'Gönderildi',
  FOLLOW_UP: 'Takipte',
  WON: 'Kazanıldı',
  LOST: 'Kaybedildi',
  EXPIRED: 'Süresi doldu',
  CONVERTED: 'Siparişe dönüştü',
};

export type QuoteLinePersist = {
  /** Satır kimliği (paket alt satırlarında parent_key ile eşleşme için). */
  key?: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_discount_percent: string;
  line_discount_amount: string;
  vat_rate: string;
  /** ÖTV % — eski kayıtlarda yok */
  otv_rate?: string;
  line_kind?: string;
  parent_key?: string | null;
  delivered_quantity?: string;
  invoiced_quantity?: string;
};

export type QuoteSnapshot = {
  branch_id: string;
  partner_id: string;
  order_date: string;
  due_date: string;
  quote_valid_until: string;
  currency: string;
  exchange_rate_to_try: string;
  exchange_note: string;
  document_no: string;
  reference_no: string;
  warehouse_id: string;
  delivery_policy: 'REQUIRED' | 'NOT_USED';
  header_discount_type: 'none' | 'percent' | 'amount';
  header_discount_value: string;
  notes: string;
  special_case_code?: string;
  special_case_note?: string;
  address_selection_index: string;
  address_detail_text: string;
  lines: QuoteLinePersist[];
};

export type SavedQuoteRecord = {
  id: string;
  quote_no?: string;
  name: string;
  status: QuoteStatus;
  updated_at: string;
  snapshot: QuoteSnapshot;
  /** Revizyon zinciri kökü (ilk teklif id); yoksa bu kayıt kök */
  parent_quote_id?: string;
  /** Sürüm no, varsayılan 1 */
  version?: number;
  revision_note?: string;
};

const LIST_KEY = 'erp-sales-quotes-index';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Süresi geçmiş DRAFT/SENT teklifleri EXPIRED yapar ve gerekirse localStorage'a yazar. */
export function markExpiredQuotes(rows: SavedQuoteRecord[]): SavedQuoteRecord[] {
  const today = todayIsoDate();
  let changed = false;
  const out = rows.map((r) => {
    const u = r.snapshot?.quote_valid_until?.trim();
    if (!u || u.length < 8) return r;
    if (r.status !== 'DRAFT' && r.status !== 'SENT') return r;
    if (u < today) {
      changed = true;
      return { ...r, status: 'EXPIRED' as QuoteStatus, updated_at: new Date().toISOString() };
    }
    return r;
  });
  if (changed) {
    saveQuoteIndex(out);
  }
  return out;
}

export function loadQuoteIndex(): SavedQuoteRecord[] {
  try {
    const raw = localStorage.getItem(LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedQuoteRecord[];
    if (!Array.isArray(parsed)) return [];
    for (const row of parsed) {
      if (row.quote_no) {
        bumpDocumentSequenceFromExisting('quote', row.quote_no);
      } else {
        bumpDocumentSequenceFromExisting('quote', row.snapshot?.document_no);
      }
    }
    return markExpiredQuotes(parsed);
  } catch {
    return [];
  }
}

export function saveQuoteIndex(rows: SavedQuoteRecord[]) {
  localStorage.setItem(LIST_KEY, JSON.stringify(rows));
}

export function upsertQuote(record: SavedQuoteRecord) {
  if (record.quote_no) {
    bumpDocumentSequenceFromExisting('quote', record.quote_no);
  }
  bumpDocumentSequenceFromExisting('quote', record.snapshot.document_no);
  const list = loadQuoteIndex().filter((r) => r.id !== record.id);
  list.push(record);
  list.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  saveQuoteIndex(list);
}

export function deleteQuote(id: string) {
  saveQuoteIndex(loadQuoteIndex().filter((r) => r.id !== id));
}

export function duplicateQuote(sourceId: string): SavedQuoteRecord | null {
  const source = loadQuoteIndex().find((row) => row.id === sourceId);
  if (!source) return null;
  const snapshot: QuoteSnapshot = JSON.parse(JSON.stringify(source.snapshot));
  const sourceNo = source.quote_no?.trim() || source.snapshot.document_no?.trim() || '';
  snapshot.document_no = '';
  snapshot.reference_no = sourceNo || snapshot.reference_no || '';
  const duplicated: SavedQuoteRecord = {
    id: randomUUID(),
    quote_no: undefined,
    name: `${source.name} (Kopya)`,
    status: 'DRAFT',
    updated_at: new Date().toISOString(),
    snapshot,
    version: 1,
    parent_quote_id: undefined,
    revision_note: undefined,
  };
  upsertQuote(duplicated);
  return duplicated;
}

function _maxVersionInChain(list: SavedQuoteRecord[], rootId: string): number {
  let m = 1;
  for (const r of list) {
    const inChain = r.id === rootId || r.parent_quote_id === rootId;
    if (!inChain) continue;
    const v = r.version ?? 1;
    if (v > m) m = v;
  }
  return m;
}

/** Orijinali değiştirmeden yeni sürüm taslağı oluşturur (yeni id, DRAFT, version+1). */
export function reviseQuote(sourceId: string, note?: string): SavedQuoteRecord | null {
  const list = loadQuoteIndex();
  const source = list.find((row) => row.id === sourceId);
  if (!source) return null;
  const rootId = source.parent_quote_id ?? source.id;
  const nextVer = _maxVersionInChain(list, rootId) + 1;
  const snapshot: QuoteSnapshot = JSON.parse(JSON.stringify(source.snapshot));
  snapshot.document_no = '';
  const baseRef = source.quote_no?.trim() || source.snapshot.document_no?.trim() || '';
  snapshot.reference_no = baseRef ? `${baseRef}-Rv${nextVer}` : snapshot.reference_no || '';
  const rec: SavedQuoteRecord = {
    id: randomUUID(),
    quote_no: undefined,
    name: `${source.name} · Rev ${nextVer}`,
    status: 'DRAFT',
    updated_at: new Date().toISOString(),
    snapshot,
    parent_quote_id: rootId,
    version: nextVer,
    revision_note: note?.trim() || undefined,
  };
  upsertQuote(rec);
  return rec;
}
