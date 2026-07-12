'use client';

/**
 * WarehouseCreateWizard — "Depo Yarat" 5 adımlı sihirbaz.
 * Tasarım kaynağı: Downloads/Depo Yarat.html (claude.ai/design bundle) birebir uyarlaması.
 * Adımlar: Genel → Adres & İletişim → Yapılandırma → Lokasyonlar → Muhasebe.
 *
 * Backend `createWarehouse` yalnızca code/name/branch_id/address/sort_order + is_default
 * alanlarını destekler; tasarımdaki diğer alanlar (kapasite, soğuk zincir, bölgeler,
 * muhasebe, entegrasyon bayrakları) görsel paritedir ve şimdilik kaydedilmez.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileText,
  Info,
  Loader2,
  type LucideIcon,
  Boxes,
  Plus,
  Printer,
  RefreshCw,
  ScanLine,
  Settings,
  Shuffle,
  Snowflake,
  Trash2,
  Truck,
  Warehouse,
} from 'lucide-react';

import { cn } from '@/utils/cn';
import FullscreenWizardShell from '@/components/ui/FullscreenWizardShell';
import { createWarehouse, listWarehouses } from '@/features/stock/services/warehouseApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { WarehouseResponse } from '@/types';
import type { AxiosError } from 'axios';

/* ── Sabitler ── */
type DepoType = 'main' | 'branch' | 'cold' | 'transit' | 'quarantine' | 'virtual';

const TYPES: { value: DepoType; label: string; prefix: string }[] = [
  { value: 'main', label: 'Ana Depo', prefix: 'AD' },
  { value: 'branch', label: 'Şube Deposu', prefix: 'ŞD' },
  { value: 'cold', label: 'Soğuk Hava', prefix: 'SH' },
  { value: 'transit', label: 'Transit / Ara', prefix: 'TR' },
  { value: 'quarantine', label: 'Karantina', prefix: 'KD' },
  { value: 'virtual', label: 'Sanal Depo', prefix: 'SD' },
];

const STEPS: { id: StepId; label: string; icon: LucideIcon }[] = [
  { id: 'general', label: 'Genel', icon: ClipboardList },
  { id: 'address', label: 'Adres & İletişim', icon: Building2 },
  { id: 'config', label: 'Yapılandırma', icon: Settings },
  { id: 'locations', label: 'Lokasyonlar', icon: Boxes },
  { id: 'accounting', label: 'Muhasebe', icon: FileText },
];
type StepId = 'general' | 'address' | 'config' | 'locations' | 'accounting';

const ZONE_TYPES = ['Depolama', 'Mal Kabul', 'Toplama', 'Sevkiyat', 'Karantina'] as const;
const COUNTRY_OPTIONS = ['Türkiye', 'Almanya', 'K.K.T.C.'];
const CITY_OPTIONS = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Kocaeli'];
const DISTRICT_OPTIONS = ['Tuzla', 'Hadımköy', 'Gebze', 'Çerkezköy'];
const STOCK_UNITS = ['ADET', 'KG', 'PALET', 'M³'];
const COST_CENTERS = ['MM-100 · Lojistik', 'MM-200 · Üretim', 'MM-300 · Satış'];
const DEPO_GROUPS = ['Ana Depolar', 'Şube Depoları', 'Soğuk Zincir', 'Ara / Transit'];
const STAFF_OPTIONS = ['Ayşe Demir', 'Mehmet Kaya', 'Selin Aydın'];

interface Zone {
  code: string;
  name: string;
  type: string;
  cap: string;
}

/** Verilen önek için mevcut depolardan sıradaki kodu üretir: ör. AD-0001 → AD-0002. */
function computeNextCode(prefix: string, existing: WarehouseResponse[]): string {
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  let max = 0;
  for (const w of existing) {
    const m = w.code.match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

/* ── Ortak stil ── */
const labelClass = 'text-[12.5px] font-semibold text-text-body';
const inputClass =
  'h-10 w-full rounded-[10px] border border-border bg-slate-50 px-3 text-[13.5px] text-text-heading outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10';
const monoInputClass = cn(inputClass, 'font-mono');
const selectClass = cn(inputClass, 'appearance-none bg-slate-50');
const textareaClass =
  'w-full rounded-[10px] border border-border bg-slate-50 px-3 py-2.5 text-[13.5px] leading-relaxed text-text-heading outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10';

function Field({
  label,
  required,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label className={labelClass}>
        {label}
        {required && <span className="ml-0.5 text-error">*</span>}
      </label>
      {children}
    </div>
  );
}

function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-[0_1px_3px_rgba(8,31,72,0.05),0_8px_24px_rgba(8,31,72,0.05)]">
      <div className="border-b border-border-soft px-5 py-4">
        <div className="text-[15px] font-semibold text-text-heading">{title}</div>
        {subtitle && <div className="mt-0.5 text-[12.5px] text-text-muted">{subtitle}</div>}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

/** Mockup tg() — ikon kutusu + başlık/alt + track toggle. */
function ToggleRow({
  icon: Icon,
  title,
  sub,
  checked,
  onChange,
  tone = 'primary',
}: {
  icon: LucideIcon;
  title: string;
  sub: string;
  checked: boolean;
  onChange: () => void;
  tone?: 'primary' | 'warning';
}) {
  const accent = tone === 'warning' ? 'bg-warning' : 'bg-primary';
  const onText = tone === 'warning' ? 'text-amber-600' : 'text-primary';
  return (
    <button
      type="button"
      onClick={onChange}
      className={cn(
        'flex w-full items-center gap-3 rounded-[11px] border px-3.5 py-3 text-left transition',
        checked ? 'border-primary/30 bg-primary-soft' : 'border-border bg-white hover:border-slate-300',
      )}
    >
      <span
        className={cn(
          'grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg transition',
          checked ? cn('bg-white', onText) : 'bg-slate-50 text-text-muted',
        )}
      >
        <Icon className="h-[15px] w-[15px]" strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[13px] font-semibold', checked ? 'text-primary-strong' : 'text-text-heading')}>
          {title}
        </span>
        <span className="mt-px block text-[11.5px] text-text-muted">{sub}</span>
      </span>
      <span
        className={cn(
          'relative h-[22px] w-[38px] shrink-0 rounded-full p-0.5 transition-colors',
          checked ? accent : 'bg-slate-300',
        )}
      >
        <span
          className={cn(
            'block h-[18px] w-[18px] rounded-full bg-white shadow transition-transform',
            checked && 'translate-x-4',
          )}
        />
      </span>
    </button>
  );
}

function Banner({
  tone,
  icon: Icon,
  children,
}: {
  tone: 'info' | 'success';
  icon: LucideIcon;
  children: ReactNode;
}) {
  const cls =
    tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : 'border-blue-200 bg-blue-50 text-blue-700';
  return (
    <div className={cn('flex items-center gap-2.5 rounded-[11px] border px-3.5 py-3 text-[12.5px]', cls)}>
      <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={2} />
      <span>{children}</span>
    </div>
  );
}

export default function WarehouseCreateWizard() {
  const router = useRouter();

  const [step, setStep] = useState<StepId>('general');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [saved, setSaved] = useState(false);
  const [savedNo, setSavedNo] = useState('');

  // Genel
  const [depoType, setDepoType] = useState<DepoType>('main');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [responsible, setResponsible] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [depoGroup, setDepoGroup] = useState('');
  const [sortOrder, setSortOrder] = useState('');

  // Adres & İletişim
  const [country, setCountry] = useState('Türkiye');
  const [city, setCity] = useState('İstanbul');
  const [district, setDistrict] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [postal, setPostal] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  // Yapılandırma
  const [fStock, setFStock] = useState(true);
  const [fNegative, setFNegative] = useState(false);
  const [fCountLock, setFCountLock] = useState(false);
  const [fBin, setFBin] = useState(true);
  const [area, setArea] = useState('');
  const [volume, setVolume] = useState('');
  const [palletCap, setPalletCap] = useState('');
  const [stockUnit, setStockUnit] = useState('ADET');
  const [tempMin, setTempMin] = useState('');
  const [tempMax, setTempMax] = useState('');
  const [humidity, setHumidity] = useState('');

  // Lokasyonlar
  const [zones, setZones] = useState<Zone[]>([
    { code: 'A', name: 'Mal Kabul Alanı', type: 'Mal Kabul', cap: '120 palet' },
    { code: 'B', name: 'Raf Depolama', type: 'Depolama', cap: '480 palet' },
  ]);
  const [zCode, setZCode] = useState('');
  const [zName, setZName] = useState('');
  const [zType, setZType] = useState<string>('Depolama');

  // Muhasebe & entegrasyon
  const [glAccount, setGlAccount] = useState('');
  const [costCenter, setCostCenter] = useState('');
  const [costMethod, setCostMethod] = useState('avg');
  const [iEirsaliye, setIEirsaliye] = useState(true);
  const [iTerminal, setITerminal] = useState(false);
  const [iShipFrom, setIShipFrom] = useState(true);
  const [iPrinter, setIPrinter] = useState(false);

  // Referans verisi
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [b, w] = await Promise.all([listBranches(), listWarehouses(false)]);
        if (!alive) return;
        const active = b.filter((x) => x.is_active);
        setBranches(active);
        const def = active.find((x) => x.is_default) ?? active[0];
        if (def) setBranchId((prev) => prev || def.id);
        setWarehouses(w);
      } catch {
        /* referans verisi yüklenemese de form çalışır */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Depo numarasını sıradan ver: depolar yüklendiğinde ve tür değiştiğinde,
  // kullanıcı koda elle dokunmadıysa öneki + sıradaki numarayla otomatik doldur.
  useEffect(() => {
    if (codeTouched) return;
    const pfx = (TYPES.find((t) => t.value === depoType) ?? TYPES[0]).prefix;
    setCode(computeNextCode(pfx, warehouses));
  }, [depoType, warehouses, codeTouched]);

  const activeIdx = STEPS.findIndex((s) => s.id === step);
  const isVirtual = depoType === 'virtual';
  const isCold = depoType === 'cold';
  const isLast = activeIdx === STEPS.length - 1;
  const prefix = (TYPES.find((t) => t.value === depoType) ?? TYPES[0]).prefix;
  const capacitySubtitle = isVirtual
    ? 'Sanal depoda fiziksel kapasite isteğe bağlıdır'
    : isCold
      ? 'Alan, kapasite ve soğuk zincir koşulları'
      : 'Alan, hacim ve kapasite bilgileri';

  function go(i: number) {
    const n = Math.min(STEPS.length - 1, Math.max(0, i));
    setStep(STEPS[n].id);
  }
  function suggestCode() {
    setCode(computeNextCode(prefix, warehouses));
    setCodeTouched(false);
  }
  function addZone() {
    if (!zCode.trim() && !zName.trim()) return;
    setZones((s) => [
      ...s,
      { code: (zCode.trim() || '—').toUpperCase(), name: zName.trim() || 'Yeni bölge', type: zType, cap: '—' },
    ]);
    setZCode('');
    setZName('');
    setZType('Depolama');
  }
  function removeZone(i: number) {
    setZones((s) => s.filter((_, j) => j !== i));
  }

  async function doSave() {
    setFormError('');
    const c = code.trim();
    const n = name.trim();
    if (!c) {
      setFormError('Depo kodu zorunludur. Otomatik kod için "Sıradaki kodu öner" düğmesini kullanabilirsiniz.');
      setStep('general');
      return;
    }
    if (!n) {
      setFormError('Depo adı zorunludur.');
      setStep('general');
      return;
    }
    if (!branchId.trim()) {
      setFormError('Bağlı şube zorunludur.');
      setStep('general');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createWarehouse({
        code: c,
        name: n,
        branch_id: branchId.trim(),
        address: addressLine.trim() || null,
        sort_order: sortOrder.trim() === '' ? 0 : Number(sortOrder) || 0,
      });
      setSavedNo(created.code);
      setSaved(true);
      setTimeout(() => router.push('/dashboard/materials/depolar'), 1400);
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
      setSubmitting(false);
    }
  }

  return (
    <FullscreenWizardShell>
      {/* ── Başlık ── */}
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/dashboard/materials/depolar"
          className="inline-flex items-center gap-1.5 rounded-[9px] border border-border bg-white px-3 py-1.5 text-[12.5px] text-text-body transition hover:border-primary hover:text-primary"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Geri
        </Link>
        <div className="min-w-[200px] flex-1">
          <h1 className="flex items-center gap-2.5 text-[22px] font-semibold tracking-[-0.3px] text-text-heading">
            <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-gradient-to-br from-primary to-primary-glow text-white shadow-[0_8px_18px_rgba(0,102,204,0.3)]">
              <Warehouse className="h-[18px] w-[18px]" strokeWidth={1.85} />
            </span>
            Depo Yarat
          </h1>
          <p className="ml-[42px] mt-1 text-[12.5px] text-text-muted">Malzeme &amp; Stok · Yeni Depo Kartı</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link
            href="/dashboard/materials/depolar"
            className="inline-flex h-10 items-center rounded-[10px] px-3.5 text-[13px] font-medium text-text-body transition hover:bg-slate-100"
          >
            İptal
          </Link>
          <button
            type="button"
            onClick={() => void doSave()}
            disabled={submitting}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-gradient-to-br from-primary to-primary-glow px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.3)] transition hover:opacity-95 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-[15px] w-[15px]" strokeWidth={2.4} />}
            Kaydet
          </button>
        </div>
      </div>

      {/* ── Başarı / hata ── */}
      {saved && (
        <Banner tone="success" icon={Check}>
          <span>
            <b>Depo oluşturuldu.</b> {savedNo} kodlu depo kaydedildi. Listeye yönlendiriliyorsunuz…
          </span>
        </Banner>
      )}
      {formError && (
        <div className="flex items-center gap-2.5 rounded-[11px] border border-error/25 bg-error/8 px-3.5 py-3 text-[12.5px] text-error">
          <Info className="h-[15px] w-[15px] shrink-0" strokeWidth={2} />
          <span>{formError}</span>
        </div>
      )}

      {/* ── Stepper ── */}
      <div className="flex items-stretch gap-1 overflow-x-auto rounded-2xl border border-border bg-white p-1.5 shadow-[0_1px_3px_rgba(8,31,72,0.05)]">
        {STEPS.map((st, i) => {
          const state = i === activeIdx ? 'active' : i < activeIdx ? 'done' : 'todo';
          const Icon = st.icon;
          return (
            <div key={st.id} className="flex items-center">
              <button
                type="button"
                onClick={() => go(i)}
                className={cn(
                  'flex flex-none items-center gap-2.5 whitespace-nowrap rounded-[10px] px-3.5 py-2 text-[13px] transition',
                  state === 'active' && 'border border-primary/30 bg-primary-soft font-semibold text-primary-strong',
                  state === 'done' && 'border border-transparent font-medium text-emerald-600',
                  state === 'todo' && 'border border-transparent font-medium text-text-muted hover:bg-slate-50',
                )}
              >
                <span
                  className={cn(
                    'grid h-6 w-6 shrink-0 place-items-center rounded-[7px]',
                    state === 'active' && 'bg-gradient-to-br from-primary to-primary-glow text-white shadow-[0_6px_14px_rgba(0,102,204,0.3)]',
                    state === 'done' && 'bg-emerald-50 text-emerald-600',
                    state === 'todo' && 'bg-slate-100 text-text-muted',
                  )}
                >
                  {state === 'done' ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                  ) : (
                    <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                </span>
                {st.label}
              </button>
              {i < STEPS.length - 1 && (
                <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />
              )}
            </div>
          );
        })}
      </div>

      {/* ── STEP 1: GENEL ── */}
      {step === 'general' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Tanımlama" subtitle="Depo türü ve temel kimlik bilgileri">
            <div className="flex flex-col gap-4">
              <Field label="Depo Türü" required>
                <div className="flex flex-wrap gap-2">
                  {TYPES.map((t) => {
                    const on = depoType === t.value;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => setDepoType(t.value)}
                        className={cn(
                          'flex items-center gap-2 rounded-[10px] border-[1.5px] py-2 pl-2 pr-3 text-[13px] transition',
                          on
                            ? 'border-primary bg-primary-soft font-semibold text-primary-strong'
                            : 'border-border bg-white font-medium text-text-body hover:border-slate-300',
                        )}
                      >
                        <span
                          className={cn(
                            'grid h-[22px] min-w-[28px] place-items-center rounded-md px-1.5 font-mono text-[11px] font-bold',
                            on ? 'bg-gradient-to-br from-primary to-primary-glow text-white' : 'bg-slate-100 text-text-muted',
                          )}
                        >
                          {t.prefix}
                        </span>
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Depo Kodu" required>
                  <div className="flex gap-2">
                    <input
                      className={monoInputClass}
                      placeholder="Otomatik atanır"
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value);
                        setCodeTouched(true);
                      }}
                    />
                    <button
                      type="button"
                      onClick={suggestCode}
                      title="Sıradaki kodu öner"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-border bg-white text-text-body transition hover:border-primary hover:text-primary"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="mt-0.5 text-[12px] text-text-muted">
                    Sıradaki numara otomatik gelir; isterseniz elle değiştirebilirsiniz.
                  </span>
                </Field>
                <Field label="Bağlı Şube" required>
                  <select className={selectClass} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                    {branches.length === 0 ? (
                      <option value="">Şube tanımı yok</option>
                    ) : (
                      branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                          {b.is_default ? ' (Merkez)' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </Field>
                <Field label="Depo Adı" required className="sm:col-span-2">
                  <input
                    className={inputClass}
                    placeholder="Örn. Merkez Ana Depo"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
                <Field label="Kısa Ad">
                  <input
                    className={inputClass}
                    placeholder="Liste / etikette görünür"
                    value={shortName}
                    onChange={(e) => setShortName(e.target.value)}
                  />
                </Field>
                <Field label="Sorumlu Personel">
                  <select className={selectClass} value={responsible} onChange={(e) => setResponsible(e.target.value)}>
                    <option value="">Personel seçin…</option>
                    {STAFF_OPTIONS.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Telefon">
                  <input
                    className={monoInputClass}
                    placeholder="+90 (212) 000 00 00"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </Field>
                <Field label="Durum">
                  <div className="inline-flex h-10 items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Aktif
                    </span>
                    <span className="text-[11.5px] text-slate-400">Kayıt sonrası kullanılabilir</span>
                  </div>
                </Field>
                <Field label="Açıklama" className="sm:col-span-2">
                  <textarea
                    rows={3}
                    className={textareaClass}
                    placeholder="Depo hakkında notlar, kullanım amacı…"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </Card>

          <Card title="Öncelik & Kapsam" subtitle="Gruplama ve sıralama">
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Depo Grubu">
                  <select className={selectClass} value={depoGroup} onChange={(e) => setDepoGroup(e.target.value)}>
                    <option value="">Grup seçin…</option>
                    {DEPO_GROUPS.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Sıra No">
                  <input
                    className={cn(monoInputClass, 'text-right')}
                    placeholder="—"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 2: ADRES & İLETİŞİM ── */}
      {step === 'address' && (
        <div className="flex flex-col gap-3.5">
          {isVirtual && (
            <Banner tone="info" icon={Info}>
              <span>
                <b>Sanal depo.</b> Fiziksel adres ve konum bilgisi zorunlu değildir; yalnızca iletişim bilgilerini
                doldurabilirsiniz.
              </span>
            </Banner>
          )}
          <Card title="Adres" subtitle="Deponun fiziksel konumu">
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Ülke">
                  <select className={selectClass} value={country} onChange={(e) => setCountry(e.target.value)}>
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="İl">
                  <select className={selectClass} value={city} onChange={(e) => setCity(e.target.value)}>
                    {CITY_OPTIONS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="İlçe">
                  <select className={selectClass} value={district} onChange={(e) => setDistrict(e.target.value)}>
                    <option value="">İlçe seçin…</option>
                    {DISTRICT_OPTIONS.map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Açık Adres">
                <textarea
                  rows={2}
                  className={textareaClass}
                  placeholder="Mahalle, cadde, no, organize sanayi bölgesi…"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Posta Kodu">
                  <input className={cn(monoInputClass, 'text-right')} placeholder="34000" value={postal} onChange={(e) => setPostal(e.target.value)} />
                </Field>
                <Field label="Enlem">
                  <input className={cn(monoInputClass, 'text-right')} placeholder="40.8214" value={lat} onChange={(e) => setLat(e.target.value)} />
                </Field>
                <Field label="Boylam">
                  <input className={cn(monoInputClass, 'text-right')} placeholder="29.3041" value={lng} onChange={(e) => setLng(e.target.value)} />
                </Field>
              </div>
            </div>
          </Card>
          <Card title="İletişim" subtitle="Depo yetkilisi ve iletişim kanalları">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Yetkili Kişi">
                <input className={inputClass} placeholder="Örn. Hakan Yılmaz" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} />
              </Field>
              <Field label="Telefon">
                <input className={monoInputClass} placeholder="+90 (5xx) 000 00 00" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
              </Field>
              <Field label="E-posta">
                <input className={inputClass} placeholder="depo@firma.com.tr" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
              </Field>
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 3: YAPILANDIRMA ── */}
      {step === 'config' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Depo Davranışı" subtitle="Stok hareketleri ve operasyon kuralları">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <ToggleRow icon={Boxes} title="Stok takibi aktif" sub="Hareketler bu deponun bakiyesini etkiler" checked={fStock} onChange={() => setFStock((v) => !v)} />
              <ToggleRow icon={RefreshCw} title="Negatif stoğa izin ver" sub="Bakiye eksiye düşebilir" tone="warning" checked={fNegative} onChange={() => setFNegative((v) => !v)} />
              <ToggleRow icon={ClipboardList} title="Sayım kilidi" sub="Sayım sırasında hareket girişi durdurulur" checked={fCountLock} onChange={() => setFCountLock((v) => !v)} />
              <ToggleRow icon={Boxes} title="Adresli depo (raf/göz)" sub="Bölge · koridor · raf · göz adresleme kullanılır" checked={fBin} onChange={() => setFBin((v) => !v)} />
            </div>
          </Card>

          <Card title="Kapasite & Koşullar" subtitle={capacitySubtitle}>
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Alan (m²)">
                  <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={area} onChange={(e) => setArea(e.target.value)} />
                </Field>
                <Field label="Hacim (m³)">
                  <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={volume} onChange={(e) => setVolume(e.target.value)} />
                </Field>
                <Field label="Palet Kapasitesi">
                  <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={palletCap} onChange={(e) => setPalletCap(e.target.value)} />
                </Field>
                <Field label="Stok Birimi">
                  <select className={selectClass} value={stockUnit} onChange={(e) => setStockUnit(e.target.value)}>
                    {STOCK_UNITS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </Field>
              </div>
              {isCold && (
                <div className="border-t border-dashed border-border pt-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Snowflake className="h-[15px] w-[15px] text-primary" strokeWidth={1.9} />
                    <span className="text-[12.5px] font-semibold text-primary-strong">Soğuk Zincir Koşulları</span>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Min. Sıcaklık (°C)">
                      <input className={cn(monoInputClass, 'text-right')} placeholder="-18" value={tempMin} onChange={(e) => setTempMin(e.target.value)} />
                    </Field>
                    <Field label="Maks. Sıcaklık (°C)">
                      <input className={cn(monoInputClass, 'text-right')} placeholder="-4" value={tempMax} onChange={(e) => setTempMax(e.target.value)} />
                    </Field>
                    <Field label="Nem (%)">
                      <input className={cn(monoInputClass, 'text-right')} placeholder="65" value={humidity} onChange={(e) => setHumidity(e.target.value)} />
                    </Field>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 4: LOKASYONLAR ── */}
      {step === 'locations' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Adresleme Yapısı" subtitle="Bölge · Koridor · Raf · Göz">
            <div className="flex flex-col gap-3.5">
              <ToggleRow
                icon={Boxes}
                title="Adresli depo"
                sub="Bölge/raf adresleme açıkken malzemeler konuma atanır"
                checked={fBin}
                onChange={() => setFBin((v) => !v)}
              />
              {fBin && (
                <div className="flex flex-wrap items-center gap-3.5 rounded-xl border border-border-soft bg-slate-50 p-3.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-400">Adres Formatı</span>
                  <div className="flex items-center gap-1.5">
                    {['Bölge', 'Koridor', 'Raf', 'Göz'].map((p, i) => (
                      <span key={p} className="flex items-center gap-1.5">
                        {i > 0 && <span className="text-slate-400">·</span>}
                        <span className="rounded-[7px] border border-border bg-white px-2.5 py-1 text-[11.5px] font-semibold text-text-body">
                          {p}
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <span className="text-[11.5px] text-slate-400">Örnek</span>
                    <span className="rounded-lg bg-gradient-to-br from-primary to-primary-glow px-3 py-1.5 font-mono text-[13px] font-semibold tracking-[0.04em] text-white">
                      A·01·03·02
                    </span>
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card title="Bölgeler" subtitle="Depo içindeki çalışma bölgeleri">
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-end gap-2.5">
                <div className="flex w-24 flex-col gap-1.5">
                  <label className="text-[11.5px] font-semibold text-text-muted">Kod</label>
                  <input className={cn(monoInputClass, 'uppercase')} placeholder="A" value={zCode} onChange={(e) => setZCode(e.target.value)} />
                </div>
                <div className="flex min-w-[180px] flex-1 flex-col gap-1.5">
                  <label className="text-[11.5px] font-semibold text-text-muted">Bölge Adı</label>
                  <input className={inputClass} placeholder="Örn. Sevkiyat Alanı" value={zName} onChange={(e) => setZName(e.target.value)} />
                </div>
                <div className="flex w-[180px] flex-col gap-1.5">
                  <label className="text-[11.5px] font-semibold text-text-muted">Tür</label>
                  <select className={selectClass} value={zType} onChange={(e) => setZType(e.target.value)}>
                    {ZONE_TYPES.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={addZone}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-[13px] font-medium text-text-body transition hover:border-primary hover:text-primary"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Ekle
                </button>
              </div>

              {zones.length > 0 ? (
                <div className="flex flex-col overflow-hidden rounded-xl border border-border-soft">
                  {zones.map((z, i) => (
                    <div
                      key={`${z.code}-${i}`}
                      className={cn(
                        'flex items-center gap-3 px-3.5 py-3',
                        i < zones.length - 1 && 'border-b border-border-soft',
                        i % 2 === 1 ? 'bg-slate-50' : 'bg-white',
                      )}
                    >
                      <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg bg-primary-soft font-mono text-[13px] font-bold text-primary-strong">
                        {(z.code || '?').slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-text-heading">{z.name}</div>
                        <div className="text-[11.5px] text-text-muted">
                          Kod: <span className="font-mono">{z.code}</span> · Kapasite {z.cap}
                        </div>
                      </div>
                      <span className="inline-flex h-[22px] items-center rounded-full bg-slate-100 px-2.5 text-[11.5px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-300/40">
                        {z.type}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeZone(i)}
                        title="Kaldır"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-border bg-white text-text-muted transition hover:border-error hover:text-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-slate-50 px-4 py-10 text-center">
                  <div className="text-[13px] font-semibold text-text-heading">Henüz bölge yok</div>
                  <div className="mt-1 text-[12px] text-text-muted">
                    Yukarıdan kod ve ad girerek deponuza çalışma bölgeleri ekleyin.
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 5: MUHASEBE & ENTEGRASYON ── */}
      {step === 'accounting' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Muhasebe" subtitle="Genel muhasebe (GL) eşlemesi ve maliyet">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Stok GL Hesabı">
                <input className={monoInputClass} placeholder="153.01.001" value={glAccount} onChange={(e) => setGlAccount(e.target.value)} />
              </Field>
              <Field label="Masraf Merkezi">
                <select className={selectClass} value={costCenter} onChange={(e) => setCostCenter(e.target.value)}>
                  <option value="">Seçin…</option>
                  {COST_CENTERS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Maliyet Yöntemi">
                <select className={selectClass} value={costMethod} onChange={(e) => setCostMethod(e.target.value)}>
                  <option value="avg">Ağırlıklı Ortalama</option>
                  <option value="fifo">FIFO</option>
                  <option value="lifo">LIFO</option>
                </select>
              </Field>
            </div>
          </Card>

          <Card title="Entegrasyon & Uyum" subtitle="e-Belge, terminal ve uyum ayarları">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <ToggleRow icon={FileText} title="e-İrsaliye entegrasyonu" sub="Sevkiyatlar e-İrsaliye olarak iletilir" checked={iEirsaliye} onChange={() => setIEirsaliye((v) => !v)} />
              <ToggleRow icon={ScanLine} title="El terminali (WMS)" sub="Barkodlu mal kabul ve toplama" checked={iTerminal} onChange={() => setITerminal((v) => !v)} />
              <ToggleRow icon={Truck} title="Sevk adresi olarak kullan" sub="Faturalarda çıkış adresi olarak görünür" checked={iShipFrom} onChange={() => setIShipFrom((v) => !v)} />
              <ToggleRow icon={Printer} title="Etiket yazıcı atanmış" sub="Konum ve ürün barkodu basımı" checked={iPrinter} onChange={() => setIPrinter((v) => !v)} />
            </div>
          </Card>
        </div>
      )}

      {/* ── Footer nav ── */}
      <div className="flex items-center justify-between gap-2.5 px-0.5 py-1">
        <button
          type="button"
          onClick={() => go(activeIdx - 1)}
          disabled={activeIdx === 0}
          className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-white px-4 text-[13px] font-medium text-text-body transition hover:border-slate-300 disabled:opacity-50"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Önceki
        </button>
        <span className="font-mono text-[12px] text-slate-400">
          {activeIdx + 1} / {STEPS.length} · {STEPS[activeIdx].label}
        </span>
        {isLast ? (
          <button
            type="button"
            onClick={() => void doSave()}
            disabled={submitting}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-gradient-to-br from-primary to-primary-glow px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.3)] transition hover:opacity-95 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-[15px] w-[15px]" strokeWidth={2.4} />}
            Kaydet
          </button>
        ) : (
          <button
            type="button"
            onClick={() => go(activeIdx + 1)}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-gradient-to-br from-primary to-primary-glow px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.3)] transition hover:opacity-95"
          >
            Sonraki
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </FullscreenWizardShell>
  );
}
