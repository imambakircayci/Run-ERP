import api from '@/services/api';
import type { APIResponse } from '@/types';

export type VoucherType =
  | 'PARTNER_DEBIT'
  | 'PARTNER_CREDIT'
  | 'PARTNER_VIRMAN'
  | 'CASH_RECEIPT'
  | 'BANK_PAYMENT'
  | 'EXPENSE'
  | 'VIRMAN_CASH_BANK'
  // Satınalma faturası alacak kaydı (PI). Cari etkisi PARTNER_CREDIT ile aynıdır;
  // raporlamada satınalma faturalarını manuel cari alacak fişlerinden ayırmak için
  // ayrı belge türü tutulur.
  | 'SUPPLIER_PURCHASE_INVOICE'
  // Satınalma iade faturası (PRI serisi — otomatik SAFI ile oluşur; PI ile aynı başlık alanları).
  | 'SUPPLIER_PURCHASE_RETURN_INVOICE'
  // Satış faturası borç kaydı (SF). Cari etkisi PARTNER_DEBIT ile aynıdır.
  | 'CUSTOMER_SALES_INVOICE'
  // Satış iade faturası alacak kaydı (SI). Cari etkisi PARTNER_CREDIT ile aynıdır.
  | 'CUSTOMER_SALES_RETURN_INVOICE';

export type SupplierInvoiceDocKind =
  | 'E_INVOICE'
  | 'E_ARCHIVE'
  | 'PAPER'
  | 'DELIVERY_NOTE'
  | 'INVOICE_RETURN';

export type VoucherStatus = 'DRAFT' | 'APPROVED' | 'CANCELLED';

export type TotalMoneyIn = {
  currency_code: string;
  fx_rate: string;
  amount_local: string;
};

export type VoucherLineIn = {
  line_no: number;
  description?: string | null;
  vat_rate?: string | null;
  amount_local: string;
  maturity_date?: string | null;
};

export type VoucherEntryCreatePayload = {
  branch_id: string;
  voucher_type: VoucherType;
  series_code: string;
  fiscal_year: number;
  document_date: string;
  document_time?: string | null;
  total_money: TotalMoneyIn;
  partner_id?: string | null;
  /** Cari virman: alacak tarafı cari */
  counterparty_partner_id?: string | null;
  cash_journal_id?: string | null;
  bank_account_id?: string | null;
  counter_bank_account_id?: string | null;
  expense_settlement_type?: 'CASH' | 'BANK' | 'PARTNER' | null;
  virman_from_bank?: boolean | null;
  header_text?: string | null;
  cash_trans_type_num?: string | null;
  /** Fiş başlığı borç/alacak (kasa/banka vb.) */
  dc_indicator?: 'B' | 'A' | null;
  user_bank_company_code?: string | null;
  user_bank_bankcode?: string | null;
  user_bank_bank?: string | null;
  user_bank_branch?: string | null;
  user_bank_acc_num?: string | null;
  bank_counterparty_label?: string | null;
  /** PI / SATIN ALMA İADE — satınalma faturası ve iade için ek başlık alanları.
   *  Diğer voucher türlerinde gönderilmez / null bırakılır. */
  supplier_invoice_no?: string | null;
  supplier_invoice_date?: string | null;
  supplier_invoice_doc_kind?: SupplierInvoiceDocKind | null;
  payment_term_days?: number | null;
  due_date?: string | null;
  taxable_amount?: string | null;
  /** KDV / ÖTV burada **oran (%)** olarak gönderilir; tutar = matrah × oran / 100. */
  vat_rate?: string | null;
  otv_rate?: string | null;
  gross_amount?: string | null;
  linked_purchase_receipt_id?: string | null;
  lines?: VoucherLineIn[];
};

export type VoucherLineOut = {
  id: string;
  line_no: number;
  description: string | null;
  vat_rate: string | null;
  amount_local: string;
  maturity_date: string | null;
};

export type VoucherEntryResponse = {
  id: string;
  branch_id: string;
  voucher_type: string;
  status: VoucherStatus;
  series_code: string;
  document_number_10: string | null;
  fiscal_year: number;
  document_date: string;
  document_time: string | null;
  currency_code: string;
  fx_rate: string;
  amount_local: string;
  partner_id: string | null;
  counterparty_partner_id: string | null;
  cash_journal_id: string | null;
  bank_account_id: string | null;
  counter_bank_account_id: string | null;
  expense_settlement_type: string | null;
  virman_from_bank: boolean | null;
  header_text: string | null;
  cash_trans_type_num: string | null;
  dc_indicator: string | null;
  user_bank_company_code?: string | null;
  user_bank_bankcode?: string | null;
  user_bank_bank?: string | null;
  user_bank_branch?: string | null;
  user_bank_acc_num?: string | null;
  bank_counterparty_label?: string | null;
  supplier_invoice_no?: string | null;
  supplier_invoice_date?: string | null;
  supplier_invoice_doc_kind?: string | null;
  payment_term_days?: number | null;
  due_date?: string | null;
  taxable_amount?: string | null;
  vat_rate?: string | null;
  otv_rate?: string | null;
  gross_amount?: string | null;
  linked_purchase_receipt_id?: string | null;
  created_by: string | null;
  /** API: tam ad veya e-posta kısayolu */
  created_by_display?: string | null;
  created_at: string;
  updated_at: string;
  lines: VoucherLineOut[];
};

export type CashTransactionTypeMeta = {
  cash_trans_type_num: string;
  cash_trans_type: string;
  /** Hareket türü referansı (cash_transaction_types) */
  dc_indicator: string;
};

/** Kasa — şirket / kasa / para kodu başına muhasebe hesap numarası (GL id yok). */
export type KasaCurrencyAdaptationRow = {
  id: string;
  kasa_code: string;
  company_code: string;
  currency_seq: string;
  account_number: string;
  currency_label: string;
};

export type KasaCurrencyAdaptationCreatePayload = {
  kasa_code: string;
  company_code: string;
  currency_seq: string;
  account_number: string;
  currency_label: string;
};

export async function listVoucherEntries(params?: {
  skip?: number;
  limit?: number;
  status?: string;
  partner_id?: string;
  only_with_partner?: boolean;
  /** Mali yıl */
  fiscal_year?: number;
  /** Belge tarihi aralığı (YYYY-MM-DD) */
  document_date_from?: string;
  document_date_to?: string;
  /** Kasa defteri (fiş başlığı `cash_journal_id`) */
  cash_journal_id?: string;
  /** Banka hesabı (fiş başlığı `bank_account_id`) */
  bank_account_id?: string;
}): Promise<VoucherEntryResponse[]> {
  const { data } = await api.get<APIResponse<VoucherEntryResponse[]>>('/api/v1/voucher-entries', {
    params,
  });
  return data.data ?? [];
}

export async function getVoucherEntry(id: string): Promise<VoucherEntryResponse> {
  const { data } = await api.get<APIResponse<VoucherEntryResponse>>(`/api/v1/voucher-entries/${id}`);
  return data.data!;
}

export async function createVoucherEntry(body: VoucherEntryCreatePayload): Promise<VoucherEntryResponse> {
  const { data } = await api.post<APIResponse<VoucherEntryResponse>>('/api/v1/voucher-entries', body);
  return data.data!;
}

/** Taslak oluşturur (durum DRAFT; belge numarası atanmaz). */
export async function createVoucherDraft(body: VoucherEntryCreatePayload): Promise<VoucherEntryResponse> {
  const { data } = await api.post<APIResponse<VoucherEntryResponse>>('/api/v1/voucher-entries/draft', body);
  return data.data!;
}

/** Yalnızca DRAFT fişi günceller; kesinleştirmez. */
export async function updateVoucherDraft(
  id: string,
  body: Record<string, unknown>,
): Promise<VoucherEntryResponse> {
  const { data } = await api.patch<APIResponse<VoucherEntryResponse>>(
    `/api/v1/voucher-entries/${id}/draft`,
    body,
  );
  return data.data!;
}

export async function updateVoucherEntry(
  id: string,
  body: Partial<VoucherEntryCreatePayload>,
): Promise<VoucherEntryResponse> {
  const { data } = await api.put<APIResponse<VoucherEntryResponse>>(`/api/v1/voucher-entries/${id}`, body);
  return data.data!;
}

/** Onaylı / iptal belgelerde seri, mali yıl, fiş tarihi, açıklama düzeltmesi. */
export type VoucherEntryHeaderPatchPayload = {
  series_code?: string;
  fiscal_year?: number;
  document_date?: string;
  document_time?: string | null;
  header_text?: string | null;
};

export async function patchVoucherEntryHeader(
  id: string,
  body: VoucherEntryHeaderPatchPayload,
): Promise<VoucherEntryResponse> {
  const { data } = await api.patch<APIResponse<VoucherEntryResponse>>(
    `/api/v1/voucher-entries/${id}/header`,
    body,
  );
  return data.data!;
}

export async function cancelVoucherEntry(id: string): Promise<VoucherEntryResponse> {
  const { data } = await api.post<APIResponse<VoucherEntryResponse>>(
    `/api/v1/voucher-entries/${id}/cancel`,
    {},
  );
  return data.data!;
}

export async function deleteVoucherEntry(id: string): Promise<void> {
  await api.delete<APIResponse<unknown>>(`/api/v1/voucher-entries/${id}`);
}

export async function listCashTransactionTypes(): Promise<CashTransactionTypeMeta[]> {
  const { data } = await api.get<APIResponse<CashTransactionTypeMeta[]>>(
    '/api/v1/voucher-entries/meta/cash-transaction-types',
  );
  return data.data ?? [];
}

export async function listKasaCurrencyAdaptations(): Promise<KasaCurrencyAdaptationRow[]> {
  const { data } = await api.get<APIResponse<KasaCurrencyAdaptationRow[]>>(
    '/api/v1/voucher-entries/meta/kasa-currency-adaptations',
  );
  return data.data ?? [];
}

export async function createKasaCurrencyAdaptation(
  body: KasaCurrencyAdaptationCreatePayload,
): Promise<KasaCurrencyAdaptationRow> {
  const { data } = await api.post<APIResponse<KasaCurrencyAdaptationRow>>(
    '/api/v1/voucher-entries/meta/kasa-currency-adaptations',
    body,
  );
  return data.data!;
}

export async function deleteKasaCurrencyAdaptation(id: string): Promise<void> {
  await api.delete<APIResponse<unknown>>(`/api/v1/voucher-entries/meta/kasa-currency-adaptations/${id}`);
}

/** Admin’de tanımlı genel banka kodu — tenant’ta banka uyarlaması formunda seçim için. */
export type GeneralBankCodeTemplateRow = {
  bankcode: string;
  bank: string;
  bankdesc: string;
  bankacc: string | null;
  currency: string;
  checkacc: string | null;
  swift: string | null;
};

export type UserBankCodeRow = {
  company_code: string;
  bankcode: string;
  bank: string;
  branch: string;
  bank_acc_num: string;
  bank_key: string;
  bankdesc: string;
  iban: string | null;
  bankacc: string | null;
  currency: string;
  checkacc: string | null;
  swift: string | null;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  district?: string | null;
  postal_code?: string | null;
  country_code?: string | null;
};

export type BankBranchListItem = {
  branch: string;
  display_label: string;
};

export async function listGeneralBankCodeTemplates(): Promise<GeneralBankCodeTemplateRow[]> {
  const { data } = await api.get<APIResponse<GeneralBankCodeTemplateRow[]>>(
    '/api/v1/voucher-entries/meta/general-bank-codes',
  );
  return data.data ?? [];
}

/** Şube önerileri: backend TCMB `bankaSubeTumListe.xml` (kamuya açık), sunucuda önbellekli. */
export async function listBankBranchesForBank(
  bankcode: string,
  bank: string,
): Promise<BankBranchListItem[]> {
  const { data } = await api.get<APIResponse<BankBranchListItem[]>>(
    '/api/v1/voucher-entries/meta/bank-branches',
    {
      params: { bankcode: bankcode.trim().toUpperCase(), bank: bank.trim() },
    },
  );
  return data.data ?? [];
}

export async function listUserBankCodes(): Promise<UserBankCodeRow[]> {
  const { data } = await api.get<APIResponse<UserBankCodeRow[]>>('/api/v1/voucher-entries/meta/user-bank-codes');
  return data.data ?? [];
}

export async function createUserBankCode(payload: {
  company_code: string;
  bankcode: string;
  bank: string;
  branch: string;
  bank_acc_num: string;
  bankdesc?: string;
  iban?: string | null;
  bankacc?: string | null;
  currency: string;
  checkacc?: string | null;
  swift?: string | null;
}): Promise<UserBankCodeRow> {
  const { data } = await api.post<APIResponse<UserBankCodeRow>>(
    '/api/v1/voucher-entries/meta/user-bank-codes',
    payload,
  );
  return data.data!;
}

export async function updateUserBankCode(payload: {
  company_code: string;
  bankcode: string;
  bank: string;
  branch: string;
  bank_acc_num: string;
  bankdesc?: string;
  iban?: string | null;
  bankacc?: string | null;
  currency?: string;
  checkacc?: string | null;
  swift?: string | null;
}): Promise<UserBankCodeRow> {
  const { data } = await api.put<APIResponse<UserBankCodeRow>>(
    '/api/v1/voucher-entries/meta/user-bank-codes',
    payload,
  );
  return data.data!;
}

export async function deleteUserBankCode(key: {
  company_code: string;
  bankcode: string;
  bank: string;
  branch: string;
  bank_acc_num: string;
}): Promise<void> {
  await api.delete<APIResponse<unknown>>('/api/v1/voucher-entries/meta/user-bank-codes', { data: key });
}
