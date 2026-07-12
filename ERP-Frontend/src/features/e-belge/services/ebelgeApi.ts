import api from '@/services/api';
import type { ErrorRow, IncomingDoc, OutgoingDoc, TimelineEvent } from '../types';

export type OutgoingResponse = {
  configured: boolean;
  ok?: boolean;
  message?: string;
  items: OutgoingDoc[];
  total: number;
  page: number;
  pageSize: number;
};

export type IncomingResponse = {
  configured: boolean;
  ok?: boolean;
  message?: string;
  items: IncomingDoc[];
  total: number;
  page: number;
  pageSize: number;
};

export type DrawerDetail = {
  info: { k: string; v: string; mono?: boolean }[];
  timeline: TimelineEvent[];
};

export async function fetchOutgoing(
  params: { page?: number; pageSize?: number; search?: string } = {},
): Promise<OutgoingResponse> {
  const { data } = await api.get<{ data: OutgoingResponse }>('/api/v1/ebelge/outgoing', { params });
  return data.data;
}

export async function fetchIncoming(
  params: { page?: number; pageSize?: number; search?: string } = {},
): Promise<IncomingResponse> {
  const { data } = await api.get<{ data: IncomingResponse }>('/api/v1/ebelge/incoming', { params });
  return data.data;
}

export async function answerIncoming(uuid: string, decision: 'KABUL' | 'RED', note?: string): Promise<void> {
  await api.post(`/api/v1/ebelge/incoming/${uuid}/answer`, { decision, note: note ?? null });
}

export type CreateInvoiceLine = {
  name: string;
  quantity: number;
  unit_code: string;
  unit_price: number;
  vat_rate: number;
  discount_rate?: number;
  note?: string | null;
};

export type CreateInvoiceReturnRef = {
  invoice_id: string;
  issue_date: string;
};

export type CreateInvoicePayload = {
  profile: 'TEMELFATURA' | 'TICARIFATURA' | 'EARSIVFATURA';
  invoice_type_code?: 'SATIS' | 'IADE';
  customer_vkn: string;
  customer_name: string;
  customer_tax_office?: string | null;
  customer_city?: string | null;
  customer_district?: string | null;
  customer_street?: string | null;
  customer_building_number?: string | null;
  customer_postal_zone?: string | null;
  customer_phone?: string | null;
  customer_email?: string | null;
  currency?: string;
  exchange_rate?: number | null;
  issue_date?: string | null;
  due_date?: string | null;
  notes?: string[];
  return_refs?: CreateInvoiceReturnRef[];
  lines: CreateInvoiceLine[];
  invoice_id?: string | null;
  as_draft: boolean;
};

export type PreviewResult = { ok: boolean; invoice_id?: string; html?: string | null; errors?: unknown };

export async function previewInvoice(payload: CreateInvoicePayload): Promise<PreviewResult> {
  const { data } = await api.post<{ data: PreviewResult }>('/api/v1/ebelge/preview', payload);
  return data.data;
}

export async function createInvoice(payload: CreateInvoicePayload): Promise<{ uuid: string | null; invoice_id: string; sent: boolean }> {
  const { data } = await api.post<{ data: { uuid: string | null; invoice_id: string; sent: boolean } }>('/api/v1/ebelge/outgoing', payload);
  return data.data;
}

export async function sendOutgoingDraft(uuid: string): Promise<void> {
  await api.post(`/api/v1/ebelge/outgoing/${uuid}/send`, {});
}

export type SendableInvoice = {
  id: string;
  document_no: string;
  invoice_date: string | null;
  partner_name: string;
  partner_vkn: string;
  amount: string;
  currency: string;
  line_count: number;
  e_invoice_status: string | null;
  e_invoice_uuid: string | null;
  already_sent: boolean;
};

export async function fetchSendableSales(): Promise<SendableInvoice[]> {
  const { data } = await api.get<{ data: { items: SendableInvoice[] } }>('/api/v1/ebelge/sales/sendable');
  return data.data.items;
}

export async function previewSalesInvoice(id: string): Promise<{ ok: boolean; profile?: string; html?: string | null; errors?: unknown }> {
  const { data } = await api.post<{ data: { ok: boolean; profile?: string; html?: string | null; errors?: unknown } }>(
    `/api/v1/ebelge/sales/${id}/preview`,
    {},
  );
  return data.data;
}

export async function sendSalesInvoice(id: string, asDraft: boolean): Promise<{ uuid: string | null; invoice_no: string; profile: string; sent: boolean }> {
  const { data } = await api.post<{ data: { uuid: string | null; invoice_no: string; profile: string; sent: boolean } }>(
    `/api/v1/ebelge/sales/${id}/send`,
    {},
    { params: { as_draft: asDraft } },
  );
  return data.data;
}

export async function fetchOutgoingDetail(uuid: string): Promise<DrawerDetail> {
  const { data } = await api.get<{ data: DrawerDetail }>(`/api/v1/ebelge/outgoing/${uuid}`);
  return data.data;
}

export async function fetchOutgoingHtml(uuid: string): Promise<string> {
  const { data } = await api.get<{ data: { html: string } }>(`/api/v1/ebelge/outgoing/${uuid}/html`);
  return data.data.html;
}

export async function fetchIncomingDetail(uuid: string): Promise<DrawerDetail> {
  const { data } = await api.get<{ data: DrawerDetail }>(`/api/v1/ebelge/incoming/${uuid}`);
  return data.data;
}

export async function fetchIncomingHtml(uuid: string): Promise<string> {
  const { data } = await api.get<{ data: { html: string } }>(`/api/v1/ebelge/incoming/${uuid}/html`);
  return data.data.html;
}

export async function downloadDocFile(
  direction: 'outgoing' | 'incoming',
  uuid: string,
  kind: 'pdf' | 'xml',
): Promise<void> {
  const resp = await api.get(`/api/v1/ebelge/${direction}/${uuid}/file/${kind}`, { responseType: 'blob' });
  const blob = resp.data as Blob;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${uuid}.${kind}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export type TaxpayerResult = {
  configured: boolean;
  ok?: boolean;
  message?: string;
  found?: boolean;
  identifier?: string;
  title?: string;
  type?: string;
  firstCreationTime?: string;
  isEInvoice?: boolean;
  pkCount?: number;
  gbCount?: number;
  defaultPk?: string | null;
  defaultGb?: string | null;
};

export async function queryTaxpayer(identifier: string): Promise<TaxpayerResult> {
  const { data } = await api.get<{ data: TaxpayerResult }>(`/api/v1/ebelge/taxpayer/${identifier}`);
  return data.data;
}

export type ErrorsResponse = {
  configured: boolean;
  ok?: boolean;
  message?: string;
  items: ErrorRow[];
};

export async function fetchErrors(): Promise<ErrorsResponse> {
  const { data } = await api.get<{ data: ErrorsResponse }>('/api/v1/ebelge/errors');
  return data.data;
}

export type OverviewRecent = {
  no: string;
  customer: string;
  amount: string;
  label: string;
  type: string;
  rejected: boolean;
};

export type OverviewData = {
  configured: boolean;
  ok?: boolean;
  message?: string;
  outgoingTotal?: number;
  incomingTotal?: number;
  eFatura?: number;
  eArsiv?: number;
  approved?: number;
  processing?: number;
  errors?: number;
  sampleSize?: number;
  recent?: OverviewRecent[];
};

export async function fetchOverview(): Promise<OverviewData> {
  const { data } = await api.get<{ data: OverviewData }>('/api/v1/ebelge/overview');
  return data.data;
}

// ─────────────────── Gelen e-Fatura ↔ satınalma eşleştirme ───────────────────

export type IncomingMatchLineRow = {
  line_no: string;
  name: string;
  note: string;
  quantity: string;
  unit_code: string;
  unit_price: string;
  line_amount: string;
  discount_amount: string;
  vat_percent: string;
  vat_amount: string;
  seller_item_code: string;
  buyer_item_code: string;
};

export type MakLineRow = {
  receipt_line_id: string;
  receipt_id?: string;
  line_no: number;
  material_id: string | null;
  material_name: string;
  material_code: string;
  quantity: string;
  unit_price: string;
  line_amount: string;
  vat_rate_percent: string;
};

export type MatchSuggestion = {
  incoming_index: number;
  matched: boolean;
  mak_index?: number;
  receipt_line_id?: string;
  score: number;
  flags: Record<string, unknown>;
};

export type IncomingMatchView = {
  configured: boolean;
  ok?: boolean;
  message?: string;
  header?: Record<string, string>;
  lines: IncomingMatchLineRow[];
  partner: { found: boolean; id: string | null; name: string | null; vkn: string | null };
  candidates: { receipt_id: string; document_no: string | null; receipt_date: string | null; currency: string; lines: MakLineRow[] }[];
  mak_lines: MakLineRow[];
  suggestion: MatchSuggestion[];
  scenario: 'reconcile' | 'create';
  already_processed: string | null;
};

export async function fetchIncomingMatchView(uuid: string): Promise<IncomingMatchView> {
  const { data } = await api.get<{ data: IncomingMatchView }>(`/api/v1/ebelge/incoming/${uuid}/match`);
  return data.data;
}

export type MatchRecord = {
  incoming_uuid: string;
  invoice_no: string | null;
  supplier_vkn: string | null;
  supplier_name: string | null;
  issue_date: string | null;
  currency: string;
  payable_amount: string | null;
  status: string;
  primary_receipt_id: string | null;
  receipt_group_id: string | null;
};

export async function fetchIncomingMatches(): Promise<MatchRecord[]> {
  const { data } = await api.get<{ data: { items: MatchRecord[] } }>('/api/v1/ebelge/matches');
  return data.data.items;
}

export type MatchCreateLine = { incoming_index: number; material_id: string; warehouse_id: string };

export async function createFromEInvoice(
  uuid: string,
  body: { partner_id?: string | null; lines: MatchCreateLine[] },
): Promise<{ ok: boolean; receipt_id: string; document_no: string | null }> {
  const { data } = await api.post<{ data: { ok: boolean; receipt_id: string; document_no: string | null } }>(
    `/api/v1/ebelge/incoming/${uuid}/create`,
    body,
  );
  return data.data;
}

export type MatchReconcileLine = { incoming_index: number; receipt_line_id: string };

export async function reconcileFromEInvoice(
  uuid: string,
  body: { receipt_id: string; matches: MatchReconcileLine[] },
): Promise<{ ok: boolean; receipt_id: string; document_no: string | null }> {
  const { data } = await api.post<{ data: { ok: boolean; receipt_id: string; document_no: string | null } }>(
    `/api/v1/ebelge/incoming/${uuid}/reconcile`,
    body,
  );
  return data.data;
}

export type ReturnEInvoicePrefillLine = {
  name: string;
  quantity: string;
  unit_code: string;
  unit_price: string;
  vat_rate: string;
  discount_rate: string;
  note: string | null;
};

/** İade mal kabulünden (RETURN_INV) tedarikçiye kesilecek giden IADE e-faturası ön-dolgusu. */
export type ReturnEInvoicePrefill = {
  invoice_type_code: 'IADE';
  currency: string;
  customer_vkn: string;
  customer_name: string;
  customer_tax_office: string;
  customer_city: string;
  customer_district: string;
  customer_street: string;
  customer_building_number: string;
  customer_postal_zone: string;
  customer_phone: string;
  customer_email: string;
  return_refs: { invoice_id: string; issue_date: string | null }[];
  lines: ReturnEInvoicePrefillLine[];
  source_return_receipt_id: string;
  source_return_document_no: string | null;
};

export async function fetchReturnEInvoicePrefill(receiptId: string): Promise<ReturnEInvoicePrefill> {
  const { data } = await api.get<{ data: ReturnEInvoicePrefill }>(
    `/api/v1/ebelge/return-prefill/${receiptId}`,
  );
  return data.data;
}

// ── Senaryo A2: faturalanmış MAK+SAF ↔ gelen e-fatura mutabakat (önizle + uygula) ──
export type ReconcileMatchPair = { incoming_index: number; receipt_line_id: string };
export type ReconcileMissingInput = {
  incoming_index: number;
  mode: 'stock' | 'cari';
  material_id?: string | null;
  warehouse_id?: string | null;
};
export type ReconcilePreviewMatched = {
  receipt_line_id: string;
  incoming_index: number;
  name: string;
  our_qty: string;
  e_qty: string;
  our_price: string;
  e_price: string;
  price_diff_pct: number;
  qty_match: boolean;
  price_flagged: boolean;
};
export type ReconcilePreviewExcess = { receipt_line_id: string; name: string; qty: string; unit_price: string; amount: string };
export type ReconcilePreviewMissing = {
  incoming_index: number;
  name: string;
  qty: string;
  unit_price: string;
  vat_percent: string;
  amount: string;
  mode: 'stock' | 'cari';
};
export type ReconcilePreview = {
  receipt_id: string;
  document_no: string | null;
  supplier_invoice_no: string | null;
  currency: string;
  matches: ReconcileMatchPair[];
  matched: ReconcilePreviewMatched[];
  excess: ReconcilePreviewExcess[];
  missing: ReconcilePreviewMissing[];
  summary: {
    matched_count: number;
    price_flagged_count: number;
    excess_count: number;
    excess_amount: string;
    missing_count: number;
    missing_amount: string;
  };
};
export type ReconcileAdjustResult = {
  ok: boolean;
  scenario: string;
  receipt_id: string;
  return_receipt_id?: string;
  supplement_receipt_id?: string;
  matched_line_count: number;
  excess_reversed_count: number;
  added_stock_count: number;
  added_cari_count: number;
};

export async function reconcilePreview(
  uuid: string,
  body: { receipt_id: string; matches?: ReconcileMatchPair[]; missing?: ReconcileMissingInput[] },
): Promise<ReconcilePreview> {
  const { data } = await api.post<{ data: ReconcilePreview }>(
    `/api/v1/ebelge/incoming/${uuid}/reconcile-preview`,
    { matches: [], missing: [], ...body },
  );
  return data.data;
}

export async function reconcileAdjust(
  uuid: string,
  body: { receipt_id: string; matches: ReconcileMatchPair[]; missing: ReconcileMissingInput[] },
): Promise<ReconcileAdjustResult> {
  const { data } = await api.post<{ data: ReconcileAdjustResult }>(
    `/api/v1/ebelge/incoming/${uuid}/reconcile-adjust`,
    body,
  );
  return data.data;
}
