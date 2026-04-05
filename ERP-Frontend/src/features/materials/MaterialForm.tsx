'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Dices, Layers, Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import {
  BOM_VIEW,
  MATERIAL_CREATE,
  MATERIAL_UPDATE,
  MATERIAL_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { listBomsByMaterial } from '@/features/bom/services/bomApi';
import {
  createMaterial,
  getNextMaterialNumber,
  patchMaterial,
} from '@/features/materials/services/materialApi';
import { listMaterialGroups } from '@/features/materials/services/materialGroupApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import type {
  APIResponse,
  BomHeaderResponse,
  MaterialGroupResponse,
  MaterialResponse,
  PartnerResponse,
  TurkeyVatRateOption,
  UnitOfMeasureResponse,
} from '@/types';
import type { AxiosError } from 'axios';
import { cn } from '@/utils/cn';

const MATERIAL_TYPES = [
  { value: 'raw_material', label: 'Hammadde' },
  { value: 'semi_finished', label: 'Yarı mamul' },
  { value: 'finished_good', label: 'Mamul' },
  { value: 'trading_good', label: 'Ticari mal' },
  { value: 'service', label: 'Hizmet' },
] as const;

const PROCUREMENT_TYPES = [
  { value: 'purchase', label: 'Satınalma' },
  { value: 'production', label: 'Üretim' },
  { value: 'both', label: 'Her ikisi' },
  { value: 'none', label: 'Yok' },
] as const;

export type MaterialFormTabId = 'general' | 'stock' | 'migration' | 'suppliers' | 'bom';

type TabId = MaterialFormTabId;

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

const FALLBACK_TURKEY_VAT_OPTIONS: TurkeyVatRateOption[] = [
  { rate_percent: '0', label: '%0 — İstisna / sıfır oran' },
  { rate_percent: '1', label: '%1 — Temel gıda, kitap, bazı mal ve hizmetler' },
  { rate_percent: '10', label: '%10 — İndirimli oran' },
  { rate_percent: '20', label: '%20 — Genel oran' },
];

function canonicalVatRateKey(raw: string): string {
  const n = Number(raw.trim());
  return Number.isFinite(n) ? String(n) : raw.trim();
}

function numFromApi(v: string | null | undefined, fallback = '0'): string {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : fallback;
}

export type MaterialFormProps = {
  mode: 'create' | 'edit';
  materialId?: string;
  initialMaterial?: MaterialResponse | null;
  readOnly?: boolean;
  /** URL veya üst sayfadan (örn. `?tab=bom`) sekme seçimi */
  initialTab?: MaterialFormTabId;
  onSaved?: () => void;
};

export default function MaterialForm({
  mode,
  materialId,
  initialMaterial,
  readOnly = false,
  initialTab,
  onSaved,
}: MaterialFormProps) {
  const router = useRouter();
  const { hasAllPermissions } = usePermissions();
  const canCreate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_CREATE]);
  const canUpdate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_UPDATE]);
  const canViewBom = hasAllPermissions([BOM_VIEW]);
  const isReadOnly = readOnly || (mode === 'edit' && !canUpdate);

  const [tab, setTab] = useState<TabId>(() => initialTab ?? 'general');

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [groups, setGroups] = useState<MaterialGroupResponse[]>([]);
  const [supplierCatalog, setSupplierCatalog] = useState<PartnerResponse[]>([]);
  const [vatRateOptions, setVatRateOptions] = useState<TurkeyVatRateOption[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [nextBusy, setNextBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [materialNumber, setMaterialNumber] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [description, setDescription] = useState('');
  const [materialType, setMaterialType] = useState<string>('finished_good');
  const [procurementType, setProcurementType] = useState<string>('purchase');
  const [materialGroupId, setMaterialGroupId] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [purchaseUnitId, setPurchaseUnitId] = useState('');
  const [salesUnitId, setSalesUnitId] = useState('');
  const [stockUnitId, setStockUnitId] = useState('');
  const [gtin, setGtin] = useState('');
  const [glAccountCode, setGlAccountCode] = useState('');
  const [vatRate, setVatRate] = useState('20');
  const [otvRate, setOtvRate] = useState('0');
  const [withholdingCode, setWithholdingCode] = useState('');

  const [purchasePrice, setPurchasePrice] = useState('0');
  const [salesPrice, setSalesPrice] = useState('0');
  const [currency, setCurrency] = useState('TRY');
  const [stockManagement, setStockManagement] = useState(true);
  const [allowNegative, setAllowNegative] = useState(false);
  const [batchTracking, setBatchTracking] = useState(false);
  const [serialTracking, setSerialTracking] = useState(false);
  const [minStock, setMinStock] = useState('0');
  const [maxStock, setMaxStock] = useState('0');
  const [criticalStock, setCriticalStock] = useState('0');
  const [reorderQty, setReorderQty] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [legacyNumber, setLegacyNumber] = useState('');
  const [sourceSystem, setSourceSystem] = useState('');
  const [migrationNotes, setMigrationNotes] = useState('');

  const [assignedSuppliers, setAssignedSuppliers] = useState<PartnerResponse[]>([]);
  const [supplierPickId, setSupplierPickId] = useState('');
  const [bomList, setBomList] = useState<BomHeaderResponse[]>([]);
  const [bomLoading, setBomLoading] = useState(false);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [u, g, s, vat] = await Promise.all([
        listUnitsOfMeasure(),
        listMaterialGroups(),
        getSuppliers(),
        listTurkeyVatRates().catch(() => []),
      ]);
      setUnits(u);
      setGroups(g);
      setSupplierCatalog(s);
      setVatRateOptions(vat.length ? vat : FALLBACK_TURKEY_VAT_OPTIONS);
    } catch {
      /* interceptor */
      setVatRateOptions(FALLBACK_TURKEY_VAT_OPTIONS);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (mode !== 'edit' || !initialMaterial) return;
    const m = initialMaterial;
    setMaterialNumber(m.material_number);
    setName(m.name);
    setShortName(m.short_name ?? '');
    setDescription(m.description ?? '');
    setMaterialType(m.material_type);
    setProcurementType(m.procurement_type);
    setMaterialGroupId(m.material_group_id ?? '');
    setBaseUnitId(m.base_unit_of_measure_id);
    setPurchaseUnitId(m.purchase_unit_of_measure_id ?? '');
    setSalesUnitId(m.sales_unit_of_measure_id ?? '');
    setStockUnitId(m.stock_unit_of_measure_id ?? '');
    setGtin(m.gtin ?? '');
    setGlAccountCode(m.gl_account_code ?? '');
    setVatRate(canonicalVatRateKey(numFromApi(m.vat_rate, '20')));
    setOtvRate(numFromApi(m.special_consumption_tax_rate, '0'));
    setWithholdingCode(m.withholding_tax_code ?? '');
    setPurchasePrice(numFromApi(m.purchase_price, '0'));
    setSalesPrice(numFromApi(m.sales_price, '0'));
    setCurrency(m.currency || 'TRY');
    setStockManagement(m.stock_management_enabled);
    setAllowNegative(m.allow_negative_stock);
    setBatchTracking(m.batch_tracking_enabled);
    setSerialTracking(m.serial_tracking_enabled);
    setMinStock(numFromApi(m.min_stock_level, '0'));
    setMaxStock(numFromApi(m.max_stock_level, '0'));
    setCriticalStock(numFromApi(m.critical_stock_level, '0'));
    setReorderQty(m.reorder_quantity != null ? numFromApi(m.reorder_quantity, '') : '');
    setLeadTimeDays(m.lead_time_days != null ? String(m.lead_time_days) : '');
    setIsActive(m.is_active);
    setLegacyNumber(m.legacy_material_number ?? '');
    setSourceSystem(m.source_system ?? '');
    setMigrationNotes(m.migration_notes ?? '');
  }, [mode, initialMaterial]);

  useEffect(() => {
    if (mode === 'create' && units.length && !baseUnitId) {
      setBaseUnitId(units[0]!.id);
    }
  }, [mode, units, baseUnitId]);

  useEffect(() => {
    if (mode !== 'edit' || !materialId || tab !== 'bom' || !canViewBom) return;
    let cancelled = false;
    setBomLoading(true);
    void listBomsByMaterial(materialId)
      .then((rows) => {
        if (!cancelled) setBomList(rows);
      })
      .catch(() => {
        if (!cancelled) setBomList([]);
      })
      .finally(() => {
        if (!cancelled) setBomLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, materialId, tab, canViewBom]);

  useEffect(() => {
    if (tab !== 'bom') return;
    if (!canViewBom) {
      setTab('general');
      return;
    }
    if (mode === 'edit' && !materialId) {
      setTab('general');
    }
  }, [tab, canViewBom, mode, materialId]);

  const isService = materialType === 'service';

  const vatSelectOptions = useMemo(() => {
    const base = vatRateOptions.length ? vatRateOptions : FALLBACK_TURKEY_VAT_OPTIONS;
    const keys = new Set(base.map((o) => canonicalVatRateKey(o.rate_percent)));
    const currentKey = canonicalVatRateKey(vatRate);
    if (currentKey && !keys.has(currentKey)) {
      return [
        {
          rate_percent: vatRate,
          label: `%${vatRate} — Kayıtlı (standart dışı); geçerli bir KDV seçin`,
        },
        ...base,
      ];
    }
    return base;
  }, [vatRateOptions, vatRate]);

  async function handleSuggestNumber() {
    if (isReadOnly || mode !== 'create') return;
    setNextBusy(true);
    setFormError('');
    try {
      const n = await getNextMaterialNumber();
      setMaterialNumber(n);
    } catch {
      setFormError('Sıradaki numara alınamadı.');
    } finally {
      setNextBusy(false);
    }
  }

  function addSupplierRow() {
    if (!supplierPickId) return;
    const p = supplierCatalog.find((x) => x.id === supplierPickId);
    if (!p || assignedSuppliers.some((x) => x.id === p.id)) return;
    setAssignedSuppliers((prev) => [...prev, p]);
    setSupplierPickId('');
  }

  function removeSupplierRow(id: string) {
    setAssignedSuppliers((prev) => prev.filter((x) => x.id !== id));
  }

  const tabs: { id: TabId; label: string }[] = useMemo(() => {
    const base: { id: TabId; label: string }[] = [
      { id: 'general', label: '1. Genel veriler' },
      { id: 'stock', label: '2. Stok ve fiyat' },
      { id: 'migration', label: '3. Migrasyon' },
      { id: 'suppliers', label: '4. Tedarikçi atama' },
    ];
    if (canViewBom) {
      base.push({ id: 'bom', label: '5. Ürün ağacı (BOM)' });
    }
    return base;
  }, [canViewBom]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');

    if (mode === 'create' && !canCreate) {
      setFormError('Oluşturma yetkiniz yok.');
      return;
    }
    if (mode === 'edit' && !canUpdate) {
      setFormError('Güncelleme yetkiniz yok.');
      return;
    }

    if (!materialNumber.trim() || !name.trim()) {
      setFormError('Malzeme numarası ve ad zorunludur.');
      return;
    }
    if (!baseUnitId) {
      setFormError('Temel ölçü birimi seçin.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'create') {
        const created = await createMaterial({
          material_number: materialNumber.trim(),
          name: name.trim(),
          short_name: shortName.trim() || undefined,
          description: description.trim() || undefined,
          material_type: materialType,
          material_group_id: materialGroupId || undefined,
          procurement_type: procurementType,
          base_unit_of_measure_id: baseUnitId,
          purchase_unit_of_measure_id: purchaseUnitId || undefined,
          sales_unit_of_measure_id: salesUnitId || undefined,
          stock_unit_of_measure_id: stockUnitId || undefined,
          purchase_price: Number(purchasePrice) || 0,
          sales_price: Number(salesPrice) || 0,
          currency: currency.trim().toUpperCase() || 'TRY',
          vat_rate: Number(vatRate) || 0,
          special_consumption_tax_rate: Number(otvRate) || 0,
          withholding_tax_code: withholdingCode.trim() || undefined,
          stock_management_enabled: isService ? false : stockManagement,
          batch_tracking_enabled: isService ? false : batchTracking,
          serial_tracking_enabled: isService ? false : serialTracking,
          allow_negative_stock: isService ? false : allowNegative,
          min_stock_level: Number(minStock) || 0,
          max_stock_level: Number(maxStock) || 0,
          critical_stock_level: Number(criticalStock) || 0,
          reorder_quantity: reorderQty.trim() === '' ? undefined : Number(reorderQty),
          lead_time_days: leadTimeDays.trim() === '' ? undefined : Number(leadTimeDays),
          gtin: gtin.trim() || undefined,
          gl_account_code: glAccountCode.trim() || undefined,
          is_active: isActive,
          legacy_material_number: legacyNumber.trim() || undefined,
          source_system: sourceSystem.trim() || undefined,
          migration_notes: migrationNotes.trim() || undefined,
        });
        setSuccess('Malzeme oluşturuldu.');
        if (tab === 'bom' && canViewBom) {
          router.replace(`/dashboard/materials/duzenle/${created.id}?tab=bom`);
          return;
        }
      } else if (materialId) {
        await patchMaterial(materialId, {
          name: name.trim(),
          short_name: shortName.trim() || null,
          description: description.trim() || null,
          material_group_id: materialGroupId || null,
          procurement_type: procurementType,
          purchase_unit_of_measure_id: purchaseUnitId || null,
          sales_unit_of_measure_id: salesUnitId || null,
          stock_unit_of_measure_id: stockUnitId || null,
          purchase_price: Number(purchasePrice) || 0,
          sales_price: Number(salesPrice) || 0,
          currency: currency.trim().toUpperCase() || 'TRY',
          vat_rate: Number(vatRate) || 0,
          special_consumption_tax_rate: Number(otvRate) || 0,
          withholding_tax_code: withholdingCode.trim() || null,
          stock_management_enabled: isService ? false : stockManagement,
          batch_tracking_enabled: isService ? false : batchTracking,
          serial_tracking_enabled: isService ? false : serialTracking,
          allow_negative_stock: isService ? false : allowNegative,
          min_stock_level: Number(minStock) || 0,
          max_stock_level: Number(maxStock) || 0,
          critical_stock_level: Number(criticalStock) || 0,
          reorder_quantity: reorderQty.trim() === '' ? null : Number(reorderQty),
          lead_time_days: leadTimeDays.trim() === '' ? null : Number(leadTimeDays),
          gtin: gtin.trim() || null,
          gl_account_code: glAccountCode.trim() || null,
          is_active: isActive,
          legacy_material_number: legacyNumber.trim() || null,
          source_system: sourceSystem.trim() || null,
          migration_notes: migrationNotes.trim() || null,
        });
        setSuccess('Malzeme güncellendi.');
      }
      onSaved?.();
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setFormError(axiosErr.response?.data?.message || 'İşlem tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  const showForm =
    (mode === 'create' && canCreate) || (mode === 'edit' && initialMaterial && hasAllPermissions([MATERIAL_VIEW]));

  if (!showForm) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        {mode === 'create'
          ? 'Malzeme oluşturmak için gerekli yetkilere sahip değilsiniz.'
          : 'Malzeme bilgisi yüklenemedi veya görüntüleme yetkiniz yok.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/materials"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">
            {mode === 'create' ? 'Yeni malzeme' : isReadOnly ? 'Malzeme (görüntüle)' : 'Malzeme düzenle'}
          </h1>
          <p className="mt-1 text-sm text-text-body">
            {mode === 'create'
              ? 'Tenant veritabanınıza yeni malzeme kartı ekleyin.'
              : `No: ${materialNumber} — ${materialTypeLabel(materialType)}`}
          </p>
        </div>
      </div>

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl bg-error/8 border border-error/20 px-4 py-3 text-sm text-error'
              : 'rounded-xl bg-primary/8 border border-primary/20 px-4 py-3 text-sm text-primary'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-full px-4 py-2 text-sm font-medium transition-colors',
              tab === t.id
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {tab === 'general' && (
          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-text-heading">Genel veriler</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-slate-800">Malzeme numarası</span>
                <div className="flex gap-2">
                  <Input
                    label=""
                    value={materialNumber}
                    onChange={(e) => setMaterialNumber(e.target.value)}
                    required
                    maxLength={40}
                    disabled={isReadOnly || mode === 'edit'}
                    className="flex-1"
                    aria-label="Malzeme numarası"
                  />
                  {mode === 'create' && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="shrink-0 px-3"
                      onClick={() => void handleSuggestNumber()}
                      disabled={isReadOnly || nextBusy}
                      title="Sıradaki numarayı öner"
                    >
                      {nextBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-text-muted">Düzenlemede numara değiştirilemez.</p>
              </div>
              <div />
              <Input
                label="Malzeme adı"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={200}
                disabled={isReadOnly}
              />
              <Input
                label="Kısa ad"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                maxLength={50}
                disabled={isReadOnly}
              />
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Malzeme türü</label>
                <select
                  className={selectClass}
                  value={materialType}
                  onChange={(e) => setMaterialType(e.target.value)}
                  disabled={isReadOnly || mode === 'edit'}
                >
                  {MATERIAL_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                {mode === 'edit' && (
                  <p className="text-xs text-text-muted">Tür oluşturma sonrası değiştirilemez.</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Tedarik türü</label>
                <select
                  className={selectClass}
                  value={procurementType}
                  onChange={(e) => setProcurementType(e.target.value)}
                  disabled={isReadOnly}
                >
                  {PROCUREMENT_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Malzeme grubu</label>
                <select
                  className={selectClass}
                  value={materialGroupId}
                  onChange={(e) => setMaterialGroupId(e.target.value)}
                  disabled={isReadOnly || loadingRefs}
                >
                  <option value="">— Seçin —</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Temel ölçü birimi</label>
                <select
                  className={selectClass}
                  value={baseUnitId}
                  onChange={(e) => setBaseUnitId(e.target.value)}
                  disabled={isReadOnly || loadingRefs || mode === 'edit'}
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </select>
                {mode === 'edit' && (
                  <p className="text-xs text-text-muted">Temel birim oluşturma sonrası değiştirilemez.</p>
                )}
              </div>
              <Input
                label="Barkod (GTIN)"
                value={gtin}
                onChange={(e) => setGtin(e.target.value)}
                maxLength={14}
                disabled={isReadOnly}
              />
              <Input
                label="Muhasebe hesap kodu"
                value={glAccountCode}
                onChange={(e) => setGlAccountCode(e.target.value)}
                maxLength={20}
                disabled={isReadOnly}
              />
              <div className="space-y-1.5">
                <label htmlFor="mat-vat" className="block text-sm font-semibold text-slate-800">
                  KDV (alış / satış)
                </label>
                <select
                  id="mat-vat"
                  className={selectClass}
                  value={vatRate}
                  onChange={(e) => setVatRate(e.target.value)}
                  disabled={isReadOnly || loadingRefs}
                >
                  {vatSelectOptions.map((o) => (
                    <option key={`${o.rate_percent}-${o.label}`} value={o.rate_percent}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-text-muted">Türkiye standart KDV dilimleri; yalnızca listedekiler kaydedilir.</p>
              </div>
              <div />
              <Input
                label="ÖTV %"
                type="number"
                step="0.01"
                value={otvRate}
                onChange={(e) => setOtvRate(e.target.value)}
                disabled={isReadOnly}
              />
              <Input
                label="Tevkifat kodu"
                value={withholdingCode}
                onChange={(e) => setWithholdingCode(e.target.value)}
                maxLength={10}
                disabled={isReadOnly}
              />
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="mat-desc" className="block text-sm font-semibold text-slate-800">
                  Uzun açıklama
                </label>
                <textarea
                  id="mat-desc"
                  className="block w-full min-h-[100px] px-4 py-2 rounded-xl border border-border bg-white text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={4000}
                  disabled={isReadOnly}
                />
              </div>
            </div>
          </Card>
        )}

        {tab === 'stock' && (
          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-6">
            <h2 className="text-lg font-semibold text-text-heading">Stok ve fiyat</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Alış fiyatı"
                type="number"
                step="0.0001"
                min="0"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                disabled={isReadOnly}
              />
              <Input
                label="Satış fiyatı"
                type="number"
                step="0.0001"
                min="0"
                value={salesPrice}
                onChange={(e) => setSalesPrice(e.target.value)}
                disabled={isReadOnly}
              />
              <Input
                label="Para birimi"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                maxLength={3}
                disabled={isReadOnly}
              />
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2 text-sm text-text-heading">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    disabled={isReadOnly}
                  />
                  Kayıt aktif
                </label>
              </div>
            </div>
            <div className="border-t border-border pt-4 space-y-3">
              <p className="text-sm font-semibold text-slate-800">Stok kontrol</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm text-text-heading">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    checked={isService ? false : stockManagement}
                    onChange={(e) => setStockManagement(e.target.checked)}
                    disabled={isReadOnly || isService}
                  />
                  Stok yönetimi
                </label>
                <label className="flex items-center gap-2 text-sm text-text-heading">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    checked={isService ? false : allowNegative}
                    onChange={(e) => setAllowNegative(e.target.checked)}
                    disabled={isReadOnly || isService}
                  />
                  Negatif stoka izin ver
                </label>
                <label className="flex items-center gap-2 text-sm text-text-heading">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    checked={isService ? false : batchTracking}
                    onChange={(e) => setBatchTracking(e.target.checked)}
                    disabled={isReadOnly || isService}
                  />
                  Parti takibi
                </label>
                <label className="flex items-center gap-2 text-sm text-text-heading">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    checked={isService ? false : serialTracking}
                    onChange={(e) => setSerialTracking(e.target.checked)}
                    disabled={isReadOnly || isService}
                  />
                  Seri takibi
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Min stok"
                  type="number"
                  step="0.0001"
                  min="0"
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                  disabled={isReadOnly || isService}
                />
                <Input
                  label="Maks stok"
                  type="number"
                  step="0.0001"
                  min="0"
                  value={maxStock}
                  onChange={(e) => setMaxStock(e.target.value)}
                  disabled={isReadOnly || isService}
                />
                <Input
                  label="Kritik stok"
                  type="number"
                  step="0.0001"
                  min="0"
                  value={criticalStock}
                  onChange={(e) => setCriticalStock(e.target.value)}
                  disabled={isReadOnly || isService}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Yeniden sipariş miktarı"
                  type="number"
                  step="0.0001"
                  min="0"
                  value={reorderQty}
                  onChange={(e) => setReorderQty(e.target.value)}
                  disabled={isReadOnly || isService}
                />
                <Input
                  label="Temin süresi (gün)"
                  type="number"
                  min="0"
                  value={leadTimeDays}
                  onChange={(e) => setLeadTimeDays(e.target.value)}
                  disabled={isReadOnly || isService}
                />
              </div>
            </div>
            <div className="border-t border-border pt-4 space-y-3">
              <p className="text-sm font-semibold text-slate-800">Alış / satış / stok birimleri</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-slate-800">Alış birimi</label>
                  <select
                    className={selectClass}
                    value={purchaseUnitId}
                    onChange={(e) => setPurchaseUnitId(e.target.value)}
                    disabled={isReadOnly || loadingRefs}
                  >
                    <option value="">— Temel birim —</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-slate-800">Satış birimi</label>
                  <select
                    className={selectClass}
                    value={salesUnitId}
                    onChange={(e) => setSalesUnitId(e.target.value)}
                    disabled={isReadOnly || loadingRefs}
                  >
                    <option value="">— Temel birim —</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-sm font-semibold text-slate-800">Stok birimi</label>
                  <select
                    className={selectClass}
                    value={stockUnitId}
                    onChange={(e) => setStockUnitId(e.target.value)}
                    disabled={isReadOnly || loadingRefs}
                  >
                    <option value="">— Temel birim —</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </Card>
        )}

        {tab === 'migration' && (
          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-text-heading">Migrasyon</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Eski malzeme numarası"
                value={legacyNumber}
                onChange={(e) => setLegacyNumber(e.target.value)}
                maxLength={50}
                disabled={isReadOnly}
              />
              <Input
                label="Kaynak sistem"
                value={sourceSystem}
                onChange={(e) => setSourceSystem(e.target.value)}
                maxLength={50}
                placeholder="Örn. SAP, Logo"
                disabled={isReadOnly}
              />
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="mig-notes" className="block text-sm font-semibold text-slate-800">
                  Migrasyon notları
                </label>
                <textarea
                  id="mig-notes"
                  className="block w-full min-h-[100px] px-4 py-2 rounded-xl border border-border bg-white text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60"
                  value={migrationNotes}
                  onChange={(e) => setMigrationNotes(e.target.value)}
                  disabled={isReadOnly}
                />
              </div>
            </div>
          </Card>
        )}

        {tab === 'suppliers' && (
          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-text-heading">Tedarikçi atama</h2>
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
              Bu sekme şu an yalnızca arayüz önizlemesidir; tedarikçi eşlemesi kaydedilmez. Kalıcı kayıt için
              sonraki fazda <code className="text-xs">material_supplier</code> tablosu eklenecektir.
            </p>
            <div className="flex flex-wrap gap-2 items-end">
              <div className="min-w-[200px] flex-1 space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Tedarikçi</label>
                <select
                  className={selectClass}
                  value={supplierPickId}
                  onChange={(e) => setSupplierPickId(e.target.value)}
                  disabled={isReadOnly || loadingRefs}
                >
                  <option value="">— Seçin —</option>
                  {supplierCatalog
                    .filter((s) => !assignedSuppliers.some((a) => a.id === s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.legal_name || s.search_name || s.id}
                      </option>
                    ))}
                </select>
              </div>
              <Button type="button" variant="secondary" onClick={addSupplierRow} disabled={isReadOnly}>
                <Plus className="h-4 w-4" />
                Ekle
              </Button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Kod</th>
                    <th className="px-4 py-2 font-semibold">Ad</th>
                    <th className="px-4 py-2 font-semibold">Telefon</th>
                    <th className="px-4 py-2 font-semibold w-24">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {assignedSuppliers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-text-muted">
                        Henüz tedarikçi eklenmedi.
                      </td>
                    </tr>
                  ) : (
                    assignedSuppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2 font-medium">{s.code}</td>
                        <td className="px-4 py-2">{s.legal_name || s.search_name || '—'}</td>
                        <td className="px-4 py-2">{s.phone1 || '—'}</td>
                        <td className="px-4 py-2">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-error text-sm font-medium hover:underline disabled:opacity-40"
                            onClick={() => removeSupplierRow(s.id)}
                            disabled={isReadOnly}
                          >
                            <Trash2 className="h-4 w-4" />
                            Kaldır
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === 'bom' && canViewBom && mode === 'create' && (
          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-text-heading flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" aria-hidden />
              Ürün ağacı (BOM)
            </h2>
            <p className="text-sm text-text-body">
              BOM satırları üretilecek <strong>mamul / yarı mamul</strong> malzeme kartına bağlanır. Önce bu formda
              zorunlu alanları doldurup <strong>Oluştur</strong> ile kaydı tamamlayın; kayıt sonrası otomatik olarak
              düzenleme ekranına geçip bu sekmede BOM listesini görebilir veya{' '}
              <Link href="/dashboard/bom/yeni" className="font-semibold text-primary hover:underline">
                BOM modülünden
              </Link>{' '}
              yeni ürün ağacı ekleyebilirsiniz.
            </p>
            <p className="text-sm text-text-muted rounded-xl bg-slate-50 border border-slate-100 px-4 py-3">
              İpucu: Bu sekmedeyken de <strong>Oluştur</strong> düğmesi tüm sekmelerdeki verileri kaydeder; kayıt
              tamamlanınca BOM sekmesine yönlendirilirsiniz.
            </p>
          </Card>
        )}

        {tab === 'bom' && canViewBom && mode === 'edit' && materialId && (
          <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-text-heading flex items-center gap-2">
                  <Layers className="h-5 w-5 text-primary" aria-hidden />
                  Ürün ağacı (BOM)
                </h2>
                <p className="mt-1 text-sm text-text-body">
                  Bu malzeme için tanımlı BOM kayıtları. Detay ve üretim için BOM modülüne geçin.
                </p>
              </div>
              <Link
                href={`/dashboard/bom/yeni?materialId=${encodeURIComponent(materialId)}`}
                className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm hover:opacity-95"
              >
                Yeni BOM
              </Link>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Kod</th>
                    <th className="px-4 py-2 font-semibold">Ad</th>
                    <th className="px-4 py-2 font-semibold">Versiyon</th>
                    <th className="px-4 py-2 font-semibold">Durum</th>
                    <th className="px-4 py-2 font-semibold">Aktif</th>
                    <th className="px-4 py-2 font-semibold w-36">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {bomLoading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-text-muted">
                        <Loader2 className="inline h-5 w-5 animate-spin" /> Yükleniyor…
                      </td>
                    </tr>
                  ) : bomList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-text-muted">
                        Bu malzeme için BOM yok.{' '}
                        <Link href={`/dashboard/bom/yeni?materialId=${materialId}`} className="font-semibold text-primary hover:underline">
                          Yeni BOM oluşturun
                        </Link>
                        .
                      </td>
                    </tr>
                  ) : (
                    bomList.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2 font-medium text-text-heading">{b.bom_code}</td>
                        <td className="px-4 py-2 text-text-body">{b.name}</td>
                        <td className="px-4 py-2 tabular-nums">{b.version}</td>
                        <td className="px-4 py-2">{b.status}</td>
                        <td className="px-4 py-2">
                          {b.is_active ? (
                            <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                              Evet
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                              Hayır
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <Link
                            href={`/dashboard/bom/duzenle/${b.id}`}
                            className="font-semibold text-primary hover:underline"
                          >
                            Aç
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {!isReadOnly && (mode === 'create' ? canCreate : canUpdate) && (
          <div className="flex justify-end gap-2">
            <Button type="submit" disabled={submitting || loadingRefs || !units.length}>
              {submitting ? 'Kaydediliyor…' : mode === 'create' ? 'Oluştur' : 'Güncelle'}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
