'use client';

/**
 * Virman — HTML mock (FinansFisModal type="VIRMAN") tek sayfa adaptasyonu.
 *
 * Kaynak ve Hedef olarak hem kasa defteri hem de banka hesabı seçilebilir
 * (kasa→banka, banka→kasa, kasa→kasa, banka→banka). Sağ panel işlem özetini
 * gerçek zamanlı gösterir.
 *
 * Backend:
 *   POST /api/v1/voucher-entries
 *     voucher_type = VIRMAN_CASH_BANK
 *     virman_from_bank = true (kaynak=banka) | false (kaynak=kasa)
 *     cash_journal_id / bank_account_id alanları kaynak/hedefe göre doldurulur
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  Landmark,
  Wallet,
} from 'lucide-react';
import {
  getBankAccountVoucherBalanceSummary,
  getCashJournalVoucherBalanceSummary,
  listBankAccounts,
  listBranches,
  listCashJournals,
  type AccountingBranch,
  type BankAccountRow,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  createVoucherEntry,
  type VoucherEntryCreatePayload,
} from '@/features/finance/services/voucherEntryApi';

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

type AccountKind = 'CASH' | 'BANK';

type AccountOption = {
  id: string;
  kind: AccountKind;
  label: string;
  currency: string;
  branch_id: string;
};

/* =========================== PAGE =========================== */

export default function VirmanPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-[color:var(--ink-3)]">Yükleniyor…</div>}>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const router = useRouter();
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [cashJournals, setCashJournals] = useState<CashJournalRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  /* ------------ form state ------------ */
  const [sourceKey, setSourceKey] = useState('');
  const [targetKey, setTargetKey] = useState('');
  const [amount, setAmount] = useState('');
  const [docDate, setDocDate] = useState(todayIso());
  const [docNo, setDocNo] = useState(`VRM-${Math.floor(190 + Math.random() * 30)}`);
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [submitErr, setSubmitErr] = useState('');

  /* ------------ load ------------ */
  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [brs, cjs, bas, cBal, bBal] = await Promise.all([
        listBranches().catch(() => [] as AccountingBranch[]),
        listCashJournals().catch(() => [] as CashJournalRow[]),
        listBankAccounts().catch(() => [] as BankAccountRow[]),
        getCashJournalVoucherBalanceSummary().catch(() => []),
        getBankAccountVoucherBalanceSummary().catch(() => []),
      ]);
      setBranches(brs.filter((b) => b.is_active));
      setCashJournals(cjs.filter((c) => c.is_active));
      setBankAccounts(bas.filter((b) => b.is_active));
      const map: Record<string, number> = {};
      for (const b of cBal) map[`CASH:${b.cash_journal_id}`] = Number.parseFloat(b.bakiye) || 0;
      for (const b of bBal) map[`BANK:${b.bank_account_id}`] = Number.parseFloat(b.bakiye) || 0;
      setBalances(map);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Tanımlar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /* ------------ derived ------------ */
  const accountOptions = useMemo<AccountOption[]>(() => {
    const opts: AccountOption[] = [];
    for (const c of cashJournals) {
      opts.push({
        id: c.id,
        kind: 'CASH',
        label: `Kasa · ${c.name} (${c.currency_code})`,
        currency: c.currency_code,
        branch_id: c.branch_id,
      });
    }
    for (const b of bankAccounts) {
      opts.push({
        id: b.id,
        kind: 'BANK',
        label: `Banka · ${(b.bank_name || 'Banka') + ' — ' + b.name} (${b.currency_code ?? 'TRY'})`,
        currency: b.currency_code ?? 'TRY',
        branch_id: b.branch_id,
      });
    }
    return opts;
  }, [cashJournals, bankAccounts]);

  const sourceOpt = useMemo(
    () => accountOptions.find((o) => `${o.kind}:${o.id}` === sourceKey) ?? null,
    [accountOptions, sourceKey],
  );
  const targetOpt = useMemo(
    () => accountOptions.find((o) => `${o.kind}:${o.id}` === targetKey) ?? null,
    [accountOptions, targetKey],
  );

  const amountNum = Number.parseFloat(amount || '0') || 0;
  const sourceBal = sourceOpt ? balances[sourceKey] ?? 0 : 0;
  const targetBal = targetOpt ? balances[targetKey] ?? 0 : 0;
  const sourceBalAfter = sourceBal - amountNum;
  const targetBalAfter = targetBal + amountNum;

  const sameAccount = sourceKey === targetKey && sourceKey.length > 0;
  const currencyMismatch =
    Boolean(sourceOpt && targetOpt) && sourceOpt!.currency !== targetOpt!.currency;
  const valid =
    amountNum > 0 && Boolean(sourceOpt) && Boolean(targetOpt) && !sameAccount && !currencyMismatch;

  /* ------------ submit ------------ */
  async function handleSubmit() {
    if (!valid || saving || !sourceOpt || !targetOpt) return;
    setSaving(true);
    setSubmitErr('');
    try {
      const branchId =
        sourceOpt.branch_id || branches.find((b) => b.is_default)?.id || branches[0]?.id || '';
      if (!branchId) {
        setSubmitErr('Şube bulunamadı.');
        return;
      }
      const fiscal = new Date(docDate).getFullYear();
      const body: VoucherEntryCreatePayload = {
        branch_id: branchId,
        voucher_type: 'VIRMAN_CASH_BANK',
        series_code: 'VRM',
        fiscal_year: fiscal,
        document_date: docDate,
        total_money: {
          currency_code: sourceOpt.currency,
          fx_rate: '1',
          amount_local: amountNum.toFixed(2),
        },
        cash_journal_id:
          sourceOpt.kind === 'CASH'
            ? sourceOpt.id
            : targetOpt.kind === 'CASH'
              ? targetOpt.id
              : null,
        bank_account_id:
          sourceOpt.kind === 'BANK'
            ? sourceOpt.id
            : targetOpt.kind === 'BANK'
              ? targetOpt.id
              : null,
        counter_bank_account_id:
          sourceOpt.kind === 'BANK' && targetOpt.kind === 'BANK' ? targetOpt.id : null,
        virman_from_bank: sourceOpt.kind === 'BANK',
        dc_indicator: null,
        header_text: desc.trim() || `Virman ${docNo}`,
      };
      const v = await createVoucherEntry(body);
      const back =
        sourceOpt.kind === 'CASH'
          ? `/dashboard/finance-management/kasa/defter?cash_journal_id=${sourceOpt.id}`
          : `/dashboard/finance-management/banka/defter?bankAccountId=${sourceOpt.id}`;
      router.push(`${back}&created=${v.id}`);
    } catch (e: unknown) {
      type AxLike = { response?: { data?: { detail?: string; message?: string } } };
      const ax = e as AxLike;
      setSubmitErr(
        ax.response?.data?.detail ||
          ax.response?.data?.message ||
          (e instanceof Error ? e.message : 'Virman oluşturulamadı.'),
      );
    } finally {
      setSaving(false);
    }
  }

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-10 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Finans yönetimine dön
      </Link>

      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <ArrowLeftRight className="h-7 w-7 opacity-80" /> Virman
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Kasa defterleri ve banka hesapları arasında transfer (virman) fişi oluşturun. Kaynak ve hedef
              hesabı seçin; sağdaki panel işlemin etkisini özetler.
            </p>
          </div>
        </div>
      </div>

      {err || submitErr ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err || submitErr}
        </div>
      ) : null}

      {/* ============ Form + summary ============ */}
      <div className="grid gap-3.5 lg:grid-cols-[1.5fr_1fr]">
        {/* ===== Left: form ===== */}
        <div className="surface-panel rounded-[14px] px-5 py-4.5">
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Kaynak Hesap" required>
                <select
                  value={sourceKey}
                  onChange={(e) => setSourceKey(e.target.value)}
                  disabled={loading}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                >
                  <option value="">Kaynak seçin…</option>
                  {accountOptions.map((o) => (
                    <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Hedef Hesap" required>
                <select
                  value={targetKey}
                  onChange={(e) => setTargetKey(e.target.value)}
                  disabled={loading}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                >
                  <option value="">Hedef seçin…</option>
                  {accountOptions.map((o) => (
                    <option
                      key={`${o.kind}:${o.id}`}
                      value={`${o.kind}:${o.id}`}
                      disabled={`${o.kind}:${o.id}` === sourceKey}
                    >
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>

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

              <div className="sm:col-span-2">
                <Field label="Belge No">
                  <input
                    value={docNo}
                    onChange={(e) => setDocNo(e.target.value)}
                    className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                  />
                </Field>
              </div>
            </div>

            <Field label="Açıklama">
              <textarea
                rows={2}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Ör. Tahsilat hesabı → İşletme hesabı virmanı"
                className="w-full resize-y rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 py-2 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          {sameAccount ? (
            <div className="mt-3 rounded-[10px] bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800 ring-1 ring-amber-200">
              Kaynak ve hedef hesap aynı olamaz.
            </div>
          ) : null}
          {currencyMismatch ? (
            <div className="mt-3 rounded-[10px] bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800 ring-1 ring-amber-200">
              Kaynak ({sourceOpt?.currency}) ve hedef ({targetOpt?.currency}) para birimleri farklı. Sistem
              sadece aynı para birimi virmanlarını destekler.
            </div>
          ) : null}
        </div>

        {/* ===== Right: summary ===== */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div
            className="surface-panel rounded-[12px] px-4.5 py-4"
            style={{ background: 'linear-gradient(180deg,#f8fbff,#eef4fb)' }}
          >
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
              İşlem Özeti
            </div>

            {/* Amount preview */}
            <div className="mt-2.5 rounded-[8px] border border-[color:var(--border-soft)] bg-white/70 px-3 py-2.5">
              <div className="text-[11px] text-[color:var(--ink-3)]">Aktarılacak</div>
              <div
                className="font-mono text-[22px] font-bold leading-tight tracking-[-0.3px]"
                style={{ color: '#2563eb' }}
              >
                {amountNum > 0
                  ? `⇄${fmtMoney(amountNum, sourceOpt?.currency ?? 'TRY')}`
                  : '—'}
              </div>
            </div>

            {/* Source */}
            <div className="mt-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                Kaynak
              </div>
              <div className="mt-1.5 rounded-[8px] bg-white/70 px-2.5 py-2">
                {sourceOpt ? (
                  <>
                    <div className="flex items-center gap-2">
                      <KindBadge kind={sourceOpt.kind} />
                      <div className="min-w-0 truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
                        {sourceOpt.label.replace(/^(Kasa|Banka) · /, '')}
                      </div>
                    </div>
                    <RowKV label="Mevcut bakiye" value={fmtMoney(sourceBal, sourceOpt.currency)} mono />
                    {amountNum > 0 ? (
                      <RowKV
                        label="Yeni bakiye"
                        value={fmtMoney(sourceBalAfter, sourceOpt.currency)}
                        mono
                        bold
                        danger={sourceBalAfter < 0}
                      />
                    ) : null}
                  </>
                ) : (
                  <div className="text-[12px] text-[color:var(--ink-3)]">Kaynak hesabı seçin…</div>
                )}
              </div>
            </div>

            {/* Direction divider */}
            <div className="my-2.5 flex items-center justify-center text-[color:var(--primary)]">
              <ArrowRight className="h-5 w-5" />
            </div>

            {/* Target */}
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                Hedef
              </div>
              <div className="mt-1.5 rounded-[8px] bg-white/70 px-2.5 py-2">
                {targetOpt ? (
                  <>
                    <div className="flex items-center gap-2">
                      <KindBadge kind={targetOpt.kind} />
                      <div className="min-w-0 truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
                        {targetOpt.label.replace(/^(Kasa|Banka) · /, '')}
                      </div>
                    </div>
                    <RowKV label="Mevcut bakiye" value={fmtMoney(targetBal, targetOpt.currency)} mono />
                    {amountNum > 0 ? (
                      <RowKV
                        label="Yeni bakiye"
                        value={fmtMoney(targetBalAfter, targetOpt.currency)}
                        mono
                        bold
                        positive
                      />
                    ) : null}
                  </>
                ) : (
                  <div className="text-[12px] text-[color:var(--ink-3)]">Hedef hesabı seçin…</div>
                )}
              </div>
            </div>
          </div>

          {/* Footer actions */}
          <div className="mt-3 flex items-center justify-end gap-2">
            <Link
              href="/dashboard/finance-management"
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
              {saving ? 'Kaydediliyor…' : 'Virmanı Kaydet'}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ============================ Sub-components ============================ */

function KindBadge({ kind }: { kind: AccountKind }) {
  const isCash = kind === 'CASH';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
        isCash
          ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/60'
          : 'bg-blue-50 text-blue-800 ring-1 ring-blue-200/60'
      }`}
    >
      {isCash ? <Wallet className="h-3 w-3" /> : <Landmark className="h-3 w-3" />}
      {isCash ? 'KASA' : 'BANKA'}
    </span>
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
