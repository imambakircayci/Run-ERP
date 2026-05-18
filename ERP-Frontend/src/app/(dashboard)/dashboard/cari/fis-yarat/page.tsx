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
  List,
  MinusCircle,
  Pencil,
  Plus,
  PlusCircle,
  Shuffle,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  createVoucherEntry,
  type VoucherEntryCreatePayload,
  type VoucherLineIn,
  type VoucherType,
} from '@/features/finance/services/voucherEntryApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import {
  getPartners,
  getPartnerVoucherBalanceSummary,
} from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

type CariVoucherType = Extract<VoucherType, 'PARTNER_DEBIT' | 'PARTNER_CREDIT' | 'PARTNER_VIRMAN'>;

type LineState = {
  description: string;
  vat_rate: string;
  amount_local: string;
  maturity_date: string;
};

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
  currency_code: 'TRY' | 'USD' | 'EUR' | 'GBP';
  fx_rate: string;
  amount_local: string;
  header_text: string;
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
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₺';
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
  });
  const [lines, setLines] = useState<LineState[]>([
    { description: '', vat_rate: '20', amount_local: '', maturity_date: '' },
  ]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, number>>(new Map());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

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

  const linesTotal = useMemo(() => lines.reduce((s, l) => s + num(l.amount_local), 0), [lines]);
  const linesVat = useMemo(() => lines.reduce((s, l) => s + (num(l.amount_local) * num(l.vat_rate) / 100), 0), [lines]);
  const headerAmount = num(form.amount_local);
  const effectiveAmount = headerAmount > 0 ? headerAmount : linesTotal;

  const valid = Boolean(
    form.branch_id &&
    form.partner_id &&
    effectiveAmount > 0 &&
    (!isVirman || (form.counterparty_partner_id && form.counterparty_partner_id !== form.partner_id)),
  );

  function addLine() {
    setLines((ls) => [...ls, { description: '', vat_rate: '20', amount_local: '', maturity_date: '' }]);
  }

  function updateLine(idx: number, k: keyof LineState, v: string) {
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, [k]: v } : l)));
  }

  function removeLine(idx: number) {
    if (lines.length <= 1) return;
    setLines((ls) => ls.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!valid) return;
    setSaving(true);
    setErr('');

    const linesIn: VoucherLineIn[] = lines
      .filter((l) => num(l.amount_local) > 0)
      .map((l, i) => ({
        line_no: i + 1,
        description: l.description.trim() || null,
        vat_rate: l.vat_rate || null,
        amount_local: l.amount_local,
        maturity_date: l.maturity_date || null,
      }));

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
      lines: linesIn.length > 0 ? linesIn : undefined,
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
                <select className={inputCls} value={form.currency_code} onChange={(e) => setF('currency_code', e.target.value as FormState['currency_code'])}>
                  <option value="TRY">TRY — Türk Lirası</option>
                  <option value="USD">USD — ABD Doları</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="GBP">GBP — Sterlin</option>
                </select>
              </Field>
              <Field label="Kur (FX Rate)" hint={form.currency_code === 'TRY' ? 'TRY için 1,0000' : 'Güncel kur'}>
                <input
                  type="number"
                  step="0.0001"
                  className={monoInputCls}
                  value={form.fx_rate}
                  onChange={(e) => setF('fx_rate', e.target.value)}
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

          {/* Lines */}
          <FormCard
            title="Fiş Satırları"
            subtitle="Fişi alt kalemlere bölmek için satır ekleyin (opsiyonel)"
            Icon={List}
            right={
              <button
                type="button"
                onClick={addLine}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-white px-2.5 text-[12px] font-medium text-[color:var(--ink-2)] hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:text-primary"
              >
                <Plus size={13} /> Satır Ekle
              </button>
            }
          >
            <div className="overflow-hidden rounded-[10px] border border-border-soft">
              <table className="w-full border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr>
                    {['#', 'Açıklama', 'KDV %', 'Tutar', 'Vade', ''].map((h, i) => (
                      <th
                        key={i}
                        className="border-b border-border-soft px-2.5 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]"
                        style={{
                          background: 'rgba(248,251,255,0.7)',
                          textAlign: i >= 2 && i <= 4 ? 'right' : 'left',
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => (
                    <tr key={idx} style={{ background: idx % 2 === 1 ? 'rgba(248,251,255,0.4)' : '#fff' }}>
                      <td className="border-b border-border-soft px-2 py-1.5 align-middle">
                        <span className="font-mono text-[12px] text-[color:var(--ink-3)]">{idx + 1}</span>
                      </td>
                      <td className="border-b border-border-soft px-2 py-1.5 align-middle">
                        <input
                          className={`${inputCls} h-8 text-[12.5px]`}
                          value={l.description}
                          onChange={(e) => updateLine(idx, 'description', e.target.value)}
                          placeholder="Satır açıklaması"
                        />
                      </td>
                      <td className="w-[90px] border-b border-border-soft px-2 py-1.5 align-middle">
                        <select
                          className={`${inputCls} h-8 text-[12.5px]`}
                          value={l.vat_rate}
                          onChange={(e) => updateLine(idx, 'vat_rate', e.target.value)}
                        >
                          <option value="0">%0</option>
                          <option value="1">%1</option>
                          <option value="10">%10</option>
                          <option value="20">%20</option>
                        </select>
                      </td>
                      <td className="w-[140px] border-b border-border-soft px-2 py-1.5 align-middle">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className={`${monoInputCls} h-8 text-right text-[12.5px]`}
                          value={l.amount_local}
                          onChange={(e) => updateLine(idx, 'amount_local', e.target.value)}
                          placeholder="0,00"
                        />
                      </td>
                      <td className="w-[140px] border-b border-border-soft px-2 py-1.5 align-middle">
                        <input
                          type="date"
                          className={`${inputCls} h-8 text-[12.5px]`}
                          value={l.maturity_date}
                          onChange={(e) => updateLine(idx, 'maturity_date', e.target.value)}
                        />
                      </td>
                      <td className="w-[36px] border-b border-border-soft px-2 py-1.5 align-middle">
                        <button
                          type="button"
                          onClick={() => removeLine(idx)}
                          disabled={lines.length <= 1}
                          title="Sil"
                          className="grid h-8 w-8 place-items-center rounded-[7px] border border-border-soft bg-white text-[color:var(--ink-3)] hover:text-[color:var(--error)] disabled:opacity-40"
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr style={{ background: 'rgba(232,244,255,0.4)', borderTop: '2px solid var(--border)' }}>
                    <td colSpan={3} className="border-b border-border-soft px-2 py-2 text-right text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[color:var(--ink-3)]">
                      Satır Toplamı
                    </td>
                    <td className="border-b border-border-soft px-2 py-2 text-right font-mono text-[13.5px] font-bold tabular-nums">
                      {fmtMoney(linesTotal, form.currency_code)}
                    </td>
                    <td className="border-b border-border-soft px-2 py-2 text-right font-mono text-[11px] tabular-nums text-[color:var(--ink-3)]">
                      KDV: {fmtMoney(linesVat, form.currency_code)}
                    </td>
                    <td className="border-b border-border-soft" />
                  </tr>
                </tbody>
              </table>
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
