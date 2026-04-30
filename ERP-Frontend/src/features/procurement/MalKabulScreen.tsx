'use client';

import { useState, useEffect, useMemo, useCallback, useId, useRef } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  Check,
  CircleAlert,
  FileText,
  List,
  ListChecks,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  createAndPostPurchaseReceipt,
  getPurchaseOrderByLine,
  getPurchaseReceipt,
  listPurchaseOrders,
  type PurchaseOrderHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import {
  PROCUREMENT_HUB_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  formatDecimal,
  inputClass,
  onLoneZeroDigitKeyDown,
  parseNum,
  sanitizeTrDecimalInput,
  selectAllIfNumericZero,
  selectClass as prSelectClass,
} from '@/features/procurement/purchaseRequisitionFormUtils';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getTenantStockSettings } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type {
  MaterialResponse,
  PartnerResponse,
  TurkeyVatRateOption,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

const CONTENT_MAX = 'max-w-[1100px]';

const cardMockClass =
  'overflow-hidden rounded border border-[#dde1e7] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.07)]';

const legacySelectClass =
  'block w-full h-9 rounded-md border border-border bg-slate-50/90 px-2.5 text-sm text-text-heading outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/15 disabled:opacity-60';

const tdInputClass =
  'h-8 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-right text-sm text-text-heading tabular-nums outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/10';

const tdSelectClass =
  'h-8 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-left text-sm text-text-heading outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/10';

const fieldLabelClass = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-text-muted';

const cardIconBox = 'flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-md';
const cardHeaderRow = 'flex items-center gap-2 border-b border-border px-4 py-3.5';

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

function buildVatSelectOptions(catalog: TurkeyVatRateOption[], currentPercent: string): TurkeyVatRateOption[] {
  const base = catalog.length ? catalog : FALLBACK_TURKEY_VAT_OPTIONS;
  const keys = new Set(base.map((o) => canonicalVatRateKey(o.rate_percent)));
  const k = canonicalVatRateKey(currentPercent);
  if (!k || keys.has(k)) return base;
  return [...base, { rate_percent: k, label: `%${k} — Malzeme / elle` }];
}

/** Tabloda dar KDV sütunu için; açık/kapalı görünür metin. Tam açıklama `title` + `label`. */
function vatOptionListDisplayText(o: { rate_percent: string; label: string }): string {
  const k = canonicalVatRateKey(o.rate_percent);
  if ((o.label || '').includes('elle') || (o.label || '').includes('Malzeme')) {
    return `%${k} · özel`;
  }
  return `%${k}`;
}

/** TR para/miktar girişi: `sanitize` yazarken, `formatDecimal` blur’da. Para birimi ayrı hücrede; `.pr-inp` padding’i mutlak etiketle çakışmaz. */
function LineUnitPriceField({
  value,
  onChange,
  disabled,
  currency,
  procurementVisual,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  currency: string;
  procurementVisual?: boolean;
}) {
  const n = parseNum(value);
  const isPositive = n != null && n > 0;
  return (
    <div
      className={cn(
        'flex w-full min-w-0 max-w-full items-stretch gap-1.5',
        procurementVisual ? 'min-w-[7.5rem] sm:min-w-[8.5rem]' : 'min-w-[8.5rem]',
      )}
    >
      <input
        type="text"
        inputMode="decimal"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(sanitizeTrDecimalInput(e.target.value))}
        onFocus={(e) => selectAllIfNumericZero(e, value)}
        onKeyDown={(e) =>
          onLoneZeroDigitKeyDown(e, value, sanitizeTrDecimalInput, (next) => onChange(next))
        }
        onBlur={() => onChange(formatDecimal(value, 4))}
        placeholder="0"
        aria-label="Birim fiyat (vergisi hariç)"
        className={cn(
          procurementVisual
            ? cn(
              inputClass,
              'pr-inp h-9 min-w-0 flex-1 !px-2.5 text-right text-xs font-semibold tabular-nums',
              isPositive && 'border-[var(--pr-blue)]/35 bg-[var(--pr-blue-bg)]/50',
            )
            : cn(
              tdInputClass,
              'h-9 min-w-0 flex-1 !px-2 text-right text-[13px] font-semibold tabular-nums',
              isPositive && 'border-primary/40 bg-primary-soft/30',
            ),
        )}
      />
      <span
        className={cn(
          'inline-flex h-9 shrink-0 select-none items-center justify-center self-center rounded-md px-1.5 text-[10px] font-extrabold uppercase leading-none tracking-wide',
          procurementVisual
            ? 'border border-[var(--pr-line)]/80 bg-[var(--pr-paper)] text-[var(--pr-ink-2)]'
            : 'border border-border/80 bg-muted/60 text-text-muted',
        )}
        title="Para birimi"
      >
        {currency || 'TRY'}
      </span>
    </div>
  );
}

export type MalKabulEntryContext = 'materials' | 'procurement';

function contentMaxClass(ctx: MalKabulEntryContext) {
  /** Üst layout zaten `max-w-6xl`; satınalma yolunda ek sütun sınırı yok. */
  return ctx === 'procurement' ? 'max-w-full' : CONTENT_MAX;
}

type LineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  vat_rate_percent: string;
  additional_tax_rate_percent: string;
};

function lineMoney(line: LineDraft): { net: number; vat: number; extra: number; gross: number } {
  const qty = parseNum(line.quantity) ?? 0;
  const price = parseNum(line.unit_price) ?? 0;
  const vatPct = Number(line.vat_rate_percent) || 0;
  const extraPct = Number(line.additional_tax_rate_percent) || 0;
  const net = qty * price;
  const vat = net * (vatPct / 100);
  const extra = net * (extraPct / 100);
  return { net, vat, extra, gross: net + vat + extra };
}

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function taxRatesFromMaterial(mat: MaterialResponse | undefined): Pick<LineDraft, 'vat_rate_percent' | 'additional_tax_rate_percent'> {
  if (!mat) return { vat_rate_percent: '0', additional_tax_rate_percent: '0' };
  const vatSrc = mat.purchase_vat_rate ?? mat.vat_rate;
  const vat_rate_percent =
    vatSrc != null && String(vatSrc).trim() !== '' ? String(Number(vatSrc)) : '0';
  const addSrc = mat.special_consumption_tax_rate;
  const additional_tax_rate_percent =
    addSrc != null && String(addSrc).trim() !== '' ? String(Number(addSrc)) : '0';
  return { vat_rate_percent, additional_tax_rate_percent };
}

type ReceiptMode = 'free' | 'sas';

type SasLineOption = {
  lineId: string;
  label: string;
  partnerId: string | null;
  currencyCode: string;
  doc: string;
  lineNo: number;
  matBit: string;
  remStr: string;
  material_id: string;
  unit_of_measure_id: string;
  /** Teslimata açık miktar (sipariş − mal kabul). */
  remainingQty: number;
  /** Sipariş satırı birim fiyatı (metin). */
  unitPriceStr: string;
};

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function emptyLine(): LineDraft {
  return {
    key: crypto.randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '0',
    vat_rate_percent: '0',
    additional_tax_rate_percent: '0',
  };
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
}

function partnerOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

export type MalKabulScreenProps = {
  entryContext: MalKabulEntryContext;
  initialMaterialId?: string | null;
  /** Malzeme/stok yolunda da satınalma ile aynı pr-* görünümü ve kartlar. */
  useProcurementChrome?: boolean;
  /** SAS: `?pol=` sipariş satırı UUID — liste yüklenince seçilir. */
  initialPurchaseOrderLineId?: string | null;
  /** Kesinleşmiş belge: `?mak=` mal kabul başlık UUID — forma doldurulur (posted ise salt okunur). */
  initialPurchaseReceiptId?: string | null;
};

export default function MalKabulScreen({
  entryContext,
  initialMaterialId,
  useProcurementChrome = false,
  initialPurchaseOrderLineId = null,
  initialPurchaseReceiptId = null,
}: MalKabulScreenProps) {
  const canView = true;
  const canPost = true;
  const canCreate = true;
  const canDirectPost = canCreate && canPost;

  const [receiptMode, setReceiptMode] = useState<ReceiptMode>(() => {
    if (entryContext !== 'procurement') return 'free';
    const pr = (initialPurchaseReceiptId ?? '').trim();
    const pl = (initialPurchaseOrderLineId ?? '').trim();
    if (pl && !pr) return 'sas';
    if (pr) return 'sas';
    return 'free';
  });
  const [notesLocal, setNotesLocal] = useState('');

  const backHref = entryContext === 'materials' ? '/dashboard/materials' : PROCUREMENT_HUB_HREF;
  const procShell = entryContext === 'procurement' || useProcurementChrome;

  const urlPolAppliedRef = useRef(false);
  const receiptHydrateIdRef = useRef<string | null>(null);
  const hydrateWarehouseIdRef = useRef('');
  const [postedViewReadOnly, setPostedViewReadOnly] = useState(false);

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [vatRateOptions, setVatRateOptions] = useState<TurkeyVatRateOption[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  const [partnerId, setPartnerId] = useState('');
  const [receiptDate, setReceiptDate] = useState(todayIsoDate);
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  /** SAS modunda tüm satırlara uygulanır (API satır bazında aynı UUID gönderilir). */
  const [headerPurchaseOrderLineId, setHeaderPurchaseOrderLineId] = useState('');
  const [poForSas, setPoForSas] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [loadingPoForSas, setLoadingPoForSas] = useState(false);

  const [formError, setFormError] = useState('');
  const [makDocSuccess, setMakDocSuccess] = useState<{
    documentNo: string;
    extraLines: { label: string; value: string }[];
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);

  const [multiWh, setMultiWh] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [receiptWarehouseId, setReceiptWarehouseId] = useState('');
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [receiptBranchId, setReceiptBranchId] = useState('');

  const materialsForReceipt = useMemo(
    () => materials.filter((m) => String(m.bundle_type ?? '').toUpperCase() !== 'DYNAMIC'),
    [materials],
  );

  const unitById = useMemo(() => {
    const m = new Map<string, UnitOfMeasureResponse>();
    for (const u of units) m.set(u.id, u);
    return m;
  }, [units]);

  const warehousesForBranch = useMemo(() => {
    if (!receiptBranchId) return warehouses;
    return warehouses.filter((w) => w.branch_id === receiptBranchId);
  }, [warehouses, receiptBranchId]);

  useEffect(() => {
    if (warehousesForBranch.length === 0) return;
    setReceiptWarehouseId((prev) => {
      if (prev && warehousesForBranch.some((w) => w.id === prev)) return prev;
      const def = warehousesForBranch.find((w) => w.is_default) ?? warehousesForBranch[0];
      return def?.id ?? '';
    });
  }, [receiptBranchId, warehousesForBranch]);

  const draftTotals = useMemo(() => {
    let net = 0;
    let vat = 0;
    let extra = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id) continue;
      const m = lineMoney(line);
      net += m.net;
      vat += m.vat;
      extra += m.extra;
    }
    return { net, vat, extra, gross: net + vat + extra };
  }, [lines]);

  const validLineCount = useMemo(
    () => lines.filter((l) => l.material_id && l.unit_of_measure_id).length,
    [lines],
  );

  const receiptBranchCode = useMemo(
    () => (receiptBranchId ? branchCatalog.find((b) => b.id === receiptBranchId)?.code ?? '—' : '—'),
    [receiptBranchId, branchCatalog],
  );
  const receiptWarehouseCode = useMemo(
    () => (receiptWarehouseId ? warehouses.find((w) => w.id === receiptWarehouseId)?.code ?? '—' : '—'),
    [receiptWarehouseId, warehouses],
  );
  const receiptPartnerCode = useMemo(
    () => (partnerId ? suppliers.find((p) => p.id === partnerId)?.code ?? '—' : '—'),
    [partnerId, suppliers],
  );

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    const [sRes, mRes, uRes, vatRes] = await Promise.allSettled([
      getSuppliers(),
      listMaterials({ limit: 10000 }),
      listUnitsOfMeasure(),
      listTurkeyVatRates(),
    ]);
    setSuppliers(sRes.status === 'fulfilled' ? sRes.value : []);
    setMaterials(mRes.status === 'fulfilled' ? mRes.value : []);
    setUnits(uRes.status === 'fulfilled' ? uRes.value : []);
    const vatList = vatRes.status === 'fulfilled' ? vatRes.value : [];
    setVatRateOptions(vatList.length ? vatList : FALLBACK_TURKEY_VAT_OPTIONS);
    try {
      const [settings, whs, brs] = await Promise.all([
        getTenantStockSettings(),
        listWarehouses(true),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setMultiWh(settings.stock_multi_warehouse_enabled);
      const sortedWh = [...whs].sort((a, b) => {
        if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
        return a.is_default ? -1 : 1;
      });
      setWarehouses(sortedWh);
      const activeBranches = brs.filter((b) => b.is_active);
      setBranchCatalog(activeBranches);
      const defBranch = activeBranches.find((b) => b.is_default) ?? activeBranches[0];
      setReceiptBranchId((prev) =>
        prev && activeBranches.some((b) => b.id === prev) ? prev : defBranch?.id ?? '',
      );
      const branchIdForWh = defBranch?.id ?? '';
      const inBranch = branchIdForWh
        ? sortedWh.filter((w) => w.branch_id === branchIdForWh)
        : sortedWh;
      const def = inBranch.find((w) => w.is_default) ?? inBranch[0] ?? sortedWh.find((w) => w.is_default);
      setReceiptWarehouseId((prev) =>
        prev && sortedWh.some((w) => w.id === prev) ? prev : def?.id ?? sortedWh[0]?.id ?? '',
      );
    } catch {
      setMultiWh(false);
      setWarehouses([]);
      setBranchCatalog([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  const loadPurchaseOrdersForSas = useCallback(async () => {
    setLoadingPoForSas(true);
    try {
      const rows = await listPurchaseOrders({ limit: 400 });
      setPoForSas(rows);
    } catch {
      setPoForSas([]);
    } finally {
      setLoadingPoForSas(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (receiptMode !== 'sas') return;
    void loadPurchaseOrdersForSas();
  }, [receiptMode, loadPurchaseOrdersForSas]);

  const sasLineOptions = useMemo(() => {
    const out: SasLineOption[] = [];
    const stOk = new Set(['open', 'partial']);
    const polTrim = headerPurchaseOrderLineId.trim();
    for (const h of poForSas) {
      const hStatus = String(h.status ?? '').toLowerCase();
      if (!stOk.has(hStatus) && !h.lines?.some((l) => l.id === polTrim)) continue;
      const doc = (h.document_no?.trim() || h.id.slice(0, 8)).toUpperCase();
      const cur = String(h.currency_code ?? 'TRY')
        .trim()
        .toUpperCase();
      for (const l of h.lines ?? []) {
        const ord = Number(l.ordered_quantity);
        const rec = Number(l.received_quantity);
        const rem = ord - rec;
        const keepForView = Boolean(polTrim) && l.id === polTrim;
        if (!(rem > 1e-9) && !keepForView) continue;
        const mat = materials.find((m) => m.id === l.material_id);
        const matBit = mat
          ? `${mat.material_number} · ${mat.name}`.slice(0, 72)
          : l.material_id.slice(0, 8);
        const remStr =
          keepForView && !(rem > 1e-9)
            ? '0 (tamamlandı)'
            : rem.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
        const upRaw = l.unit_price != null && String(l.unit_price).trim() !== '' ? String(l.unit_price) : '';
        const upNum = Number(upRaw);
        const unitPriceStr =
          upRaw !== '' && Number.isFinite(upNum) ? String(upNum) : '0';
        out.push({
          lineId: l.id,
          label: `${doc} · Satır ${l.line_no} · ${matBit} · kalan ${remStr}`,
          partnerId: h.partner_id,
          currencyCode: /^[A-Z]{3}$/.test(cur) ? cur : 'TRY',
          doc,
          lineNo: l.line_no,
          matBit,
          remStr,
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          remainingQty: rem,
          unitPriceStr,
        });
      }
    }
    out.sort((a, b) => a.label.localeCompare(b.label, 'tr'));
    return out;
  }, [poForSas, materials, headerPurchaseOrderLineId]);

  const sasSelectValue = useMemo(() => {
    if (!headerPurchaseOrderLineId.trim()) return '';
    return sasLineOptions.some((o) => o.lineId === headerPurchaseOrderLineId.trim())
      ? headerPurchaseOrderLineId.trim()
      : '';
  }, [headerPurchaseOrderLineId, sasLineOptions]);

  const supplierProcurementOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        prefix: s.code,
        title: (s.legal_name || s.search_name || s.code).trim() || s.id,
        subtitle: partnerOptionSubtitle(s),
      })),
    [suppliers],
  );

  const sasLineProcurementOptions = useMemo(
    () =>
      sasLineOptions.map((o) => ({
        value: o.lineId,
        prefix: o.doc,
        title: `Sipariş satırı ${o.lineNo} · ${o.matBit}`.slice(0, 120),
        subtitle: `Teslimata açık miktar: ${o.remStr}`,
      })),
    [sasLineOptions],
  );

  const branchProcurementOptions = useMemo(
    () =>
      branchCatalog.map((b) => ({
        value: b.id,
        prefix: b.code,
        title: b.name,
        subtitle: b.is_default ? 'Varsayılan şube' : undefined,
      })),
    [branchCatalog],
  );

  const warehouseProcurementOptions = useMemo(
    () =>
      warehousesForBranch.map((w) => ({
        value: w.id,
        prefix: w.code,
        title: w.name,
        subtitle: w.is_default ? 'Varsayılan depo' : undefined,
      })),
    [warehousesForBranch],
  );

  const materialProcurementOptions = useMemo(
    () =>
      materialsForReceipt.map((m) => ({
        value: m.id,
        prefix: m.material_number,
        title: m.name,
        subtitle:
          m.bundle_type === 'STATIC'
            ? `${materialTypeLabel(m.material_type ?? '')} · paket`
            : materialTypeLabel(m.material_type ?? ''),
      })),
    [materialsForReceipt],
  );

  const applySasLinePick = useCallback(
    (lineId: string) => {
      const id = lineId.trim();
      setHeaderPurchaseOrderLineId(id);
      if (!id) {
        setPartnerId('');
        setCurrency('TRY');
        setLines([emptyLine()]);
        return;
      }
      const opt = sasLineOptions.find((o) => o.lineId === id);
      if (!opt) {
        setPartnerId('');
        setCurrency('TRY');
        return;
      }
      setPartnerId(opt.partnerId ? String(opt.partnerId) : '');
      setCurrency(opt.currencyCode);
      const mat = materials.find((m) => m.id === opt.material_id);
      const tax = mat ? taxRatesFromMaterial(mat) : { vat_rate_percent: '0', additional_tax_rate_percent: '0' };
      const rem = opt.remainingQty;
      const qtyStr =
        Number.isFinite(rem) && rem > 1e-9
          ? Math.abs(rem - Math.round(rem)) < 1e-6
            ? String(Math.round(rem))
            : String(Number(rem.toFixed(6)))
          : '1';
      setLines([
        {
          key: crypto.randomUUID(),
          material_id: opt.material_id,
          unit_of_measure_id: opt.unit_of_measure_id,
          quantity: formatDecimal(qtyStr, 4),
          unit_price: formatDecimal(String(opt.unitPriceStr), 4),
          ...tax,
        },
      ]);
      if (mat?.default_warehouse_id) {
        const list = receiptBranchId ? warehouses.filter((w) => w.branch_id === receiptBranchId) : warehouses;
        if (list.some((w) => w.id === mat.default_warehouse_id)) {
          setReceiptWarehouseId(mat.default_warehouse_id);
        }
      }
    },
    [sasLineOptions, materials, warehouses, receiptBranchId],
  );

  /** Malzeme katalogu sonradan gelince SAS satırıyla eşleşen ilk kalemde KDV/ÖTV ve birimi güncelle. */
  useEffect(() => {
    if (receiptMode !== 'sas') return;
    const hid = headerPurchaseOrderLineId.trim();
    if (!hid) return;
    const opt = sasLineOptions.find((o) => o.lineId === hid);
    if (!opt) return;
    const mat = materials.find((m) => m.id === opt.material_id);
    if (!mat) return;
    setLines((prev) => {
      const first = prev[0];
      if (!first || first.material_id !== opt.material_id) return prev;
      if (!(first.vat_rate_percent === '0' && first.additional_tax_rate_percent === '0')) return prev;
      const tax = taxRatesFromMaterial(mat);
      return [
        {
          ...first,
          unit_of_measure_id: opt.unit_of_measure_id || first.unit_of_measure_id,
          ...tax,
        },
        ...prev.slice(1),
      ];
    });
  }, [receiptMode, headerPurchaseOrderLineId, sasLineOptions, materials]);

  useEffect(() => {
    if (receiptMode !== 'sas' || loadingPoForSas) return;
    const hid = headerPurchaseOrderLineId.trim();
    if (!hid) return;
    const opt = sasLineOptions.find((o) => o.lineId === hid);
    if (opt) {
      setPartnerId(opt.partnerId ? String(opt.partnerId) : '');
      setCurrency(opt.currencyCode);
    }
    /* Satır henüz listede yoksa (ilk 400 dışı / lookup bekleniyor) seçimi silme — ?pol= için hydrate edilir. */
  }, [receiptMode, headerPurchaseOrderLineId, sasLineOptions, loadingPoForSas]);

  useEffect(() => {
    if (!initialMaterialId || !materials.length) return;
    setLines((prev) => {
      const mat = materials.find((m) => m.id === initialMaterialId);
      if (!mat) return prev;
      const first = prev[0];
      if (!first) return prev;
      const tax = taxRatesFromMaterial(mat);
      return [
        {
          ...first,
          material_id: mat.id,
          unit_of_measure_id: mat.base_unit_of_measure_id,
          ...tax,
        },
        ...prev.slice(1),
      ];
    });
  }, [initialMaterialId, materials]);

  useEffect(() => {
    const raw = initialPurchaseOrderLineId?.trim();
    if (initialPurchaseReceiptId?.trim()) return;
    if (!raw || urlPolAppliedRef.current) return;
    if (receiptMode !== 'sas') return;
    if (loadingPoForSas) return;
    if (sasLineOptions.some((o) => o.lineId === raw)) {
      applySasLinePick(raw);
      urlPolAppliedRef.current = true;
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const header = await getPurchaseOrderByLine(raw);
        if (cancelled) return;
        setPoForSas((prev) => (prev.some((h) => h.id === header.id) ? prev : [header, ...prev]));
      } catch {
        urlPolAppliedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialPurchaseOrderLineId, initialPurchaseReceiptId, receiptMode, loadingPoForSas, sasLineOptions, applySasLinePick]);

  useEffect(() => {
    const raw = initialPurchaseReceiptId?.trim();
    if (!raw) {
      receiptHydrateIdRef.current = null;
      hydrateWarehouseIdRef.current = '';
      setPostedViewReadOnly(false);
      return;
    }
    if (loadingRefs) return;

    let cancelled = false;
    void (async () => {
      try {
        const receipt = await getPurchaseReceipt(raw);
        if (cancelled) return;
        if (raw !== (initialPurchaseReceiptId ?? '').trim()) return;
        const linePolIds = (receipt.lines ?? [])
          .map((ln) => ln.purchase_order_line_id?.trim())
          .filter((x): x is string => Boolean(x));
        const uniquePol = [...new Set(linePolIds)];
        const linkedPol = uniquePol.length ? uniquePol[0]! : null;
        if (linkedPol) {
          setReceiptMode('sas');
          setHeaderPurchaseOrderLineId(linkedPol);
          try {
            const header = await getPurchaseOrderByLine(linkedPol);
            if (!cancelled && raw === (initialPurchaseReceiptId ?? '').trim()) {
              setPoForSas((prev) => (prev.some((h) => h.id === header.id) ? prev : [header, ...prev]));
            }
          } catch {
            /* satır yok / yetki: mod yine de sas kalır, seçenek sınırlı olabilir */
          }
        } else {
          setReceiptMode('free');
          setHeaderPurchaseOrderLineId('');
        }
        setPartnerId(receipt.partner_id ? String(receipt.partner_id) : '');
        const rd = receipt.receipt_date?.slice(0, 10);
        setReceiptDate(rd && /^\d{4}-\d{2}-\d{2}$/.test(rd) ? rd : todayIsoDate());
        const cur = String(receipt.currency_code || 'TRY')
          .trim()
          .toUpperCase()
          .slice(0, 3);
        setCurrency(/^[A-Z]{3}$/.test(cur) ? cur : 'TRY');
        setDocumentNo(receipt.document_no?.trim() ?? '');
        setReferenceNo(receipt.reference_no?.trim() ?? '');
        hydrateWarehouseIdRef.current = receipt.warehouse_id ? String(receipt.warehouse_id) : '';
        const newLines = (receipt.lines ?? []).map((ln) => ({
          key: crypto.randomUUID(),
          material_id: String(ln.material_id),
          unit_of_measure_id: String(ln.unit_of_measure_id),
          quantity: formatDecimal(String(ln.quantity), 4),
          unit_price: formatDecimal(String(ln.unit_price), 4),
          vat_rate_percent: String(Number(ln.vat_rate_percent)),
          additional_tax_rate_percent: formatDecimal(String(ln.additional_tax_rate_percent), 2),
        }));
        setLines(newLines.length > 0 ? newLines : [emptyLine()]);
        const st = String(receipt.status ?? '').toLowerCase();
        setPostedViewReadOnly(st === 'posted');
        receiptHydrateIdRef.current = raw;
        setFormError('');
        setMakDocSuccess(null);
      } catch (err) {
        if (!cancelled) {
          setFormError(getAxiosErrorMessage(err as AxiosError));
          receiptHydrateIdRef.current = raw;
          hydrateWarehouseIdRef.current = '';
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialPurchaseReceiptId, loadingRefs]);

  useEffect(() => {
    if (!initialPurchaseReceiptId?.trim() || !hydrateWarehouseIdRef.current) return;
    const wid = hydrateWarehouseIdRef.current;
    const wh = warehouses.find((w) => w.id === wid);
    if (wh?.branch_id) {
      setReceiptBranchId(String(wh.branch_id));
    }
    setReceiptWarehouseId(wid);
  }, [warehouses, initialPurchaseReceiptId]);

  const addLine = () => {
    if (postedViewReadOnly) return;
    setLines((prev) => [...prev, emptyLine()]);
  };

  const removeLine = (key: string) => {
    if (postedViewReadOnly) return;
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    if (postedViewReadOnly) return;
    let suggestedWarehouseId: string | undefined;
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id) {
          if (!patch.material_id) {
            next.unit_of_measure_id = '';
          } else {
            const mat = materials.find((m) => m.id === patch.material_id);
            if (mat) {
              next.unit_of_measure_id = mat.base_unit_of_measure_id;
              Object.assign(next, taxRatesFromMaterial(mat));
              if (mat.default_warehouse_id) {
                suggestedWarehouseId = mat.default_warehouse_id;
              }
            }
          }
        }
        return next;
      }),
    );
    if (suggestedWarehouseId) {
      const list = receiptBranchId ? warehouses.filter((w) => w.branch_id === receiptBranchId) : warehouses;
      if (list.some((w) => w.id === suggestedWarehouseId)) {
        setReceiptWarehouseId(suggestedWarehouseId);
      }
    }
  };

  function buildPayloadLines() {
    const sasId =
      receiptMode === 'sas' && headerPurchaseOrderLineId.trim() ? headerPurchaseOrderLineId.trim() : null;
    return lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => ({
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        quantity: parseNum(l.quantity) ?? NaN,
        unit_price: parseNum(l.unit_price) ?? NaN,
        vat_rate_percent: parseNum(l.vat_rate_percent) ?? NaN,
        additional_tax_rate_percent: parseNum(l.additional_tax_rate_percent) ?? NaN,
        purchase_order_line_id: sasId,
      }));
  }

  function validatePayloadLines(
    payloadLines: ReturnType<typeof buildPayloadLines>,
  ): string | null {
    if (!partnerId.trim()) {
      return 'Tedarikçi cari seçimi zorunludur.';
    }
    if (!receiptDate.trim()) {
      return 'Belge tarihi zorunludur.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(receiptDate.trim())) {
      return 'Belge tarihi YYYY-AA-GG biçiminde olmalıdır.';
    }
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      return 'Para birimi üç karakterli ISO kod olmalıdır (ör. TRY).';
    }
    if (branchCatalog.length > 0 && !receiptBranchId.trim()) {
      return 'Şube seçimi zorunludur.';
    }
    if (warehouses.length > 0 && !receiptWarehouseId.trim()) {
      return 'Stok giriş deposu seçimi zorunludur.';
    }
    if (!payloadLines.length) {
      return 'En az bir geçerli kalem (malzeme ve ölçü birimi) girilmelidir.';
    }
    if (receiptMode === 'sas') {
      const hid = headerPurchaseOrderLineId.trim();
      if (!hid) {
        return 'Sipariş satırına bağlı modda satın alma siparişi satırı seçilmelidir.';
      }
      if (!sasLineOptions.some((o) => o.lineId === hid)) {
        return 'Seçilen sipariş satırı listede bulunmamaktadır; lütfen yeniden seçiniz.';
      }
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.quantity) || pl.quantity <= 0) {
        return 'Miktar değerleri pozitif olmalıdır.';
      }
      if (!Number.isFinite(pl.unit_price) || pl.unit_price < 0) {
        return 'Birim fiyat geçerli bir sayı olmalıdır.';
      }
      if (
        !Number.isFinite(pl.vat_rate_percent) ||
        pl.vat_rate_percent < 0 ||
        pl.vat_rate_percent > 100 ||
        !Number.isFinite(pl.additional_tax_rate_percent) ||
        pl.additional_tax_rate_percent < 0 ||
        pl.additional_tax_rate_percent > 100
      ) {
        return 'KDV ve ÖTV oranları 0–100 aralığında olmalıdır.';
      }
    }
    return null;
  }

  const requestDirectPost = () => {
    setFormError('');
    setMakDocSuccess(null);
    if (postedViewReadOnly) return;
    if (!canDirectPost) return;
    const payloadLines = buildPayloadLines();
    const err = validatePayloadLines(payloadLines);
    if (err) {
      setFormError(err);
      return;
    }
    setPostConfirmOpen(true);
  };

  const runCreateAndPost = async () => {
    setPostConfirmOpen(false);
    if (postedViewReadOnly) return;
    if (!canDirectPost) return;
    const payloadLines = buildPayloadLines();
    if (validatePayloadLines(payloadLines)) return;

    setSubmitting(true);
    try {
      const cur = currency.trim().toUpperCase();
      const created = await createAndPostPurchaseReceipt({
        partner_id: partnerId.trim(),
        receipt_date: receiptDate.trim(),
        currency_code: cur,
        document_no: null,
        reference_no: referenceNo.trim() || null,
        warehouse_id: receiptWarehouseId.trim(),
        lines: payloadLines,
      });
      const mak = (created.document_no && created.document_no.trim()) || '—';
      const saf = (created as { purchase_invoice_document_no?: string | null }).purchase_invoice_document_no?.trim() || '';
      setMakDocSuccess({
        documentNo: mak,
        extraLines: saf ? [{ label: 'Sistem fatura (SAF)', value: saf }] : [],
      });
      setLines([emptyLine()]);
      setPartnerId('');
      setDocumentNo('');
      setReferenceNo('');
      setHeaderPurchaseOrderLineId('');
      setNotesLocal('');
      setReceiptDate(todayIsoDate());
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  };

  const modeToggleBtn = (mode: ReceiptMode, label: string) => (
    <button
      key={mode}
      type="button"
      disabled={postedViewReadOnly}
      onClick={() => {
        if (postedViewReadOnly) return;
        setReceiptMode(mode);
        if (mode === 'free') {
          setHeaderPurchaseOrderLineId('');
        } else if (mode === 'sas') {
          setHeaderPurchaseOrderLineId('');
          setPartnerId('');
          setCurrency('TRY');
        }
      }}
      className={cn(
        'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
        procShell
          ? receiptMode === mode
            ? 'bg-[var(--pr-white)] text-[var(--pr-ink)] shadow-sm ring-1 ring-[var(--pr-line)]'
            : 'text-[var(--pr-ink-3)] hover:bg-[var(--pr-white)]/60 hover:text-[var(--pr-ink)]'
          : receiptMode === mode
            ? 'bg-card text-primary shadow-sm'
            : 'text-text-body hover:text-text-heading',
      )}
    >
      {label}
    </button>
  );

  const modeToggleWrapClass = procShell
    ? 'flex rounded-lg border border-[var(--pr-line)] bg-[var(--pr-paper)] p-0.5 gap-0.5'
    : 'flex rounded-lg bg-slate-100 p-[3px] gap-0.5';

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa şu anda kullanılamıyor.
      </div>
    );
  }

  const fldLbl = procShell ? 'pr-field-label' : fieldLabelClass;
  const inpCls = procShell ? cn(inputClass, 'pr-inp pr-inp-elevate w-full') : legacySelectClass;
  const selCls = procShell ? cn(prSelectClass, 'pr-sel w-full') : legacySelectClass;

  const tblHeadRow = procShell
    ? 'border-b border-[var(--pr-line)] bg-[var(--pr-paper)] text-left align-middle text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]'
    : 'border-b border-border bg-slate-50/60 text-left align-middle text-[10px] font-bold uppercase tracking-[0.05em] text-text-muted';
  const tblRow = procShell
    ? 'border-b border-[var(--pr-line)] transition-colors hover:bg-[#fafbff]'
    : 'border-b border-slate-100 transition-colors hover:bg-slate-50/80';
  const selEmph = cn(
    selCls,
    procShell
      ? 'border-[var(--pr-blue)]/30 bg-[var(--pr-white)] font-semibold text-[var(--pr-ink)]'
      : 'border-primary/25 bg-card font-semibold text-text-heading',
  );
  const hintMuted = procShell ? 'mt-1 text-[11px] text-[var(--pr-ink-3)]' : 'mt-1 text-[11px] text-text-muted';
  const tdQtyCls = procShell
    ? cn(inputClass, 'pr-inp h-8 text-right tabular-nums text-xs')
    : tdInputClass;
  const tdVatSelCls = procShell
    ? cn(prSelectClass, 'pr-sel h-9 text-left text-xs font-medium')
    : cn(tdSelectClass, 'h-9 rounded-md border border-border/70 bg-slate-50/80 px-2 text-left text-xs font-medium');
  const cellMuted = procShell ? 'text-[var(--pr-ink-3)]' : 'text-text-muted';
  const cellStrong = procShell ? 'text-[var(--pr-ink)]' : 'text-text-heading';
  const cellAmt = procShell ? 'text-[var(--pr-ink-2)]' : 'text-text-muted';
  const cellGross = procShell ? 'text-[var(--pr-blue)]' : 'text-text-heading';
  const sasMaterialLocked = receiptMode === 'sas' && headerPurchaseOrderLineId.trim() !== '';

  return (
    <div
      className={cn(
        'flex flex-col',
        procShell ? 'pr-page min-h-0 max-w-full flex-1 pb-28' : 'min-h-screen bg-background',
      )}
    >
      {procShell ? (
        <div className="w-full space-y-4">
          <div className="pr-page-hd !mb-0">
            <div className="min-w-0 flex-1">
              <div className="pr-page-eyebrow">Satın alma</div>
              <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
                {postedViewReadOnly
                  ? 'Mal kabul belgesi — görüntüleme'
                  : 'Yeni mal kabul belgesi'}
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
                Tedarikçi stok girişi bu ekranda kayıt altına alınır; siparişe bağlı modda kapanış satın alma sipariş
                satırı üzerinden izlenir. Yeni form boş; listeden açtığınız kesinleşmiş belgelerde alanlar salt
                okunur.{' '}
                <Link
                  href={PROCUREMENT_SIPARIS_LISTE_HREF}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  Sipariş listesi
                </Link>
                {' · '}
                <Link
                  href={PROCUREMENT_MAK_LISTE_HREF}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  Mal kabul belgeleri
                </Link>
                .
              </p>
            </div>
            <div className="rounded-lg border border-[var(--pr-line)] bg-[var(--pr-paper)] px-3 py-1.5 text-xs font-semibold tracking-wide text-[var(--pr-ink-2)]">
              Mal kabul
            </div>
          </div>
          {postedViewReadOnly ? (
            <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-paper)]/80 px-3 py-2.5 text-sm text-[var(--pr-ink-2)]">
              Bu belge <strong className="font-semibold text-[var(--pr-ink)]">kesinleştirilmiş</strong> olduğu için
              alanlar salt okunurdur. Yeni stok girişi için{' '}
              <Link href={PROCUREMENT_MAK_YENI_HREF} className="font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline">
                yeni mal kabul
              </Link>{' '}
              ekranına geçebilir veya{' '}
              <Link href={PROCUREMENT_MAK_LISTE_HREF} className="font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline">
                belge listesine
              </Link>{' '}
              dönebilirsiniz.
            </div>
          ) : null}
          <div className="rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-white)] p-3 shadow-[var(--pr-shadow-sm)]">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <div className={modeToggleWrapClass}>
                  {modeToggleBtn('free', 'Siparişsiz giriş')}
                  {modeToggleBtn('sas', 'Sipariş satırına bağlı')}
                </div>
                <div className="hidden h-7 w-px shrink-0 bg-[var(--pr-line)] sm:block" aria-hidden />
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold',
                    submitting
                      ? 'bg-[var(--pr-blue-bg)] text-[var(--pr-blue)] ring-1 ring-[var(--pr-blue)]/25'
                      : 'bg-[var(--pr-paper)] text-[var(--pr-ink-2)] ring-1 ring-[var(--pr-line)]',
                  )}
                >
                  {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  {submitting ? 'İşlemde' : 'Hazır'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                <button
                  type="button"
                  className="pr-btn pr-btn-outline pr-btn-sm gap-1.5"
                  onClick={() => {
                    void loadRefs();
                    if (receiptMode === 'sas') void loadPurchaseOrdersForSas();
                  }}
                  disabled={loadingRefs || loadingPoForSas}
                >
                  <RefreshCw
                    className={cn(
                      'h-3.5 w-3.5',
                      (loadingRefs || loadingPoForSas) && 'animate-spin',
                    )}
                  />
                  Verileri yenile
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <header className="sticky top-0 z-40 flex h-12 flex-wrap items-center gap-2 border-b border-border bg-card px-3 shadow-[0_1px_3px_rgba(0,0,0,0.06)] sm:h-12 sm:flex-nowrap">
          <Link
            href={backHref}
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-border text-text-body transition-colors hover:bg-primary-soft hover:text-primary"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 shrink">
            <h1 className="truncate text-sm font-bold text-text-heading">Mal Kabul</h1>
            <p className="truncate text-[10px] text-text-muted">Stok 101 · MAP güncelleme</p>
          </div>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold',
              submitting ? 'bg-primary-soft text-primary' : 'bg-slate-100 text-slate-600',
            )}
          >
            {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            {submitting ? 'İşleniyor' : 'Hazır'}
          </span>
          <div className="hidden flex-1 sm:block" />
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <div className={modeToggleWrapClass}>
              {modeToggleBtn('free', 'Siparişsiz giriş')}
              {modeToggleBtn('sas', 'Sipariş satırına bağlı')}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 text-text-body"
              onClick={() => {
                void loadRefs();
                if (receiptMode === 'sas') void loadPurchaseOrdersForSas();
              }}
              disabled={loadingRefs || loadingPoForSas}
            >
              <RefreshCw className={cn('h-4 w-4', (loadingRefs || loadingPoForSas) && 'animate-spin')} />
              Yenile
            </Button>
          </div>
        </header>
      )}

      <div
        className={cn(
          'mx-auto flex w-full flex-1 flex-col',
          procShell ? 'max-w-full px-0 pb-6 pt-1' : cn('px-5 pb-6 pt-4', contentMaxClass(entryContext)),
        )}
      >
        {formError ? (
          <div
            className={cn(
              'mb-4 rounded-xl border px-3 py-2.5 text-sm',
              procShell
                ? 'border-rose-200 bg-rose-50/90 text-rose-800'
                : 'border-error/25 bg-error/8 text-error',
            )}
            role="alert"
          >
            {formError}
          </div>
        ) : null}

        <div className={cn(procShell ? 'pr-form-layout' : 'flex flex-col gap-3.5')}>
          <div className={cn(procShell ? 'flex min-w-0 flex-col gap-5' : 'contents')}>
            {canCreate && (
              <>
                {procShell ? (
                  <>
                    <div className="pr-card">
                      <div className="pr-card-hd">
                        <div className="pr-card-title">
                          <span className="pr-card-num">1</span>
                          Belge bilgileri
                        </div>
                        <span className="pr-card-hint">
                          {receiptMode === 'sas'
                            ? 'Sipariş satırı; tedarikçi ve para birimi siparişten gelir'
                            : 'Tedarikçi cari · belge tarihi · referans'}
                        </span>
                      </div>
                      <div className="pr-card-body">
                        <div
                          className={cn(
                            'grid grid-cols-1 gap-x-4 gap-y-3',
                            receiptMode === 'sas' ? 'lg:grid-cols-6' : 'sm:grid-cols-2 lg:grid-cols-4',
                          )}
                        >
                          {receiptMode === 'sas' ? (
                            <div className="space-y-2 lg:col-span-3">
                              <label className={fldLbl}>Satın alma siparişi satırı</label>
                              <ProcurementSearchableSelect
                                value={sasSelectValue}
                                onChange={applySasLinePick}
                                options={sasLineProcurementOptions}
                                placeholder={
                                  loadingPoForSas
                                    ? 'Sipariş satırları yüklenmektedir…'
                                    : 'Sipariş satırı seçiniz (zorunlu)'
                                }
                                searchPlaceholder="Belge numarası, satır veya malzeme…"
                                disabled={loadingRefs || loadingPoForSas || postedViewReadOnly}
                                loading={loadingPoForSas}
                                allowEmpty
                                emptyLabel="Satır seçilmedi"
                                emptyDescription="Açık siparişte kalan miktarı bulunan satırı seçiniz."
                                debounceMs={120}
                                searchHelp="Sipariş belge numarası, satır numarası veya malzeme bilgisi ile arayınız."
                                aria-label="Satın alma siparişi satırı seçimi"
                                className="w-full"
                              />
                              {sasLineOptions.length === 0 && !loadingPoForSas ? (
                                <p className="text-xs text-[var(--pr-amber)]">
                                  Açık sipariş satırı bulunmamaktadır. Durumu{' '}
                                  <Link
                                    href={PROCUREMENT_SIPARIS_LISTE_HREF}
                                    className="font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline"
                                  >
                                    sipariş belgeleri
                                  </Link>{' '}
                                  üzerinden kontrol ediniz.
                                </p>
                              ) : null}
                              <p className={hintMuted}>
                                Tedarikçi ve para birimi seçilen sipariş satırından aktarılır; kalem malzemeleri ilgili
                                sipariş ile uyumlu olmalıdır.
                              </p>
                            </div>
                          ) : null}
                          <div className={receiptMode === 'sas' ? 'lg:col-span-3' : undefined}>
                            <label className={fldLbl}>Tedarikçi cari</label>
                            <ProcurementSearchableSelect
                              value={partnerId}
                              onChange={setPartnerId}
                              options={supplierProcurementOptions}
                              placeholder={
                                receiptMode === 'sas'
                                  ? 'Önce sipariş satırı seçiniz'
                                  : 'Tedarikçi seçiniz (zorunlu)'
                              }
                              searchPlaceholder="Cari kodu, unvan veya ticari ad…"
                              disabled={loadingRefs || receiptMode === 'sas' || postedViewReadOnly}
                              loading={loadingRefs && suppliers.length === 0}
                              debounceMs={120}
                              searchHelp="Cari kodu veya unvan ile daraltınız."
                              aria-label="Tedarikçi cari seçimi"
                              className="w-full"
                            />
                            {receiptMode === 'sas' ? (
                              <p className={hintMuted}>Bu modda tedarikçi, seçilen sipariş satırı üzerinden otomatik doldurulur.</p>
                            ) : null}
                          </div>
                          <div className={receiptMode === 'sas' ? 'lg:col-span-2' : undefined}>
                            <label className={fldLbl}>Belge tarihi</label>
                            <input
                              type="date"
                              className={inpCls}
                              value={receiptDate}
                              onChange={(e) => setReceiptDate(e.target.value)}
                              readOnly={postedViewReadOnly}
                              disabled={postedViewReadOnly}
                            />
                          </div>
                          <div className={receiptMode === 'sas' ? 'lg:col-span-2' : undefined}>
                            <label className={fldLbl}>Para birimi</label>
                            <input
                              className={inpCls}
                              value={currency}
                              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                              maxLength={3}
                              placeholder="TRY"
                              disabled={receiptMode === 'sas' || postedViewReadOnly}
                              title={receiptMode === 'sas' ? 'Sipariş satırındaki para birimi kullanılır' : undefined}
                            />
                            {receiptMode === 'sas' ? (
                              <p className={hintMuted}>Para birimi sipariş satırı ile aynıdır.</p>
                            ) : null}
                          </div>
                          <div className={receiptMode === 'sas' ? 'lg:col-span-2' : undefined}>
                            <label className={fldLbl}>Dış referans (sevk / irsaliye no.)</label>
                            <input
                              className={inpCls}
                              value={referenceNo}
                              onChange={(e) => setReferenceNo(e.target.value)}
                              maxLength={128}
                              placeholder="İrsaliye veya tedarikçi fatura no."
                              readOnly={postedViewReadOnly}
                              disabled={postedViewReadOnly}
                            />
                            <p className={hintMuted}>
                              Sistem mal kabul numarası yukarıdadır; bu alan dış belge (isteğe bağlı)
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <ProcurementBelgeFiscalBlock
                      belgeValue={documentNo}
                      isUnassigned={!documentNo.trim()}
                      layout="page"
                      className="max-w-md"
                    />
                    <Card className={cn(cardMockClass, 'p-0')}>
                      <div className={cardHeaderRow}>
                        <div className={cn(cardIconBox, 'bg-primary-soft text-primary')}>
                          <FileText className="h-[15px] w-[15px]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-bold text-text-heading">Belge bilgileri</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-right">
                          <span className="text-[11px] text-text-muted">Belge no</span>
                          <span
                            className="max-w-[8rem] truncate rounded-md bg-primary-soft px-2 py-0.5 font-mono text-xs font-bold text-primary"
                            title={documentNo || undefined}
                          >
                            {documentNo.trim() ? documentNo : '—'}
                          </span>
                        </div>
                      </div>
                      <div className="p-4">
                        <div
                          className={cn(
                            'grid grid-cols-1 gap-x-4 gap-y-3',
                            receiptMode === 'sas' ? 'lg:grid-cols-6' : 'sm:grid-cols-2 lg:grid-cols-4',
                          )}
                        >
                          {receiptMode === 'sas' ? (
                            <div className="space-y-2 lg:col-span-3">
                              <label className={fldLbl}>Satın alma siparişi satırı</label>
                              <ProcurementSearchableSelect
                                value={sasSelectValue}
                                onChange={applySasLinePick}
                                options={sasLineProcurementOptions}
                                placeholder={
                                  loadingPoForSas
                                    ? 'Sipariş satırları yüklenmektedir…'
                                    : 'Sipariş satırı seçiniz (zorunlu)'
                                }
                                searchPlaceholder="Belge numarası, satır veya malzeme…"
                                disabled={loadingRefs || loadingPoForSas}
                                loading={loadingPoForSas}
                                allowEmpty
                                emptyLabel="Satır seçilmedi"
                                emptyDescription="Açık siparişte kalan miktarı bulunan satırı seçiniz."
                                debounceMs={120}
                                searchHelp="Sipariş belge numarası, satır numarası veya malzeme bilgisi ile arayınız."
                                aria-label="Satın alma siparişi satırı seçimi"
                                className="w-full"
                              />
                              {sasLineOptions.length === 0 && !loadingPoForSas ? (
                                <p className="text-xs text-amber-800">
                                  Açık sipariş satırı bulunmamaktadır. Durumu{' '}
                                  <Link
                                    href={PROCUREMENT_SIPARIS_LISTE_HREF}
                                    className="font-semibold text-primary underline-offset-2 hover:underline"
                                  >
                                    sipariş belgeleri
                                  </Link>{' '}
                                  üzerinden kontrol ediniz.
                                </p>
                              ) : null}
                              <p className={hintMuted}>
                                Tedarikçi ve para birimi seçilen sipariş satırından aktarılır; kalem malzemeleri ilgili
                                sipariş ile uyumlu olmalıdır.
                              </p>
                            </div>
                          ) : null}
                          <div className={receiptMode === 'sas' ? 'lg:col-span-3' : undefined}>
                            <label className={fldLbl}>Tedarikçi cari</label>
                            <ProcurementSearchableSelect
                              value={partnerId}
                              onChange={setPartnerId}
                              options={supplierProcurementOptions}
                              placeholder={
                                receiptMode === 'sas'
                                  ? 'Önce sipariş satırı seçiniz'
                                  : 'Tedarikçi seçiniz (zorunlu)'
                              }
                              searchPlaceholder="Cari kodu, unvan veya ticari ad…"
                              disabled={loadingRefs || receiptMode === 'sas'}
                              loading={loadingRefs && suppliers.length === 0}
                              debounceMs={120}
                              searchHelp="Cari kodu veya unvan ile daraltınız."
                              aria-label="Tedarikçi cari seçimi"
                              className="w-full"
                            />
                            {receiptMode === 'sas' ? (
                              <p className={hintMuted}>Bu modda tedarikçi, seçilen sipariş satırı üzerinden otomatik doldurulur.</p>
                            ) : null}
                          </div>
                          <div className={receiptMode === 'sas' ? 'lg:col-span-2' : undefined}>
                            <label className={fldLbl}>Belge tarihi</label>
                            <input
                              type="date"
                              className={inpCls}
                              value={receiptDate}
                              onChange={(e) => setReceiptDate(e.target.value)}
                            />
                          </div>
                          <div className={receiptMode === 'sas' ? 'lg:col-span-2' : undefined}>
                            <label className={fldLbl}>Para birimi</label>
                            <input
                              className={inpCls}
                              value={currency}
                              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                              maxLength={3}
                              placeholder="TRY"
                              disabled={receiptMode === 'sas'}
                            />
                            {receiptMode === 'sas' ? (
                              <p className={hintMuted}>Para birimi sipariş satırı ile aynıdır.</p>
                            ) : null}
                          </div>
                          <div className={receiptMode === 'sas' ? 'lg:col-span-2' : undefined}>
                            <label className={fldLbl}>Dış referans (sevk / irsaliye no.)</label>
                            <input
                              className={inpCls}
                              value={referenceNo}
                              onChange={(e) => setReferenceNo(e.target.value)}
                              maxLength={128}
                              placeholder="İrsaliye veya tedarikçi fatura no."
                            />
                            <p className={hintMuted}>
                              Sistem mal kabul numarası yukarıdadır; bu alan dış belge (isteğe bağlı)
                            </p>
                          </div>
                        </div>
                      </div>
                    </Card>
                  </>
                )}

                {procShell ? (
                  <div className="pr-card">
                    <div className="pr-card-hd">
                      <div className="pr-card-title">
                        <span className="pr-card-num">2</span>
                        Şube ve giriş deposu
                      </div>
                      <Link
                        href="/dashboard/materials/depolar"
                        className="pr-card-hint font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                      >
                        Depo tanımları
                      </Link>
                    </div>
                    <div className="pr-card-body space-y-4">
                      <div className="flex gap-2 rounded-xl border border-[var(--pr-blue)]/22 bg-[var(--pr-blue-bg)]/50 px-3 py-2.5 text-xs text-[var(--pr-ink-2)]">
                        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--pr-blue)]" />
                        <p>
                          Önce şube seçilmelidir; depo listesi seçime göre süzülür. Şube kapsamı dışındaki malzemeler
                          kalem olarak eklenemez.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-x-6">
                        {loadingRefs ? (
                          <p className="text-xs text-[var(--pr-ink-3)]">Şube ve depo tanımları yüklenmektedir…</p>
                        ) : warehouses.length === 0 ? (
                          <p className="text-xs text-[var(--pr-amber)]">Depo tanımları getirilememiştir.</p>
                        ) : (
                          <>
                            <div>
                              <label className={fldLbl}>Şube</label>
                              <ProcurementSearchableSelect
                                value={receiptBranchId}
                                onChange={setReceiptBranchId}
                                options={branchProcurementOptions}
                                placeholder={
                                  branchCatalog.length === 0 ? 'Şube tanımı bulunmuyor' : 'Şube seçiniz (zorunlu)'
                                }
                                searchPlaceholder="Şube kodu veya adı…"
                                disabled={loadingRefs || branchCatalog.length === 0 || postedViewReadOnly}
                                debounceMs={120}
                                searchHelp="Şube kodu veya adı ile daraltınız."
                                aria-label="Şube seçimi"
                                className="w-full"
                              />
                            </div>
                            {warehousesForBranch.length === 0 ? (
                              <p className="text-xs text-[var(--pr-amber)] sm:col-span-2">
                                Seçilen şubeye bağlı depo tanımı bulunmamaktadır.
                              </p>
                            ) : (
                              <div>
                                <label className={fldLbl}>Stok giriş deposu</label>
                                <ProcurementSearchableSelect
                                  value={receiptWarehouseId}
                                  onChange={setReceiptWarehouseId}
                                  options={warehouseProcurementOptions}
                                  placeholder={
                                    warehousesForBranch.length === 0
                                      ? 'Depo tanımı yok'
                                      : multiWh
                                        ? 'Giriş deposu seçiniz (zorunlu)'
                                        : 'Varsayılan depo uygulanır'
                                  }
                                  searchPlaceholder="Depo kodu veya adı…"
                                  disabled={loadingRefs || !multiWh || postedViewReadOnly}
                                  debounceMs={120}
                                  searchHelp="Depo kodu veya adı ile daraltınız."
                                  aria-label="Stok giriş deposu"
                                  className="w-full"
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <Card className={cn(cardMockClass, 'p-0')}>
                    <div className={cardHeaderRow}>
                      <div className={cn(cardIconBox, 'bg-primary-soft text-primary')}>
                        <Building2 className="h-[15px] w-[15px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-text-heading">Şube ve giriş deposu</p>
                      </div>
                      <Link
                        href="/dashboard/materials/depolar"
                        className="shrink-0 text-[11px] font-bold text-primary underline-offset-2 hover:underline"
                      >
                        Depo ayarları →
                      </Link>
                    </div>
                    <div className="p-4">
                      <div className="mb-3 flex gap-2 rounded-lg border border-primary/25 bg-primary-soft/40 px-3 py-2.5 text-xs text-primary">
                        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <p>
                          Önce şubeyi seçin; depo listesi otomatik filtrelenir. Malzeme şube kapsamı dışındaysa satır
                          eklenmez.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-x-6">
                        {loadingRefs ? (
                          <p className="text-xs text-text-muted">Şube ve depolar yükleniyor…</p>
                        ) : warehouses.length === 0 ? (
                          <p className="text-xs text-amber-800">Depo listesi alınamadı.</p>
                        ) : (
                          <>
                            <div>
                              <label className={fldLbl}>Şube</label>
                              <ProcurementSearchableSelect
                                value={receiptBranchId}
                                onChange={setReceiptBranchId}
                                options={branchProcurementOptions}
                                placeholder={
                                  branchCatalog.length === 0 ? 'Şube tanımı bulunmuyor' : 'Şube seçiniz (zorunlu)'
                                }
                                searchPlaceholder="Şube kodu veya adı…"
                                disabled={loadingRefs || branchCatalog.length === 0}
                                debounceMs={120}
                                searchHelp="Şube kodu veya adı ile daraltınız."
                                aria-label="Şube seçimi"
                                className="w-full"
                              />
                            </div>
                            {warehousesForBranch.length === 0 ? (
                              <p className="text-xs text-amber-800 sm:col-span-2">Bu şubede tanımlı depo yok.</p>
                            ) : (
                              <div>
                                <label className={fldLbl}>Stok giriş deposu</label>
                                <ProcurementSearchableSelect
                                  value={receiptWarehouseId}
                                  onChange={setReceiptWarehouseId}
                                  options={warehouseProcurementOptions}
                                  placeholder={
                                    warehousesForBranch.length === 0
                                      ? 'Depo tanımı yok'
                                      : multiWh
                                        ? 'Giriş deposu seçiniz (zorunlu)'
                                        : 'Varsayılan depo uygulanır'
                                  }
                                  searchPlaceholder="Depo kodu veya adı…"
                                  disabled={loadingRefs || !multiWh}
                                  debounceMs={120}
                                  searchHelp="Depo kodu veya adı ile daraltınız."
                                  aria-label="Stok giriş deposu"
                                  className="w-full"
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </Card>
                )}

                <Card
                  className={cn(
                    procShell
                      ? 'min-w-0 max-w-full rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] shadow-[var(--pr-shadow-sm)]'
                      : cardMockClass,
                    'p-0',
                  )}
                >
                  {procShell ? (
                    <div className="pr-card-hd flex flex-wrap items-start gap-3 !border-b-0">
                      <div className="min-w-0 flex-1">
                        <div className="pr-card-title">
                          <span className="pr-card-num">3</span>
                          Mal kabul kalemleri
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                          Birim fiyat vergi hariçtir; KDV ve ÖTV tutarları sistem tarafından hesaplanır
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="pr-btn pr-btn-outline pr-btn-sm gap-1"
                          onClick={addLine}
                          disabled={postedViewReadOnly}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Kalem ekle
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className={cn(cardHeaderRow, 'flex-wrap gap-3')}>
                      <div className={cn(cardIconBox, 'bg-primary-soft text-primary')}>
                        <List className="h-[15px] w-[15px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-text-heading">Satırlar</p>
                        <p className="text-[11px] text-text-muted">
                          Birim fiyat net (vergisiz) · KDV / ÖTV otomatik dolar
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={addLine}>
                          <Plus className="h-4 w-4" />
                          Satır ekle
                        </Button>
                      </div>
                    </div>
                  )}
                  {receiptMode === 'sas' && (
                    <div
                      className={cn(
                        'border-b px-4 py-2.5 text-xs font-semibold',
                        procShell
                          ? 'border-[var(--pr-purple)]/20 bg-[var(--pr-purple-bg)]/55 text-[var(--pr-purple)]'
                          : 'border-violet-200 bg-violet-50 text-violet-800',
                      )}
                    >
                      <p>
                        Sipariş satırına bağlı mod: Satın alma siparişi satırı{' '}
                        <strong className="font-bold">üst belge bilgileri</strong> bölümünden seçilmelidir; tedarikçi
                        ve para birimi siparişe göre sabitlenir (tabloda ayrı sipariş alanı bulunmaz).
                      </p>
                      {headerPurchaseOrderLineId.trim() ? (
                        <p className="mt-1.5 text-[0.8rem] font-medium leading-snug sm:text-xs">
                          Sipariş değerleri sadece ön doldurur. Miktar (açık kalan içinde) ve vergisiz net birim fiyatı
                          farklı girilebilir; stok hareketi ve MAP bu satırda girilen net fiyatı kullanır.
                        </p>
                      ) : null}
                    </div>
                  )}
                  <div className="w-full min-w-0 overflow-x-auto overscroll-x-contain [scrollbar-gutter:stable]">
                    <table
                      className={cn(
                        'w-full border-collapse text-[13px]',
                        procShell
                          ? 'min-w-[860px] table-fixed sm:min-w-[900px]'
                          : 'min-w-[1120px] table-auto',
                        procShell && 'text-[var(--pr-ink)]',
                      )}
                    >
                      <thead>
                        <tr className={tblHeadRow}>
                          <th className="w-7 px-1 py-2.5 pl-1.5 align-middle sm:w-8 sm:pl-2">#</th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-left align-middle sm:px-2',
                              procShell ? 'w-[26%] min-w-[7.5rem]' : 'min-w-[12rem]',
                            )}
                          >
                            Malzeme
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 align-middle sm:px-2',
                              procShell ? 'w-10 sm:w-12' : 'w-20 min-w-[5rem]',
                            )}
                            title="Ölçü birimi"
                          >
                            <span className="max-sm:hidden">Ölçü birimi</span>
                            <span className="sm:hidden" title="Ölçü birimi" aria-label="Ölçü birimi">
                              ÖB
                            </span>
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-right align-middle sm:px-2',
                              procShell ? 'w-16' : 'w-24 min-w-[5.5rem]',
                            )}
                          >
                            Miktar
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-right align-middle sm:px-2',
                              procShell ? 'w-28' : 'min-w-[12rem]',
                            )}
                            title={procShell ? 'Birim fiyat (vergisi hariç)' : undefined}
                          >
                            {procShell ? 'B. fiyat (VH)' : 'Birim fiyat (VH)'}
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-left align-middle sm:px-2',
                              procShell ? 'w-16' : 'min-w-[12rem]',
                            )}
                          >
                            {procShell ? 'KDV %' : 'KDV oranı'}
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-right align-middle sm:px-2',
                              procShell ? 'w-20' : 'min-w-[6.5rem]',
                            )}
                            title={procShell ? 'KDV tutarı' : undefined}
                          >
                            {procShell ? 'KDV t.' : 'KDV tutarı'}
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-right align-middle sm:px-2',
                              procShell ? 'w-14' : 'w-20 min-w-[4.5rem]',
                            )}
                          >
                            ÖTV %
                          </th>
                          <th
                            className={cn(
                              'px-1.5 py-2.5 text-right align-middle sm:px-2',
                              procShell ? 'w-24' : 'min-w-[7.5rem]',
                            )}
                            title={procShell ? 'Satır brüt' : undefined}
                          >
                            {procShell ? 'Brüt' : 'Satır brüt'}
                          </th>
                          <th
                            className={cn(
                              'w-7 px-0.5 py-2.5 text-center align-middle sm:w-9',
                              !procShell && 'w-10 min-w-[2.25rem] px-1',
                            )}
                            aria-label="Satır kaldır"
                          />
                        </tr>
                      </thead>
                      <tbody>
                        {lines.length === 0 ? (
                          <tr>
                            <td colSpan={10} className={cn('px-4 py-8 text-center', cellMuted)}>
                              Henüz kalem satırı eklenmemiştir.
                            </td>
                          </tr>
                        ) : (
                          lines.map((line, idx) => {
                            const mat = line.material_id && line.unit_of_measure_id ? lineMoney(line) : null;
                            const invalid =
                              line.material_id &&
                              line.unit_of_measure_id &&
                              ((parseNum(line.quantity) ?? 0) <= 0 || (parseNum(line.unit_price) ?? 0) < 0);
                            const vatOpts = buildVatSelectOptions(vatRateOptions, line.vat_rate_percent);
                            const vatKeySel = canonicalVatRateKey(line.vat_rate_percent);
                            const vatRowTitle =
                              vatOpts.find((o) => canonicalVatRateKey(o.rate_percent) === vatKeySel)?.label ?? '';
                            return (
                              <tr
                                key={line.key}
                                className={cn(
                                  tblRow,
                                  invalid && (procShell ? 'bg-rose-50/65' : 'bg-red-50/60'),
                                )}
                              >
                                <td className="w-7 px-1 py-1.5 pl-1.5 align-middle sm:w-8 sm:pl-2">
                                  <span
                                    className={cn(
                                      'inline-flex h-[22px] w-[22px] items-center justify-center rounded-md text-[11px] font-bold',
                                      procShell
                                        ? 'bg-[var(--pr-paper)] text-[var(--pr-ink-3)] ring-1 ring-[var(--pr-line)]'
                                        : 'bg-muted text-text-muted',
                                    )}
                                  >
                                    {idx + 1}
                                  </span>
                                </td>
                                <td
                                  className={cn(
                                    'px-1.5 py-1.5 align-middle sm:px-2',
                                    procShell && 'min-w-0',
                                  )}
                                >
                                  <ProcurementSearchableSelect
                                    value={line.material_id}
                                    onChange={(v) => updateLine(line.key, { material_id: v })}
                                    options={materialProcurementOptions}
                                    placeholder="Malzeme seçiniz"
                                    searchPlaceholder="Malzeme numarası, adı veya türü…"
                                    disabled={loadingRefs || postedViewReadOnly || sasMaterialLocked}
                                    allowEmpty
                                    emptyLabel="Malzeme atanmadı"
                                    debounceMs={120}
                                    searchHelp="Malzeme numarası, adı veya türü ile arayınız."
                                    aria-label={`Satır ${idx + 1} malzeme`}
                                    className={cn('w-full min-w-0', !procShell && 'min-w-[12rem]')}
                                  />
                                </td>
                                <td className="px-1.5 py-1.5 align-middle sm:px-2">
                                  <span
                                    className={cn(
                                      tdSelectClass,
                                      'inline-flex h-9 items-center border-transparent text-xs font-semibold',
                                      procShell
                                        ? 'bg-[var(--pr-paper)]/80 text-[var(--pr-ink)]'
                                        : 'bg-muted/40 text-text-heading',
                                      !line.material_id && cellMuted,
                                    )}
                                    title="Malzeme kartındaki temel ölçü birimi"
                                  >
                                    {line.material_id && line.unit_of_measure_id
                                      ? unitById.get(line.unit_of_measure_id)?.code ?? '—'
                                      : '—'}
                                  </span>
                                </td>
                                <td className="px-1.5 py-1.5 align-middle sm:px-2">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className={tdQtyCls}
                                    value={line.quantity}
                                    onChange={(e) =>
                                      updateLine(line.key, { quantity: sanitizeTrDecimalInput(e.target.value) })
                                    }
                                    onFocus={(e) => selectAllIfNumericZero(e, line.quantity)}
                                    onKeyDown={(e) =>
                                      onLoneZeroDigitKeyDown(
                                        e,
                                        line.quantity,
                                        sanitizeTrDecimalInput,
                                        (next) => updateLine(line.key, { quantity: next }),
                                      )
                                    }
                                    onBlur={() =>
                                      updateLine(line.key, { quantity: formatDecimal(line.quantity, 4) })
                                    }
                                    readOnly={postedViewReadOnly}
                                    disabled={postedViewReadOnly}
                                    placeholder="0"
                                    aria-label={`Satır ${idx + 1} miktar`}
                                  />
                                </td>
                                <td className="px-1.5 py-1.5 align-middle sm:px-2">
                                  <LineUnitPriceField
                                    value={line.unit_price}
                                    onChange={(v) => updateLine(line.key, { unit_price: v })}
                                    disabled={loadingRefs || postedViewReadOnly}
                                    currency={currency}
                                    procurementVisual={procShell}
                                  />
                                </td>
                                <td className="px-1 py-1.5 align-middle sm:px-1.5">
                                  <select
                                    className={cn(
                                      tdVatSelCls,
                                      procShell && 'w-full min-w-0 max-w-full',
                                    )}
                                    value={vatKeySel}
                                    onChange={(e) => updateLine(line.key, { vat_rate_percent: e.target.value })}
                                    disabled={loadingRefs || postedViewReadOnly}
                                    title={procShell ? vatRowTitle : undefined}
                                    aria-label="KDV oranı"
                                  >
                                    {vatOpts.map((o) => (
                                      <option
                                        key={canonicalVatRateKey(o.rate_percent)}
                                        value={o.rate_percent}
                                        title={o.label}
                                      >
                                        {procShell ? vatOptionListDisplayText(o) : o.label}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td
                                  className={cn(
                                    'px-1.5 py-1.5 text-right align-middle text-xs font-semibold tabular-nums',
                                    cellStrong,
                                    'sm:px-2',
                                  )}
                                >
                                  {mat ? `${fmtMoney(mat.vat)} ${currency}` : '—'}
                                </td>
                                <td className="px-1.5 py-1.5 align-middle sm:px-2">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className={tdQtyCls}
                                    value={line.additional_tax_rate_percent}
                                    onChange={(e) =>
                                      updateLine(line.key, {
                                        additional_tax_rate_percent: sanitizeTrDecimalInput(e.target.value),
                                      })
                                    }
                                    onFocus={(e) =>
                                      selectAllIfNumericZero(e, line.additional_tax_rate_percent)
                                    }
                                    onKeyDown={(e) =>
                                      onLoneZeroDigitKeyDown(
                                        e,
                                        line.additional_tax_rate_percent,
                                        sanitizeTrDecimalInput,
                                        (next) =>
                                          updateLine(line.key, { additional_tax_rate_percent: next }),
                                      )
                                    }
                                    onBlur={() =>
                                      updateLine(line.key, {
                                        additional_tax_rate_percent: formatDecimal(
                                          line.additional_tax_rate_percent,
                                          2,
                                        ),
                                      })
                                    }
                                    readOnly={postedViewReadOnly}
                                    disabled={postedViewReadOnly}
                                    placeholder="0"
                                    aria-label={`Satır ${idx + 1} özel tüketim oranı (%)`}
                                  />
                                </td>
                                <td
                                  className={cn(
                                    'px-1.5 py-1.5 text-right align-middle text-sm font-semibold tabular-nums',
                                    cellGross,
                                    'sm:px-2',
                                  )}
                                >
                                  {mat ? `${fmtMoney(mat.gross)} ${currency}` : '—'}
                                </td>
                                <td className="px-0.5 py-1.5 text-center align-middle sm:px-1">
                                  <button
                                    type="button"
                                    title="Kalemi kaldır"
                                    className={cn(
                                      'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-40',
                                      procShell
                                        ? 'text-[var(--pr-ink-3)] hover:bg-rose-50 hover:text-[var(--pr-red)]'
                                        : 'text-text-muted hover:bg-error/10 hover:text-error',
                                    )}
                                    onClick={() => removeLine(line.key)}
                                    disabled={lines.length <= 1 || postedViewReadOnly}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div
                    className={cn(
                      'flex items-center gap-2 border-t px-4 py-2 text-xs',
                      procShell
                        ? 'border-[var(--pr-line)] bg-[var(--pr-paper)] text-[var(--pr-ink-3)]'
                        : 'border-border bg-[#f8fafd] text-text-muted',
                    )}
                  >
                    <span>Özet</span>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-xs font-bold',
                        procShell
                          ? 'bg-[var(--pr-white)] text-[var(--pr-ink)] ring-1 ring-[var(--pr-line)]'
                          : 'bg-slate-200/90 text-text-heading',
                      )}
                    >
                      {lines.length} kalem satırı
                    </span>
                  </div>
                </Card>

                {procShell ? (
                  <div className="pr-card">
                    <div className="pr-card-hd">
                      <div className="pr-card-title">
                        <span className="pr-card-num">4</span>
                        Açıklama ve notlar
                      </div>
                    </div>
                    <div className="pr-card-body">
                      <textarea
                        rows={3}
                        className={cn(inputClass, 'pr-tarea pr-tarea-elevate min-h-[5.5rem] w-full resize-y')}
                        placeholder="İrsaliye / sevk notu, özel şartlar, teslimat bilgisi (isteğe bağlı)"
                        value={notesLocal}
                        onChange={(e) => setNotesLocal(e.target.value)}
                      />
                      <p className={hintMuted}>
                        Bu alan geçici not içindir; kayıt anında belgeye aktarılmamaktadır.
                      </p>
                    </div>
                  </div>
                ) : (
                  <Card className={cn(cardMockClass, 'p-0')}>
                    <div className={cardHeaderRow}>
                      <div className={cn(cardIconBox, 'bg-amber-100 text-amber-700')}>
                        <PenLine className="h-[15px] w-[15px]" />
                      </div>
                      <p className="text-[13px] font-bold text-text-heading">Notlar ve açıklama</p>
                    </div>
                    <div className="p-4">
                      <textarea
                        rows={3}
                        className="w-full resize-y rounded-lg border border-border bg-slate-50/90 px-3 py-2.5 text-sm text-text-heading outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/10"
                        placeholder="İrsaliye notu, özel koşullar, teslim bilgileri…"
                        value={notesLocal}
                        onChange={(e) => setNotesLocal(e.target.value)}
                      />
                      <p className="mt-1 text-[11px] text-text-muted">
                        Notlar yalnızca bu ekranda tutulur; belgeye kaydedilmez.
                      </p>
                    </div>
                  </Card>
                )}

              </>
            )}

            {procShell ? (
              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">İşlem bilgisi</div>
                </div>
                <div className="pr-card-body space-y-2 text-xs text-[var(--pr-ink-2)]">
                  <p className="flex gap-2">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--pr-blue)]" />
                    <span>
                      <strong className="text-[var(--pr-ink)]">Stok işlemi:</strong> Onayınızla belge kesinleşir; stok
                      giriş hareketi oluşturulur ve ortalama maliyet (MAP) güncellenir. İşlem geri alınmaz.
                    </span>
                  </p>
                  <p className="flex gap-2">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--pr-amber)]" />
                    <span>
                      Kesinleşmiş ve tamamlanmış mal kabul belgelerine satın alma menüsündeki belge listesinden
                      ulaşılır.
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                    Varsayılan mod sipariş satırına bağlıdır; sipariş dışı giriş için üstte siparişsiz giriş seçiniz.
                  </p>
                </div>
              </div>
            ) : (
              <Card className={cn(cardMockClass, 'p-0')}>
                <div className={cardHeaderRow}>
                  <div className={cn(cardIconBox, 'bg-amber-100 text-amber-700')}>
                    <CircleAlert className="h-[15px] w-[15px]" />
                  </div>
                  <p className="text-[13px] font-bold text-text-heading">Bilgi</p>
                </div>
                <div className="space-y-2 px-4 py-3 text-xs text-text-body">
                  <p className="flex gap-2">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
                    <span>
                      <strong className="text-text-heading">Stoka işle:</strong> Belge oluşturulur ve geri alınamaz
                      şekilde stok 101 hareketi yazılır; MAP güncellenir.
                    </span>
                  </p>
                  <p className="flex gap-2">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-warning" />
                    <span>
                      Belgeleri satın alma menüsündeki belge listesinde görüntüleyebilirsiniz.
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    Malzeme menüsünden: varsayılan serbest giriş; siparişe bağlı mal kabul için üstteki modu seçiniz.
                  </p>
                </div>
              </Card>
            )}

          </div>

          {procShell ? (
            <aside className="pr-side-panel" aria-label="Mal kabul özeti">
              <ProcurementBelgeFiscalBlock belgeValue={documentNo} isUnassigned={!documentNo.trim()} />
              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                  Mal kabul özeti
                </div>
                <div className="pr-summary-total-val pr-mono">
                  {(currency.trim().toUpperCase() || 'TRY') === 'TRY'
                    ? `₺${fmtMoney(draftTotals.net)}`
                    : `${fmtMoney(draftTotals.net)} ${currency.trim().toUpperCase().slice(0, 3) || 'TRY'}`}
                </div>
                <div className="pr-summary-label">
                  Net tutar (KDV hariç; miktar ve birim fiyat üzerinden)
                </div>
                <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[12px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Şube</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {receiptBranchCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Depo</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {receiptWarehouseCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Tedarikçi</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {receiptPartnerCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Giriş türü</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {receiptMode === 'sas' ? 'Sipariş satırına bağlı' : 'Siparişsiz giriş'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Geçerli kalem sayısı</span>
                    <span className="font-semibold">{validLineCount}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                    <span className="font-semibold text-[var(--pr-ink-3)]">
                      {postedViewReadOnly ? 'Kesinleşmiş' : submitting ? 'İşlemde' : 'Yeni'}
                    </span>
                  </div>
                </div>
              </div>
            </aside>
          ) : null}
        </div>

        {canCreate && procShell ? (
          <div className="pr-sticky-footer">
            <div className="min-w-0">
              <div className="text-[12.5px] text-[var(--pr-ink-3)]">Genel brüt tutar</div>
              <div className="pr-footer-total-amt pr-mono">
                {fmtMoney(draftTotals.gross)} {currency}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                {validLineCount} geçerli kalem · Net {fmtMoney(draftTotals.net)} · KDV {fmtMoney(draftTotals.vat)} · ÖTV{' '}
                {fmtMoney(draftTotals.extra)}
              </p>
            </div>
            <div className="pr-footer-actions">
              {!canDirectPost && !postedViewReadOnly ? (
                <p className="hidden max-w-[12rem] text-[10px] leading-snug text-[var(--pr-ink-3)] lg:block">
                  Stok kaydı için mal kabul ve stok işlemi tamamlanamadı.
                </p>
              ) : null}
              <Link href={backHref} className="pr-btn pr-btn-ghost pr-btn-sm">
                Geri
              </Link>
              {postedViewReadOnly ? (
                <Link href={PROCUREMENT_MAK_YENI_HREF} className="pr-btn pr-btn-primary pr-btn-sm gap-2 shadow-md shadow-[var(--pr-blue)]/20">
                  <Plus className="h-4 w-4" strokeWidth={2} />
                  Yeni mal kabul belgesi
                </Link>
              ) : (
                <button
                  type="button"
                  className="pr-btn pr-btn-send pr-btn-sm gap-2 shadow-md shadow-[var(--pr-purple)]/25"
                  onClick={requestDirectPost}
                  disabled={submitting || loadingRefs || !canDirectPost}
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Stok girişini kaydet
                </button>
              )}
            </div>
          </div>
        ) : null}

        {canCreate && !procShell ? (
          <div className="sticky bottom-0 z-30 mt-4 rounded-xl border border-border bg-card/95 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgba(15,23,42,0.08)] ring-1 ring-black/[0.03] backdrop-blur-md">
            <div className="flex min-w-0 flex-wrap items-stretch gap-2 sm:flex-nowrap">
              <div className="flex min-w-0 flex-1 items-stretch divide-x divide-slate-200/70 overflow-x-auto rounded-lg bg-slate-50/70 ring-1 ring-inset ring-slate-200/70">
                <div className="flex min-w-[4.5rem] flex-1 flex-col justify-center gap-px px-3 py-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.05em] text-text-muted">Satır</span>
                  <span className="text-sm font-bold tabular-nums text-text-heading">{validLineCount}</span>
                </div>
                <div className="flex min-w-[5.5rem] flex-1 flex-col justify-center gap-px px-3 py-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.05em] text-text-muted">Net tutar</span>
                  <span className="text-sm font-bold tabular-nums text-text-heading">{fmtMoney(draftTotals.net)}</span>
                </div>
                <div className="flex min-w-[5rem] flex-1 flex-col justify-center gap-px px-3 py-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.05em] text-text-muted">KDV</span>
                  <span className="text-sm font-bold tabular-nums text-text-heading">{fmtMoney(draftTotals.vat)}</span>
                </div>
                <div className="flex min-w-[5rem] flex-1 flex-col justify-center gap-px px-3 py-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.05em] text-text-muted">ÖTV</span>
                  <span className="text-sm font-bold tabular-nums text-text-heading">{fmtMoney(draftTotals.extra)}</span>
                </div>
                <div className="flex min-w-[7.5rem] flex-[1.15] flex-col justify-center gap-px bg-gradient-to-br from-primary-soft/70 via-primary-soft/55 to-primary-soft/30 px-3 py-2 ring-1 ring-inset ring-primary/15">
                  <span className="text-[10px] font-bold uppercase tracking-[0.05em] text-primary">Genel toplam</span>
                  <span className="text-base font-extrabold tabular-nums text-primary">
                    {fmtMoney(draftTotals.gross)} {currency}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!canDirectPost ? (
                  <p className="hidden max-w-[10rem] text-[10px] leading-snug text-text-muted lg:block">
                    Stoka işlemek için gerekli adımlar tamamlanamadı.
                  </p>
                ) : null}
                <Link
                  href={backHref}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg px-3 text-sm font-semibold text-text-muted transition-colors hover:bg-slate-100 hover:text-text-heading"
                >
                  Geri
                </Link>
                <Button
                  type="button"
                  size="sm"
                  className="h-9 shrink-0 gap-2 px-5 font-semibold shadow-sm"
                  onClick={requestDirectPost}
                  disabled={submitting || loadingRefs || !canDirectPost}
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Stok girişini kaydet
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={postConfirmOpen}
        title="Stok girişini onaylama"
        description="Mal kabul belgesi kesinleşecek; stok giriş hareketi oluşturulacak ve ortalama maliyet güncellenecektir. İşlem geri alınamaz. Onaylıyor musunuz?"
        confirmLabel="Stok girişini kaydet"
        tone="danger"
        onClose={() => !submitting && setPostConfirmOpen(false)}
        onConfirm={() => void runCreateAndPost()}
        loading={submitting}
      />

      <ProcurementDocumentSuccessDialog
        open={!!makDocSuccess}
        onClose={() => setMakDocSuccess(null)}
        title="Belge oluşturuldu"
        badge="Mal kabul"
        message="Mal kabul belgesi kaydedildi; stok girişi (101) ve ortalama maliyet güncellemesi tamamlandı. Aşağıdaki numaraları listelerde ve tedarikçi faturası eşleştirmesinde kullanabilirsiniz."
        documentNo={makDocSuccess?.documentNo ?? '—'}
        documentNoLabel="Mal kabul (MAK)"
        extraLines={makDocSuccess?.extraLines}
      />
    </div>
  );
}
