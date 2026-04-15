import { bumpDocumentSequenceFromExisting } from '@/features/sales/utils/documentNumbering';

export type QuoteStatus = 'DRAFT' | 'SENT' | 'FOLLOW_UP' | 'WON' | 'LOST' | 'EXPIRED';

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: 'Taslak',
  SENT: 'Gönderildi',
  FOLLOW_UP: 'Takipte',
  WON: 'Kazanıldı',
  LOST: 'Kaybedildi',
  EXPIRED: 'Süresi doldu',
};

export type QuoteLinePersist = {
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_discount_percent: string;
  line_discount_amount: string;
  vat_rate: string;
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
};

const LIST_KEY = 'erp-sales-quotes-index';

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
    return parsed;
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
    id: crypto.randomUUID(),
    quote_no: undefined,
    name: `${source.name} (Kopya)`,
    status: 'DRAFT',
    updated_at: new Date().toISOString(),
    snapshot,
  };
  upsertQuote(duplicated);
  return duplicated;
}
