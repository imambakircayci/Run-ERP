'use client';

/**
 * PartnerEditorForm — Cari kartı oluşturma/düzenleme paylaşılabilir form.
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (screens-cari-new.jsx).
 * Yeni Cari (create) ve Cari Düzenleme (edit) sayfaları aynı form'u kullanır.
 *
 * Backend:
 *   - create → createPartner(payload)
 *   - edit   → replacePartner(id, payload)
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowLeftRight,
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
  getPartners,
  patchPartner,
  replacePartner,
} from '@/features/partners/services/partnerApi';
import type { PartnerCreatePayload, PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { CurrencySelect } from '@/components/ui/CurrencySelect';
import { COUNTRIES, citiesOf } from '@/utils/countriesCities';
import { setFlash } from '@/utils/flashMessage';
import {
  digitsOnly,
  formatIban,
  formatPhoneTr,
  normalizeIban,
  validateEmail,
  validateIban,
  validatePhoneTr,
  validatePostalCode,
  validateTaxId,
  validateWebsite,
  titlesAreSimilar,
} from '@/utils/partnerValidation';

export type PartnerEditorMode = 'create' | 'edit';

export type PartnerEditorFormProps = {
  mode: PartnerEditorMode;
  /** Edit modunda zorunlu: mevcut cari verisi formu doldurmak için. */
  initialPartner?: PartnerResponse | null;
  /** Create modunda başlangıç değerleri (ör. gelen e-faturadan tedarikçi ön-dolgusu). */
  initialCreateForm?: PartnerCreatePrefill;
  /** Verildiğinde, create başarıyla bitince router.push yerine bu çağrılır (id ile). */
  onCreated?: (partnerId: string) => void;
  /**
   * VKN/TCKN checksum hatasını bloklamak yerine uyarıya indirir (uzunluk hatası
   * yine bloklar). Gelen e-fatura tedarikçisinde kullanılır: GİB göndericiyi zaten
   * doğrulamıştır, test/istisnai VKN'ler checksum tutmasa da kayıt engellenmemeli.
   */
  relaxTaxChecksum?: boolean;
};

/* ------------------------------------------------------------------ */
/* Form types                                                         */
/* ------------------------------------------------------------------ */

/** `karma` = hem müşteri hem tedarikçi (is_customer + is_supplier birlikte). */
type CariType = 'musteri' | 'tedarikci' | 'karma' | 'personel';

/**
 * Muhattap (hesap) gruplaması — backend `PARTNER_CODE_GROUP_OPTIONS` ile birebir.
 * Cari kodunun ilk hanesini ve `getNextPartnerCode` önerisini belirler.
 * DİKKAT: backend bu 8 kod dışında bir değer gelirse 400 döner.
 */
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

const ACCOUNT_GROUP_CODES = ACCOUNT_GROUP_OPTIONS.map((o) => o.code);

/**
 * Mevcut bir cari kodundan hesap grubunu türetir (kodun ilk hanesi = grup prefix'i).
 * Düzenleme modunda `group_code` boş gelen eski kayıtlar için kullanılır.
 */
function accountGroupFromCode(code: string | null | undefined, isPersonnel: boolean): AccountGroup {
  const first = (code ?? '').trim().charAt(0);
  const hit = ACCOUNT_GROUP_OPTIONS.find((o) => o.prefix === first);
  if (hit) return hit.code;
  return isPersonnel ? 'PERS' : 'YIGD';
}

type FormState = {
  type: CariType;
  // Identification
  title: string;
  code: string;
  /** Muhattap grubu — cari kod aralığını belirler, `group_code` olarak kaydedilir. */
  accountGroup: AccountGroup;
  tax: string;
  taxOffice: string;
  mersis: string;
  tradeRegistry: string;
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
  /** Satış vadesi (customer.sales_term_days). "Karma" caride alış vadesinden ayrı tutulur. */
  paymentTerm: string;
  /** Alış vadesi (supplier.purchase_term_days). "Karma" caride paymentTerm ile karıştırılmamalı — T-serisi bug: tek alan iki role birden yazılıyordu. */
  purchaseTerm: string;
  discountRate: string;
  limit: string;
  /** ISO 4217 — utils/currencies.ts içindeki listenin tüm code'larından biri. */
  currency: string;
  openingBalance: string;
  openingType: 'B' | 'A';
  notes: string;
};

const INITIAL_FORM: FormState = {
  type: 'musteri',
  title: '',
  code: '',
  accountGroup: 'YIGD',
  tax: '',
  taxOffice: '',
  mersis: '',
  tradeRegistry: '',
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

/** Create modunda dışarıdan verilebilecek ön-dolgu (ör. gelen e-fatura tedarikçisi). */
export type PartnerCreatePrefill = Partial<FormState>;

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const TYPE_META: Record<CariType, { label: string; color: string; bg: string; icon: typeof Users; desc: string }> = {
  musteri:   { label: 'Müşteri',   color: 'var(--primary)', bg: '#dbeafe', icon: Users, desc: 'Satış faturası kestiğiniz, tahsilat aldığınız cariler. Kredi limiti ve risk skoru tutulur.' },
  tedarikci: { label: 'Tedarikçi', color: 'var(--warning)', bg: '#fef3c7', icon: Truck, desc: 'Alış faturası geldiği, ödeme yaptığınız cariler. Vade ve iskonto koşulları tanımlanabilir.' },
  karma:     { label: 'Karma',     color: '#4338ca',        bg: '#e0e7ff', icon: ArrowLeftRight, desc: 'Hem satış hem alış yaptığınız cariler. Müşteri ve tedarikçi koşulları birlikte tanımlanır.' },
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

/** Ülkeler ve şehir listeleri /utils/countriesCities.ts'ten gelir (üstte import edildi). */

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
const monoInputCls = `${inputCls} font-mono tabular-nums`;
/** Doğrulama hatası olan input — kırmızı çerçeve. */
const errInputCls = 'block w-full rounded-[10px] border bg-red-50/40 px-3 py-2 text-[13px] text-[color:var(--ink)] outline-none transition focus:ring-2 disabled:opacity-60 border-[color:var(--error)] focus:border-[color:var(--error)] focus:ring-red-200';
const errMonoInputCls = `${errInputCls} font-mono tabular-nums`;

/** Hataya göre input class'ı seçer. */
function cls(hasError: boolean, mono = false): string {
  if (hasError) return mono ? errMonoInputCls : errInputCls;
  return mono ? monoInputCls : inputCls;
}

function Field({ label, required, hint, error, children, span }: {
  label: string;
  required?: boolean;
  hint?: string;
  /** Doluysa hint yerine kırmızı hata metni gösterilir. */
  error?: string;
  children: React.ReactNode;
  span?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5" style={{ gridColumn: span }}>
      <span className="flex items-center gap-1 text-[11.5px] font-semibold text-[color:var(--ink-2)]">
        {label}{required && <span className="text-[color:var(--error)]">*</span>}
      </span>
      {children}
      {error
        ? <span className="text-[11px] font-medium text-[color:var(--error)]">{error}</span>
        : hint && <span className="text-[11px] text-[color:var(--ink-3)]">{hint}</span>}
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

/**
 * Kayıtlı telefonu maskeli gösterime çevirir. 10-11 haneli TR numaraları
 * biçimlendirilir; yurt dışı / serbest formatlı değerler olduğu gibi bırakılır.
 */
function displayPhone(raw: string | null | undefined): string {
  const v = (raw ?? '').trim();
  if (!v) return '';
  const d = digitsOnly(v);
  if (d.length === 10 || d.length === 11 || (d.length === 12 && d.startsWith('90'))) {
    return formatPhoneTr(v);
  }
  return v;
}

/** Mevcut partner verisinden form state üretir (edit modu için). */
function partnerToFormState(p: PartnerResponse): FormState {
  const isPerson = p.partner_type === 'PERSON';
  const role: CariType = p.roles.is_personnel
    ? 'personel'
    : p.roles.is_customer && p.roles.is_supplier
      ? 'karma'
      : p.roles.is_supplier
        ? 'tedarikci'
        : 'musteri';
  const addr = p.addresses?.[0];
  const contact = p.contacts?.[0];
  const bank = p.supplier?.bank_accounts?.[0];
  // "Karma" caride satış ve alış vadesi bağımsız alanlardır — tek bir `term` içine
  // birleştirip her ikisine de yazmak, birinin diğerini ezmesine yol açıyordu.
  const salesTerm = p.customer?.sales_term_days ?? 30;
  const purchaseTerm = p.supplier?.purchase_term_days ?? 30;
  return {
    type: role,
    title: p.legal_name ?? '',
    code: p.code ?? '',
    accountGroup: ACCOUNT_GROUP_CODES.includes((p.group_code ?? '') as AccountGroup)
      ? (p.group_code as AccountGroup)
      : accountGroupFromCode(p.code, role === 'personel'),
    tax: !isPerson ? (p.tax_id ?? '') : '',
    taxOffice: p.tax_office ?? '',
    mersis: p.mersis_no ?? '',
    tradeRegistry: p.trade_registry_no ?? '',
    segment: 'B',
    isActive: p.status !== 'PASSIVE',
    eInvoice: p.customer?.e_invoice_status === 'YES',
    firstName: p.first_name ?? '',
    lastName: p.last_name ?? '',
    tc: isPerson ? (p.tax_id ?? '') : '',
    dob: '',
    gender: 'E',
    marital: 'bekar',
    dept: 'MUH',
    position: '',
    workType: 'tam',
    startDate: new Date().toISOString().slice(0, 10),
    branch: 'Bakırköy',
    phone: displayPhone(p.phone1),
    phone2: displayPhone(p.phone2),
    email: p.email1 ?? '',
    website: p.website ?? '',
    contactPerson: contact?.full_name ?? '',
    contactRole: contact?.position ?? '',
    contactPhone: displayPhone(contact?.phone),
    contactEmail: contact?.email ?? '',
    country: p.country ?? 'TR',
    city: addr?.city ?? 'İstanbul',
    district: addr?.district ?? '',
    postalCode: addr?.postal_code ?? '',
    address: addr?.line1 ?? '',
    iban: bank?.iban ? formatIban(bank.iban) : '',
    bankAccount: bank?.account_name ?? '',
    paymentTerm: String(salesTerm),
    purchaseTerm: String(purchaseTerm),
    discountRate: String(p.customer?.default_discount_rate ?? 0),
    limit: p.credit_limit ? String(p.credit_limit) : '',
    currency: p.credit_limit_currency || 'TRY',
    openingBalance: '0',
    openingType: 'B',
    notes: p.note ?? '',
  };
}

export default function PartnerEditorForm({ mode, initialPartner, initialCreateForm, onCreated, relaxTaxChecksum = false }: PartnerEditorFormProps) {
  const router = useRouter();
  const isEdit = mode === 'edit';
  const initialFormState = useMemo<FormState>(
    () =>
      isEdit && initialPartner
        ? partnerToFormState(initialPartner)
        : { ...INITIAL_FORM, ...(initialCreateForm ?? {}) },
    [isEdit, initialPartner, initialCreateForm],
  );
  const [form, setForm] = useState<FormState>(initialFormState);
  const [suggestedCode, setSuggestedCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  /** Kullanıcının dokunduğu alanlar — hata sadece dokunulduktan sonra gösterilir. */
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  /** Kaydet'e basıldıysa tüm hatalar gösterilir (dokunulmamış olsa bile). */
  const [submitAttempted, setSubmitAttempted] = useState(false);
  /**
   * Hata bandı sayfanın en üstünde, Kaydet butonları en altında. Uzun formda
   * kullanıcı butona basıp hiçbir şey olmamış gibi görüyordu (test raporu T1-1);
   * hata oluştuğunda bandı görünür alana kaydırıyoruz.
   */
  const errRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!err) return;
    errRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [err]);

  const setF = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setTouched((t) => (t[k as string] ? t : { ...t, [k as string]: true }));
  }, []);

  /**
   * Tip değişimi. Varsayılan hesap grubu da birlikte güncellenir
   * (personel → PERS, diğer → YIGD).
   *
   * Bu bilinçli olarak bir effect *değil*: tip yalnızca kullanıcı tıklamasıyla
   * değiştiği için türetme doğrudan olay içinde yapılır. Effect'e alındığında
   * her tip değişiminde fazladan bir render turu doğuyordu.
   */
  const setType = useCallback((t: CariType) => {
    setForm((f) => {
      const next: FormState = { ...f, type: t };
      if (!isEdit) {
        if (t === 'personel' && f.accountGroup !== 'PERS') next.accountGroup = 'PERS';
        if (t !== 'personel' && f.accountGroup === 'PERS') next.accountGroup = 'YIGD';
        // Grup değiştiyse önerilen kod da geçersizleşir; yenisi effect'te gelir.
        if (next.accountGroup !== f.accountGroup) next.code = '';
      }
      return next;
    });
    setTouched((tt) => (tt.type ? tt : { ...tt, type: true }));
  }, [isEdit]);

  /**
   * Sonraki cari kodu önerisi (sadece create modunda).
   * Grup kodu backend'in `PARTNER_CODE_GROUP_OPTIONS` listesinden gelmeli;
   * aksi halde endpoint 400 döner ve öneri hiç görünmez.
   */
  useEffect(() => {
    // Edit modunda kod değiştirilemez; öneri hiç istenmez.
    if (isEdit) return;
    let cancelled = false;
    getNextPartnerCode(form.accountGroup)
      .then((r) => {
        if (cancelled) return;
        const next = r.next_partner_code || '';
        setSuggestedCode(next);
        // Kodu alana da yaz — kullanıcı kaydetmeden önce hangi kodun verileceğini görsün.
        setForm((f) => (f.code === next ? f : { ...f, code: next }));
      })
      .catch(() => { if (!cancelled) setSuggestedCode(''); });
    return () => { cancelled = true; };
  }, [form.accountGroup, isEdit]);

  /** Personel için ad+soyad birleşik title (effect değil, derived). */
  const derivedTitle = form.type === 'personel'
    ? `${form.firstName} ${form.lastName}`.trim()
    : form.title;

  const isPersonel = form.type === 'personel';
  /** "Karma" caride satış ve alış vadesi ayrı alanlarda tutulur (aşağıdaki UI ve handleSubmit ortak kullanır). */
  const isCustomer = form.type === 'musteri' || form.type === 'karma';
  const isSupplier = form.type === 'tedarikci' || form.type === 'karma';

  /**
   * Mükerrer kayıt uyarısı (test raporu T1-17).
   *
   * Backend yalnızca VKN/TCKN çakışmasını 409 ile engelliyor; aynı firmanın
   * "Personel 1" / "personel1 personel 1" gibi farklı yazımlarla iki kez
   * açılmasını hiçbir şey engellemiyordu. Kaydetmeyi *bloklamadan*, kullanıcı
   * yazarken uyarı gösteriyoruz.
   */
  const [allPartners, setAllPartners] = useState<PartnerResponse[]>([]);

  useEffect(() => {
    let cancelled = false;
    getPartners()
      .then((rows) => { if (!cancelled) setAllPartners(rows); })
      .catch(() => { /* uyarı kritik değil, sessizce geç */ });
    return () => { cancelled = true; };
  }, []);

  const duplicateMatches = useMemo(() => {
    const title = derivedTitle.trim();
    const tax = digitsOnly(isPersonel ? form.tc : form.tax);
    if (!title && !tax) return [];
    return allPartners
      .filter((p) => p.id !== initialPartner?.id)
      .map((p) => {
        const pTitle = (p.legal_name ?? `${p.first_name ?? ''} ${p.last_name ?? ''}`).trim();
        const sameTax = Boolean(tax) && tax.length >= 10 && digitsOnly(p.tax_id ?? '') === tax;
        const sameTitle = Boolean(title) && titlesAreSimilar(title, pTitle);
        if (!sameTax && !sameTitle) return null;
        return { partner: p, title: pTitle, reason: sameTax ? ('tax' as const) : ('title' as const) };
      })
      .filter((m): m is { partner: PartnerResponse; title: string; reason: 'tax' | 'title' } => m !== null)
      .slice(0, 4);
  }, [allPartners, derivedTitle, form.tax, form.tc, isPersonel, initialPartner?.id]);

  /**
   * Alan bazlı doğrulama. Kurallar backend ile aynı (utils/partnerValidation.ts).
   * Boş string = hata yok. Zorunlu alanların "boş" hatası ayrıca üretilir ki
   * kullanıcı neden kaydedemediğini görsün (eskiden sadece buton disable oluyordu).
   */
  const errors = useMemo<Record<string, string>>(() => {
    const e: Record<string, string> = {};

    /**
     * Cari kodu: backend `_AUTO_CODE_RE` = 10 alfanümerik, son karakter rakam.
     * Kod backend'de otomatik üretilmez — boş gönderilirse 400 döner, bu yüzden
     * öneri gelmediyse kullanıcı uyarılmalı (eskiden sessizce boş gidiyordu).
     */
    if (!isEdit) {
      const codeVal = (form.code.trim() || suggestedCode).toUpperCase();
      if (!codeVal) {
        e.code = 'Cari kodu alınamadı. Hesap grubunu değiştirip tekrar deneyin.';
      } else if (!/^[A-Z0-9]{10}$/.test(codeVal) || /[A-Z]$/.test(codeVal)) {
        e.code = 'Cari kodu 10 karakter olmalı, harf/rakam içermeli ve rakamla bitmelidir.';
      }
    }

    // Gelen e-faturada checksum hatasını yok say (uzunluk hatası yine bloklar).
    const applyChecksumRelax = (t: string): string =>
      relaxTaxChecksum && t.includes('doğrulama basamağı') ? '' : t;

    if (isPersonel) {
      if (!form.firstName.trim()) e.firstName = 'Ad zorunludur.';
      if (!form.lastName.trim()) e.lastName = 'Soyad zorunludur.';
      if (!form.position.trim()) e.position = 'Pozisyon zorunludur.';
      if (!form.tc.trim()) e.tc = 'TC kimlik no zorunludur.';
      else {
        const t = applyChecksumRelax(validateTaxId(form.tc, true));
        if (t) e.tc = t;
      }
    } else {
      if (!form.title.trim()) e.title = 'Cari unvanı zorunludur.';
      if (!form.tax.trim()) e.tax = 'Vergi no / TCKN zorunludur.';
      else {
        const t = applyChecksumRelax(validateTaxId(form.tax));
        if (t) e.tax = t;
      }
    }

    const emailErr = validateEmail(form.email);
    if (emailErr) e.email = emailErr;
    const contactEmailErr = validateEmail(form.contactEmail);
    if (contactEmailErr) e.contactEmail = contactEmailErr;

    const phoneErr = validatePhoneTr(form.phone);
    if (phoneErr) e.phone = phoneErr;
    const phone2Err = validatePhoneTr(form.phone2);
    if (phone2Err) e.phone2 = phone2Err;
    const contactPhoneErr = validatePhoneTr(form.contactPhone);
    if (contactPhoneErr) e.contactPhone = contactPhoneErr;

    // Personel modunda "Web Sitesi" alanı kişisel e-posta olarak kullanılıyor.
    const websiteErr = isPersonel ? validateEmail(form.website) : validateWebsite(form.website);
    if (websiteErr) e.website = websiteErr;

    const postalErr = validatePostalCode(form.postalCode, form.country);
    if (postalErr) e.postalCode = postalErr;

    const ibanErr = validateIban(form.iban);
    if (ibanErr) e.iban = ibanErr;

    if (form.mersis.trim() && !/^\d{16}$/.test(digitsOnly(form.mersis))) {
      e.mersis = 'MERSİS numarası 16 haneli olmalıdır.';
    }

    return e;
  }, [
    isEdit, suggestedCode, form.code,
    isPersonel, form.firstName, form.lastName, form.position, form.tc, form.title, form.tax,
    form.email, form.contactEmail, form.phone, form.phone2, form.contactPhone, form.website,
    form.postalCode, form.country, form.iban, form.mersis, relaxTaxChecksum,
  ]);

  const valid = Object.keys(errors).length === 0;

  /** Alanın hatası gösterilsin mi? (dokunuldu ya da kaydet denendi) */
  const showErr = useCallback(
    (key: keyof FormState) => (submitAttempted || touched[key as string] ? errors[key as string] ?? '' : ''),
    [errors, submitAttempted, touched],
  );

  const typeConfig = TYPE_META[form.type];
  const TypeIcon = typeConfig.icon;

  async function handleSubmit(e?: FormEvent) {
    if (e) e.preventDefault();
    setSubmitAttempted(true);
    if (!valid) {
      setErr('Formda eksik veya hatalı alanlar var. Kırmızı ile işaretlenen alanları düzeltin.');
      return;
    }
    setSaving(true);
    setErr('');

    const code = form.code.trim() || suggestedCode || '';
    /** Telefon/IBAN maskesiz (yalın) biçimde kaydedilir. */
    const phone1 = digitsOnly(form.phone) || null;
    const phone2 = digitsOnly(form.phone2) || null;
    const contactPhone = digitsOnly(form.contactPhone) || null;
    const iban = normalizeIban(form.iban) || null;
    /** Backend PartnerCreatePayload'a flat → nested map */
    const payload: PartnerCreatePayload = {
      code,
      partner_type: isPersonel ? 'PERSON' : 'ORGANIZATION',
      country: form.country,
      legal_name: isPersonel ? null : derivedTitle.trim() || null,
      first_name: isPersonel ? form.firstName.trim() : null,
      last_name: isPersonel ? form.lastName.trim() : null,
      tax_id: isPersonel ? digitsOnly(form.tc) : digitsOnly(form.tax) || null,
      tax_office: isPersonel ? null : form.taxOffice.trim() || null,
      mersis_no: isPersonel ? null : digitsOnly(form.mersis) || null,
      trade_registry_no: isPersonel ? null : form.tradeRegistry.trim() || null,
      group_code: form.accountGroup,
      phone1,
      phone2,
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
        phone: contactPhone,
        email: form.contactEmail.trim() || null,
        is_default: true,
      }] : [],
      roles: {
        is_customer: isCustomer,
        is_supplier: isSupplier,
        is_personnel: form.type === 'personel',
      },
      customer: isCustomer ? {
        sales_term_days: form.paymentTerm ? Number(form.paymentTerm) : null,
        default_discount_rate: form.discountRate ? Number(form.discountRate) : null,
        credit_limit: form.limit ? Number(form.limit) : null,
        e_invoice_status: form.eInvoice ? 'YES' : 'NO',
      } : null,
      supplier: isSupplier ? {
        purchase_term_days: form.purchaseTerm ? Number(form.purchaseTerm) : null,
        bank_accounts: iban ? [{
          iban,
          account_name: form.bankAccount.trim() || null,
          currency: form.currency,
          is_default: true,
        }] : undefined,
      } : null,
      all_branches: true,
    };

    /**
     * Durum (Aktif/Pasif) create/replace gövdesinde taşınmıyor (bkz. PartnerCreatePayload);
     * PATCH ile ayrıca gönderilir. Aksi halde kullanıcının seçimi sessizce yutuluyordu.
     */
    const desiredStatus = form.isActive ? 'ACTIVE' : 'PASSIVE';

    try {
      if (isEdit && initialPartner) {
        await replacePartner(initialPartner.id, payload);
        if (initialPartner.status !== desiredStatus) {
          await patchPartner(initialPartner.id, { status: desiredStatus });
        }
        setFlash('Cari kartı güncellendi.');
        router.push(`/dashboard/cari/goruntule/${initialPartner.id}`);
      } else {
        const created = await createPartner(payload);
        if (created.status !== desiredStatus) {
          await patchPartner(created.id, { status: desiredStatus });
        }
        setFlash(`${isPersonel ? 'Personel' : 'Cari'} kartı oluşturuldu: ${created.code}`);
        if (onCreated) {
          onCreated(created.id);
          return;
        }
        router.push(`/dashboard/cari/goruntule/${created.id}`);
      }
    } catch (error) {
      setErr(getAxiosErrorMessage(error, isEdit ? 'Cari güncellenemedi.' : 'Cari oluşturulamadı.'));
      setSaving(false);
    }
  }

  const openingNum = Number(form.openingBalance) || 0;
  const previewTitle = derivedTitle.trim() || (isPersonel ? 'Ad Soyad' : 'Cari unvanı');

  /**
   * Kontrol listesi türetmeleri.
   * - `contactOk`: iletişim bilgisinin sadece *dolu* olması yetmez, geçerli de olmalı.
   *   (Eskiden `Boolean(form.phone) || Boolean(form.email)` idi; "abc" yazınca da tik atıyordu.)
   *   Firma bloğu (İletişim Bilgileri) ile Birincil Temas Kişisi bloğu ayrı
   *   alanlar; eskiden kontrol yalnızca firma alanlarına bakıyordu, temas
   *   kişisine telefon+e-posta girilse bile madde kırmızı kalıyordu (T1-7).
   *   Artık ulaşılabilir *herhangi* bir geçerli kanal yeterli.
   * - `addressOk`: şehir formda varsayılan olarak dolu geldiği için tek başına
   *   her zaman ✓ görünüyordu — açık adres de arandı.
   */
  const contactOk =
    (Boolean(form.phone.trim()) && !errors.phone) ||
    (Boolean(form.email.trim()) && !errors.email) ||
    (Boolean(form.phone2.trim()) && !errors.phone2) ||
    (Boolean(form.contactPhone.trim()) && !errors.contactPhone) ||
    (Boolean(form.contactEmail.trim()) && !errors.contactEmail);
  const addressOk = Boolean(form.city.trim()) && Boolean(form.address.trim());

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href={isEdit && initialPartner ? `/dashboard/cari/goruntule/${initialPartner.id}` : '/dashboard/cari'}
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> {isEdit ? 'Cari detayına dön' : 'Cari listesine dön'}
      </Link>

      {/* Banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Cari Yönetimi · {isEdit ? 'Kart Düzenle' : 'Yeni Kart'}
            </div>
            <h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight text-white">
              {isEdit
                ? isPersonel ? 'Personel kartını düzenle' : 'Cari kartını düzenle'
                : isPersonel ? 'Yeni personel kartı oluştur' : 'Yeni cari hesap oluştur'}
            </h1>
            <p className="mt-2 max-w-2xl text-[13px] leading-[1.55] text-white/80">
              {isEdit
                ? 'Mevcut cari bilgilerini güncelleyin. Kod alanı değiştirilemez; diğer tüm alanlar düzenlenebilir.'
                : isPersonel
                  ? 'Personeli sistemde cari hesap olarak kaydedin. Maaş ödemesi, avans ve masraf yansıtmaları bu cari üzerinden yürütülür.'
                  : 'Müşteri veya tedarikçi kartı oluşturun. Vergi numarası ve unvan zorunludur; iletişim, adres ve finansal bilgiler sonradan da güncellenebilir.'}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {!isEdit ? (
              <button
                type="button"
                disabled
                title="Taslak özelliği yakında"
                className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur disabled:opacity-50"
              >
                <FileText size={14} /> Taslak Kaydet
              </button>
            ) : null}
            <button
              type="button"
              /* Buton kilitli değil: tıklayınca eksik alanlar kırmızıyla işaretlenir.
                 (Eskiden sessizce disabled kalıyordu, kullanıcı nedenini göremiyordu.) */
              disabled={saving}
              onClick={() => handleSubmit()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] transition hover:-translate-y-px hover:shadow-[0_12px_28px_rgba(0,0,0,0.20)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check size={14} />
              {isEdit
                ? 'Değişiklikleri Kaydet'
                : isPersonel ? 'Personel Oluştur' : 'Cari Kartı Oluştur'}
            </button>
          </div>
        </div>
      </div>

      {/* Type selector */}
      <div className="grid gap-2.5 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        {(['musteri', 'tedarikci', 'karma', 'personel'] as const).map((t) => {
          const meta = TYPE_META[t];
          const Ico = meta.icon;
          const active = form.type === t;
          /**
           * Düzenlemede ticari roller (müşteri ↔ tedarikçi ↔ karma) değiştirilebilir —
           * "müşterim aynı zamanda tedarikçim oldu" yaygın bir durum. Yalnızca
           * personel ⇄ ticari geçişi kilitli: partner_type (PERSON/ORGANIZATION) ve
           * vergi no anlamı değişeceği için ayrı bir kart açılmalı.
           */
          const locked = isEdit && (t === 'personel' || form.type === 'personel') && !active;
          return (
            <button
              key={t}
              type="button"
              disabled={locked}
              onClick={() => setType(t)}
              title={locked ? 'Personel ⇄ ticari cari dönüşümü için yeni kart oluşturun.' : undefined}
              className="surface-panel flex items-center gap-3 rounded-[14px] px-4 py-3.5 text-left transition disabled:cursor-not-allowed"
              style={{
                border: '1px solid',
                borderColor: active ? meta.color : 'var(--border-soft)',
                background: active ? `linear-gradient(180deg, ${meta.color}10, #fff)` : undefined,
                boxShadow: active ? `0 0 0 3px ${meta.color}1a` : undefined,
                opacity: locked ? 0.4 : 1,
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
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[color:var(--ink)]">{meta.label}</div>
                <div className="mt-0.5 text-[11.5px] leading-[1.4] text-[color:var(--ink-3)]">{meta.desc}</div>
              </div>
            </button>
          );
        })}
      </div>

      {err && (
        <div
          ref={errRef}
          role="alert"
          aria-live="assertive"
          className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200"
        >
          {err}
        </div>
      )}

      {/* Mükerrer kayıt uyarısı — bilgilendirici, kaydetmeyi engellemez (T1-17). */}
      {duplicateMatches.length > 0 && (
        <div className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
          <div className="font-semibold">Benzer cari kaydı bulundu</div>
          <ul className="mt-1 space-y-0.5">
            {duplicateMatches.map((m) => (
              <li key={m.partner.id}>
                <Link
                  href={`/dashboard/cari/goruntule/${m.partner.id}`}
                  className="underline underline-offset-2 hover:text-amber-950"
                >
                  {m.partner.code} — {m.title || 'İsimsiz'}
                </Link>
                <span className="ml-1.5 opacity-80">
                  {m.reason === 'tax' ? '(aynı VKN/TCKN)' : '(benzer unvan)'}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-1 opacity-80">
            Aynı cariyi ikinci kez açmadığınızdan emin olun. Farklı bir kayıtsa devam edebilirsiniz.
          </div>
        </div>
      )}

      {/* Two-column layout */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* LEFT */}
        <div className="flex flex-col gap-3.5">
          {/* Genel Bilgiler */}
          <FormCard title="Genel Bilgiler" subtitle={isPersonel ? 'Personel kimlik alanları' : 'Cari kartının kimlik alanları'} Icon={FileText}>
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
              {isPersonel ? (
                <>
                  <Field label="Ad" required error={showErr('firstName')}>
                    <input className={cls(Boolean(showErr('firstName')))} value={form.firstName} onChange={(e) => setF('firstName', e.target.value)} placeholder="Ad" />
                  </Field>
                  <Field label="Soyad" required error={showErr('lastName')}>
                    <input className={cls(Boolean(showErr('lastName')))} value={form.lastName} onChange={(e) => setF('lastName', e.target.value)} placeholder="Soyad" />
                  </Field>
                  <Field
                    label="Sicil No"
                    error={showErr('code')}
                    hint={isEdit ? 'Düzenleme modunda değiştirilemez.' : 'Hesap grubuna göre otomatik önerilir — düzenleyebilirsiniz.'}
                  >
                    <input
                      className={cls(Boolean(showErr('code')), true)}
                      value={form.code}
                      onChange={(e) => setF('code', e.target.value.toUpperCase())}
                      placeholder={suggestedCode || '8000000001'}
                      maxLength={10}
                      readOnly={isEdit}
                      disabled={isEdit}
                    />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Cari Unvanı" required span="1 / -1" error={showErr('title')}>
                    <input className={cls(Boolean(showErr('title')))} value={form.title} onChange={(e) => setF('title', e.target.value)} placeholder="Ör. Yıldız Tekstil A.Ş." />
                  </Field>
                  <Field
                    label="Cari Kodu"
                    error={showErr('code')}
                    hint={isEdit ? 'Düzenleme modunda değiştirilemez.' : 'Hesap grubuna göre otomatik önerilir — düzenleyebilirsiniz.'}
                  >
                    <input
                      className={cls(Boolean(showErr('code')), true)}
                      value={form.code}
                      onChange={(e) => setF('code', e.target.value.toUpperCase())}
                      placeholder={suggestedCode || '2000000001'}
                      maxLength={10}
                      readOnly={isEdit}
                      disabled={isEdit}
                    />
                  </Field>
                </>
              )}
              <Field
                label="Hesap Grubu"
                required
                hint={(() => {
                  if (isEdit) return 'Cari kodu sabit olduğu için grup değiştirilemez.';
                  const opt = ACCOUNT_GROUP_OPTIONS.find((o) => o.code === form.accountGroup);
                  return opt ? `Kod aralığı: ${opt.prefix}XXXXXXXXX` : undefined;
                })()}
              >
                <select
                  className={inputCls}
                  value={form.accountGroup}
                  disabled={isEdit}
                  onChange={(e) => {
                    // Grup değişince eski öneri kodu geçersiz — yeni öneri
                    // gelene kadar alanı boşalt (aksi halde 1. grubun kodu
                    // 2. grupta kaydedilmeye çalışılır).
                    setSuggestedCode('');
                    setForm((f) => ({ ...f, accountGroup: e.target.value as AccountGroup, code: '' }));
                  }}
                >
                  {ACCOUNT_GROUP_OPTIONS.map((o) => (
                    <option key={o.code} value={o.code}>{o.code} — {o.label}</option>
                  ))}
                </select>
              </Field>
              {!isPersonel && (
                <Field label="Segment">
                  <select className={inputCls} value={form.segment} onChange={(e) => setF('segment', e.target.value as 'A' | 'B' | 'C')}>
                    <option value="A">A — Stratejik / Yüksek hacim</option>
                    <option value="B">B — Düzenli iş ortağı</option>
                    <option value="C">C — Düşük frekans</option>
                  </select>
                </Field>
              )}
              <Field label="Durum">
                <select className={inputCls} value={form.isActive ? '1' : '0'} onChange={(e) => setF('isActive', e.target.value === '1')}>
                  <option value="1">Aktif</option>
                  <option value="0">Pasif</option>
                </select>
              </Field>
              <Field
                label={isPersonel ? 'TC Kimlik No' : 'Vergi No / TCKN'}
                required
                error={showErr(isPersonel ? 'tc' : 'tax')}
                hint={isPersonel ? '11 hane, algoritma ile doğrulanır' : 'Kurum için 10 hane (VKN), şahıs için 11 hane (TCKN)'}
              >
                <input
                  inputMode="numeric"
                  className={cls(Boolean(showErr(isPersonel ? 'tc' : 'tax')), true)}
                  value={isPersonel ? form.tc : form.tax}
                  onChange={(e) => {
                    /** Yalnızca rakam; TCKN 11, VKN/TCKN alanı en fazla 11 hane. */
                    const v = digitsOnly(e.target.value).slice(0, 11);
                    setF(isPersonel ? 'tc' : 'tax', v);
                  }}
                  onBlur={() => setTouched((t) => ({ ...t, [isPersonel ? 'tc' : 'tax']: true }))}
                  maxLength={11}
                  placeholder={isPersonel ? '11 hane' : '10 / 11 hane'}
                />
              </Field>
              {!isPersonel && (
                <>
                  <Field label="Vergi Dairesi">
                    <input className={inputCls} value={form.taxOffice} onChange={(e) => setF('taxOffice', e.target.value)} placeholder="Ör. Bakırköy" />
                  </Field>
                  <Field label="MERSİS No" error={showErr('mersis')} hint="16 hane — opsiyonel">
                    <input
                      inputMode="numeric"
                      maxLength={16}
                      className={cls(Boolean(showErr('mersis')), true)}
                      value={form.mersis}
                      onChange={(e) => setF('mersis', digitsOnly(e.target.value).slice(0, 16))}
                      placeholder="0000000000000000"
                    />
                  </Field>
                  <Field label="Ticaret Sicil No" hint="Opsiyonel">
                    <input className={monoInputCls} value={form.tradeRegistry} onChange={(e) => setF('tradeRegistry', e.target.value)} placeholder="Ör. 123456-5" />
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
              <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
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
                <Field label="Pozisyon / Unvan" required span="2 / span 2">
                  <input className={inputCls} value={form.position} onChange={(e) => setF('position', e.target.value)} placeholder="Ör. Satış Temsilcisi" />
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
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
              <Field label={isPersonel ? 'Cep Telefonu' : 'Telefon'} error={showErr('phone')}>
                <input
                  type="tel"
                  inputMode="tel"
                  className={cls(Boolean(showErr('phone')))}
                  value={form.phone}
                  onChange={(e) => setF('phone', formatPhoneTr(e.target.value))}
                  placeholder="0(5__) ___ __ __"
                />
              </Field>
              <Field label={isPersonel ? 'Ev Telefonu' : 'Faks / 2. Telefon'} error={showErr('phone2')}>
                <input
                  type="tel"
                  inputMode="tel"
                  className={cls(Boolean(showErr('phone2')))}
                  value={form.phone2}
                  onChange={(e) => setF('phone2', formatPhoneTr(e.target.value))}
                  placeholder="0(2__) ___ __ __"
                />
              </Field>
              <Field label={isPersonel ? 'Kişisel E-posta' : 'Web Sitesi'} error={showErr('website')}>
                <input
                  className={cls(Boolean(showErr('website')))}
                  value={form.website}
                  onChange={(e) => setF('website', e.target.value)}
                  placeholder={isPersonel ? 'ad@gmail.com' : 'www.firma.com'}
                />
              </Field>
              <Field label={isPersonel ? 'İş E-postası' : 'E-posta'} span="1 / -1" error={showErr('email')}>
                <input
                  type="email"
                  className={cls(Boolean(showErr('email')))}
                  value={form.email}
                  onChange={(e) => setF('email', e.target.value)}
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
                  <Field label="Cep Telefonu" error={showErr('contactPhone')}>
                    <input
                      type="tel"
                      inputMode="tel"
                      className={cls(Boolean(showErr('contactPhone')))}
                      value={form.contactPhone}
                      onChange={(e) => setF('contactPhone', formatPhoneTr(e.target.value))}
                      placeholder="0(5__) ___ __ __"
                    />
                  </Field>
                  <Field label="E-posta" error={showErr('contactEmail')}>
                    <input
                      type="email"
                      className={cls(Boolean(showErr('contactEmail')))}
                      value={form.contactEmail}
                      onChange={(e) => setF('contactEmail', e.target.value)}
                      placeholder="ahmet@firma.com"
                    />
                  </Field>
                </div>
              </div>
            )}
          </FormCard>

          {/* Adres */}
          <FormCard title="Adres Bilgileri" subtitle="Fatura kesilirken kullanılan resmî adres" Icon={Flag}>
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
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
                    {citiesOf(form.country).map((c) => <option key={c}>{c}</option>)}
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
              <Field label="Posta Kodu" error={showErr('postalCode')} hint={form.country === 'TR' ? '5 haneli rakam' : undefined}>
                <input
                  inputMode={form.country === 'TR' ? 'numeric' : 'text'}
                  maxLength={form.country === 'TR' ? 5 : 16}
                  className={cls(Boolean(showErr('postalCode')), true)}
                  value={form.postalCode}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setF('postalCode', form.country === 'TR' ? digitsOnly(raw).slice(0, 5) : raw.slice(0, 16));
                  }}
                  placeholder={form.country === 'TR' ? '34000' : 'Posta kodu'}
                />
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
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
              <Field label="Para Birimi">
                <CurrencySelect
                  value={form.currency}
                  onChange={(code) => setF('currency', code)}
                  className={inputCls}
                />
              </Field>
              {!isPersonel && (
                <>
                  {isCustomer && (
                    <Field label={isSupplier ? 'Satış Vadesi (gün)' : 'Vade (gün)'} hint="Standart ödeme vadesi (satış)">
                      <input type="number" min="0" className={monoInputCls} value={form.paymentTerm} onChange={(e) => setF('paymentTerm', e.target.value)} />
                    </Field>
                  )}
                  {isSupplier && (
                    <Field label={isCustomer ? 'Alış Vadesi (gün)' : 'Vade (gün)'} hint="Standart ödeme vadesi (alış)">
                      <input type="number" min="0" className={monoInputCls} value={form.purchaseTerm} onChange={(e) => setF('purchaseTerm', e.target.value)} />
                    </Field>
                  )}
                  <Field label="İskonto Oranı (%)" hint="Otomatik uygulanır">
                    <input type="number" min="0" step="0.01" className={monoInputCls} value={form.discountRate} onChange={(e) => setF('discountRate', e.target.value)} />
                  </Field>
                  {(form.type === 'musteri' || form.type === 'karma') && (
                    <Field label="Kredi Limiti">
                      <input type="number" min="0" step="0.01" className={monoInputCls} value={form.limit} onChange={(e) => setF('limit', e.target.value)} placeholder="0,00" />
                    </Field>
                  )}
                </>
              )}
              {isPersonel && (
                <Field label="Avans Limiti" hint="Aylık avans tavanı">
                  <input type="number" min="0" step="0.01" className={monoInputCls} value={form.limit} onChange={(e) => setF('limit', e.target.value)} placeholder="0,00" />
                </Field>
              )}
              <Field
                label="IBAN"
                span="1 / span 3"
                error={showErr('iban')}
                hint={form.type === 'musteri' ? 'Not: IBAN yalnızca tedarikçi/karma cariler için kaydedilir.' : undefined}
              >
                <input
                  className={cls(Boolean(showErr('iban')), true)}
                  value={form.iban}
                  onChange={(e) => setF('iban', formatIban(e.target.value))}
                  placeholder="TR00 0000 0000 0000 0000 0000 00"
                />
              </Field>
              <Field label={isPersonel ? 'Banka Adı' : 'Banka Hesap Adı'}>
                <input className={inputCls} value={form.bankAccount} onChange={(e) => setF('bankAccount', e.target.value)} placeholder={isPersonel ? 'Akbank — Mecidiyeköy' : 'Garanti — İşletme'} />
              </Field>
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
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold"
                    style={{ background: typeConfig.bg, color: typeConfig.color }}
                  >
                    <TypeIcon className="mr-1 inline h-2.5 w-2.5" />
                    {typeConfig.label}
                  </span>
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
                  {isCustomer && (
                    <RowKV label={isSupplier ? 'Satış Vadesi' : 'Vade'} mono value={`${form.paymentTerm} gün`} />
                  )}
                  {isSupplier && (
                    <RowKV label={isCustomer ? 'Alış Vadesi' : 'Vade'} mono value={`${form.purchaseTerm} gün`} />
                  )}
                  <RowKV label="Rol" value={typeConfig.label} />
                  {(form.type === 'musteri' || form.type === 'karma') && form.limit && Number(form.limit) > 0 && (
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
                  <CheckItem ok={Boolean(form.firstName.trim() && form.lastName.trim())} label="Ad ve soyad girildi" />
                  <CheckItem ok={Boolean(form.tc) && !errors.tc} label="TC kimlik no geçerli (11 hane)" />
                  <CheckItem ok={Boolean(form.position.trim())} label="Pozisyon girildi" />
                  <CheckItem ok={Boolean(form.startDate)} label="İşe başlama tarihi girildi" />
                  <CheckItem ok={contactOk} label="Geçerli telefon veya e-posta var" />
                </>
              ) : (
                <>
                  <CheckItem ok={Boolean(form.title.trim())} label="Cari unvanı girildi" />
                  <CheckItem ok={Boolean(form.tax) && !errors.tax} label="VKN / TCKN geçerli" />
                  {/* Şehir formda önceden dolu geldiği için tek başına anlamlı değil — açık adres de aranır. */}
                  <CheckItem ok={addressOk} label="Şehir ve açık adres girildi" />
                  <CheckItem ok={contactOk} label="Geçerli telefon veya e-posta var" />
                </>
              )}
            </div>
            {!valid && submitAttempted && (
              <p className="mt-2.5 rounded-[8px] bg-red-50 px-2.5 py-1.5 text-[11.5px] text-red-800 ring-1 ring-red-200">
                {Object.keys(errors).length} alan düzeltilmeli.
              </p>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex flex-col gap-1.5">
            <button
              type="submit"
              /* Buton kilitli değil: tıklayınca eksik alanlar kırmızıyla işaretlenir.
                 (Eskiden sessizce disabled kalıyordu, kullanıcı nedenini göremiyordu.) */
              disabled={saving}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-gradient-to-r from-primary to-[#0a3f8e] px-4 text-[14px] font-semibold text-white shadow-[0_14px_30px_rgba(0,102,204,0.30)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check size={14} />
              {saving
                ? 'Kaydediliyor…'
                : isEdit
                  ? 'Değişiklikleri Kaydet'
                  : isPersonel
                    ? 'Personel Kartı Oluştur'
                    : 'Cari Kartı Oluştur'}
            </button>
            <div className="flex gap-1.5">
              {!isEdit ? (
                <button type="button" disabled className="flex-1 rounded-[10px] border border-border bg-white py-2 text-[12.5px] font-medium text-[color:var(--ink-2)] disabled:opacity-60">Taslak</button>
              ) : null}
              <Link
                href={isEdit && initialPartner ? `/dashboard/cari/goruntule/${initialPartner.id}` : '/dashboard/cari'}
                className="flex-1 rounded-[10px] py-2 text-center text-[12.5px] font-medium text-[color:var(--ink-2)] hover:bg-slate-100"
              >
                İptal
              </Link>
            </div>
            <div className="rounded-[10px] bg-[color:var(--primary-soft)] px-3 py-2.5 text-[11.5px] text-[color:var(--primary-strong)] ring-1 ring-primary/15">
              <Check className="-mt-0.5 mr-1.5 inline h-3 w-3" />
              {isEdit
                ? 'Değişiklikleri kaydettikten sonra cari detay ekranına yönlendirileceksiniz.'
                : isPersonel
                  ? 'Kart oluşturulduktan sonra maaş ödemesi, avans ve masraf yansıtmaları bu personele bağlanır.'
                  : 'Kart oluşturulduktan sonra Tahsilat / Ödeme / Çek / Fatura işlemlerini bu cariye bağlayabilirsiniz.'}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
