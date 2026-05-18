/**
 * POS terminal + tahsilat fişi API istemcisi.
 *
 * Endpoint'ler:
 *   GET    /api/v1/pos/terminals                       → liste
 *   POST   /api/v1/pos/terminals                       → yeni POS terminali
 *   GET    /api/v1/pos/terminals/{id}                  → detay
 *   PATCH  /api/v1/pos/terminals/{id}                  → güncelle
 *   POST   /api/v1/pos/receipts                        → POS tahsilatı (komisyon dahil)
 *   GET    /api/v1/pos/movements                       → POS hareketleri (header_text marker)
 */

import api from '@/services/api';
import type { APIResponse } from '@/types';

export type CommissionType = 'rate' | 'fixed';

export type PosTerminalRow = {
  id: string;
  code: string;
  name: string;
  bank_name: string | null;
  terminal_no: string | null;
  branch_id: string;
  settlement_bank_account_id: string | null;
  commission_type: CommissionType;
  commission_rate: string;
  commission_fixed: string;
  settlement_days: number;
  currency_code: string;
  is_active: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type PosTerminalCreatePayload = {
  code: string;
  name: string;
  bank_name?: string | null;
  terminal_no?: string | null;
  branch_id: string;
  settlement_bank_account_id?: string | null;
  commission_type?: CommissionType;
  commission_rate?: number | string;
  commission_fixed?: number | string;
  settlement_days?: number;
  currency_code?: string;
  is_active?: boolean;
  note?: string | null;
};

export type PosTerminalPatchPayload = Partial<Omit<PosTerminalCreatePayload, 'code'>>;

export type PosReceiptCreatePayload = {
  pos_terminal_id: string;
  partner_id?: string | null;
  gross_amount: number | string;
  document_date: string; // YYYY-MM-DD
  /** Valör (settlement) tarihi. Boşsa POS tanımındaki settlement_days üzerinden hesaplanır. */
  value_date?: string | null;
  header_text?: string | null;
  /** True: komisyon hemen yazılır, AKTARILDI olarak işaretlenir.
   * False: BEKLEYEN — sonradan settle endpoint'i ile bankaya aktarılır. */
  auto_settle?: boolean;
  /** POS tanımındaki komisyonu geçici olarak ezme — boşsa tanımdan hesaplanır. */
  override_commission?: number | string | null;
};

export type PosReceiptStatus = 'BEKLEYEN' | 'AKTARILDI' | 'KOMISYON';

export type PosReceiptResult = {
  receipt_voucher_id: string;
  commission_voucher_id: string | null;
  pos_terminal_id: string;
  gross_amount: string;
  commission_amount: string;
  net_amount: string;
  value_date: string | null;
  status: 'BEKLEYEN' | 'AKTARILDI';
};

export type PosSettlePayload = {
  /** Komisyon voucher'ının belge tarihi; boşsa bugünün tarihi kullanılır. */
  settle_date?: string | null;
  /** Komisyon ezme — boşsa POS tanımından hesaplanır. */
  override_commission?: number | string | null;
};

export type PosMovementRow = {
  id: string;
  document_date: string;
  document_number_10: string | null;
  voucher_type: string;
  amount_local: string;
  currency_code: string;
  header_text: string | null;
  value_date: string | null;
  status: PosReceiptStatus;
  partner_id: string | null;
  bank_account_id: string | null;
  dc_indicator: 'A' | 'B' | null;
  expense_settlement_type: 'BANK' | 'CASH' | 'PARTNER' | null;
  created_at: string | null;
};

/* ------------------------- Terminals ------------------------- */

export async function listPosTerminals(opts?: { active_only?: boolean }): Promise<PosTerminalRow[]> {
  const { data } = await api.get<APIResponse<PosTerminalRow[]>>('/api/v1/pos/terminals', {
    params: opts,
  });
  return data.data ?? [];
}

export async function getPosTerminal(id: string): Promise<PosTerminalRow> {
  const { data } = await api.get<APIResponse<PosTerminalRow>>(`/api/v1/pos/terminals/${id}`);
  if (!data.data) throw new Error('POS terminali bulunamadı.');
  return data.data;
}

export async function createPosTerminal(body: PosTerminalCreatePayload): Promise<PosTerminalRow> {
  const { data } = await api.post<APIResponse<PosTerminalRow>>('/api/v1/pos/terminals', body);
  if (!data.data) throw new Error('POS terminali oluşturulamadı.');
  return data.data;
}

export async function patchPosTerminal(
  id: string,
  body: PosTerminalPatchPayload,
): Promise<PosTerminalRow> {
  const { data } = await api.patch<APIResponse<PosTerminalRow>>(`/api/v1/pos/terminals/${id}`, body);
  if (!data.data) throw new Error('POS terminali güncellenemedi.');
  return data.data;
}

/* ------------------------- Receipts + Movements ------------------------- */

export async function createPosReceipt(body: PosReceiptCreatePayload): Promise<PosReceiptResult> {
  const { data } = await api.post<APIResponse<PosReceiptResult>>('/api/v1/pos/receipts', body);
  if (!data.data) throw new Error('POS tahsilatı oluşturulamadı.');
  return data.data;
}

export async function listPosMovements(params?: {
  pos_terminal_id?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
}): Promise<PosMovementRow[]> {
  const { data } = await api.get<APIResponse<PosMovementRow[]>>('/api/v1/pos/movements', { params });
  return data.data ?? [];
}

/** BEKLEYEN POS receipt'i bankaya aktarır (komisyon EXPENSE voucher'ı yazılır). */
export async function settlePosReceipt(
  voucherId: string,
  body: PosSettlePayload = {},
): Promise<PosReceiptResult> {
  const { data } = await api.post<APIResponse<PosReceiptResult>>(
    `/api/v1/pos/movements/${voucherId}/settle`,
    body,
  );
  if (!data.data) throw new Error('POS tahsilatı aktarılamadı.');
  return data.data;
}
