'use client';

/**
 * Yeni Kasa Fişi — HTML mock (modals.jsx → FinansFisModal channel="kasa") ile birebir.
 *
 * Tek sayfa düzeni:
 *   - 4 tip kart (Tahsilat / Ödeme / Virman / Masraf)
 *   - Sol: form alanları (Cari [opsiyonel], Kasa Hesabı, Belge No, Tutar, Tarih, Açıklama)
 *   - Sağ: sticky işlem özet paneli (tip rengine boyalı tutar + cari + hesap + yeni bakiye)
 *
 * Backend:
 *   POST /api/v1/voucher-entries
 *     - TAHSILAT → voucher_type=CASH_RECEIPT, dc_indicator='B' (kasaya giriş), cash_trans_type_num=0004, series_code=MT
 *     - ODEME    → voucher_type=CASH_RECEIPT, dc_indicator='A' (kasadan çıkış), cash_trans_type_num=0003, series_code=KS
 *     - MASRAF   → voucher_type=EXPENSE,      dc_indicator='A',                cash_trans_type_num=0016, series_code=PO
 *     - VIRMAN   → voucher_type=VIRMAN_CASH_BANK (kasa→banka), virman_from_bank=false
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CreditCard,
  MinusCircle,
  PlusCircle,
  Receipt,
  Wallet,
} from 'lucide-react';
import {
  listBranches,
  listCashJournals,
  listBankAccounts,
  getCashJournalVoucherBalanceSummary,
  type AccountingBranch,
  type CashJournalRow,
  type BankAccountRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  createVoucherEntry,
  type VoucherEntryCreatePayload,
} from '@/features/finance/services/voucherEntryApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function randomDocNo(prefix: string): string {
  return `${prefix}-${Math.floor(190 + Math.random() * 30)}`;
}

type FisTipi = 'TAHSILAT' | 'ODEME' | 'VIRMAN' | 'MASRAF';

const TYPE_META: Record<FisTipi, {
  label: string;
  desc: string;
  Icon: typeof PlusCircle;
  color: string;
  bgFrom: string;
  bgTo: string;
}> = {
  TAHSILAT: {
    label: 'Tahsilat',
    desc: 'Müşteriden alınan ödeme',
    Icon: PlusCircle,
    color: '#16a34a',
    bgFrom: '#f0fdf4',
    bgTo: '#dcfce7',
  },
  ODEME: {
    label: 'Ödeme',
    desc: 'Tedarikçiye yapılan ödeme',
    Icon: MinusCircle,
    color: '#dc2626',
    bgFrom: '#fff8f8',
    bgTo: '#fef2f2',
  },
  VIRMAN: {
    label: 'Virman',
    desc: 'Hesaplar arası transfer',
    Icon: ArrowLeftRight,
    color: '#2563eb',
    bgFrom: '#f8fbff',
    bgTo: '#eef4fb',
  },
  MASRAF: {
    label: 'Masraf',
    desc: 'Gider, komisyon, vergi',
    Icon: Receipt,
    color: '#d97706',
    bgFrom: '#fffbeb',
    bgTo: '#fef3c7',
  },
};

const TYPE_PAYLOAD_META: Record<FisTipi, {
  voucher_type: VoucherEntryCreatePayload['voucher_type'];
  dc: 'A' | 'B' | null;
  cash_trans_type_num: string | null;
  series_code: string;
}> = {
  TAHSILAT: { voucher_type: 'CASH_RECEIPT', dc: 'B', cash_trans_type_num: '0004', series_code: 'MT' },
  ODEME: { voucher_type: 'CASH_RECEIPT', dc: 'A', cash_trans_type_num: '0003', series_code: 'KS' },
  MASRAF: { voucher_type: 'EXPENSE', dc: 'A', cash_trans_type_num: '0016', series_code: 'PO' },
  VIRMAN: { voucher_type: 'VIRMAN_CASH_BANK', dc: null, cash_trans_type_num: null, series_code: 'KV' },
};

/* =========================== PAGE =========================== */

export default function YeniKasaFisiPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[color:var(--ink-3)]">Yükleniyor…</div>}
    >
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const router = useRouter();
  const sp = useSearchParams();
  const initialCashJournalId = sp.get('cash_journal_id') ?? '';

  /* ------------ ref data ------------ */
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [cashJournals, setCashJournals] = useState<CashJournalRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [cashBalances, setCashBalances] = useState<Record<string, number>>({});
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [loadingRef, setLoadingRef] = useState(true);
  const [refErr, setRefErr] = useState('');

  /* ------------ form state ------------ */
  const [type, setType] = useState<FisTipi>('TAHSILAT');
  const [partnerId, setPartnerId] = useState('');
  const [cashJournalId, setCashJournalId] = useState('');
  const [bankAccountId, setBankAccountId] = useState(''); // virman hedef
  const [amount, setAmount] = useState('');
  const [docDate, setDocDate] = useState(todayIso());
  const [docNo, setDocNo] = useState(randomDocNo('KSA'));
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [submitErr, setSubmitErr] = useState('');

  /* ------------ load refs ------------ */
  useEffect(() => {
    let cancelled = false;
    setLoadingRef(true);
    Promise.all([
      listBranches().catch(() => [] as AccountingBranch[]),
      listCashJournals().catch(() => [] as CashJournalRow[]),
      listBankAccounts().catch(() => [] as BankAccountRow[]),
      getCashJournalVoucherBalanceSummary().catch(() => []),
      getPartners().catch(() => [] as PartnerResponse[]),
    ])
      .then(([brs, cjs, bas, bals, prs]) => {
        if (cancelled) return;
        const activeCashJournals = cjs.filter((c) => c.is_active);
        setBranches(brs.filter((b) => b.is_active));
        setCashJournals(activeCashJournals);
        setBankAccounts(bas.filter((b) => b.is_active));
        const map: Record<string, number> = {};
        for (const b of bals) map[b.cash_journal_id] = Number.parseFloat(b.bakiye) || 0;
        setCashBalances(map);
        setPartners(prs);
        // Pre-select first cash journal (or query-param)
        const preferred =
          activeCashJournals.find((c) => c.id === initialCashJournalId)?.id ??
          activeCashJournals[0]?.id ??
          '';
        if (preferred) setCashJournalId(preferred);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setRefErr(e instanceof Error ? e.message : 'Tanımlar yüklenemedi.');
      })
      .finally(() => {
        if (!cancelled) setLoadingRef(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCashJournalId]);

  /* ------------ derived ------------ */
  const meta = TYPE_META[type];
  const payloadMeta = TYPE_PAYLOAD_META[type];
  const needsPartner = type !== 'VIRMAN' && type !== 'MASRAF';
  const isVirman = type === 'VIRMAN';

  const selectedJournal = useMemo(
    () => cashJournals.find((c) => c.id === cashJournalId) ?? null,
    [cashJournals, cashJournalId],
  );
  const selectedBank = useMemo(
    () => bankAccounts.find((b) => b.id === bankAccountId) ?? null,
    [bankAccounts, bankAccountId],
  );
  const selectedPartner = useMemo(
    () => partners.find((p) => p.id === partnerId) ?? null,
    [partners, partnerId],
  );

  const amountNum = Number.parseFloat(amount || '0') || 0;
  const cashCurrency = selectedJournal?.currency_code ?? 'TRY';

  const cashBalCurrent = cashJournalId ? cashBalances[cashJournalId] ?? 0 : 0;
  const cashBalAfter =
    type === 'TAHSILAT' ? cashBalCurrent + amountNum : cashBalCurrent - amountNum;

  const valid =
    amountNum > 0 &&
    Boolean(cashJournalId) &&
    (!needsPartner || Boolean(partnerId)) &&
    (!isVirman || Boolean(bankAccountId));

  /* ------------ submit ------------ */
  const handleChangeType = useCallback((t: FisTipi) => {
    setType(t);
    setSubmitErr('');
    if (t === 'MASRAF' || t === 'VIRMAN') setPartnerId('');
    if (t !== 'VIRMAN') setBankAccountId('');
  }, []);

  async function handleSubmit() {
    if (!valid || saving) return;
    setSaving(true);
    setSubmitErr('');
    try {
      const branchId = selectedJournal
        ? selectedJournal.branch_id
        : branches.find((b) => b.is_default)?.id ?? branches[0]?.id ?? '';
      if (!branchId) {
        setSubmitErr('Şube bulunamadı.');
        return;
      }
      const fiscal = new Date(docDate).getFullYear();
      const body: VoucherEntryCreatePayload = {
        branch_id: branchId,
        voucher_type: payloadMeta.voucher_type,
        series_code: payloadMeta.series_code,
        fiscal_year: fiscal,
        document_date: docDate,
        total_money: {
          currency_code: cashCurrency,
          fx_rate: '1',
          amount_local: amountNum.toFixed(2),
        },
        partner_id: needsPartner ? partnerId : null,
        cash_journal_id: cashJournalId,
        bank_account_id: isVirman ? bankAccountId : null,
        header_text: desc.trim() || null,
        cash_trans_type_num: payloadMeta.cash_trans_type_num,
        dc_indicator: payloadMeta.dc,
        virman_from_bank: isVirman ? false : null,
        expense_settlement_type: type === 'MASRAF' ? 'CASH' : null,
      };
      const v = await createVoucherEntry(body);
      router.push(`/dashboard/finance-management/kasa?created=${v.id}`);
    } catch (e: unknown) {
      type AxLike = { response?: { data?: { detail?: string; message?: string } } };
      const ax = e as AxLike;
      setSubmitErr(
        ax.response?.data?.detail ||
          ax.response?.data?.message ||
          (e instanceof Error ? e.message : 'Fiş oluşturulamadı.'),
      );
    } finally {
      setSaving(false);
    }
  }

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-10 sm:px-6 lg:px-8">
      {/* ============ Page banner ============ */}
      <Link
        href="/dashboard/finance-management/kasa"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Kasa defterine dön
      </Link>

      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Wallet className="h-7 w-7 opacity-80" /> Yeni Kasa Fişi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Kasa hesabınızda tahsilat, ödeme, virman veya masraf hareketi oluşturun. Sağdaki panelden
              işlemi anında özetleyin.
            </p>
          </div>
        </div>
      </div>

      {refErr ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {refErr}
        </div>
      ) : null}

      {/* ============ Type cards ============ */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(TYPE_META) as FisTipi[]).map((t) => {
          const m = TYPE_META[t];
          const active = type === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => handleChangeType(t)}
              className="surface-panel relative overflow-hidden rounded-[12px] px-4 py-3.5 text-left transition hover:-translate-y-0.5"
              style={{
                borderColor: active ? m.color : 'var(--border-soft)',
                boxShadow: active ? `0 0 0 3px ${m.color}1a` : 'none',
                background: active ? `linear-gradient(180deg, ${m.color}15, #fff)` : '#fff',
                borderStyle: 'solid',
                borderWidth: 1,
              }}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className="grid h-8 w-8 place-items-center rounded-[8px]"
                  style={{
                    background: active ? m.color : 'var(--neutral-soft,#f1f5f9)',
                    color: active ? '#fff' : 'var(--ink-2)',
                  }}
                  aria-hidden
                >
                  <m.Icon className="h-4 w-4" />
                </div>
                <strong className="text-[13px] text-[color:var(--ink)]">{m.label}</strong>
              </div>
              <div className="mt-1.5 text-[11.5px] leading-[1.4] text-[color:var(--ink-3)]">{m.desc}</div>
            </button>
          );
        })}
      </div>

      {/* ============ Form grid ============ */}
      <div className="grid gap-3.5 lg:grid-cols-[1.5fr_1fr]">
        {/* ===== Left: form fields ===== */}
        <div className="surface-panel rounded-[14px] px-5 py-4.5">
          <div className="grid gap-3">
            {needsPartner ? (
              <Field label="Cari" required>
                <select
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                  disabled={loadingRef}
                >
                  <option value="">Cari seçin…</option>
                  {partners
                    .filter((p) => {
                      if (type === 'TAHSILAT') return p.roles?.is_customer !== false;
                      if (type === 'ODEME') return p.roles?.is_supplier !== false;
                      return true;
                    })
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {partnerDisplayName(p)}
                      </option>
                    ))}
                </select>
              </Field>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={isVirman ? 'Kaynak Kasa' : 'Kasa Hesabı'} required>
                <select
                  value={cashJournalId}
                  onChange={(e) => setCashJournalId(e.target.value)}
                  disabled={loadingRef}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                >
                  {cashJournals.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.currency_code})
                    </option>
                  ))}
                </select>
              </Field>

              {isVirman ? (
                <Field label="Hedef Banka Hesabı" required>
                  <select
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    disabled={loadingRef}
                    className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                  >
                    <option value="">Banka hesabı seçin…</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {(b.bank_name || 'Banka') + ' — ' + b.name} ({b.currency_code ?? 'TRY'})
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field label="Belge No">
                  <input
                    value={docNo}
                    onChange={(e) => setDocNo(e.target.value)}
                    className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                  />
                </Field>
              )}

              <Field label="Tutar" required>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0,00"
                  className="font-mono h-10 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[15px] font-semibold outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>

              <Field label="Tarih">
                <input
                  type="date"
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>

              {isVirman ? (
                <div className="sm:col-span-2">
                  <Field label="Belge No">
                    <input
                      value={docNo}
                      onChange={(e) => setDocNo(e.target.value)}
                      className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                    />
                  </Field>
                </div>
              ) : null}
            </div>

            <Field label="Açıklama">
              <textarea
                rows={2}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder={
                  type === 'TAHSILAT'
                    ? 'Ör. FAT-2451 fatura tahsilatı'
                    : type === 'ODEME'
                      ? 'Ör. AFT-1180 alış faturası ödemesi'
                      : type === 'VIRMAN'
                        ? 'Ör. Kasa → İşletme hesabı virmanı'
                        : 'Ör. Kasa giderleri, vergi, harç…'
                }
                className="w-full resize-y rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 py-2 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          {submitErr ? (
            <div className="mt-3 rounded-[10px] bg-red-50 px-3 py-2 text-[12.5px] text-red-800 ring-1 ring-red-200">
              {submitErr}
            </div>
          ) : null}
        </div>

        {/* ===== Right: summary panel ===== */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <SummaryPanel
            type={type}
            amount={amountNum}
            currency={cashCurrency}
            partner={selectedPartner}
            journal={selectedJournal}
            bank={selectedBank}
            cashBalCurrent={cashBalCurrent}
            cashBalAfter={cashBalAfter}
            isVirman={isVirman}
          />

          {/* ===== Footer actions ===== */}
          <div className="mt-3 flex items-center justify-end gap-2">
            <Link
              href="/dashboard/finance-management/kasa"
              className="inline-flex h-10 items-center rounded-[11px] px-3.5 text-[13px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
            >
              İptal
            </Link>
            <button
              type="button"
              disabled={!valid || saving}
              onClick={() => void handleSubmit()}
              className="inline-flex h-10 items-center gap-1.5 rounded-[11px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-4 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.30)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? 'Kaydediliyor…' : 'Fişi Kaydet'}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ============================ SummaryPanel ============================ */

function SummaryPanel({
  type,
  amount,
  currency,
  partner,
  journal,
  bank,
  cashBalCurrent,
  cashBalAfter,
  isVirman,
}: {
  type: FisTipi;
  amount: number;
  currency: string;
  partner: PartnerResponse | null;
  journal: CashJournalRow | null;
  bank: BankAccountRow | null;
  cashBalCurrent: number;
  cashBalAfter: number;
  isVirman: boolean;
}) {
  const m = TYPE_META[type];
  const sign = type === 'TAHSILAT' ? '+' : type === 'VIRMAN' ? '⇄' : '−';
  const subLabel =
    type === 'TAHSILAT'
      ? 'Hesaba girecek'
      : type === 'ODEME'
        ? 'Hesaptan çıkacak'
        : type === 'VIRMAN'
          ? 'Aktarılacak'
          : 'Gider olarak düşülecek';

  return (
    <div
      className="surface-panel rounded-[12px] px-4.5 py-4"
      style={{ background: `linear-gradient(180deg, ${m.bgFrom}, ${m.bgTo})` }}
    >
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
        İşlem Özeti
      </div>

      {/* Amount preview */}
      <div className="mt-2.5 rounded-[8px] border border-[color:var(--border-soft)] bg-white/70 px-3 py-2.5">
        <div className="text-[11px] text-[color:var(--ink-3)]">{subLabel}</div>
        <div
          className="font-mono text-[22px] font-bold leading-tight tracking-[-0.3px]"
          style={{ color: m.color }}
        >
          {amount > 0 ? `${sign}${fmtMoney(amount, currency)}` : '—'}
        </div>
      </div>

      {/* Partner */}
      {partner ? (
        <div className="mt-3">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            Cari
          </div>
          <div className="mt-1.5 flex items-center gap-2 rounded-[8px] bg-white/70 px-2.5 py-2">
            <span
              aria-hidden
              className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[color:var(--primary-soft,#e0f2fe)] text-[11.5px] font-bold text-[color:var(--primary-strong)]"
            >
              {(partner.legal_name || partner.first_name || '?').slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
                {partnerDisplayName(partner)}
              </div>
              <div className="text-[11px] text-[color:var(--ink-3)]">{partner.code}</div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Account */}
      {journal ? (
        <div className="mt-3">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            {isVirman ? 'Kaynak hesap' : 'Hesap'}
          </div>
          <div className="mt-1.5 rounded-[8px] bg-white/70 px-2.5 py-2">
            <div className="text-[12.5px] font-semibold text-[color:var(--ink)]">{journal.name}</div>
            <RowKV label="Mevcut bakiye" value={fmtMoney(cashBalCurrent, currency)} mono />
            {!isVirman ? (
              <RowKV label="Yeni bakiye" value={fmtMoney(cashBalAfter, currency)} mono bold />
            ) : (
              <RowKV
                label="Çıkacak"
                value={amount > 0 ? `−${fmtMoney(amount, currency)}` : '—'}
                mono
                danger
              />
            )}
          </div>
        </div>
      ) : null}

      {/* Bank (virman target) */}
      {isVirman && bank ? (
        <div className="mt-3">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            Hedef hesap
          </div>
          <div className="mt-1.5 rounded-[8px] bg-white/70 px-2.5 py-2">
            <div className="text-[12.5px] font-semibold text-[color:var(--ink)]">
              {(bank.bank_name || 'Banka') + ' — ' + bank.name}
            </div>
            <div className="font-mono mt-0.5 text-[11px] text-[color:var(--ink-3)]">
              {bank.iban ?? '—'}
            </div>
            {amount > 0 ? (
              <RowKV
                label="Girecek"
                value={`+${fmtMoney(amount, bank.currency_code ?? currency)}`}
                mono
                bold
                positive
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {!partner && !journal ? (
        <div className="mt-3 py-6 text-center text-[12.5px] text-[color:var(--ink-3)]">
          Bilgileri doldurdukça özet burada güncellenecek.
        </div>
      ) : null}

      {/* Type chip */}
      <div className="mt-4 flex items-center gap-1.5">
        <span
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold text-white"
          style={{ background: m.color }}
        >
          <m.Icon className="h-3 w-3" />
          {m.label}
        </span>
      </div>
    </div>
  );
}

/* ============================ Sub-components ============================ */

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-[11.5px] font-semibold text-[color:var(--ink-2)]">{label}</span>
        {required ? <span className="text-[11px] text-red-500">*</span> : null}
      </div>
      {children}
    </label>
  );
}

function RowKV({
  label,
  value,
  mono,
  bold,
  positive,
  danger,
}: {
  label: string;
  value: string;
  mono?: boolean;
  bold?: boolean;
  positive?: boolean;
  danger?: boolean;
}) {
  const fg = danger
    ? 'text-red-600'
    : positive
      ? 'text-emerald-700'
      : 'text-[color:var(--ink)]';
  return (
    <div className="mt-1 flex items-center justify-between text-[11.5px]">
      <span className="text-[color:var(--ink-3)]">{label}</span>
      <span
        className={`${mono ? 'font-mono tabular-nums' : ''} ${bold ? 'font-semibold' : ''} ${fg}`}
      >
        {value}
      </span>
    </div>
  );
}
