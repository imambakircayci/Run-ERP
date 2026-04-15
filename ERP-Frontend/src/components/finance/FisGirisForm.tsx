'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { ChevronRight, Plus, Search, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  VOUCHER_ENTRY_APPROVE,
  VOUCHER_ENTRY_MANAGE,
  VOUCHER_ENTRY_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  listBankAccounts,
  listBranches,
  listCashJournals,
  type BankAccountRow,
  type AccountingBranch,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';
import {
  approveVoucherEntry,
  createVoucherEntry,
  listUserBankCodes,
  updateVoucherEntry,
  type UserBankCodeRow,
  type VoucherEntryCreatePayload,
  type VoucherEntryResponse,
  type VoucherLineIn,
  type VoucherType,
} from '@/features/finance/services/voucherEntryApi';

/** Kasa hareket türleri; belge türü seçime bağlıdır. */
const KASA_FIS_TYPES = [
  { num: '0001', label: 'KASA GİRİŞ/BORÇ HAREKETİ', dc: 'B' as const, belgeTuru: 'KB' },
  { num: '0002', label: 'KASA ÇIKIŞ/ALACAK HAREKETİ', dc: 'A' as const, belgeTuru: 'KA' },
  { num: '0003', label: 'SATICIYA ÖDEME', dc: 'A' as const, belgeTuru: 'KS' },
  { num: '0004', label: 'MÜŞTERİ TAHSİLAT', dc: 'B' as const, belgeTuru: 'MT' },
  { num: '0005', label: 'MÜŞTERİ AVANS', dc: 'B' as const, belgeTuru: 'MA' },
  { num: '0006', label: 'SATICI AVANS', dc: 'A' as const, belgeTuru: 'SA' },
] as const;

/** Banka fiş türleri — `cash_trans_type_num` ile saklanır (BANK_PAYMENT). */
const BANK_FIS_TYPES = [
  { num: '0001', label: 'BANKA GİRİŞ / BORÇ HAREKETİ', dc: 'B' as const, belgeTuru: 'BG' },
  { num: '0002', label: 'BANKA ÇIKIŞ / ALACAK HAREKETİ', dc: 'A' as const, belgeTuru: 'BC' },
  { num: '0003', label: 'BANKADAN SATICI ÖDEMESİ', dc: 'A' as const, belgeTuru: 'SO' },
  { num: '0004', label: 'BANKADAN MÜŞTERİ TAHSİLAT', dc: 'B' as const, belgeTuru: 'BT' },
  { num: '0005', label: 'BANKADAN MÜŞTERİ AVANS', dc: 'B' as const, belgeTuru: 'BM' },
  { num: '0006', label: 'BANKADAN SATICI AVANS', dc: 'A' as const, belgeTuru: 'BA' },
  { num: '0007', label: 'BANKADAN BANKAYA VİRMAN', dc: 'B' as const, belgeTuru: 'BB' },
] as const;

function kasaRequiresPartner(num: string): boolean {
  return ['0003', '0004', '0005', '0006'].includes(num.trim());
}

function kasaPartnerLabel(num: string): string {
  const n = num.trim();
  if (n === '0003' || n === '0006') return 'Satıcı (cari)';
  if (n === '0004' || n === '0005') return 'Müşteri (cari)';
  return 'Cari';
}

function kasaFisTitle(num: string): string {
  const row = KASA_FIS_TYPES.find((x) => x.num === num);
  return row ? `${row.num} — ${row.label}` : 'Kasa fişi';
}

function bankRequiresPartner(num: string): boolean {
  return ['0003', '0004', '0005', '0006'].includes(num.trim());
}

function bankPartnerLabel(num: string): string {
  const n = num.trim();
  if (n === '0003' || n === '0006') return 'Satıcı (cari)';
  if (n === '0004' || n === '0005') return 'Müşteri (cari)';
  return 'Cari';
}

function bankFisTitle(num: string): string {
  const row = BANK_FIS_TYPES.find((x) => x.num === num);
  return row ? `${row.num} — ${row.label}` : 'Banka fişi';
}

function bankIsBankToBank(num: string): boolean {
  return num.trim() === '0007';
}

function kasaKasaLegLabel(dc: 'B' | 'A'): string {
  return dc === 'B' ? 'Borç (B)' : 'Alacak (A)';
}

function kasaKasaLegExplanation(dc: 'B' | 'A'): string {
  return dc === 'B'
    ? 'Üstteki tutar, seçtiğiniz kasa defterinde borç olarak işlenir (kasaya giriş / tahsilat yönü).'
    : 'Üstteki tutar, seçtiğiniz kasa defterinde alacak olarak işlenir (kasadan çıkış / ödeme yönü).';
}

function kasaPartnerLegNote(num: string): string | null {
  if (!kasaRequiresPartner(num)) return null;
  return 'Bu işlemde cari hesap da kullanılır; karşı kayıt muhasebe kurallarına uygun şekilde oluşturulur.';
}

function bankBankLegExplanation(dc: 'B' | 'A'): string {
  return dc === 'B'
    ? 'Üstteki tutar, seçilen banka satırında borç olarak işlenir (hesaba giriş / tahsilat yönü).'
    : 'Üstteki tutar, seçilen banka satırında alacak olarak işlenir (hesaptan çıkış / ödeme yönü).';
}

function bankPartnerLegNote(num: string): string | null {
  if (!bankRequiresPartner(num)) return null;
  return 'Bu işlemde cari hesap da kullanılır; karşı kayıt muhasebe kurallarına uygun şekilde oluşturulur.';
}

const VOUCHER_TYPES: { value: VoucherType; label: string }[] = [
  { value: 'PARTNER_DEBIT', label: 'Cari borç' },
  { value: 'PARTNER_CREDIT', label: 'Cari alacak' },
  { value: 'CASH_RECEIPT', label: 'Kasa tahsilat' },
  { value: 'BANK_PAYMENT', label: 'Banka ödemesi' },
  { value: 'EXPENSE', label: 'Gider' },
  { value: 'VIRMAN_CASH_BANK', label: 'Kasa–Banka virman' },
];

type EntryContext = 'cari' | 'kasa' | 'banka' | 'virman';

function normalizeEntryContext(raw: string | null | undefined): EntryContext | null {
  const s = raw?.trim().toLowerCase();
  if (s === 'cari' || s === 'kasa' || s === 'banka' || s === 'virman') return s;
  return null;
}

function voucherTypesForEntry(ctx: EntryContext | null): { value: VoucherType; label: string }[] {
  if (ctx === 'cari') {
    return VOUCHER_TYPES.filter((t) => t.value === 'PARTNER_DEBIT' || t.value === 'PARTNER_CREDIT');
  }
  if (ctx === 'kasa') {
    return VOUCHER_TYPES.filter((t) => t.value === 'CASH_RECEIPT');
  }
  if (ctx === 'banka') {
    return VOUCHER_TYPES.filter((t) => t.value === 'BANK_PAYMENT');
  }
  if (ctx === 'virman') {
    return VOUCHER_TYPES.filter((t) => t.value === 'VIRMAN_CASH_BANK');
  }
  return VOUCHER_TYPES;
}

function bannerForEntry(ctx: EntryContext | null): { badge: string; line: string } {
  switch (ctx) {
    case 'cari':
      return {
        badge: 'Cari fişi',
        line: 'Cari hesap borç / alacak fişi. Partner seçimi zorunludur; kasa/banka fişi değildir.',
      };
    case 'kasa':
      return {
        badge: 'Kasa fişi',
        line: 'Hareket türünü seçin; yalnızca kasa veya kasa ile cari birlikte işlenebilir.',
      };
    case 'banka':
      return {
        badge: 'Banka fişi',
        line: 'Hareket türünü seçin; bankadan bankaya, müşteriye veya satıcıya yönelik işlemler.',
      };
    case 'virman':
      return {
        badge: 'Kasa–Banka virman',
        line: 'Kasa ile banka arası virman fişi.',
      };
    default:
      return {
        badge: 'KOBİ fiş girişi',
        line: 'Belge oluştur ile kayıt alınır; onay sonrası belge numarası atanır.',
      };
  }
}

function detailCardTitle(ctx: EntryContext | null): string {
  switch (ctx) {
    case 'cari':
      return 'Cari hesap';
    case 'kasa':
      return 'Kasa / ödeme kaynağı';
    case 'banka':
      return 'Banka / ödeme kaynağı';
    case 'virman':
      return 'Virman';
    default:
      return 'Cari / kasa / banka';
  }
}

function apiErrMessage(e: unknown): string {
  if (isAxiosError(e)) {
    const d = e.response?.data as { detail?: string; message?: string } | undefined;
    return d?.detail ?? d?.message ?? e.message;
  }
  return e instanceof Error ? e.message : 'İşlem başarısız.';
}

type LineDraft = {
  key: string;
  description: string;
  vat_rate: string;
  amount_local: string;
  maturity_date: string;
};

function emptyLineDraft(): LineDraft {
  return {
    key: typeof crypto !== 'undefined' ? crypto.randomUUID() : String(Math.random()),
    description: '',
    vat_rate: '',
    amount_local: '',
    maturity_date: '',
  };
}

function parseDecimalInput(raw: string): number {
  let t = raw.trim().replace(/\s/g, '');
  if (t.includes(',') && t.includes('.')) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

function buildLinesForApi(drafts: LineDraft[]): VoucherLineIn[] {
  return drafts
    .filter((d) => parseDecimalInput(d.amount_local) > 0)
    .map((d, i) => ({
      line_no: i + 1,
      description: d.description.trim() || null,
      vat_rate: d.vat_rate.trim() ? d.vat_rate.replace(',', '.') : null,
      amount_local: String(parseDecimalInput(d.amount_local)),
      maturity_date: d.maturity_date.trim() || null,
    }));
}

function voucherTypeTitle(v: VoucherType): string {
  if (v === 'PARTNER_DEBIT') return 'Cari Borç Fişi';
  if (v === 'PARTNER_CREDIT') return 'Cari Alacak Fişi';
  return VOUCHER_TYPES.find((t) => t.value === v)?.label ?? v;
}

function formatTrAmount(amount: string, currency: string): string {
  const n = parseDecimalInput(amount);
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: currency.length === 3 ? currency.toUpperCase() : 'TRY',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

function contextToDefaultType(ctx: string | null): VoucherType {
  switch (ctx?.trim().toLowerCase()) {
    case 'cari':
      return 'PARTNER_DEBIT';
    case 'kasa':
      return 'CASH_RECEIPT';
    case 'banka':
      return 'BANK_PAYMENT';
    case 'virman':
      return 'VIRMAN_CASH_BANK';
    default:
      return 'CASH_RECEIPT';
  }
}

function initialSeriesForContext(ctx: string | null | undefined): string {
  switch (ctx?.trim().toLowerCase()) {
    case 'cari':
      return 'CB';
    case 'kasa':
      return KASA_FIS_TYPES[0].belgeTuru;
    case 'banka':
      return BANK_FIS_TYPES[0].belgeTuru;
    case 'virman':
      return 'VR';
    default:
      return 'A';
  }
}

function cariBelgeTuru(v: VoucherType): string {
  if (v === 'PARTNER_CREDIT') return 'CA';
  if (v === 'PARTNER_DEBIT') return 'CB';
  return 'CB';
}

function userBankKeyFromRow(r: UserBankCodeRow): string {
  return [r.company_code, r.bankcode, r.bank, r.branch, r.bank_acc_num].join('|');
}

export default function FisGirisForm({
  searchContext,
  initialPartnerId,
  initialCashJournalId,
  initialBankAccountId,
}: {
  searchContext?: string | null;
  /** URL `partner_id` — cari listesinden / düzenlemeden */
  initialPartnerId?: string | null;
  /** URL `cash_journal_id` — kasa hesap listesinden */
  initialCashJournalId?: string | null;
  /** URL `bank_account_id` — banka hesap listesinden */
  initialBankAccountId?: string | null;
}) {
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const canView = hasAllPermissions([VOUCHER_ENTRY_VIEW]);
  /** Taslak: yalnızca manage. Onay/iptal: ayrı işlemler; eski paketlerde yalnızca manage varsa OR ile açılır. */
  const canManage = hasAllPermissions([VOUCHER_ENTRY_MANAGE]);
  const canApprove = hasAnyPermission([VOUCHER_ENTRY_APPROVE, VOUCHER_ENTRY_MANAGE]);

  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [cashJournals, setCashJournals] = useState<CashJournalRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [userBankRows, setUserBankRows] = useState<UserBankCodeRow[]>([]);
  const [userBankKey, setUserBankKey] = useState('');
  const [bankCounterpartyLabel, setBankCounterpartyLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [entryId, setEntryId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<VoucherEntryResponse | null>(null);

  const [voucherType, setVoucherType] = useState<VoucherType>(() =>
    contextToDefaultType(searchContext ?? null),
  );
  const [branchId, setBranchId] = useState('');
  const [seriesCode, setSeriesCode] = useState(() => initialSeriesForContext(searchContext ?? null));
  const [fiscalYear, setFiscalYear] = useState(new Date().getFullYear());
  const [documentDate, setDocumentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [documentTime, setDocumentTime] = useState('');
  const [currencyCode, setCurrencyCode] = useState('TRY');
  const [fxRate, setFxRate] = useState('1');
  const [amountLocal, setAmountLocal] = useState('0.01');
  const [partnerId, setPartnerId] = useState('');
  const [cashJournalId, setCashJournalId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [counterBankId, setCounterBankId] = useState('');
  const [expenseSettlement, setExpenseSettlement] = useState<'CASH' | 'BANK' | 'PARTNER' | ''>('');
  const [virmanFromBank, setVirmanFromBank] = useState<boolean | null>(null);
  const [headerText, setHeaderText] = useState('');
  const [lineDrafts, setLineDrafts] = useState<LineDraft[]>([]);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [ekAlanlarOpen, setEkAlanlarOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cashTransTypeNum, setCashTransTypeNum] = useState('');
  const [dcIndicator, setDcIndicator] = useState<'B' | 'A'>('B');

  const loadMasters = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [br, p, cj, ba, ub] = await Promise.all([
        listBranches(),
        getPartners(),
        listCashJournals(),
        listBankAccounts(),
        listUserBankCodes().catch(() => [] as UserBankCodeRow[]),
      ]);
      setBranches(br);
      setPartners(p);
      setCashJournals(cj);
      setBankAccounts(ba);
      setUserBankRows(ub);
      if (br.length > 0) {
        const def = br.find((x) => x.is_default) ?? br[0];
        setBranchId((prev) => prev || def.id);
      }
    } catch {
      setErr('Tanımlar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadMasters();
  }, [loadMasters]);

  useEffect(() => {
    const id = initialCashJournalId?.trim();
    if (!id) return;
    if (cashJournals.some((c) => c.id === id)) {
      setCashJournalId(id);
    }
  }, [initialCashJournalId, cashJournals]);

  useEffect(() => {
    const id = initialBankAccountId?.trim();
    if (!id) return;
    if (bankAccounts.some((b) => b.id === id)) {
      setBankAccountId(id);
    }
  }, [initialBankAccountId, bankAccounts]);

  const entryCtx = normalizeEntryContext(searchContext ?? null);
  const voucherTypeOptions = useMemo(() => voucherTypesForEntry(entryCtx), [entryCtx]);
  const banner = useMemo(() => bannerForEntry(entryCtx), [entryCtx]);

  useEffect(() => {
    if (entryCtx === 'kasa') {
      setVoucherType('CASH_RECEIPT');
      return;
    }
    if (entryCtx === 'banka') {
      setVoucherType('BANK_PAYMENT');
      return;
    }
    const allowed = new Set(voucherTypeOptions.map((o) => o.value));
    const def = contextToDefaultType(searchContext ?? null);
    setVoucherType((prev) => (allowed.has(prev) ? prev : def));
  }, [searchContext, voucherTypeOptions, entryCtx]);

  useEffect(() => {
    if (initialPartnerId?.trim()) {
      setPartnerId(initialPartnerId.trim());
    }
  }, [initialPartnerId]);

  useEffect(() => {
    if (currencyCode.toUpperCase() === 'TRY') {
      setFxRate('1');
    }
  }, [currencyCode]);

  useEffect(() => {
    if (!loaded) return;
    if (loaded.lines?.length) {
      setLineDrafts(
        loaded.lines.map((l) => ({
          key: l.id,
          description: l.description ?? '',
          vat_rate: l.vat_rate != null ? String(l.vat_rate) : '',
          amount_local: String(l.amount_local),
          maturity_date: l.maturity_date ?? '',
        })),
      );
    } else {
      setLineDrafts([]);
    }
  }, [loaded?.id]);

  useEffect(() => {
    if (!loaded) return;
    if (loaded.cash_trans_type_num) setCashTransTypeNum(loaded.cash_trans_type_num);
    if (loaded.dc_indicator === 'B' || loaded.dc_indicator === 'A') {
      setDcIndicator(loaded.dc_indicator);
    }
    const ubc = loaded.user_bank_company_code;
    if (
      ubc &&
      loaded.user_bank_bankcode &&
      loaded.user_bank_bank &&
      loaded.user_bank_branch &&
      loaded.user_bank_acc_num
    ) {
      setUserBankKey(
        [ubc, loaded.user_bank_bankcode, loaded.user_bank_bank, loaded.user_bank_branch, loaded.user_bank_acc_num].join(
          '|',
        ),
      );
    }
    if (loaded.bank_counterparty_label) setBankCounterpartyLabel(loaded.bank_counterparty_label);
  }, [loaded?.id]);

  useEffect(() => {
    setSeriesCode(initialSeriesForContext(searchContext ?? null));
  }, [searchContext]);

  useEffect(() => {
    if (entryCtx !== 'cari') return;
    setSeriesCode(cariBelgeTuru(voucherType));
  }, [entryCtx, voucherType]);

  useEffect(() => {
    if (entryCtx !== 'banka') return;
    const row = BANK_FIS_TYPES.find((x) => x.num === cashTransTypeNum);
    if (row) {
      setSeriesCode(row.belgeTuru);
      setDcIndicator(row.dc);
    }
  }, [entryCtx, cashTransTypeNum]);

  useEffect(() => {
    if (entryCtx !== 'banka') return;
    if (cashTransTypeNum) return;
    const first = BANK_FIS_TYPES[0];
    setCashTransTypeNum(first.num);
    setDcIndicator(first.dc);
    setSeriesCode(first.belgeTuru);
  }, [entryCtx, cashTransTypeNum]);

  useEffect(() => {
    if (entryCtx !== 'virman') return;
    setSeriesCode('VR');
  }, [entryCtx]);

  useEffect(() => {
    if (entryCtx !== 'kasa') return;
    const row = KASA_FIS_TYPES.find((x) => x.num === cashTransTypeNum);
    if (row) {
      setSeriesCode(row.belgeTuru);
      setDcIndicator(row.dc);
    }
  }, [entryCtx, cashTransTypeNum]);

  useEffect(() => {
    if (entryCtx !== 'kasa') return;
    if (cashTransTypeNum) return;
    const first = KASA_FIS_TYPES[0];
    setCashTransTypeNum(first.num);
    setDcIndicator(first.dc);
    setSeriesCode(first.belgeTuru);
  }, [entryCtx, cashTransTypeNum]);

  const linesPayload = useMemo(() => buildLinesForApi(lineDrafts), [lineDrafts]);

  const payloadBase = useMemo((): VoucherEntryCreatePayload => {
    const total_money = {
      currency_code: currencyCode.trim().toUpperCase(),
      fx_rate: fxRate,
      amount_local: amountLocal,
    };
    const body: VoucherEntryCreatePayload = {
      branch_id: branchId,
      voucher_type: voucherType,
      series_code: seriesCode,
      fiscal_year: fiscalYear,
      document_date: documentDate,
      total_money,
      header_text: headerText || null,
      lines: linesPayload,
    };
    if (documentTime) {
      body.document_time = documentTime.length === 5 ? `${documentTime}:00` : documentTime;
    }
    if (partnerId) body.partner_id = partnerId;
    if (cashJournalId) body.cash_journal_id = cashJournalId;
    if (bankAccountId) body.bank_account_id = bankAccountId;
    if (counterBankId) body.counter_bank_account_id = counterBankId;
    if (voucherType === 'EXPENSE' && expenseSettlement) {
      body.expense_settlement_type = expenseSettlement;
    }
    if (voucherType === 'VIRMAN_CASH_BANK' && virmanFromBank !== null) {
      body.virman_from_bank = virmanFromBank;
    }
    if (entryCtx === 'kasa' || entryCtx === 'banka') {
      if (cashTransTypeNum.trim()) body.cash_trans_type_num = cashTransTypeNum.trim();
      if (dcIndicator === 'B' || dcIndicator === 'A') body.dc_indicator = dcIndicator;
    }
    if (userBankKey.trim()) {
      const parts = userBankKey.split('|');
      if (parts.length === 5) {
        const [company_code, bankcode, bank, branch, bank_acc_num] = parts;
        body.user_bank_company_code = company_code;
        body.user_bank_bankcode = bankcode;
        body.user_bank_bank = bank;
        body.user_bank_branch = branch;
        body.user_bank_acc_num = bank_acc_num;
      }
    }
    if (bankCounterpartyLabel.trim()) {
      body.bank_counterparty_label = bankCounterpartyLabel.trim();
    }
    return body;
  }, [
    amountLocal,
    bankAccountId,
    bankCounterpartyLabel,
    branchId,
    cashJournalId,
    cashTransTypeNum,
    counterBankId,
    currencyCode,
    dcIndicator,
    documentDate,
    documentTime,
    expenseSettlement,
    fiscalYear,
    fxRate,
    headerText,
    partnerId,
    seriesCode,
    entryCtx,
    userBankKey,
    voucherType,
    virmanFromBank,
    linesPayload,
  ]);

  const cashJournalsForBranch = useMemo(
    () => (branchId ? cashJournals.filter((c) => c.branch_id === branchId) : cashJournals),
    [cashJournals, branchId],
  );

  const bankAccountsForBranch = useMemo(
    () => (branchId ? bankAccounts.filter((b) => b.branch_id === branchId) : bankAccounts),
    [bankAccounts, branchId],
  );

  useEffect(() => {
    if (!branchId) return;
    if (cashJournalId && !cashJournalsForBranch.some((c) => c.id === cashJournalId)) {
      setCashJournalId('');
    }
    if (bankAccountId && !bankAccountsForBranch.some((b) => b.id === bankAccountId)) {
      setBankAccountId('');
    }
    if (counterBankId && !bankAccountsForBranch.some((b) => b.id === counterBankId)) {
      setCounterBankId('');
    }
  }, [branchId, cashJournalsForBranch, bankAccountsForBranch, cashJournalId, bankAccountId, counterBankId]);

  const partnersForPartnerSelect = useMemo(() => {
    const q = partnerQuery.trim().toLowerCase();
    let base = partners;
    if (q) {
      base = partners.filter((p) => {
        const name = (p.search_name ?? p.legal_name ?? '').toLowerCase();
        return p.code.toLowerCase().includes(q) || name.includes(q);
      });
    }
    const n = cashTransTypeNum.trim();
    if (entryCtx === 'kasa' && kasaRequiresPartner(n)) {
      if (n === '0003' || n === '0006') return base.filter((p) => p.roles?.is_supplier);
      if (n === '0004' || n === '0005') return base.filter((p) => p.roles?.is_customer);
    }
    if (entryCtx === 'banka' && bankRequiresPartner(n)) {
      if (n === '0003' || n === '0006') return base.filter((p) => p.roles?.is_supplier);
      if (n === '0004' || n === '0005') return base.filter((p) => p.roles?.is_customer);
    }
    return base;
  }, [partners, partnerQuery, entryCtx, cashTransTypeNum]);

  /** Taslak kaydetmeden oluştur + onayla — belge numarası üretilir. */
  async function handleBelgeOlustur() {
    const locked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
    if (!canManage || locked) return;
    if (!canApprove) {
      setErr('Belge oluşturmak için onay yetkisi gerekir.');
      return;
    }
    setErr('');
    setMsg('');
    setSubmitting(true);
    try {
      if (entryCtx === 'kasa') {
        if (!cashJournalId.trim()) {
          setErr('Kasa defteri seçin.');
          setSubmitting(false);
          return;
        }
        if (kasaRequiresPartner(cashTransTypeNum) && !partnerId.trim()) {
          setErr(`${kasaPartnerLabel(cashTransTypeNum)} seçimi zorunludur.`);
          setSubmitting(false);
          return;
        }
      }
      if (entryCtx === 'banka') {
        const n = cashTransTypeNum.trim();
        if (!userBankKey.trim() && !bankAccountId.trim()) {
          setErr('Banka satırı veya GL banka hesabı seçin.');
          setSubmitting(false);
          return;
        }
        if (bankRequiresPartner(n) && !partnerId.trim()) {
          setErr(`${bankPartnerLabel(n)} seçimi zorunludur.`);
          setSubmitting(false);
          return;
        }
        if (bankIsBankToBank(n) && !counterBankId.trim()) {
          setErr('Karşı banka hesabını seçin.');
          setSubmitting(false);
          return;
        }
      }
      let id = entryId;
      if (id) {
        await updateVoucherEntry(id, payloadBase);
      } else {
        const created = await createVoucherEntry(payloadBase);
        id = created.id;
        setEntryId(id);
        setLoaded(created);
      }
      const approved = await approveVoucherEntry(id!);
      setLoaded(approved);
      setMsg(`Belge oluşturuldu. No: ${approved.fiscal_year} / ${approved.document_number_10 ?? '—'}`);
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran için yetkiniz yok.</p>;
  }

  const docLocked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
  const showPartner =
    entryCtx === 'kasa'
      ? kasaRequiresPartner(cashTransTypeNum)
      : entryCtx === 'banka'
        ? bankRequiresPartner(cashTransTypeNum)
        : ['PARTNER_DEBIT', 'PARTNER_CREDIT', 'CASH_RECEIPT', 'BANK_PAYMENT'].includes(voucherType) ||
          (voucherType === 'EXPENSE' && expenseSettlement === 'PARTNER');
  const showCounterBank = entryCtx === 'banka' && bankIsBankToBank(cashTransTypeNum);
  const showCash =
    voucherType === 'CASH_RECEIPT' ||
    voucherType === 'VIRMAN_CASH_BANK' ||
    (voucherType === 'EXPENSE' && expenseSettlement === 'CASH');
  const showBank =
    voucherType === 'BANK_PAYMENT' ||
    voucherType === 'VIRMAN_CASH_BANK' ||
    (voucherType === 'EXPENSE' && expenseSettlement === 'BANK');
  const showVirman = voucherType === 'VIRMAN_CASH_BANK';

  const refPill = `FIS-${fiscalYear}-${seriesCode}-${loaded?.document_number_10 ?? '—'}`;
  const belgeNoTop = loaded?.document_number_10?.trim() ? loaded.document_number_10 : '—';
  const belgeTuruReadonly =
    entryCtx === 'cari' || entryCtx === 'kasa' || entryCtx === 'banka' || entryCtx === 'virman';
  const headerFisPill =
    entryCtx === 'kasa'
      ? kasaFisTitle(cashTransTypeNum.trim() || KASA_FIS_TYPES[0].num)
      : entryCtx === 'banka'
        ? bankFisTitle(cashTransTypeNum.trim() || BANK_FIS_TYPES[0].num)
        : voucherTypeTitle(voucherType);
  const statusLabel =
    loaded?.status === 'APPROVED' ? 'Onaylı' : loaded?.status === 'CANCELLED' ? 'İptal' : 'Yeni';

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-sm sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <p className="text-base font-semibold leading-snug text-text-heading sm:text-lg">{headerFisPill}</p>
            <p className="text-xs text-text-muted sm:text-sm">
              {banner.badge}
              {entryCtx === 'kasa' ? ` · Kasa: ${kasaKasaLegLabel(dcIndicator)}` : null}
              {entryCtx === 'banka' ? ` · Banka: ${kasaKasaLegLabel(dcIndicator)}` : null}
              {` · ${statusLabel}`}
            </p>
          </div>
          <div className="text-right">
            <span className="inline-block rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-text-muted sm:text-xs">
              {refPill}
            </span>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-text-muted">Yükleniyor…</p>
      ) : (
        <>
          <Card className="rounded-2xl border-slate-200/90 p-4 sm:p-5">
            <div className="flex flex-wrap items-end gap-4 sm:gap-8">
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Mali yıl</span>
                <input
                  type="number"
                  className="w-[7rem] rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  value={fiscalYear}
                  disabled={docLocked}
                  onChange={(e) => setFiscalYear(Number(e.target.value))}
                />
              </label>
              <div className="space-y-1 text-sm min-w-[12rem]">
                <span className="text-text-muted">Belge no</span>
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium tabular-nums text-text-heading">
                  {belgeNoTop}
                </p>
              </div>
            </div>
          </Card>

          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-base font-semibold text-text-heading">Fiş başlığı</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {entryCtx === 'kasa' ? (
                <label className="space-y-1 text-sm">
                  <span className="text-text-muted">Fiş tipi</span>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={cashTransTypeNum || KASA_FIS_TYPES[0].num}
                    disabled={docLocked}
                    onChange={(e) => {
                      const v = e.target.value;
                      setCashTransTypeNum(v);
                      const row = KASA_FIS_TYPES.find((x) => x.num === v);
                      if (row) {
                        setSeriesCode(row.belgeTuru);
                        setDcIndicator(row.dc);
                      }
                    }}
                  >
                    {KASA_FIS_TYPES.map((t) => (
                      <option key={t.num} value={t.num}>
                        {t.num} — {t.label}
                      </option>
                    ))}
                  </select>
                  <span className="block text-xs text-text-muted">
                    Borç / alacak yönü seçilen hareket türüne göre belirlenir: {kasaKasaLegLabel(dcIndicator)}.
                  </span>
                </label>
              ) : entryCtx === 'banka' ? (
                <label className="space-y-1 text-sm">
                  <span className="text-text-muted">Fiş tipi</span>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={cashTransTypeNum || BANK_FIS_TYPES[0].num}
                    disabled={docLocked}
                    onChange={(e) => {
                      const v = e.target.value;
                      setCashTransTypeNum(v);
                      const row = BANK_FIS_TYPES.find((x) => x.num === v);
                      if (row) {
                        setSeriesCode(row.belgeTuru);
                        setDcIndicator(row.dc);
                      }
                      if (bankIsBankToBank(v)) {
                        setPartnerId('');
                      } else {
                        setCounterBankId('');
                      }
                    }}
                  >
                    {BANK_FIS_TYPES.map((t) => (
                      <option key={t.num} value={t.num}>
                        {t.num} — {t.label}
                      </option>
                    ))}
                  </select>
                  <span className="block text-xs text-text-muted">
                    Borç / alacak yönü seçilen hareket türüne göre belirlenir: {kasaKasaLegLabel(dcIndicator)}.
                  </span>
                </label>
              ) : (
                <label className="space-y-1 text-sm">
                  <span className="text-text-muted">Fiş tipi</span>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={voucherType}
                    disabled={docLocked || voucherTypeOptions.length <= 1}
                    onChange={(e) => setVoucherType(e.target.value as VoucherType)}
                  >
                    {voucherTypeOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {voucherTypeTitle(o.value)}
                      </option>
                    ))}
                  </select>
                  {entryCtx ? (
                    <span className="block text-xs text-text-muted">
                      {entryCtx === 'cari' && 'Yalnızca cari borç / alacak fişleri.'}
                      {entryCtx === 'virman' && 'Yalnızca kasa–banka virman.'}
                    </span>
                  ) : null}
                </label>
              )}
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Şube</span>
                <select
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  value={branchId}
                  disabled={docLocked}
                  onChange={(e) => setBranchId(e.target.value)}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">{belgeTuruReadonly ? 'Belge türü' : 'Seri (max 4)'}</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase tabular-nums"
                  value={seriesCode}
                  readOnly={belgeTuruReadonly}
                  disabled={docLocked || Boolean(loaded?.document_number_10)}
                  onChange={(e) => setSeriesCode(e.target.value.toUpperCase().slice(0, 4))}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Belge tarihi</span>
                <input
                  type="date"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  value={documentDate}
                  disabled={docLocked}
                  onChange={(e) => setDocumentDate(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Saat (opsiyonel)</span>
                <input
                  type="time"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  value={documentTime}
                  disabled={docLocked}
                  onChange={(e) => setDocumentTime(e.target.value)}
                />
              </label>
            </div>
          </Card>

          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-base font-semibold text-text-heading">Tutar</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Para birimi</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase"
                  value={currencyCode}
                  disabled={docLocked}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  maxLength={3}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Kur {currencyCode === 'TRY' ? '(TRY = 1)' : ''}</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  value={fxRate}
                  disabled={docLocked || currencyCode === 'TRY'}
                  onChange={(e) => setFxRate(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Tutar (yerel)</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  value={amountLocal}
                  disabled={docLocked}
                  onChange={(e) => setAmountLocal(e.target.value)}
                />
              </label>
            </div>
            {entryCtx === 'kasa' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Kayıt yönü (kasa)
                </p>
                <p className="text-lg font-semibold tabular-nums text-text-heading">
                  {kasaKasaLegLabel(dcIndicator)}
                </p>
                <p className="text-sm leading-relaxed text-text-heading/90">
                  {kasaKasaLegExplanation(dcIndicator)}
                </p>
                {kasaPartnerLegNote(cashTransTypeNum || KASA_FIS_TYPES[0].num) ? (
                  <p className="text-sm text-text-muted border-t border-slate-200/90 pt-3 mt-1 leading-relaxed">
                    {kasaPartnerLegNote(cashTransTypeNum || KASA_FIS_TYPES[0].num)}
                  </p>
                ) : null}
              </div>
            ) : entryCtx === 'banka' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Kayıt yönü (banka)
                </p>
                <p className="text-lg font-semibold tabular-nums text-text-heading">
                  {kasaKasaLegLabel(dcIndicator)}
                </p>
                <p className="text-sm leading-relaxed text-text-heading/90">
                  {bankBankLegExplanation(dcIndicator)}
                </p>
                {bankPartnerLegNote(cashTransTypeNum || BANK_FIS_TYPES[0].num) ? (
                  <p className="text-sm text-text-muted border-t border-slate-200/90 pt-3 mt-1 leading-relaxed">
                    {bankPartnerLegNote(cashTransTypeNum || BANK_FIS_TYPES[0].num)}
                  </p>
                ) : null}
              </div>
            ) : null}
          </Card>

          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-base font-semibold text-text-heading">{detailCardTitle(entryCtx)}</h2>
            {entryCtx === 'kasa' ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
                <span className="text-text-muted">Kasa satırı:</span>
                <span className="font-semibold tabular-nums text-text-heading">
                  {kasaKasaLegLabel(dcIndicator)}
                </span>
                <span className="text-xs text-text-muted">Tutar bu yönde kasa hesabına yansır.</span>
              </div>
            ) : null}
            {entryCtx === 'banka' ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
                <span className="text-text-muted">Banka satırı:</span>
                <span className="font-semibold tabular-nums text-text-heading">
                  {kasaKasaLegLabel(dcIndicator)}
                </span>
                <span className="text-xs text-text-muted">Tutar bu yönde banka hesabına yansır.</span>
              </div>
            ) : null}
            <p className="text-xs text-text-muted">
              {entryCtx === 'cari'
                ? 'Cari fişi için partner seçin. Müşteri / satıcı ek alanları ileride genişletilebilir.'
                : entryCtx === 'kasa'
                  ? 'Bazı hareket türlerinde yalnızca kasa; bazılarında kasa ile birlikte cari seçimi gerekir.'
                  : entryCtx === 'banka'
                    ? 'Bankadan bankaya işlemde cari yok; müşteri veya satıcı işlemlerinde ilgili roldeki cariler listelenir.'
                    : 'Müşteri / satıcı / personel ek alanları ileride kullanıma açılacaktır.'}
            </p>
            {voucherType === 'EXPENSE' && (
              <label className="space-y-1 text-sm block max-w-md">
                <span className="text-text-muted">Ödeme kaynağı</span>
                <select
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  value={expenseSettlement}
                  disabled={docLocked}
                  onChange={(e) =>
                    setExpenseSettlement((e.target.value || '') as 'CASH' | 'BANK' | 'PARTNER' | '')
                  }
                >
                  <option value="">Seçin</option>
                  <option value="CASH">Kasa</option>
                  <option value="BANK">Banka</option>
                  <option value="PARTNER">Cari</option>
                </select>
              </label>
            )}
            {showPartner && entryCtx === 'cari' && (
              <div className="space-y-3 max-w-xl">
                <div className="space-y-1">
                  <span className="text-sm text-text-muted">Partner</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm"
                      placeholder="Cari ara…"
                      value={partnerQuery}
                      disabled={docLocked}
                      onChange={(e) => setPartnerQuery(e.target.value)}
                      aria-label="Cari ara"
                    />
                  </div>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={partnerId}
                    disabled={docLocked}
                    onChange={(e) => setPartnerId(e.target.value)}
                  >
                    <option value="">— Seçin —</option>
                    {partnersForPartnerSelect.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.search_name ?? p.legal_name ?? '—'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {showPartner && entryCtx === 'kasa' && (
              <div className="space-y-3 max-w-xl">
                <div className="space-y-1">
                  <span className="text-sm text-text-muted">{kasaPartnerLabel(cashTransTypeNum)}</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm"
                      placeholder="Cari ara…"
                      value={partnerQuery}
                      disabled={docLocked}
                      onChange={(e) => setPartnerQuery(e.target.value)}
                      aria-label="Cari ara"
                    />
                  </div>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={partnerId}
                    disabled={docLocked}
                    onChange={(e) => setPartnerId(e.target.value)}
                  >
                    <option value="">— Seçin —</option>
                    {partnersForPartnerSelect.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.search_name ?? p.legal_name ?? '—'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {showPartner && entryCtx === 'banka' && (
              <div className="space-y-3 max-w-xl">
                <div className="space-y-1">
                  <span className="text-sm text-text-muted">{bankPartnerLabel(cashTransTypeNum)}</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm"
                      placeholder="Cari ara…"
                      value={partnerQuery}
                      disabled={docLocked}
                      onChange={(e) => setPartnerQuery(e.target.value)}
                      aria-label="Cari ara"
                    />
                  </div>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={partnerId}
                    disabled={docLocked}
                    onChange={(e) => setPartnerId(e.target.value)}
                  >
                    <option value="">— Seçin —</option>
                    {partnersForPartnerSelect.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.search_name ?? p.legal_name ?? '—'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {showPartner && entryCtx !== 'cari' && entryCtx !== 'kasa' && entryCtx !== 'banka' && (
              <label className="space-y-1 text-sm block max-w-xl">
                <span className="text-text-muted">Partner</span>
                <select
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  value={partnerId}
                  disabled={docLocked}
                  onChange={(e) => setPartnerId(e.target.value)}
                >
                  <option value="">—</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.search_name ?? p.legal_name ?? '—'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {showCash && (
              <div className="space-y-3 max-w-xl">
                <label className="space-y-1 text-sm block">
                  <span className="text-text-muted">Kasa defteri</span>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={cashJournalId}
                    disabled={docLocked}
                    onChange={(e) => setCashJournalId(e.target.value)}
                  >
                    <option value="">—</option>
                    {cashJournalsForBranch.map((c) => (
                      <option key={c.id} value={c.id}>
                        {[c.company_code, c.journal_number, c.currency_code].filter(Boolean).join(' · ')} —{' '}
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {showBank && entryCtx === 'banka' && (
              <div className="space-y-3 max-w-xl">
                <label className="space-y-1 text-sm block">
                  <span className="text-text-muted">
                    {showCounterBank ? 'Kaynak banka (uyarlama)' : 'Banka satırı (uyarlama)'}
                  </span>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={userBankKey}
                    disabled={docLocked}
                    onChange={(e) => {
                      const v = e.target.value;
                      setUserBankKey(v);
                      setBankAccountId('');
                      const hit = userBankRows.find((r) => userBankKeyFromRow(r) === v);
                      if (hit?.currency) setCurrencyCode(hit.currency.toUpperCase());
                    }}
                  >
                    <option value="">— Seçin —</option>
                    {userBankRows.map((r) => (
                      <option key={userBankKeyFromRow(r)} value={userBankKeyFromRow(r)}>
                        {r.bank_key} · {r.bankdesc || '—'} · {r.currency}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-sm block">
                  <span className="text-text-muted">GL banka hesabı (isteğe bağlı)</span>
                  <select
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={bankAccountId}
                    disabled={docLocked}
                    onChange={(e) => {
                      setBankAccountId(e.target.value);
                      if (e.target.value) setUserBankKey('');
                    }}
                  >
                    <option value="">—</option>
                    {bankAccountsForBranch.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                {showCounterBank ? (
                  <label className="space-y-1 text-sm block">
                    <span className="text-text-muted">Karşı banka hesabı (GL)</span>
                    <select
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      value={counterBankId}
                      disabled={docLocked}
                      onChange={(e) => setCounterBankId(e.target.value)}
                    >
                      <option value="">— Seçin —</option>
                      {bankAccountsForBranch.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="space-y-1 text-sm block">
                  <span className="text-text-muted">Karşı taraf / ek etiket</span>
                  <input
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    value={bankCounterpartyLabel}
                    disabled={docLocked}
                    onChange={(e) => setBankCounterpartyLabel(e.target.value)}
                    placeholder="Örn. karşı banka, hesap, cari notu"
                  />
                </label>
              </div>
            )}
            {showBank && entryCtx !== 'banka' && (
              <label className="space-y-1 text-sm block max-w-xl">
                <span className="text-text-muted">Banka hesabı</span>
                <select
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  value={bankAccountId}
                  disabled={docLocked}
                  onChange={(e) => setBankAccountId(e.target.value)}
                >
                  <option value="">—</option>
                  {bankAccountsForBranch.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {showVirman && (
              <div className="space-y-2">
                <span className="text-sm text-text-muted">Virman yönü</span>
                <div className="flex flex-wrap gap-3 text-sm">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="virman_dir"
                      checked={virmanFromBank === false}
                      disabled={docLocked}
                      onChange={() => setVirmanFromBank(false)}
                    />
                    Kasa → Banka
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="virman_dir"
                      checked={virmanFromBank === true}
                      disabled={docLocked}
                      onChange={() => setVirmanFromBank(true)}
                    />
                    Banka → Kasa
                  </label>
                </div>
              </div>
            )}
            <label className="space-y-1 text-sm block">
              <span className="text-text-muted">Açıklama</span>
              <textarea
                className="w-full min-h-[80px] rounded-xl border border-slate-200 px-3 py-2 text-sm"
                value={headerText}
                disabled={docLocked}
                onChange={(e) => setHeaderText(e.target.value)}
              />
            </label>
          </Card>

          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-text-heading">Kalemler</h2>
                <p className="text-xs text-text-muted">
                  Opsiyonel — üstteki tutar ile kayıt yeterli olabilir; satır ekleyerek detay verebilirsiniz.
                </p>
              </div>
              <button
                type="button"
                disabled={docLocked || !canManage}
                onClick={() => setLineDrafts((prev) => [...prev, emptyLineDraft()])}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Satır ekle
              </button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-text-muted">
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Açıklama</th>
                    <th className="px-3 py-2 font-medium">KDV %</th>
                    <th className="px-3 py-2 font-medium">Tutar</th>
                    <th className="px-3 py-2 font-medium">Vade</th>
                    <th className="w-10 px-1 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lineDrafts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-xs text-text-muted">
                        Satır yok.
                      </td>
                    </tr>
                  ) : (
                    lineDrafts.map((row, idx) => (
                      <tr key={row.key} className="border-b border-slate-100 bg-white">
                        <td className="px-3 py-2 tabular-nums text-text-muted">{idx + 1}</td>
                        <td className="px-3 py-2">
                          <input
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            value={row.description}
                            disabled={docLocked}
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, description: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                            value={row.vat_rate}
                            disabled={docLocked}
                            placeholder="20"
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, vat_rate: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                            value={row.amount_local}
                            disabled={docLocked}
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, amount_local: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="date"
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            value={row.maturity_date}
                            disabled={docLocked}
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, maturity_date: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-1 py-2">
                          <button
                            type="button"
                            disabled={docLocked || !canManage}
                            className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            aria-label="Satırı sil"
                            onClick={() =>
                              setLineDrafts((prev) => prev.filter((r) => r.key !== row.key))
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setEkAlanlarOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-2 px-5 py-3 text-left text-sm font-medium text-text-heading hover:bg-slate-50"
            >
              <span className="inline-flex items-center gap-1">
                <ChevronRight
                  className={`h-4 w-4 transition-transform ${ekAlanlarOpen ? 'rotate-90' : ''}`}
                />
                Ek alanlar (Sorumlu, özel kod, grup)
              </span>
            </button>
            {ekAlanlarOpen ? (
              <div className="border-t border-slate-200 px-5 pb-4 pt-2 text-xs text-text-muted">
                Bu alanlar ileride kullanıma açılacaktır.
              </div>
            ) : null}
          </div>

          {loaded?.status && (
            <p className="text-xs uppercase tracking-wide text-text-muted">Durum: {loaded.status}</p>
          )}

          {err ? <p className="text-sm text-error">{err}</p> : null}
          {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/90 pt-4">
            <p className="text-sm text-text-muted">
              Toplam tutar{' '}
              <span className="font-semibold tabular-nums text-text-heading">
                {formatTrAmount(amountLocal, currencyCode)}
              </span>
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                loading={submitting}
                disabled={!canManage || docLocked || !canApprove || submitting}
                onClick={() => void handleBelgeOlustur()}
              >
                Belge oluştur
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
