'use client';

/**
 * Yeni POS Fişi — POS terminalinden brüt tahsilat girilir; komisyon otomatik hesaplanır.
 *
 * Backend:
 *   POST /api/v1/pos/receipts
 *     pos_terminal_id + gross_amount + document_date + partner_id?
 *     auto_settle=true → 2 voucher (CASH_RECEIPT brüt + EXPENSE komisyon)
 *     override_commission → POS tanımındaki komisyonu ezme
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Landmark,
  Wallet,
} from 'lucide-react';
import {
  listBankAccounts,
  type BankAccountRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  createPosReceipt,
  listPosTerminals,
  type PosTerminalRow,
} from '@/features/pos/services/posApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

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

function addDaysIso(iso: string, days: number): string {
  try {
    const d = new Date(iso);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  } catch {
    return iso;
  }
}

function computeCommission(t: PosTerminalRow | null, gross: number, override: string): number {
  if (!t || !Number.isFinite(gross) || gross <= 0) return 0;
  if (override.trim() !== '') {
    const v = Number.parseFloat(override);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }
  if (t.commission_type === 'fixed') {
    return Number.parseFloat(t.commission_fixed) || 0;
  }
  const rate = Number.parseFloat(t.commission_rate) || 0;
  return Math.round(((gross * rate) / 100) * 100) / 100;
}

export default function YeniPosFisiPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-[color:var(--ink-3)]">Yükleniyor…</div>}>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const router = useRouter();
  const sp = useSearchParams();
  const initialTerminalId = sp.get('pos_terminal_id') ?? '';

  const [terminals, setTerminals] = useState<PosTerminalRow[]>([]);
  const [banks, setBanks] = useState<BankAccountRow[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [loadingRef, setLoadingRef] = useState(true);
  const [refErr, setRefErr] = useState('');

  // Form
  const [terminalId, setTerminalId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [grossStr, setGrossStr] = useState('');
  const [docDate, setDocDate] = useState(todayIso());
  /** Valör tarihi — boş bırakılırsa POS tanımındaki settlement_days üzerinden hesaplanır. */
  const [valueDate, setValueDate] = useState('');
  /** Kullanıcı valör tarihini manuel düzenledi mi? — düzenlemediyse terminal/tarih değişince otomatik güncellenir. */
  const [valueDateTouched, setValueDateTouched] = useState(false);
  const [headerText, setHeaderText] = useState('');
  /** Varsayılan: BEKLEYEN (kullanıcı sonradan "Bankaya Transfer Et" ile aktarsın). */
  const [autoSettle, setAutoSettle] = useState(false);
  const [overrideCommission, setOverrideCommission] = useState(''); // boş ise tanımdan
  const [saving, setSaving] = useState(false);
  const [submitErr, setSubmitErr] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoadingRef(true);
    Promise.all([
      listPosTerminals({ active_only: true }).catch(() => [] as PosTerminalRow[]),
      listBankAccounts().catch(() => [] as BankAccountRow[]),
      getPartners().catch(() => [] as PartnerResponse[]),
    ])
      .then(([ts, bas, prs]) => {
        if (cancelled) return;
        setTerminals(ts);
        setBanks(bas);
        setPartners(prs);
        const preferred =
          ts.find((t) => t.id === initialTerminalId)?.id ?? ts[0]?.id ?? '';
        if (preferred) setTerminalId(preferred);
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
  }, [initialTerminalId]);

  const selectedTerminal = useMemo(
    () => terminals.find((t) => t.id === terminalId) ?? null,
    [terminals, terminalId],
  );

  /** Valör tarihini terminal seçildiğinde / belge tarihi değiştiğinde otomatik hesapla
   *  (kullanıcı manuel değiştirdiyse dokunma). */
  useEffect(() => {
    if (valueDateTouched) return;
    if (!selectedTerminal || !docDate) return;
    const days = Number(selectedTerminal.settlement_days) || 0;
    setValueDate(addDaysIso(docDate, days));
  }, [valueDateTouched, selectedTerminal, docDate]);
  const settlementBank = useMemo(
    () =>
      selectedTerminal?.settlement_bank_account_id
        ? banks.find((b) => b.id === selectedTerminal.settlement_bank_account_id) ?? null
        : null,
    [banks, selectedTerminal],
  );
  const selectedPartner = useMemo(
    () => partners.find((p) => p.id === partnerId) ?? null,
    [partners, partnerId],
  );

  const gross = Number.parseFloat(grossStr || '0') || 0;
  const commission = computeCommission(selectedTerminal, gross, overrideCommission);
  const net = Math.max(0, gross - (autoSettle ? commission : 0));
  const currency = selectedTerminal?.currency_code ?? 'TRY';

  const noSettlementBank = selectedTerminal !== null && !selectedTerminal.settlement_bank_account_id;
  const valid =
    Boolean(selectedTerminal) &&
    gross > 0 &&
    commission <= gross &&
    !noSettlementBank;

  async function handleSubmit() {
    if (!valid || saving || !selectedTerminal) return;
    setSaving(true);
    setSubmitErr('');
    try {
      const result = await createPosReceipt({
        pos_terminal_id: selectedTerminal.id,
        partner_id: partnerId || null,
        gross_amount: gross.toFixed(2),
        document_date: docDate,
        value_date: valueDate || null,
        header_text: headerText.trim() || null,
        auto_settle: autoSettle,
        override_commission:
          overrideCommission.trim() === '' ? null : Number.parseFloat(overrideCommission).toFixed(2),
      });
      router.push(
        `/dashboard/finance-management/pos/hareketler?pos_terminal_id=${selectedTerminal.id}&created=${result.receipt_voucher_id}`,
      );
    } catch (e: unknown) {
      type AxLike = { response?: { data?: { detail?: string; message?: string } } };
      const ax = e as AxLike;
      setSubmitErr(
        ax.response?.data?.detail ||
          ax.response?.data?.message ||
          (e instanceof Error ? e.message : 'POS tahsilatı oluşturulamadı.'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-10 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management/pos"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> POS listesine dön
      </Link>

      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <CreditCard className="h-7 w-7 opacity-80" /> Yeni POS Fişi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              POS terminalinden gelen brüt tahsilatı girin; komisyon POS tanımından otomatik hesaplanır ve
              isterseniz aynı anda komisyon gideri voucher'ı da yazılır. Net tutar mutabakat banka hesabına
              yatar.
            </p>
          </div>
        </div>
      </div>

      {refErr || submitErr ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {refErr || submitErr}
        </div>
      ) : null}

      <div className="grid gap-3.5 lg:grid-cols-[1.5fr_1fr]">
        {/* Left: form */}
        <div className="surface-panel rounded-[14px] px-5 py-4.5">
          <div className="grid gap-3">
            <Field label="POS Terminali" required>
              <select
                value={terminalId}
                onChange={(e) => setTerminalId(e.target.value)}
                disabled={loadingRef}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              >
                <option value="">Terminal seçin…</option>
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name}
                    {t.commission_type === 'rate'
                      ? ` (%${Number.parseFloat(t.commission_rate).toFixed(2)})`
                      : ` (${Number.parseFloat(t.commission_fixed).toFixed(2)} ${t.currency_code})`}
                  </option>
                ))}
              </select>
            </Field>

            {noSettlementBank ? (
              <div className="rounded-[10px] bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800 ring-1 ring-amber-200">
                Seçili POS terminalinin mutabakat banka hesabı tanımlı değil. Tahsilat oluşturulamaz —
                "POS tanımları"ndan ekleyin.
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Brüt Tutar" required hint="Müşterinin POS'tan ödediği toplam tutar">
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={grossStr}
                  onChange={(e) => setGrossStr(e.target.value)}
                  placeholder="0,00"
                  className="font-mono h-10 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[15px] font-semibold outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>
              <Field label="İşlem Tarihi">
                <input
                  type="date"
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>

              <Field
                label="Valör Tarihi"
                hint={
                  selectedTerminal
                    ? `POS settlement: T+${selectedTerminal.settlement_days} gün (boş bırakırsanız otomatik hesaplanır)`
                    : 'POS terminali seçince otomatik hesaplanır'
                }
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={valueDate}
                    onChange={(e) => {
                      setValueDate(e.target.value);
                      setValueDateTouched(true);
                    }}
                    className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                  />
                  {valueDateTouched ? (
                    <button
                      type="button"
                      onClick={() => {
                        setValueDateTouched(false);
                        if (selectedTerminal && docDate) {
                          setValueDate(addDaysIso(docDate, Number(selectedTerminal.settlement_days) || 0));
                        }
                      }}
                      title="Tanımdan yeniden hesapla"
                      className="inline-flex h-9 items-center rounded-[9px] border border-[color:var(--border-soft)] bg-white px-2 text-[11px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
                    >
                      Sıfırla
                    </button>
                  ) : null}
                </div>
              </Field>
            </div>

            <Field label="Cari (opsiyonel)" hint="Tahsilatı belirli bir cariyle ilişkilendirmek isterseniz seçin">
              <select
                value={partnerId}
                onChange={(e) => setPartnerId(e.target.value)}
                disabled={loadingRef}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              >
                <option value="">— (cari seçimi yok)</option>
                {partners
                  .filter((p) => p.roles?.is_customer !== false)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {partnerDisplayName(p)}
                    </option>
                  ))}
              </select>
            </Field>

            <Field
              label={
                selectedTerminal?.commission_type === 'fixed'
                  ? 'Komisyon Tutarı Ezme'
                  : 'Komisyon Tutarı Ezme'
              }
              hint={
                selectedTerminal
                  ? `Boş bırakırsanız POS tanımındaki komisyon (${
                      selectedTerminal.commission_type === 'rate'
                        ? `%${Number.parseFloat(selectedTerminal.commission_rate).toFixed(2)} oran`
                        : `${Number.parseFloat(selectedTerminal.commission_fixed).toFixed(2)} ${selectedTerminal.currency_code} sabit`
                    }) uygulanır.`
                  : 'Önce POS terminali seçin.'
              }
            >
              <input
                type="number"
                min={0}
                step={0.01}
                value={overrideCommission}
                onChange={(e) => setOverrideCommission(e.target.value)}
                placeholder="Tanımdaki komisyonu kullan"
                className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>

            <Field label="Açıklama">
              <textarea
                rows={2}
                value={headerText}
                onChange={(e) => setHeaderText(e.target.value)}
                placeholder="Ör. Satış #1234 POS tahsilatı"
                className="w-full resize-y rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 py-2 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>

            <div className="rounded-[10px] border border-[color:var(--border-soft)] bg-slate-50 px-3.5 py-3">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={autoSettle}
                  onChange={(e) => setAutoSettle(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <div>
                  <div className="text-[13px] font-semibold text-[color:var(--ink)]">
                    Hemen aktar — komisyonu otomatik yaz
                  </div>
                  <div className="mt-1 text-[11.5px] leading-[1.5] text-[color:var(--ink-3)]">
                    Varsayılan kapalı: fiş <strong>BEKLEYEN</strong> olarak kaydedilir; valör tarihinde
                    "POS hareketleri" ekranından satıra tıklayarak <strong>Bankaya Transfer Et</strong> ile
                    komisyon yazılır. İşaretlerseniz fiş anında <strong>AKTARILDI</strong> kaydedilir.
                  </div>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Right: summary */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div
            className="surface-panel rounded-[12px] px-4.5 py-4"
            style={{ background: 'linear-gradient(180deg,#faf5ff,#f3e8ff)' }}
          >
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
              İşlem Özeti
            </div>

            {/* Brüt */}
            <div className="mt-2.5 rounded-[8px] border border-[color:var(--border-soft)] bg-white/70 px-3 py-2.5">
              <div className="text-[11px] text-[color:var(--ink-3)]">Brüt tahsilat</div>
              <div className="font-mono text-[22px] font-bold leading-tight tracking-[-0.3px] text-[#6d28d9]">
                {gross > 0 ? `+${fmtMoney(gross, currency)}` : '—'}
              </div>
            </div>

            {/* Komisyon */}
            <div className="mt-3 rounded-[8px] bg-white/70 px-2.5 py-2">
              <RowKV
                label={
                  autoSettle
                    ? 'Komisyon (otomatik)'
                    : 'Komisyon (yazılmıyor)'
                }
                value={
                  commission > 0
                    ? `−${fmtMoney(commission, currency)}`
                    : '—'
                }
                mono
                danger={autoSettle && commission > 0}
              />
              {selectedTerminal && commission > 0 && gross > 0 ? (
                <div className="mt-1 text-[10.5px] text-[color:var(--ink-3)]">
                  ≈ {((commission / gross) * 100).toFixed(2)}% efektif oran
                </div>
              ) : null}
            </div>

            {/* Net */}
            <div className="mt-3 rounded-[8px] bg-emerald-50/60 px-3 py-2.5 ring-1 ring-emerald-200/40">
              <div className="text-[11px] text-emerald-800/80">
                {autoSettle ? 'Net (banka hesabına)' : 'Brüt (BEKLEYEN — bankaya henüz aktarılmadı)'}
              </div>
              <div className="font-mono text-[20px] font-semibold leading-tight tabular-nums text-emerald-800">
                {(autoSettle ? net : gross) > 0
                  ? `+${fmtMoney(autoSettle ? net : gross, currency)}`
                  : '—'}
              </div>
              {valueDate ? (
                <div className="mt-1 text-[11px] text-emerald-800/70">
                  Valör: {new Date(valueDate).toLocaleDateString('tr-TR')}
                </div>
              ) : null}
            </div>

            {/* Terminal info */}
            {selectedTerminal ? (
              <div className="mt-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                  POS Terminali
                </div>
                <div className="mt-1.5 flex items-center gap-2 rounded-[8px] bg-white/70 px-2.5 py-2">
                  <CreditCard className="h-4 w-4 text-[color:var(--primary-strong)]" />
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
                      {selectedTerminal.name}
                    </div>
                    <div className="text-[11px] text-[color:var(--ink-3)]">
                      {selectedTerminal.code} · Settlement T+{selectedTerminal.settlement_days}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Settlement bank */}
            {settlementBank ? (
              <div className="mt-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                  Mutabakat Banka
                </div>
                <div className="mt-1.5 flex items-center gap-2 rounded-[8px] bg-white/70 px-2.5 py-2">
                  <Landmark className="h-4 w-4 text-[color:var(--primary-strong)]" />
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
                      {(settlementBank.bank_name || 'Banka') + ' — ' + settlementBank.name}
                    </div>
                    <div className="text-[11px] text-[color:var(--ink-3)]">
                      {settlementBank.iban || '—'}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Partner */}
            {selectedPartner ? (
              <div className="mt-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                  Cari
                </div>
                <div className="mt-1.5 flex items-center gap-2 rounded-[8px] bg-white/70 px-2.5 py-2">
                  <Wallet className="h-4 w-4 text-[color:var(--primary-strong)]" />
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
                      {partnerDisplayName(selectedPartner)}
                    </div>
                    <div className="text-[11px] text-[color:var(--ink-3)]">{selectedPartner.code}</div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="mt-3 flex items-center justify-end gap-2">
            <Link
              href="/dashboard/finance-management/pos"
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
              {saving ? 'Kaydediliyor…' : 'POS Fişini Kaydet'}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ============================ Sub ============================ */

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
  const fg = danger ? 'text-red-600' : positive ? 'text-emerald-700' : 'text-[color:var(--ink)]';
  return (
    <div className="flex items-center justify-between text-[12px]">
      <span className="text-[color:var(--ink-3)]">{label}</span>
      <span className={`${mono ? 'font-mono tabular-nums' : ''} ${bold ? 'font-semibold' : ''} ${fg}`}>
        {value}
      </span>
    </div>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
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
      {hint ? <div className="mt-1 text-[10.5px] text-[color:var(--ink-3)]">{hint}</div> : null}
    </label>
  );
}
