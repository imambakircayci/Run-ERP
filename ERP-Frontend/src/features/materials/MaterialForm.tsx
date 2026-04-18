'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Dices,
  FileText,
  Home,
  Info,
  Layers,
  Loader2,
  Monitor,
  Package,
  Pencil,
  Plus,
  Save,
  Trash2,
  Users,
  Warehouse,
} from 'lucide-react';
import {
  BOM_VIEW,
  MATERIAL_CREATE,
  MATERIAL_UPDATE,
  MATERIAL_VIEW,
  STOCK_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { listBomsByMaterial } from '@/features/bom/services/bomApi';
import { materialTypeToNumberCategory } from '@/features/materials/materialNumberCategory';
import {
  createMaterial,
  getNextMaterialNumber,
  patchMaterial,
} from '@/features/materials/services/materialApi';
import {
  createMaterialSupplier,
  deleteMaterialSupplier,
  listMaterialSuppliers,
} from '@/features/materials/services/materialSupplierApi';
import { listMaterialGroups } from '@/features/materials/services/materialGroupApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
import { listWithholdingCodes } from '@/features/materials/services/withholdingCodeApi';
import { getBalance, listMovements } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import type {
  APIResponse,
  BomHeaderResponse,
  MaterialGroupResponse,
  MaterialResponse,
  MaterialSupplierResponse,
  PartnerResponse,
  StockBalanceResponse,
  StockMovementResponse,
  TurkeyVatRateOption,
  UnitOfMeasureResponse,
  WarehouseResponse,
  WithholdingCodeOption,
} from '@/types';
import type { AxiosError } from 'axios';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { cn } from '@/utils/cn';

const MATERIAL_TYPES = [
  { value: 'raw_material', label: 'Hammadde', prefix: 'HM' },
  { value: 'semi_finished', label: 'Yarı mamul', prefix: 'YM' },
  { value: 'finished_good', label: 'Mamul', prefix: 'M' },
  { value: 'trading_good', label: 'Ticari mal', prefix: 'TM' },
  { value: 'service', label: 'Hizmet', prefix: 'H' },
] as const;

const PROCUREMENT_TYPES = [
  { value: 'purchase', label: 'Satınalma' },
  { value: 'production', label: 'Üretim' },
  { value: 'both', label: 'Her ikisi' },
  { value: 'none', label: 'Yok' },
] as const;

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

function fmtAnalyticsQty(v: string | null | undefined): string {
  if (v == null || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : '—';
}

function fmtAnalyticsTs(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('tr-TR');
}

export type MaterialFormTabId =
  | 'general'
  | 'stock'
  | 'tax'
  | 'suppliers'
  | 'accounting'
  | 'migration'
  | 'bom'
  | 'movements';

type TabId = MaterialFormTabId;

type StepDef = {
  id: TabId;
  label: string;
  icon: typeof ClipboardList;
};

export type MaterialFormProps = {
  mode: 'create' | 'edit';
  materialId?: string;
  initialMaterial?: MaterialResponse | null;
  readOnly?: boolean;
  initialTab?: MaterialFormTabId;
  creationScope?: 'standard' | 'full';
  onSaved?: () => void;
};

const inputClass =
  'block w-full h-[38px] px-3 rounded-lg border border-border bg-white text-sm text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:bg-slate-50 disabled:text-text-muted disabled:cursor-not-allowed';

const selectClassBase = inputClass + ' appearance-none pr-8 bg-no-repeat bg-[right_10px_center] bg-[length:11px] font-semibold '
  + "bg-[url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20width%3D%2711%27%20height%3D%2711%27%20viewBox%3D%270%200%2024%2024%27%20fill%3D%27none%27%20stroke%3D%27%239ca3af%27%20stroke-width%3D%272.5%27%3E%3Cpath%20d%3D%27M6%209l6%206%206-6%27%2F%3E%3C%2Fsvg%3E\")]";

const selectClass = selectClassBase; // geri uyum

function selectCls(hasValue: boolean, extra?: string): string {
  return cn(
    selectClassBase,
    hasValue
      ? 'border-primary bg-primary-soft/40 text-primary shadow-[inset_0_0_0_1px_rgba(0,102,204,0.35)]'
      : 'text-text-heading',
    extra,
  );
}

const textareaClass =
  'block w-full min-h-[80px] rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:bg-slate-50 disabled:text-text-muted';

export default function MaterialForm({
  mode,
  materialId,
  initialMaterial,
  readOnly = false,
  initialTab,
  creationScope: _creationScope,
  onSaved,
}: MaterialFormProps) {
  void _creationScope;
  const router = useRouter();
  const { hasAllPermissions } = usePermissions();
  const canCreate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_CREATE]);
  const canUpdate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_UPDATE]);
  const canViewBom = hasAllPermissions([BOM_VIEW]);
  const canViewStock = hasAllPermissions([STOCK_VIEW]);
  const isReadOnly = readOnly || (mode === 'edit' && !canUpdate);

  const [tab, setTab] = useState<TabId>(() => initialTab ?? 'general');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [groups, setGroups] = useState<MaterialGroupResponse[]>([]);
  const [supplierCatalog, setSupplierCatalog] = useState<PartnerResponse[]>([]);
  const [vatRateOptions, setVatRateOptions] = useState<TurkeyVatRateOption[]>([]);
  const [withholdingOptions, setWithholdingOptions] = useState<WithholdingCodeOption[]>([]);
  const [stockBalance, setStockBalance] = useState<StockBalanceResponse | null>(null);
  const [stockMovements, setStockMovements] = useState<StockMovementResponse[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [nextBusy, setNextBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [materialNumber, setMaterialNumber] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [description, setDescription] = useState('');
  const [materialType, setMaterialType] = useState<string>('');
  const [procurementType, setProcurementType] = useState<string>('purchase');
  const [materialGroupId, setMaterialGroupId] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [purchaseUnitId, setPurchaseUnitId] = useState('');
  const [salesUnitId, setSalesUnitId] = useState('');
  const [stockUnitId, setStockUnitId] = useState('');
  const [gtin, setGtin] = useState('');
  const [glAccountCode, setGlAccountCode] = useState('');
  const [vatRate, setVatRate] = useState('20');
  const [purchaseVatRate, setPurchaseVatRate] = useState('');
  const [salesVatRate, setSalesVatRate] = useState('');
  const [otvRate, setOtvRate] = useState('0');
  const [withholdingCode, setWithholdingCode] = useState('');

  const [purchasePrice, setPurchasePrice] = useState('0');
  const [salesPrice, setSalesPrice] = useState('0');
  const [currency, setCurrency] = useState('TRY');
  const [brand, setBrand] = useState('');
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

  const [supplierLinks, setSupplierLinks] = useState<MaterialSupplierResponse[]>([]);
  const [suppliersLoading, setSuppliersLoading] = useState(false);
  const [supplierActionBusy, setSupplierActionBusy] = useState(false);
  const [supplierPickId, setSupplierPickId] = useState('');
  const [bomList, setBomList] = useState<BomHeaderResponse[]>([]);
  const [bomLoading, setBomLoading] = useState(false);
  const [manualMaterialNumber, setManualMaterialNumber] = useState(false);
  const [allBranchesMaterial, setAllBranchesMaterial] = useState(false);
  const [branchIdsMaterial, setBranchIdsMaterial] = useState<string[]>([]);
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [warehouseCatalog, setWarehouseCatalog] = useState<WarehouseResponse[]>([]);
  const [warehousesLoading, setWarehousesLoading] = useState(true);
  const [defaultWarehouseId, setDefaultWarehouseId] = useState('');

  const materialNumberInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const baseUnitSelectRef = useRef<HTMLSelectElement | null>(null);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    const [uRes, gRes, sRes, vatRes, whRes] = await Promise.allSettled([
      listUnitsOfMeasure(),
      listMaterialGroups(),
      getSuppliers(),
      listTurkeyVatRates(),
      listWithholdingCodes(),
    ]);
    setUnits(uRes.status === 'fulfilled' ? uRes.value : []);
    setGroups(gRes.status === 'fulfilled' ? gRes.value : []);
    setSupplierCatalog(sRes.status === 'fulfilled' ? sRes.value : []);
    const vat = vatRes.status === 'fulfilled' ? vatRes.value : [];
    setVatRateOptions(vat.length ? vat : FALLBACK_TURKEY_VAT_OPTIONS);
    setWithholdingOptions(whRes.status === 'fulfilled' ? whRes.value : []);
    setLoadingRefs(false);
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void (async () => {
      try {
        const b = await listBranches();
        setBranchCatalog(b.filter((x) => x.is_active));
      } catch {
        setBranchCatalog([]);
      } finally {
        setBranchesLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    void listWarehouses(true)
      .then((rows) => setWarehouseCatalog(rows))
      .catch(() => setWarehouseCatalog([]))
      .finally(() => setWarehousesLoading(false));
  }, []);

  useEffect(() => {
    if (mode !== 'create' || branchesLoading || branchCatalog.length === 0 || allBranchesMaterial) return;
    setBranchIdsMaterial((prev) => {
      if (prev.length > 0) return prev;
      const def = branchCatalog.find((x) => x.is_default) || branchCatalog[0];
      return def ? [def.id] : [];
    });
  }, [mode, branchesLoading, branchCatalog, allBranchesMaterial]);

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
    setPurchaseVatRate(m.purchase_vat_rate != null ? canonicalVatRateKey(numFromApi(m.purchase_vat_rate, '')) : '');
    setSalesVatRate(m.sales_vat_rate != null ? canonicalVatRateKey(numFromApi(m.sales_vat_rate, '')) : '');
    setOtvRate(numFromApi(m.special_consumption_tax_rate, '0'));
    setWithholdingCode(m.withholding_tax_code ?? '');
    setPurchasePrice(numFromApi(m.purchase_price, '0'));
    setSalesPrice(numFromApi(m.sales_price, '0'));
    setCurrency(m.currency || 'TRY');
    setBrand(m.brand ?? '');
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
    setAllBranchesMaterial(Boolean(m.all_branches));
    setBranchIdsMaterial(Array.isArray(m.branch_ids) ? [...m.branch_ids] : []);
    setDefaultWarehouseId(m.default_warehouse_id ?? '');
  }, [mode, initialMaterial]);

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
    if (mode !== 'edit' || !materialId || tab !== 'stock' || !canViewStock) return;
    void getBalance(materialId)
      .then((b) => setStockBalance(b))
      .catch(() => setStockBalance(null));
  }, [mode, materialId, tab, canViewStock]);

  useEffect(() => {
    if (mode !== 'edit' || !materialId || tab !== 'suppliers') return;
    let cancelled = false;
    setSuppliersLoading(true);
    void listMaterialSuppliers(materialId)
      .then((rows) => {
        if (!cancelled) setSupplierLinks(rows);
      })
      .catch(() => {
        if (!cancelled) setSupplierLinks([]);
      })
      .finally(() => {
        if (!cancelled) setSuppliersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, materialId, tab]);

  useEffect(() => {
    if (mode !== 'edit' || !materialId || tab !== 'movements' || !canViewStock) return;
    let cancelled = false;
    setMovementsLoading(true);
    void listMovements({ material_id: materialId, limit: 200 })
      .then((rows) => {
        if (!cancelled) setStockMovements(rows);
      })
      .catch(() => {
        if (!cancelled) setStockMovements([]);
      })
      .finally(() => {
        if (!cancelled) setMovementsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, materialId, tab, canViewStock]);

  useEffect(() => {
    if (tab === 'bom' && !canViewBom) setTab('general');
    if (tab === 'bom' && mode === 'edit' && !materialId) setTab('general');
    if (tab === 'movements' && (!canViewStock || mode !== 'edit' || !materialId)) setTab('general');
  }, [tab, canViewBom, canViewStock, mode, materialId]);

  const isService = materialType === 'service';

  const warehousesForMaterialScope = useMemo(() => {
    const active = warehouseCatalog.filter((w) => w.is_active);
    if (allBranchesMaterial) return active;
    if (branchIdsMaterial.length === 0) return active;
    const allowed = new Set(branchIdsMaterial);
    return active.filter((w) => allowed.has(w.branch_id));
  }, [warehouseCatalog, allBranchesMaterial, branchIdsMaterial]);

  useEffect(() => {
    if (warehousesLoading) return;
    if (!defaultWarehouseId) return;
    if (warehousesForMaterialScope.length === 0) return;
    if (!warehousesForMaterialScope.some((w) => w.id === defaultWarehouseId)) {
      setDefaultWarehouseId('');
    }
  }, [warehousesLoading, warehousesForMaterialScope, defaultWarehouseId]);

  const vatSelectOptions = useMemo(() => {
    const base = vatRateOptions.length ? vatRateOptions : FALLBACK_TURKEY_VAT_OPTIONS;
    const keys = new Set(base.map((o) => canonicalVatRateKey(o.rate_percent)));
    const currentKey = canonicalVatRateKey(vatRate);
    if (currentKey && !keys.has(currentKey)) {
      return [
        { rate_percent: vatRate, label: `%${vatRate} — Kayıtlı (standart dışı); geçerli bir KDV seçin` },
        ...base,
      ];
    }
    return base;
  }, [vatRateOptions, vatRate]);

  const enabledWithholdingOptions = useMemo(
    () => withholdingOptions.filter((w) => w.is_enabled),
    [withholdingOptions],
  );

  const steps = useMemo<StepDef[]>(() => {
    const base: StepDef[] = [
      { id: 'general', label: 'Genel', icon: ClipboardList },
      { id: 'stock', label: 'Stok & Fiyat', icon: Package },
      { id: 'tax', label: 'Vergi', icon: FileText },
      { id: 'suppliers', label: 'Tedarikçiler', icon: Users },
      { id: 'accounting', label: 'Muhasebe', icon: Monitor },
      { id: 'migration', label: 'Migrasyon', icon: ArrowUpRight },
    ];
    if (mode === 'edit' && materialId && canViewBom) {
      base.push({ id: 'bom', label: 'BOM', icon: Layers });
    }
    if (mode === 'edit' && materialId && canViewStock) {
      base.push({ id: 'movements', label: 'Stok hareketleri', icon: Activity });
    }
    return base;
  }, [mode, materialId, canViewBom, canViewStock]);

  const activeIndex = Math.max(0, steps.findIndex((s) => s.id === tab));
  const goIndex = useCallback(
    (i: number) => {
      const next = steps[i];
      if (next) setTab(next.id);
    },
    [steps],
  );
  const goPrev = () => goIndex(Math.max(0, activeIndex - 1));
  const goNext = () => goIndex(Math.min(steps.length - 1, activeIndex + 1));

  const canSubmit = !isReadOnly && (mode === 'create' ? canCreate : canUpdate);

  async function handleSuggestNumber() {
    if (isReadOnly || mode !== 'create') return;
    if (!materialType) {
      setFormError('Önce malzeme türü seçin.');
      setTab('general');
      return;
    }
    setNextBusy(true);
    setFormError('');
    try {
      const n = await getNextMaterialNumber(materialTypeToNumberCategory(materialType));
      setMaterialNumber(n);
    } catch {
      setFormError('Sıradaki numara alınamadı.');
    } finally {
      setNextBusy(false);
    }
  }

  async function addSupplierRow() {
    if (!supplierPickId || !materialId || isReadOnly || !canUpdate) return;
    if (supplierLinks.some((l) => l.partner_id === supplierPickId)) return;
    if (!supplierCatalog.some((x) => x.id === supplierPickId)) return;
    setSupplierActionBusy(true);
    setFormError('');
    try {
      const row = await createMaterialSupplier(materialId, { partner_id: supplierPickId });
      setSupplierLinks((prev) => [...prev, row]);
      setSupplierPickId('');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSupplierActionBusy(false);
    }
  }

  async function removeSupplierRow(linkId: string) {
    if (!materialId || isReadOnly || !canUpdate) return;
    setSupplierActionBusy(true);
    setFormError('');
    try {
      await deleteMaterialSupplier(materialId, linkId);
      setSupplierLinks((prev) => prev.filter((x) => x.id !== linkId));
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSupplierActionBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    const focusField = (el: HTMLElement | null) => {
      setTab('general');
      requestAnimationFrame(() => el?.focus());
    };

    if (mode === 'create' && !canCreate) {
      setFormError('Oluşturma yetkiniz yok.');
      return;
    }
    if (mode === 'edit' && !canUpdate) {
      setFormError('Güncelleme yetkiniz yok.');
      return;
    }
    if (!name.trim()) {
      setFormError('Malzeme adı zorunludur.');
      focusField(nameInputRef.current);
      return;
    }
    if (!materialType) {
      setFormError('Malzeme türü zorunludur.');
      setTab('general');
      return;
    }
    if (!baseUnitId) {
      setFormError('Temel ölçü birimi seçin.');
      focusField(baseUnitSelectRef.current);
      return;
    }
    if (!allBranchesMaterial && branchIdsMaterial.length === 0) {
      setFormError('Şube kapsamı: en az bir şube seçin veya «Tüm şubeler»i işaretleyin.');
      setTab('general');
      return;
    }
    const confirmationMessage =
      mode === 'create'
        ? 'Malzeme kaydedilecektir. Devam etmek istiyor musunuz?'
        : 'Malzeme güncellenecektir. Devam etmek istiyor musunuz?';
    if (!window.confirm(confirmationMessage)) return;

    let finalMaterialNumber = materialNumber.trim();
    if (mode === 'create') {
      if (manualMaterialNumber && !finalMaterialNumber) {
        setFormError('Malzeme numarası zorunludur.');
        focusField(materialNumberInputRef.current);
        return;
      }
      if (!manualMaterialNumber && !finalMaterialNumber) {
        try {
          finalMaterialNumber = await getNextMaterialNumber(materialTypeToNumberCategory(materialType));
          setMaterialNumber(finalMaterialNumber);
        } catch {
          setFormError('Malzeme numarası oluşturulamadı. Lütfen tekrar deneyin.');
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'create') {
        const created = await createMaterial({
          material_number: finalMaterialNumber,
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
          brand: brand.trim() || undefined,
          vat_rate: Number(salesVatRate || vatRate) || 0,
          purchase_vat_rate: purchaseVatRate ? Number(purchaseVatRate) : undefined,
          sales_vat_rate: salesVatRate ? Number(salesVatRate) : undefined,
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
          all_branches: allBranchesMaterial,
          branch_ids: allBranchesMaterial ? [] : branchIdsMaterial,
          ...(isService ? {} : { default_warehouse_id: defaultWarehouseId || undefined }),
        });
        setSuccess('Malzeme oluşturuldu.');
        router.replace(`/dashboard/materials/duzenle/${created.id}?view=true`);
        return;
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
          brand: brand.trim() || null,
          vat_rate: Number(salesVatRate || vatRate) || 0,
          purchase_vat_rate: purchaseVatRate ? Number(purchaseVatRate) : null,
          sales_vat_rate: salesVatRate ? Number(salesVatRate) : null,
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
          all_branches: allBranchesMaterial,
          branch_ids: allBranchesMaterial ? [] : branchIdsMaterial,
          default_warehouse_id: isService ? null : defaultWarehouseId || null,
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

  const headingTitle =
    mode === 'create' ? 'Yeni malzeme' : isReadOnly ? 'Malzeme görüntüle' : 'Malzeme düzenle';
  const submitLabel = mode === 'create' ? 'Oluştur' : 'Güncelle';

  return (
    <form
      id="material-form"
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
        const target = event.target as HTMLElement | null;
        if (!target || target instanceof HTMLTextAreaElement) return;
        if (target instanceof HTMLInputElement) {
          const type = (target.type || '').toLowerCase();
          if (type === 'button' || type === 'submit' || type === 'reset') return;
          event.preventDefault();
        }
      }}
      className="flex min-h-[calc(100vh-8rem)] flex-col"
    >
      {/* HEADER */}
      <div className="rounded-t-2xl border border-b-0 border-border bg-white">
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <Link
            href="/dashboard/materials"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="truncate text-[15px] font-bold text-text-heading">{headingTitle}</h1>
            {mode === 'edit' && materialNumber && (
              <p className="truncate text-xs text-text-muted">
                No: {materialNumber} — {materialTypeLabel(materialType)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.back()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-text-muted transition hover:bg-slate-100 hover:text-text-body"
            >
              İptal
            </button>
            {isReadOnly && mode === 'edit' && materialId && canUpdate && (
              <Link
                href={`/dashboard/materials/duzenle/${materialId}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary bg-white px-3 text-sm font-semibold text-primary transition hover:bg-primary/10"
              >
                <Pencil className="h-4 w-4" />
                Düzenle
              </Link>
            )}
            {canSubmit && (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {submitting ? 'Kaydediliyor…' : submitLabel}
              </button>
            )}
          </div>
        </div>

        {/* STEP BAR */}
        <div
          className="flex overflow-x-auto border-t border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label="Adımlar"
        >
          {steps.map((s, i) => {
            const isDone = i < activeIndex;
            const isActive = i === activeIndex;
            const Icon = s.icon;
            return (
              <button
                type="button"
                key={s.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => goIndex(i)}
                className={cn(
                  'flex min-w-[80px] flex-1 select-none items-center justify-center gap-1.5 border-b-2 px-2 py-2 text-xs font-semibold transition',
                  isActive
                    ? 'border-primary bg-primary-soft text-primary'
                    : isDone
                      ? 'border-emerald-500 text-emerald-600 hover:bg-slate-50'
                      : 'border-transparent text-text-muted hover:bg-slate-50',
                )}
              >
                <span
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                    isActive
                      ? 'bg-primary text-white'
                      : isDone
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-200 text-text-muted',
                  )}
                >
                  {isDone ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                <Icon className="h-4 w-4 shrink-0" />
                <span className="hidden whitespace-nowrap sm:inline">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* BODY */}
      <div className="flex-1 rounded-b-2xl border border-t-0 border-border bg-slate-50 p-4 sm:p-5">
        {(formError || success) && (
          <div
            className={cn(
              'mb-4 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm',
              formError
                ? 'border-error/30 bg-error/10 text-error'
                : 'border-primary/20 bg-primary-soft text-primary',
            )}
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{formError || success}</span>
          </div>
        )}

        <div className="flex flex-col gap-4">
          {tab === 'general' && (
            <GeneralStep
              mode={mode}
              isReadOnly={isReadOnly}
              nextBusy={nextBusy}
              onSuggestNumber={handleSuggestNumber}
              materialType={materialType}
              setMaterialType={setMaterialType}
              name={name}
              setName={setName}
              nameInputRef={nameInputRef}
              shortName={shortName}
              setShortName={setShortName}
              description={description}
              setDescription={setDescription}
              descriptionTextareaRef={descriptionTextareaRef}
              materialGroupId={materialGroupId}
              setMaterialGroupId={setMaterialGroupId}
              groups={groups}
              loadingRefs={loadingRefs}
              procurementType={procurementType}
              setProcurementType={setProcurementType}
              brand={brand}
              setBrand={setBrand}
              gtin={gtin}
              setGtin={setGtin}
              materialNumber={materialNumber}
              setMaterialNumber={setMaterialNumber}
              materialNumberInputRef={materialNumberInputRef}
              manualMaterialNumber={manualMaterialNumber}
              setManualMaterialNumber={setManualMaterialNumber}
              baseUnitId={baseUnitId}
              setBaseUnitId={setBaseUnitId}
              baseUnitSelectRef={baseUnitSelectRef}
              units={units}
              setPurchaseUnitId={setPurchaseUnitId}
              setSalesUnitId={setSalesUnitId}
              setStockUnitId={setStockUnitId}
              branches={branchCatalog}
              branchesLoading={branchesLoading}
              allBranchesMaterial={allBranchesMaterial}
              setAllBranchesMaterial={setAllBranchesMaterial}
              branchIdsMaterial={branchIdsMaterial}
              setBranchIdsMaterial={setBranchIdsMaterial}
              isActive={isActive}
              setIsActive={setIsActive}
            />
          )}

          {tab === 'stock' && (
            <StockStep
              isReadOnly={isReadOnly}
              isService={isService}
              mode={mode}
              stockBalance={stockBalance}
              initialMaterial={initialMaterial ?? null}
              canViewStock={canViewStock}
              stockManagement={stockManagement}
              setStockManagement={setStockManagement}
              allowNegative={allowNegative}
              setAllowNegative={setAllowNegative}
              batchTracking={batchTracking}
              setBatchTracking={setBatchTracking}
              serialTracking={serialTracking}
              setSerialTracking={setSerialTracking}
              minStock={minStock}
              setMinStock={setMinStock}
              criticalStock={criticalStock}
              setCriticalStock={setCriticalStock}
              maxStock={maxStock}
              setMaxStock={setMaxStock}
              reorderQty={reorderQty}
              setReorderQty={setReorderQty}
              leadTimeDays={leadTimeDays}
              setLeadTimeDays={setLeadTimeDays}
              purchasePrice={purchasePrice}
              setPurchasePrice={setPurchasePrice}
              salesPrice={salesPrice}
              setSalesPrice={setSalesPrice}
              currency={currency}
              setCurrency={setCurrency}
              branchCatalog={branchCatalog}
              warehousesForMaterialScope={warehousesForMaterialScope}
              warehousesLoading={warehousesLoading}
              defaultWarehouseId={defaultWarehouseId}
              setDefaultWarehouseId={setDefaultWarehouseId}
            />
          )}

          {tab === 'tax' && (
            <TaxStep
              isReadOnly={isReadOnly}
              loadingRefs={loadingRefs}
              vatSelectOptions={vatSelectOptions}
              purchaseVatRate={purchaseVatRate}
              setPurchaseVatRate={setPurchaseVatRate}
              salesVatRate={salesVatRate}
              setSalesVatRate={setSalesVatRate}
              otvRate={otvRate}
              setOtvRate={setOtvRate}
              withholdingCode={withholdingCode}
              setWithholdingCode={setWithholdingCode}
              withholdingOptions={enabledWithholdingOptions}
            />
          )}

          {tab === 'suppliers' && (
            <SuppliersStep
              mode={mode}
              isReadOnly={isReadOnly}
              canUpdate={canUpdate}
              supplierCatalog={supplierCatalog}
              supplierLinks={supplierLinks}
              suppliersLoading={suppliersLoading}
              supplierActionBusy={supplierActionBusy}
              supplierPickId={supplierPickId}
              setSupplierPickId={setSupplierPickId}
              addSupplierRow={addSupplierRow}
              removeSupplierRow={removeSupplierRow}
              loadingRefs={loadingRefs}
            />
          )}

          {tab === 'accounting' && (
            <AccountingStep
              isReadOnly={isReadOnly}
              glAccountCode={glAccountCode}
              setGlAccountCode={setGlAccountCode}
              currency={currency}
              setCurrency={setCurrency}
            />
          )}

          {tab === 'migration' && (
            <MigrationStep
              isReadOnly={isReadOnly}
              legacyNumber={legacyNumber}
              setLegacyNumber={setLegacyNumber}
              sourceSystem={sourceSystem}
              setSourceSystem={setSourceSystem}
              migrationNotes={migrationNotes}
              setMigrationNotes={setMigrationNotes}
            />
          )}

          {tab === 'bom' && mode === 'edit' && canViewBom && materialId && (
            <BomStep bomLoading={bomLoading} bomList={bomList} materialId={materialId} />
          )}

          {tab === 'movements' && mode === 'edit' && canViewStock && materialId && (
            <MovementsStep movementsLoading={movementsLoading} stockMovements={stockMovements} />
          )}

          {/* NAV ROW */}
          <div className="mt-1 flex items-center justify-between border-t border-border pt-3">
            <button
              type="button"
              onClick={goPrev}
              disabled={activeIndex === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-text-muted transition hover:bg-slate-100 hover:text-text-body disabled:opacity-40 disabled:pointer-events-none"
            >
              <ChevronLeft className="h-4 w-4" /> Önceki
            </button>
            <p className="text-xs text-text-muted">
              Adım {activeIndex + 1} / {steps.length}
            </p>
            {activeIndex < steps.length - 1 ? (
              <button
                type="button"
                onClick={goNext}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
              >
                Sonraki <ChevronRight className="h-4 w-4" />
              </button>
            ) : canSubmit ? (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {submitting ? 'Kaydediliyor…' : submitLabel}
              </button>
            ) : (
              <span className="inline-flex h-9 items-center" />
            )}
          </div>
        </div>
      </div>
    </form>
  );
}

/* ─────────────────────────────── helpers ─────────────────────────────── */

function SectionCard({
  title,
  icon: Icon,
  children,
  className,
}: {
  title: string;
  icon: typeof ClipboardList;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('rounded-xl border border-border bg-white p-5', className)}>
      <header className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-text-muted">
        <Icon className="h-3.5 w-3.5 text-primary opacity-90" />
        {title}
      </header>
      {children}
    </section>
  );
}

function Field({
  label,
  required,
  hint,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label className="text-xs font-semibold text-text-heading">
        {label}
        {required && <span className="ml-0.5 text-error">*</span>}
      </label>
      {children}
      {hint && <p className="text-[11px] text-text-muted">{hint}</p>}
    </div>
  );
}

function ToggleRow({
  title,
  subtitle,
  on,
  onChange,
  disabled,
}: {
  title: string;
  subtitle?: string;
  on: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!on)}
      disabled={disabled}
      aria-pressed={on}
      className={cn(
        'flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-slate-50/60 px-3 py-2.5 text-left transition',
        'hover:border-primary hover:bg-primary-soft disabled:opacity-50 disabled:pointer-events-none',
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-text-heading">{title}</p>
        {subtitle && <p className="mt-0.5 text-[11px] text-text-muted">{subtitle}</p>}
      </div>
      <span
        className={cn(
          'relative inline-block h-[19px] w-[34px] shrink-0 rounded-full transition',
          on ? 'bg-primary' : 'bg-slate-300',
        )}
      >
        <span
          className={cn(
            'absolute top-[2px] h-[15px] w-[15px] rounded-full bg-white shadow transition-[left]',
            on ? 'left-[17px]' : 'left-[2px]',
          )}
        />
      </span>
    </button>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-primary/15 bg-primary-soft px-3 py-2 text-xs text-text-body">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <span>{children}</span>
    </div>
  );
}

function formatAmount(raw: string): string {
  if (raw === '' || raw === '-' || raw === '.') return '';
  const n = Number(raw);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

function parseAmount(input: string): string {
  const cleaned = input.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  if (cleaned === '' || cleaned === '-') return '';
  if (!/^-?\d*(?:\.\d*)?$/.test(cleaned)) return '';
  return cleaned;
}

function AmountInput({
  value,
  onChange,
  disabled,
  currency,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  currency: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const display = focused ? draft : formatAmount(value);
  return (
    <div className="relative">
      <input
        type="text"
        inputMode="decimal"
        value={display}
        disabled={disabled}
        onFocus={() => {
          const n = Number(value);
          setDraft(value && Number.isFinite(n) ? String(n).replace('.', ',') : '');
          setFocused(true);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          const parsed = parseAmount(next);
          if (parsed !== '' || next === '') onChange(parsed);
        }}
        onBlur={() => {
          setFocused(false);
          const parsed = parseAmount(draft);
          onChange(parsed);
        }}
        placeholder="0,00"
        className={cn(
          inputClass,
          'pr-14 text-right font-semibold tabular-nums text-[15px] text-text-heading',
          Number(value) > 0 && 'bg-primary-soft/25 border-primary/50',
        )}
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
        {currency || 'TRY'}
      </span>
    </div>
  );
}

/* ─────────────────────────────── Genel ─────────────────────────────── */

type BranchPillProps = {
  branches: AccountingBranch[];
  loading: boolean;
  disabled: boolean;
  allBranches: boolean;
  setAllBranches: (v: boolean) => void;
  branchIds: string[];
  setBranchIds: (ids: string[]) => void;
};

function BranchPills({
  branches,
  loading,
  disabled,
  allBranches,
  setAllBranches,
  branchIds,
  setBranchIds,
}: BranchPillProps) {
  const selected = new Set(branchIds);
  if (loading) return <p className="text-xs text-text-muted">Şubeler yükleniyor…</p>;
  if (branches.length === 0) {
    return (
      <p className="text-xs text-amber-700">
        Şube tanımı bulunamadı. Önce Muhasebe → Şube yönetiminden şube ekleyin.
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setAllBranches(!allBranches)}
          className={cn(
            'inline-flex items-center gap-1 rounded-md border-[1.5px] border-dashed px-2.5 py-1 text-xs font-semibold transition',
            allBranches
              ? 'border-solid border-primary bg-primary-soft text-primary'
              : 'border-border text-text-muted hover:border-primary hover:text-primary',
            disabled && 'opacity-50 pointer-events-none',
          )}
        >
          Tüm şubeler
        </button>
        {branches.map((b) => {
          const on = selected.has(b.id);
          return (
            <button
              type="button"
              key={b.id}
              disabled={disabled || allBranches}
              onClick={() => {
                if (allBranches) return;
                const s = new Set(selected);
                if (s.has(b.id)) s.delete(b.id);
                else s.add(b.id);
                setBranchIds([...s]);
              }}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border-[1.5px] px-2.5 py-1 text-xs font-semibold transition',
                on
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-white text-text-body hover:border-primary hover:text-primary',
                (disabled || allBranches) && 'opacity-50 pointer-events-none',
              )}
            >
              {b.is_default && <Home className="h-3 w-3" />}
              {b.name}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-text-muted">
        En az bir şube seçilmeli. &quot;Tüm şubeler&quot; yeni eklenen şubeleri de kapsar.
      </p>
    </div>
  );
}

type GeneralStepProps = {
  mode: 'create' | 'edit';
  isReadOnly: boolean;
  nextBusy: boolean;
  onSuggestNumber: () => void | Promise<void>;
  materialType: string;
  setMaterialType: (v: string) => void;
  name: string;
  setName: (v: string) => void;
  nameInputRef: React.MutableRefObject<HTMLInputElement | null>;
  shortName: string;
  setShortName: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  descriptionTextareaRef: React.MutableRefObject<HTMLTextAreaElement | null>;
  materialGroupId: string;
  setMaterialGroupId: (v: string) => void;
  groups: MaterialGroupResponse[];
  loadingRefs: boolean;
  procurementType: string;
  setProcurementType: (v: string) => void;
  brand: string;
  setBrand: (v: string) => void;
  gtin: string;
  setGtin: (v: string) => void;
  materialNumber: string;
  setMaterialNumber: (v: string) => void;
  materialNumberInputRef: React.MutableRefObject<HTMLInputElement | null>;
  manualMaterialNumber: boolean;
  setManualMaterialNumber: (v: boolean) => void;
  baseUnitId: string;
  setBaseUnitId: (v: string) => void;
  baseUnitSelectRef: React.MutableRefObject<HTMLSelectElement | null>;
  units: UnitOfMeasureResponse[];
  setPurchaseUnitId: (v: string) => void;
  setSalesUnitId: (v: string) => void;
  setStockUnitId: (v: string) => void;
  branches: AccountingBranch[];
  branchesLoading: boolean;
  allBranchesMaterial: boolean;
  setAllBranchesMaterial: (v: boolean) => void;
  branchIdsMaterial: string[];
  setBranchIdsMaterial: (ids: string[]) => void;
  isActive: boolean;
  setIsActive: (v: boolean) => void;
};

function GeneralStep(p: GeneralStepProps) {
  const typeLocked = p.isReadOnly || p.mode === 'edit';
  const baseLocked = p.isReadOnly || p.mode === 'edit';
  const numLocked = p.isReadOnly || p.mode === 'edit' || (p.mode === 'create' && !p.manualMaterialNumber);
  return (
    <>
      <SectionCard title="Malzeme türü" icon={Boxes}>
        <div className="flex flex-wrap gap-1.5">
          {MATERIAL_TYPES.map((t) => {
            const on = p.materialType === t.value;
            return (
              <button
                type="button"
                key={t.value}
                disabled={typeLocked}
                onClick={() => p.setMaterialType(t.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border-[1.5px] px-3 py-1.5 text-sm font-semibold transition',
                  on
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-white text-text-body hover:border-primary hover:bg-primary-soft hover:text-primary',
                  typeLocked && 'opacity-60 pointer-events-none',
                )}
              >
                {t.label}
                <span
                  className={cn(
                    'rounded px-1.5 py-px font-mono text-[10px] font-semibold',
                    on ? 'bg-primary/15 text-primary' : 'bg-slate-100 text-text-muted',
                  )}
                >
                  {t.prefix}
                </span>
              </button>
            );
          })}
        </div>
        {p.mode === 'edit' && (
          <p className="mt-2 text-[11px] text-text-muted">Tür, oluşturma sonrası değiştirilemez.</p>
        )}
      </SectionCard>

      <SectionCard title="Kimlik ve tanım" icon={ClipboardList}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Malzeme adı" required>
            <input
              ref={p.nameInputRef}
              type="text"
              value={p.name}
              onChange={(e) => p.setName(e.target.value)}
              placeholder="Malzeme adını girin"
              maxLength={200}
              disabled={p.isReadOnly}
              className={inputClass}
            />
          </Field>
          <Field label="Kısa ad">
            <input
              type="text"
              value={p.shortName}
              onChange={(e) => p.setShortName(e.target.value)}
              placeholder="Opsiyonel"
              maxLength={50}
              disabled={p.isReadOnly}
              className={inputClass}
            />
          </Field>
          <Field label="Açıklama" className="sm:col-span-2">
            <textarea
              ref={p.descriptionTextareaRef}
              value={p.description}
              onChange={(e) => p.setDescription(e.target.value)}
              placeholder="Opsiyonel — kısa açıklama…"
              rows={2}
              maxLength={4000}
              disabled={p.isReadOnly}
              className={textareaClass}
            />
          </Field>
          <Field label="Malzeme grubu">
            <select
              value={p.materialGroupId}
              onChange={(e) => p.setMaterialGroupId(e.target.value)}
              disabled={p.isReadOnly || p.loadingRefs}
              className={selectCls(!!p.materialGroupId)}
            >
              <option value="">— Seçin —</option>
              {p.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.code} — {g.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Temin türü">
            <select
              value={p.procurementType}
              onChange={(e) => p.setProcurementType(e.target.value)}
              disabled={p.isReadOnly}
              className={selectCls(!!p.procurementType)}
            >
              {PROCUREMENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Marka">
            <input
              type="text"
              value={p.brand}
              onChange={(e) => p.setBrand(e.target.value)}
              placeholder="Opsiyonel"
              maxLength={120}
              disabled={p.isReadOnly}
              className={inputClass}
            />
          </Field>
          <Field label="Barkod (GTIN)">
            <input
              type="text"
              value={p.gtin}
              onChange={(e) => p.setGtin(e.target.value)}
              placeholder="Opsiyonel"
              maxLength={14}
              disabled={p.isReadOnly}
              className={inputClass}
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Malzeme numarası" icon={FileText}>
        {p.mode === 'create' && (
          <div className="mb-2 inline-flex overflow-hidden rounded-lg border border-border bg-slate-50">
            <button
              type="button"
              onClick={() => p.setManualMaterialNumber(false)}
              className={cn(
                'px-3.5 py-1.5 text-xs font-semibold transition',
                !p.manualMaterialNumber ? 'bg-primary text-white' : 'text-text-muted hover:text-text-body',
              )}
            >
              Otomatik
            </button>
            <button
              type="button"
              onClick={() => p.setManualMaterialNumber(true)}
              className={cn(
                'px-3.5 py-1.5 text-xs font-semibold transition',
                p.manualMaterialNumber ? 'bg-primary text-white' : 'text-text-muted hover:text-text-body',
              )}
            >
              Manuel
            </button>
          </div>
        )}
        <div className="flex gap-1.5">
          <input
            ref={p.materialNumberInputRef}
            type="text"
            value={p.materialNumber}
            onChange={(e) => p.setMaterialNumber(e.target.value)}
            placeholder={p.manualMaterialNumber ? 'Numarayı girin' : 'Kayıt anında otomatik atanır'}
            maxLength={40}
            disabled={numLocked}
            className={inputClass}
          />
          {p.mode === 'create' && (
            <button
              type="button"
              onClick={() => void p.onSuggestNumber()}
              disabled={p.isReadOnly || p.nextBusy || !p.materialType}
              title="Seçili türe göre sıradaki numarayı al"
              className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-body transition hover:bg-primary-soft hover:text-primary disabled:opacity-50"
            >
              {p.nextBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Dices className="h-3.5 w-3.5" />}
              Önizle
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-text-muted">
          {p.mode === 'edit'
            ? 'Düzenlemede numara değiştirilemez.'
            : p.manualMaterialNumber
              ? 'Benzersiz bir malzeme numarası girin.'
              : 'Numara kayıt anında otomatik atanır. İsterseniz önizleme alabilirsiniz.'}
        </p>
      </SectionCard>

      <SectionCard title="Genel birim" icon={Package}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Genel birim" required hint="Oluşturma sonrası değiştirilemez">
            <select
              ref={p.baseUnitSelectRef}
              value={p.baseUnitId}
              onChange={(e) => {
                const next = e.target.value;
                p.setBaseUnitId(next);
                p.setPurchaseUnitId(next);
                p.setSalesUnitId(next);
                p.setStockUnitId(next);
              }}
              disabled={baseLocked || p.loadingRefs}
              className={selectCls(!!p.baseUnitId)}
            >
              <option value="">— Seçin —</option>
              {p.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {u.name}
                </option>
              ))}
            </select>
            {!p.loadingRefs && p.units.length === 0 ? (
              <p className="mt-1 text-[11px] font-medium text-amber-700">
                Tanımlı ölçü birimi bulunamadı. Önce <strong>Ayarlar → Ölçü birimleri</strong> ekranından ekleme
                yapın.
              </p>
            ) : null}
          </Field>
          <div className="self-start">
            <Note>
              Genel birim; satın alma, satış ve stok işlemlerinde varsayılan olarak kullanılır. Seçim sonrası
              değiştirilemez.
            </Note>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Şube kapsamı" icon={Home}>
        <BranchPills
          branches={p.branches}
          loading={p.branchesLoading}
          disabled={p.isReadOnly}
          allBranches={p.allBranchesMaterial}
          setAllBranches={(v) => {
            p.setAllBranchesMaterial(v);
            if (v) p.setBranchIdsMaterial([]);
          }}
          branchIds={p.branchIdsMaterial}
          setBranchIds={(ids) => {
            p.setAllBranchesMaterial(false);
            p.setBranchIdsMaterial(ids);
          }}
        />
      </SectionCard>

      <SectionCard title="Durum" icon={Activity}>
        <ToggleRow
          title="Malzeme aktif"
          subtitle="Pasif malzeme işlemlerde görünmez"
          on={p.isActive}
          onChange={p.setIsActive}
          disabled={p.isReadOnly}
        />
      </SectionCard>
    </>
  );
}

/* ─────────────────────────────── Stok & Fiyat ─────────────────────────────── */

type StockStepProps = {
  isReadOnly: boolean;
  isService: boolean;
  mode: 'create' | 'edit';
  stockBalance: StockBalanceResponse | null;
  initialMaterial: MaterialResponse | null;
  canViewStock: boolean;
  stockManagement: boolean;
  setStockManagement: (v: boolean) => void;
  allowNegative: boolean;
  setAllowNegative: (v: boolean) => void;
  batchTracking: boolean;
  setBatchTracking: (v: boolean) => void;
  serialTracking: boolean;
  setSerialTracking: (v: boolean) => void;
  minStock: string;
  setMinStock: (v: string) => void;
  criticalStock: string;
  setCriticalStock: (v: string) => void;
  maxStock: string;
  setMaxStock: (v: string) => void;
  reorderQty: string;
  setReorderQty: (v: string) => void;
  leadTimeDays: string;
  setLeadTimeDays: (v: string) => void;
  purchasePrice: string;
  setPurchasePrice: (v: string) => void;
  salesPrice: string;
  setSalesPrice: (v: string) => void;
  currency: string;
  setCurrency: (v: string) => void;
  branchCatalog: AccountingBranch[];
  warehousesForMaterialScope: WarehouseResponse[];
  warehousesLoading: boolean;
  defaultWarehouseId: string;
  setDefaultWarehouseId: (v: string) => void;
};

function StockStep(p: StockStepProps) {
  const disabled = p.isReadOnly || p.isService;
  return (
    <>
      {p.mode === 'edit' && p.canViewStock && (
        <SectionCard title="Güncel stok bakiyesi" icon={BarChart3}>
          {p.stockBalance ? (
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-slate-50 p-3 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Elde bulunan</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-text-heading">
                  {Number(p.stockBalance.on_hand_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-slate-50 p-3 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Rezerv</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-amber-600">
                  {Number(p.stockBalance.reserved_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-slate-50 p-3 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Kullanılabilir</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-emerald-600">
                  {Number(p.stockBalance.available_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-text-muted">Stok hareketi bulunamadı veya yükleniyor…</p>
          )}
        </SectionCard>
      )}

      {p.mode === 'edit' && p.initialMaterial && (
        <SectionCard title="Sistem özeti (salt okunur)" icon={BarChart3}>
          <p className="mb-2 text-[11px] text-text-muted">
            Karttaki alış/satış fiyatları manuel referanstır. Aşağıdakiler mal kabul (101) ve satış teslimat (601)
            hareketlerinden hesaplanır.
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-slate-50 p-2">
              <p className="text-[11px] text-text-muted">Son alış birim fiyatı</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                {fmtAnalyticsQty(p.initialMaterial.last_purchase_unit_price ?? null)}{' '}
                <span className="text-xs text-text-muted">{p.initialMaterial.currency}</span>
              </p>
            </div>
            <div className="rounded-lg border border-border bg-slate-50 p-2">
              <p className="text-[11px] text-text-muted">Ortalama alış (MAP)</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                {fmtAnalyticsQty(p.initialMaterial.average_purchase_unit_price ?? null)}{' '}
                <span className="text-xs text-text-muted">{p.initialMaterial.currency}</span>
              </p>
            </div>
            <div className="rounded-lg border border-border bg-slate-50 p-2">
              <p className="text-[11px] text-text-muted">Son alış zamanı</p>
              <p className="mt-0.5 text-sm font-semibold text-text-heading">
                {fmtAnalyticsTs(p.initialMaterial.last_purchase_at ?? null)}
              </p>
            </div>
          </div>
        </SectionCard>
      )}

      <SectionCard title="Stok yönetimi" icon={Package}>
        <div className="flex flex-col gap-2">
          <ToggleRow
            title="Stok takibi aktif"
            subtitle="Bakiye ve hareketler tutulur"
            on={p.isService ? false : p.stockManagement}
            onChange={p.setStockManagement}
            disabled={disabled}
          />
          <ToggleRow
            title="Negatif stoka izin ver"
            subtitle="Bakiye sıfırın altına düşebilir"
            on={p.isService ? false : p.allowNegative}
            onChange={p.setAllowNegative}
            disabled={disabled}
          />
          <ToggleRow
            title="Parti (batch) takibi"
            subtitle="Her hareket için lot numarası zorunlu"
            on={p.isService ? false : p.batchTracking}
            onChange={p.setBatchTracking}
            disabled={disabled}
          />
          <ToggleRow
            title="Seri numarası takibi"
            subtitle="Her birim için benzersiz seri no"
            on={p.isService ? false : p.serialTracking}
            onChange={p.setSerialTracking}
            disabled={disabled}
          />
        </div>
      </SectionCard>

      {!p.isService && (
        <SectionCard title="Depo yönetimi" icon={Warehouse}>
          <Field
            label="Varsayılan depo"
            hint="Mal kabul ve stok işlemlerinde önerilen depo. Genel adımdaki şube kapsamı ile uyumlu olmalıdır."
          >
            <select
              value={p.defaultWarehouseId}
              onChange={(e) => p.setDefaultWarehouseId(e.target.value)}
              disabled={p.isReadOnly || p.warehousesLoading}
              className={selectCls(!!p.defaultWarehouseId)}
            >
              <option value="">— Seçin (opsiyonel) —</option>
              {p.warehousesForMaterialScope.map((w) => {
                const br = p.branchCatalog.find((b) => b.id === w.branch_id);
                const brLabel = br ? `${br.code} — ${br.name}` : w.branch_id.slice(0, 8);
                return (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name} ({brLabel})
                  </option>
                );
              })}
            </select>
          </Field>
          {!p.warehousesLoading && p.warehousesForMaterialScope.length === 0 ? (
            <p className="mt-2 text-[11px] text-amber-700">
              Bu malzemenin şube kapsamına uygun aktif depo yok.{' '}
              <Link href="/dashboard/materials/depolar" className="font-semibold text-primary underline">
                Depolar
              </Link>{' '}
              ekranından tanımlayın.
            </p>
          ) : null}
        </SectionCard>
      )}

      <SectionCard title="Stok seviyeleri" icon={Layers}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StockBox label="Min" value={p.minStock} onChange={p.setMinStock} disabled={disabled} />
          <StockBox
            label="Kritik"
            value={p.criticalStock}
            onChange={p.setCriticalStock}
            disabled={disabled}
            accent="amber"
          />
          <StockBox label="Max" value={p.maxStock} onChange={p.setMaxStock} disabled={disabled} />
          <StockBox
            label="Sipariş"
            value={p.reorderQty}
            onChange={p.setReorderQty}
            disabled={disabled}
            placeholder="—"
          />
        </div>
        <div className="mt-3">
          <Field label="Temin süresi (gün)" hint="Yeniden sipariş için ortalama tedarik süresi">
            <input
              type="number"
              min="0"
              value={p.leadTimeDays}
              onChange={(e) => p.setLeadTimeDays(e.target.value)}
              placeholder="Örn: 7"
              disabled={disabled}
              className={inputClass}
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Fiyat" icon={FileText}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Alış fiyatı" hint="Birim tutar, KDV hariç">
            <AmountInput
              value={p.purchasePrice}
              onChange={p.setPurchasePrice}
              disabled={p.isReadOnly}
              currency={p.currency}
            />
          </Field>
          <Field label="Satış fiyatı" hint="Birim tutar, KDV hariç">
            <AmountInput
              value={p.salesPrice}
              onChange={p.setSalesPrice}
              disabled={p.isReadOnly}
              currency={p.currency}
            />
          </Field>
          <Field label="Para birimi">
            <select
              value={p.currency}
              onChange={(e) => p.setCurrency(e.target.value)}
              disabled={p.isReadOnly}
              className={selectCls(!!p.currency)}
            >
              <option value="TRY">TRY — Türk Lirası</option>
              <option value="USD">USD — Amerikan Doları</option>
              <option value="EUR">EUR — Euro</option>
              <option value="GBP">GBP — İngiliz Sterlini</option>
            </select>
          </Field>
        </div>
      </SectionCard>
    </>
  );
}

function StockBox({
  label,
  value,
  onChange,
  disabled,
  accent,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  accent?: 'amber';
  placeholder?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-slate-50 p-2.5 text-center">
      <p
        className={cn(
          'mb-1.5 text-[10px] font-bold uppercase tracking-wider',
          accent === 'amber' ? 'text-amber-600' : 'text-text-muted',
        )}
      >
        {label}
      </p>
      <input
        type="number"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        className={cn(
          'h-8 w-full rounded-md border bg-white px-2 text-center text-sm font-bold tabular-nums text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10',
          accent === 'amber' ? 'border-amber-300/50 focus:border-amber-500' : 'border-border',
          disabled && 'bg-slate-100 text-text-muted',
        )}
      />
    </div>
  );
}

/* ─────────────────────────────── Vergi ─────────────────────────────── */

function TaxStep(p: {
  isReadOnly: boolean;
  loadingRefs: boolean;
  vatSelectOptions: TurkeyVatRateOption[];
  purchaseVatRate: string;
  setPurchaseVatRate: (v: string) => void;
  salesVatRate: string;
  setSalesVatRate: (v: string) => void;
  otvRate: string;
  setOtvRate: (v: string) => void;
  withholdingCode: string;
  setWithholdingCode: (v: string) => void;
  withholdingOptions: WithholdingCodeOption[];
}) {
  return (
    <SectionCard title="KDV ve vergiler" icon={FileText}>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-slate-50 p-2.5">
          <p className="mb-1.5 text-[11px] font-semibold text-text-muted">Alış KDV %</p>
          <select
            value={p.purchaseVatRate}
            onChange={(e) => p.setPurchaseVatRate(e.target.value)}
            disabled={p.isReadOnly || p.loadingRefs}
            className={selectCls(!!p.purchaseVatRate)}
          >
            <option value="">— Seçin —</option>
            {p.vatSelectOptions.map((o) => (
              <option key={`p-${o.rate_percent}`} value={o.rate_percent}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="rounded-lg border border-border bg-slate-50 p-2.5">
          <p className="mb-1.5 text-[11px] font-semibold text-text-muted">Satış KDV %</p>
          <select
            value={p.salesVatRate}
            onChange={(e) => p.setSalesVatRate(e.target.value)}
            disabled={p.isReadOnly || p.loadingRefs}
            className={selectCls(!!p.salesVatRate)}
          >
            <option value="">— Seçin —</option>
            {p.vatSelectOptions.map((o) => (
              <option key={`s-${o.rate_percent}`} value={o.rate_percent}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="rounded-lg border border-border bg-slate-50 p-2.5">
          <p className="mb-1.5 text-[11px] font-semibold text-text-muted">ÖTV %</p>
          <input
            type="number"
            step="0.01"
            min="0"
            value={p.otvRate}
            onChange={(e) => p.setOtvRate(e.target.value)}
            disabled={p.isReadOnly}
            className={inputClass}
          />
        </div>
      </div>
      <div className="mt-3">
        <Field label="Tevkifat kodu">
          <select
            value={p.withholdingCode}
            onChange={(e) => p.setWithholdingCode(e.target.value)}
            disabled={p.isReadOnly || p.loadingRefs}
            className={selectCls(!!p.withholdingCode)}
          >
            <option value="">— Yok —</option>
            {p.withholdingOptions.map((w) => (
              <option key={w.code} value={w.code}>
                {w.code} — {w.name} ({w.rate_label})
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-3">
        <Note>Türkiye standart KDV dilimleri; yalnızca listedekiler kaydedilir.</Note>
      </div>
    </SectionCard>
  );
}

/* ─────────────────────────────── Tedarikçiler ─────────────────────────────── */

function SuppliersStep(p: {
  mode: 'create' | 'edit';
  isReadOnly: boolean;
  canUpdate: boolean;
  supplierCatalog: PartnerResponse[];
  supplierLinks: MaterialSupplierResponse[];
  suppliersLoading: boolean;
  supplierActionBusy: boolean;
  supplierPickId: string;
  setSupplierPickId: (v: string) => void;
  addSupplierRow: () => void | Promise<void>;
  removeSupplierRow: (linkId: string) => void | Promise<void>;
  loadingRefs: boolean;
}) {
  if (p.mode === 'create') {
    return (
      <SectionCard title="Tedarikçiler" icon={Users}>
        <Note>Tedarikçi ataması malzeme oluşturulduktan sonra yapılabilir.</Note>
        <div className="mt-3 flex gap-1.5">
          <select disabled className={cn(selectClass, 'flex-1')}>
            <option>— Önce malzemeyi oluşturun —</option>
          </select>
          <button
            type="button"
            disabled
            className="inline-flex h-[38px] shrink-0 items-center gap-1 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-muted opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Ekle
          </button>
        </div>
        <div className="mt-4 rounded-lg border border-dashed border-border bg-slate-50/60 p-6 text-center">
          <Users className="mx-auto mb-2 h-7 w-7 text-text-muted" />
          <p className="text-sm font-semibold text-text-body">Henüz tedarikçi yok</p>
          <p className="mt-0.5 text-xs text-text-muted">Malzeme kaydedildikten sonra eklenebilir.</p>
        </div>
      </SectionCard>
    );
  }
  return (
    <SectionCard title="Tedarikçi atama" icon={Users}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <Field label="Tedarikçi">
            <select
              value={p.supplierPickId}
              onChange={(e) => p.setSupplierPickId(e.target.value)}
              disabled={p.isReadOnly || p.loadingRefs || p.suppliersLoading || p.supplierActionBusy || !p.canUpdate}
              className={selectCls(!!p.supplierPickId)}
            >
              <option value="">— Seçin —</option>
              {p.supplierCatalog
                .filter((s) => !p.supplierLinks.some((l) => l.partner_id === s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.legal_name || s.search_name || s.id}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <button
          type="button"
          onClick={() => void p.addSupplierRow()}
          disabled={p.isReadOnly || !p.canUpdate || p.suppliersLoading || p.supplierActionBusy || !p.supplierPickId}
          className="inline-flex h-[38px] items-center gap-1 rounded-lg border border-primary bg-white px-3 text-sm font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Ekle
        </button>
      </div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-border">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Öncelik</th>
              <th className="px-3 py-2 font-semibold">Kod</th>
              <th className="px-3 py-2 font-semibold">Ad</th>
              <th className="px-3 py-2 font-semibold">Liste fiyatı</th>
              <th className="px-3 py-2 font-semibold w-24">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {p.suppliersLoading ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-text-muted">
                  <Loader2 className="inline h-4 w-4 animate-spin" /> Yükleniyor…
                </td>
              </tr>
            ) : p.supplierLinks.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-text-muted">
                  Henüz tedarikçi eklenmedi.
                </td>
              </tr>
            ) : (
              p.supplierLinks.map((link) => {
                const s = p.supplierCatalog.find((x) => x.id === link.partner_id);
                const price =
                  link.supplier_price != null && String(link.supplier_price).trim() !== ''
                    ? `${Number(link.supplier_price).toLocaleString('tr-TR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 4,
                      })} ${link.currency}`
                    : '—';
                return (
                  <tr key={link.id}>
                    <td className="px-3 py-2">{link.is_preferred ? 'Evet' : '—'}</td>
                    <td className="px-3 py-2 font-medium">{s?.code ?? '—'}</td>
                    <td className="px-3 py-2">{s?.legal_name || s?.search_name || '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{price}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => void p.removeSupplierRow(link.id)}
                        disabled={p.isReadOnly || !p.canUpdate || p.supplierActionBusy}
                        className="inline-flex items-center gap-1 text-sm font-medium text-error hover:underline disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Kaldır
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

/* ─────────────────────────────── Birimler ─────────────────────────────── */

/* ─────────────────────────────── Muhasebe ─────────────────────────────── */

function AccountingStep(p: {
  isReadOnly: boolean;
  glAccountCode: string;
  setGlAccountCode: (v: string) => void;
  currency: string;
  setCurrency: (v: string) => void;
}) {
  return (
    <SectionCard title="Muhasebe" icon={Monitor}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="GL Hesap kodu" hint="Muhasebe kayıtlarında kullanılacak hesap">
          <input
            type="text"
            value={p.glAccountCode}
            onChange={(e) => p.setGlAccountCode(e.target.value)}
            placeholder="Örn: 150.01.001"
            maxLength={20}
            disabled={p.isReadOnly}
            className={inputClass}
          />
        </Field>
        <Field label="Para birimi">
          <select
            value={p.currency}
            onChange={(e) => p.setCurrency(e.target.value)}
            disabled={p.isReadOnly}
            className={selectCls(!!p.currency)}
          >
            <option value="TRY">TRY — Türk Lirası</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
          </select>
        </Field>
      </div>
    </SectionCard>
  );
}

/* ─────────────────────────────── Migrasyon ─────────────────────────────── */

function MigrationStep(p: {
  isReadOnly: boolean;
  legacyNumber: string;
  setLegacyNumber: (v: string) => void;
  sourceSystem: string;
  setSourceSystem: (v: string) => void;
  migrationNotes: string;
  setMigrationNotes: (v: string) => void;
}) {
  return (
    <SectionCard title="Migrasyon" icon={ArrowUpRight}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Eski sistem numarası">
          <input
            type="text"
            value={p.legacyNumber}
            onChange={(e) => p.setLegacyNumber(e.target.value)}
            placeholder="Eski koddaki malzeme no"
            maxLength={50}
            disabled={p.isReadOnly}
            className={inputClass}
          />
        </Field>
        <Field label="Kaynak sistem">
          <input
            type="text"
            value={p.sourceSystem}
            onChange={(e) => p.setSourceSystem(e.target.value)}
            placeholder="Örn: SAP, LOGO, NETSIS…"
            maxLength={50}
            disabled={p.isReadOnly}
            className={inputClass}
          />
        </Field>
        <Field label="Notlar" className="sm:col-span-2">
          <textarea
            value={p.migrationNotes}
            onChange={(e) => p.setMigrationNotes(e.target.value)}
            placeholder="Aktarım sırasında dikkat edilecekler…"
            rows={3}
            disabled={p.isReadOnly}
            className={textareaClass}
          />
        </Field>
      </div>
    </SectionCard>
  );
}

/* ─────────────────────────────── BOM ─────────────────────────────── */

function BomStep({
  bomLoading,
  bomList,
  materialId,
}: {
  bomLoading: boolean;
  bomList: BomHeaderResponse[];
  materialId: string;
}) {
  return (
    <SectionCard title="Ürün ağacı (BOM)" icon={Layers}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-muted">Bu malzemeye bağlı BOM kayıtları.</p>
        <Link
          href={`/dashboard/bom/yeni?materialId=${encodeURIComponent(materialId)}`}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary bg-white px-3 text-xs font-semibold text-primary transition hover:bg-primary/10"
        >
          <Plus className="h-3.5 w-3.5" />
          Yeni BOM
        </Link>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Kod</th>
              <th className="px-3 py-2 font-semibold">Ad</th>
              <th className="px-3 py-2 font-semibold">Versiyon</th>
              <th className="px-3 py-2 font-semibold">Durum</th>
              <th className="px-3 py-2 font-semibold">Aktif</th>
              <th className="px-3 py-2 font-semibold w-20">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {bomLoading ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-text-muted">
                  <Loader2 className="inline h-4 w-4 animate-spin" /> Yükleniyor…
                </td>
              </tr>
            ) : bomList.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-text-muted">
                  Bu malzeme için BOM yok.{' '}
                  <Link
                    href={`/dashboard/bom/yeni?materialId=${encodeURIComponent(materialId)}`}
                    className="font-semibold text-primary hover:underline"
                  >
                    Yeni BOM oluşturun
                  </Link>
                  .
                </td>
              </tr>
            ) : (
              bomList.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/80">
                  <td className="px-3 py-2 font-medium text-text-heading">{b.bom_code}</td>
                  <td className="px-3 py-2 text-text-body">{b.name}</td>
                  <td className="px-3 py-2 tabular-nums">{b.version}</td>
                  <td className="px-3 py-2">{b.status}</td>
                  <td className="px-3 py-2">
                    {b.is_active ? (
                      <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Evet
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        Hayır
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Link
                      href={`/dashboard/bom/duzenle/${b.id}`}
                      className="text-sm font-semibold text-primary hover:underline"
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
    </SectionCard>
  );
}

/* ─────────────────────────────── Stok hareketleri ─────────────────────────────── */

function MovementsStep({
  movementsLoading,
  stockMovements,
}: {
  movementsLoading: boolean;
  stockMovements: StockMovementResponse[];
}) {
  return (
    <SectionCard title="Stok hareketleri" icon={Activity}>
      <p className="mb-2 text-xs text-text-muted">Malzeme için oluşan giriş/çıkış hareketlerinin geçmişi.</p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Tarih</th>
              <th className="px-3 py-2 font-semibold">Tür</th>
              <th className="px-3 py-2 font-semibold min-w-[180px]">Açıklama</th>
              <th className="px-3 py-2 font-semibold text-right">Miktar</th>
              <th className="px-3 py-2 font-semibold">Ref. tipi</th>
              <th className="px-3 py-2 font-semibold min-w-[150px]">İşlemi yapan</th>
              <th className="px-3 py-2 font-semibold">Not</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {movementsLoading ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-text-muted">
                  <Loader2 className="inline h-4 w-4 animate-spin" /> Yükleniyor…
                </td>
              </tr>
            ) : stockMovements.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-text-muted">
                  Bu malzeme için stok hareketi bulunamadı.
                </td>
              </tr>
            ) : (
              stockMovements.map((mv) => (
                <tr key={mv.id} className="hover:bg-slate-50/80">
                  <td className="px-3 py-2 tabular-nums text-text-body whitespace-nowrap">
                    {new Date(mv.movement_date).toLocaleString('tr-TR')}
                  </td>
                  <td className="px-3 py-2 font-mono font-medium text-text-heading">{mv.movement_type}</td>
                  <td className="px-3 py-2 text-text-body">{mv.movement_type_label_tr ?? '—'}</td>
                  <td
                    className={cn(
                      'px-3 py-2 tabular-nums text-right font-semibold',
                      Number(mv.quantity) >= 0 ? 'text-emerald-600' : 'text-error',
                    )}
                  >
                    {Number(mv.quantity) >= 0 ? '+' : ''}
                    {Number(mv.quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-3 py-2 text-text-muted">{mv.reference_type ?? '—'}</td>
                  <td className="px-3 py-2 text-text-body text-sm max-w-[180px] break-words">
                    {mv.created_by_display ?? '—'}
                  </td>
                  <td className="px-3 py-2 text-text-muted max-w-[180px] truncate">{mv.note ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
