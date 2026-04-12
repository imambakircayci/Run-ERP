/**
 * Eski `/dashboard/finance/*` tanım sayfaları için ince uyumluluk katmanı.
 * Gerçek API: `/api/v1/gl-accounts`, `/api/v1/accounting/cash-journals`, `bank-accounts`.
 */
import api from '@/services/api';
import type { APIResponse } from '@/types';
import {
  createCashJournal,
  listBankAccounts,
  listBranches,
  listCashJournals,
  listGlAccounts,
  type BankAccountRow,
  type CashJournalRow,
  type GlAccountRow,
} from './accountingSetupApi';

export type FiGlacc = {
  id: string;
  code: string;
  name: string;
  normal_balance: string;
  is_postable: boolean;
};

export type FiKasa = {
  id: string;
  code: string;
  name: string;
  /** Kasa defteri API tek döviz alanı taşımıyor; tabloda gösterim için. */
  waers: string;
};

export type FiBnkacc = {
  id: string;
  code: string;
  name: string;
  waers: string;
};

function mapGl(r: GlAccountRow): FiGlacc {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    normal_balance: r.normal_balance,
    is_postable: r.is_postable,
  };
}

export async function listGlacc(): Promise<FiGlacc[]> {
  const rows = await listGlAccounts();
  return rows.map(mapGl);
}

export async function createGlacc(payload: { code: string; name: string }): Promise<FiGlacc> {
  const { data } = await api.post<APIResponse<GlAccountRow>>('/api/v1/gl-accounts', {
    code: payload.code,
    name: payload.name,
    account_type: 'ASSET',
    normal_balance: 'B',
    is_postable: true,
    is_active: true,
  });
  return mapGl(data.data!);
}

function mapKasa(r: CashJournalRow, waers: string): FiKasa {
  return {
    id: r.id,
    code: r.journal_number,
    name: r.name,
    waers,
  };
}

export async function listKasa(): Promise<FiKasa[]> {
  const rows = await listCashJournals();
  return rows.map((r) => mapKasa(r, r.currency_code || 'TRY'));
}

export async function createKasa(payload: {
  code: string;
  name: string;
  waers: string;
  glacc_id: string;
  /** Şube; verilmezse aktif şubelerden varsayılan (Merkez) seçilir. */
  branch_id?: string;
}): Promise<FiKasa> {
  let branchId = payload.branch_id?.trim();
  if (!branchId) {
    const branches = await listBranches();
    const active = branches.filter((b) => b.is_active);
    branchId = (active.find((b) => b.is_default) ?? active[0])?.id ?? '';
  }
  if (!branchId) {
    throw new Error('Şube tanımı bulunamadı; önce muhasebe şube yönetiminden Merkez şubesini oluşturun.');
  }
  const row = await createCashJournal({
    company_code: '1000',
    journal_number: payload.code.trim().slice(0, 4),
    name: payload.name.trim(),
    currency_code: (payload.waers || 'TRY').toUpperCase().slice(0, 3),
    branch_id: branchId,
    is_active: true,
  });
  return mapKasa(row, row.currency_code);
}

function mapBnk(r: BankAccountRow): FiBnkacc {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    waers: 'TRY',
  };
}

export async function listBnkacc(): Promise<FiBnkacc[]> {
  const rows = await listBankAccounts();
  return rows.map(mapBnk);
}

export async function createBnkacc(payload: {
  code: string;
  name: string;
  waers: string;
  glacc_id: string;
  branch_id: string;
}): Promise<FiBnkacc> {
  const { data } = await api.post<APIResponse<BankAccountRow>>('/api/v1/accounting/bank-accounts', {
    code: payload.code,
    name: payload.name,
    gl_account_id: payload.glacc_id,
    branch_id: payload.branch_id,
    is_active: true,
  });
  return mapBnk(data.data!);
}
