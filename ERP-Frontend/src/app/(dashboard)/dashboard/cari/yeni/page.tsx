'use client';

/**
 * Yeni Cari — full form (Müşteri / Tedarikçi / Personel).
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (screens-cari-new.jsx).
 *
 * Backend: createPartner() — HTML mock'taki flat alanlar PartnerCreatePayload
 * (nested customer/supplier/addresses/contacts) yapısına map'leniyor.
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Briefcase,
  Check,
  Coins,
  FileText,
  Flag,
  Phone,
  Truck,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  createPartner,
  getNextPartnerCode,
} from '@/features/partners/services/partnerApi';
import type { PartnerCreatePayload } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { COUNTRIES, citiesOf, cityLabel } from '@/utils/countriesCities';
import { TR_STANDARD_BANKS } from '@/features/finance/data/trStandardBanks';

/** Cari banka alanı için öneri listesi — TR banka adları (alfabetik, tekilleştirilmiş). */
const TR_BANK_NAMES: string[] = Array.from(
  new Set(TR_STANDARD_BANKS.map((b) => b.bankdesc).filter(Boolean)),
).sort((a, b) => a.localeCompare(b, 'tr'));

/* ------------------------------------------------------------------ */
/* Form types                                                         */
/* ------------------------------------------------------------------ */

type CariType = 'musteri' | 'tedarikci' | 'personel';

type AccountGroup = 'YIGI' | 'YIGD' | 'YDGI' | 'YDGD' | 'ISTR' | 'ARZI' | 'DIGR' | 'PERS';

const ACCOUNT_GROUP_OPTIONS: { code: AccountGroup; label: string; prefix: string }[] = [
  { code: 'YIGI', label: 'Yurtiçi Grup İçi',   prefix: '1' },
  { code: 'YIGD', label: 'Yurtiçi Grup Dışı',  prefix: '2' },
  { code: 'YDGI', label: 'Yurtdışı Grup İçi',  prefix: '3' },
  { code: 'YDGD', label: 'Yurtdışı Grup Dışı', prefix: '4' },
  { code: 'ISTR', label: 'İştirak',            prefix: '5' },
  { code: 'ARZI', label: 'Arzi',               prefix: '6' },
  { code: 'DIGR', label: 'Diğer',              prefix: '7' },
  { code: 'PERS', label: 'Personel',           prefix: '8' },
];

type FormState = {
  /** Çoklu rol: müşteri + tedarikçi (firma) birlikte olabilir; personel şahıs olduğundan tek başına. */
  roles: { musteri: boolean; tedarikci: boolean; personel: boolean };
  // Identification
  title: string;
  code: string;
  /** Hesap (muhattap) grubu — cari kod aralığını belirler. */
  accountGroup: AccountGroup;
  tax: string;
  taxOffice: string;
  segment: 'A' | 'B' | 'C';
  isActive: boolean;
  eInvoice: boolean;
  // Personel
  firstName: string;
  lastName: string;
  tc: string;
  dob: string;
  gender: 'E' | 'K';
  marital: 'bekar' | 'evli' | 'bosanmis' | 'dul';
  dept: string;
  position: string;
  workType: 'tam' | 'yari' | 'sozlesme' | 'staj';
  startDate: string;
  branch: string;
  // Contact
  phone: string;
  phone2: string;
  email: string;
  website: string;
  contactPerson: string;
  contactRole: string;
  contactPhone: string;
  contactEmail: string;
  // Address
  country: string;
  city: string;
  district: string;
  postalCode: string;
  address: string;
  // Financial
  iban: string;
  bankAccount: string;
  paymentTerm: string;
  purchaseTerm: string;
  discountRate: string;
  limit: string;
  currency: 'TRY' | 'USD' | 'EUR' | 'GBP';
  openingBalance: string;
  openingType: 'B' | 'A';
  notes: string;
};

const INITIAL_FORM: FormState = {
  roles: { musteri: true, tedarikci: false, personel: false },
  title: '',
  code: '',
  accountGroup: 'YIGD',
  tax: '',
  taxOffice: '',
  segment: 'B',
  isActive: true,
  eInvoice: false,
  firstName: '', lastName: '', tc: '', dob: '', gender: 'E', marital: 'bekar',
  dept: 'MUH', position: '', workType: 'tam', startDate: new Date().toISOString().slice(0, 10),
  branch: 'Bakırköy',
  phone: '', phone2: '', email: '', website: '',
  contactPerson: '', contactRole: '', contactPhone: '', contactEmail: '',
  country: 'TR', city: 'İstanbul', district: '', postalCode: '', address: '',
  iban: '', bankAccount: '', paymentTerm: '30', purchaseTerm: '30', discountRate: '0', limit: '',
  currency: 'TRY', openingBalance: '0', openingType: 'B', notes: '',
};

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const TYPE_META: Record<CariType, { label: string; color: string; bg: string; icon: typeof Users; desc: string }> = {
  musteri:   { label: 'Müşteri',   color: 'var(--primary)', bg: '#dbeafe', icon: Users, desc: 'Satış faturası kestiğiniz, tahsilat aldığınız cariler. Kredi limiti ve risk skoru tutulur.' },
  tedarikci: { label: 'Tedarikçi', color: 'var(--warning)', bg: '#fef3c7', icon: Truck, desc: 'Alış faturası geldiği, ödeme yaptığınız cariler. Vade ve iskonto koşulları tanımlanabilir.' },
  personel:  { label: 'Personel',  color: 'var(--success)', bg: '#dcfce7', icon: User,  desc: 'Çalışan kartı; bordro, avans ödemesi ve masraf yansıtmaları bu cariye bağlanır.' },
};

const DEPARTMENTS = [
  { code: 'MUH', name: 'Muhasebe & Finans' },
  { code: 'SAT', name: 'Satış' },
  { code: 'PRO', name: 'Üretim' },
  { code: 'DEP', name: 'Depo & Lojistik' },
  { code: 'BIL', name: 'Bilgi İşlem' },
  { code: 'YON', name: 'Yönetim' },
  { code: 'INS', name: 'İnsan Kaynakları' },
];

/** Ülke ve şehir listeleri /utils/countriesCities.ts'ten gelir (plaka kodlu şehir dahil). */

function fmtMoney(value: number, currency = 'TRY'): string {
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₺';
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}${sym}${n}`;
}

function partnerInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Form primitives                                                    */
/* ------------------------------------------------------------------ */

const inputCls = 'block w-full rounded-[10px] border border-border bg-[#f8fafc] px-3 py-2 text-[13px] text-[color:var(--ink)] outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 disabled:opacity-60';
const inputErrCls = 'block w-full rounded-[10px] border border-[color:var(--error)] bg-red-50 px-3 py-2 text-[13px] text-[color:var(--ink)] outline-none transition focus:border-[color:var(--error)] focus:bg-white focus:ring-2 focus:ring-red-200 disabled:opacity-60';
const monoInputCls = `${inputCls} font-mono tabular-nums`;
const monoInputErrCls = `${inputErrCls} font-mono tabular-nums`;

function Field({ label, required, hint, error, children, span }: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
  span?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5" style={{ gridColumn: span }}>
      <span className="flex items-center gap-1 text-[11.5px] font-semibold text-[color:var(--ink-2)]">
        {label}{required && <span className="text-[color:var(--error)]">*</span>}
      </span>
      {children}
      {error ? (
        <span className="text-[11px] font-medium text-[color:var(--error)]">{error}</span>
      ) : hint ? (
        <span className="text-[11px] text-[color:var(--ink-3)]">{hint}</span>
      ) : null}
    </label>
  );
}

function FormCard({ title, subtitle, Icon, right, children }: {
  title: string;
  subtitle?: string;
  Icon: typeof Users;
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

function RowKV({ label, value, mono, bold, danger }: { label: string; value: React.ReactNode; mono?: boolean; bold?: boolean; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[12.5px]">
      <span className="text-[color:var(--ink-3)]">{label}</span>
      <span
        className={mono ? 'font-mono tabular-nums' : ''}
        style={{ color: danger ? 'var(--error)' : 'var(--ink)', fontWeight: bold ? 700 : 500 }}
      >
        {value}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export default function YeniCariPage() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [suggestedCode, setSuggestedCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  /** Hangi alanlara kullanıcı dokundu (focus → blur sonrası true). Hatalar sadece
   *  dokunulmuş alanlar için gösterilir; form ilk açıldığında her şey kırmızı olmaz. */
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const setF = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
  }, []);
  const markTouched = useCallback((k: string) => {
    setTouched((t) => (t[k] ? t : { ...t, [k]: true }));
  }, []);

  const isPersonel = form.roles.personel;
  const isCustomer = form.roles.musteri;
  const isSupplier = form.roles.tedarikci;
  const hasAnyRole = isCustomer || isSupplier || isPersonel;

  /** Rol seçimi: personel şahıs olduğundan müşteri/tedarikçi ile birlikte seçilemez;
   *  müşteri + tedarikçi (firma) birlikte seçilebilir. */
  const toggleRole = useCallback((r: CariType) => {
    setForm((f) => {
      if (r === 'personel') {
        return { ...f, roles: { musteri: false, tedarikci: false, personel: !f.roles.personel } };
      }
      return { ...f, roles: { ...f.roles, personel: false, [r]: !f.roles[r] } };
    });
  }, []);

  /** Personel seçilince varsayılan hesap grubu PERS'e, çıkılınca YIGD'ye döner. */
  useEffect(() => {
    setForm((f) => {
      if (f.roles.personel && f.accountGroup !== 'PERS') return { ...f, accountGroup: 'PERS' };
      if (!f.roles.personel && f.accountGroup === 'PERS') return { ...f, accountGroup: 'YIGD' };
      return f;
    });
  }, [form.roles.personel]);

  /** Hesap grubuna göre backend'den bir sonraki cari kodu çek (alanı otomatik doldur). */
  useEffect(() => {
    let cancelled = false;
    setForm((f) => (f.code === '' ? f : { ...f, code: '' }));
    setSuggestedCode('');
    getNextPartnerCode(form.accountGroup)
      .then((r) => {
        if (cancelled) return;
        const next = r.next_partner_code || '';
        setSuggestedCode(next);
        setForm((f) => (f.code === next ? f : { ...f, code: next }));
      })
      .catch(() => { if (!cancelled) setSuggestedCode(''); });
    return () => { cancelled = true; };
  }, [form.accountGroup]);

  /** Personel için ad+soyad birleşik title (effect değil, derived). */
  const derivedTitle = isPersonel
    ? `${form.firstName} ${form.lastName}`.trim()
    : form.title;

  /** Alan bazlı validasyon — hata mesajı veya null. */
  const fieldErrors = useMemo<Record<string, string | null>>(() => {
    const e: Record<string, string | null> = {};
    if (isPersonel) {
      e.firstName = form.firstName.trim() ? null : 'Ad zorunlu';
      e.lastName  = form.lastName.trim()  ? null : 'Soyad zorunlu';
      e.tc        = form.tc.length === 11 ? null : 'TC Kimlik 11 hane olmalı';
      e.position  = form.position.trim()  ? null : 'Pozisyon / unvan zorunlu';
    } else {
      e.title = form.title.trim()                      ? null : 'Cari unvanı zorunlu';
      const taxLen = form.tax.trim().length;
      e.tax   = taxLen === 10 || taxLen === 11         ? null : 'Vergi No / TCKN 10 veya 11 hane olmalı';
      /** TCKN (11 hane) ile vergi dairesi birlikte gönderilemez (şahıs şirketi). */
      if (taxLen === 11 && form.taxOffice.trim()) {
        e.taxOffice = 'TCKN (11 hane) ile vergi dairesi birlikte gönderilemez. Şahıs şirketi için vergi dairesini boş bırakın.';
      } else {
        e.taxOffice = null;
      }
    }
    /** E-posta girilmişse format doğrula (zorunlu değil). */
    if (form.email.trim()) {
      e.email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())
        ? null
        : 'Geçerli bir e-posta girin';
    } else {
      e.email = null;
    }
    e.roles = hasAnyRole ? null : 'En az bir rol seçilmelidir (müşteri, tedarikçi veya personel).';
    return e;
  }, [form, isPersonel, hasAnyRole]);

  /** Bir alanın hata mesajı: sadece touched veya submit denemesi sonrasında görünür. */
  const showError = useCallback(
    (k: string): string | null => {
      const msg = fieldErrors[k];
      if (!msg) return null;
      if (touched[k] || submitAttempted) return msg;
      return null;
    },
    [fieldErrors, touched, submitAttempted],
  );

  const valid = Object.values(fieldErrors).every((v) => !v);

  /** Kozmetik (banner/önizleme rengi-ikonu) için baskın tip. */
  const primaryType: CariType = isPersonel ? 'personel' : isSupplier && !isCustomer ? 'tedarikci' : 'musteri';
  const typeConfig = TYPE_META[primaryType];
  const TypeIcon = typeConfig.icon;

  async function handleSubmit(e?: FormEvent) {
    if (e) e.preventDefault();
    setSubmitAttempted(true);
    if (!valid) return;
    setSaving(true);
    setErr('');

    const code = form.code.trim() || suggestedCode || '';
    /** Backend PartnerCreatePayload'a flat → nested map */
    const payload: PartnerCreatePayload = {
      code,
      partner_type: isPersonel ? 'PERSON' : 'ORGANIZATION',
      country: form.country,
      legal_name: isPersonel ? null : derivedTitle.trim() || null,
      first_name: isPersonel ? form.firstName.trim() : null,
      last_name: isPersonel ? form.lastName.trim() : null,
      tax_id: isPersonel ? form.tc : form.tax.trim() || null,
      tax_office: isPersonel ? null : form.taxOffice.trim() || null,
      phone1: form.phone.trim() || null,
      phone2: form.phone2.trim() || null,
      email1: form.email.trim() || null,
      website: form.website.trim() || null,
      note: form.notes.trim() || null,
      credit_limit: form.limit ? Number(form.limit) : null,
      credit_limit_currency: form.currency,
      addresses: form.address.trim() ? [{
        label: 'Merkez',
        type: 'HQ',
        country: form.country,
        city: form.city,
        district: form.district.trim() || form.city,
        postal_code: form.postalCode.trim() || null,
        line1: form.address.trim(),
      }] : [],
      contacts: form.contactPerson.trim() ? [{
        full_name: form.contactPerson.trim(),
        position: form.contactRole.trim() || null,
        phone: form.contactPhone.trim() || null,
        email: form.contactEmail.trim() || null,
        is_default: true,
      }] : [],
      roles: {
        is_customer: isCustomer,
        is_supplier: isSupplier,
        is_personnel: isPersonel,
      },
      customer: isCustomer ? {
        sales_term_days: form.paymentTerm ? Number(form.paymentTerm) : null,
        default_discount_rate: form.discountRate ? Number(form.discountRate) : null,
        credit_limit: form.limit ? Number(form.limit) : null,
        e_invoice_status: form.eInvoice ? 'YES' : 'NO',
      } : null,
      supplier: isSupplier ? {
        purchase_term_days: form.purchaseTerm ? Number(form.purchaseTerm) : null,
        bank_accounts: form.iban.trim() ? [{
          iban: form.iban.trim().toUpperCase(),
          account_name: form.bankAccount.trim() || null,
          currency: form.currency,
          is_default: true,
        }] : undefined,
      } : null,
      all_branches: true,
    };

    try {
      const created = await createPartner(payload);
      router.push(`/dashboard/cari/goruntule/${created.id}`);
    } catch (error) {
      setErr(getAxiosErrorMessage(error, 'Cari oluşturulamadı.'));
      setSaving(false);
    }
  }

  const openingNum = Number(form.openingBalance) || 0;
  const previewTitle = derivedTitle.trim() || (isPersonel ? 'Ad Soyad' : 'Cari unvanı');

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/cari"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Cari listesine dön
      </Link>

      {/* Banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi · Yeni Kart</div>
            <h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight text-white">
              {isPersonel ? 'Yeni personel kartı oluştur' : 'Yeni cari hesap oluştur'}
            </h1>
            <p className="mt-2 max-w-2xl text-[13px] leading-[1.55] text-white/80">
              {isPersonel
                ? 'Personeli sistemde cari hesap olarak kaydedin. Maaş ödemesi, avans ve masraf yansıtmaları bu cari üzerinden yürütülür.'
                : 'Müşteri veya tedarikçi kartı oluşturun. Vergi numarası ve unvan zorunludur; iletişim, adres ve finansal bilgiler sonradan da güncellenebilir.'}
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
              <Check size={14} /> {isPersonel ? 'Personel Oluştur' : 'Cari Kartı Oluştur'}
            </button>
          </div>
        </div>
      </div>

      {/* Type selector — müşteri + tedarikçi birlikte seçilebilir (firma); personel şahıs olduğundan tek başına. */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {(['musteri', 'tedarikci', 'personel'] as const).map((t) => {
          const meta = TYPE_META[t];
          const Ico = meta.icon;
          const active = form.roles[t];
          return (
            <button
              key={t}
              type="button"
              onClick={() => toggleRole(t)}
              aria-pressed={active}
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
                  background: active ? meta.color : 'var(--neutral-soft, #f1f5f9)',
                  color: active ? '#fff' : 'var(--ink-2)',
                  boxShadow: active ? `0 6px 14px ${meta.color}40` : undefined,
                }}
              >
                <Ico className="h-[18px] w-[18px]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold text-[color:var(--ink)]">{meta.label}</div>
                <div className="mt-0.5 text-[11.5px] leading-[1.4] text-[color:var(--ink-3)]">{meta.desc}</div>
              </div>
              <span
                className="grid h-5 w-5 shrink-0 place-items-center rounded-md border transition"
                style={{
                  borderColor: active ? meta.color : 'var(--border)',
                  background: active ? meta.color : 'transparent',
                  color: '#fff',
                }}
              >
                {active && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>

      <p className="-mt-1 text-[11.5px] text-[color:var(--ink-3)]">
        Bir firma hem <strong>müşteri</strong> hem <strong>tedarikçi</strong> olabilir; ikisini birlikte seçebilirsiniz.
        <strong> Personel</strong> bir şahıs olduğundan diğerleriyle birlikte seçilemez.
      </p>

      {showError('roles') && (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{fieldErrors.roles}</div>
      )}

      {err && <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

      {/* Two-column layout */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* TR banka adı öneri listesi — banka alanları list="tr-bank-names" ile bağlanır. */}
        <datalist id="tr-bank-names">
          {TR_BANK_NAMES.map((name) => <option key={name} value={name} />)}
        </datalist>
        {/* LEFT */}
        <div className="flex flex-col gap-3.5">
          {/* Genel Bilgiler */}
          <FormCard title="Genel Bilgiler" subtitle={isPersonel ? 'Personel kimlik alanları' : 'Cari kartının kimlik alanları'} Icon={FileText}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {isPersonel ? (
                <>
                  <Field label="Ad" required error={showError('firstName')}>
                    <input
                      className={showError('firstName') ? inputErrCls : inputCls}
                      value={form.firstName}
                      onChange={(e) => setF('firstName', e.target.value)}
                      onBlur={() => markTouched('firstName')}
                      placeholder="Ad"
                    />
                  </Field>
                  <Field label="Soyad" required error={showError('lastName')}>
                    <input
                      className={showError('lastName') ? inputErrCls : inputCls}
                      value={form.lastName}
                      onChange={(e) => setF('lastName', e.target.value)}
                      onBlur={() => markTouched('lastName')}
                      placeholder="Soyad"
                    />
                  </Field>
                  <Field label="Sicil No" hint={form.code ? 'Otomatik — hesap grubuna göre türetildi' : 'Hesap grubu seçilince otomatik dolar'}>
                    <input
                      className={`${monoInputCls} cursor-not-allowed bg-slate-100`}
                      value={form.code}
                      readOnly
                      disabled
                      placeholder={suggestedCode || '8000000001'}
                    />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Cari Unvanı" required span="1 / -1" error={showError('title')}>
                    <input
                      className={showError('title') ? inputErrCls : inputCls}
                      value={form.title}
                      onChange={(e) => setF('title', e.target.value)}
                      onBlur={() => markTouched('title')}
                      placeholder="Ör. Yıldız Tekstil A.Ş."
                    />
                  </Field>
                  <Field label="Cari Kodu" hint={form.code ? 'Otomatik — hesap grubuna göre türetildi' : 'Hesap grubu seçilince otomatik dolar'}>
                    <input
                      className={`${monoInputCls} cursor-not-allowed bg-slate-100`}
                      value={form.code}
                      readOnly
                      disabled
                      placeholder={suggestedCode || '2000000001'}
                    />
                  </Field>
                </>
              )}
              {!isPersonel && (
                <Field label="Segment">
                  <select className={inputCls} value={form.segment} onChange={(e) => setF('segment', e.target.value as 'A' | 'B' | 'C')}>
                    <option value="A">A — Stratejik / Yüksek hacim</option>
                    <option value="B">B — Düzenli iş ortağı</option>
                    <option value="C">C — Düşük frekans</option>
                  </select>
                </Field>
              )}
              <Field
                label="Hesap Grubu"
                required
                hint={(() => {
                  const opt = ACCOUNT_GROUP_OPTIONS.find((o) => o.code === form.accountGroup);
                  return opt ? `Kod aralığı: ${opt.prefix}XXXXXXXXX` : undefined;
                })()}
              >
                <select
                  className={inputCls}
                  value={form.accountGroup}
                  onChange={(e) => setF('accountGroup', e.target.value as AccountGroup)}
                >
                  {ACCOUNT_GROUP_OPTIONS.map((o) => (
                    <option key={o.code} value={o.code}>{o.code} — {o.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Durum">
                <select className={inputCls} value={form.isActive ? '1' : '0'} onChange={(e) => setF('isActive', e.target.value === '1')}>
                  <option value="1">Aktif</option>
                  <option value="0">Pasif</option>
                </select>
              </Field>
              <Field
                label={isPersonel ? 'TC Kimlik No' : 'Vergi No / TCKN'}
                required
                error={showError(isPersonel ? 'tc' : 'tax')}
              >
                <input
                  className={showError(isPersonel ? 'tc' : 'tax') ? monoInputErrCls : monoInputCls}
                  value={isPersonel ? form.tc : form.tax}
                  onChange={(e) => {
                    const v = isPersonel ? e.target.value.replace(/\D/g, '').slice(0, 11) : e.target.value;
                    setF(isPersonel ? 'tc' : 'tax', v);
                  }}
                  onBlur={() => markTouched(isPersonel ? 'tc' : 'tax')}
                  placeholder={isPersonel ? '11 hane' : '10 / 11 hane'}
                />
              </Field>
              {!isPersonel && (
                <>
                  <Field label="Vergi Dairesi" error={showError('taxOffice')}>
                    <input
                      className={showError('taxOffice') ? inputErrCls : inputCls}
                      value={form.taxOffice}
                      onChange={(e) => setF('taxOffice', e.target.value)}
                      onBlur={() => markTouched('taxOffice')}
                      placeholder="Ör. Bakırköy"
                    />
                  </Field>
                  <Field label="E-Fatura Mükellefi">
                    <label className="flex h-[38px] items-center gap-2 rounded-[10px] border border-border bg-[#f8fafc] px-3 cursor-pointer">
                      <input type="checkbox" checked={form.eInvoice} onChange={(e) => setF('eInvoice', e.target.checked)} className="h-4 w-4 accent-primary" />
                      <span className="text-[13px] text-[color:var(--ink-2)]">{form.eInvoice ? 'Evet, e-fatura kullanır' : 'E-arşiv / kağıt'}</span>
                    </label>
                  </Field>
                </>
              )}
            </div>
          </FormCard>

          {/* Personel Bilgileri */}
          {isPersonel && (
            <FormCard title="Personel Bilgileri" subtitle="Departman, pozisyon, çalışma tipi ve özlük detayları" Icon={Briefcase}>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Field label="Doğum Tarihi">
                  <input type="date" className={inputCls} value={form.dob} onChange={(e) => setF('dob', e.target.value)} />
                </Field>
                <Field label="Cinsiyet">
                  <select className={inputCls} value={form.gender} onChange={(e) => setF('gender', e.target.value as 'E' | 'K')}>
                    <option value="E">Erkek</option><option value="K">Kadın</option>
                  </select>
                </Field>
                <Field label="Medeni Hal">
                  <select className={inputCls} value={form.marital} onChange={(e) => setF('marital', e.target.value as FormState['marital'])}>
                    <option value="bekar">Bekar</option><option value="evli">Evli</option>
                    <option value="bosanmis">Boşanmış</option><option value="dul">Dul</option>
                  </select>
                </Field>
                <Field label="Çalışma Tipi">
                  <select className={inputCls} value={form.workType} onChange={(e) => setF('workType', e.target.value as FormState['workType'])}>
                    <option value="tam">Tam Zamanlı</option>
                    <option value="yari">Yarı Zamanlı</option>
                    <option value="sozlesme">Sözleşmeli</option>
                    <option value="staj">Stajyer</option>
                  </select>
                </Field>
                <Field label="Departman" required>
                  <select className={inputCls} value={form.dept} onChange={(e) => setF('dept', e.target.value)}>
                    {DEPARTMENTS.map((d) => <option key={d.code} value={d.code}>{d.code} — {d.name}</option>)}
                  </select>
                </Field>
                <Field label="Pozisyon / Unvan" required span="2 / span 2" error={showError('position')}>
                  <input
                    className={showError('position') ? inputErrCls : inputCls}
                    value={form.position}
                    onChange={(e) => setF('position', e.target.value)}
                    onBlur={() => markTouched('position')}
                    placeholder="Ör. Satış Temsilcisi"
                  />
                </Field>
                <Field label="Şube / Lokasyon">
                  <select className={inputCls} value={form.branch} onChange={(e) => setF('branch', e.target.value)}>
                    {['Bakırköy', 'Bursa', 'İzmir', 'Ankara', 'Gebze', 'Antalya'].map((b) => <option key={b}>{b}</option>)}
                  </select>
                </Field>
                <Field label="İşe Başlama" required>
                  <input type="date" className={inputCls} value={form.startDate} onChange={(e) => setF('startDate', e.target.value)} />
                </Field>
              </div>
              <p className="mt-3 rounded-[10px] bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900 ring-1 ring-amber-200">
                <strong>Not:</strong> Personel detay alanları (departman, pozisyon, özlük) backend&apos;e henüz tek alan olarak kaydedilmiyor;
                rol bayrağı (is_personnel) ile kayıt yapılır.
              </p>
            </FormCard>
          )}

          {/* İletişim */}
          <FormCard title="İletişim Bilgileri" subtitle={isPersonel ? 'Telefon ve e-posta' : 'Telefon, e-posta ve birincil temas kişisi'} Icon={Phone}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={isPersonel ? 'Cep Telefonu' : 'Telefon'}>
                <input className={inputCls} value={form.phone} onChange={(e) => setF('phone', e.target.value)} placeholder="+90 ___ ___ __ __" />
              </Field>
              <Field label={isPersonel ? 'Ev Telefonu' : 'Faks / 2. Telefon'}>
                <input className={inputCls} value={form.phone2} onChange={(e) => setF('phone2', e.target.value)} placeholder="+90 ___ ___ __ __" />
              </Field>
              <Field label={isPersonel ? 'Kişisel E-posta' : 'Web Sitesi'}>
                <input className={inputCls} value={form.website} onChange={(e) => setF('website', e.target.value)} placeholder={isPersonel ? 'ad@gmail.com' : 'www.firma.com'} />
              </Field>
              <Field label={isPersonel ? 'İş E-postası' : 'E-posta'} span="1 / -1" error={showError('email')}>
                <input
                  type="email"
                  className={showError('email') ? inputErrCls : inputCls}
                  value={form.email}
                  onChange={(e) => setF('email', e.target.value)}
                  onBlur={() => markTouched('email')}
                  placeholder={isPersonel ? 'ad.soyad@firma.com' : 'muhasebe@firma.com'}
                />
              </Field>
            </div>

            {!isPersonel && (
              <div className="mt-3.5 border-t border-border-soft pt-3.5">
                <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">Birincil Temas Kişisi</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Ad Soyad">
                    <input className={inputCls} value={form.contactPerson} onChange={(e) => setF('contactPerson', e.target.value)} placeholder="Ahmet Yılmaz" />
                  </Field>
                  <Field label="Görev / Unvan">
                    <input className={inputCls} value={form.contactRole} onChange={(e) => setF('contactRole', e.target.value)} placeholder="Mali İşler Müdürü" />
                  </Field>
                  <Field label="Cep Telefonu">
                    <input className={inputCls} value={form.contactPhone} onChange={(e) => setF('contactPhone', e.target.value)} placeholder="+90 ___ ___ __ __" />
                  </Field>
                  <Field label="E-posta">
                    <input type="email" className={inputCls} value={form.contactEmail} onChange={(e) => setF('contactEmail', e.target.value)} placeholder="ahmet@firma.com" />
                  </Field>
                </div>
              </div>
            )}
          </FormCard>

          {/* Adres */}
          <FormCard title="Adres Bilgileri" subtitle="Fatura kesilirken kullanılan resmî adres" Icon={Flag}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Field label="Ülke">
                <select
                  className={inputCls}
                  value={form.country}
                  onChange={(e) => {
                    const next = e.target.value;
                    const list = citiesOf(next);
                    setForm((f) => ({
                      ...f,
                      country: next,
                      // Yeni ülkede mevcut şehir yoksa ilk şehre düş; liste boşsa boş bırak
                      city: list.includes(f.city) ? f.city : list[0] ?? '',
                    }));
                  }}
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Şehir"
                hint={
                  citiesOf(form.country).length === 0
                    ? `${form.country} için şehir listesi yok — elle yazabilirsiniz`
                    : undefined
                }
              >
                {citiesOf(form.country).length > 0 ? (
                  <select className={inputCls} value={form.city} onChange={(e) => setF('city', e.target.value)}>
                    {citiesOf(form.country).map((c) => <option key={c} value={c}>{cityLabel(form.country, c)}</option>)}
                  </select>
                ) : (
                  <input
                    className={inputCls}
                    value={form.city}
                    onChange={(e) => setF('city', e.target.value)}
                    placeholder="Şehir adı"
                  />
                )}
              </Field>
              <Field label="İlçe">
                <input className={inputCls} value={form.district} onChange={(e) => setF('district', e.target.value)} placeholder="Ör. Bakırköy" />
              </Field>
              <Field label="Posta Kodu">
                <input className={monoInputCls} value={form.postalCode} onChange={(e) => setF('postalCode', e.target.value)} placeholder="34000" />
              </Field>
              <Field label="Açık Adres" span="1 / -1">
                <textarea rows={2} className={inputCls} value={form.address} onChange={(e) => setF('address', e.target.value)} placeholder="Mahalle, cadde, no, kat / daire" />
              </Field>
            </div>
          </FormCard>

          {/* Finansal */}
          <FormCard
            title={isPersonel ? 'Bordro ve Banka Bilgileri' : 'Finansal Koşullar'}
            subtitle={isPersonel ? 'Ödeme yöntemi, banka ve IBAN' : 'Vade, iskonto, kredi limiti ve açılış bakiyesi'}
            Icon={Coins}
          >
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Field label="Para Birimi">
                <select className={inputCls} value={form.currency} onChange={(e) => setF('currency', e.target.value as FormState['currency'])}>
                  <option value="TRY">TRY</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                </select>
              </Field>
              {isCustomer && (
                <>
                  <Field label="Satış Vadesi (gün)" hint="Müşteri standart ödeme vadesi">
                    <input type="number" min="0" className={monoInputCls} value={form.paymentTerm} onChange={(e) => setF('paymentTerm', e.target.value)} />
                  </Field>
                  <Field label="İskonto Oranı (%)" hint="Otomatik uygulanır">
                    <input type="number" min="0" step="0.01" className={monoInputCls} value={form.discountRate} onChange={(e) => setF('discountRate', e.target.value)} />
                  </Field>
                  <Field label="Kredi Limiti">
                    <input type="number" min="0" step="0.01" className={monoInputCls} value={form.limit} onChange={(e) => setF('limit', e.target.value)} placeholder="0,00" />
                  </Field>
                </>
              )}
              {isSupplier && (
                <>
                  <Field label="Alış Vadesi (gün)" hint="Tedarikçi standart ödeme vadesi">
                    <input type="number" min="0" className={monoInputCls} value={form.purchaseTerm} onChange={(e) => setF('purchaseTerm', e.target.value)} />
                  </Field>
                  <Field label="Tedarikçi IBAN" span={isCustomer ? '1 / span 2' : '1 / span 3'}>
                    <input className={monoInputCls} value={form.iban} onChange={(e) => setF('iban', e.target.value.toUpperCase())} placeholder="TR00 0000 0000 0000 0000 0000 00" />
                  </Field>
                  <Field label="Banka Hesap Adı" hint="Banka adı yazınca öneri listesi açılır">
                    <input className={inputCls} list="tr-bank-names" value={form.bankAccount} onChange={(e) => setF('bankAccount', e.target.value)} placeholder="Garanti — İşletme" />
                  </Field>
                </>
              )}
              {isPersonel && (
                <>
                  <Field label="Avans Limiti" hint="Aylık avans tavanı">
                    <input type="number" min="0" step="0.01" className={monoInputCls} value={form.limit} onChange={(e) => setF('limit', e.target.value)} placeholder="0,00" />
                  </Field>
                  <Field label="IBAN" span="1 / span 3">
                    <input className={monoInputCls} value={form.iban} onChange={(e) => setF('iban', e.target.value.toUpperCase())} placeholder="TR00 0000 0000 0000 0000 0000 00" />
                  </Field>
                  <Field label="Banka Adı" hint="Banka adı yazınca öneri listesi açılır">
                    <input className={inputCls} list="tr-bank-names" value={form.bankAccount} onChange={(e) => setF('bankAccount', e.target.value)} placeholder="Akbank — Mecidiyeköy" />
                  </Field>
                </>
              )}
              <Field label={isPersonel ? 'Açılış Avansı' : 'Açılış Bakiyesi'} span="1 / span 2">
                <input type="number" min="0" step="0.01" className={monoInputCls} value={form.openingBalance} onChange={(e) => setF('openingBalance', e.target.value)} placeholder="0,00" />
              </Field>
              <Field label="Açılış Yönü">
                <select className={inputCls} value={form.openingType} onChange={(e) => setF('openingType', e.target.value as 'B' | 'A')}>
                  <option value="B">Borç</option>
                  <option value="A">Alacak</option>
                </select>
              </Field>
            </div>
            {!isPersonel && Number(form.openingBalance) > 0 && (
              <p className="mt-3 rounded-[10px] bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900 ring-1 ring-amber-200">
                <strong>Not:</strong> Açılış bakiyesi backend&apos;e şu an gönderilmiyor; kayıt sonrası cari fiş ekranından
                manuel olarak girilmeli.
              </p>
            )}
          </FormCard>

          {/* Notlar */}
          <FormCard title="Notlar / İç İletişim" Icon={FileText}>
            <Field label="Notlar" hint="Sadece şirket içinde görünür">
              <textarea rows={3} className={inputCls} value={form.notes} onChange={(e) => setF('notes', e.target.value)} placeholder="Müşteriye özel anlaşmalar, taahhütler, dikkat edilmesi gerekenler…" />
            </Field>
          </FormCard>
        </div>

        {/* RIGHT — sticky preview */}
        <div className="flex flex-col gap-3.5 lg:sticky lg:top-[62px] lg:self-start">
          {/* Card preview */}
          <div
            className="surface-panel rounded-[14px] p-[16px_18px]"
            style={{
              background: `linear-gradient(180deg, ${typeConfig.color}10, #fff)`,
              border: `1px solid ${typeConfig.color}30`,
            }}
          >
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Kart Önizleme</div>
            <div className="flex items-center gap-3 rounded-[10px] border border-border-soft bg-white/75 p-[10px_12px]">
              <div
                className="grid h-[42px] w-[42px] place-items-center rounded-[10px] text-[14px] font-bold"
                style={{ background: typeConfig.bg, color: typeConfig.color }}
              >
                {partnerInitials(previewTitle)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold" style={{ color: form.title ? 'var(--ink)' : 'var(--ink-4)' }}>
                  {previewTitle}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[11px] text-[color:var(--ink-3)]">{form.code || suggestedCode || '—'}</span>
                  <span className="text-[color:var(--ink-4)]">·</span>
                  {(['musteri', 'tedarikci', 'personel'] as const).filter((t) => form.roles[t]).map((t) => {
                    const m = TYPE_META[t];
                    const Ico = m.icon;
                    return (
                      <span
                        key={t}
                        className="rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold"
                        style={{ background: m.bg, color: m.color }}
                      >
                        <Ico className="mr-1 inline h-2.5 w-2.5" />
                        {m.label}
                      </span>
                    );
                  })}
                  {!form.isActive && (
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600">Pasif</span>
                  )}
                </div>
                {isPersonel && form.position && (
                  <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{form.position}</div>
                )}
              </div>
            </div>
          </div>

          {/* Quick facts */}
          <div className="surface-panel rounded-[14px] p-[14px_16px]">
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Özet</div>
            <div className="flex flex-col gap-2">
              {isPersonel ? (
                <>
                  <RowKV label="TC No" mono value={form.tc || '—'} />
                  <RowKV label="Departman" value={(DEPARTMENTS.find((d) => d.code === form.dept) || {}).name || '—'} />
                  <RowKV label="Şube" value={form.branch} />
                  <RowKV label="Çalışma" value={{ tam: 'Tam Zamanlı', yari: 'Yarı Zamanlı', staj: 'Stajyer', sozlesme: 'Sözleşmeli' }[form.workType]} />
                  <RowKV label="Telefon" value={form.phone || '—'} />
                </>
              ) : (
                <>
                  <RowKV label="VKN" mono value={form.tax || '—'} />
                  <RowKV label="Şehir / İlçe" value={form.district ? `${form.city} / ${form.district}` : form.city} />
                  <RowKV label="Telefon" value={form.phone || '—'} />
                  <RowKV
                    label="Segment"
                    value={
                      <span
                        className="inline-grid h-[22px] w-[22px] place-items-center rounded-md text-[11px] font-bold"
                        style={{
                          background: form.segment === 'A' ? '#dcfce7' : form.segment === 'B' ? '#fef3c7' : 'var(--neutral-soft,#f1f5f9)',
                          color: form.segment === 'A' ? '#15803d' : form.segment === 'B' ? '#a16207' : '#475569',
                        }}
                      >
                        {form.segment}
                      </span>
                    }
                  />
                  {isCustomer && <RowKV label="Satış vadesi" mono value={`${form.paymentTerm} gün`} />}
                  {isSupplier && <RowKV label="Alış vadesi" mono value={`${form.purchaseTerm} gün`} />}
                  {isCustomer && form.limit && Number(form.limit) > 0 && (
                    <RowKV label="Kredi limiti" mono value={fmtMoney(Number(form.limit), form.currency)} />
                  )}
                </>
              )}
              <div className="mt-1 border-t border-dashed border-border pt-2">
                <RowKV
                  label={isPersonel ? 'Açılış avansı' : 'Açılış bakiyesi'}
                  mono
                  bold
                  danger={form.openingType === 'A'}
                  value={`${form.openingType === 'A' ? '−' : ''}${fmtMoney(openingNum, form.currency)}`}
                />
              </div>
            </div>
          </div>

          {/* Kontrol Listesi */}
          <div className="surface-panel rounded-[14px] p-[14px_16px]">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">Kontrol Listesi</div>
            <div className="flex flex-col gap-1.5">
              {isPersonel ? (
                <>
                  <CheckItem ok={Boolean(form.firstName && form.lastName)} label="Ad ve soyad girildi" />
                  <CheckItem ok={form.tc.length >= 11} label="TC kimlik no 11 hane" />
                  <CheckItem ok={Boolean(form.position)} label="Pozisyon girildi" />
                  <CheckItem ok={Boolean(form.startDate)} label="İşe başlama tarihi girildi" />
                </>
              ) : (
                <>
                  <CheckItem ok={Boolean(form.title)} label="Cari unvanı girildi" />
                  <CheckItem ok={Boolean(form.tax) && form.tax.length >= 10} label="Vergi no en az 10 hane" />
                  <CheckItem ok={Boolean(form.city)} label="Şehir seçildi" />
                  <CheckItem ok={Boolean(form.phone) || Boolean(form.email)} label="Telefon veya e-posta var" />
                </>
              )}
            </div>
          </div>

          {/* Footer actions */}
          <div className="flex flex-col gap-1.5">
            <button
              type="submit"
              disabled={!valid || saving}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-gradient-to-r from-primary to-[#0a3f8e] px-4 text-[14px] font-semibold text-white shadow-[0_14px_30px_rgba(0,102,204,0.30)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check size={14} /> {saving ? 'Kaydediliyor…' : isPersonel ? 'Personel Kartı Oluştur' : 'Cari Kartı Oluştur'}
            </button>
            <div className="flex gap-1.5">
              <button type="button" disabled className="flex-1 rounded-[10px] border border-border bg-white py-2 text-[12.5px] font-medium text-[color:var(--ink-2)] disabled:opacity-60">Taslak</button>
              <Link href="/dashboard/cari" className="flex-1 rounded-[10px] py-2 text-center text-[12.5px] font-medium text-[color:var(--ink-2)] hover:bg-slate-100">İptal</Link>
            </div>
            <div className="rounded-[10px] bg-[color:var(--primary-soft)] px-3 py-2.5 text-[11.5px] text-[color:var(--primary-strong)] ring-1 ring-primary/15">
              <Check className="-mt-0.5 mr-1.5 inline h-3 w-3" />
              {isPersonel
                ? 'Kart oluşturulduktan sonra maaş ödemesi, avans ve masraf yansıtmaları bu personele bağlanır.'
                : 'Kart oluşturulduktan sonra Tahsilat / Ödeme / Çek / Fatura işlemlerini bu cariye bağlayabilirsiniz.'}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
