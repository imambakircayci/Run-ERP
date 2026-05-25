import type { SalesOrderCreateFromQuotePayload, SalesOrderLineInput } from '@/features/sales/services/salesApi';

export function normalizeSalesCurrencyCode(code: string): string {
  const c = code.trim().toUpperCase();
  if (c === 'TL') return 'TRY';
  return c.length > 3 ? c.slice(0, 3) : c;
}

export function buildSalesOrderFromQuotePayload(input: {
  partner_id: string;
  order_date: string;
  due_date: string | null;
  currency_code: string;
  exchange_rate: number | null;
  exchange_rate_date: string | null;
  document_no: string | null;
  reference_no: string | null;
  delivery_note_policy: 'REQUIRED' | 'NOT_USED';
  warehouse_id: string | null;
  header_discount_type: 'none' | 'percent' | 'amount';
  header_discount_value: number | null;
  notes: string | null;
  ship_to_address_snapshot?: string | null;
  order_title?: string | null;
  special_case_code?: string | null;
  special_case_note?: string | null;
  lines: SalesOrderLineInput[];
  quote_reference: string;
  quote_date: string;
}): SalesOrderCreateFromQuotePayload {
  const cc = normalizeSalesCurrencyCode(input.currency_code);
  const needsFx = cc !== 'TRY';
  return {
    partner_id: input.partner_id,
    order_date: input.order_date,
    due_date: input.due_date,
    currency_code: cc,
    exchange_rate: needsFx ? input.exchange_rate : null,
    exchange_rate_date: needsFx ? input.exchange_rate_date : null,
    document_no: input.document_no,
    reference_no: input.reference_no,
    delivery_note_policy: input.delivery_note_policy,
    warehouse_id: input.warehouse_id,
    header_discount_type: input.header_discount_type,
    header_discount_value: input.header_discount_value,
    notes: input.notes,
    ship_to_address_snapshot: input.ship_to_address_snapshot ?? null,
    order_title: input.order_title ?? null,
    special_case_code: input.special_case_code ?? null,
    special_case_note: input.special_case_note ?? null,
    lines: input.lines,
    quote_reference: input.quote_reference.trim(),
    quote_date: input.quote_date,
  };
}
