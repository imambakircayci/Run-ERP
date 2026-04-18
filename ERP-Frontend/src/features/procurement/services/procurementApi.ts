import api from '@/services/api';
import type { APIResponse } from '@/types';

export type PurchaseReceiptLineInput = {
  material_id: string;
  unit_of_measure_id: string;
  quantity: number;
  unit_price: number;
  /** KDV % (0–100); birim fiyat net kabul edilir, MAP hesabı değişmez */
  vat_rate_percent?: number;
  /** ÖTV vb. ek vergi % (0–100) */
  additional_tax_rate_percent?: number;
  purchase_order_line_id?: string | null;
};

export type PurchaseReceiptCreatePayload = {
  partner_id?: string | null;
  receipt_date: string;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  /** Çoklu depo modunda giriş deposu; boşsa merkez depo */
  warehouse_id?: string | null;
  lines: PurchaseReceiptLineInput[];
};

export type PurchaseReceiptLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_amount: string;
  vat_rate_percent: string;
  additional_tax_rate_percent: string;
  purchase_order_line_id: string | null;
  stock_movement_id: string | null;
};

export type PurchaseReceiptHeaderResponse = {
  id: string;
  partner_id: string | null;
  receipt_date: string;
  document_no: string | null;
  reference_no: string | null;
  status: string;
  currency_code: string;
  warehouse_id: string | null;
  created_by: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseReceiptLineResponse[];
};

export type PurchaseOrderLineInput = {
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: number;
  unit_price?: number | null;
};

export type PurchaseOrderCreatePayload = {
  partner_id: string;
  order_date: string;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  lines: PurchaseOrderLineInput[];
};

export type PurchaseOrderLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: string;
  unit_price: string | null;
  received_quantity: string;
};

export type PurchaseOrderHeaderResponse = {
  id: string;
  partner_id: string;
  order_date: string;
  document_no: string | null;
  reference_no: string | null;
  status: string;
  currency_code: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseOrderLineResponse[];
};

export async function listPurchaseReceipts(params?: {
  skip?: number;
  limit?: number;
}): Promise<PurchaseReceiptHeaderResponse[]> {
  const { data } = await api.get<APIResponse<PurchaseReceiptHeaderResponse[]>>('/api/v1/purchase-receipts', {
    params,
  });
  return data.data ?? [];
}

export async function createPurchaseReceipt(
  payload: PurchaseReceiptCreatePayload,
): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    '/api/v1/purchase-receipts',
    payload,
  );
  return data.data!;
}

/** Taslak oluşturup aynı istekte post eder (stok 101 + MAP). */
export async function createAndPostPurchaseReceipt(
  payload: PurchaseReceiptCreatePayload,
): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    '/api/v1/purchase-receipts/direct-post',
    payload,
  );
  return data.data!;
}

export async function postPurchaseReceipt(receiptId: string): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    `/api/v1/purchase-receipts/${receiptId}/post`,
  );
  return data.data!;
}

export async function listPurchaseOrders(params?: {
  skip?: number;
  limit?: number;
}): Promise<PurchaseOrderHeaderResponse[]> {
  const { data } = await api.get<APIResponse<PurchaseOrderHeaderResponse[]>>('/api/v1/purchase-orders', {
    params,
  });
  return data.data ?? [];
}

export async function createPurchaseOrder(
  payload: PurchaseOrderCreatePayload,
): Promise<PurchaseOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseOrderHeaderResponse>>(
    '/api/v1/purchase-orders',
    payload,
  );
  return data.data!;
}
