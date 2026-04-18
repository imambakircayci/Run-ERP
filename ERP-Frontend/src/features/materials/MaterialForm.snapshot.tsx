'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Dices, Layers, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import {
  BOM_VIEW,
  MATERIAL_CREATE,
  MATERIAL_UPDATE,
  MATERIAL_VIEW,
  STOCK_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { listBomsByMaterial, produceBom } from '@/features/bom/services/bomApi';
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
  WithholdingCodeOption,
} from '@/types';
import type { AxiosError } from 'axios';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { BranchScopeFields } from '@/components/branch/BranchScopeFields';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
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

export type MaterialFormTabId = 'general' | 'stock' | 'migration' | 'suppliers' | 'bom' | 'movements';

type TabId = MaterialFormTabId;

const selectClass =
  'block w-full h-12 px-4 rounded-xl border border-border bg-white text-text-heading text-base focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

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

export type MaterialFormProps = {
  mode: 'create' | 'edit';
  materialId?: string;
  initialMaterial?: MaterialResponse | null;
  readOnly?: boolean;
  /** URL veya üst sayfadan (örn. `?tab=bom`) sekme seçimi */
  initialTab?: MaterialFormTabId;
  /** `create` iken: `standard` = paket tanımı yok (varsayılan); `full` = paket seçenekleri (özel ekranlar) */
  creationScope?: 'standard' | 'full';
  onSaved?: () => void;
};

export default function MaterialForm({
  mode,
  materialId,
  initialMaterial,
  readOnly = false,
  initialTab,
  creationScope,
  onSaved,
}: MaterialFormProps) {
  const router = useRouter();
  const { hasAllPermissions } = usePermissions();
  const canCreate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_CREATE]);
  const canUpdate = hasAllPermissions([MATERIAL_VIEW, MATERIAL_UPDATE]);
  const canViewBom = hasAllPermissions([BOM_VIEW]);
  const canViewStock = hasAllPermissions([STOCK_VIEW]);
  const isReadOnly = readOnly || (mode === 'edit' && !canUpdate);
  const creationScopeResolved = creationScope ?? (mode === 'create' ? 'standard' : 'full');
  const hidePackageOnCreate = mode === 'create' && creationScopeResolved === 'standard';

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
  const [bundleType, setBundleType] = useState<string | null>(null);
  const [manualMaterialNumber, setManualMaterialNumber] = useState(false);
  const [allBranchesMaterial, setAllBranchesMaterial] = useState(false);
  const [branchIdsMaterial, setBranchIdsMaterial] = useState<string[]>([]);
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);

  // Montaj Yap modal state (STATIC bundle)
  const [produceModalBomId, setProduceModalBomId] = useState<string | null>(null);
  const [produceQty, setProduceQty] = useState('1');
  const [produceLoading, setProduceLoading] = useState(false);
  const [produceError, setProduceError] = useState('');
  const [produceSuccess, setProduceSuccess] = useState('');
  const materialNumberInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const materialTypeSelectRef = useRef<HTMLSelectElement | null>(null);
  const baseUnitSelectRef = useRef<HTMLSelectElement | null>(null);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [u, g, s, vat, wh] = await Promise.all([
        listUnitsOfMeasure(),
        listMaterialGroups(),
        getSuppliers(),
        listTurkeyVatRates().catch(() => []),
        listWithholdingCodes().catch(() => []),
      ]);
      setUnits(u);
      setGroups(g);
      setSupplierCatalog(s);
      setVatRateOptions(vat.length ? vat : FALLBACK_TURKEY_VAT_OPTIONS);
      setWithholdingOptions(wh);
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
    setBundleType(m.bundle_type ?? null);
    setAllBranchesMaterial(Boolean(m.all_branches));
    setBranchIdsMaterial(Array.isArray(m.branch_ids) ? [...m.branch_ids] : []);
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
    if (!materialType) {
      setFormError('Önce malzeme türü seçin.');
      setTab('general');
      requestAnimationFrame(() => materialTypeSelectRef.current?.focus());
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

  async function handleProduce(bomId: string) {
    const qty = Number(produceQty);
    if (!qty || qty <= 0) {
      setProduceError('Geçerli bir miktar girin.');
      return;
    }
    setProduceLoading(true);
    setProduceError('');
    setProduceSuccess('');
    try {
      await produceBom(bomId, { quantity: String(qty) });
      setProduceSuccess('Montaj tamamlandı. Stok hareketleri oluşturuldu.');
      setProduceModalBomId(null);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setProduceError(e?.response?.data?.message ?? 'Montaj işlemi başarısız.');
    } finally {
      setProduceLoading(false);
    }
  }

  const enabledWithholdingOptions = useMemo(
    () => withholdingOptions.filter((w) => w.is_enabled),
    [withholdingOptions],
  );

  const tabs: { id: TabId; label: string; subtitle: string }[] = useMemo(() => {
    const base: { id: TabId; label: string; subtitle: string }[] = [
      { id: 'general', label: 'Genel veriler', subtitle: 'Temel malzeme bilgileri' },
      { id: 'stock', label: 'Stok ve fiyat', subtitle: 'Stok seviyeleri ve değerleme' },
      { id: 'migration', label: 'Migrasyon', subtitle: 'Eski sistem eşleme alanları' },
      { id: 'suppliers', label: 'Tedarikçi atama', subtitle: 'Tedarikçi bağlantıları' },
    ];
    if (canViewBom) {
      base.push({ id: 'bom', label: 'Ürün ağacı (BOM)', subtitle: 'Bileşen ve montaj yönetimi' });
    }
    if (canViewStock && mode === 'edit' && materialId) {
      base.push({ id: 'movements', label: 'Stok hareketleri', subtitle: 'Geçmiş hareket kayıtları' });
    }
    return base;
  }, [canViewBom, canViewStock, mode, materialId]);
  const activeTabIndex = Math.max(0, tabs.findIndex((x) => x.id === tab));
  const canSubmitCurrentTab = !isReadOnly && tab !== 'movements' && (mode === 'create' ? canCreate : canUpdate);
  const hasPrevTab = activeTabIndex > 0;
  const hasNextTab = activeTabIndex < tabs.length - 1;
  const progressPercent = tabs.length > 1 ? Math.round((activeTabIndex / (tabs.length - 1)) * 100) : 100;

  function goPrevTab() {
    if (!hasPrevTab) return;
    setTab(tabs[activeTabIndex - 1]!.id);
  }

  function goNextTab() {
    if (!hasNextTab) return;
    setTab(tabs[activeTabIndex + 1]!.id);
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
      focusField(materialTypeSelectRef.current);
      return;
    }
    if (!description.trim()) {
      setFormError('Malzeme tanımı zorunludur.');
      focusField(descriptionTextareaRef.current);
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
    if (!window.confirm(confirmationMessage)) {
      return;
    }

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
          bundle_type: hidePackageOnCreate ? undefined : bundleType ?? undefined,
          legacy_material_number: legacyNumber.trim() || undefined,
          source_system: sourceSystem.trim() || undefined,
          migration_notes: migrationNotes.trim() || undefined,
          all_branches: allBranchesMaterial,
          branch_ids: allBranchesMaterial ? [] : branchIdsMaterial,
        });
        setSuccess('Malzeme oluşturuldu.');
        const redirectTab = tab === 'bom' && canViewBom ? '&tab=bom' : '';
        router.replace(`/dashboard/materials/duzenle/${created.id}?view=true${redirectTab}`);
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
          bundle_type: bundleType,
          legacy_material_number: legacyNumber.trim() || null,
          source_system: sourceSystem.trim() || null,
          migration_notes: migrationNotes.trim() || null,
          all_branches: allBranchesMaterial,
          branch_ids: allBranchesMaterial ? [] : branchIdsMaterial,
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
    <div className="space-y-7">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/materials"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-3xl font-bold text-text-heading">
            {mode === 'create' ? 'Yeni malzeme' : isReadOnly ? 'Malzeme görüntüle' : 'Malzeme düzenle'}
          </h1>
          <p className="mt-1.5 text-base text-text-body">
            {mode === 'create'
              ? 'Tenant veritabanınıza yeni malzeme kartı ekleyin.'
              : `No: ${materialNumber} — ${materialTypeLabel(materialType)}`}
          </p>
        </div>
        {canSubmitCurrentTab && (
          <Button type="submit" form="material-form" disabled={submitting || loadingRefs || !units.length}>
            {submitting ? 'Kaydediliyor…' : mode === 'create' ? 'Oluştur' : 'Güncelle'}
          </Button>
        )}
        {isReadOnly && mode === 'edit' && materialId && canUpdate && (
          <Link
            href={`/dashboard/materials/duzenle/${materialId}`}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-primary bg-white px-4 text-sm font-semibold text-primary hover:bg-primary/8 transition-colors"
          >
            <Pencil className="h-4 w-4" />
            Düzenle
          </Link>
        )}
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

      <div className="rounded-2xl border border-border bg-card px-5 py-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-1 lg:flex-nowrap">
          {tabs.map((t, idx) => {
            const isDone = idx < activeTabIndex;
            const isActive = idx === activeTabIndex;
            return (
              <div key={t.id} className="flex min-w-0 flex-1 items-center">
                <button
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'group flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                    isActive ? 'bg-primary/10' : 'hover:bg-slate-50',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold',
                      isActive
                        ? 'border-primary bg-primary text-white'
                        : isDone
                          ? 'border-primary/30 bg-primary/10 text-primary'
                          : 'border-border bg-slate-100 text-text-muted',
                    )}
                  >
                    {isDone ? <Check className="h-4 w-4" /> : idx + 1}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        'block truncate text-sm font-semibold',
                        isActive ? 'text-primary' : isDone ? 'text-text-heading' : 'text-text-body',
                      )}
                    >
                      {t.label}
                    </span>
                    <span className="block truncate text-xs text-text-muted">{t.subtitle}</span>
                  </span>
                </button>
                {idx < tabs.length - 1 && (
                  <span
                    className={cn('mx-1 hidden h-px w-5 shrink-0 lg:block', isDone ? 'bg-primary/50' : 'bg-border')}
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
            aria-hidden
          />
        </div>
        <p className="mt-2 text-xs text-text-muted">
          Adım {activeTabIndex + 1} / {tabs.length}
        </p>
      </div>

      <form
        id="material-form"
        onSubmit={handleSubmit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
          const target = event.target as HTMLElement | null;
          if (!target) return;
          if (target instanceof HTMLTextAreaElement) return;
          if (target instanceof HTMLInputElement) {
            const type = (target.type || '').toLowerCase();
            if (type === 'button' || type === 'submit' || type === 'reset') return;
            event.preventDefault();
          }
        }}
        className="space-y-6"
      >
        <div
          className={cn(
            'grid gap-7',
          )}
        >
          <div className="space-y-6">
        {tab === 'general' && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-5">
            <BranchScopeFields
              branches={branchCatalog}
              loading={branchesLoading}
              allBranches={allBranchesMaterial}
              selectedBranchIds={branchIdsMaterial}
              onAllBranchesChange={(v) => {
                setAllBranchesMaterial(v);
                if (v) setBranchIdsMaterial([]);
              }}
              onToggleBranch={(id) => {
                setAllBranchesMaterial(false);
                setBranchIdsMaterial((prev) => {
                  const s = new Set(prev);
                  if (s.has(id)) s.delete(id);
                  else s.add(id);
                  return [...s];
                });
              }}
              disabled={isReadOnly}
            />
            <div className="rounded-xl border border-border bg-slate-50/70 px-4 py-3">
              <h2 className="text-lg font-semibold text-text-heading">Genel veriler</h2>
              <p className="text-xs text-text-muted">Malzeme tanımı, sınıflandırma ve temel alanlar</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-slate-800">Malzeme numarası</span>
                {mode === 'create' && (
                  <div className="flex flex-wrap gap-2">
                    {!manualMaterialNumber ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setManualMaterialNumber(true)}
                        disabled={isReadOnly}
                      >
                        Harici numara ver
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="shrink-0"
                        onClick={() => {
                          setManualMaterialNumber(false);
                          void handleSuggestNumber();
                        }}
                        disabled={isReadOnly || nextBusy}
                      >
                        Otomatik sıra
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="shrink-0 px-3"
                      onClick={() => void handleSuggestNumber()}
                      disabled={isReadOnly || nextBusy || !materialType}
                      title="Seçili türe göre sıradaki numarayı al"
                    >
                      {nextBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />}
                      <span className="ml-1.5 hidden sm:inline">Sıradaki</span>
                    </Button>
                  </div>
                )}
                <Input
                  ref={materialNumberInputRef}
                  label=""
                  value={materialNumber}
                  onChange={(e) => setMaterialNumber(e.target.value)}
                  required
                  maxLength={40}
                  disabled={isReadOnly || mode === 'edit' || (mode === 'create' && !manualMaterialNumber)}
                  className="w-full"
                  aria-label="Malzeme numarası"
                />
                <p className="text-xs text-text-muted">
                  {mode === 'edit'
                    ? 'Düzenlemede numara değiştirilemez.'
                    : manualMaterialNumber
                      ? 'Harici numara modu: istediğiniz kodu girebilirsiniz (benzersiz olmalı).'
                      : 'Numara kayıt anında otomatik verilir. İsterseniz “Sıradaki” ile önizleme alabilirsiniz.'}
                </p>
              </div>
              <div />
              <Input
                ref={nameInputRef}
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
                  ref={materialTypeSelectRef}
                  className={selectClass}
                  value={materialType}
                  onChange={(e) => setMaterialType(e.target.value)}
                  disabled={isReadOnly || mode === 'edit'}
                >
                  <option value="">— Seçin —</option>
                  {MATERIAL_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                {mode === 'create' && (
                  <p className="text-xs text-text-muted">
                    Önek: HM hammadde, YM yarı mamul, M mamul, TM ticari mal, H hizmet. Paket kartları için{' '}
                    <Link href="/dashboard/materials/paketler/yeni" className="font-semibold text-primary underline-offset-2 hover:underline">
                      Paket / Set
                    </Link>{' '}
                    menüsünü kullanın.
                  </p>
                )}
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
                  ref={baseUnitSelectRef}
                  className={selectClass}
                  value={baseUnitId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setBaseUnitId(next);
                    if (mode === 'create') {
                      setPurchaseUnitId(next);
                      setSalesUnitId(next);
                      setStockUnitId(next);
                    }
                  }}
                  disabled={isReadOnly || loadingRefs || mode === 'edit'}
                >
                  <option value="">— Seçin —</option>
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
              <Input
                label="Para birimi"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                maxLength={3}
                disabled={isReadOnly}
              />
              <Input
                label="Marka"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                maxLength={120}
                disabled={isReadOnly}
              />
              <div className="space-y-1.5">
                <label htmlFor="mat-vat-purchase" className="block text-sm font-semibold text-slate-800">
                  Alış KDV %
                </label>
                <select
                  id="mat-vat-purchase"
                  className={selectClass}
                  value={purchaseVatRate}
                  onChange={(e) => setPurchaseVatRate(e.target.value)}
                  disabled={isReadOnly || loadingRefs}
                >
                  <option value="">— Seçin —</option>
                  {vatSelectOptions.map((o) => (
                    <option key={`p-${o.rate_percent}`} value={o.rate_percent}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="mat-vat-sales" className="block text-sm font-semibold text-slate-800">
                  Satış KDV %
                </label>
                <select
                  id="mat-vat-sales"
                  className={selectClass}
                  value={salesVatRate}
                  onChange={(e) => setSalesVatRate(e.target.value)}
                  disabled={isReadOnly || loadingRefs}
                >
                  <option value="">— Seçin —</option>
                  {vatSelectOptions.map((o) => (
                    <option key={`s-${o.rate_percent}`} value={o.rate_percent}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-text-muted">Türkiye standart KDV dilimleri; yalnızca listedekiler kaydedilir.</p>
              </div>
              <Input
                label="ÖTV %"
                type="number"
                step="0.01"
                value={otvRate}
                onChange={(e) => setOtvRate(e.target.value)}
                disabled={isReadOnly}
              />
              <div className="space-y-1.5">
                <label htmlFor="mat-withholding" className="block text-sm font-semibold text-slate-800">
                  Tevkifat kodu
                </label>
                <select
                  id="mat-withholding"
                  className={selectClass}
                  value={withholdingCode}
                  onChange={(e) => setWithholdingCode(e.target.value)}
                  disabled={isReadOnly || loadingRefs}
                >
                  <option value="">— Tevkifat yok —</option>
                  {enabledWithholdingOptions.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} — {w.name} ({w.rate_label})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="mat-desc" className="block text-sm font-semibold text-slate-800">
                  Uzun açıklama
                </label>
                <textarea
                  ref={descriptionTextareaRef}
                  id="mat-desc"
                  className="block w-full min-h-[100px] px-4 py-2 rounded-xl border border-border bg-white text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={4000}
                  disabled={isReadOnly}
                />
              </div>
            </div>

            {!hidePackageOnCreate && (
              <div className="border-t border-border pt-4 space-y-3">
                <p className="text-sm font-semibold text-slate-800">Paket / Set Malzeme Tanımı</p>
                <div className="space-y-3">
                  <label className="flex items-start gap-3 cursor-pointer group">
                    <input
                      type="radio"
                      name="bundle_type"
                      value=""
                      className="mt-1 accent-primary"
                      checked={bundleType === null}
                      onChange={() => setBundleType(null)}
                      disabled={isReadOnly}
                    />
                    <div>
                      <span className="block text-sm font-medium text-slate-800">Bu malzeme bir paket/set değil (normal malzeme)</span>
                      <span className="block text-xs text-text-muted">Stok takibi ve satınalma/üretim standart akışı uygulanır.</span>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 cursor-pointer group">
                    <input
                      type="radio"
                      name="bundle_type"
                      value="DYNAMIC"
                      className="mt-1 accent-primary"
                      checked={bundleType === 'DYNAMIC'}
                      onChange={() => setBundleType('DYNAMIC')}
                      disabled={isReadOnly}
                    />
                    <div>
                      <span className="block text-sm font-medium text-slate-800">Sipariş Anında Hazırlanır — Dinamik Paket</span>
                      <span className="block text-xs text-text-muted">
                        Bu paketin kendi stoğu tutulmaz. Satış yapıldığında içindeki bileşenler stoktan otomatik düşer.
                      </span>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 cursor-pointer group">
                    <input
                      type="radio"
                      name="bundle_type"
                      value="STATIC"
                      className="mt-1 accent-primary"
                      checked={bundleType === 'STATIC'}
                      onChange={() => setBundleType('STATIC')}
                      disabled={isReadOnly}
                    />
                    <div>
                      <span className="block text-sm font-medium text-slate-800">Önceden Hazırlanıp Rafa Konur — Statik Paket</span>
                      <span className="block text-xs text-text-muted">
                        Bu paketin stoğu tutulur. Satmak için önce Montaj Yap işlemi yapılmalıdır.
                      </span>
                    </div>
                  </label>
                </div>
                {bundleType && (
                  <p className="text-xs text-text-muted rounded-xl bg-slate-50 border border-slate-100 px-4 py-2">
                    {bundleType === 'DYNAMIC'
                      ? 'Dinamik Paket seçildi. BOM sekmesinden bileşenlerini tanımlayın.'
                      : 'Statik Paket seçildi. BOM sekmesinden bileşenlerini tanımlayın; satış öncesi Montaj Yap işlemi yapılmalıdır.'}
                  </p>
                )}
              </div>
            )}
          </Card>
        )}

        {tab === 'stock' && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-7">
            <div className="rounded-xl border border-border bg-slate-50/70 px-4 py-3">
              <h2 className="text-lg font-semibold text-text-heading">Stok ve fiyat</h2>
              <p className="text-xs text-text-muted">Stok parametreleri, fiyatlandırma ve ölçü birimi detayları</p>
            </div>
            <p className="text-xs text-text-muted rounded-xl border border-violet-100 bg-violet-50/90 px-4 py-3 leading-relaxed">
              Stok, <strong>merkez (varsayılan) depo</strong> üzerinden izlenir; yeni bakiye ve hareketler bu depoya
              yazılır. Çoklu depo modunda diğer depolar için transfer veya mal kabulde depo seçilir. Tüm depoları{' '}
              <Link
                href="/dashboard/stock/bakiyeler"
                className="font-semibold text-violet-800 underline underline-offset-2 hover:text-violet-950"
              >
                Stok bakiyeleri
              </Link>{' '}
              ekranından görebilirsiniz.
            </p>

            {mode === 'edit' && canViewStock && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                <p className="mb-3 text-sm font-semibold text-slate-700">Güncel stok bakiyesi</p>
                {stockBalance ? (
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg bg-white border border-border p-3">
                      <p className="text-xs text-text-muted">Elde bulunan</p>
                      <p className="mt-1 text-lg font-bold text-text-heading tabular-nums">
                        {Number(stockBalance.on_hand_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border p-3">
                      <p className="text-xs text-text-muted">Rezerv</p>
                      <p className="mt-1 text-lg font-bold text-amber-600 tabular-nums">
                        {Number(stockBalance.reserved_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border p-3">
                      <p className="text-xs text-text-muted">Kullanılabilir</p>
                      <p className="mt-1 text-lg font-bold text-emerald-600 tabular-nums">
                        {Number(stockBalance.available_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-text-muted">Stok hareketi bulunamadı veya yükleniyor…</p>
                )}
              </div>
            )}

            {mode === 'edit' && initialMaterial && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 space-y-3">
                <h3 className="text-sm font-semibold text-text-heading">Sistem özeti (salt okunur)</h3>
                <p className="text-xs text-text-muted leading-relaxed">
                  Karttaki alış/satış fiyatları manuel referanstır. Aşağıdaki değerler mal kabul (101) ve satış
                  teslimat (601) hareketlerinden hesaplanır.
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                  <div className="rounded-lg bg-white border border-border px-3 py-2">
                    <p className="text-xs text-text-muted">Son alış birim fiyatı (hesaplanan)</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-text-heading">
                      {fmtAnalyticsQty(initialMaterial.last_purchase_unit_price ?? null)}{' '}
                      <span className="text-text-muted font-normal">{initialMaterial.currency}</span>
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-border px-3 py-2">
                    <p className="text-xs text-text-muted">Ortalama alış birim fiyatı (MAP)</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-text-heading">
                      {fmtAnalyticsQty(initialMaterial.average_purchase_unit_price ?? null)}{' '}
                      <span className="text-text-muted font-normal">{initialMaterial.currency}</span>
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-border px-3 py-2">
                    <p className="text-xs text-text-muted">Son alış hareketi zamanı</p>
                    <p className="mt-0.5 font-semibold text-text-heading">
                      {fmtAnalyticsTs(initialMaterial.last_purchase_at ?? null)}
                    </p>
                  </div>
                </div>
                {initialMaterial.movement_analytics && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm pt-1">
                    <div className="rounded-lg bg-white border border-border px-3 py-2">
                      <p className="text-xs text-text-muted">Son alış miktarı (101)</p>
                      <p className="mt-0.5 font-semibold tabular-nums">
                        {fmtAnalyticsQty(initialMaterial.movement_analytics.last_purchase_quantity)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border px-3 py-2">
                      <p className="text-xs text-text-muted">Ortalama alış miktarı (101)</p>
                      <p className="mt-0.5 font-semibold tabular-nums">
                        {fmtAnalyticsQty(initialMaterial.movement_analytics.average_purchase_quantity)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border px-3 py-2">
                      <p className="text-xs text-text-muted">101 hareket sayısı</p>
                      <p className="mt-0.5 font-semibold tabular-nums">
                        {initialMaterial.movement_analytics.purchase_receipt_movement_count}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border px-3 py-2">
                      <p className="text-xs text-text-muted">Son satış miktarı (601)</p>
                      <p className="mt-0.5 font-semibold tabular-nums">
                        {fmtAnalyticsQty(initialMaterial.movement_analytics.last_sales_quantity)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border px-3 py-2">
                      <p className="text-xs text-text-muted">Ortalama satış miktarı (601)</p>
                      <p className="mt-0.5 font-semibold tabular-nums">
                        {fmtAnalyticsQty(initialMaterial.movement_analytics.average_sales_quantity)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-border px-3 py-2">
                      <p className="text-xs text-text-muted">601 hareket sayısı</p>
                      <p className="mt-0.5 font-semibold tabular-nums">
                        {initialMaterial.movement_analytics.sales_delivery_movement_count}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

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
                        {u.code} — {u.name}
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
                        {u.code} — {u.name}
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
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </Card>
        )}

        {tab === 'migration' && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-5">
            <div className="rounded-xl border border-border bg-slate-50/70 px-4 py-3">
              <h2 className="text-lg font-semibold text-text-heading">Migrasyon</h2>
              <p className="text-xs text-text-muted">Eski ERP sistemlerinden taşınan referans alanları</p>
            </div>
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

        {tab === 'suppliers' && mode === 'create' && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-3">
            <div className="rounded-xl border border-border bg-slate-50/70 px-4 py-3">
              <h2 className="text-lg font-semibold text-text-heading">Tedarikçi atama</h2>
              <p className="text-xs text-text-muted">Kaydı tamamladıktan sonra tedarikçi eşlemesi yapılır</p>
            </div>
            <p className="text-sm text-text-body">
              Tedarikçi eşlemesi kayıtlı malzeme kartına bağlanır. Önce zorunlu alanları doldurup{' '}
              <strong>Oluştur</strong> ile kaydı tamamlayın; ardından bu sekmeden tedarikçi ekleyebilirsiniz.
            </p>
          </Card>
        )}

        {tab === 'suppliers' && mode === 'edit' && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-5">
            <div className="rounded-xl border border-border bg-slate-50/70 px-4 py-3">
              <h2 className="text-lg font-semibold text-text-heading">Tedarikçi atama</h2>
              <p className="text-xs text-text-muted">Tedarikçi rolü tanımlı cari kartları malzemeye bağlayın</p>
            </div>
            <p className="text-xs text-text-muted">
              Tedarikçi rolü tanımlı cari kayıtları listelenir. Atamalar anında sunucuya kaydedilir.
            </p>
            <div className="flex flex-wrap gap-2 items-end">
              <div className="min-w-[200px] flex-1 space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Tedarikçi</label>
                <select
                  className={selectClass}
                  value={supplierPickId}
                  onChange={(e) => setSupplierPickId(e.target.value)}
                  disabled={isReadOnly || loadingRefs || suppliersLoading || supplierActionBusy || !canUpdate}
                >
                  <option value="">— Seçin —</option>
                  {supplierCatalog
                    .filter((s) => !supplierLinks.some((l) => l.partner_id === s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.legal_name || s.search_name || s.id}
                      </option>
                    ))}
                </select>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void addSupplierRow()}
                disabled={isReadOnly || !canUpdate || suppliersLoading || supplierActionBusy}
              >
                <Plus className="h-4 w-4" />
                Ekle
              </Button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Öncelik</th>
                    <th className="px-4 py-2 font-semibold">Kod</th>
                    <th className="px-4 py-2 font-semibold">Ad</th>
                    <th className="px-4 py-2 font-semibold">Liste fiyatı</th>
                    <th className="px-4 py-2 font-semibold w-28">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {suppliersLoading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-text-muted">
                        <Loader2 className="inline h-5 w-5 animate-spin" /> Yükleniyor…
                      </td>
                    </tr>
                  ) : supplierLinks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-text-muted">
                        Henüz tedarikçi eklenmedi.
                      </td>
                    </tr>
                  ) : (
                    supplierLinks.map((link) => {
                      const s = supplierCatalog.find((p) => p.id === link.partner_id);
                      const price =
                        link.supplier_price != null && String(link.supplier_price).trim() !== ''
                          ? `${Number(link.supplier_price).toLocaleString('tr-TR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 4,
                            })} ${link.currency}`
                          : '—';
                      return (
                        <tr key={link.id}>
                          <td className="px-4 py-2">{link.is_preferred ? 'Evet' : '—'}</td>
                          <td className="px-4 py-2 font-medium">{s?.code ?? '—'}</td>
                          <td className="px-4 py-2">{s?.legal_name || s?.search_name || '—'}</td>
                          <td className="px-4 py-2 tabular-nums">{price}</td>
                          <td className="px-4 py-2">
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 text-error text-sm font-medium hover:underline disabled:opacity-40"
                              onClick={() => void removeSupplierRow(link.id)}
                              disabled={isReadOnly || !canUpdate || supplierActionBusy}
                            >
                              <Trash2 className="h-4 w-4" />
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
          </Card>
        )}

        {tab === 'bom' && canViewBom && mode === 'create' && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-5">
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
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-text-heading flex items-center gap-2">
                  <Layers className="h-5 w-5 text-primary" aria-hidden />
                  {bundleType === 'DYNAMIC'
                    ? 'Dinamik Paket Bileşenleri'
                    : bundleType === 'STATIC'
                    ? 'Statik Paket — Ürün Ağacı (BOM)'
                    : 'Ürün ağacı (BOM)'}
                </h2>
                <p className="mt-1 text-sm text-text-body">
                  {bundleType === 'DYNAMIC'
                    ? 'Bu dinamik paketin kendi stoğu tutulmaz. Bileşenler satış anında stoktan otomatik düşülür.'
                    : bundleType === 'STATIC'
                    ? 'Statik paket: Satış öncesi "Montaj Yap" ile bileşenler stoktan düşer, bu ürün stoğa girer.'
                    : 'Bu malzeme için tanımlı BOM kayıtları. Detay ve üretim için BOM modülüne geçin.'}
                </p>
              </div>
              <Link
                href={`/dashboard/bom/yeni?materialId=${encodeURIComponent(materialId)}`}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-primary bg-white px-4 text-sm font-semibold text-primary hover:bg-primary/8 shadow-sm"
              >
                Yeni BOM
              </Link>
            </div>

            {/* Dinamik Paket bilgi kutusu */}
            {bundleType === 'DYNAMIC' && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 flex items-start gap-3">
                <span className="text-blue-500 text-lg leading-none mt-0.5">ℹ</span>
                <div>
                  <p className="text-sm font-semibold text-blue-800">Dinamik Paket — Stok Tutulmaz</p>
                  <p className="mt-0.5 text-xs text-blue-700">
                    Bu paketin elde/rezerv/kullanılabilir stoğu sıfır olarak görünür. Sipariş verildiğinde
                    aşağıdaki bileşenler stoktan otomatik düşer. Stok bakiyeleri listesinde bu ürün gösterilmez.
                  </p>
                </div>
              </div>
            )}

            {/* Statik Paket: Montaj Yap butonu */}
            {bundleType === 'STATIC' && bomList.length > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1">
                  <p className="text-sm font-semibold text-emerald-800">Montaj Yap</p>
                  <p className="mt-0.5 text-xs text-emerald-700">
                    Bileşenleri stoktan düşer ve bu paketin stoğuna üretim girişi (131) yapar.
                  </p>
                  {produceSuccess && (
                    <p className="mt-1 text-xs text-emerald-700 font-medium">{produceSuccess}</p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="primary"
                  className="shrink-0"
                  onClick={() => {
                    setProduceModalBomId(bomList[0]!.id);
                    setProduceQty('1');
                    setProduceError('');
                    setProduceSuccess('');
                  }}
                  disabled={!bomList[0]?.is_active || bomList[0]?.status !== 'ACTIVE'}
                >
                  Montaj Yap
                </Button>
              </div>
            )}

            {/* BOM tablosu */}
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
                        {bundleType
                          ? 'Henüz bileşen tanımlanmamış. '
                          : 'Bu malzeme için BOM yok. '}
                        <Link href={`/dashboard/bom/yeni?materialId=${materialId}`} className="font-semibold text-primary hover:underline">
                          {bundleType ? 'Bileşen ekleyin' : 'Yeni BOM oluşturun'}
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
                        <td className="px-4 py-2 flex items-center gap-3">
                          <Link
                            href={`/dashboard/bom/duzenle/${b.id}`}
                            className="font-semibold text-primary hover:underline"
                          >
                            Aç
                          </Link>
                          {bundleType === 'STATIC' && b.is_active && b.status === 'ACTIVE' && (
                            <button
                              type="button"
                              className="text-xs font-semibold text-emerald-700 hover:underline"
                              onClick={() => {
                                setProduceModalBomId(b.id);
                                setProduceQty('1');
                                setProduceError('');
                                setProduceSuccess('');
                              }}
                            >
                              Montaj Yap
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {/* Montaj Yap modal (STATIC bundle) */}
        {produceModalBomId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4">
              <h3 className="text-lg font-bold text-text-heading">Montaj Yap</h3>
              <p className="text-sm text-text-body">
                Kaç adet üretilecek? Bileşenler stoktan düşer, bu paket stoğuna girer.
              </p>
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Üretim miktarı</label>
                <input
                  type="number"
                  min="0.0001"
                  step="1"
                  value={produceQty}
                  onChange={(e) => setProduceQty(e.target.value)}
                  className="block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary"
                  autoFocus
                />
              </div>
              {produceError && (
                <p className="text-sm text-error">{produceError}</p>
              )}
              <div className="flex gap-3 justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setProduceModalBomId(null)}
                  disabled={produceLoading}
                >
                  İptal
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void handleProduce(produceModalBomId)}
                  disabled={produceLoading}
                >
                  {produceLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Onayla'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {tab === 'movements' && canViewStock && mode === 'edit' && materialId && (
          <Card className="rounded-2xl border-slate-200/90 p-7 space-y-5">
            <div className="rounded-xl border border-border bg-slate-50/70 px-4 py-3">
              <h2 className="text-lg font-semibold text-text-heading">Stok hareketleri</h2>
              <p className="text-xs text-text-muted">Malzeme için oluşan giriş/çıkış hareketlerinin geçmişi</p>
            </div>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Tarih</th>
                    <th className="px-4 py-2 font-semibold">Tür</th>
                    <th className="px-4 py-2 font-semibold min-w-[200px]">Tür açıklaması</th>
                    <th className="px-4 py-2 font-semibold text-right">Miktar</th>
                    <th className="px-4 py-2 font-semibold">Referans tipi</th>
                    <th className="px-4 py-2 font-semibold min-w-[180px]">İşlemi yapan</th>
                    <th className="px-4 py-2 font-semibold">Not</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movementsLoading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-text-muted">
                        <Loader2 className="inline h-5 w-5 animate-spin" /> Yükleniyor…
                      </td>
                    </tr>
                  ) : stockMovements.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-text-muted">
                        Bu malzeme için stok hareketi bulunamadı.
                      </td>
                    </tr>
                  ) : (
                    stockMovements.map((mv) => (
                      <tr key={mv.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2 tabular-nums text-text-body whitespace-nowrap">
                          {new Date(mv.movement_date).toLocaleString('tr-TR')}
                        </td>
                        <td className="px-4 py-2 font-mono font-medium text-text-heading">{mv.movement_type}</td>
                        <td className="px-4 py-2 text-text-body text-sm max-w-[280px]">
                          {mv.movement_type === '131' && bundleType === 'STATIC'
                            ? 'Montaj Girişi (+)'
                            : mv.movement_type === '261' && bundleType === 'STATIC'
                            ? 'Montaj Çıkışı (-)'
                            : mv.movement_type === '261' && bundleType === 'DYNAMIC'
                            ? 'Paket Bileşeni Çıkışı (-)'
                            : (mv.movement_type_label_tr ?? '—')}
                        </td>
                        <td className={`px-4 py-2 tabular-nums text-right font-semibold ${Number(mv.quantity) >= 0 ? 'text-emerald-600' : 'text-error'}`}>
                          {Number(mv.quantity) >= 0 ? '+' : ''}{Number(mv.quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-4 py-2 text-text-muted">{mv.reference_type ?? '—'}</td>
                        <td className="px-4 py-2 text-text-body text-sm max-w-[220px] break-words">
                          {mv.created_by_display ?? '—'}
                        </td>
                        <td className="px-4 py-2 text-text-muted max-w-[200px] truncate">{mv.note ?? '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

          </div>

        </div>

        {canSubmitCurrentTab && (
          <div className="rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-text-muted">
                Adım {activeTabIndex + 1} / {tabs.length}
              </p>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" onClick={goPrevTab} disabled={!hasPrevTab}>
                  <ChevronLeft className="h-4 w-4" />
                  Geri
                </Button>
                {hasNextTab && (
                  <Button type="button" onClick={goNextTab}>
                    İleri
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                )}
                <Button type="submit" disabled={submitting || loadingRefs || !units.length}>
                  {submitting ? 'Kaydediliyor…' : mode === 'create' ? 'Oluştur' : 'Güncelle'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}