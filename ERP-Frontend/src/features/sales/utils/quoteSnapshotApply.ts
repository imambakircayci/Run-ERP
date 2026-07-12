import type { QuoteSnapshot } from '@/features/sales/utils/quoteStorage';
import { randomUUID } from '@/utils/randomUUID';

/** Satır taslağı — teklif ve sipariş taslak formlarıyla uyumlu. */
export type QuoteWorkspaceLineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_discount_percent: string;
  line_discount_amount: string;
  vat_rate: string;
  otv_rate: string;
  /** Sunucu / yerel paket yapısı; alt bileşen satırları API’ye gönderilmez. */
  line_kind?: string;
  parent_key?: string | null;
  /** Sipariş ekranında API’den gelen teslim / fatura miktarları (teklifte boş). */
  delivered_quantity?: string;
  invoiced_quantity?: string;
  source_invoice_line_id?: string | null;
  return_source_invoice_quantity?: string | null;
  return_already_returned_quantity?: string | null;
  return_max_returnable_quantity?: string | null;
};

/** Sipariş API’sine giden üst kalemler (NORMAL / PACKAGE_ROOT). */
export function isWorkspaceLinePayloadRow(l: QuoteWorkspaceLineDraft): boolean {
  return l.line_kind !== 'PACKAGE_COMPONENT';
}

/** tr-format ("1.234,56") veya ham ("1234.56") sayıyı çözer. */
function parseSnapshotNum(s: string): number | null {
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

/** Görüntü değerini virgül sonrası en çok 2 haneye getirir; çözülemezse aynen bırakır. */
function format2Decimals(value: string, minFractionDigits = 0): string {
  const parsed = parseSnapshotNum(value);
  if (parsed == null) return value ?? '';
  return parsed.toLocaleString('tr-TR', { minimumFractionDigits: minFractionDigits, maximumFractionDigits: 2 });
}

export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function emptyQuoteLine(): QuoteWorkspaceLineDraft {
  return {
    key: randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '',
    line_discount_percent: '',
    line_discount_amount: '',
    vat_rate: '',
    otv_rate: '',
    line_kind: 'NORMAL',
    parent_key: null,
    delivered_quantity: '',
    invoiced_quantity: '',
  };
}

export type QuoteSnapshotApplySetters = {
  setBranchId: (v: string) => void;
  setPartnerId: (v: string) => void;
  setOrderDate: (v: string) => void;
  setDueDate: (v: string) => void;
  setQuoteValidUntil: (v: string) => void;
  setCurrency: (v: string) => void;
  setExchangeRateToTry: (v: string) => void;
  setExchangeNote: (v: string) => void;
  setDocumentNo: (v: string) => void;
  setReferenceNo: (v: string) => void;
  setWarehouseId: (v: string) => void;
  setDeliveryPolicy: (v: 'REQUIRED' | 'NOT_USED') => void;
  setHeaderDiscountType: (v: 'none' | 'percent' | 'amount') => void;
  setHeaderDiscountValue: (v: string) => void;
  setSpecialCaseCode: (v: string) => void;
  setSpecialCaseNote: (v: string) => void;
  setNotes: (v: string) => void;
  setAddressSelectionIndex: (v: string) => void;
  setAddressDetailText: (v: string) => void;
  setLines: (v: QuoteWorkspaceLineDraft[]) => void;
};

export function snapshotFromState(args: {
  branchId: string;
  partnerId: string;
  orderDate: string;
  dueDate: string;
  quoteValidUntil: string;
  currency: string;
  exchangeRateToTry: string;
  exchangeNote: string;
  documentNo: string;
  referenceNo: string;
  warehouseId: string;
  deliveryPolicy: 'REQUIRED' | 'NOT_USED';
  headerDiscountType: 'none' | 'percent' | 'amount';
  headerDiscountValue: string;
  specialCaseCode: string;
  specialCaseNote: string;
  notes: string;
  addressSelectionIndex: string;
  addressDetailText: string;
  lines: QuoteWorkspaceLineDraft[];
}): QuoteSnapshot {
  return {
    branch_id: args.branchId,
    partner_id: args.partnerId,
    order_date: args.orderDate,
    due_date: args.dueDate,
    quote_valid_until: args.quoteValidUntil,
    currency: args.currency,
    exchange_rate_to_try: args.exchangeRateToTry,
    exchange_note: args.exchangeNote,
    document_no: args.documentNo,
    reference_no: args.referenceNo,
    warehouse_id: args.warehouseId,
    delivery_policy: args.deliveryPolicy,
    header_discount_type: args.headerDiscountType,
    header_discount_value: args.headerDiscountValue,
    special_case_code: args.specialCaseCode,
    special_case_note: args.specialCaseNote,
    notes: args.notes,
    address_selection_index: args.addressSelectionIndex,
    address_detail_text: args.addressDetailText,
    lines: args.lines.map((l) => ({
      key: l.key,
      material_id: l.material_id,
      unit_of_measure_id: l.unit_of_measure_id,
      quantity: l.quantity,
      unit_price: l.unit_price,
      line_discount_percent: l.line_discount_percent,
      line_discount_amount: l.line_discount_amount,
      vat_rate: l.vat_rate,
      otv_rate: l.otv_rate,
      ...(l.line_kind && l.line_kind !== 'NORMAL' ? { line_kind: l.line_kind } : {}),
      ...(l.parent_key != null && l.parent_key !== '' ? { parent_key: l.parent_key } : {}),
      ...((l.delivered_quantity ?? '').trim() !== '' ? { delivered_quantity: l.delivered_quantity } : {}),
      ...((l.invoiced_quantity ?? '').trim() !== '' ? { invoiced_quantity: l.invoiced_quantity } : {}),
    })),
  };
}

export function applyQuoteSnapshot(s: QuoteSnapshot, setters: QuoteSnapshotApplySetters): void {
  setters.setBranchId(s.branch_id ?? '');
  setters.setPartnerId(s.partner_id ?? '');
  setters.setOrderDate(s.order_date || todayIsoDate());
  setters.setDueDate(s.due_date ?? '');
  setters.setQuoteValidUntil(s.quote_valid_until ?? '');
  setters.setCurrency(s.currency || 'TRY');
  setters.setExchangeRateToTry(s.exchange_rate_to_try ?? '');
  setters.setExchangeNote(s.exchange_note ?? '');
  setters.setDocumentNo(s.document_no ?? '');
  setters.setReferenceNo(s.reference_no ?? '');
  setters.setWarehouseId(s.warehouse_id ?? '');
  setters.setDeliveryPolicy(s.delivery_policy ?? 'REQUIRED');
  setters.setHeaderDiscountType(s.header_discount_type ?? 'none');
  setters.setHeaderDiscountValue(s.header_discount_value ?? '');
  setters.setSpecialCaseCode(s.special_case_code ?? 'NONE');
  setters.setSpecialCaseNote(s.special_case_note ?? '');
  setters.setNotes(s.notes ?? '');
  setters.setAddressSelectionIndex(s.address_selection_index ?? '');
  setters.setAddressDetailText(s.address_detail_text ?? '');
  setters.setLines(
    s.lines?.length
      ? s.lines.map((l) => ({
          key: l.key?.trim() || randomUUID(),
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          quantity:
            (l.line_kind ?? 'NORMAL') === 'PACKAGE_COMPONENT' ? l.quantity : format2Decimals(l.quantity),
          unit_price:
            (l.line_kind ?? 'NORMAL') === 'PACKAGE_COMPONENT' ? l.unit_price : format2Decimals(l.unit_price, 2),
          line_discount_percent: l.line_discount_percent,
          line_discount_amount: l.line_discount_amount,
          vat_rate: l.vat_rate,
          otv_rate: l.otv_rate ?? '',
          line_kind: l.line_kind ?? 'NORMAL',
          parent_key: l.parent_key ?? null,
          delivered_quantity: l.delivered_quantity ?? '',
          invoiced_quantity: l.invoiced_quantity ?? '',
        }))
      : [emptyQuoteLine()],
  );
}
