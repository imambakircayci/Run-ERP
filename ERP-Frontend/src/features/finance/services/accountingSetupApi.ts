import api from '@/services/api';
import type { APIResponse } from '@/types';

export type AccountingBranch = {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
  is_default: boolean;
  sort_order: number;
  description?: string | null;
  // e-Belge gönderen (GİB supplier) kimlik + adres
  legal_name?: string | null;
  tax_office?: string | null;
  address_line?: string | null;
  city?: string | null;
  district?: string | null;
  postal_code?: string | null;
  country?: string | null;
};

/** Şube e-Belge/vergi alanları (create + update ortak). */
export type BranchTaxFields = {
  legal_name?: string | null;
  tax_office?: string | null;
  address_line?: string | null;
  city?: string | null;
  district?: string | null;
  postal_code?: string | null;
  country?: string | null;
};

export type GlAccountRow = {
  id: string;
  code: string;
  name: string;
  account_type: string;
  account_class?: string | null;
  normal_balance: string;
  is_postable: boolean;
  is_active: boolean;
  currency_restriction?: string | null;
};

export type CashJournalRow = {
  id: string;
  branch_id: string;
  company_code: string;
  journal_number: string;
  currency_code: string;
  name: string;
  gl_account_id?: string | null;
  gl_account_code?: string | null;
  gl_account_name?: string | null;
  is_active: boolean;
};

export type CashJournalResolveResult = {
  gl_account_id: string;
  gl_account_code: string;
  gl_account_name: string;
  adaptation_account_number: string;
};

export type BankAccountRow = {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  iban: string | null;
  bank_name?: string | null;
  bank_branch_name?: string | null;
  bank_branch_code?: string | null;
  account_number?: string | null;
  swift_bic?: string | null;
  currency_code?: string | null;
  notes?: string | null;
  is_active: boolean;
};

export async function listBranches(): Promise<AccountingBranch[]> {
  const { data } = await api.get<APIResponse<AccountingBranch[]>>('/api/v1/accounting/branches');
  return data.data ?? [];
}

export async function createBranch(payload: {
  code: string;
  name: string;
  is_active?: boolean;
  is_default?: boolean;
  sort_order?: number;
  description?: string | null;
} & BranchTaxFields): Promise<AccountingBranch> {
  const { data } = await api.post<APIResponse<AccountingBranch>>('/api/v1/accounting/branches', payload);
  return data.data!;
}

export async function updateBranch(
  branchId: string,
  payload: {
    name?: string;
    is_active?: boolean;
    is_default?: boolean;
    sort_order?: number;
    description?: string | null;
  } & BranchTaxFields,
): Promise<AccountingBranch> {
  const { data } = await api.patch<APIResponse<AccountingBranch>>(
    `/api/v1/accounting/branches/${branchId}`,
    payload,
  );
  return data.data!;
}

export async function listGlAccounts(opts?: { limit?: number }): Promise<GlAccountRow[]> {
  const limit = opts?.limit ?? 1000;
  const { data } = await api.get<APIResponse<GlAccountRow[]>>('/api/v1/gl-accounts', {
    params: { skip: 0, limit },
  });
  return data.data ?? [];
}

export async function listCashJournals(): Promise<CashJournalRow[]> {
  const { data } = await api.get<APIResponse<CashJournalRow[]>>('/api/v1/accounting/cash-journals');
  return data.data ?? [];
}

export type SubledgerVoucherBalanceRow = {
  borc_total: string;
  alacak_total: string;
  bakiye: string;
};

export type CashJournalVoucherBalanceRow = SubledgerVoucherBalanceRow & { cash_journal_id: string };

export type BankAccountVoucherBalanceRow = SubledgerVoucherBalanceRow & { bank_account_id: string };

export async function getCashJournalVoucherBalanceSummary(): Promise<CashJournalVoucherBalanceRow[]> {
  const { data } = await api.get<APIResponse<CashJournalVoucherBalanceRow[]>>(
    '/api/v1/accounting/cash-journals/voucher-balance-summary',
  );
  return data.data ?? [];
}

export async function getBankAccountVoucherBalanceSummary(): Promise<BankAccountVoucherBalanceRow[]> {
  const { data } = await api.get<APIResponse<BankAccountVoucherBalanceRow[]>>(
    '/api/v1/accounting/bank-accounts/voucher-balance-summary',
  );
  return data.data ?? [];
}

export async function createCashJournal(payload: {
  company_code: string;
  journal_number: string;
  name: string;
  currency_code: string;
  branch_id: string;
  is_active?: boolean;
}): Promise<CashJournalRow> {
  const { data } = await api.post<APIResponse<CashJournalRow>>('/api/v1/accounting/cash-journals', payload);
  return data.data!;
}

export async function listBankAccounts(): Promise<BankAccountRow[]> {
  const { data } = await api.get<APIResponse<BankAccountRow[]>>('/api/v1/accounting/bank-accounts');
  return data.data ?? [];
}

export async function createBankAccount(payload: {
  code: string;
  name: string;
  branch_id: string;
  iban?: string | null;
  bank_name?: string | null;
  bank_branch_name?: string | null;
  bank_branch_code?: string | null;
  account_number?: string | null;
  swift_bic?: string | null;
  currency_code?: string | null;
  notes?: string | null;
  is_active?: boolean;
}): Promise<BankAccountRow> {
  const { data } = await api.post<APIResponse<BankAccountRow>>('/api/v1/accounting/bank-accounts', payload);
  return data.data!;
}
