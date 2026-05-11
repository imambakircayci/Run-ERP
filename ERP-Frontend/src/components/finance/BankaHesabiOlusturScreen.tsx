'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Landmark, RotateCcw, Search, X } from 'lucide-react';
import { isAxiosError } from 'axios';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  createBankAccount,
  listBankAccounts,
  listBranches,
  type AccountingBranch,
  type BankAccountRow,
} from '@/features/finance/services/accountingSetupApi';
import { TR_STANDARD_BANKS } from '@/features/finance/data/trStandardBanks';
import type { GeneralBankCodeTemplateRow } from '@/features/finance/services/voucherEntryApi';
import { cn } from '@/utils/cn';

const PB_OPTIONS = [
  { value: '', label: '— Seçin (isteğe bağlı) —' },
  { value: 'TRY', label: 'TRY — Türk Lirası' },
  { value: 'USD', label: 'USD — Amerikan Doları' },
  { value: 'EUR', label: 'EUR — Euro' },
  { value: 'GBP', label: 'GBP — İngiliz Sterlini' },
  { value: 'CHF', label: 'CHF — İsviçre Frangı' },
];

function errMsg(e: unknown): string {
  if (isAxiosError(e)) {
    const d = e.response?.data as { detail?: string; message?: string } | undefined;
    if (typeof d?.detail === 'string') return d.detail;
    if (typeof d?.message === 'string') return d.message;
    return e.message;
  }
  return e instanceof Error ? e.message : 'Kayıt başarısız.';
}

function suggestBankCode(rows: BankAccountRow[]): string {
  let max = 100;
  for (const r of rows) {
    const n = parseInt(String(r.code).replace(/\D/g, ''), 10);
    if (!Number.isNaN(n) && n >= max) max = n + 1;
  }
  return `B${String(max).slice(0, 6)}`;
}

function normalizeBankId(b: string): string {
  return String(b || '')
    .replace(/\D/g, '')
    .padStart(4, '0')
    .slice(-4);
}

function searchNorm(s: string): string {
  return s.trim().toLocaleLowerCase('tr-TR');
}

function bankMatchesQuery(row: GeneralBankCodeTemplateRow, query: string): boolean {
  const q = searchNorm(query);
  if (!q) return true;
  const parts = [
    row.bankdesc,
    row.bankcode,
    normalizeBankId(row.bank),
    row.swift ?? '',
  ].map((x) => searchNorm(String(x)));
  return parts.some((p) => p.includes(q));
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="col-span-full flex items-center gap-2 border-b border-slate-100 pb-2">
      <ChevronRight className="h-4 w-4 text-primary" aria-hidden />
      <h2 className="text-sm font-semibold text-text-heading">{children}</h2>
    </div>
  );
}

export default function BankaHesabiOlusturScreen() {
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  /** Tüm banka hesapları — otomatik iç kod üretimi için (yalnızca sunucuya gönderilir, formda gösterilmez). */
  const [allBankAccounts, setAllBankAccounts] = useState<BankAccountRow[]>([]);
  const [loadMeta, setLoadMeta] = useState(true);

  const [branchId, setBranchId] = useState('');
  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [bankName, setBankName] = useState('');
  const [bankBranchName, setBankBranchName] = useState('');
  const [bankBranchCode, setBankBranchCode] = useState('');

  const [currencyCode, setCurrencyCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');
  const [swiftBic, setSwiftBic] = useState('');

  const [notes, setNotes] = useState('');

  /** Kamuya açık TBB tabanlı liste (repo içi statik); admin genel kod tablosundan değil. */
  const generalBanks = TR_STANDARD_BANKS;

  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const bankPickerRef = useRef<HTMLDivElement>(null);
  const bankSearchInputRef = useRef<HTMLInputElement>(null);

  const [fieldErr, setFieldErr] = useState<Record<string, boolean>>({});
  const [submitErr, setSubmitErr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successId, setSuccessId] = useState<string | null>(null);

  const inputBase =
    'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-sm focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20';

  const load = useCallback(async (): Promise<void> => {
    setLoadMeta(true);
    try {
      const [br, acc] = await Promise.all([listBranches(), listBankAccounts()]);
      setBranches(br);
      setAllBankAccounts(acc);
    } catch {
      setBranches([]);
      setAllBankAccounts([]);
    } finally {
      setLoadMeta(false);
    }
  }, []);

  const applyBankRow = useCallback((tmpl: GeneralBankCodeTemplateRow) => {
    setBankName(tmpl.bankdesc.trim());
    setBankBranchName('');
    setBankBranchCode('');
    if (tmpl.swift?.trim()) {
      setSwiftBic((prev) => (prev.trim() ? prev : tmpl.swift!.trim().toUpperCase()));
    }
    if (tmpl.currency?.trim()) {
      setCurrencyCode((prev) => (prev.trim() ? prev : tmpl.currency.trim().toUpperCase()));
    }
  }, []);

  const filteredBanks = useMemo(
    () => generalBanks.filter((b) => bankMatchesQuery(b, bankSearch)),
    [generalBanks, bankSearch],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!bankPickerOpen) return;
    const t = window.setTimeout(() => bankSearchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [bankPickerOpen]);

  useEffect(() => {
    if (!bankPickerOpen) return;
    const onDoc = (e: MouseEvent) => {
      const el = bankPickerRef.current;
      if (el && !el.contains(e.target as Node)) setBankPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBankPickerOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [bankPickerOpen]);

  const defterHref = successId
    ? `/dashboard/finance-management/banka/defter?bank_account_id=${encodeURIComponent(successId)}`
    : '/dashboard/finance-management/banka/defter';

  const resetOptionalFields = useCallback(() => {
    setName('');
    setBankName('');
    setBankPickerOpen(false);
    setBankSearch('');
    setBankBranchName('');
    setBankBranchCode('');
    setCurrencyCode('');
    setAccountNumber('');
    setIban('');
    setSwiftBic('');
    setNotes('');
  }, []);

  const onSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setSubmitErr('');
      setSuccessId(null);
      const errs: Record<string, boolean> = {};
      const nameTr = name.trim();
      if (!branchId) errs.branch = true;
      if (!nameTr) errs.name = true;
      setFieldErr(errs);
      if (Object.keys(errs).length > 0) {
        setSubmitErr('Zorunlu alanları doldurun.');
        return;
      }
      const codeTr = suggestBankCode(allBankAccounts);
      setSubmitting(true);
      try {
        const row = await createBankAccount({
          branch_id: branchId,
          code: codeTr,
          name: nameTr,
          is_active: isActive,
          iban: iban.trim() || null,
          bank_name: bankName.trim() || null,
          bank_branch_name: bankBranchName.trim() || null,
          bank_branch_code: bankBranchCode.trim() || null,
          account_number: accountNumber.trim() || null,
          swift_bic: swiftBic.trim().toUpperCase() || null,
          currency_code: currencyCode.trim().toUpperCase() || null,
          notes: notes.trim() || null,
        });
        setSuccessId(row.id);
        resetOptionalFields();
        await load();
      } catch (err) {
        setSubmitErr(errMsg(err));
      } finally {
        setSubmitting(false);
      }
    },
    [
      branchId,
      allBankAccounts,
      name,
      isActive,
      iban,
      bankName,
      bankBranchName,
      bankBranchCode,
      accountNumber,
      swiftBic,
      currencyCode,
      notes,
      load,
      resetOptionalFields,
    ],
  );

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] w-full min-w-0 flex-col bg-slate-50/90">
      <div className="w-full min-w-0 flex-1 space-y-4 px-4 py-4 sm:space-y-5 sm:px-5 sm:py-5 lg:px-8 lg:py-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft/80 text-primary">
                <Landmark className="h-4 w-4" aria-hidden />
              </span>
              <h1 className="text-lg font-semibold text-text-heading">Banka tanımları</h1>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-text-muted">
              Kurum bilgileri, hesap numarası, IBAN, SWIFT ve döviz cinsini tek ekranda girin.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/dashboard/finance-management/banka"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-text-heading shadow-sm hover:bg-slate-50"
            >
              Banka listesi
            </Link>
            <Link
              href={defterHref}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-primary/35 bg-primary-soft/50 px-4 text-sm font-medium text-primary hover:bg-primary-soft/80"
            >
              Banka defteri
            </Link>
          </div>
        </div>

        {successId ? (
          <Card className="rounded-2xl border-emerald-200/80 bg-emerald-50/50 p-4 text-sm text-emerald-900">
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div>
                <p className="font-semibold">Banka hesabı kaydedildi.</p>
                <p className="mt-1 text-emerald-800/90">
                  <Link href={defterHref} className="font-medium underline underline-offset-2">
                    Banka defterine git
                  </Link>
                  {' · '}
                  <Link href="/dashboard/finance-management/banka" className="font-medium underline underline-offset-2">
                    Listeye dön
                  </Link>
                </p>
              </div>
            </div>
          </Card>
        ) : null}

        <Card className="rounded-2xl border-slate-200/90 p-4 sm:p-6">
          <form onSubmit={onSubmit} className="space-y-8">
            <div className="grid gap-5 sm:grid-cols-2">
              <SectionTitle>Genel</SectionTitle>

              <div className="space-y-1.5">
                <label htmlFor="banka-tanim-subesi" className="text-xs font-semibold text-text-heading">
                  Şube <span className="text-red-600">*</span>
                </label>
                <select
                  id="banka-tanim-subesi"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  disabled={loadMeta || branches.length === 0}
                  className={cn(
                    inputBase,
                    fieldErr.branch ? 'border-red-300' : '',
                    'disabled:bg-slate-50',
                  )}
                >
                  <option value="">— Şube seçin —</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-text-heading">Durum</span>
                <label className="flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Hesap aktif
                </label>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="banka-tanim-ad" className="text-xs font-semibold text-text-heading">
                  Hesap ünvanı / tanım <span className="text-red-600">*</span>
                </label>
                <input
                  id="banka-tanim-ad"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={255}
                  className={cn(inputBase, fieldErr.name ? 'border-red-300' : '')}
                  placeholder="Örn. Ana işletme vadesiz TL"
                />
              </div>

              <SectionTitle>Kurum ve şube</SectionTitle>

              <div className="relative space-y-1.5 sm:col-span-2" ref={bankPickerRef}>
                <span id="banka-tanim-bankname-label" className="block text-xs font-semibold text-text-heading">
                  Banka adı (kurum)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    id="banka-tanim-bankname"
                    aria-haspopup="listbox"
                    aria-expanded={bankPickerOpen}
                    aria-labelledby="banka-tanim-bankname-label"
                    onClick={() => {
                      setBankPickerOpen((o) => !o);
                      if (!bankPickerOpen) setBankSearch(bankName);
                    }}
                    className={cn(
                      inputBase,
                      'flex items-center justify-between gap-2 text-left',
                      !bankName && 'text-text-muted',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{bankName || 'Banka ara ve seçin…'}</span>
                    <ChevronDown
                      className={cn('h-4 w-4 shrink-0 text-slate-500 transition-transform', bankPickerOpen && 'rotate-180')}
                      aria-hidden
                    />
                  </button>
                  {bankName ? (
                    <button
                      type="button"
                      title="Banka seçimini temizle"
                      onClick={() => {
                        setBankName('');
                        setBankSearch('');
                        setBankBranchName('');
                        setBankBranchCode('');
                        setBankPickerOpen(false);
                      }}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-sm hover:bg-slate-50 hover:text-slate-800"
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  ) : null}
                </div>

                {bankPickerOpen ? (
                  <div
                    className="absolute left-0 right-0 z-50 mt-1 rounded-xl border border-slate-200/90 bg-white p-3 shadow-lg shadow-slate-200/80"
                    role="listbox"
                    aria-label="Banka listesi"
                  >
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                        aria-hidden
                      />
                      <input
                        ref={bankSearchInputRef}
                        value={bankSearch}
                        onChange={(e) => setBankSearch(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50/90 pl-9 pr-9 text-sm text-text-heading shadow-inner placeholder:text-slate-400 focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/15"
                        placeholder="Banka adı, EFT (4 hane) veya SWIFT ile ara…"
                        autoComplete="off"
                      />
                      {bankSearch ? (
                        <button
                          type="button"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          onClick={() => setBankSearch('')}
                          aria-label="Aramayı temizle"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    <ul className="mt-2 max-h-60 overflow-auto rounded-lg border border-slate-100">
                      {filteredBanks.map((b) => (
                        <li key={`${b.bankcode}-${b.bank}`}>
                          <button
                            type="button"
                            role="option"
                            className="flex w-full flex-col gap-0.5 border-b border-slate-50 px-3 py-2.5 text-left last:border-b-0 hover:bg-primary-soft/50"
                            onMouseDown={(ev) => ev.preventDefault()}
                            onClick={() => {
                              applyBankRow(b);
                              setBankPickerOpen(false);
                              setBankSearch('');
                            }}
                          >
                            <span className="text-sm font-medium text-text-heading">{b.bankdesc}</span>
                            <span className="text-[11px] text-text-muted">
                              EFT {normalizeBankId(b.bank)} · Kod {b.bankcode}
                              {b.swift ? ` · ${b.swift}` : ''}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>

                    {filteredBanks.length === 0 ? (
                      <p className="mt-2 rounded-lg bg-slate-50 px-3 py-4 text-center text-xs text-text-muted">
                        Bu aramaya uygun banka yok. Listede yoksa aşağıdan özel ad kullanın.
                      </p>
                    ) : null}

                    {bankSearch.trim() ? (
                      <button
                        type="button"
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50/80 px-3 py-2.5 text-xs font-medium text-text-heading hover:border-primary/35 hover:bg-primary-soft/30"
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => {
                          const raw = bankSearch.trim();
                          if (!raw) return;
                          setBankName(raw.slice(0, 255));
                          setBankBranchName('');
                          setBankBranchCode('');
                          setBankPickerOpen(false);
                          setBankSearch('');
                        }}
                      >
                        Listede yok: «{bankSearch.trim().slice(0, 48)}
                        {bankSearch.trim().length > 48 ? '…' : ''}» kullan
                      </button>
                    ) : null}

                    <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
                      Liste TBB kaynaklı standart bankalardır. Seçince SWIFT ve döviz (varsayılan TRY alanları)
                      mümkün olduğunda dolar.
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="banka-tanim-subead" className="text-xs font-semibold text-text-heading">
                  Banka şube adı
                </label>
                <input
                  id="banka-tanim-subead"
                  value={bankBranchName}
                  onChange={(e) => setBankBranchName(e.target.value)}
                  maxLength={255}
                  className={inputBase}
                  placeholder="Örn. Merkez / Kadıköy"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="banka-tanim-subekod" className="text-xs font-semibold text-text-heading">
                  Banka şube kodu
                </label>
                <input
                  id="banka-tanim-subekod"
                  value={bankBranchCode}
                  onChange={(e) => setBankBranchCode(e.target.value)}
                  maxLength={64}
                  className={cn(inputBase, 'font-mono')}
                  placeholder="Kurum şube kodu"
                />
              </div>

              <SectionTitle>Hesap bilgileri</SectionTitle>

              <div className="space-y-1.5">
                <label htmlFor="banka-tanim-pb" className="text-xs font-semibold text-text-heading">
                  Hesap para birimi
                </label>
                <select
                  id="banka-tanim-pb"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className={inputBase}
                >
                  {PB_OPTIONS.map((o) => (
                    <option key={o.value || '_'} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="banka-tanim-hesapno" className="text-xs font-semibold text-text-heading">
                  Müşteri hesap numarası
                </label>
                <input
                  id="banka-tanim-hesapno"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  maxLength={64}
                  className={cn(inputBase, 'font-mono')}
                  placeholder="IBAN dışında kullanılan hesap no"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="banka-tanim-iban" className="text-xs font-semibold text-text-heading">
                  IBAN
                </label>
                <input
                  id="banka-tanim-iban"
                  value={iban}
                  onChange={(e) => setIban(e.target.value.toUpperCase())}
                  maxLength={42}
                  className={cn(inputBase, 'font-mono tracking-wide')}
                  placeholder="TR… (boşluk girebilirsiniz)"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="banka-tanim-swift" className="text-xs font-semibold text-text-heading">
                  SWIFT / BIC
                </label>
                <input
                  id="banka-tanim-swift"
                  value={swiftBic}
                  onChange={(e) => setSwiftBic(e.target.value.replace(/\s+/g, '').toUpperCase().slice(0, 11))}
                  maxLength={11}
                  className={cn(inputBase, 'font-mono')}
                  placeholder="Örn. ISBKTRISXXX"
                />
              </div>

              <SectionTitle>Notlar</SectionTitle>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="banka-tanim-not" className="text-xs font-semibold text-text-heading">
                  Açıklama / iç not
                </label>
                <textarea
                  id="banka-tanim-not"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={2000}
                  rows={4}
                  className={cn(inputBase, 'min-h-24 py-2.5')}
                  placeholder="Yetkili, limit, mutabakat periyodu vb."
                />
                <p className="text-[10px] text-text-muted">{notes.length} / 2000</p>
              </div>
            </div>

            {submitErr ? <p className="text-sm text-red-600">{submitErr}</p> : null}

            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              <Button type="submit" disabled={submitting || loadMeta} className="min-w-[120px]">
                {submitting ? 'Kaydediliyor…' : 'Kaydet'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void load()}
                disabled={loadMeta}
                className="inline-flex items-center gap-2"
              >
                <RotateCcw className={cn('h-4 w-4', loadMeta && 'animate-spin')} aria-hidden />
                Yenile
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
