'use client';
/* eslint-disable react-hooks/refs */

import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { getSuppliers } from '@/features/partners/services/partnerApi';
import { listBomsByMaterial } from '@/features/bom/services/bomApi';
import { materialTypeToNumberCategory } from '@/features/materials/materialNumberCategory';
import {
  addMaterialAlternative,
  addMaterialCustomerCode,
  addMaterialPriceHistory,
  createMaterial,
  deleteMaterialImage,
  deleteMaterialAlternative,
  getNextMaterialNumber,
  listMaterialAlternatives,
  listMaterialCustomerCodes,
  listMaterialPriceHistory,
  listMaterials,
  patchMaterial,
  uploadMaterialImage,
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
import { OTV_CODE_OPTIONS } from '@/features/materials/otvCodes';
import { getBalance, listMovements } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import type {
  APIResponse,
  BomHeaderResponse,
  MaterialAlternativeResponse,
  MaterialCustomerResponse,
  MaterialGroupResponse,
  MaterialPriceHistoryResponse,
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
import { parseDecimalFlexible } from '@/utils/amountInput';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Dices,
  FileText,
  Home,
  ImagePlus,
  Info,
  Layers,
  Loader2,
  Monitor,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Ruler,
  Save,
  ShieldCheck,
  Shuffle,
  Star,
  Trash2,
  Users,
  Warehouse,
  Building2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import AuthorizedImage from '@/components/ui/AuthorizedImage';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';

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

const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const MIN_IMAGE_EDGE_PX = 64;
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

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

function parseJsonObject(raw: string): Record<string, unknown> | null | undefined {
  const t = raw.trim();
  if (t === '') return undefined;
  try {
    const o = JSON.parse(t) as unknown;
    if (o && typeof o === 'object' && !Array.isArray(o)) return o as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

/** Stok seviyesi / tutar: TR binlik+ondalık güvenli ayrıştırma, geçersizse `fallback`. */
function decimalOrFallback(s: string, fallback = 0): number {
  const n = parseDecimalFlexible(s);
  return Number.isFinite(n) ? n : fallback;
}

function optionalIntString(s: string): number | null | undefined {
  const t = s.trim();
  if (t === '') return undefined;
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? n : null;
}

function optionalDecimalString(s: string): number | string | null | undefined {
  const t = s.trim();
  if (t === '') return undefined;
  // Binlik nokta + ondalık virgül (TR) güvenli ayrıştırma: `1.500,5` → 1500.5
  const n = parseDecimalFlexible(t);
  return Number.isFinite(n) ? n : null;
}

async function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error('Görsel okunamadı.'));
      image.src = objectUrl;
    });
    return dims;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export type MaterialFormTabId =
  | 'general'
  | 'physical'
  | 'quality'
  | 'stock'
  | 'tax'
  | 'suppliers'
  | 'accounting'
  | 'migration'
  | 'alternates'
  | 'customers'
  | 'bom'
  | 'movements'
  | 'other';

type TabId = MaterialFormTabId;

type StepDef = {
  id: TabId;
  label: string;
  icon: LucideIcon;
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

function priceHistoryEntryLabel(kind: string): string {
  const labels: Record<string, string> = {
    manual_form: 'Manuel kayıt',
    material_card_purchase: 'Liste alış (kart)',
    material_card_sales: 'Liste satış (kart)',
    purchase_receipt_line: 'Mal kabul',
    sales_delivery_line: 'Satış teslimat',
    sales_invoice_line: 'Satış fatura',
  };
  return labels[kind] ?? kind;
}

function AccordionPanel({
  title,
  icon: Icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  icon: LucideIcon;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-text-heading transition hover:bg-slate-50"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-primary" />
          <span className="truncate">{title}</span>
        </span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-text-muted transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open ? <div className="border-t border-border px-4 py-4">{children}</div> : null}
    </div>
  );
}

function MaterialImageUpload({
  disabled,
  readOnly,
  currentImageUrl,
  pendingImageUrl,
  pendingFileName,
  markedForRemoval,
  busy,
  onPickFile,
  onMarkRemoval,
}: {
  disabled: boolean;
  readOnly: boolean;
  currentImageUrl: string;
  pendingImageUrl: string;
  pendingFileName: string;
  markedForRemoval: boolean;
  busy: boolean;
  onPickFile: (file: File) => void;
  onMarkRemoval: () => void;
}) {
  const shownImage = pendingImageUrl || (markedForRemoval ? '' : currentImageUrl);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onPickFile(file);
    e.currentTarget.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onPickFile(file);
  };

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        className={cn(
          'rounded-lg border border-dashed border-border bg-slate-50 p-3',
          disabled ? 'opacity-70' : 'hover:border-primary/50 hover:bg-primary-soft/20',
        )}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-[64px] w-[64px] overflow-hidden rounded-md border border-border bg-white">
            {shownImage ? (
              <AuthorizedImage
                src={shownImage}
                alt="Malzeme görseli"
                width={64}
                height={64}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-text-muted">
                <Package className="h-5 w-5" />
              </div>
            )}
          </div>
          <div className="min-w-[180px] flex-1">
            <p className="text-xs font-semibold text-text-body">JPG/PNG/WEBP, max 5 MB, min 64x64 px</p>
            <p className="mt-0.5 text-[11px] text-text-muted">
              {markedForRemoval
                ? 'Görsel kayıttan kaldırılacak.'
                : pendingFileName
                  ? `Yeni dosya: ${pendingFileName}`
                  : shownImage
                    ? 'Kayıtlı görsel'
                    : 'Henüz görsel yüklenmedi'}
            </p>
          </div>
          {!readOnly ? (
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-text-body transition hover:bg-slate-50">
                <ImagePlus className="h-3.5 w-3.5" />
                {shownImage ? 'Değiştir' : 'Dosya seç'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={disabled}
                  onChange={handleInputChange}
                />
              </label>
              <button
                type="button"
                disabled={disabled || (!shownImage && !pendingFileName)}
                onClick={onMarkRemoval}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-text-body transition hover:bg-slate-50 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Kaldır
              </button>
            </div>
          ) : null}
        </div>
      </div>
      {busy ? <p className="text-[11px] text-text-muted">Görsel işleniyor...</p> : null}
    </div>
  );
}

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
  const canCreate = true;
  const canViewBom = true;
  const canViewStock = true;
  const canUpdate = true;
  const isReadOnly = readOnly || (mode === 'edit' && !canUpdate);

  const [tab, setTab] = useState<TabId>(() => initialTab ?? 'general');

  useEffect(() => {
    if (!initialTab) return;
    if (initialTab === 'accounting') {
      setTab('tax');
      return;
    }
    if (
      initialTab === 'quality' ||
      initialTab === 'physical' ||
      initialTab === 'migration' ||
      initialTab === 'alternates' ||
      initialTab === 'customers'
    ) {
      setTab('other');
      return;
    }
    setTab(initialTab);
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitConfirmed, setSubmitConfirmed] = useState(false);
  /** Diğer sekmesi (`other-*`) burada yok → varsayılan kapalı; diğer sekmelerde accordion’lar açık başlar. */
  const [accordionOpen, setAccordionOpen] = useState<Record<string, boolean>>({
    'gen-ops': true,
    'tax-vergi': true,
    'tax-accounting': true,
  });
  const toggleAccordion = useCallback((key: string) => {
    setAccordionOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);
  const isAccordionOpen = useCallback((key: string) => Boolean(accordionOpen[key]), [accordionOpen]);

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
  const [otvCode, setOtvCode] = useState('');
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

  const [materialBundleType, setMaterialBundleType] = useState<'STATIC' | 'DYNAMIC' | null>(null);
  const [salesDiscountRateForm, setSalesDiscountRateForm] = useState('0');
  const [internalNoteForm, setInternalNoteForm] = useState('');
  const [assemblyDurationForm, setAssemblyDurationForm] = useState('');
  const [assemblyUnitForm, setAssemblyUnitForm] = useState<'HOUR' | 'MINUTE' | 'DAY'>('HOUR');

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
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);

  const [weightNet, setWeightNet] = useState('');
  const [weightGross, setWeightGross] = useState('');
  const [volume, setVolume] = useState('');
  const [lengthCm, setLengthCm] = useState('');
  const [widthCm, setWidthCm] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [packageType, setPackageType] = useState('');
  const [unitsPerPackage, setUnitsPerPackage] = useState('');
  const [customsTariff, setCustomsTariff] = useState('');
  const [countryOrigin, setCountryOrigin] = useState('');
  const [importDutyRate, setImportDutyRate] = useState('');
  const [shelfLifeDays, setShelfLifeDays] = useState('');
  const [expiryTracking, setExpiryTracking] = useState(false);
  const [minRemainingShelfPct, setMinRemainingShelfPct] = useState('');
  const [storageTempMin, setStorageTempMin] = useState('');
  const [storageTempMax, setStorageTempMax] = useState('');
  const [humidityMin, setHumidityMin] = useState('');
  const [humidityMax, setHumidityMax] = useState('');
  const [storageConditions, setStorageConditions] = useState('');
  const [hazardousMaterial, setHazardousMaterial] = useState(false);
  const [hazardousClass, setHazardousClass] = useState('');
  const [qualityInspection, setQualityInspection] = useState(false);
  const [inspectionType, setInspectionType] = useState('');
  const [certificateRequired, setCertificateRequired] = useState(false);
  const [tolerancePlus, setTolerancePlus] = useState('');
  const [toleranceMinus, setToleranceMinus] = useState('');
  const [purchaseBlocked, setPurchaseBlocked] = useState(false);
  const [salesBlocked, setSalesBlocked] = useState(false);
  const [productionBlocked, setProductionBlocked] = useState(false);
  const [discontinuationDate, setDiscontinuationDate] = useState('');
  const [abcClass, setAbcClass] = useState('');
  const [xyzClass, setXyzClass] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [pendingImagePreviewUrl, setPendingImagePreviewUrl] = useState('');
  const [removeImageRequested, setRemoveImageRequested] = useState(false);
  const [imageActionBusy, setImageActionBusy] = useState(false);
  const [documentUrlsJson, setDocumentUrlsJson] = useState('');
  const [glAccountsJson, setGlAccountsJson] = useState('');

  const [alternatives, setAlternatives] = useState<MaterialAlternativeResponse[]>([]);
  const [alternativesLoading, setAlternativesLoading] = useState(false);
  const [altSearch, setAltSearch] = useState('');
  const [altPickId, setAltPickId] = useState('');
  const [altCatalog, setAltCatalog] = useState<MaterialResponse[]>([]);
  const [altBusy, setAltBusy] = useState(false);

  const [customers, setCustomers] = useState<MaterialCustomerResponse[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [custPartnerId, setCustPartnerId] = useState('');
  const [custCode, setCustCode] = useState('');
  const [custName, setCustName] = useState('');
  const [custBusy, setCustBusy] = useState(false);

  const [priceHistory, setPriceHistory] = useState<MaterialPriceHistoryResponse[]>([]);
  const [priceHistoryLoading, setPriceHistoryLoading] = useState(false);
  const [phDate, setPhDate] = useState('');
  const [phPrice, setPhPrice] = useState('');
  const [phNotes, setPhNotes] = useState('');
  const [phBusy, setPhBusy] = useState(false);

  const materialNumberInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const baseUnitSelectRef = useRef<HTMLSelectElement | null>(null);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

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
    setOtvCode(m.special_consumption_tax_code ?? '');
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
    setMaterialBundleType(
      m.bundle_type === 'STATIC' || m.bundle_type === 'DYNAMIC' ? m.bundle_type : null,
    );
    setSalesDiscountRateForm(
      m.sales_discount_rate != null && m.sales_discount_rate !== ''
        ? numFromApi(m.sales_discount_rate, '0')
        : '0',
    );
    setInternalNoteForm(m.internal_note ?? '');
    setAssemblyDurationForm(
      m.assembly_duration != null && m.assembly_duration !== ''
        ? numFromApi(m.assembly_duration, '')
        : '',
    );
    setAssemblyUnitForm(
      m.assembly_duration_unit === 'MINUTE' || m.assembly_duration_unit === 'DAY'
        ? m.assembly_duration_unit
        : 'HOUR',
    );
    setLegacyNumber(m.legacy_material_number ?? '');
    setSourceSystem(m.source_system ?? '');
    setMigrationNotes(m.migration_notes ?? '');
    setAllBranchesMaterial(Boolean(m.all_branches));
    setBranchIdsMaterial(Array.isArray(m.branch_ids) ? [...m.branch_ids] : []);
    setDefaultWarehouseId(m.default_warehouse_id ?? '');
    setWarehouseIds(
      Array.isArray(m.warehouse_ids) && m.warehouse_ids.length > 0
        ? [...m.warehouse_ids]
        : m.default_warehouse_id
          ? [m.default_warehouse_id]
          : [],
    );
    setWeightNet(numFromApi(m.weight_net ?? undefined, ''));
    setWeightGross(numFromApi(m.weight_gross ?? undefined, ''));
    setVolume(numFromApi(m.volume ?? undefined, ''));
    setLengthCm(numFromApi(m.length ?? undefined, ''));
    setWidthCm(numFromApi(m.width ?? undefined, ''));
    setHeightCm(numFromApi(m.height ?? undefined, ''));
    setPackageType(m.package_type ?? '');
    setUnitsPerPackage(m.units_per_package != null ? String(m.units_per_package) : '');
    setCustomsTariff(m.customs_tariff_number ?? '');
    setCountryOrigin((m.country_of_origin ?? '').toUpperCase());
    setImportDutyRate(numFromApi(m.import_duty_rate ?? undefined, ''));
    setShelfLifeDays(m.shelf_life_days != null ? String(m.shelf_life_days) : '');
    setExpiryTracking(Boolean(m.expiry_tracking_enabled));
    setMinRemainingShelfPct(numFromApi(m.min_remaining_shelf_life_pct ?? undefined, ''));
    setStorageTempMin(numFromApi(m.storage_temperature_min ?? undefined, ''));
    setStorageTempMax(numFromApi(m.storage_temperature_max ?? undefined, ''));
    setHumidityMin(numFromApi(m.humidity_min ?? undefined, ''));
    setHumidityMax(numFromApi(m.humidity_max ?? undefined, ''));
    setStorageConditions(m.storage_conditions ?? '');
    setHazardousMaterial(Boolean(m.hazardous_material));
    setHazardousClass(m.hazardous_class ?? '');
    setQualityInspection(Boolean(m.quality_inspection_required));
    setInspectionType(m.inspection_type ?? '');
    setCertificateRequired(Boolean(m.certificate_required));
    setTolerancePlus(numFromApi(m.tolerance_plus ?? undefined, ''));
    setToleranceMinus(numFromApi(m.tolerance_minus ?? undefined, ''));
    setPurchaseBlocked(Boolean(m.purchase_blocked));
    setSalesBlocked(Boolean(m.sales_blocked));
    setProductionBlocked(Boolean(m.production_blocked));
    setDiscontinuationDate(m.discontinuation_date?.slice(0, 10) ?? '');
    setAbcClass((m.abc_class ?? '').toUpperCase());
    setXyzClass((m.xyz_class ?? '').toUpperCase());
    setImageUrl(m.image_url ?? '');
    setThumbnailUrl(m.thumbnail_url ?? '');
    setPendingImageFile(null);
    setPendingImagePreviewUrl('');
    setRemoveImageRequested(false);
    try {
      setDocumentUrlsJson(m.document_urls ? JSON.stringify(m.document_urls, null, 2) : '');
    } catch {
      setDocumentUrlsJson('');
    }
    try {
      setGlAccountsJson(m.gl_accounts ? JSON.stringify(m.gl_accounts, null, 2) : '');
    } catch {
      setGlAccountsJson('');
    }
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
    if (mode !== 'edit' || !materialId || tab !== 'other') return;
    let cancelled = false;
    setAlternativesLoading(true);
    setCustomersLoading(true);
    setPriceHistoryLoading(true);
    void Promise.all([
      listMaterialAlternatives(materialId),
      listMaterials({ limit: 400 }),
      listMaterialCustomerCodes(materialId),
      listMaterialPriceHistory(materialId),
    ])
      .then(([altRows, matRows, custRows, phRows]) => {
        if (!cancelled) {
          setAlternatives(altRows);
          setAltCatalog(matRows.filter((r) => r.id !== materialId));
          setCustomers(custRows);
          setPriceHistory(phRows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAlternatives([]);
          setAltCatalog([]);
          setCustomers([]);
          setPriceHistory([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAlternativesLoading(false);
          setCustomersLoading(false);
          setPriceHistoryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, materialId, tab]);

  useEffect(() => {
    if ((tab === 'bom' || tab === 'movements') && mode === 'create') setTab('general');
    if (tab === 'bom' && !canViewBom) setTab('general');
    if (tab === 'bom' && mode === 'edit' && !materialId) setTab('general');
    if (tab === 'movements' && !canViewStock) setTab('general');
    if (tab === 'movements' && mode === 'edit' && !materialId) setTab('general');
    if (tab === 'quality' || tab === 'physical' || tab === 'migration') setTab('other');
    if (tab === 'accounting') setTab('tax');
    if (tab === 'alternates' || tab === 'customers') setTab('other');
  }, [tab, canViewBom, canViewStock, mode, materialId]);

  useEffect(() => {
    return () => {
      if (pendingImagePreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(pendingImagePreviewUrl);
      }
    };
  }, [pendingImagePreviewUrl]);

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
    if (warehousesForMaterialScope.length === 0) return;
    const inScope = new Set(warehousesForMaterialScope.map((w) => w.id));
    setWarehouseIds((prev) => {
      const next = prev.filter((id) => inScope.has(id));
      return next.length === prev.length ? prev : next;
    });
    if (defaultWarehouseId && !inScope.has(defaultWarehouseId)) {
      setDefaultWarehouseId('');
    }
  }, [warehousesLoading, warehousesForMaterialScope, defaultWarehouseId]);

  useEffect(() => {
    if (warehouseIds.length === 0) {
      if (defaultWarehouseId) setDefaultWarehouseId('');
      return;
    }
    if (!defaultWarehouseId || !warehouseIds.includes(defaultWarehouseId)) {
      setDefaultWarehouseId(warehouseIds[0]);
    }
  }, [warehouseIds, defaultWarehouseId]);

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
      { id: 'tax', label: 'Vergi & Muhasebe', icon: FileText },
      { id: 'suppliers', label: 'Tedarikçi', icon: Users },
      { id: 'bom', label: 'BOM', icon: Layers },
      { id: 'movements', label: 'Stok hareketler', icon: Activity },
      { id: 'other', label: 'Diğer', icon: MoreHorizontal },
    ];
    if (mode === 'create') {
      return base.filter((s) => s.id !== 'bom' && s.id !== 'movements');
    }
    return base;
  }, [mode]);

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

  async function addAltRow() {
    if (!materialId || !altPickId || isReadOnly || !canUpdate) return;
    setAltBusy(true);
    setFormError('');
    try {
      const row = await addMaterialAlternative(materialId, {
        alternative_material_id: altPickId,
        priority: 0,
        substitution_mode: 'EQUIVALENT',
      });
      setAlternatives((prev) => [...prev, row]);
      setAltPickId('');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setAltBusy(false);
    }
  }

  async function removeAltRow(altId: string) {
    if (!materialId || isReadOnly || !canUpdate) return;
    setAltBusy(true);
    setFormError('');
    try {
      await deleteMaterialAlternative(materialId, altId);
      setAlternatives((prev) => prev.filter((x) => x.id !== altId));
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setAltBusy(false);
    }
  }

  async function addCustomerRow() {
    if (!materialId || !custPartnerId || !custCode.trim() || isReadOnly || !canUpdate) return;
    setCustBusy(true);
    setFormError('');
    try {
      const row = await addMaterialCustomerCode(materialId, {
        partner_id: custPartnerId,
        customer_material_code: custCode.trim(),
        customer_material_name: custName.trim() || undefined,
      });
      setCustomers((prev) => [...prev, row]);
      setCustPartnerId('');
      setCustCode('');
      setCustName('');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setCustBusy(false);
    }
  }

  async function addPriceRow() {
    if (!materialId || !phDate || isReadOnly || !canUpdate) return;
    const p = Number(phPrice.replace(',', '.'));
    if (!Number.isFinite(p)) {
      setFormError('Geçerli bir fiyat girin.');
      return;
    }
    setPhBusy(true);
    setFormError('');
    try {
      const row = await addMaterialPriceHistory(materialId, {
        effective_date: phDate,
        unit_price: p,
        currency: currency.trim().toUpperCase() || 'TRY',
        source: 'MANUAL',
        entry_kind: 'manual_form',
        notes: phNotes.trim() || undefined,
      });
      setPriceHistory((prev) => [row, ...prev]);
      setPhDate('');
      setPhPrice('');
      setPhNotes('');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setPhBusy(false);
    }
  }

  async function handlePickImage(file: File) {
    if (isReadOnly || !canSubmit || submitting) return;
    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setFormError('Sadece JPG, PNG veya WEBP yükleyebilirsiniz.');
      setTab('other');
      return;
    }
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      setFormError('Görsel boyutu 5 MB limitini aşıyor.');
      setTab('other');
      return;
    }
    try {
      const dims = await getImageDimensions(file);
      if (Math.min(dims.width, dims.height) < MIN_IMAGE_EDGE_PX) {
        setFormError('Görselin kısa kenarı en az 64 px olmalı.');
        setTab('other');
        return;
      }
    } catch {
      setFormError('Görsel dosyası okunamadı.');
      setTab('other');
      return;
    }
    if (pendingImagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(pendingImagePreviewUrl);
    }
    setPendingImageFile(file);
    setPendingImagePreviewUrl(URL.createObjectURL(file));
    setRemoveImageRequested(false);
    setFormError('');
  }

  function handleRemoveImageRequest() {
    if (isReadOnly || !canSubmit || submitting) return;
    if (pendingImagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(pendingImagePreviewUrl);
    }
    setPendingImagePreviewUrl('');
    setPendingImageFile(null);
    setRemoveImageRequested(true);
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
      setFormError('Oluşturma işlemi yapılamadı.');
      return;
    }
    if (mode === 'edit' && !canUpdate) {
      setFormError('Güncelleme işlemi yapılamadı.');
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
    if (!submitConfirmed) {
      setConfirmOpen(true);
      return;
    }
    setSubmitConfirmed(false);

    const docUrls = parseJsonObject(documentUrlsJson);
    const glAcc = parseJsonObject(glAccountsJson);
    if (documentUrlsJson.trim() && docUrls === null) {
      setFormError('Döküman URL’leri JSON formatında olmalıdır.');
      setTab('other');
      return;
    }
    if (glAccountsJson.trim() && glAcc === null) {
      setFormError('GL hesapları JSON formatında olmalıdır.');
      setTab('other');
      return;
    }

    const extendedCreate: Record<string, unknown> = {
      expiry_tracking_enabled: expiryTracking,
      hazardous_material: hazardousMaterial,
      quality_inspection_required: qualityInspection,
      certificate_required: certificateRequired,
      purchase_blocked: purchaseBlocked,
      sales_blocked: salesBlocked,
      production_blocked: productionBlocked,
    };
    const wn = optionalDecimalString(weightNet);
    if (wn !== undefined) extendedCreate.weight_net = wn;
    const wg = optionalDecimalString(weightGross);
    if (wg !== undefined) extendedCreate.weight_gross = wg;
    const vol = optionalDecimalString(volume);
    if (vol !== undefined) extendedCreate.volume = vol;
    const len = optionalDecimalString(lengthCm);
    if (len !== undefined) extendedCreate.length = len;
    const wid = optionalDecimalString(widthCm);
    if (wid !== undefined) extendedCreate.width = wid;
    const hei = optionalDecimalString(heightCm);
    if (hei !== undefined) extendedCreate.height = hei;
    if (packageType.trim()) extendedCreate.package_type = packageType.trim().toUpperCase();
    const upp = optionalIntString(unitsPerPackage);
    if (upp !== undefined) extendedCreate.units_per_package = upp;
    if (customsTariff.trim()) extendedCreate.customs_tariff_number = customsTariff.trim();
    if (countryOrigin.trim()) extendedCreate.country_of_origin = countryOrigin.trim().toUpperCase();
    const idr = optionalDecimalString(importDutyRate);
    if (idr !== undefined) extendedCreate.import_duty_rate = idr;
    const sld = optionalIntString(shelfLifeDays);
    if (sld !== undefined) extendedCreate.shelf_life_days = sld;
    const mr = optionalDecimalString(minRemainingShelfPct);
    if (mr !== undefined) extendedCreate.min_remaining_shelf_life_pct = mr;
    const stmin = optionalDecimalString(storageTempMin);
    if (stmin !== undefined) extendedCreate.storage_temperature_min = stmin;
    const stmax = optionalDecimalString(storageTempMax);
    if (stmax !== undefined) extendedCreate.storage_temperature_max = stmax;
    const hmin = optionalDecimalString(humidityMin);
    if (hmin !== undefined) extendedCreate.humidity_min = hmin;
    const hmax = optionalDecimalString(humidityMax);
    if (hmax !== undefined) extendedCreate.humidity_max = hmax;
    if (storageConditions.trim()) extendedCreate.storage_conditions = storageConditions.trim();
    if (hazardousClass.trim()) extendedCreate.hazardous_class = hazardousClass.trim();
    if (inspectionType.trim()) extendedCreate.inspection_type = inspectionType.trim().toUpperCase();
    const tp = optionalDecimalString(tolerancePlus);
    if (tp !== undefined) extendedCreate.tolerance_plus = tp;
    const tm = optionalDecimalString(toleranceMinus);
    if (tm !== undefined) extendedCreate.tolerance_minus = tm;
    if (discontinuationDate.trim()) extendedCreate.discontinuation_date = discontinuationDate.trim();
    if (abcClass.trim()) extendedCreate.abc_class = abcClass.trim().toUpperCase();
    if (xyzClass.trim()) extendedCreate.xyz_class = xyzClass.trim().toUpperCase();
    if (docUrls !== undefined) extendedCreate.document_urls = docUrls ?? null;
    if (glAcc !== undefined) extendedCreate.gl_accounts = glAcc ?? null;

    const extendedPatch: Record<string, unknown> = {
      expiry_tracking_enabled: expiryTracking,
      hazardous_material: hazardousMaterial,
      quality_inspection_required: qualityInspection,
      certificate_required: certificateRequired,
      purchase_blocked: purchaseBlocked,
      sales_blocked: salesBlocked,
      production_blocked: productionBlocked,
      weight_net: weightNet.trim() === '' ? null : optionalDecimalString(weightNet) ?? null,
      weight_gross: weightGross.trim() === '' ? null : optionalDecimalString(weightGross) ?? null,
      volume: volume.trim() === '' ? null : optionalDecimalString(volume) ?? null,
      length: lengthCm.trim() === '' ? null : optionalDecimalString(lengthCm) ?? null,
      width: widthCm.trim() === '' ? null : optionalDecimalString(widthCm) ?? null,
      height: heightCm.trim() === '' ? null : optionalDecimalString(heightCm) ?? null,
      package_type: packageType.trim() === '' ? null : packageType.trim().toUpperCase(),
      units_per_package: unitsPerPackage.trim() === '' ? null : optionalIntString(unitsPerPackage) ?? null,
      customs_tariff_number: customsTariff.trim() === '' ? null : customsTariff.trim(),
      country_of_origin: countryOrigin.trim() === '' ? null : countryOrigin.trim().toUpperCase(),
      import_duty_rate: importDutyRate.trim() === '' ? null : optionalDecimalString(importDutyRate) ?? null,
      shelf_life_days: shelfLifeDays.trim() === '' ? null : optionalIntString(shelfLifeDays) ?? null,
      min_remaining_shelf_life_pct:
        minRemainingShelfPct.trim() === '' ? null : optionalDecimalString(minRemainingShelfPct) ?? null,
      storage_temperature_min:
        storageTempMin.trim() === '' ? null : optionalDecimalString(storageTempMin) ?? null,
      storage_temperature_max:
        storageTempMax.trim() === '' ? null : optionalDecimalString(storageTempMax) ?? null,
      humidity_min: humidityMin.trim() === '' ? null : optionalDecimalString(humidityMin) ?? null,
      humidity_max: humidityMax.trim() === '' ? null : optionalDecimalString(humidityMax) ?? null,
      storage_conditions: storageConditions.trim() === '' ? null : storageConditions.trim(),
      hazardous_class: hazardousClass.trim() === '' ? null : hazardousClass.trim(),
      inspection_type: inspectionType.trim() === '' ? null : inspectionType.trim().toUpperCase(),
      tolerance_plus: tolerancePlus.trim() === '' ? null : optionalDecimalString(tolerancePlus) ?? null,
      tolerance_minus: toleranceMinus.trim() === '' ? null : optionalDecimalString(toleranceMinus) ?? null,
      discontinuation_date: discontinuationDate.trim() === '' ? null : discontinuationDate.trim(),
      abc_class: abcClass.trim() === '' ? null : abcClass.trim().toUpperCase(),
      xyz_class: xyzClass.trim() === '' ? null : xyzClass.trim().toUpperCase(),
      document_urls: documentUrlsJson.trim() === '' ? null : docUrls ?? null,
      gl_accounts: glAccountsJson.trim() === '' ? null : glAcc ?? null,
    };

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
      let savedMaterialId = materialId ?? '';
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
          special_consumption_tax_code: otvCode.trim() || undefined,
          withholding_tax_code: withholdingCode.trim() || undefined,
          stock_management_enabled: isService ? false : stockManagement,
          batch_tracking_enabled: isService ? false : batchTracking,
          serial_tracking_enabled: isService ? false : serialTracking,
          allow_negative_stock: isService ? false : allowNegative,
          min_stock_level: decimalOrFallback(minStock),
          max_stock_level: decimalOrFallback(maxStock),
          critical_stock_level: decimalOrFallback(criticalStock),
          reorder_quantity: reorderQty.trim() === '' ? undefined : decimalOrFallback(reorderQty),
          lead_time_days: optionalIntString(leadTimeDays),
          gtin: gtin.trim() || undefined,
          gl_account_code: glAccountCode.trim() || undefined,
          is_active: isActive,
          legacy_material_number: legacyNumber.trim() || undefined,
          source_system: sourceSystem.trim() || undefined,
          migration_notes: migrationNotes.trim() || undefined,
          all_branches: allBranchesMaterial,
          branch_ids: allBranchesMaterial ? [] : branchIdsMaterial,
          ...(isService
            ? {}
            : {
                default_warehouse_id: defaultWarehouseId || undefined,
                warehouse_ids: warehouseIds,
              }),
          ...extendedCreate,
        } as import('@/types').MaterialCreatePayload);
        savedMaterialId = created.id;
        setSuccess('Malzeme oluşturuldu.');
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
          special_consumption_tax_code: otvCode.trim() || null,
          withholding_tax_code: withholdingCode.trim() || null,
          stock_management_enabled: isService ? false : stockManagement,
          batch_tracking_enabled: isService ? false : batchTracking,
          serial_tracking_enabled: isService ? false : serialTracking,
          allow_negative_stock: isService ? false : allowNegative,
          min_stock_level: decimalOrFallback(minStock),
          max_stock_level: decimalOrFallback(maxStock),
          critical_stock_level: decimalOrFallback(criticalStock),
          reorder_quantity: reorderQty.trim() === '' ? null : decimalOrFallback(reorderQty),
          lead_time_days: leadTimeDays.trim() === '' ? null : optionalIntString(leadTimeDays) ?? null,
          gtin: gtin.trim() || null,
          gl_account_code: glAccountCode.trim() || null,
          is_active: isActive,
          legacy_material_number: legacyNumber.trim() || null,
          source_system: sourceSystem.trim() || null,
          migration_notes: migrationNotes.trim() || null,
          all_branches: allBranchesMaterial,
          branch_ids: allBranchesMaterial ? [] : branchIdsMaterial,
          default_warehouse_id: isService ? null : defaultWarehouseId || null,
          warehouse_ids: isService ? [] : warehouseIds,
          ...(materialBundleType
            ? {
                sales_discount_rate: Math.min(100, Math.max(0, Number(salesDiscountRateForm) || 0)),
                internal_note: internalNoteForm.trim() || null,
                assembly_duration:
                  materialBundleType === 'STATIC' && assemblyDurationForm.trim() !== ''
                    ? Math.max(0, Number(assemblyDurationForm) || 0)
                    : null,
                assembly_duration_unit:
                  materialBundleType === 'STATIC' && assemblyDurationForm.trim() !== ''
                    ? assemblyUnitForm
                    : null,
              }
            : {}),
          ...extendedPatch,
        } as import('@/types').MaterialPatchPayload);
        savedMaterialId = materialId;
        setSuccess('Malzeme güncellendi.');
      }

      if (savedMaterialId && pendingImageFile) {
        setImageActionBusy(true);
        const uploaded = await uploadMaterialImage(savedMaterialId, pendingImageFile);
        setImageUrl(uploaded.image_url);
        setThumbnailUrl(uploaded.thumbnail_url);
        if (pendingImagePreviewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(pendingImagePreviewUrl);
        }
        setPendingImagePreviewUrl('');
        setPendingImageFile(null);
        setRemoveImageRequested(false);
      } else if (savedMaterialId && removeImageRequested) {
        setImageActionBusy(true);
        await deleteMaterialImage(savedMaterialId);
        if (pendingImagePreviewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(pendingImagePreviewUrl);
        }
        setPendingImagePreviewUrl('');
        setPendingImageFile(null);
        setRemoveImageRequested(false);
        setImageUrl('');
        setThumbnailUrl('');
      }

      onSaved?.();
      if (mode === 'create' && savedMaterialId) {
        router.replace(`/dashboard/materials/duzenle/${savedMaterialId}?view=true`);
      }
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setFormError(axiosErr.response?.data?.message || 'İşlem tamamlanamadı.');
    } finally {
      setImageActionBusy(false);
      setSubmitting(false);
    }
  }

  const showForm =
    (mode === 'create' && canCreate) || (mode === 'edit' && initialMaterial && true);
  if (!showForm) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        {mode === 'create'
          ? 'Malzeme oluşturulamadı.'
          : 'Malzeme bilgisi yüklenemedi.'}
      </div>
    );
  }

  const headingTitle =
    mode === 'create' ? 'Yeni malzeme' : isReadOnly ? 'Malzeme görüntüle' : 'Malzeme düzenle';
  const submitLabel = mode === 'create' ? 'Oluştur' : 'Güncelle';

  return (
    <MaterialsWorkspaceShell>
      <MaterialsWorkspaceBody className="overflow-y-auto py-2 sm:py-3">
        <form
      ref={formRef}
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
      className="flex min-h-[calc(100vh-8rem)] w-full min-w-0 max-w-full flex-col"
    >
      {/* HEADER */}
      <div className="rounded-t-2xl border border-b-0 border-border bg-white">
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <Link
            href="/dashboard/materials/liste"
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
      <div className="flex-1 rounded-b-2xl border border-t-0 border-border bg-slate-50 p-4 sm:p-5 lg:p-6 xl:px-8">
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
            <>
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
              {mode === 'edit' && materialBundleType && (
                <SectionCard title="Paket / set alanları" icon={Package}>
                  <div className="space-y-4">
                    <p className="text-xs text-text-muted">
                      Paket tipi:{' '}
                      <strong>
                        {materialBundleType === 'STATIC' ? 'Statik (rafa üretim)' : 'Dinamik'}
                      </strong>
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Satış iskontosu %">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.01"
                          value={salesDiscountRateForm}
                          onChange={(e) => setSalesDiscountRateForm(e.target.value)}
                          disabled={isReadOnly}
                          className={inputClass}
                        />
                      </Field>
                      <div className="sm:col-span-2">
                        <Field label="İç not">
                          <textarea
                            value={internalNoteForm}
                            onChange={(e) => setInternalNoteForm(e.target.value)}
                            disabled={isReadOnly}
                            className={inputClass}
                            rows={3}
                          />
                        </Field>
                      </div>
                      {materialBundleType === 'STATIC' && (
                        <>
                          <Field label="Montaj süresi">
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              value={assemblyDurationForm}
                              onChange={(e) => setAssemblyDurationForm(e.target.value)}
                              disabled={isReadOnly}
                              className={inputClass}
                            />
                          </Field>
                          <Field label="Süre birimi">
                            <select
                              value={assemblyUnitForm}
                              onChange={(e) =>
                                setAssemblyUnitForm(e.target.value as 'HOUR' | 'MINUTE' | 'DAY')
                              }
                              disabled={isReadOnly}
                              className={selectCls(true)}
                            >
                              <option value="HOUR">Saat</option>
                              <option value="MINUTE">Dakika</option>
                              <option value="DAY">Gün</option>
                            </select>
                          </Field>
                        </>
                      )}
                    </div>
                  </div>
                </SectionCard>
              )}
              <AccordionPanel
                title="İşlem blokları ve sınıflandırma"
                icon={Monitor}
                open={isAccordionOpen('gen-ops')}
                onToggle={() => toggleAccordion('gen-ops')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <ToggleRow
                    title="Satınalma bloğu"
                    on={purchaseBlocked}
                    onChange={setPurchaseBlocked}
                    disabled={isReadOnly}
                  />
                  <ToggleRow
                    title="Satış bloğu"
                    on={salesBlocked}
                    onChange={setSalesBlocked}
                    disabled={isReadOnly}
                  />
                  <ToggleRow
                    title="Üretim bloğu"
                    on={productionBlocked}
                    onChange={setProductionBlocked}
                    disabled={isReadOnly}
                  />
                  <Field label="Üretimden kalkış tarihi">
                    <input
                      type="date"
                      value={discontinuationDate}
                      onChange={(e) => setDiscontinuationDate(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="ABC sınıfı">
                    <select
                      value={abcClass}
                      onChange={(e) => setAbcClass(e.target.value)}
                      disabled={isReadOnly}
                      className={selectCls(!!abcClass)}
                    >
                      <option value="">—</option>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                    </select>
                  </Field>
                  <Field label="XYZ sınıfı">
                    <select
                      value={xyzClass}
                      onChange={(e) => setXyzClass(e.target.value)}
                      disabled={isReadOnly}
                      className={selectCls(!!xyzClass)}
                    >
                      <option value="">—</option>
                      <option value="X">X</option>
                      <option value="Y">Y</option>
                      <option value="Z">Z</option>
                    </select>
                  </Field>
                  <Field label="Ürün görseli" className="sm:col-span-2">
                    <MaterialImageUpload
                      disabled={isReadOnly || submitting || imageActionBusy}
                      readOnly={isReadOnly}
                      currentImageUrl={thumbnailUrl || imageUrl}
                      pendingImageUrl={pendingImagePreviewUrl}
                      pendingFileName={pendingImageFile?.name ?? ''}
                      markedForRemoval={removeImageRequested}
                      busy={imageActionBusy}
                      onPickFile={(file) => {
                        void handlePickImage(file);
                      }}
                      onMarkRemoval={handleRemoveImageRequest}
                    />
                  </Field>
                </div>
              </AccordionPanel>
            </>
          )}

          {tab === 'other' && (
            <div className="flex flex-col gap-3">
              <p className="rounded-lg border border-border bg-white px-3 py-2 text-xs leading-relaxed text-text-muted">
                Fiziksel ölçüler, gümrük, depolama, kalite, migrasyon ve ilişkili kayıtlar. Tüm bölümler varsayılan
                olarak kapalıdır; ihtiyaç duyduğunuzda açın.
              </p>
              <AccordionPanel
                title="Fiziksel"
                icon={Ruler}
                open={isAccordionOpen('other-physical')}
                onToggle={() => toggleAccordion('other-physical')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Net ağırlık (kg)">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={weightNet}
                      onChange={(e) => setWeightNet(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Brüt ağırlık (kg)">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={weightGross}
                      onChange={(e) => setWeightGross(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Hacim (m³)">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={volume}
                      onChange={(e) => setVolume(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Boyut U / G / Y (cm)">
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={lengthCm}
                        onChange={(e) => setLengthCm(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                        placeholder="U"
                      />
                      <input
                        type="text"
                        value={widthCm}
                        onChange={(e) => setWidthCm(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                        placeholder="G"
                      />
                      <input
                        type="text"
                        value={heightCm}
                        onChange={(e) => setHeightCm(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                        placeholder="Y"
                      />
                    </div>
                  </Field>
                  <Field label="Ambalaj tipi">
                    <select
                      value={packageType}
                      onChange={(e) => setPackageType(e.target.value)}
                      disabled={isReadOnly}
                      className={selectCls(!!packageType)}
                    >
                      <option value="">—</option>
                      <option value="KOLI">Koli</option>
                      <option value="PALET">Palet</option>
                      <option value="VARIL">Varil</option>
                      <option value="TORBA">Torba</option>
                      <option value="DIGER">Diğer</option>
                    </select>
                  </Field>
                  <Field label="Paket başına adet">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={unitsPerPackage}
                      onChange={(e) => setUnitsPerPackage(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                </div>
              </AccordionPanel>
              <AccordionPanel
                title="Gümrük / menşei"
                icon={FileText}
                open={isAccordionOpen('other-customs')}
                onToggle={() => toggleAccordion('other-customs')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="GTİP">
                    <input
                      type="text"
                      value={customsTariff}
                      onChange={(e) => setCustomsTariff(e.target.value)}
                      maxLength={12}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Menşei (ISO-2)">
                    <input
                      type="text"
                      value={countryOrigin}
                      onChange={(e) => setCountryOrigin(e.target.value.toUpperCase())}
                      maxLength={2}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="İthalat vergi %">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={importDutyRate}
                      onChange={(e) => setImportDutyRate(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                </div>
              </AccordionPanel>
              <AccordionPanel
                title="Raf ömrü / depolama"
                icon={Warehouse}
                open={isAccordionOpen('other-storage')}
                onToggle={() => toggleAccordion('other-storage')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Raf ömrü (gün)">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={shelfLifeDays}
                      onChange={(e) => setShelfLifeDays(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <ToggleRow
                    title="SKT takibi"
                    on={expiryTracking}
                    onChange={setExpiryTracking}
                    disabled={isReadOnly}
                  />
                  {expiryTracking && (
                    <Field label="Min. kalan raf ömrü %" className="sm:col-span-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={minRemainingShelfPct}
                        onChange={(e) => setMinRemainingShelfPct(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                      />
                    </Field>
                  )}
                  <Field label="Sıcaklık min / max (°C)">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={storageTempMin}
                        onChange={(e) => setStorageTempMin(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                      />
                      <input
                        type="text"
                        value={storageTempMax}
                        onChange={(e) => setStorageTempMax(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                      />
                    </div>
                  </Field>
                  <Field label="Nem min / max (%)">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={humidityMin}
                        onChange={(e) => setHumidityMin(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                      />
                      <input
                        type="text"
                        value={humidityMax}
                        onChange={(e) => setHumidityMax(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                      />
                    </div>
                  </Field>
                  <Field label="Depolama koşulları" className="sm:col-span-2">
                    <textarea
                      value={storageConditions}
                      onChange={(e) => setStorageConditions(e.target.value)}
                      disabled={isReadOnly}
                      rows={2}
                      className={textareaClass}
                    />
                  </Field>
                  <ToggleRow
                    title="Tehlikeli madde"
                    on={hazardousMaterial}
                    onChange={setHazardousMaterial}
                    disabled={isReadOnly}
                  />
                  <Field label="ADR sınıfı">
                    <input
                      type="text"
                      value={hazardousClass}
                      onChange={(e) => setHazardousClass(e.target.value)}
                      disabled={isReadOnly || !hazardousMaterial}
                      className={inputClass}
                    />
                  </Field>
                </div>
              </AccordionPanel>
              <AccordionPanel
                title="Kalite kontrol"
                icon={ShieldCheck}
                open={isAccordionOpen('other-quality')}
                onToggle={() => toggleAccordion('other-quality')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <ToggleRow
                    title="Giriş kalite kontrolü zorunlu"
                    on={qualityInspection}
                    onChange={setQualityInspection}
                    disabled={isReadOnly}
                  />
                  <Field label="Denetim türü">
                    <select
                      value={inspectionType}
                      onChange={(e) => setInspectionType(e.target.value)}
                      disabled={isReadOnly}
                      className={selectCls(!!inspectionType)}
                    >
                      <option value="">—</option>
                      <option value="INCOMING">Giriş</option>
                      <option value="OUTGOING">Çıkış</option>
                      <option value="BOTH">Her ikisi</option>
                    </select>
                  </Field>
                  <ToggleRow
                    title="Sertifika zorunlu"
                    on={certificateRequired}
                    onChange={setCertificateRequired}
                    disabled={isReadOnly}
                  />
                  <Field label="+ Tolerans %">
                    <input
                      type="text"
                      value={tolerancePlus}
                      onChange={(e) => setTolerancePlus(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="- Tolerans %">
                    <input
                      type="text"
                      value={toleranceMinus}
                      onChange={(e) => setToleranceMinus(e.target.value)}
                      disabled={isReadOnly}
                      className={inputClass}
                    />
                  </Field>
                </div>
              </AccordionPanel>
              <AccordionPanel
                title="Migrasyon"
                icon={ArrowUpRight}
                open={isAccordionOpen('other-migration')}
                onToggle={() => toggleAccordion('other-migration')}
              >
                <MigrationStep
                  isReadOnly={isReadOnly}
                  legacyNumber={legacyNumber}
                  setLegacyNumber={setLegacyNumber}
                  sourceSystem={sourceSystem}
                  setSourceSystem={setSourceSystem}
                  migrationNotes={migrationNotes}
                  setMigrationNotes={setMigrationNotes}
                  bare
                />
              </AccordionPanel>
              <AccordionPanel
                title="Teknik alanlar (JSON)"
                icon={FileText}
                open={isAccordionOpen('other-json')}
                onToggle={() => toggleAccordion('other-json')}
              >
                <div className="grid gap-3 sm:grid-cols-1">
                  <Field label="Döküman URL’leri (JSON)">
                    <textarea
                      value={documentUrlsJson}
                      onChange={(e) => setDocumentUrlsJson(e.target.value)}
                      disabled={isReadOnly}
                      rows={3}
                      className={textareaClass}
                      placeholder='{"msds":"…"}'
                    />
                  </Field>
                  <Field label="GL hesapları (JSON)">
                    <textarea
                      value={glAccountsJson}
                      onChange={(e) => setGlAccountsJson(e.target.value)}
                      disabled={isReadOnly}
                      rows={3}
                      className={textareaClass}
                      placeholder='{"stock":"150.01","cogs":"620.01"}'
                    />
                  </Field>
                </div>
              </AccordionPanel>

              {mode === 'edit' && materialId ? (
                <>
                  <AccordionPanel
                    title="Alternatif malzemeler"
                    icon={Shuffle}
                    open={isAccordionOpen('other-alternates')}
                    onToggle={() => toggleAccordion('other-alternates')}
                  >
              {alternativesLoading ? (
                <p className="text-sm text-text-muted">Yükleniyor…</p>
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap items-end gap-2">
                    <Field label="Malzeme ara" className="min-w-[180px] flex-1">
                      <input
                        type="text"
                        value={altSearch}
                        onChange={(e) => setAltSearch(e.target.value)}
                        disabled={isReadOnly}
                        className={inputClass}
                        placeholder="No veya ad…"
                      />
                    </Field>
                    <Field label="Alternatif seç" className="min-w-[220px] flex-1">
                      <select
                        value={altPickId}
                        onChange={(e) => setAltPickId(e.target.value)}
                        disabled={isReadOnly}
                        className={selectCls(!!altPickId)}
                      >
                        <option value="">—</option>
                        {altCatalog
                          .filter((m) => {
                            const q = altSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              m.material_number.toLowerCase().includes(q) ||
                              m.name.toLowerCase().includes(q)
                            );
                          })
                          .slice(0, 80)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.material_number} — {m.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <button
                      type="button"
                      disabled={isReadOnly || !canUpdate || !altPickId || altBusy}
                      onClick={() => void addAltRow()}
                      className="inline-flex h-[38px] items-center gap-1 rounded-lg bg-primary px-3 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" /> Ekle
                    </button>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="min-w-full text-sm">
                      <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-text-muted">
                        <tr>
                          <th className="px-3 py-2">Alt. malzeme ID</th>
                          <th className="px-3 py-2">Öncelik</th>
                          <th className="px-3 py-2">Mod</th>
                          <th className="px-3 py-2 w-24" />
                        </tr>
                      </thead>
                      <tbody>
                        {alternatives.map((a) => (
                          <tr key={a.id} className="border-t border-border">
                            <td className="px-3 py-2 font-mono text-xs">{a.alternative_material_id}</td>
                            <td className="px-3 py-2">{a.priority}</td>
                            <td className="px-3 py-2">{a.substitution_mode}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                disabled={isReadOnly || !canUpdate || altBusy}
                                onClick={() => void removeAltRow(a.id)}
                                className="text-error hover:underline text-xs font-semibold"
                              >
                                Sil
                              </button>
                            </td>
                          </tr>
                        ))}
                        {alternatives.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-3 py-4 text-center text-text-muted">
                              Kayıt yok.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
                  </AccordionPanel>

                  <AccordionPanel
                    title="Müşteri malzeme kodları"
                    icon={Building2}
                    open={isAccordionOpen('other-customers')}
                    onToggle={() => toggleAccordion('other-customers')}
                  >
                {customersLoading ? (
                  <p className="text-sm text-text-muted">Yükleniyor…</p>
                ) : (
                  <>
                    <div className="mb-3 grid gap-2 sm:grid-cols-3">
                      <Field label="İş ortağı">
                        <select
                          value={custPartnerId}
                          onChange={(e) => setCustPartnerId(e.target.value)}
                          disabled={isReadOnly}
                          className={selectCls(!!custPartnerId)}
                        >
                          <option value="">—</option>
                          {supplierCatalog.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.code} — {p.legal_name || p.search_name || p.id}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Müşteri kodu">
                        <input
                          type="text"
                          value={custCode}
                          onChange={(e) => setCustCode(e.target.value)}
                          disabled={isReadOnly}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Müşteri adı">
                        <input
                          type="text"
                          value={custName}
                          onChange={(e) => setCustName(e.target.value)}
                          disabled={isReadOnly}
                          className={inputClass}
                        />
                      </Field>
                      <div className="sm:col-span-3">
                        <button
                          type="button"
                          disabled={isReadOnly || !canUpdate || !custPartnerId || custBusy}
                          onClick={() => void addCustomerRow()}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-primary px-3 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          <Plus className="h-4 w-4" /> Ekle
                        </button>
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="min-w-full text-sm">
                        <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-text-muted">
                          <tr>
                            <th className="px-3 py-2">Partner</th>
                            <th className="px-3 py-2">Kod</th>
                            <th className="px-3 py-2">Ad</th>
                          </tr>
                        </thead>
                        <tbody>
                          {customers.map((c) => (
                            <tr key={c.id} className="border-t border-border">
                              <td className="px-3 py-2 font-mono text-xs">{c.partner_id}</td>
                              <td className="px-3 py-2">{c.customer_material_code}</td>
                              <td className="px-3 py-2">{c.customer_material_name ?? '—'}</td>
                            </tr>
                          ))}
                          {customers.length === 0 && (
                            <tr>
                              <td colSpan={3} className="px-3 py-4 text-center text-text-muted">
                                Kayıt yok.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                  </AccordionPanel>
                  <AccordionPanel
                    title="Fiyat geçmişi"
                    icon={BarChart3}
                    open={isAccordionOpen('other-pricehist')}
                    onToggle={() => toggleAccordion('other-pricehist')}
                  >
                {priceHistoryLoading ? (
                  <p className="text-sm text-text-muted">Yükleniyor…</p>
                ) : (
                  <>
                    <div className="mb-3 grid gap-2 sm:grid-cols-4">
                      <Field label="Geçerlilik">
                        <input
                          type="date"
                          value={phDate}
                          onChange={(e) => setPhDate(e.target.value)}
                          disabled={isReadOnly}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Birim fiyat">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={phPrice}
                          onChange={(e) => setPhPrice(e.target.value)}
                          disabled={isReadOnly}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Not" className="sm:col-span-2">
                        <input
                          type="text"
                          value={phNotes}
                          onChange={(e) => setPhNotes(e.target.value)}
                          disabled={isReadOnly}
                          className={inputClass}
                        />
                      </Field>
                      <div className="sm:col-span-4">
                        <button
                          type="button"
                          disabled={isReadOnly || !canUpdate || phBusy}
                          onClick={() => void addPriceRow()}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-primary px-3 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          <Plus className="h-4 w-4" /> Kayıt ekle
                        </button>
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="min-w-full text-sm">
                        <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-text-muted">
                          <tr>
                            <th className="px-3 py-2">Tarih</th>
                            <th className="px-3 py-2">Olay</th>
                            <th className="px-3 py-2">Birim fiyat</th>
                            <th className="px-3 py-2">Miktar</th>
                            <th className="px-3 py-2">Ort. alış</th>
                            <th className="px-3 py-2">PB</th>
                            <th className="px-3 py-2">Kaynak</th>
                            <th className="px-3 py-2">Not</th>
                          </tr>
                        </thead>
                        <tbody>
                          {priceHistory.map((h) => (
                            <tr key={h.id} className="border-t border-border">
                              <td className="px-3 py-2 whitespace-nowrap">{h.effective_date}</td>
                              <td className="px-3 py-2 text-xs">
                                {priceHistoryEntryLabel(h.entry_kind ?? 'manual_form')}
                              </td>
                              <td className="px-3 py-2">{h.unit_price}</td>
                              <td className="px-3 py-2">{h.quantity ?? '—'}</td>
                              <td className="px-3 py-2">{h.moving_average_unit_price ?? '—'}</td>
                              <td className="px-3 py-2">{h.currency}</td>
                              <td className="px-3 py-2 text-xs">{h.source}</td>
                              <td className="max-w-[200px] truncate px-3 py-2 text-xs text-text-muted" title={h.notes ?? ''}>
                                {h.notes ?? '—'}
                              </td>
                            </tr>
                          ))}
                          {priceHistory.length === 0 && (
                            <tr>
                              <td colSpan={8} className="px-3 py-4 text-center text-text-muted">
                                Kayıt yok.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                  </AccordionPanel>
                </>
              ) : null}
            </div>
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
              warehouseIds={warehouseIds}
              setWarehouseIds={setWarehouseIds}
            />
          )}

          {tab === 'tax' && (
            <div className="flex flex-col gap-3">
              <AccordionPanel
                title="Vergi alanları"
                icon={FileText}
                open={isAccordionOpen('tax-vergi')}
                onToggle={() => toggleAccordion('tax-vergi')}
              >
                <TaxStep
                  bare
                  isReadOnly={isReadOnly}
                  loadingRefs={loadingRefs}
                  vatSelectOptions={vatSelectOptions}
                  purchaseVatRate={purchaseVatRate}
                  setPurchaseVatRate={setPurchaseVatRate}
                  salesVatRate={salesVatRate}
                  setSalesVatRate={setSalesVatRate}
                  otvRate={otvRate}
                  setOtvRate={setOtvRate}
                  otvCode={otvCode}
                  setOtvCode={setOtvCode}
                  withholdingCode={withholdingCode}
                  setWithholdingCode={setWithholdingCode}
                  withholdingOptions={enabledWithholdingOptions}
                />
              </AccordionPanel>
              <AccordionPanel
                title="Muhasebe alanları"
                icon={Monitor}
                open={isAccordionOpen('tax-accounting')}
                onToggle={() => toggleAccordion('tax-accounting')}
              >
                <AccountingStep
                  bare
                  isReadOnly={isReadOnly}
                  glAccountCode={glAccountCode}
                  setGlAccountCode={setGlAccountCode}
                  currency={currency}
                  setCurrency={setCurrency}
                />
              </AccordionPanel>
            </div>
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

          {tab === 'bom' && mode === 'edit' && materialId && canViewBom ? (
            <BomStep bomLoading={bomLoading} bomList={bomList} materialId={materialId} />
          ) : null}

          {tab === 'movements' && mode === 'edit' && materialId && canViewStock ? (
            <MovementsStep movementsLoading={movementsLoading} stockMovements={stockMovements} />
          ) : null}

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
            ) : (
              <span className="inline-flex h-9 w-20 items-center" aria-hidden />
            )}
          </div>
        </div>
      </div>
          <ConfirmDialog
            open={confirmOpen}
            title={mode === 'create' ? 'Malzeme oluşturulsun mu?' : 'Malzeme güncellensin mi?'}
            description={
              mode === 'create'
                ? 'Kaydettiğinizde yeni malzeme kartı oluşturulacak. Devam etmek istiyor musunuz?'
                : 'Yaptığınız değişiklikler malzeme kartına kaydedilecek. Devam etmek istiyor musunuz?'
            }
            confirmLabel={mode === 'create' ? 'Oluştur' : 'Güncelle'}
            cancelLabel="Vazgeç"
            loading={submitting}
            onClose={() => {
              setConfirmOpen(false);
              setSubmitConfirmed(false);
            }}
            onConfirm={() => {
              setConfirmOpen(false);
              setSubmitConfirmed(true);
              requestAnimationFrame(() => formRef.current?.requestSubmit());
            }}
          />
        </form>
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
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
  icon: LucideIcon;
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

type WarehouseMultiSelectProps = {
  warehouses: WarehouseResponse[];
  branchCatalog: AccountingBranch[];
  loading: boolean;
  disabled: boolean;
  warehouseIds: string[];
  setWarehouseIds: (ids: string[]) => void;
  defaultWarehouseId: string;
  setDefaultWarehouseId: (v: string) => void;
};

function WarehouseMultiSelect({
  warehouses,
  branchCatalog,
  loading,
  disabled,
  warehouseIds,
  setWarehouseIds,
  defaultWarehouseId,
  setDefaultWarehouseId,
}: WarehouseMultiSelectProps) {
  if (loading) return <p className="text-xs text-text-muted">Depolar yükleniyor…</p>;
  if (warehouses.length === 0) {
    return (
      <p className="text-xs text-amber-700">
        Bu malzemenin şube kapsamına uygun aktif depo yok.{' '}
        <Link href="/dashboard/materials/depolar" className="font-semibold text-primary underline">
          Depolar
        </Link>{' '}
        ekranından tanımlayın.
      </p>
    );
  }
  const selected = new Set(warehouseIds);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {warehouses.map((w) => {
          const on = selected.has(w.id);
          const isDefault = on && w.id === defaultWarehouseId;
          const br = branchCatalog.find((b) => b.id === w.branch_id);
          const brLabel = br ? br.name : w.branch_id.slice(0, 8);
          return (
            <div
              key={w.id}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border-[1.5px] px-2.5 py-1 text-xs font-semibold transition',
                on
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-white text-text-body',
                disabled && 'opacity-50 pointer-events-none',
              )}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  const s = new Set(selected);
                  if (s.has(w.id)) s.delete(w.id);
                  else s.add(w.id);
                  setWarehouseIds([...s]);
                }}
                className="inline-flex items-center gap-1"
              >
                {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                {w.code} — {w.name}
                <span className="font-normal opacity-70">({brLabel})</span>
              </button>
              {on && (
                <button
                  type="button"
                  disabled={disabled}
                  title={isDefault ? 'Varsayılan depo' : 'Varsayılan yap'}
                  onClick={() => setDefaultWarehouseId(w.id)}
                  className="ml-0.5 inline-flex"
                >
                  <Star
                    className={cn(
                      'h-3.5 w-3.5',
                      isDefault ? 'fill-amber-400 text-amber-500' : 'text-text-muted',
                    )}
                  />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-text-muted">
        Malzemenin tutulabileceği depoları seçin. Yıldız ile bir depoyu varsayılan yapın — mal
        kabul ve stok işlemlerinde önerilir.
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
  warehouseIds: string[];
  setWarehouseIds: (ids: string[]) => void;
};

function StockStep(p: StockStepProps) {
  const disabled = p.isReadOnly || p.isService;
  /** Özet satırları (bakiye / sistem özeti) kapalı; ana stok alanları açık. Diğer sekme mantığıyla uyumlu. */
  const [stAcc, setStAcc] = useState<Record<string, boolean>>(() => ({
    'stk-price': true,
    'stk-wh': true,
    'stk-levels': true,
    'stk-mgr': true,
  }));
  const stToggle = (key: string) => setStAcc((prev) => ({ ...prev, [key]: !prev[key] }));
  const stOpen = (key: string) => Boolean(stAcc[key]);
  return (
    <div className="flex flex-col gap-3">
      {p.mode === 'edit' && p.canViewStock && (
        <AccordionPanel
          title="Güncel stok bakiyesi"
          icon={BarChart3}
          open={stOpen('stk-bal')}
          onToggle={() => stToggle('stk-bal')}
        >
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
        </AccordionPanel>
      )}

      {p.mode === 'edit' && p.initialMaterial && (
        <AccordionPanel
          title="Sistem özeti (salt okunur)"
          icon={BarChart3}
          open={stOpen('stk-sys')}
          onToggle={() => stToggle('stk-sys')}
        >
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
        </AccordionPanel>
      )}

      <AccordionPanel
        title="Fiyat bilgileri"
        icon={FileText}
        open={stOpen('stk-price')}
        onToggle={() => stToggle('stk-price')}
      >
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
      </AccordionPanel>

      {!p.isService && (
        <AccordionPanel
          title="Depo yönetimi"
          icon={Warehouse}
          open={stOpen('stk-wh')}
          onToggle={() => stToggle('stk-wh')}
        >
          <Field
            label="Depolar"
            hint="Malzemenin tutulabileceği depolar (çoklu seçim). Genel adımdaki şube kapsamı ile uyumlu olmalıdır."
          >
            <WarehouseMultiSelect
              warehouses={p.warehousesForMaterialScope}
              branchCatalog={p.branchCatalog}
              loading={p.warehousesLoading}
              disabled={p.isReadOnly}
              warehouseIds={p.warehouseIds}
              setWarehouseIds={p.setWarehouseIds}
              defaultWarehouseId={p.defaultWarehouseId}
              setDefaultWarehouseId={p.setDefaultWarehouseId}
            />
          </Field>
        </AccordionPanel>
      )}

      <AccordionPanel
        title="Stok bilgileri"
        icon={Layers}
        open={stOpen('stk-levels')}
        onToggle={() => stToggle('stk-levels')}
      >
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
      </AccordionPanel>

      <AccordionPanel
        title="Stok yönetimi"
        icon={Package}
        open={stOpen('stk-mgr')}
        onToggle={() => stToggle('stk-mgr')}
      >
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
      </AccordionPanel>
    </div>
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
  otvCode: string;
  setOtvCode: (v: string) => void;
  withholdingCode: string;
  setWithholdingCode: (v: string) => void;
  withholdingOptions: WithholdingCodeOption[];
  bare?: boolean;
}) {
  const inner = (
    <>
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
        <Field label="ÖTV vergi türü kodu (GİB)">
          <select
            value={p.otvCode}
            onChange={(e) => p.setOtvCode(e.target.value)}
            disabled={p.isReadOnly}
            className={selectCls(!!p.otvCode)}
          >
            <option value="">— Yok —</option>
            {OTV_CODE_OPTIONS.map((o) => (
              <option key={o.code} value={o.code}>
                {o.code} — {o.name} ({o.list_label})
              </option>
            ))}
          </select>
        </Field>
        {Number(p.otvRate) > 0 && !p.otvCode ? (
          <p className="mt-1 text-[11px] font-medium text-amber-600">
            ÖTV oranı girildi; e-Fatura için ÖTV vergi türü kodu da seçilmelidir.
          </p>
        ) : null}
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
    </>
  );
  if (p.bare) return inner;
  return (
    <SectionCard title="KDV ve vergiler" icon={FileText}>
      {inner}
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
  bare?: boolean;
}) {
  const inner = (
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
  );
  if (p.bare) return inner;
  return (
    <SectionCard title="Muhasebe" icon={Monitor}>
      {inner}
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
  bare?: boolean;
}) {
  const inner = (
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
  );
  if (p.bare) return inner;
  return (
    <SectionCard title="Migrasyon" icon={ArrowUpRight}>
      {inner}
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
