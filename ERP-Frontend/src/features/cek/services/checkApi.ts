/**
 * Çek (cek) API client — backend `app/api/v1/checks.py` ile birebir.
 *
 * Status flow:
 *   portfoy → ibrazda  (depositCheck)
 *   ibrazda → tahsil   (collectCheck)
 *   ibrazda → karsiliksiz (bounceCheck)
 *   portfoy → ciro     (endorseCheck) — yalnız 'alinan'
 */

import api from '@/services/api';
import type { APIResponse } from '@/types';

export type CheckType = 'alinan' | 'verilen';
export type CheckStatus = 'portfoy' | 'ibrazda' | 'tahsil' | 'karsiliksiz' | 'ciro';

export type CheckRow = {
  id: string;
  code: string;
  type: CheckType;
  partner_id: string | null;
  drawer: string;
  bank: string;
  branch: string | null;
  account: string | null;
  no: string;
  issue_date: string; // YYYY-MM-DD
  due_date: string;
  amount: string;
  currency_code: string;
  status: CheckStatus;
  deposit_bank: string | null;
  deposit_date: string | null;
  collected_date: string | null;
  protested: boolean;
  partial_paid: string;
  endorsed_to: string | null;
  payee: string | null;
  note: string | null;
};

export type CheckCreatePayload = {
  code: string;
  type: CheckType;
  partner_id?: string | null;
  drawer: string;
  bank: string;
  branch?: string | null;
  account?: string | null;
  no: string;
  issue_date: string;
  due_date: string;
  amount: number | string;
  currency_code?: string;
  note?: string | null;
  payee?: string | null;
};

export type CheckPatchPayload = Partial<Omit<CheckCreatePayload, 'type'>>;

export type CheckDepositPayload = { deposit_bank: string; deposit_date: string };
export type CheckCollectPayload = { collected_date: string };
export type CheckBouncePayload = { protested?: boolean; partial_paid?: number | string; note?: string };
export type CheckEndorsePayload = { endorsed_to: string };

/** Summary endpoint — dashboard KPI'ları için (status başına count + total). */
export type CheckSummaryBucket = { count: number; total: string };
export type CheckSummary = {
  portfoy: CheckSummaryBucket;
  ibrazda: CheckSummaryBucket;
  tahsil: CheckSummaryBucket;
  karsiliksiz: CheckSummaryBucket;
  ciro: CheckSummaryBucket;
  vadesi_yaklasan: CheckSummaryBucket;
};

export type ListChecksParams = {
  type?: CheckType;
  status?: CheckStatus;
  partner_id?: string;
  due_before?: string;
  due_after?: string;
};

export async function listChecks(params?: ListChecksParams): Promise<CheckRow[]> {
  const { data } = await api.get<APIResponse<CheckRow[]>>('/api/v1/checks', { params });
  return data.data ?? [];
}

export async function getCheckSummary(): Promise<CheckSummary | null> {
  const { data } = await api.get<APIResponse<CheckSummary>>('/api/v1/checks/summary');
  return data.data ?? null;
}

export async function getCheck(checkId: string): Promise<CheckRow> {
  const { data } = await api.get<APIResponse<CheckRow>>(`/api/v1/checks/${checkId}`);
  if (!data.data) throw new Error('Çek bulunamadı.');
  return data.data;
}

export async function createCheck(body: CheckCreatePayload): Promise<CheckRow> {
  const { data } = await api.post<APIResponse<CheckRow>>('/api/v1/checks', body);
  if (!data.data) throw new Error('Çek oluşturulamadı.');
  return data.data;
}

export async function patchCheck(checkId: string, body: CheckPatchPayload): Promise<CheckRow> {
  const { data } = await api.patch<APIResponse<CheckRow>>(`/api/v1/checks/${checkId}`, body);
  if (!data.data) throw new Error('Çek güncellenemedi.');
  return data.data;
}

export async function depositCheck(checkId: string, body: CheckDepositPayload): Promise<CheckRow> {
  const { data } = await api.post<APIResponse<CheckRow>>(`/api/v1/checks/${checkId}/deposit`, body);
  if (!data.data) throw new Error('İbraz işlemi başarısız.');
  return data.data;
}

export async function collectCheck(checkId: string, body: CheckCollectPayload): Promise<CheckRow> {
  const { data } = await api.post<APIResponse<CheckRow>>(`/api/v1/checks/${checkId}/collect`, body);
  if (!data.data) throw new Error('Tahsil işlemi başarısız.');
  return data.data;
}

export async function bounceCheck(checkId: string, body: CheckBouncePayload): Promise<CheckRow> {
  const { data } = await api.post<APIResponse<CheckRow>>(`/api/v1/checks/${checkId}/bounce`, body);
  if (!data.data) throw new Error('Karşılıksız işlemi başarısız.');
  return data.data;
}

export async function endorseCheck(checkId: string, body: CheckEndorsePayload): Promise<CheckRow> {
  const { data } = await api.post<APIResponse<CheckRow>>(`/api/v1/checks/${checkId}/endorse`, body);
  if (!data.data) throw new Error('Ciro işlemi başarısız.');
  return data.data;
}
