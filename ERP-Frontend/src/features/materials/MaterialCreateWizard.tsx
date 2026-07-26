'use client';

/**
 * MaterialCreateWizard — "Malzeme Yarat" 5 adımlı sihirbaz.
 * Tasarım kaynağı: Downloads/Malzeme Yarat.html (claude.ai/design bundle) birebir uyarlaması.
 * Adımlar: Genel → Stok & Fiyat → Vergi & Muhasebe → Tedarikçi → Diğer.
 *
 * Tasarımdan tek sapma: birim seçimi tek birime indirildi — yalnızca "Temel Birim"
 * (base_unit_of_measure_id) kullanılır; stok birimi de bu temel birimdir.
 * Tedarikçi adımı kayıt sonrası atanır; bu ekranda görsel/seçim amaçlıdır.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Info,
  Layers,
  Loader2,
  type LucideIcon,
  Package,
  Plus,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Shuffle,
  Trash2,
  Users,
} from 'lucide-react';

import { cn } from '@/utils/cn';
import FullscreenWizardShell from '@/components/ui/FullscreenWizardShell';
import { createMaterial, getNextMaterialNumber } from '@/features/materials/services/materialApi';
import { createMaterialSupplier } from '@/features/materials/services/materialSupplierApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listMaterialGroups } from '@/features/materials/services/materialGroupApi';
import { materialTypeToNumberCategory } from '@/features/materials/materialNumberCategory';
import { OTV_CODE_OPTIONS } from '@/features/materials/otvCodes';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { parseDecimalFlexible } from '@/utils/amountInput';
import type { AxiosError } from 'axios';
import type {
  MaterialCreatePayload,
  MaterialGroupResponse,
  PartnerResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';

/* ── Sabitler ── */
type MatType = 'raw_material' | 'semi_finished' | 'finished_good' | 'trading_good' | 'service';

const TYPES: { value: MatType; label: string; prefix: string }[] = [
  { value: 'raw_material', label: 'Hammadde', prefix: 'HM' },
  { value: 'semi_finished', label: 'Yarı mamul', prefix: 'YM' },
  { value: 'finished_good', label: 'Mamul', prefix: 'M' },
  { value: 'trading_good', label: 'Ticari mal', prefix: 'TM' },
  { value: 'service', label: 'Hizmet', prefix: 'H' },
];

type StepId = 'general' | 'stock' | 'tax' | 'suppliers' | 'other';
const STEPS: { id: StepId; label: string; icon: LucideIcon }[] = [
  { id: 'general', label: 'Genel', icon: ClipboardList },
  { id: 'stock', label: 'Stok & Fiyat', icon: Package },
  { id: 'tax', label: 'Vergi & Muhasebe', icon: FileText },
  { id: 'suppliers', label: 'Tedarikçi', icon: Users },
  { id: 'other', label: 'Diğer', icon: Boxes },
];

const PROCUREMENT = [
  { value: 'purchase', label: 'Satınalma' },
  { value: 'production', label: 'Üretim' },
  { value: 'both', label: 'Her ikisi' },
  { value: 'none', label: 'Yok' },
];
const CURRENCY_OPTIONS = [
  { value: 'TRY', label: 'TRY — Türk Lirası' },
  { value: 'USD', label: 'USD — Dolar' },
  { value: 'EUR', label: 'EUR — Euro' },
];
const VAT_OPTIONS = [
  { value: '0', label: '%0 — İstisna / sıfır' },
  { value: '1', label: '%1 — Temel gıda, kitap' },
  { value: '10', label: '%10 — İndirimli' },
  { value: '20', label: '%20 — Genel' },
];
const VAT_SUB_OPTIONS = [
  { value: '', label: 'Genel (—)' },
  { value: '1', label: '%1' },
  { value: '10', label: '%10' },
  { value: '20', label: '%20' },
];
const WITHHOLDING = [
  { value: '', label: 'Yok' },
  { value: '601', label: '601 — Yapım işleri (4/10)' },
  { value: '602', label: '602 — Etüt, plan-proje (9/10)' },
  { value: '610', label: '610 — Temizlik (7/10)' },
];
// Değer = backend enum kodu (KOLI/PALET/VARIL/TORBA/DIGER), etiket = Türkçe görünüm.
// MaterialForm ile aynı kanonik set; ham Türkçe etiketi değer olarak göndermek backend'de 422 verir.
const PACKAGE_TYPES: { value: string; label: string }[] = [
  { value: '', label: '—' },
  { value: 'KOLI', label: 'Koli' },
  { value: 'PALET', label: 'Palet' },
  { value: 'VARIL', label: 'Varil' },
  { value: 'TORBA', label: 'Torba' },
  { value: 'DIGER', label: 'Diğer' },
];
const COUNTRY_OPTIONS = [
  { value: 'TR', label: 'Türkiye' },
  { value: 'DE', label: 'Almanya' },
  { value: 'CN', label: 'Çin' },
  { value: 'IT', label: 'İtalya' },
];
const STORAGE_OPTIONS = ['', 'Kuru ortam', 'Soğuk zincir', 'Nemden uzak'];
const ABC_OPTIONS = ['', 'A', 'B', 'C'];

/* ── Ortak stil ── */
const labelClass = 'text-[12.5px] font-semibold text-text-body';
const inputClass =
  'h-10 w-full rounded-[10px] border border-border bg-slate-50 px-3 text-[13.5px] text-text-heading outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 disabled:opacity-60';
const monoInputClass = cn(inputClass, 'font-mono');
const selectClass = cn(inputClass, 'appearance-none bg-slate-50');
const textareaClass =
  'w-full rounded-[10px] border border-border bg-slate-50 px-3 py-2.5 text-[13.5px] leading-relaxed text-text-heading outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10';

function Field({
  label,
  required,
  hint,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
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
      {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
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
  tone?: 'primary' | 'warning' | 'danger';
}) {
  const accent = tone === 'danger' ? 'bg-error' : tone === 'warning' ? 'bg-warning' : 'bg-primary';
  const onText = tone === 'danger' ? 'text-error' : tone === 'warning' ? 'text-amber-600' : 'text-primary';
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
        className={cn('relative h-[22px] w-[38px] shrink-0 rounded-full p-0.5 transition-colors', checked ? accent : 'bg-slate-300')}
      >
        <span className={cn('block h-[18px] w-[18px] rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
    </button>
  );
}

function Banner({ tone, icon: Icon, children }: { tone: 'info' | 'success'; icon: LucideIcon; children: ReactNode }) {
  const cls = tone === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-blue-200 bg-blue-50 text-blue-700';
  return (
    <div className={cn('flex items-center gap-2.5 rounded-[11px] border px-3.5 py-3 text-[12.5px]', cls)}>
      <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={2} />
      <span>{children}</span>
    </div>
  );
}

/** TR binlik/ondalık güvenli sayı ayrıştırma. */
function num(raw: string, fallback = 0): number {
  const n = parseDecimalFlexible(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** Tam sayı alanlar (gün/adet) için TR-güvenli ayrıştırma; boş → null. MaterialForm.optionalIntString ile aynı semantik. */
function intOrNull(raw: string): number | null {
  const t = raw.trim();
  if (t === '') return null;
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? n : null;
}

interface SupplierRow {
  partnerId: string;
  name: string;
  code: string;
  primary: boolean;
}

export default function MaterialCreateWizard() {
  const router = useRouter();

  const [step, setStep] = useState<StepId>('general');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [saved, setSaved] = useState(false);
  const [savedNo, setSavedNo] = useState('');

  // Genel
  const [matType, setMatType] = useState<MatType>('raw_material');
  const [matNo, setMatNo] = useState('');
  const [manualNo, setManualNo] = useState(false);
  const [procurementType, setProcurementType] = useState('purchase');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [materialGroupId, setMaterialGroupId] = useState('');
  const [brand, setBrand] = useState('');
  const [gtin, setGtin] = useState('');
  const [description, setDescription] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [allBranches, setAllBranches] = useState(true);
  const [branchSel, setBranchSel] = useState<Set<string>>(new Set());
  const [defaultWarehouseId, setDefaultWarehouseId] = useState('');
  const [abcClass, setAbcClass] = useState('');

  // Stok & Fiyat
  const [purchasePrice, setPurchasePrice] = useState('');
  const [salesPrice, setSalesPrice] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [fStock, setFStock] = useState(true);
  const [fNegative, setFNegative] = useState(false);
  const [fLot, setFLot] = useState(false);
  const [fSerial, setFSerial] = useState(false);
  const [minStock, setMinStock] = useState('0');
  const [criticalStock, setCriticalStock] = useState('0');
  const [maxStock, setMaxStock] = useState('0');
  const [reorderQty, setReorderQty] = useState('');
  const [leadTime, setLeadTime] = useState('');

  // Vergi & Muhasebe
  const [vatRate, setVatRate] = useState('20');
  const [purchaseVat, setPurchaseVat] = useState('');
  const [salesVat, setSalesVat] = useState('');
  const [otv, setOtv] = useState('0');
  const [otvCode, setOtvCode] = useState('');
  const [withholding, setWithholding] = useState('');
  const [glAccount, setGlAccount] = useState('');
  const [gtip, setGtip] = useState('');

  // Tedarikçi atamaları — malzeme kaydıyla birlikte material_supplier API'ye yazılır.
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<PartnerResponse[]>([]);
  const [pick, setPick] = useState('');

  // Diğer
  const [weightNet, setWeightNet] = useState('');
  const [weightGross, setWeightGross] = useState('');
  const [volume, setVolume] = useState('');
  const [packageType, setPackageType] = useState('');
  const [width, setWidth] = useState('');
  const [length, setLength] = useState('');
  const [height, setHeight] = useState('');
  const [unitsPerPackage, setUnitsPerPackage] = useState('');
  const [fQuality, setFQuality] = useState(false);
  const [fCert, setFCert] = useState(false);
  const [fHazardous, setFHazardous] = useState(false);
  const [fExpiry, setFExpiry] = useState(false);
  const [shelfLife, setShelfLife] = useState('');
  const [countryOfOrigin, setCountryOfOrigin] = useState('TR');
  const [storageConditions, setStorageConditions] = useState('');

  // Referans verisi
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [groups, setGroups] = useState<MaterialGroupResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [u, g, b, w, sup] = await Promise.all([
          listUnitsOfMeasure(),
          listMaterialGroups(),
          listBranches(),
          listWarehouses(false),
          getSuppliers(),
        ]);
        if (!alive) return;
        const activeUnits = u.filter((x) => x.is_active);
        setUnits(activeUnits);
        setGroups(g.filter((x) => x.is_active));
        setBranches(b.filter((x) => x.is_active));
        setWarehouses(w);
        setSupplierOptions(sup.filter((x) => x.status === 'ACTIVE'));
        const adet = activeUnits.find((x) => /adet/i.test(x.name) || x.code?.toUpperCase() === 'ADET');
        setBaseUnitId((prev) => prev || adet?.id || activeUnits[0]?.id || '');
      } catch {
        /* referans verisi yüklenemese de form çalışır */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const activeIdx = STEPS.findIndex((s) => s.id === step);
  const isService = matType === 'service';
  const isLast = activeIdx === STEPS.length - 1;
  const grossSales = useMemo(() => {
    const base = num(salesPrice);
    return base * (1 + num(vatRate) / 100);
  }, [salesPrice, vatRate]);

  function go(i: number) {
    const n = Math.min(STEPS.length - 1, Math.max(0, i));
    setStep(STEPS[n].id);
  }
  async function suggest() {
    try {
      const next = await getNextMaterialNumber(materialTypeToNumberCategory(matType));
      setMatNo(next);
    } catch {
      setFormError('Sıradaki numara alınamadı. Numarayı manuel girebilirsiniz.');
    }
  }
  function toggleBranch(id: string) {
    setBranchSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function addSupplier() {
    if (!pick) return;
    const p = supplierOptions.find((o) => o.id === pick);
    setPick('');
    if (!p) return;
    setSuppliers((s) =>
      s.some((x) => x.partnerId === p.id)
        ? s
        : [...s, { partnerId: p.id, name: partnerDisplayName(p), code: p.code, primary: s.length === 0 }],
    );
  }
  function removeSupplier(i: number) {
    setSuppliers((s) => {
      const next = s.filter((_, j) => j !== i);
      // Birincil tedarikçi kaldırıldıysa ilk kalanı birincil yap.
      if (next.length > 0 && !next.some((x) => x.primary)) next[0] = { ...next[0], primary: true };
      return next;
    });
  }
  function setPrimarySupplier(i: number) {
    setSuppliers((s) => s.map((x, j) => ({ ...x, primary: j === i })));
  }

  async function doSave() {
    setFormError('');
    if (!name.trim()) {
      setFormError('Malzeme adı zorunludur.');
      setStep('general');
      return;
    }
    if (!baseUnitId) {
      setFormError('Temel birim zorunludur.');
      setStep('general');
      return;
    }

    setSubmitting(true);
    try {
      let number = matNo.trim();
      if (!number) {
        try {
          number = await getNextMaterialNumber(materialTypeToNumberCategory(matType));
        } catch {
          setFormError('Malzeme numarası oluşturulamadı. Lütfen elle girin.');
          setStep('general');
          setSubmitting(false);
          return;
        }
      }

      const payload: MaterialCreatePayload = {
        material_number: number,
        name: name.trim(),
        short_name: shortName.trim() || null,
        description: description.trim() || null,
        material_type: matType,
        material_group_id: materialGroupId || null,
        procurement_type: procurementType,
        // Tek birim: stok birimi de temel birimdir.
        base_unit_of_measure_id: baseUnitId,
        stock_unit_of_measure_id: baseUnitId,
        purchase_price: num(purchasePrice),
        sales_price: num(salesPrice),
        currency: currency || 'TRY',
        brand: brand.trim() || null,
        gtin: gtin.trim() || null,
        vat_rate: num(vatRate),
        purchase_vat_rate: purchaseVat === '' ? null : num(purchaseVat),
        sales_vat_rate: salesVat === '' ? null : num(salesVat),
        special_consumption_tax_rate: num(otv),
        special_consumption_tax_code: otvCode || null,
        withholding_tax_code: withholding || null,
        gl_account_code: glAccount.trim() || null,
        customs_tariff_number: gtip.trim() || null,
        stock_management_enabled: !isService && fStock,
        allow_negative_stock: fNegative,
        batch_tracking_enabled: fLot,
        serial_tracking_enabled: fSerial,
        min_stock_level: num(minStock),
        critical_stock_level: num(criticalStock),
        max_stock_level: num(maxStock),
        reorder_quantity: reorderQty.trim() === '' ? null : num(reorderQty),
        lead_time_days: intOrNull(leadTime),
        is_active: true,
        all_branches: allBranches,
        branch_ids: allBranches ? [] : Array.from(branchSel),
        default_warehouse_id: defaultWarehouseId || null,
        abc_class: abcClass || null,
        weight_net: weightNet.trim() === '' ? null : num(weightNet),
        weight_gross: weightGross.trim() === '' ? null : num(weightGross),
        volume: volume.trim() === '' ? null : num(volume),
        length: length.trim() === '' ? null : num(length),
        width: width.trim() === '' ? null : num(width),
        height: height.trim() === '' ? null : num(height),
        package_type: packageType || null,
        units_per_package: intOrNull(unitsPerPackage),
        quality_inspection_required: fQuality,
        certificate_required: fCert,
        hazardous_material: fHazardous,
        expiry_tracking_enabled: fExpiry,
        shelf_life_days: intOrNull(shelfLife),
        country_of_origin: countryOfOrigin || null,
        storage_conditions: storageConditions || null,
      };

      const created = await createMaterial(payload);
      // Tedarikçi atamaları malzeme kaydından sonra yazılır (material_supplier API).
      // Malzeme zaten oluştuğu için bir atama başarısız olursa kaydı geri almayız; sadece uyarırız.
      const failedSuppliers: string[] = [];
      for (const s of suppliers) {
        try {
          await createMaterialSupplier(created.id, { partner_id: s.partnerId, is_preferred: s.primary });
        } catch {
          failedSuppliers.push(s.name);
        }
      }
      setSavedNo(created.material_number || number);
      setSaved(true);
      if (failedSuppliers.length > 0) {
        setFormError(
          `Malzeme kaydedildi ancak şu tedarikçiler atanamadı: ${failedSuppliers.join(', ')}. ` +
            'Düzenleme ekranındaki Tedarikçiler sekmesinden ekleyebilirsiniz.',
        );
      }
      setTimeout(() => router.push('/dashboard/materials/liste'), 1400);
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
      setSubmitting(false);
    }
  }

  const matNoHint = manualNo ? 'Manuel giriş — benzersiz olmalı.' : 'Türe göre otomatik öneri';

  return (
    <FullscreenWizardShell>
      {/* ── Başlık ── */}
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/dashboard/materials/liste"
          className="inline-flex items-center gap-1.5 rounded-[9px] border border-border bg-white px-3 py-1.5 text-[12.5px] text-text-body transition hover:border-primary hover:text-primary"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Geri
        </Link>
        <div className="min-w-[200px] flex-1">
          <h1 className="text-[22px] font-semibold tracking-[-0.3px] text-text-heading">Malzeme Yarat</h1>
          <p className="mt-0.5 text-[12.5px] text-text-muted">Malzeme &amp; Stok · Yeni Malzeme Kartı</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link
            href="/dashboard/materials/liste"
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
            <b>Malzeme oluşturuldu.</b> {savedNo} numaralı kart kaydedildi. Listeye yönlendiriliyorsunuz…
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
                  {state === 'done' ? <Check className="h-3.5 w-3.5" strokeWidth={2.6} /> : <Icon className="h-3.5 w-3.5" strokeWidth={2} />}
                </span>
                {st.label}
              </button>
              {i < STEPS.length - 1 && <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />}
            </div>
          );
        })}
      </div>

      {/* ── STEP 1: GENEL ── */}
      {step === 'general' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Tanımlama" subtitle="Malzeme türü ve temel kimlik bilgileri">
            <div className="flex flex-col gap-4">
              <Field label="Malzeme Türü" required>
                <div className="flex flex-wrap gap-2">
                  {TYPES.map((t) => {
                    const on = matType === t.value;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => setMatType(t.value)}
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
                <Field label="Malzeme No" required hint={matNoHint}>
                  <div className="flex gap-2">
                    <input
                      className={monoInputClass}
                      placeholder="Otomatik atanır"
                      value={matNo}
                      disabled={!manualNo}
                      onChange={(e) => setMatNo(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => void suggest()}
                      title="Sıradaki numarayı öner"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-border bg-white text-text-body transition hover:border-primary hover:text-primary"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <label className="mt-0.5 inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-text-muted">
                    <input
                      type="checkbox"
                      checked={manualNo}
                      onChange={() => setManualNo((v) => !v)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    Numarayı manuel gir
                  </label>
                </Field>
                <Field label="Tedarik Tipi" required>
                  <select className={selectClass} value={procurementType} onChange={(e) => setProcurementType(e.target.value)}>
                    {PROCUREMENT.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Malzeme Adı" required className="sm:col-span-2">
                  <input className={inputClass} placeholder="Örn. Soğuk Haddelenmiş Sac 2mm" value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Kısa Ad">
                  <input className={inputClass} placeholder="Liste / etikette görünür" value={shortName} onChange={(e) => setShortName(e.target.value)} />
                </Field>
                <Field label="Malzeme Grubu">
                  <select className={selectClass} value={materialGroupId} onChange={(e) => setMaterialGroupId(e.target.value)}>
                    <option value="">Grup seçin…</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Marka">
                  <input className={inputClass} placeholder="Örn. Erdemir" value={brand} onChange={(e) => setBrand(e.target.value)} />
                </Field>
                <Field label="GTIN / Barkod">
                  <div className="flex gap-2">
                    <input className={monoInputClass} placeholder="869…" value={gtin} onChange={(e) => setGtin(e.target.value)} />
                    <button
                      type="button"
                      title="Barkod tara"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-border bg-white text-text-body"
                    >
                      <ScanLine className="h-3.5 w-3.5" />
                    </button>
                  </div>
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
                  <textarea rows={3} className={textareaClass} placeholder="Malzeme hakkında notlar, teknik özellikler…" value={description} onChange={(e) => setDescription(e.target.value)} />
                </Field>
              </div>
            </div>
          </Card>

          <Card title="Birim" subtitle={isService ? 'Hizmet için stok birimi kullanılmaz' : 'Stok ve işlemlerde kullanılan temel ölçü birimi'}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Temel Birim" required>
                <select className={selectClass} value={baseUnitId} onChange={(e) => setBaseUnitId(e.target.value)}>
                  <option value="">Seçiniz</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card title="Görsel & Kapsam" subtitle="Kart görseli, şube kapsamı ve varsayılan depo">
            <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
              <div className="flex min-h-[168px] flex-col items-center justify-center gap-2.5 rounded-xl border-[1.5px] border-dashed border-border bg-slate-50 p-[18px] text-center">
                <div className="grid h-14 w-14 place-items-center rounded-xl border border-border-soft bg-white text-text-muted">
                  <Plus className="h-5 w-5" strokeWidth={1.7} />
                </div>
                <div>
                  <div className="text-[13px] font-semibold text-text-body">Görsel sürükleyin</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">JPG/PNG/WEBP · max 5 MB · min 64×64</div>
                </div>
                <span className="inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border border-border bg-white px-3 py-1.5 text-[12px] font-semibold text-text-body">
                  <Plus className="h-3.5 w-3.5" />
                  Dosya seç
                </span>
              </div>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <label className={labelClass}>Şube Kapsamı</label>
                  <ToggleRow
                    icon={Boxes}
                    title="Tüm şubeler"
                    sub="Malzeme her şubede tanımlı olsun"
                    checked={allBranches}
                    onChange={() => setAllBranches((v) => !v)}
                  />
                  {!allBranches && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {branches.length === 0 ? (
                        <span className="text-[12px] text-text-muted">Şube tanımı yok.</span>
                      ) : (
                        branches.map((b) => {
                          const on = branchSel.has(b.id);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => toggleBranch(b.id)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition',
                                on ? 'border-primary bg-primary-soft text-primary-strong' : 'border-border bg-white text-text-body hover:border-slate-300',
                              )}
                            >
                              {b.code} — {b.name}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Varsayılan Depo">
                    <select className={selectClass} value={defaultWarehouseId} onChange={(e) => setDefaultWarehouseId(e.target.value)}>
                      <option value="">Depo seçin…</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="ABC Sınıfı" hint="Stok değer önceliği">
                    <select className={selectClass} value={abcClass} onChange={(e) => setAbcClass(e.target.value)}>
                      {ABC_OPTIONS.map((a) => (
                        <option key={a || 'none'} value={a}>
                          {a || '—'}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 2: STOK & FİYAT ── */}
      {step === 'stock' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Fiyatlandırma" subtitle="Liste alış ve satış fiyatları">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Alış Fiyatı">
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-text-muted">₺</span>
                  <input className={cn(monoInputClass, 'pl-7 text-right')} placeholder="0,00" value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
                </div>
              </Field>
              <Field
                label="Satış Fiyatı"
                hint={salesPrice.trim() ? `KDV dahil ≈ ₺${grossSales.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : undefined}
              >
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-text-muted">₺</span>
                  <input className={cn(monoInputClass, 'pl-7 text-right')} placeholder="0,00" value={salesPrice} onChange={(e) => setSalesPrice(e.target.value)} />
                </div>
              </Field>
              <Field label="Para Birimi">
                <select className={selectClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card title="Stok Yönetimi" subtitle={isService ? 'Hizmet kartlarında stok takibi kapalıdır' : 'İzleme yöntemi ve seviye eşikleri'}>
            <div className="mb-4 grid gap-2.5 sm:grid-cols-2">
              <ToggleRow icon={Boxes} title="Stok yönetimi" sub="Hareketler stok bakiyesini etkiler" checked={fStock} onChange={() => setFStock((v) => !v)} />
              <ToggleRow icon={RefreshCw} title="Negatif stoğa izin ver" sub="Bakiye eksiye düşebilir" tone="warning" checked={fNegative} onChange={() => setFNegative((v) => !v)} />
              <ToggleRow icon={Layers} title="Parti (lot) takibi" sub="Mal kabulde parti no zorunlu" checked={fLot} onChange={() => setFLot((v) => !v)} />
              <ToggleRow icon={ScanLine} title="Seri no takibi" sub="Her birim benzersiz seri" checked={fSerial} onChange={() => setFSerial((v) => !v)} />
            </div>
            <div className={cn('grid gap-4 sm:grid-cols-2 lg:grid-cols-5', !fStock && 'pointer-events-none opacity-50')}>
              <Field label="Min. Stok">
                <input className={cn(monoInputClass, 'text-right')} value={minStock} onChange={(e) => setMinStock(e.target.value)} />
              </Field>
              <Field label="Kritik Stok" hint="Uyarı eşiği">
                <input className={cn(monoInputClass, 'text-right')} value={criticalStock} onChange={(e) => setCriticalStock(e.target.value)} />
              </Field>
              <Field label="Maks. Stok">
                <input className={cn(monoInputClass, 'text-right')} value={maxStock} onChange={(e) => setMaxStock(e.target.value)} />
              </Field>
              <Field label="Yeniden Sipariş Mik.">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={reorderQty} onChange={(e) => setReorderQty(e.target.value)} />
              </Field>
              <Field label="Tedarik Süresi (gün)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={leadTime} onChange={(e) => setLeadTime(e.target.value)} />
              </Field>
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 3: VERGİ & MUHASEBE ── */}
      {step === 'tax' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Vergi" subtitle="KDV, ÖTV ve tevkifat tanımları (Türkiye)">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="KDV Oranı" required>
                <select className={selectClass} value={vatRate} onChange={(e) => setVatRate(e.target.value)}>
                  {VAT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Alış KDV" hint="Boşsa genel KDV">
                <select className={selectClass} value={purchaseVat} onChange={(e) => setPurchaseVat(e.target.value)}>
                  {VAT_SUB_OPTIONS.map((o) => (
                    <option key={o.value || 'gen'} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Satış KDV" hint="Boşsa genel KDV">
                <select className={selectClass} value={salesVat} onChange={(e) => setSalesVat(e.target.value)}>
                  {VAT_SUB_OPTIONS.map((o) => (
                    <option key={o.value || 'gen'} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="ÖTV (%)">
                <input className={cn(monoInputClass, 'text-right')} value={otv} onChange={(e) => setOtv(e.target.value)} />
              </Field>
              <Field
                label="ÖTV Vergi Türü Kodu (GİB)"
                hint={Number(parseDecimalFlexible(otv) ?? 0) > 0 && !otvCode ? 'ÖTV oranı girildi; kod da seçilmeli' : undefined}
              >
                <select className={selectClass} value={otvCode} onChange={(e) => setOtvCode(e.target.value)}>
                  <option value="">Yok</option>
                  {OTV_CODE_OPTIONS.map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.code} — {o.name} ({o.list_label})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tevkifat Kodu" className="sm:col-span-2">
                <select className={selectClass} value={withholding} onChange={(e) => setWithholding(e.target.value)}>
                  {WITHHOLDING.map((o) => (
                    <option key={o.value || 'none'} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card title="Muhasebe" subtitle="Genel muhasebe (GL) eşlemesi">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Muhasebe Hesap Kodu" hint="Stok GL hesabı">
                <input className={monoInputClass} placeholder="153.01.001" value={glAccount} onChange={(e) => setGlAccount(e.target.value)} />
              </Field>
              <Field label="Gümrük Tarife No (GTİP)">
                <input className={monoInputClass} placeholder="7209.16.90.00.00" value={gtip} onChange={(e) => setGtip(e.target.value)} />
              </Field>
            </div>
          </Card>
        </div>
      )}

      {/* ── STEP 4: TEDARİKÇİ ── */}
      {step === 'suppliers' && (
        <Card title="Tedarikçi Atamaları" subtitle="Bu malzemeyi tedarik eden cariler">
          <div className="mb-2 flex justify-end">
            <span className="inline-flex h-[22px] items-center rounded-full bg-primary-soft px-2.5 text-[11.5px] font-semibold text-primary-strong">
              {suppliers.length} tedarikçi
            </span>
          </div>
          <div className="mb-3.5 flex flex-wrap gap-2.5">
            <div className="min-w-[220px] flex-1">
              <select className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">
                  {supplierOptions.length === 0 ? 'Tedarikçi rolünde cari yok' : 'Tedarikçi seçin…'}
                </option>
                {supplierOptions
                  .filter((o) => !suppliers.some((x) => x.partnerId === o.id))
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {partnerDisplayName(o)} · {o.code}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="button"
              onClick={addSupplier}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-[13px] font-medium text-text-body transition hover:border-primary hover:text-primary"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Ekle
            </button>
          </div>
          {suppliers.length > 0 ? (
            <div className="flex flex-col overflow-hidden rounded-xl border border-border-soft">
              {suppliers.map((r, i) => (
                <div
                  key={`${r.name}-${i}`}
                  className={cn('flex items-center gap-3 px-3.5 py-3', i < suppliers.length - 1 && 'border-b border-border-soft', i % 2 === 1 ? 'bg-slate-50' : 'bg-white')}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-[12px] font-bold text-primary-strong">
                    {r.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-text-heading">{r.name}</div>
                    <div className="font-mono text-[11.5px] text-text-muted">Kod: {r.code}</div>
                  </div>
                  {r.primary ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Birincil
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPrimarySupplier(i)}
                      className="inline-flex items-center rounded-full border border-border bg-white px-2.5 py-1 text-[11.5px] font-medium text-text-muted transition hover:border-primary hover:text-primary"
                    >
                      Birincil yap
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeSupplier(i)}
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
              <div className="text-[13px] font-semibold text-text-heading">Henüz tedarikçi yok</div>
              <div className="mt-1 text-[12px] text-text-muted">Yukarıdan bir cari seçerek tedarikçi ekleyin (opsiyonel).</div>
            </div>
          )}
          <p className="mt-3 text-[11.5px] text-slate-400">Eklenen tedarikçiler malzeme kaydıyla birlikte oluşturulur. Detaylı koşulları (fiyat, vade, min. sipariş) düzenleme ekranındaki Tedarikçiler sekmesinden girebilirsiniz.</p>
        </Card>
      )}

      {/* ── STEP 5: DİĞER ── */}
      {step === 'other' && (
        <div className="flex flex-col gap-3.5">
          <Card title="Fiziksel Özellikler" subtitle="Ağırlık, hacim ve ambalaj">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Net Ağırlık (kg)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={weightNet} onChange={(e) => setWeightNet(e.target.value)} />
              </Field>
              <Field label="Brüt Ağırlık (kg)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={weightGross} onChange={(e) => setWeightGross(e.target.value)} />
              </Field>
              <Field label="Hacim (m³)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={volume} onChange={(e) => setVolume(e.target.value)} />
              </Field>
              <Field label="Paket Tipi">
                <select className={selectClass} value={packageType} onChange={(e) => setPackageType(e.target.value)}>
                  {PACKAGE_TYPES.map((p) => (
                    <option key={p.value || 'none'} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="En (cm)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={width} onChange={(e) => setWidth(e.target.value)} />
              </Field>
              <Field label="Boy (cm)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={length} onChange={(e) => setLength(e.target.value)} />
              </Field>
              <Field label="Yükseklik (cm)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={height} onChange={(e) => setHeight(e.target.value)} />
              </Field>
              <Field label="Koli İçi Adet">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" value={unitsPerPackage} onChange={(e) => setUnitsPerPackage(e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card title="Kalite & Saklama" subtitle="Muayene, sertifika ve raf ömrü">
            <div className="mb-4 grid gap-2.5 sm:grid-cols-2">
              <ToggleRow icon={ShieldCheck} title="Kalite muayenesi" sub="Mal kabulde muayene şart" checked={fQuality} onChange={() => setFQuality((v) => !v)} />
              <ToggleRow icon={FileText} title="Sertifika zorunlu" sub="Parti sertifikası istenir" checked={fCert} onChange={() => setFCert((v) => !v)} />
              <ToggleRow icon={Info} title="Tehlikeli madde" sub="ADR / GBF kuralları" tone="danger" checked={fHazardous} onChange={() => setFHazardous((v) => !v)} />
              <ToggleRow icon={Clock} title="SKT (raf ömrü) takibi" sub="Son kullanma tarihi izlenir" tone="warning" checked={fExpiry} onChange={() => setFExpiry((v) => !v)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Raf Ömrü (gün)">
                <input className={cn(monoInputClass, 'text-right')} placeholder="—" disabled={!fExpiry} value={shelfLife} onChange={(e) => setShelfLife(e.target.value)} />
              </Field>
              <Field label="Menşe Ülke">
                <select className={selectClass} value={countryOfOrigin} onChange={(e) => setCountryOfOrigin(e.target.value)}>
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Saklama Koşulu">
                <select className={selectClass} value={storageConditions} onChange={(e) => setStorageConditions(e.target.value)}>
                  {STORAGE_OPTIONS.map((s) => (
                    <option key={s || 'none'} value={s}>
                      {s || '—'}
                    </option>
                  ))}
                </select>
              </Field>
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
