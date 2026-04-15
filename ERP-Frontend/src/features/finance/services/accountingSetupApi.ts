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
};

export type GlAccountRow = {
  id: string;
  code: string;
  name: string;
  account_type: string;
  normal_balance: string;
  is_postable: boolean;
  is_active: boolean;
};

export type CashJournalRow = {
  id: string;
  branch_id: string;
  company_code: string;
  journal_number: string;
  currency_code: string;
  name: string;
  gl_account_id: string;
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
  gl_account_id: string;
  iban: string | null;
  is_active: boolean;
  /** Hesap planında doluysa fiş PB ile eşleşmeli */
  gl_currency_restriction?: string | null;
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
}): Promise<AccountingBranch> {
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
  },
): Promise<AccountingBranch> {
  const { data } = await api.patch<APIResponse<AccountingBranch>>(
    `/api/v1/accounting/branches/${branchId}`,
    payload,
  );
  return data.data!;
}

export async function listGlAccounts(): Promise<GlAccountRow[]> {
  const { data } = await api.get<APIResponse<GlAccountRow[]>>('/api/v1/gl-accounts', {
    params: { limit: 500 },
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

export async function resolveCashJournalAccount(params: {
  company_code: string;
  journal_number: string;
  currency_code: string;
}): Promise<CashJournalResolveResult> {
  const { data } = await api.get<APIResponse<CashJournalResolveResult>>(
    '/api/v1/accounting/cash-journals/resolve-account',
    {
      params: {
        company_code: params.company_code.trim(),
        journal_number: params.journal_number.trim(),
        currency_code: params.currency_code.trim().toUpperCase(),
      },
    },
  );
  return data.data!;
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
