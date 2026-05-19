'use client';

/**
 * Yeni Cari Fiş — full form (Borç / Alacak / Virman).
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (screens-cari-fis.jsx).
 *
 * Backend: createVoucherEntry — PARTNER_DEBIT / PARTNER_CREDIT / PARTNER_VIRMAN
 * tiplerinde fiş oluşturur. Satır kalemleri (lines) opsiyonel.
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Coins,
  FileText,
  MinusCircle,
  Pencil,
  PlusCircle,
  RefreshCw,
  Shuffle,
  User,
  X,
} from 'lucide-react';
import {
  createVoucherEntry,
  type VoucherEntryCreatePayload,
  type VoucherType,
} from '@/features/finance/services/voucherEntryApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import {
  getPartners,
  getPartnerVoucherBalanceSummary,
} from '@/features/partners/services/partnerApi';
import { getGeneralExchangeRatesByDate } from '@/features/sales/services/salesApi';
import type { ExchangeRateDatePayload, PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { ALL_CURRENCIES, currencySymbol } from '@/utils/currencies';

const MAX_EXCHANGE_RATE_FALLBACK_DAYS = 7;

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

type CariVoucherType = Extract<VoucherType, 'PARTNER_DEBIT' | 'PARTNER_CREDIT' | 'PARTNER_VIRMAN'>;

type FormState = {
  voucher_type: CariVoucherType;
  branch_id: string;
  series_code: string;
  fiscal_year: number;
  invoice_no: string;
  document_date: string;
  document_time: string;
  dc_indicator: 'B' | 'A';
  partner_id: string;
  counterparty_partner_id: string;
  currency_code: string;
  fx_rate: string;
  amount_local: string;
  header_text: string;
  /** Vade tarihi (header). Carinin term_days'inden otomatik hesap; manuel override mümkün. */
  due_date: string;
};

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtMoney(value: number, currency = 'TRY'): string {
  const sym = currencySymbol(currency);
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}${sym}${n}`;
}

function partnerLabel(p: PartnerResponse): string {
  if (p.legal_name?.trim()) return p.legal_name;
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.search_name || p.code;
}

function partnerInitials(p: PartnerResponse): string {
  const label = partnerLabel(p);
  const parts = label.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function partnerType(p: PartnerResponse): 'musteri' | 'tedarikci' | 'mixed' {
  const c = p.roles.is_customer;
  const s = p.roles.is_supplier;
  if (c && s) return 'mixed';
  if (s) return 'tedarikci';
  return 'musteri';
}

const TYPE_META: Record<CariVoucherType, {
  label: string; color: string; bg: string; icon: typeof PlusCircle; desc: string; defaultSeries: string;
}> = {
  PARTNER_DEBIT:  { label: 'Cari Borç',   color: 'var(--error)',   bg: '#fee2e2', icon: PlusCircle,  desc: 'Carinin borcunu artırır (faiz, masraf, düzeltme)', defaultSeries: 'CB' },
  PARTNER_CREDIT: { label: 'Cari Alacak', color: 'var(--success)', bg: '#dcfce7', icon: MinusCircle, desc: 'Carinin alacağını artırır (iskonto, iade, prim)',  defaultSeries: 'CA' },
  PARTNER_VIRMAN: { label: 'Cari Virman', color: 'var(--primary)', bg: '#dbeafe', icon: Shuffle,     desc: 'Bir cariden diğerine bakiye aktarımı / mahsup',     defaultSeries: 'CV' },
};

/* ------------------------------------------------------------------ */
/* Form primitives                                                    */
/* ------------------------------------------------------------------ */

const inputCls = 'block w-full rounded-[10px] border border-border bg-[#f8fafc] px-3 py-2 text-[13px] text-[color:var(--ink)] outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 disabled:opacity-60';
const monoInputCls = `${inputCls} font-mono tabular-nums`;

function Field({ label, required, hint, children, span }: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
  span?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5" style={{ gridColumn: span }}>
      <span className="flex items-center gap-1 text-[11.5px] font-semibold text-[color:var(--ink-2)]">
        {label}{required && <span className="text-[color:var(--error)]">*</span>}
      </span>
      {children}
      {hint && <span className="text-[11px] text-[color:var(--ink-3)]">{hint}</span>}
    </label>
  );
}

function FormCard({ title, subtitle, Icon, right, children }: {
  title: string;
  subtitle?: string;
  Icon: typeof FileText;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="surface-panel overflow-hidden rounded-[14px]">
      <div className="flex items-center gap-3 border-b border-border-soft px-[18px] py-3.5" style={{ background: 'rgba(248,251,255,0.5)' }}>
        <div className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-[color:var(--primary-soft)] text-[color:var(--primary)]">
          <Icon className="h-[15px] w-[15px]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-[color:var(--ink)]">{title}</div>
          {subtitle && <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{subtitle}</div>}
        </div>
        {right}
      </div>
      <div className="p-[18px]">{children}</div>
    </div>
  );
}

function CheckItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="grid h-4 w-4 shrink-0 place-items-center rounded-full"
        style={{
          background: ok ? '#dcfce7' : 'var(--neutral-soft,#f1f5f9)',
          color: ok ? '#15803d' : 'var(--ink-4)',
        }}
      >
        {ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : <X className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      <span className="text-[12.5px]" style={{ color: ok ? 'var(--ink)' : 'var(--ink-3)' }}>{label}</span>
    </div>
  );
}

function PartnerAvatar({ p, size = 30 }: { p: PartnerResponse; size?: number }) {
  const t = partnerType(p);
  const colors = t === 'musteri'
    ? { bg: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', fg: '#1d4ed8' }
    : t === 'tedarikci'
      ? { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', fg: '#a16207' }
      : { bg: 'linear-gradient(135deg,#e0e7ff,#c7d2fe)', fg: '#4338ca' };
  return (
    <div
      className="grid shrink-0 place-items-center rounded-[9px] font-bold"
      style={{ width: size, height: size, background: colors.bg, color: colors.fg, fontSize: Math.round(size * 0.4) }}
    >
      {partnerInitials(p)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* PartnerSelect — searchable dropdown                                */
/* ------------------------------------------------------------------ */

function PartnerSelect({ value, onChange, partners, balanceMap, placeholder = 'Cari seçin veya ara…' }: {
  value: string;
  onChange: (id: string) => void;
  partners: PartnerResponse[];
  balanceMap: Map<string, number>;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const selected = partners.find((p) => p.id === value);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return partners.slice(0, 80);
    return partners
      .filter((p) =>
        partnerLabel(p).toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.tax_id || '').includes(q),
      )
      .slice(0, 80);
  }, [partners, query]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-[38px] w-full items-center gap-2 rounded-[10px] border border-border bg-[#f8fafc] px-3 text-left transition hover:bg-white"
      >
        {selected ? (
          <>
            <PartnerAvatar p={selected} size={22} />
            <span className="min-w-0 flex-1 truncate text-[13px] text-[color:var(--ink)]">
              {selected.code} · {partnerLabel(selected)}
            </span>
          </>
        ) : (
          <span className="flex-1 text-[13px] text-[color:var(--ink-4)]">{placeholder}</span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-[color:var(--ink-3)]" />
      </button>
      {open && (
        <div className="surface-panel absolute left-0 right-0 top-[42px] z-10 max-h-[340px] overflow-hidden rounded-[10px]">
          <div className="border-b border-border-soft p-2">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari ara…"
              className="block h-8 w-full rounded-[8px] border border-border bg-white px-2.5 text-[12.5px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <div className="max-h-[280px] overflow-y-auto">
            {filtered.map((p) => {
              const bal = balanceMap.get(p.id) ?? 0;
              const isSelected = value === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { onChange(p.id); setOpen(false); setQuery(''); }}
                  className="flex w-full items-center gap-2.5 border-b border-border-soft px-3 py-2 text-left transition"
                  style={{ background: isSelected ? 'var(--primary-soft)' : undefined }}
                  onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = '#f8fafc'; }}
                  onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}
                >
                  <PartnerAvatar p={p} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-[color:var(--ink)]">{partnerLabel(p)}</div>
                    <div className="text-[11px] text-[color:var(--ink-3)]">{p.code}{p.addresses?.[0]?.city ? ` · ${p.addresses[0].city}` : ''}</div>
                  </div>
                  <div
                    className="font-mono text-[11.5px] tabular-nums"
                    style={{ color: bal < 0 ? 'var(--error)' : 'var(--ink)', fontWeight: 500 }}
                  >
                    {fmtMoney(bal)}
                  </div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="px-3 py-5 text-center text-[12.5px] text-[color:var(--ink-4)]">Eşleşen cari yok.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PartnerCard({ p, role, balance }: { p: PartnerResponse; role?: string; balance?: number }) {
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] border border-border-soft bg-[rgba(248,251,255,0.6)] p-[10px_12px]">
      <PartnerAvatar p={p} size={36} />
      <div className="min-w-0 flex-1">
        {role && <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">{role}</div>}
        <div className="truncate text-[13px] font-semibold text-[color:var(--ink)]">{partnerLabel(p)}</div>
        <div className="text-[11.5px] text-[color:var(--ink-3)]">{p.code}{p.tax_id ? ` · VKN ${p.tax_id}` : ''}</div>
      </div>
      <div className="shrink-0 text-right">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Bakiye</div>
        <div
          className="font-mono text-[13.5px] font-semibold tabular-nums"
          style={{ color: (balance ?? 0) < 0 ? 'var(--error)' : 'var(--ink)' }}
        >
          {fmtMoney(balance ?? 0)}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

function YeniCariFisPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialType = (searchParams.get('voucher_type') as CariVoucherType | null);
  const initialPartner = searchParams.get('partner_id') || '';
  const today = new Date();

  const [form, setForm] = useState<FormState>({
    voucher_type: initialType && ['PARTNER_DEBIT', 'PARTNER_CREDIT', 'PARTNER_VIRMAN'].includes(initialType) ? initialType : 'PARTNER_DEBIT',
    branch_id: '',
    series_code: TYPE_META[initialType || 'PARTNER_DEBIT'].defaultSeries,
    fiscal_year: today.getFullYear(),
    invoice_no: '',
    document_date: today.toISOString().slice(0, 10),
    document_time: `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`,
    dc_indicator: initialType === 'PARTNER_CREDIT' ? 'A' : 'B',
    partner_id: initialPartner,
    counterparty_partner_id: '',
    currency_code: 'TRY',
    fx_rate: '1.0000',
    amount_local: '',
    header_text: '',
    due_date: '',
  });
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, number>>(new Map());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  /** TCMB / admin paneli üzerinden çekilen kur tablosu (belge tarihine göre). */
  const [ratesData, setRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState('');
  /** Kullanıcı kur alanına dokunduysa otomatik yenileme yapma. */
  const [fxRateTouched, setFxRateTouched] = useState(false);
  /** Kullanıcı vade tarihine dokunduysa partner term_days'den otomatik hesap yapma. */
  const [dueDateTouched, setDueDateTouched] = useState(false);

  const setF = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
  }, []);

  /** Initial loads */
  useEffect(() => {
    let cancelled = false;
    Promise.all([listBranches(), getPartners(), getPartnerVoucherBalanceSummary()])
      .then(([brs, pts, bals]) => {
        if (cancelled) return;
        setBranches(brs);
        setPartners(pts);
        const m = new Map<string, number>();
        for (const b of bals) m.set(b.partner_id, num(b.bakiye));
        setBalanceMap(m);
        /** Varsayılan şube */
        const def = brs.find((b) => b.is_default) ?? brs[0];
        if (def) setForm((f) => (f.branch_id ? f : { ...f, branch_id: def.id }));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  /** Belge tarihine göre kur tablosunu admin paneli endpoint'inden çek. */
  useEffect(() => {
    if (!form.document_date?.trim()) return;
    let cancelled = false;
    setRatesLoading(true);
    setRatesError('');
    void getGeneralExchangeRatesByDate({
      date: form.document_date,
      max_fallback_days: MAX_EXCHANGE_RATE_FALLBACK_DAYS,
    })
      .then((payload) => {
        if (!cancelled) setRatesData(payload);
      })
      .catch(() => {
        if (!cancelled) {
          setRatesData(null);
          setRatesError('Kur tablosu yüklenemedi (admin / TCMB).');
        }
      })
      .finally(() => {
        if (!cancelled) setRatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.document_date]);

  /** Belge tarihi değişince kullanıcı dokunuş bayrağı sıfırlanır → yeni kur otomatik gelir. */
  useEffect(() => {
    setFxRateTouched(false);
  }, [form.document_date]);

  /** Kur tablosu → currency_code map'i (birim ile bölünmüş, "1 birim TRY karşılığı"). */
  const ratesMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of ratesData?.rates ?? []) {
      const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
      const val = Number(row.value);
      if (!Number.isFinite(val) || val <= 0) continue;
      const r = val / unit;
      if (Number.isFinite(r) && r > 0) {
        map.set(row.currency_code.toUpperCase(), r);
      }
    }
    return map;
  }, [ratesData]);

  /** Para birimi / kur tablosu değişince fx_rate'i otomatik doldur. Kullanıcı dokunduysa yenileme. */
  useEffect(() => {
    if (form.currency_code === 'TRY') {
      setForm((f) => (f.fx_rate === '1.0000' ? f : { ...f, fx_rate: '1.0000' }));
      return;
    }
    if (fxRateTouched) return;
    const r = ratesMap.get(form.currency_code.toUpperCase());
    if (r == null || !(r > 0)) return;
    /** `type="number"` input nokta ondalık ister; virgül kabul etmez. */
    const formatted = (Math.round(r * 1_000_000) / 1_000_000).toFixed(4);
    setForm((f) => (f.fx_rate === formatted ? f : { ...f, fx_rate: formatted }));
  }, [form.currency_code, ratesMap, fxRateTouched]);

  /** Vade tarihi otomatik hesap:
   *  - PARTNER_DEBIT  → tedarikçi `purchase_term_days` (cari tedarikçiyse), yoksa müşteri `sales_term_days`
   *  - PARTNER_CREDIT → müşteri `sales_term_days`, yoksa tedarikçi `purchase_term_days`
   *  - PARTNER_VIRMAN → vade tarihi yok (UI'da gizli, payload'da null)
   *  Belge tarihi + term_days günü.
   */
  useEffect(() => {
    if (form.voucher_type === 'PARTNER_VIRMAN') {
      setForm((f) => (f.due_date === '' ? f : { ...f, due_date: '' }));
      return;
    }
    if (dueDateTouched) return;
    if (!form.partner_id || !form.document_date) return;
    const p = partners.find((x) => x.id === form.partner_id);
    if (!p) return;
    const sales = p.customer?.sales_term_days ?? null;
    const purchase = p.supplier?.purchase_term_days ?? null;
    const days = form.voucher_type === 'PARTNER_CREDIT'
      ? (sales ?? purchase)
      : (purchase ?? sales);
    if (days == null || !Number.isFinite(Number(days))) return;
    const base = new Date(form.document_date);
    if (Number.isNaN(base.getTime())) return;
    base.setDate(base.getDate() + Number(days));
    const next = base.toISOString().slice(0, 10);
    setForm((f) => (f.due_date === next ? f : { ...f, due_date: next }));
  }, [form.voucher_type, form.partner_id, form.document_date, partners, dueDateTouched]);

  /** Partner / belge tarihi / fiş tipi değişince → vade dokunma bayrağı sıfırlanır → yeni hesap yapılır. */
  useEffect(() => {
    setDueDateTouched(false);
  }, [form.partner_id, form.voucher_type, form.document_date]);

  /** voucher_type değiştirilirken series + dc_indicator de güncellenir (effect değil, setter wrapper). */
  function changeType(t: CariVoucherType) {
    setForm((f) => ({
      ...f,
      voucher_type: t,
      series_code: TYPE_META[t].defaultSeries,
      dc_indicator: t === 'PARTNER_CREDIT' ? 'A' : 'B',
    }));
  }

  const isVirman = form.voucher_type === 'PARTNER_VIRMAN';
  const typeConfig = TYPE_META[form.voucher_type];

  const partner = partners.find((p) => p.id === form.partner_id);
  const partner2 = isVirman ? partners.find((p) => p.id === form.counterparty_partner_id) : undefined;

  const effectiveAmount = num(form.amount_local);

  const valid = Boolean(
    form.branch_id &&
    form.partner_id &&
    effectiveAmount > 0 &&
    (!isVirman || (form.counterparty_partner_id && form.counterparty_partner_id !== form.partner_id)),
  );

  async function handleSubmit(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!valid) return;
    setSaving(true);
    setErr('');

    const payload: VoucherEntryCreatePayload = {
      branch_id: form.branch_id,
      voucher_type: form.voucher_type,
      series_code: form.series_code,
      fiscal_year: form.fiscal_year,
      document_date: form.document_date,
      document_time: form.document_time || null,
      total_money: {
        currency_code: form.currency_code,
        fx_rate: form.fx_rate || '1.0000',
        amount_local: effectiveAmount.toString(),
      },
      partner_id: form.partner_id,
      counterparty_partner_id: isVirman ? form.counterparty_partner_id : null,
      header_text: form.header_text.trim() || null,
      dc_indicator: form.dc_indicator,
      due_date: !isVirman && form.due_date ? form.due_date : null,
    };

    try {
      await createVoucherEntry(payload);
      router.push('/dashboard/cari/fis-kayitlari');
    } catch (error) {
      setErr(getAxiosErrorMessage(error, 'Fiş oluşturulamadı.'));
      setSaving(false);
    }
  }

  const TypeIcon = typeConfig.icon;
  const partnerBalance = partner ? balanceMap.get(partner.id) ?? 0 : 0;
  const partner2Balance = partner2 ? balanceMap.get(partner2.id) ?? 0 : 0;

  /** Yeni bakiye projeksiyonu */
  const newBalance1 = useMemo(() => {
    if (!partner) return 0;
    if (form.voucher_type === 'PARTNER_DEBIT') return partnerBalance + effectiveAmount;
    if (form.voucher_type === 'PARTNER_CREDIT') return partnerBalance - effectiveAmount;
    return partnerBalance - effectiveAmount;
  }, [partner, partnerBalance, form.voucher_type, effectiveAmount]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/cari/fis-kayitlari"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Cari fişlerine dön
      </Link>

      {/* Banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi · Yeni Fiş</div>
            <h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight text-white">
              Yeni cari fiş girişi
            </h1>
            <p className="mt-2 max-w-2xl text-[13px] leading-[1.55] text-white/80">
              Nakit akışı oluşturmadan cari bakiyesini etkileyen fiş kaydı. Borç tahakkuku, alacak iadesi,
              virman ve açılış işlemleri için kullanılır.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled
              title="Taslak özelliği yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur disabled:opacity-50"
            >
              <FileText size={14} /> Taslak Kaydet
            </button>
            <button
              type="button"
              disabled={!valid || saving}
              onClick={() => handleSubmit()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] transition hover:-translate-y-px hover:shadow-[0_12px_28px_rgba(0,0,0,0.20)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check size={14} /> Fişi Kaydet
            </button>
          </div>
        </div>
      </div>

      {/* Type selector */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {(['PARTNER_DEBIT', 'PARTNER_CREDIT', 'PARTNER_VIRMAN'] as const).map((t) => {
          const meta = TYPE_META[t];
          const Ico = meta.icon;
          const active = form.voucher_type === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => changeType(t)}
              className="surface-panel flex items-center gap-3 rounded-[14px] px-4 py-3.5 text-left transition"
              style={{
                border: '1px solid',
                borderColor: active ? meta.color : 'var(--border-soft)',
                background: active ? `linear-gradient(180deg, ${meta.color}10, #fff)` : undefined,
                boxShadow: active ? `0 0 0 3px ${meta.color}1a` : undefined,
              }}
            >
              <div
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px]"
                style={{
                  background: active ? meta.color : 'var(--neutral-soft,#f1f5f9)',
                  color: active ? '#fff' : 'var(--ink-2)',
                  boxShadow: active ? `0 6px 14px ${meta.color}40` : undefined,
                }}
              >
                <Ico className="h-[18px] w-[18px]" />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[color:var(--ink)]">{meta.label}</div>
                <div className="mt-0.5 text-[12px] leading-[1.4] text-[color:var(--ink-3)]">{meta.desc}</div>
              </div>
            </button>
          );
        })}
      </div>

      {err && <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

      {/* Two-column layout */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* LEFT */}
        <div className="flex flex-col gap-3.5">
          {/* Fiş Başlığı */}
          <FormCard title="Fiş Başlığı" subtitle="Belge serisi, mali yıl, tarih ve şube bilgileri" Icon={FileText}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Field label="Şube" required>
                <select className={inputCls} value={form.branch_id} onChange={(e) => setF('branch_id', e.target.value)}>
                  <option value="">— Seçin —</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                </select>
              </Field>
              <Field label="Seri Kodu" required>
                <select className={inputCls} value={form.series_code} onChange={(e) => setF('series_code', e.target.value)}>
                  <option value="CF">CF — Cari Fiş</option>
                  <option value="CB">CB — Cari Borç</option>
                  <option value="CA">CA — Cari Alacak</option>
                  <option value="CV">CV — Cari Virman</option>
                </select>
              </Field>
              <Field label="Mali Yıl" required>
                <select className={inputCls} value={form.fiscal_year} onChange={(e) => setF('fiscal_year', Number(e.target.value))}>
                  <option value={2026}>2026</option>
                  <option value={2025}>2025</option>
                </select>
              </Field>
              <Field label="Belge No" hint="Sistem otomatik atayacak">
                <input className={monoInputCls} disabled placeholder="(oto)" />
              </Field>
              <Field label="Fatura No" hint="İlgili fatura referansı">
                <input className={monoInputCls} value={form.invoice_no} onChange={(e) => setF('invoice_no', e.target.value)} placeholder="FAT-2451" />
              </Field>
              <Field label="Belge Tarihi" required>
                <input type="date" className={inputCls} value={form.document_date} onChange={(e) => setF('document_date', e.target.value)} />
              </Field>
              {!isVirman && (
                <Field
                  label="Vade Tarihi"
                  hint={
                    dueDateTouched
                      ? 'Manuel'
                      : partner
                        ? (() => {
                            const sales = partner.customer?.sales_term_days ?? null;
                            const purchase = partner.supplier?.purchase_term_days ?? null;
                            const days = form.voucher_type === 'PARTNER_CREDIT'
                              ? (sales ?? purchase)
                              : (purchase ?? sales);
                            return days != null
                              ? `Otomatik: belge tarihi + ${days} gün`
                              : 'Cari için vade günü tanımlı değil';
                          })()
                        : 'Cari seçilince otomatik hesap'
                  }
                >
                  <div className="flex gap-1.5">
                    <input
                      type="date"
                      className={inputCls}
                      value={form.due_date}
                      onChange={(e) => {
                        setF('due_date', e.target.value);
                        setDueDateTouched(true);
                      }}
                    />
                    {dueDateTouched && (
                      <button
                        type="button"
                        onClick={() => setDueDateTouched(false)}
                        title="Otomatik hesapla"
                        className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[10px] border border-border-soft bg-white text-[color:var(--ink-3)] transition hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:text-primary"
                      >
                        <RefreshCw size={13} />
                      </button>
                    )}
                  </div>
                </Field>
              )}
              <Field label="Belge Saati">
                <input type="time" className={inputCls} value={form.document_time} onChange={(e) => setF('document_time', e.target.value)} />
              </Field>
              <Field label="Borç / Alacak" hint="Fiş başlığı yönü">
                <select className={inputCls} value={form.dc_indicator} onChange={(e) => setF('dc_indicator', e.target.value as 'B' | 'A')}>
                  <option value="B">B — Borç</option>
                  <option value="A">A — Alacak</option>
                </select>
              </Field>
            </div>
          </FormCard>

          {/* Cari Bilgileri */}
          <FormCard title="Cari Bilgileri" subtitle={isVirman ? 'Kaynak ve hedef cari hesaplar' : 'Fişin uygulanacağı cari'} Icon={User}>
            <div className={`grid gap-3 ${isVirman ? 'grid-cols-1 lg:grid-cols-[1fr_36px_1fr]' : 'grid-cols-1'} items-end`}>
              <Field label={isVirman ? 'Kaynak Cari' : 'Cari'} required>
                <PartnerSelect
                  value={form.partner_id}
                  onChange={(id) => setF('partner_id', id)}
                  partners={partners}
                  balanceMap={balanceMap}
                />
              </Field>
              {isVirman && (
                <>
                  <div className="hidden h-[38px] place-items-center text-[color:var(--ink-4)] lg:grid"><ArrowRight size={18} /></div>
                  <Field label="Hedef Cari" required>
                    <PartnerSelect
                      value={form.counterparty_partner_id}
                      onChange={(id) => setF('counterparty_partner_id', id)}
                      partners={partners.filter((p) => p.id !== form.partner_id)}
                      balanceMap={balanceMap}
                      placeholder="Hedef cari seç…"
                    />
                  </Field>
                </>
              )}
            </div>

            {partner && (
              <div className={`mt-3 grid gap-3 ${isVirman && partner2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
                <PartnerCard p={partner} role={isVirman ? 'Kaynak' : undefined} balance={partnerBalance} />
                {isVirman && partner2 && (
                  <PartnerCard p={partner2} role="Hedef" balance={partner2Balance} />
                )}
              </div>
            )}
          </FormCard>

          {/* Tutar */}
          <FormCard title="Tutar ve Para Birimi" subtitle="Fiş başlık tutarı; satırlardan da hesaplanabilir" Icon={Coins}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Field label="Para Birimi" required>
                <select className={inputCls} value={form.currency_code} onChange={(e) => setF('currency_code', e.target.value)}>
                  {ALL_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Kur (FX Rate)"
                hint={
                  form.currency_code === 'TRY'
                    ? 'TRY için 1,0000'
                    : ratesLoading
                      ? 'Admin panelinden çekiliyor…'
                      : ratesError
                        ? ratesError
                        : ratesData?.resolved_date && ratesData.resolved_date !== form.document_date
                          ? `TCMB ${ratesData.resolved_date} (geri tarih)`
                          : ratesMap.get(form.currency_code.toUpperCase())
                            ? `Otomatik (TCMB ${ratesData?.resolved_date ?? form.document_date})`
                            : 'Manuel giriş'
                }
              >
                <input
                  type="number"
                  step="0.0001"
                  className={monoInputCls}
                  value={form.fx_rate}
                  onChange={(e) => {
                    setF('fx_rate', e.target.value);
                    setFxRateTouched(true);
                  }}
                  disabled={form.currency_code === 'TRY'}
                />
              </Field>
              <Field label="Tutar (Yerel)" required>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className={monoInputCls}
                  value={form.amount_local}
                  onChange={(e) => setF('amount_local', e.target.value)}
                  placeholder="0,00"
                  style={{ fontSize: 15, fontWeight: 600 }}
                />
              </Field>
              <Field label="TL Karşılığı" hint={form.currency_code === 'TRY' ? 'Aynı' : ''}>
                <div className="grid h-[38px] items-center rounded-[10px] bg-[color:var(--neutral-soft,#f1f5f9)] px-3 font-mono text-[13px] font-semibold tabular-nums text-[color:var(--ink)]">
                  {fmtMoney(effectiveAmount * (num(form.fx_rate) || 1), 'TRY')}
                </div>
              </Field>
            </div>
          </FormCard>

          {/* Notlar */}
          <FormCard title="Açıklama / Notlar" Icon={Pencil}>
            <Field label="Başlık Açıklaması (Header Text)" hint="Fiş listelerinde ve raporlarda görünür.">
              <textarea
                rows={2}
                className={inputCls}
                value={form.header_text}
                onChange={(e) => setF('header_text', e.target.value)}
                placeholder="Ör. Mayıs ayı faiz tahakkuku, FAT-2451 düzeltmesi…"
              />
            </Field>
          </FormCard>
        </div>

        {/* RIGHT — sticky panel */}
        <div className="flex flex-col gap-3.5 lg:sticky lg:top-[62px] lg:self-start">
          {/* Tip + tutar */}
          <div
            className="surface-panel rounded-[14px] p-[16px_18px]"
            style={{
              background: `linear-gradient(180deg, ${typeConfig.color}10, #fff)`,
              border: `1px solid ${typeConfig.color}30`,
            }}
          >
            <div className="mb-2.5 flex items-center gap-2.5">
              <div
                className="grid h-9 w-9 place-items-center rounded-[9px] text-white"
                style={{ background: typeConfig.color }}
              >
                <TypeIcon className="h-[17px] w-[17px]" />
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Fiş Tipi</div>
                <div className="text-[14px] font-semibold text-[color:var(--ink)]">{typeConfig.label}</div>
              </div>
            </div>
            <div className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Toplam Tutar</div>
            <div
              className="font-mono text-[26px] font-bold leading-tight tracking-tight tabular-nums"
              style={{ color: typeConfig.color }}
            >
              {fmtMoney(effectiveAmount, form.currency_code)}
            </div>
            {form.currency_code !== 'TRY' && (
              <div className="mt-1 text-[11px] text-[color:var(--ink-3)]">
                ≈ {fmtMoney(effectiveAmount * (num(form.fx_rate) || 1), 'TRY')}
              </div>
            )}
          </div>

          {/* Partner balance preview */}
          {partner && (
            <div className="surface-panel rounded-[14px] p-[14px_16px]">
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
                {isVirman ? 'Kaynak Cari' : 'Cari Etkisi'}
              </div>
              <div className="mb-2.5 flex items-center gap-2.5">
                <PartnerAvatar p={partner} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">{partnerLabel(partner)}</div>
                  <div className="text-[11px] text-[color:var(--ink-3)]">{partner.code}</div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="text-[color:var(--ink-3)]">Mevcut bakiye</span>
                <span className="font-mono tabular-nums" style={{ color: partnerBalance < 0 ? 'var(--error)' : 'var(--ink)' }}>
                  {fmtMoney(partnerBalance)}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[12.5px]">
                <span className="text-[color:var(--ink-3)]">
                  {form.voucher_type === 'PARTNER_DEBIT' ? '+ Borç' : form.voucher_type === 'PARTNER_CREDIT' ? '+ Alacak' : '− Aktarım'}
                </span>
                <span
                  className="font-mono tabular-nums"
                  style={{ color: form.voucher_type === 'PARTNER_DEBIT' ? 'var(--error)' : 'var(--success)' }}
                >
                  {fmtMoney(effectiveAmount)}
                </span>
              </div>
              <div className="mt-2 border-t border-dashed border-border pt-2">
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="text-[color:var(--ink-3)]">Yeni bakiye</span>
                  <span className="font-mono font-bold tabular-nums" style={{ color: newBalance1 < 0 ? 'var(--error)' : 'var(--ink)' }}>
                    {fmtMoney(newBalance1)}
                  </span>
                </div>
              </div>

              {partner2 && (
                <div className="mt-3.5 border-t border-border-soft pt-3.5">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Hedef Cari</div>
                  <div className="mb-2.5 flex items-center gap-2.5">
                    <PartnerAvatar p={partner2} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">{partnerLabel(partner2)}</div>
                      <div className="text-[11px] text-[color:var(--ink-3)]">{partner2.code}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="text-[color:var(--ink-3)]">Mevcut bakiye</span>
                    <span className="font-mono tabular-nums" style={{ color: partner2Balance < 0 ? 'var(--error)' : 'var(--ink)' }}>
                      {fmtMoney(partner2Balance)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="text-[color:var(--ink-3)]">+ Alınacak</span>
                    <span className="font-mono tabular-nums text-[color:var(--success)]">{fmtMoney(effectiveAmount)}</span>
                  </div>
                  <div className="mt-2 border-t border-dashed border-border pt-2">
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="text-[color:var(--ink-3)]">Yeni bakiye</span>
                      <span className="font-mono font-bold tabular-nums">{fmtMoney(partner2Balance + effectiveAmount)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Kontrol */}
          <div className="surface-panel rounded-[14px] p-[14px_16px]">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Kontrol Listesi</div>
            <div className="flex flex-col gap-1.5">
              <CheckItem ok={Boolean(form.branch_id)} label="Şube seçildi" />
              <CheckItem ok={Boolean(form.partner_id)} label="Cari seçildi" />
              <CheckItem ok={effectiveAmount > 0} label="Tutar girildi" />
              {isVirman && <CheckItem ok={Boolean(form.counterparty_partner_id) && form.counterparty_partner_id !== form.partner_id} label="Hedef cari farklı" />}
              <CheckItem ok={Boolean(form.document_date)} label="Belge tarihi girildi" />
            </div>
          </div>

          {/* Footer actions */}
          <div className="flex flex-col gap-1.5">
            <button
              type="submit"
              disabled={!valid || saving}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-gradient-to-r from-primary to-[#0a3f8e] px-4 text-[14px] font-semibold text-white shadow-[0_14px_30px_rgba(0,102,204,0.30)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check size={14} /> {saving ? 'Kaydediliyor…' : 'Fişi Kaydet'}
            </button>
            <div className="flex gap-1.5">
              <button type="button" disabled className="flex-1 rounded-[10px] border border-border bg-white py-2 text-[12.5px] font-medium text-[color:var(--ink-2)] disabled:opacity-60">Taslak</button>
              <Link href="/dashboard/cari/fis-kayitlari" className="flex-1 rounded-[10px] py-2 text-center text-[12.5px] font-medium text-[color:var(--ink-2)] hover:bg-slate-100">İptal</Link>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function YeniCariFisPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[color:var(--ink-3)]">Yükleniyor…</div>}>
      <YeniCariFisPageInner />
    </Suspense>
  );
}
