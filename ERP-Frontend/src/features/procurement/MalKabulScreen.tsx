'use client';

import { useState, useEffect, useMemo, useCallback, useId, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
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
  Link2,
  RefreshCw,
  Trash2,
  Truck,
} from 'lucide-react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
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
  type PurchaseOrderLineResponse,
} from '@/features/procurement/services/procurementApi';
import {
  PROCUREMENT_HUB_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
import {
  ProcurementMultiBelgePickModalShell,
  ProcurementMultiBelgePickTrigger,
  ProcurementMultiPickToggleRow,
} from '@/features/procurement/ProcurementMultiBelgePickField';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { SupplierVoucherBalancePanel } from '@/features/procurement/SupplierVoucherBalancePanel';
import {
  formatCurrencyLikeInputTr,
  formatDecimal,
  inputClass,
  isProcurementMaterialSelectable,
  materialMatchesProcurementBranchOnly,
  materialMatchesProcurementLocation,
  onLoneZeroDigitKeyDown,
  parseNum,
  sanitizeTrDecimalInput,
  selectAllIfNumericZero,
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
import { randomUUID } from '@/utils/randomUUID';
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
  dense,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  currency: string;
  procurementVisual?: boolean;
  dense?: boolean;
}) {
  const n = parseNum(value);
  const isPositive = n != null && n > 0;
  const h = dense ? 'h-8' : 'h-9';
  const txt = dense ? 'text-[11px]' : procurementVisual ? 'text-xs' : 'text-[13px]';
  return (
    <div
      className={cn(
        'flex w-full min-w-0 max-w-full items-stretch gap-1',
        procurementVisual && !dense && 'min-w-[7.5rem] sm:min-w-[8rem]',
        !procurementVisual && 'min-w-[8.5rem]',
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
        onBlur={() => onChange(formatCurrencyLikeInputTr(value))}
        placeholder="0"
        aria-label="Birim fiyat (vergisi hariç)"
        className={cn(
          procurementVisual
            ? cn(
              inputClass,
              'pr-inp min-w-0 flex-1 !px-2 text-right font-semibold tabular-nums',
              h,
              txt,
              isPositive && 'border-[var(--pr-blue)]/35 bg-[var(--pr-blue-bg)]/50',
            )
            : cn(
              tdInputClass,
              'min-w-0 flex-1 !px-2 text-right font-semibold tabular-nums',
              h,
              dense ? 'text-xs' : 'text-[13px]',
              isPositive && 'border-primary/40 bg-primary-soft/30',
            ),
        )}
      />
      <span
        className={cn(
          'inline-flex shrink-0 select-none items-center justify-center self-center rounded-md px-1 font-extrabold uppercase leading-none tracking-wide',
          h,
          dense ? 'text-[8px]' : 'text-[9px]',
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
  /** Sipariş satırına bağlı mod: API’ye satır bazında gider */
  purchase_order_line_id?: string | null;
  /** Stok giriş deposu (101); SAS teslimat deposundan doldurulur. */
  warehouse_id: string;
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

function lineTaxPercentLabel(raw: string): string {
  const n = parseNum(raw);
  if (n == null || !Number.isFinite(n)) return '%0';
  return `%${n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`;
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

type SasHeaderOption = {
  headerId: string;
  doc: string;
  partnerId: string | null;
  currencyCode: string;
  /** Teslimatta açık miktarı kalan sipariş satırı sayısı. */
  openLineCount: number;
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
    key: randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '0',
    vat_rate_percent: '0',
    additional_tax_rate_percent: '0',
    purchase_order_line_id: null,
    warehouse_id: '',
  };
}

/** Seçilen sipariş satırı uuid’sinin ait olduğu sipariş başlığı (`poForSas` içinde). */
function purchaseOrderContainingLine(
  orders: PurchaseOrderHeaderResponse[],
  lineId: string,
): PurchaseOrderHeaderResponse | null {
  const id = lineId.trim();
  if (!id) return null;
  for (const h of orders) {
    if ((h.lines ?? []).some((l) => l.id === id)) return h;
  }
  return null;
}

function uniquePoLineWarehouseIds(header: PurchaseOrderHeaderResponse): string[] {
  const s = new Set<string>();
  for (const l of header.lines ?? []) {
    const w = l.warehouse_id?.trim();
    if (w) s.add(w);
  }
  return [...s];
}

/** Aynı SAS başlığındaki teslimatta açık tüm kalemleri taslak satıra çevirir (satır sırasına göre). */
function sasDraftLinesForHeaderPick(
  header: PurchaseOrderHeaderResponse,
  pickedLineId: string,
  materials: MaterialResponse[],
): LineDraft[] {
  const pid = pickedLineId.trim();
  const rows: LineDraft[] = [];
  const sortedLines = [...(header.lines ?? [])].sort((a, b) => a.line_no - b.line_no);
  for (const l of sortedLines) {
    const ord = Number(l.ordered_quantity);
    const rec = Number(l.received_quantity);
    const rem = ord - rec;
    const keepForView = Boolean(pid && l.id === pid && !(rem > 1e-9));
    if (!(rem > 1e-9) && !keepForView) continue;

    const mat = materials.find((m) => m.id === l.material_id);
    const tax = mat ? taxRatesFromMaterial(mat) : { vat_rate_percent: '0', additional_tax_rate_percent: '0' };
    const remOk = Number.isFinite(rem) && rem > 1e-9;
    const qtyStr = remOk
      ? Math.abs(rem - Math.round(rem)) < 1e-6
        ? String(Math.round(rem))
        : String(Number(rem.toFixed(6)))
      : '1';
    const upRaw = l.unit_price != null && String(l.unit_price).trim() !== '' ? String(l.unit_price) : '';
    const upNum = Number(upRaw);
    const unitPriceStr =
      upRaw !== '' && Number.isFinite(upNum) ? String(upNum) : '0';

    const poWh = l.warehouse_id?.trim() ?? '';
    rows.push({
      key: randomUUID(),
      material_id: l.material_id,
      unit_of_measure_id: l.unit_of_measure_id,
      quantity: formatDecimal(qtyStr, 4),
      unit_price: formatCurrencyLikeInputTr(unitPriceStr),
      ...tax,
      purchase_order_line_id: l.id,
      warehouse_id: poWh,
    });
  }
  return rows;
}

function lookupPurchaseOrderLine(
  orders: PurchaseOrderHeaderResponse[],
  purchaseOrderLineId: string,
): PurchaseOrderLineResponse | null {
  const id = purchaseOrderLineId.trim();
  if (!id) return null;
  for (const h of orders) {
    const ln = (h.lines ?? []).find((l) => l.id === id);
    if (ln) return ln;
  }
  return null;
}

type MakLineDeriveCtx = {
  receiptMode: ReceiptMode;
  poForSas: PurchaseOrderHeaderResponse[];
  postedViewReadOnly: boolean;
  vatRateOptions: TurkeyVatRateOption[];
};

type MakLineRowDerived = {
  mat: ReturnType<typeof lineMoney> | null;
  invalid: boolean;
  vatOpts: TurkeyVatRateOption[];
  vatKeySel: string;
  vatRowTitle: string;
  polSas: PurchaseOrderLineResponse | null;
  remKiyasSas: number;
  poUnitSas: number | null;
  qtyDiffSas: boolean;
  priceDiffSas: boolean;
  matDiffSas: boolean;
  siparisDisiSas: boolean;
  polMissingSas: boolean;
  rowSapmaSas: boolean;
  sasHintPill: string;
};

function deriveMakLineRowState(line: LineDraft, ctx: MakLineDeriveCtx): MakLineRowDerived {
  const { receiptMode, poForSas, postedViewReadOnly, vatRateOptions } = ctx;
  const mat = line.material_id && line.unit_of_measure_id ? lineMoney(line) : null;
  const invalid =
    Boolean(line.material_id) &&
    Boolean(line.unit_of_measure_id) &&
    ((parseNum(line.quantity) ?? 0) <= 0 || (parseNum(line.unit_price) ?? 0) < 0);
  const vatOpts = buildVatSelectOptions(vatRateOptions, line.vat_rate_percent);
  const vatKeySel = canonicalVatRateKey(line.vat_rate_percent);
  const vatRowTitle =
    vatOpts.find((o) => canonicalVatRateKey(o.rate_percent) === vatKeySel)?.label ?? '';
  const polSas =
    receiptMode === 'sas' && line.purchase_order_line_id?.trim()
      ? lookupPurchaseOrderLine(poForSas, line.purchase_order_line_id.trim())
      : null;
  const epsSas = 1e-6;
  const ordSas = polSas ? Number(polSas.ordered_quantity) : NaN;
  const recSas = polSas ? Number(polSas.received_quantity) : NaN;
  const remSas = Number.isFinite(ordSas) && Number.isFinite(recSas) ? ordSas - recSas : NaN;
  const usrQSas = parseNum(line.quantity);
  const remKiyasSas =
    postedViewReadOnly &&
    polSas &&
    usrQSas != null &&
    Number.isFinite(usrQSas) &&
    Number.isFinite(remSas)
      ? remSas + usrQSas
      : remSas;
  const poUnitRawSas = polSas?.unit_price;
  const poUnitSas =
    poUnitRawSas != null && String(poUnitRawSas).trim() !== '' ? Number(poUnitRawSas) : null;
  const usrUpSas = parseNum(line.unit_price);
  const qtyDiffSas =
    receiptMode === 'sas' &&
    Boolean(polSas) &&
    usrQSas != null &&
    Number.isFinite(usrQSas) &&
    Number.isFinite(remKiyasSas) &&
    usrQSas > 0 &&
    Math.abs(usrQSas - remKiyasSas) > epsSas;
  const priceDiffSas =
    receiptMode === 'sas' &&
    Boolean(polSas) &&
    poUnitSas != null &&
    Number.isFinite(poUnitSas) &&
    usrUpSas != null &&
    Number.isFinite(usrUpSas) &&
    Math.abs(usrUpSas - poUnitSas) > epsSas;
  const matDiffSas =
    receiptMode === 'sas' &&
    polSas != null &&
    (line.material_id !== polSas.material_id ||
      line.unit_of_measure_id !== polSas.unit_of_measure_id);
  const siparisDisiSas =
    receiptMode === 'sas' &&
    Boolean(line.material_id && line.unit_of_measure_id) &&
    !line.purchase_order_line_id?.trim();
  const polMissingSas =
    receiptMode === 'sas' &&
    Boolean(line.material_id && line.unit_of_measure_id) &&
    Boolean(line.purchase_order_line_id?.trim()) &&
    !polSas;
  const rowSapmaSas =
    receiptMode === 'sas' &&
    (qtyDiffSas || priceDiffSas || matDiffSas || siparisDisiSas || polMissingSas);
  const sasHintPill =
    'rounded bg-amber-500/18 px-1.5 py-0.5 text-[9px] font-semibold text-amber-950 ring-1 ring-amber-400/25';

  return {
    mat,
    invalid,
    vatOpts,
    vatKeySel,
    vatRowTitle,
    polSas,
    remKiyasSas,
    poUnitSas,
    qtyDiffSas,
    priceDiffSas,
    matDiffSas,
    siparisDisiSas,
    polMissingSas,
    rowSapmaSas,
    sasHintPill,
  };
}

/** Sipariş satırına bağlı modda mal kabul satırlarının siparişle örtüşmeme özeti. */
type MakSasVersusSiparisSummary = {
  uyumsuz: boolean;
  miktarFarki: number;
  fiyatFarki: number;
  malzemeBirimFarki: number;
  /** Malzeme+birim dolu ama sipariş satırı uuid yok. */
  siparisSatirisiz: number;
  /** Satırda pol id var ama `poOrders` içinde satır bulunamadı. */
  polBulunamadi: number;
};

function makSasVersusSiparisSummary(
  drafts: LineDraft[],
  poOrders: PurchaseOrderHeaderResponse[],
  /** Kesinleşmiş belge: siparişteki `received` bu mak’ı içerir; kıyas tabanı = kalan + satır miktarı. */
  postedViewReadOnly = false,
): MakSasVersusSiparisSummary {
  const eps = 1e-6;
  let miktarFarki = 0;
  let fiyatFarki = 0;
  let malzemeBirimFarki = 0;
  let siparisSatirisiz = 0;
  let polBulunamadi = 0;
  for (const l of drafts) {
    if (!l.material_id || !l.unit_of_measure_id) continue;
    const pid = l.purchase_order_line_id?.trim();
    if (!pid) {
      siparisSatirisiz++;
      continue;
    }
    const pol = lookupPurchaseOrderLine(poOrders, pid);
    if (!pol) {
      polBulunamadi++;
      continue;
    }
    if (l.material_id !== pol.material_id || l.unit_of_measure_id !== pol.unit_of_measure_id) {
      malzemeBirimFarki++;
    }

    const ord = Number(pol.ordered_quantity);
    const recPr = Number(pol.received_quantity);
    const rem = ord - recPr;

    const usrQ = parseNum(l.quantity);
    const remKiyas =
      postedViewReadOnly &&
      usrQ != null &&
      Number.isFinite(usrQ) &&
      Number.isFinite(rem)
        ? rem + usrQ
        : rem;
    const qtyDiff =
      usrQ != null &&
      Number.isFinite(usrQ) &&
      Number.isFinite(remKiyas) &&
      usrQ > 0 &&
      Math.abs(usrQ - remKiyas) > eps;

    const upPoRaw = pol.unit_price;
    const poUnit =
      upPoRaw != null && String(upPoRaw).trim() !== '' ? Number(upPoRaw) : null;
    const usrUp = parseNum(l.unit_price);
    const priceDiff =
      poUnit != null &&
      Number.isFinite(poUnit) &&
      usrUp != null &&
      Number.isFinite(usrUp) &&
      Math.abs(usrUp - poUnit) > eps;

    if (qtyDiff) miktarFarki++;
    if (priceDiff) fiyatFarki++;
  }
  const uyumsuz =
    miktarFarki > 0 ||
    fiyatFarki > 0 ||
    malzemeBirimFarki > 0 ||
    siparisSatirisiz > 0 ||
    polBulunamadi > 0;
  return { uyumsuz, miktarFarki, fiyatFarki, malzemeBirimFarki, siparisSatirisiz, polBulunamadi };
}

/** Teslim miktarı = siparişte kalan; birim fiyat = sipariş satırı (VH). Ön yüz `poForSas` anlığı. */
function malKabulSasMismatchVersusSiparis(
  drafts: LineDraft[],
  poOrders: PurchaseOrderHeaderResponse[],
): boolean {
  return makSasVersusSiparisSummary(drafts, poOrders, false).uyumsuz;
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
  /** SAS: `?pol=` sipariş satırı UUID (veya aynı kayıttan bilinen id) — sipariş başlığına çözülüp seçilir. */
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
  const router = useRouter();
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
    return 'sas';
  });
  const [notesLocal, setNotesLocal] = useState('');

  const backHref = entryContext === 'materials' ? '/dashboard/materials' : PROCUREMENT_HUB_HREF;
  const procShell = entryContext === 'procurement' || useProcurementChrome;

  const urlPolAppliedRef = useRef(false);
  const receiptHydrateIdRef = useRef<string | null>(null);
  const [postedViewReadOnly, setPostedViewReadOnly] = useState(false);

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [vatRateOptions, setVatRateOptions] = useState<TurkeyVatRateOption[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  const [partnerId, setPartnerId] = useState('');
  const [receiptDate, setReceiptDate] = useState(todayIsoDate);
  /** Kayıt tarihi — `created_at`'tan türer; yeni belgede bugün. Daima readonly. */
  const [recordCreatedAt, setRecordCreatedAt] = useState<string>(todayIsoDate);
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const skipSiparisUyumsuzGuardRef = useRef(false);
  const [headerPurchaseOrderId, setHeaderPurchaseOrderId] = useState('');
  const [sasPickerOpen, setSasPickerOpen] = useState(false);
  const [sasDraftIds, setSasDraftIds] = useState<string[]>([]);
  const [sasPickerQuery, setSasPickerQuery] = useState('');
  /** Çoklu SAS birleştirme sonrası rozet gösterimi (tek sipariş seçiminde []). */
  const [bundledSasHeaderIds, setBundledSasHeaderIds] = useState<string[]>([]);
  const [poForSas, setPoForSas] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [loadingPoForSas, setLoadingPoForSas] = useState(false);

  const [formError, setFormError] = useState('');
  const [makDocSuccess, setMakDocSuccess] = useState<{
    documentNo: string;
    extraLines: { label: string; value: string }[];
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);
  const [siparisUyumsuzConfirmOpen, setSiparisUyumsuzConfirmOpen] = useState(false);

  const [multiWh, setMultiWh] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [receiptBranchId, setReceiptBranchId] = useState('');
  const materialsForReceipt = useMemo(
    () => materials.filter(isProcurementMaterialSelectable),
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
    if (postedViewReadOnly) return;
    if (multiWh || warehousesForBranch.length !== 1) return;
    const only = warehousesForBranch[0]!.id;
    setLines((prev) => {
      if (!prev.some((l) => l.material_id && l.unit_of_measure_id && !l.warehouse_id?.trim())) return prev;
      return prev.map((l) =>
        l.material_id && l.unit_of_measure_id && !l.warehouse_id?.trim() ? { ...l, warehouse_id: only } : l,
      );
    });
  }, [multiWh, warehousesForBranch, postedViewReadOnly]);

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

  const draftQtySum = useMemo(() => {
    let s = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id) continue;
      const q = parseNum(line.quantity);
      if (q != null && Number.isFinite(q)) s += q;
    }
    return s;
  }, [lines]);

  const makLineDeriveCtx = useMemo<MakLineDeriveCtx>(
    () => ({ receiptMode, poForSas, postedViewReadOnly, vatRateOptions }),
    [receiptMode, poForSas, postedViewReadOnly, vatRateOptions],
  );

  const validLineCount = useMemo(
    () => lines.filter((l) => l.material_id && l.unit_of_measure_id).length,
    [lines],
  );

  const receiptBranchCode = useMemo(
    () => (receiptBranchId ? branchCatalog.find((b) => b.id === receiptBranchId)?.code ?? '—' : '—'),
    [receiptBranchId, branchCatalog],
  );
  const lineWarehouseCodesSummary = useMemo(() => {
    const ids = [...new Set(lines.map((l) => l.warehouse_id?.trim()).filter(Boolean))] as string[];
    if (!ids.length) return '—';
    return ids
      .map((id) => warehouses.find((w) => w.id === id)?.code ?? id.replace(/-/g, '').slice(0, 8).toUpperCase())
      .join(', ');
  }, [lines, warehouses]);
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

  const sasHeaderOptions = useMemo(() => {
    const out: SasHeaderOption[] = [];
    const stOk = new Set(['open', 'partial']);
    const sel = headerPurchaseOrderId.trim();
    const bundledSet = new Set(bundledSasHeaderIds.map((x) => x.trim()).filter(Boolean));
    for (const h of poForSas) {
      const allowBundled = bundledSet.has(h.id);
      const hStatus = String(h.status ?? '').toLowerCase();
      if (!stOk.has(hStatus) && h.id !== sel && !allowBundled) continue;
      let openLineCount = 0;
      for (const l of h.lines ?? []) {
        const ord = Number(l.ordered_quantity);
        const rec = Number(l.received_quantity);
        const rem = ord - rec;
        if (rem > 1e-9) openLineCount++;
      }
      if (openLineCount === 0 && h.id !== sel && !allowBundled) continue;

      const doc = (h.document_no?.trim() || h.id.slice(0, 8)).toUpperCase();
      const cur = String(h.currency_code ?? 'TRY')
        .trim()
        .toUpperCase();
      out.push({
        headerId: h.id,
        doc,
        partnerId: h.partner_id,
        currencyCode: /^[A-Z]{3}$/.test(cur) ? cur : 'TRY',
        openLineCount,
      });
    }
    out.sort((a, b) => `${a.doc}`.localeCompare(`${b.doc}`, 'tr'));
    return out;
  }, [poForSas, headerPurchaseOrderId, bundledSasHeaderIds]);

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

  const sasIdsForBanner = useMemo(
    () =>
      bundledSasHeaderIds.length
        ? bundledSasHeaderIds
        : headerPurchaseOrderId.trim()
          ? [headerPurchaseOrderId.trim()]
          : [],
    [bundledSasHeaderIds, headerPurchaseOrderId],
  );

  const sasBannerChips = useMemo(() => {
    return sasIdsForBanner.map((id) => {
      const o = sasHeaderOptions.find((x) => x.headerId === id);
      const h = poForSas.find((x) => x.id === id);
      const primary = (o?.doc ?? id.slice(0, 8)).toUpperCase();
      const sup = h?.partner_id ? suppliers.find((p) => p.id === h.partner_id)?.code : '';
      const secondary = o
        ? `Teslime açık ${o.openLineCount} kalem${sup ? ` · ${sup}` : ''}`
        : 'Belge bulunamadı';
      return { id, primary, secondary };
    });
  }, [sasIdsForBanner, sasHeaderOptions, poForSas, suppliers]);

  const makHeaderOk = useMemo(() => {
    if (!partnerId.trim()) return false;
    if (!receiptDate.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(receiptDate.trim())) return false;
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return false;
    if (branchCatalog.length > 0 && !receiptBranchId.trim()) return false;
    if (receiptMode === 'sas') {
      const hid = headerPurchaseOrderId.trim();
      const hasLinkedSasLines = lines.some((l) => l.purchase_order_line_id?.trim());
      if (!hid && !hasLinkedSasLines) return false;
      if (!postedViewReadOnly && hid && !sasHeaderOptions.some((o) => o.headerId === hid)) {
        return false;
      }
    }
    return true;
  }, [
    partnerId,
    receiptDate,
    currency,
    branchCatalog.length,
    receiptBranchId,
    receiptMode,
    headerPurchaseOrderId,
    lines,
    postedViewReadOnly,
    sasHeaderOptions,
  ]);

  const sasPickerAnchorPo = useMemo(
    () => poForSas.find((h) => h.id === sasDraftIds[0]) ?? null,
    [poForSas, sasDraftIds],
  );

  const sasPickerVisibleRows = useMemo(() => {
    const q = sasPickerQuery.trim().toLowerCase();
    const anchor = sasPickerAnchorPo;
    return sasHeaderOptions.filter((o) => {
      const h = poForSas.find((x) => x.id === o.headerId);
      if (!h) return false;
      if (anchor && h.id !== anchor.id) {
        if ((h.partner_id ?? '') !== (anchor.partner_id ?? '')) return false;
        if (
          String(h.currency_code ?? 'TRY').trim().toUpperCase() !==
          String(anchor.currency_code ?? 'TRY').trim().toUpperCase()
        ) {
          return false;
        }
        if ((h.branch_id ?? '') !== (anchor.branch_id ?? '')) return false;
      }
      if (!q) return true;
      const pcode = suppliers.find((p) => p.id === h.partner_id)?.code ?? '';
      const blob = [o.doc, h.document_no ?? '', h.reference_no ?? '', pcode].join(' ').toLowerCase();
      return blob.includes(q);
    });
  }, [sasHeaderOptions, poForSas, sasPickerAnchorPo, sasPickerQuery, suppliers]);

  const sasPickerScopeHint = useMemo(() => {
    if (!sasPickerAnchorPo) {
      return <span>Önce bir sipariş seçin; sonraki seçenekler otomatik uyumlu belgelerle sınırlandırılır.</span>;
    }
    const pcode = suppliers.find((p) => p.id === sasPickerAnchorPo.partner_id)?.code ?? '—';
    const uwh = uniquePoLineWarehouseIds(sasPickerAnchorPo);
    const brCode = sasPickerAnchorPo.branch_id
      ? branchCatalog.find((b) => b.id === sasPickerAnchorPo.branch_id)?.code ?? '—'
      : '—';
    const cur = String(sasPickerAnchorPo.currency_code ?? 'TRY').trim().toUpperCase();
    const normCur = /^[A-Z]{3}$/.test(cur) ? cur : 'TRY';
    const depotHint =
      uwh.length === 0 ? (
        <span className="font-bold text-[var(--pr-ink-3)]">satır deposu tanımsız</span>
      ) : uwh.length === 1 ? (
        <>
          · satır deposu:{' '}
          <span className="font-bold text-[var(--pr-ink-2)]">
            {warehouses.find((w) => w.id === uwh[0])?.code ?? '—'}
          </span>
        </>
      ) : (
        <>
          ·{' '}
          <span className="font-bold text-[var(--pr-ink-2)]">
            {uwh.length} farklı teslimat deposu — her kalem kendi deposuyla MAK’a yazılır
          </span>
        </>
      );
    return (
      <span>
        İlk seçime göre liste aynı tedarikçi, para birimi ve şube ile sınırlandı:{' '}
        <span className="font-bold text-[var(--pr-ink-2)]">
          {pcode} · {normCur} · {brCode}
        </span>{' '}
        {depotHint}
      </span>
    );
  }, [sasPickerAnchorPo, suppliers, warehouses, branchCatalog]);

  const mergeReceiptFromSasHeaderIds = useCallback(
    (ids: string[]): boolean => {
      setFormError('');
      const selected = poForSas.filter((h) => ids.includes(h.id));
      if (!selected.length) {
        return false;
      }
      const first = selected[0];
      const firstCurrency = String(first.currency_code ?? 'TRY').trim().toUpperCase();
      if (selected.some((h) => h.partner_id !== first.partner_id)) {
        setFormError('Tek MAK içinde yalnız aynı tedarikçiye ait SAS belgeleri seçilebilir.');
        return false;
      }
      if (selected.some((h) => String(h.currency_code ?? 'TRY').trim().toUpperCase() !== firstCurrency)) {
        setFormError('Tek MAK içinde yalnız aynı para birimindeki SAS belgeleri seçilebilir.');
        return false;
      }
      const refBranch = first.branch_id ?? null;
      if (!refBranch) {
        setFormError('Seçilen siparişlerde şube tanımlı olmalıdır.');
        return false;
      }
      if (selected.some((h) => (h.branch_id ?? null) !== refBranch)) {
        setFormError('Birleştirilecek siparişler aynı şubeye ait olmalıdır.');
        return false;
      }
      const drafts = selected.flatMap((h) => sasDraftLinesForHeaderPick(h, '', materials));
      setBundledSasHeaderIds(ids);
      setHeaderPurchaseOrderId(selected.length === 1 ? first.id : '');
      setPartnerId(String(first.partner_id ?? ''));
      setCurrency(/^[A-Z]{3}$/.test(firstCurrency) ? firstCurrency : 'TRY');
      setReceiptBranchId(String(refBranch));
      setLines(drafts.length > 0 ? drafts : [emptyLine()]);
      return true;
    },
    [materials, poForSas],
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

  const makBranchMaterialFilterActive = Boolean(receiptBranchId.trim());
  const makLocationMaterialFilterActive = Boolean(
    receiptBranchId.trim() && lines.some((l) => Boolean(l.warehouse_id?.trim())),
  );

  const makMaterialModalSubtitle = useMemo(() => {
    if (!makBranchMaterialFilterActive) {
      return 'Önce şube seçin; depo seçildiğinde liste kart kurallarına göre daralır. Numara, ad veya tür ile listede arayın.';
    }
    if (!makLocationMaterialFilterActive) {
      return 'Şube seçildi. Satırda giriş deposu seçildiğinde liste ek olarak süzülür; numara, ad veya tür ile arayın.';
    }
    return 'Numara, ad veya tür ile arayın. Liste seçili şube ve bu satırın giriş deposuna göre süzülür.';
  }, [makBranchMaterialFilterActive, makLocationMaterialFilterActive]);

  /**
   * Seçili şube + giriş deposuna göre süzülmüş katalog; her satırda o satırdaki mevcut malzeme (SAS satırı vb.) her zaman listede kalır.
   */
  const materialMakOptionsByLineKey = useMemo(() => {
    const selectable = materialsForReceipt;
    const br = receiptBranchId.trim();
    const baseOptsForLine = (line: LineDraft): ProcurementSelectOption[] => {
      const whLine = line.warehouse_id?.trim() ?? '';
      const scoped =
        br && whLine
          ? selectable.filter((m) => materialMatchesProcurementLocation(m, br, whLine))
          : br
            ? selectable.filter((m) => materialMatchesProcurementBranchOnly(m, br))
            : selectable;
      return scoped.map((m) => ({
        value: m.id,
        prefix: m.material_number,
        title: m.name,
        subtitle:
          m.bundle_type === 'STATIC'
            ? `${materialTypeLabel(m.material_type ?? '')} · paket`
            : materialTypeLabel(m.material_type ?? ''),
      }));
    };
    const pushLineMaterialInto = (opts: ProcurementSelectOption[], seen: Set<string>, line: LineDraft) => {
      const mid = line.material_id?.trim();
      if (!mid || seen.has(mid)) return;
      const m = materials.find((x) => x.id === mid);
      if (m && isProcurementMaterialSelectable(m)) {
        seen.add(mid);
        opts.push({
          value: m.id,
          prefix: m.material_number,
          title: m.name,
          subtitle:
            m.bundle_type === 'STATIC'
              ? `${materialTypeLabel(m.material_type ?? '')} · paket`
              : materialTypeLabel(m.material_type ?? ''),
        });
        return;
      }
      seen.add(mid);
      const short = mid.replace(/-/g, '').slice(0, 8).toUpperCase();
      opts.push({
        value: mid,
        prefix: '—',
        title: `Malzeme (${short})`,
        subtitle: 'Katalogda yok veya seçilemez; mevcut satır kaydı',
      });
    };

    const byKey = new Map<string, ProcurementSelectOption[]>();
    for (const line of lines) {
      const opts = [...baseOptsForLine(line)];
      const seen = new Set(opts.map((o) => o.value));
      pushLineMaterialInto(opts, seen, line);
      byKey.set(line.key, opts);
    }
    return byKey;
  }, [materialsForReceipt, materials, lines, receiptBranchId]);

  const applySasHeaderPick = useCallback(
    (orderId: string) => {
      const id = orderId.trim();
      setBundledSasHeaderIds([]);
      setHeaderPurchaseOrderId(id);
      if (!id) {
        setPartnerId('');
        setCurrency('TRY');
        setLines([emptyLine()]);
        return;
      }
      const header = poForSas.find((h) => h.id === id);
      if (!header) {
        setPartnerId('');
        setCurrency('TRY');
        return;
      }
      const drafts = sasDraftLinesForHeaderPick(header, '', materials);
      const cur = String(header.currency_code ?? 'TRY')
        .trim()
        .toUpperCase();
      const partnerFrom = String(header.partner_id ?? '');
      const currencyFrom = /^[A-Z]{3}$/.test(cur) ? cur : 'TRY';
      setPartnerId(partnerFrom);
      setCurrency(currencyFrom);
      setReceiptBranchId(header.branch_id ? String(header.branch_id) : '');
      setLines(drafts.length > 0 ? drafts : [emptyLine()]);
    },
    [poForSas, materials],
  );

  const openSasPicker = useCallback(() => {
    setSasPickerQuery('');
    setSasDraftIds(sasIdsForBanner.length ? [...sasIdsForBanner] : []);
    setSasPickerOpen(true);
  }, [sasIdsForBanner]);

  const toggleSasDraft = useCallback((id: string) => {
    setSasDraftIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const applySasPicker = useCallback(() => {
    if (!sasDraftIds.length) {
      setSasPickerOpen(false);
      return;
    }
    const ok = mergeReceiptFromSasHeaderIds(sasDraftIds);
    if (ok) setSasPickerOpen(false);
  }, [mergeReceiptFromSasHeaderIds, sasDraftIds]);

  const removeSasBannerChip = useCallback(
    (id: string) => {
      const next = sasIdsForBanner.filter((x) => x !== id);
      if (!next.length) {
        applySasHeaderPick('');
        return;
      }
      mergeReceiptFromSasHeaderIds(next);
    },
    [applySasHeaderPick, mergeReceiptFromSasHeaderIds, sasIdsForBanner],
  );

  /** Malzeme katalogu gelince SIP satırına bağlı taslaklarda KDV/ÖTV sıfırsa malzemeden tamamla. */
  useEffect(() => {
    if (receiptMode !== 'sas') return;
    if (!materials.length) return;
    setLines((prev) =>
      prev.map((row) => {
        const pid = row.purchase_order_line_id?.trim();
        if (!pid) return row;
        const pol = lookupPurchaseOrderLine(poForSas, pid);
        if (!pol || row.material_id !== pol.material_id) return row;
        if (!(row.vat_rate_percent === '0' && row.additional_tax_rate_percent === '0')) return row;
        const mat = materials.find((m) => m.id === pol.material_id);
        if (!mat) return row;
        const tax = taxRatesFromMaterial(mat);
        return {
          ...row,
          unit_of_measure_id: pol.unit_of_measure_id || row.unit_of_measure_id,
          ...tax,
        };
      }),
    );
  }, [receiptMode, poForSas, materials]);

  useEffect(() => {
    if (receiptMode !== 'sas' || loadingPoForSas) return;
    const hid = headerPurchaseOrderId.trim();
    if (!hid) return;
    const h = poForSas.find((x) => x.id === hid);
    if (h) {
      setPartnerId(String(h.partner_id ?? ''));
      const cur = String(h.currency_code ?? 'TRY')
        .trim()
        .toUpperCase();
      setCurrency(/^[A-Z]{3}$/.test(cur) ? cur : 'TRY');
    }
    /* Başlık henüz listede yoksa (?pol= / ilk yükleme) seçimi silme — hydrate sonrası tamamlanır. */
  }, [receiptMode, headerPurchaseOrderId, poForSas, loadingPoForSas]);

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
    const asHeader = poForSas.find((h) => h.id === raw);
    const headerFromLine = purchaseOrderContainingLine(poForSas, raw);
    const target = asHeader ?? headerFromLine;
    if (target) {
      applySasHeaderPick(target.id);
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
  }, [
    initialPurchaseOrderLineId,
    initialPurchaseReceiptId,
    receiptMode,
    loadingPoForSas,
    poForSas,
    applySasHeaderPick,
  ]);

  useEffect(() => {
    const raw = initialPurchaseReceiptId?.trim();
    if (!raw) {
      receiptHydrateIdRef.current = null;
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
        if (uniquePol.length) {
          setReceiptMode('sas');
          setHeaderPurchaseOrderId('');
          try {
            const headers: PurchaseOrderHeaderResponse[] = [];
            const seenH = new Set<string>();
            for (const polId of uniquePol) {
              const header = await getPurchaseOrderByLine(polId);
              if (cancelled || raw !== (initialPurchaseReceiptId ?? '').trim()) return;
              if (!seenH.has(header.id)) {
                seenH.add(header.id);
                headers.push(header);
              }
            }
            if (headers.length) {
              setPoForSas((prev) => {
                let next = [...prev];
                for (const h of headers) {
                  if (!next.some((x) => x.id === h.id)) next = [h, ...next];
                }
                return next;
              });
              const ids = headers.map((h) => h.id);
              if (ids.length === 1) {
                setBundledSasHeaderIds([]);
                setHeaderPurchaseOrderId(ids[0]!);
              } else {
                setBundledSasHeaderIds(ids);
                setHeaderPurchaseOrderId('');
              }
            }
          } catch {
            /* satır yok / yetki: mod yine de sas kalır; sipariş başlığı seçimi boş kalabilir */
          }
        } else {
          setReceiptMode('free');
          setHeaderPurchaseOrderId('');
          setBundledSasHeaderIds([]);
        }
        setPartnerId(receipt.partner_id ? String(receipt.partner_id) : '');
        const rd = receipt.receipt_date?.slice(0, 10);
        setReceiptDate(rd && /^\d{4}-\d{2}-\d{2}$/.test(rd) ? rd : todayIsoDate());
        setRecordCreatedAt(
          typeof receipt.created_at === 'string' && receipt.created_at.length >= 10
            ? receipt.created_at.slice(0, 10)
            : todayIsoDate(),
        );
        const cur = String(receipt.currency_code || 'TRY')
          .trim()
          .toUpperCase()
          .slice(0, 3);
        setCurrency(/^[A-Z]{3}$/.test(cur) ? cur : 'TRY');
        setDocumentNo(receipt.document_no?.trim() ?? '');
        setReferenceNo(receipt.reference_no?.trim() ?? '');
        const linesSrc = receipt.lines ?? [];
        const branchFromLine = linesSrc.map((ln) => ln.branch_id?.trim()).find(Boolean);
        if (branchFromLine) {
          setReceiptBranchId(String(branchFromLine));
        }
        const newLines = linesSrc.map((ln) => ({
          key: randomUUID(),
          material_id: String(ln.material_id),
          unit_of_measure_id: String(ln.unit_of_measure_id),
          quantity: formatDecimal(String(ln.quantity), 4),
          unit_price: formatCurrencyLikeInputTr(String(ln.unit_price)),
          vat_rate_percent: String(Number(ln.vat_rate_percent)),
          additional_tax_rate_percent: formatDecimal(String(ln.additional_tax_rate_percent), 2),
          purchase_order_line_id: ln.purchase_order_line_id?.trim() || null,
          warehouse_id: ln.warehouse_id?.trim() ?? '',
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
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialPurchaseReceiptId, loadingRefs]);

  useEffect(() => {
    const raw = initialPurchaseReceiptId?.trim();
    if (!raw || !warehouses.length) return;
    if (receiptBranchId.trim()) return;
    const wid = lines.map((l) => l.warehouse_id?.trim()).find(Boolean);
    if (!wid) return;
    const br = warehouses.find((w) => w.id === wid)?.branch_id;
    if (br) setReceiptBranchId(String(br));
  }, [initialPurchaseReceiptId, warehouses, lines, receiptBranchId]);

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
              const defW = mat.default_warehouse_id?.trim();
              if (defW && warehouses.some((w) => w.id === defW && (!receiptBranchId.trim() || w.branch_id === receiptBranchId))) {
                next.warehouse_id = defW;
              }
            }
          }
        }
        return next;
      }),
    );
  };

  function effectiveLineWarehouseId(line: LineDraft): string {
    const w = line.warehouse_id?.trim();
    if (w) return w;
    if (!multiWh && warehousesForBranch.length === 1) return warehousesForBranch[0]!.id;
    return '';
  }

  function buildPayloadLines() {
    return lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => ({
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        quantity: parseNum(l.quantity) ?? NaN,
        unit_price: parseNum(l.unit_price) ?? NaN,
        vat_rate_percent: parseNum(l.vat_rate_percent) ?? NaN,
        additional_tax_rate_percent: parseNum(l.additional_tax_rate_percent) ?? NaN,
        purchase_order_line_id:
          receiptMode === 'sas' ? (l.purchase_order_line_id?.trim() || null) : null,
        warehouse_id: effectiveLineWarehouseId(l),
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
      return 'Belge tarihi geçerli bir tarih olmalıdır (yıl-ay-gün).';
    }
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      return 'Para birimi üç harfli para kodu ile yazılmalıdır (örneğin TRY).';
    }
    if (branchCatalog.length > 0 && !receiptBranchId.trim()) {
      return 'Şube seçimi zorunludur.';
    }
    const materialLines = lines.filter((l) => l.material_id && l.unit_of_measure_id);
    if (warehouses.length > 0) {
      for (const l of materialLines) {
        if (!effectiveLineWarehouseId(l).trim()) {
          return 'Her kalem için stok giriş deposu seçilmelidir.';
        }
      }
    }
    if (!payloadLines.length) {
      return 'En az bir geçerli kalem (malzeme ve ölçü birimi) girilmelidir.';
    }
    if (receiptMode === 'sas') {
      const hid = headerPurchaseOrderId.trim();
      const hasLinkedSasLines = lines.some((l) => l.purchase_order_line_id?.trim());
      if (!hid && !hasLinkedSasLines) {
        return 'Siparişe bağlı modda satın alma siparişi seçilmelidir.';
      }
      if (
        !postedViewReadOnly &&
        hid &&
        !sasHeaderOptions.some((o) => o.headerId === hid)
      ) {
        return 'Seçilen sipariş listede bulunmamaktadır; lütfen yeniden seçiniz.';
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

  const makStepActive = useMemo(() => {
    if (postedViewReadOnly) return 3;
    if (!makHeaderOk) return 1;
    const payloadLines = buildPayloadLines();
    if (validatePayloadLines(payloadLines)) return 2;
    return 3;
  }, [
    postedViewReadOnly,
    makHeaderOk,
    lines,
    partnerId,
    receiptDate,
    currency,
    receiptBranchId,
    branchCatalog.length,
    receiptMode,
    headerPurchaseOrderId,
    warehouses,
    multiWh,
    warehousesForBranch,
    sasHeaderOptions,
  ]);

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
    if (
      receiptMode === 'sas' &&
      malKabulSasMismatchVersusSiparis(lines, poForSas) &&
      !skipSiparisUyumsuzGuardRef.current
    ) {
      setSiparisUyumsuzConfirmOpen(true);
      return;
    }
    skipSiparisUyumsuzGuardRef.current = false;
    setPostConfirmOpen(true);
  };

  const runCreateAndPost = async () => {
    setPostConfirmOpen(false);
    if (postedViewReadOnly) return;
    if (!canDirectPost) return;
    const payloadLines = buildPayloadLines();
    if (validatePayloadLines(payloadLines)) {
      skipSiparisUyumsuzGuardRef.current = false;
      return;
    }

    setSubmitting(true);
    try {
      const cur = currency.trim().toUpperCase();
      const created = await createAndPostPurchaseReceipt({
        partner_id: partnerId.trim(),
        receipt_date: receiptDate.trim(),
        currency_code: cur,
        document_no: null,
        reference_no: referenceNo.trim() || null,
        lines: payloadLines,
      });
      const mak = (created.document_no && created.document_no.trim()) || '—';
      const saf = (created as { purchase_invoice_document_no?: string | null }).purchase_invoice_document_no?.trim() || '';
      setMakDocSuccess({
        documentNo: mak,
        extraLines: saf ? [{ label: 'Satın alma fatura no (SAF)', value: saf }] : [],
      });
      setLines([emptyLine()]);
      setPartnerId('');
      setDocumentNo('');
      setReferenceNo('');
      setHeaderPurchaseOrderId('');
      setNotesLocal('');
      setReceiptDate(todayIsoDate());
      setRecordCreatedAt(todayIsoDate());
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
      skipSiparisUyumsuzGuardRef.current = false;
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
          setHeaderPurchaseOrderId('');
        } else if (mode === 'sas') {
          setHeaderPurchaseOrderId('');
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

  const makSasVsSiparisSummary = useMemo(() => {
    if (receiptMode !== 'sas') return null;
    return makSasVersusSiparisSummary(lines, poForSas, postedViewReadOnly);
  }, [receiptMode, lines, poForSas, postedViewReadOnly]);

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa şu anda kullanılamıyor.
      </div>
    );
  }

  const fldLbl = procShell ? 'pr-field-label' : fieldLabelClass;
  const inpCls = procShell ? cn(inputClass, 'pr-inp pr-inp-elevate w-full min-w-0 min-h-9') : legacySelectClass;
  const selCls = procShell ? cn(prSelectClass, 'pr-sel w-full') : legacySelectClass;

  const selEmph = cn(
    selCls,
    procShell
      ? 'border-[var(--pr-blue)]/30 bg-[var(--pr-white)] font-semibold text-[var(--pr-ink)]'
      : 'border-primary/25 bg-card font-semibold text-text-heading',
  );
  const tblHeadRow = procShell
    ? 'border-b border-[var(--pr-line)] bg-[var(--pr-paper)] text-left align-middle text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]'
    : 'border-b border-border bg-slate-50/60 text-left align-middle text-[10px] font-bold uppercase tracking-[0.05em] text-text-muted';
  const tblRow = procShell
    ? 'border-b border-[var(--pr-line)] transition-colors hover:bg-[#fafbff]'
    : 'border-b border-slate-100 transition-colors hover:bg-slate-50/80';
  const hintMuted = procShell ? 'mt-1 text-[11px] text-[var(--pr-ink-3)]' : 'mt-1 text-[11px] text-text-muted';
  const tdQtyCls = procShell
    ? cn(inputClass, 'pr-inp h-8 text-right tabular-nums text-[11px]')
    : tdInputClass;
  const tdVatSelCls = procShell
    ? 'w-full min-w-0'
    : 'w-full min-w-0';
  const cellMuted = procShell ? 'text-[var(--pr-ink-3)]' : 'text-text-muted';
  const cellStrong = procShell ? 'text-[var(--pr-ink)]' : 'text-text-heading';
  const cellGross = procShell ? 'text-[var(--pr-blue)]' : 'text-text-heading';
  return (
    <div
      className={cn(
        'flex flex-col',
        procShell ? 'pr-page min-h-0 max-w-full flex-1 pb-28' : 'min-h-screen bg-background',
      )}
    >
      {procShell ? (
        <div className="w-full space-y-4">
          <div className="pr-page-hd pr-entry-header !mb-0">
            <div className="min-w-0 flex-1">
              <div className="pr-page-eyebrow">Satın alma</div>
              <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
                {postedViewReadOnly
                  ? 'Mal kabul belgesi — görüntüleme'
                  : 'Yeni mal kabul belgesi'}
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
                Tedarikçi stok girişi bu ekranda kayıt altına alınır; siparişe bağlı modda stok girişi ilgili satın alma
                siparişindeki açık kalemlerle eşlenir. Yeni form boş; listeden açtığınız kesinleşmiş belgelerde alanlar salt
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
                  {modeToggleBtn('sas', 'Siparişe bağlı')}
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
          <div className="pr-stepper" data-active-step={makStepActive} aria-hidden>
            {(
              [
                {
                  n: 1,
                  label: 'Üst bilgiler',
                  desc:
                    receiptMode === 'sas'
                      ? 'Satın alma siparişi (SAS), şube, tarihler ve para birimi'
                      : 'Tedarikçi cari, şube, tarihler ve para birimi',
                },
                { n: 2, label: 'Mal kabul kalemleri', desc: 'Malzeme, miktar, birim fiyat ve vergi' },
                { n: 3, label: 'Kayıt', desc: 'Kontrol ve kesinleştirme' },
              ] as const
            ).map((s) => (
              <div
                key={s.n}
                className={cn(
                  'pr-step-item',
                  makStepActive === s.n && 'pr-step-item-active',
                  makStepActive > s.n && 'pr-step-item-done',
                )}
              >
                <div className="pr-step-num">{makStepActive > s.n ? '✓' : s.n}</div>
                <div className="min-w-0">
                  <div className="pr-step-label">{s.label}</div>
                  <div className="pr-step-desc">{s.desc}</div>
                </div>
              </div>
            ))}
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
              {modeToggleBtn('sas', 'Siparişe bağlı')}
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
          'mx-auto flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col overflow-x-hidden',
          procShell ? 'px-3 pb-6 pt-1 sm:px-4 lg:px-5' : cn('px-5 pb-6 pt-4', contentMaxClass(entryContext)),
        )}
      >
        <div className={cn(procShell ? 'pr-form-layout pr-mak-form-layout' : 'flex flex-col gap-3.5')}>
          <div className={cn(procShell ? 'flex min-w-0 flex-col gap-5' : 'contents')}>
            {canCreate && (
              <>
                {procShell ? (
                  <>
                    <div className="pr-card pr-mak-belge-card">
                      <div className="pr-card-hd pr-mak-belge-card-hd">
                        <div className="pr-card-title pr-mak-belge-card-title">
                          <span className="pr-card-num">1</span>
                          <div className="min-w-0">
                            <span className="block leading-tight">Belge bilgileri</span>
                            <span className="mt-0.5 block text-[11px] font-medium leading-snug text-[var(--pr-ink-3)]">
                              {receiptMode === 'sas'
                                ? 'Sipariş belgesi; tedarikçi ve para birimi siparişten gelir; şube seçimi zorunlu.'
                                : 'Tedarikçi cari, şube, belge tarihi ve para birimi.'}
                            </span>
                          </div>
                        </div>
                        <span className="pr-card-hint pr-mak-belge-card-hint shrink-0">Genel bilgiler</span>
                      </div>
                      <div className="pr-card-body pr-mak-belge-card-body space-y-5">
                        <div className="grid grid-cols-1 gap-x-4 gap-y-4 lg:grid-cols-6">
                          {receiptMode === 'sas' ? (
                            <div className="pr-talep-field min-w-0 lg:col-span-3">
                              <div className="space-y-2">
                                <ProcurementMultiBelgePickTrigger
                                  chipPlacement="beside"
                                  density="compact"
                                  label={
                                    <span className="flex items-center gap-1 font-semibold leading-tight">
                                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                                      Satın alma siparişleri (çoklu seçim)
                                    </span>
                                  }
                                  pickerDisabled={
                                    loadingRefs || loadingPoForSas || postedViewReadOnly || sasHeaderOptions.length === 0
                                  }
                                  disabledHint={
                                    sasHeaderOptions.length === 0 && !loadingPoForSas
                                      ? 'Teslime açık sipariş bulunmuyor. Sipariş listesini kontrol edin.'
                                      : undefined
                                  }
                                  onOpenPicker={openSasPicker}
                                  badgeLabelShort="Seç"
                                  buttonTitle={
                                    sasBannerChips.length > 0
                                      ? `${sasBannerChips.length} sipariş seçildi`
                                      : 'Çoklu SAS seç'
                                  }
                                  buttonSubtitle="Tek sipariş için listede yalnızca bir SAS işaretleyin. İlk seçim sonrası liste aynı tedarikçi, para birimi, şube ve depo ile süzülür."
                                  chips={sasBannerChips}
                                  onRemoveChip={
                                    postedViewReadOnly ? undefined : removeSasBannerChip
                                  }
                                  removeDisabled={loadingPoForSas}
                                  footerHelp="Modalda arayıp işaretleyin; uyumlu siparişler tek mal kabul taslağında birleştirilir."
                                />
                                {sasHeaderOptions.length === 0 && !loadingPoForSas ? (
                                  <p className="text-xs text-[var(--pr-amber)]">
                                    Uygun açık sipariş bulunmamaktadır. Durumu{' '}
                                    <Link
                                      href={PROCUREMENT_SIPARIS_LISTE_HREF}
                                      className="font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline"
                                    >
                                      sipariş belgeleri
                                    </Link>{' '}
                                    üzerinden kontrol ediniz.
                                  </p>
                                ) : null}
                                <p className="pr-talep-field-help text-[11px] text-[var(--pr-ink-3)]">
                                  Tedarikçi ve para birimi seçilen siparişten aktarılır; tablo kalemleri ilgili sipariş
                                  satırlarıyla eşlenir.
                                </p>
                              </div>
                            </div>
                          ) : null}
                          <div
                            className={cn(
                              'pr-talep-field lg:col-span-3',
                              receiptMode === 'free' && 'order-1',
                            )}
                          >
                            <label className={fldLbl}>
                              <span className="inline-flex items-center gap-1 leading-none">
                                <Truck className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                                Tedarikçi cari
                              </span>
                            </label>
                            <ProcurementSearchableSelect
                              value={partnerId}
                              onChange={setPartnerId}
                              options={supplierProcurementOptions}
                              placeholder={
                                receiptMode === 'sas'
                                  ? 'Önce sipariş seçiniz'
                                  : 'Tedarikçi seçiniz (zorunlu)'
                              }
                              searchPlaceholder="Cari kodu, unvan veya ticari ad…"
                              disabled={loadingRefs || receiptMode === 'sas' || postedViewReadOnly}
                              loading={loadingRefs && suppliers.length === 0}
                              debounceMs={120}
                              searchHelp="Cari kod veya unvan; net kelime kullanın."
                              presentation="modal"
                              modalTitle="Tedarikçi cari seçimi"
                              modalSubtitle="Mal kabul belgesinin tedarikçi cari kartını arayın."
                              aria-label="Tedarikçi cari seçimi"
                              className="w-full min-w-0"
                            />
                            <SupplierVoucherBalancePanel partnerId={partnerId} procShell={procShell} />
                            {receiptMode === 'sas' ? (
                              <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                                Bu modda tedarikçi, seçilen sipariş üzerinden otomatik doldurulur.
                              </p>
                            ) : null}
                          </div>
                          <div
                            className={cn(
                              'pr-talep-field lg:col-span-2',
                              receiptMode === 'free' && 'order-3',
                            )}
                          >
                            <label className={fldLbl}>Belge tarihi</label>
                            <input
                              type="date"
                              className={inpCls}
                              value={receiptDate}
                              onChange={(e) => setReceiptDate(e.target.value)}
                              readOnly={postedViewReadOnly}
                              disabled={postedViewReadOnly}
                            />
                            <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                              Belgenin efektif tarihi.
                            </p>
                          </div>
                          <div
                            className={cn(
                              'pr-talep-field lg:col-span-2',
                              receiptMode === 'free' && 'order-4',
                            )}
                          >
                            <label className={fldLbl}>Kayıt tarihi</label>
                            <input
                              type="date"
                              className={inpCls}
                              value={recordCreatedAt}
                              readOnly
                              disabled
                              aria-readonly
                            />
                            <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                              Otomatik (değiştirilemez).
                            </p>
                          </div>
                          <div
                            className={cn(
                              'pr-talep-field lg:col-span-2',
                              receiptMode === 'free' && 'order-5',
                            )}
                          >
                            <label className={fldLbl}>Para birimi</label>
                            <input
                              className={cn(inpCls, 'uppercase tracking-wider tabular-nums')}
                              value={currency}
                              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                              maxLength={3}
                              placeholder="TRY"
                              disabled={receiptMode === 'sas' || postedViewReadOnly}
                              title={receiptMode === 'sas' ? 'Siparişteki para birimi kullanılır' : undefined}
                              aria-label="Para birimi kodu"
                            />
                            {receiptMode === 'sas' ? (
                              <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                                Para birimi sipariş ile aynıdır.
                              </p>
                            ) : null}
                          </div>
                          <div
                            className={cn(
                              'pr-talep-field',
                              receiptMode === 'sas' ? 'lg:col-span-2' : 'lg:col-span-3',
                              receiptMode === 'free' && 'order-2',
                            )}
                          >
                            <label className={fldLbl}>
                              <span className="inline-flex items-center gap-1 leading-none">
                                <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                                Şube
                              </span>
                            </label>
                            {loadingRefs ? (
                              <p className="text-xs text-[var(--pr-ink-3)]">Şube ve depo tanımları yüklenmektedir…</p>
                            ) : warehouses.length === 0 ? (
                              <p className="text-xs text-[var(--pr-amber)]">Depo tanımları getirilememiştir.</p>
                            ) : (
                              <>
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
                                  searchHelp="Şube kodu veya adı."
                                  presentation="modal"
                                  modalTitle="Şube seçimi"
                                  modalSubtitle="Mal kabul belgesinin muhasebe şubesini arayın."
                                  aria-label="Şube seçimi"
                                  className="w-full min-w-0"
                                />
                                {warehousesForBranch.length === 0 ? (
                                  <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-amber)]">
                                    Seçilen şubeye bağlı depo tanımı bulunmamaktadır.
                                  </p>
                                ) : null}
                                <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                                  Şube seçildiğinde satır bazlı depo listesi süzülür; stok giriş deposu her kalemde seçilir.
                                  Siparişe bağlı satırlarda teslimat deposu otomatik gelir.
                                </p>
                              </>
                            )}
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
                        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
                          <p className="text-[13px] font-bold text-text-heading">Belge bilgileri</p>
                          <Link
                            href="/dashboard/materials/depolar"
                            className="shrink-0 text-[11px] font-semibold text-primary underline-offset-2 hover:underline"
                          >
                            Depo ayarları
                          </Link>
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
                        <div className="grid grid-cols-1 gap-x-4 gap-y-3 lg:grid-cols-6">
                          {receiptMode === 'sas' ? (
                            <div className="space-y-2 lg:col-span-3">
                              <ProcurementMultiBelgePickTrigger
                                chipPlacement="beside"
                                density="compact"
                                label={
                                  <span className="flex items-center gap-1 font-semibold leading-tight">
                                    <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                                    Satın alma siparişleri (çoklu seçim)
                                  </span>
                                }
                                pickerDisabled={
                                  loadingRefs || loadingPoForSas || postedViewReadOnly || sasHeaderOptions.length === 0
                                }
                                disabledHint={
                                  sasHeaderOptions.length === 0 && !loadingPoForSas
                                    ? 'Teslime açık sipariş bulunmuyor. Sipariş listesini kontrol edin.'
                                    : undefined
                                }
                                onOpenPicker={openSasPicker}
                                badgeLabelShort="Seç"
                                buttonTitle={
                                  sasBannerChips.length > 0
                                    ? `${sasBannerChips.length} sipariş seçildi`
                                    : 'Çoklu SAS seç'
                                }
                                buttonSubtitle="Tek sipariş için listede yalnızca bir SAS işaretleyin. İlk seçim sonrası liste aynı tedarikçi, para birimi, şube ve depo ile süzülür."
                                chips={sasBannerChips}
                                onRemoveChip={
                                  postedViewReadOnly ? undefined : removeSasBannerChip
                                }
                                removeDisabled={loadingPoForSas}
                                footerHelp="Modalda arayıp işaretleyin; uyumlu siparişler tek mal kabul taslağında birleştirilir."
                              />
                              {sasHeaderOptions.length === 0 && !loadingPoForSas ? (
                                <p className="text-xs text-amber-800">
                                  Uygun açık sipariş bulunmamaktadır. Durumu{' '}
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
                                Tedarikçi ve para birimi seçilen siparişten aktarılır; tablo kalemleri ilgili sipariş
                                satırlarıyla eşlenir.
                              </p>
                            </div>
                          ) : null}
                          <div
                            className={cn(
                              'lg:col-span-3',
                              receiptMode === 'free' && 'order-1',
                            )}
                          >
                            <label className={fldLbl}>Tedarikçi cari</label>
                            <ProcurementSearchableSelect
                              value={partnerId}
                              onChange={setPartnerId}
                              options={supplierProcurementOptions}
                              placeholder={
                                receiptMode === 'sas'
                                  ? 'Önce sipariş seçiniz'
                                  : 'Tedarikçi seçiniz (zorunlu)'
                              }
                              searchPlaceholder="Cari kodu, unvan veya ticari ad…"
                              disabled={loadingRefs || receiptMode === 'sas'}
                              loading={loadingRefs && suppliers.length === 0}
                              debounceMs={120}
                              searchHelp="Cari kod veya unvan; net kelime kullanın."
                              presentation="modal"
                              modalTitle="Tedarikçi cari seçimi"
                              modalSubtitle="Mal kabul belgesinin tedarikçi cari kartını arayın."
                              aria-label="Tedarikçi cari seçimi"
                              className="w-full min-w-0"
                            />
                            <SupplierVoucherBalancePanel partnerId={partnerId} procShell={procShell} />
                            {receiptMode === 'sas' ? (
                              <p className={hintMuted}>Bu modda tedarikçi, seçilen sipariş üzerinden otomatik doldurulur.</p>
                            ) : null}
                          </div>
                          <div
                            className={cn(
                              'lg:col-span-2',
                              receiptMode === 'free' && 'order-3',
                            )}
                          >
                            <label className={fldLbl}>Belge tarihi</label>
                            <input
                              type="date"
                              className={inpCls}
                              value={receiptDate}
                              onChange={(e) => setReceiptDate(e.target.value)}
                            />
                            <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                              Belgenin efektif tarihi.
                            </p>
                          </div>
                          <div
                            className={cn(
                              'lg:col-span-2',
                              receiptMode === 'free' && 'order-4',
                            )}
                          >
                            <label className={fldLbl}>Kayıt tarihi</label>
                            <input
                              type="date"
                              className={inpCls}
                              value={recordCreatedAt}
                              readOnly
                              disabled
                              aria-readonly
                            />
                            <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                              Otomatik (değiştirilemez).
                            </p>
                          </div>
                          <div
                            className={cn(
                              'lg:col-span-2',
                              receiptMode === 'free' && 'order-5',
                            )}
                          >
                            <label className={fldLbl}>Para birimi</label>
                            <input
                              className={cn(inpCls, 'uppercase tracking-wider tabular-nums')}
                              value={currency}
                              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                              maxLength={3}
                              placeholder="TRY"
                              disabled={receiptMode === 'sas'}
                              aria-label="Para birimi kodu"
                            />
                            {receiptMode === 'sas' ? (
                              <p className={hintMuted}>Para birimi sipariş ile aynıdır.</p>
                            ) : null}
                          </div>
                          <div
                            className={cn(
                              receiptMode === 'sas' ? 'lg:col-span-2' : 'lg:col-span-3',
                              receiptMode === 'free' && 'order-2',
                            )}
                          >
                            <label className={fldLbl}>Şube</label>
                            {loadingRefs ? (
                              <p className="text-xs text-text-muted">Şube ve depolar yükleniyor…</p>
                            ) : warehouses.length === 0 ? (
                              <p className="text-xs text-amber-800">Depo listesi alınamadı.</p>
                            ) : (
                              <>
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
                                  searchHelp="Şube kodu veya adı."
                                  presentation="modal"
                                  modalTitle="Şube seçimi"
                                  modalSubtitle="Mal kabul belgesinin muhasebe şubesini arayın."
                                  aria-label="Şube seçimi"
                                  className="w-full min-w-0"
                                />
                                {warehousesForBranch.length === 0 ? (
                                  <p className="mt-1 text-xs text-amber-800">Bu şubede tanımlı depo yok.</p>
                                ) : null}
                                <p className={hintMuted}>
                                  Şube seçildiğinde satır bazlı depo listesi süzülür; siparişe bağlı kalemlerde teslimat
                                  deposu otomatik gelir.
                                </p>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </Card>
                  </>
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
                        <div className="pr-card-title flex flex-wrap items-center gap-x-2 gap-y-1.5">
                          <span className="inline-flex shrink-0 items-center gap-1.5">
                            <span className="pr-card-num">2</span>
                            Mal kabul kalemleri
                          </span>
                          {lines.length > 0 ? (
                            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900">
                              {lines.length} kalem · tablo içinde kaydır
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                          İade kalemleriyle aynı tablo düzeni: malzeme ve giriş deposu, miktar ile vergisiz net birim fiyat;
                          net, KDV/ÖTV ve satır brüt toplamı hizalı sütunlarda.
                        </p>
                      </div>
                      {!postedViewReadOnly ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className="pr-btn pr-btn-outline pr-btn-sm gap-1"
                            onClick={addLine}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Kalem ekle
                          </button>
                        </div>
                      ) : null}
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
                      {!postedViewReadOnly ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={addLine}>
                            <Plus className="h-4 w-4" />
                            Satır ekle
                          </Button>
                        </div>
                      ) : null}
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
                        Siparişe bağlı mod: Üstten bir sipariş belgesi seçildiğinde, o siparişte teslimatta açık kalan{' '}
                        <strong className="font-bold">tüm kalemler</strong> otomatik doldurulur; tabloda her satırın kendi
                        sipariş satırına karşılığı vardır. Tedarikçi ve para birimi siparişe göre sabitlenir.
                      </p>
                      {headerPurchaseOrderId.trim() ? (
                        <p className="mt-1.5 text-[0.8rem] font-medium leading-snug sm:text-xs">
                          Sipariş değerleri sadece ön doldurur. Miktar (açık kalan içinde) ve vergisiz net birim fiyatı
                          farklı girilebilir; stok hareketi ve MAP bu satırda girilen net fiyatı kullanır.
                        </p>
                      ) : null}
                    </div>
                  )}
                  {receiptMode === 'sas' &&
                  headerPurchaseOrderId.trim() &&
                  makSasVsSiparisSummary?.uyumsuz ? (
                    <div
                      className={cn(
                        'border-b px-4 py-3',
                        procShell
                          ? 'border-amber-200/90 bg-amber-50/90'
                          : 'border-amber-200/90 bg-amber-50/90',
                      )}
                      role="status"
                    >
                      <div className="flex gap-2 text-[12px] leading-snug text-amber-950">
                        <AlertTriangle
                          className={cn(
                            'mt-0.5 h-4 w-4 shrink-0',
                            procShell ? 'text-[var(--pr-amber)]' : 'text-amber-600',
                          )}
                          aria-hidden
                        />
                        <div>
                          <p className={cn('font-semibold', procShell ? 'text-[var(--pr-ink)]' : 'text-text-heading')}>
                            Siparişe göre farklar
                          </p>
                          <p className={cn('mt-1', procShell ? 'text-[var(--pr-ink-2)]' : 'text-text-body')}>
                            Mal kabul satırları, seçilen siparişteki teslime açık miktar, vergi hariç birim fiyat veya
                            malzeme–ölçü birimi eşlemesi bakımından tam örtüşmüyor:
                            {makSasVsSiparisSummary.siparisSatirisiz ? (
                              <span className="ml-1">
                                {makSasVsSiparisSummary.siparisSatirisiz} satır sipariş satırına bağlı değil
                                {makSasVsSiparisSummary.miktarFarki ||
                                makSasVsSiparisSummary.fiyatFarki ||
                                makSasVsSiparisSummary.malzemeBirimFarki ||
                                makSasVsSiparisSummary.polBulunamadi
                                  ? ';'
                                  : '.'}
                              </span>
                            ) : null}
                            {makSasVsSiparisSummary.polBulunamadi ? (
                              <span className="ml-1">
                                {makSasVsSiparisSummary.polBulunamadi} satırda sipariş satırı eşlemesi bulunamadı;
                              </span>
                            ) : null}
                            {makSasVsSiparisSummary.miktarFarki ? (
                              <span className="ml-1">
                                {makSasVsSiparisSummary.miktarFarki} satırda teslime açık miktardan farklı miktar;
                              </span>
                            ) : null}
                            {makSasVsSiparisSummary.fiyatFarki ? (
                              <span className="ml-1">
                                {makSasVsSiparisSummary.fiyatFarki} satırda sipariş birim fiyatından farklı vergi hariç fiyat;
                              </span>
                            ) : null}
                            {makSasVsSiparisSummary.malzemeBirimFarki ? (
                              <span className="ml-1">
                                {makSasVsSiparisSummary.malzemeBirimFarki} satırda malzeme veya ölçü birimi uyuşmazlığı.
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : receiptMode === 'sas' &&
                    headerPurchaseOrderId.trim() &&
                    makSasVsSiparisSummary &&
                    !makSasVsSiparisSummary.uyumsuz &&
                    lines.some((l) => l.material_id && l.unit_of_measure_id) ? (
                    <div
                      className={cn(
                        'border-b px-4 py-2.5 text-[12px]',
                        procShell
                          ? 'border-[var(--pr-line)] bg-[var(--pr-paper)] text-[var(--pr-ink-2)]'
                          : 'border-border bg-slate-50/80 text-text-body',
                      )}
                    >
                      Mal kabul satırları, yüklenen sipariş ile teslime açık miktar ve vergi hariç birim fiyat açısından
                      uyumlu görünüyor.
                    </div>
                  ) : null}
                  {procShell ? (
                    <div className="border-b border-[var(--pr-line)] bg-[var(--pr-white)]">
                      <div className="pr-iade-tbl-wrap pr-mak-tbl-wrap overflow-auto px-2 py-3 sm:px-3">
                        {lines.length > 8 ? (
                          <div className="sticky top-0 z-[4] mb-2 rounded-xl border border-sky-200 bg-sky-50/95 px-3 py-2 text-[12px] font-semibold text-sky-950 shadow-sm">
                            Bu alanda {lines.length} mal kabul kalemi var. Kalemleri görmek için tablo içinde kaydırın;
                            sayfa sabit kalır.
                          </div>
                        ) : null}
                        <table className="pr-iade-tbl pr-mak-kalem-tbl">
                          <colgroup>
                            <col className="pr-iade-c-no" />
                            <col className="pr-iade-c-mat" />
                            <col className="pr-mak-c-wh" />
                            <col className="pr-iade-c-uom" />
                            <col className="pr-iade-c-qty" />
                            <col className="pr-iade-c-money" />
                            <col className="pr-iade-c-money" />
                            <col className="pr-iade-c-rate" />
                            <col className="pr-iade-c-rate" />
                            <col className="pr-iade-c-total" />
                            <col className="pr-mak-c-act" />
                          </colgroup>
                          <thead>
                            <tr className={tblHeadRow}>
                              <th className="text-center">#</th>
                              <th className="text-left">Malzeme</th>
                              <th className="text-left">Giriş deposu</th>
                              <th className="text-center" title="Ölçü birimi">
                                Birim
                              </th>
                              <th className="pr-iade-th-grp text-right">Miktar</th>
                              <th className="text-right">B. fiyat</th>
                              <th className="text-right">Net</th>
                              <th className="text-right">KDV %</th>
                              <th className="text-right">ÖTV %</th>
                              <th className="pr-iade-th-total text-right">Satır toplam</th>
                              <th className="text-center">
                                <span className="sr-only">Satır işlemleri</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {lines.length === 0 ? (
                              <tr>
                                <td colSpan={11} className="px-4 py-8 text-center text-xs text-[var(--pr-ink-3)]">
                                  Henüz kalem satırı eklenmemiştir.
                                </td>
                              </tr>
                            ) : (
                              lines.flatMap((line, idx) => {
                                const {
                                  mat,
                                  invalid,
                                  vatOpts,
                                  vatKeySel,
                                  vatRowTitle,
                                  polSas,
                                  remKiyasSas,
                                  poUnitSas,
                                  qtyDiffSas,
                                  priceDiffSas,
                                  matDiffSas,
                                  siparisDisiSas,
                                  polMissingSas,
                                  rowSapmaSas,
                                  sasHintPill,
                                } = deriveMakLineRowState(line, makLineDeriveCtx);

                                const makTblQtyCls = cn(
                                  inputClass,
                                  'pr-inp pr-iade-input h-8 min-h-0 w-full min-w-0 max-w-full text-right tabular-nums text-[12px] font-semibold',
                                );

                                const mainRow = (
                                  <tr
                                    key={line.key}
                                    className={cn(
                                      tblRow,
                                      invalid && 'pr-iade-row-over',
                                      rowSapmaSas && !invalid && '[&>td]:bg-amber-50/45',
                                    )}
                                  >
                                    <td className="text-center text-[12px] font-semibold text-[var(--pr-ink-3)] tabular-nums">
                                      {idx + 1}
                                    </td>
                                    <td className="align-middle pr-mak-td-clip min-w-0">
                                      <ProcurementSearchableSelect
                                        key={`mak-mat-${receiptBranchId}-${line.warehouse_id}-${line.key}`}
                                        value={line.material_id}
                                        onChange={(v) => updateLine(line.key, { material_id: v })}
                                        options={materialMakOptionsByLineKey.get(line.key) ?? []}
                                        placeholder="Malzeme seçiniz"
                                        searchPlaceholder="Malzeme numarası, adı veya türü…"
                                        disabled={
                                          loadingRefs ||
                                          postedViewReadOnly ||
                                          (receiptMode === 'sas' && Boolean(line.purchase_order_line_id?.trim()))
                                        }
                                        allowEmpty
                                        emptyLabel="Malzeme atanmadı"
                                        debounceMs={120}
                                        presentation="modal"
                                        modalTitle="Mal kabul satırı malzeme"
                                        modalSubtitle={makMaterialModalSubtitle}
                                        triggerAppearance="picker"
                                        aria-label={`Satır ${idx + 1} malzeme`}
                                        className="w-full min-w-0 max-w-full"
                                        compact
                                      />
                                    </td>
                                    <td className="align-middle pr-mak-td-clip min-w-0">
                                      {warehousesForBranch.length === 0 ? (
                                        <span
                                          className={cn(
                                            tdSelectClass,
                                            cellMuted,
                                            'inline-flex h-9 w-full items-center px-2 text-[12px]',
                                          )}
                                        >
                                          —
                                        </span>
                                      ) : (
                                        <ProcurementSearchableSelect
                                          value={line.warehouse_id}
                                          onChange={(v) => updateLine(line.key, { warehouse_id: v })}
                                          options={warehouseProcurementOptions}
                                          placeholder={multiWh ? 'Depo seçin' : 'Varsayılan'}
                                          searchPlaceholder="Depo kodu veya adı…"
                                          disabled={
                                            loadingRefs ||
                                            postedViewReadOnly ||
                                            (!multiWh && warehousesForBranch.length === 1) ||
                                            (receiptMode === 'sas' && Boolean(line.purchase_order_line_id?.trim()))
                                          }
                                          debounceMs={120}
                                          presentation="modal"
                                          modalTitle="Satır giriş deposu"
                                          modalSubtitle="Bu kalem için stok giriş deposunu seçin."
                                          triggerAppearance="picker"
                                          aria-label={`Satır ${idx + 1} giriş deposu`}
                                          className="w-full min-w-0"
                                          compact
                                        />
                                      )}
                                    </td>
                                    <td className="text-center text-[12px] font-semibold tabular-nums text-[var(--pr-ink-2)]">
                                      {line.material_id && line.unit_of_measure_id
                                        ? unitById.get(line.unit_of_measure_id)?.code ?? '—'
                                        : '—'}
                                    </td>
                                    <td className="pr-iade-td-grp text-right">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        className={makTblQtyCls}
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
                                    <td className="align-middle min-w-0">
                                      <div className="min-w-0 w-full max-w-full">
                                        <LineUnitPriceField
                                          value={line.unit_price}
                                          onChange={(v) => updateLine(line.key, { unit_price: v })}
                                          disabled={loadingRefs || postedViewReadOnly}
                                          currency={currency}
                                          procurementVisual
                                          dense
                                        />
                                      </div>
                                    </td>
                                    <td className="text-right text-[12px] tabular-nums font-semibold text-[var(--pr-ink)]">
                                      {mat ? fmtMoney(mat.net) : '—'}
                                    </td>
                                    <td className="align-middle text-right">
                                      <ProcurementSearchableSelect
                                        value={vatKeySel}
                                        onChange={(v) => updateLine(line.key, { vat_rate_percent: v })}
                                        options={vatOpts.map((o) => {
                                          const k = canonicalVatRateKey(o.rate_percent);
                                          return {
                                            value: k,
                                            title: vatOptionListDisplayText(o),
                                            subtitle: o.label,
                                          };
                                        })}
                                        placeholder="KDV %"
                                        searchPlaceholder="Oran veya açıklama ara…"
                                        disabled={loadingRefs || postedViewReadOnly}
                                        debounceMs={0}
                                        triggerTitle={vatRowTitle || undefined}
                                        presentation="modal"
                                        modalTitle="KDV oranı"
                                        modalSubtitle="Satır için geçerli KDV yüzdesi"
                                        triggerAppearance="picker"
                                        aria-label={`Satır ${idx + 1} KDV oranı`}
                                        className={cn(tdVatSelCls, 'ml-auto w-full min-w-0 max-w-full')}
                                        compact
                                        listMaxHeight="min(20rem, 52vh)"
                                      />
                                    </td>
                                    <td className="text-right">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        className={makTblQtyCls}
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
                                    <td className="pr-iade-td-total text-right text-[13px] tabular-nums font-semibold text-[var(--pr-blue)]">
                                      {mat ? fmtMoney(mat.gross) : '—'}
                                    </td>
                                    <td className="text-center align-middle px-1">
                                      <button
                                        type="button"
                                        title="Kalemi kaldır"
                                        className={cn(
                                          'inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:opacity-40',
                                          'text-[var(--pr-ink-3)] hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)]',
                                        )}
                                        onClick={() => removeLine(line.key)}
                                        disabled={lines.length <= 1 || postedViewReadOnly}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );

                                if (!rowSapmaSas) return [mainRow];

                                const sasRow = (
                                  <tr key={`${line.key}-sas`} className={cn(tblRow, '[&>td]:bg-amber-50/55')}>
                                    <td colSpan={11} className="border-b border-amber-100 px-3 py-2 text-[10px] leading-snug text-amber-950 sm:text-[11px]">
                                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                        {polMissingSas ? (
                                          <span className={sasHintPill}>Sipariş satırı eşlemesi bulunamadı</span>
                                        ) : null}
                                        {siparisDisiSas ? (
                                          <span className={sasHintPill}>Sipariş satırına bağlı değil</span>
                                        ) : null}
                                        {polSas && !polMissingSas ? (
                                          <span
                                            className="tabular-nums text-[var(--pr-ink-2)]"
                                            title={
                                              postedViewReadOnly
                                                ? 'Kesinleşmiş belgede siparişteki güncel kalan, bu satırın miktarını zaten içerir. Sapma metni, kayıt öncesi teslime açık (güncel kalan + bu satır) ile karşılaştırır.'
                                                : 'Teslime açık = sipariş miktarı − teslim alınan toplam (bu kayıt öncesi).'
                                            }
                                          >
                                            SAS {polSas.line_no}: teslime açık{' '}
                                            {Number.isFinite(remKiyasSas)
                                              ? remKiyasSas.toLocaleString('tr-TR', { maximumFractionDigits: 4 })
                                              : '—'}{' '}
                                            · VH birim fiyat{' '}
                                            {poUnitSas != null && Number.isFinite(poUnitSas)
                                              ? `${poUnitSas.toLocaleString('tr-TR', {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 4,
                                                })} ${currency}`
                                              : '—'}
                                          </span>
                                        ) : null}
                                        {qtyDiffSas ? (
                                          <span className={sasHintPill}>
                                            Teslim miktarı siparişteki açık miktardan farklı
                                          </span>
                                        ) : null}
                                        {priceDiffSas ? (
                                          <span className={sasHintPill}>Birim fiyat sipariş satırından farklı</span>
                                        ) : null}
                                        {matDiffSas ? (
                                          <span className={sasHintPill}>
                                            Malzeme veya ölçü birimi sipariş satırından farklı
                                          </span>
                                        ) : null}
                                      </div>
                                    </td>
                                  </tr>
                                );

                                return [mainRow, sasRow];
                              })
                            )}
                          </tbody>
                          {lines.length ? (
                            <tfoot>
                              <tr className="pr-iade-foot">
                                <td
                                  colSpan={4}
                                  className="text-right uppercase tracking-wider text-[10px] font-bold text-[var(--pr-ink-3)]"
                                >
                                  Toplam (mal kabul)
                                </td>
                                <td className="pr-iade-td-grp text-right text-[12px] tabular-nums font-bold text-[var(--pr-ink)]">
                                  {draftQtySum.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}
                                </td>
                                <td />
                                <td className="text-right text-[12px] tabular-nums font-semibold text-[var(--pr-ink)]">
                                  {fmtMoney(draftTotals.net)}
                                </td>
                                <td colSpan={2} className="text-right text-[10px] tabular-nums text-[var(--pr-ink-3)]">
                                  <div>KDV {fmtMoney(draftTotals.vat)}</div>
                                  <div>ÖTV {fmtMoney(draftTotals.extra)}</div>
                                </td>
                                <td className="pr-iade-td-total text-right text-[15px] tabular-nums font-extrabold text-[var(--pr-blue)]">
                                  {fmtMoney(draftTotals.gross)}
                                </td>
                                <td />
                              </tr>
                            </tfoot>
                          ) : null}
                        </table>
                      </div>
                    </div>
                  ) : (
                  <>
                  {lines.length >= 2 ? (
                    <div
                      className={cn(
                        'border-b px-4 py-2.5 text-[12px] leading-snug',
                        procShell
                          ? 'border-sky-200 bg-gradient-to-r from-sky-50 to-white text-sky-950'
                          : 'border-sky-200 bg-sky-50 text-sky-950',
                      )}
                      role="status"
                    >
                      <p className={cn('font-semibold', procShell ? 'text-[var(--pr-ink)]' : 'text-text-heading')}>
                        Bu belgede {lines.length} kalem bulunuyor.
                      </p>
                      {lines.length > 3 ? (
                        <p className="mt-0.5 text-[11px] font-medium opacity-90">
                          Kalem listesi aşağıdaki kutunun içinde dikey kaydırılır; sayfa yüksekliği sabit kalır.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <div
                    className={cn(
                      'flex min-h-0 flex-col overflow-hidden',
                      procShell
                        ? lines.length > 3
                          ? 'max-h-[min(52vh,26rem)] sm:max-h-[min(56vh,28rem)]'
                          : 'max-h-[min(82vh,46rem)] sm:max-h-[min(85vh,50rem)]'
                        : lines.length > 3
                          ? 'max-h-[min(48vh,24rem)] sm:max-h-[min(52vh,26rem)]'
                          : 'max-h-[min(72vh,38rem)] sm:max-h-[min(78vh,42rem)]',
                    )}
                  >
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-1 sm:px-4 [scrollbar-gutter:stable]">
                      <div className="space-y-2">
                        {lines.length === 0 ? (
                          <div
                            className={cn(
                              'rounded-2xl border border-dashed px-6 py-14 text-center text-sm',
                              procShell
                                ? 'border-[var(--pr-line)] bg-[var(--pr-paper)]/40 text-[var(--pr-ink-2)]'
                                : 'border-border bg-muted/20 text-text-muted',
                            )}
                          >
                            Henüz kalem satırı eklenmemiştir.
                          </div>
                        ) : (
                          lines.map((line, idx) => {
                            const {
                              mat,
                              invalid,
                              vatOpts,
                              vatKeySel,
                              vatRowTitle,
                              polSas,
                              remKiyasSas,
                              poUnitSas,
                              qtyDiffSas,
                              priceDiffSas,
                              matDiffSas,
                              siparisDisiSas,
                              polMissingSas,
                              rowSapmaSas,
                              sasHintPill,
                            } = deriveMakLineRowState(line, makLineDeriveCtx);

                            const makFldLbl = cn(fldLbl, 'mb-0.5 block');

                            return (
                              <div
                                key={line.key}
                                className={cn(
                                  'rounded-lg border px-2 py-2 shadow-sm transition-colors sm:px-2.5',
                                  procShell
                                    ? 'border-[var(--pr-line)]/80 bg-[var(--pr-white)] hover:border-[var(--pr-line)]'
                                    : 'border-border bg-card hover:border-border/90',
                                  invalid &&
                                    (procShell
                                      ? 'border-rose-300 ring-1 ring-rose-100'
                                      : 'border-red-200 ring-1 ring-red-50'),
                                  rowSapmaSas &&
                                    !invalid &&
                                    (procShell
                                      ? 'border-amber-200 ring-1 ring-amber-200/60'
                                      : 'border-amber-200 ring-amber-100'),
                                )}
                              >
                                <div className="flex gap-2 sm:gap-2.5">
                                  <div
                                    className={cn(
                                      'flex shrink-0 flex-col items-center gap-1 border-r pr-2 sm:pr-2.5',
                                      procShell ? 'border-[var(--pr-line)]/55' : 'border-border/70',
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        'flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-bold tabular-nums',
                                        procShell
                                          ? 'bg-[var(--pr-purple-bg)] text-[var(--pr-purple)] ring-1 ring-[var(--pr-purple)]/20'
                                          : 'bg-primary-soft text-primary ring-1 ring-primary/15',
                                      )}
                                      title={`Satır ${idx + 1}`}
                                      aria-hidden
                                    >
                                      {idx + 1}
                                    </span>
                                    <button
                                      type="button"
                                      title="Kalemi kaldır"
                                      className={cn(
                                        'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-40',
                                        procShell
                                          ? 'text-[var(--pr-ink-3)] hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)]'
                                          : 'text-text-muted hover:bg-error/10 hover:text-error',
                                      )}
                                      onClick={() => removeLine(line.key)}
                                      disabled={lines.length <= 1 || postedViewReadOnly}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  <div className="min-w-0 flex-1 space-y-2">
                                    <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                                      <div className="min-w-0">
                                        <label className={makFldLbl}>Malzeme</label>
                                        <ProcurementSearchableSelect
                                          key={`mak-mat-${receiptBranchId}-${line.warehouse_id}-${line.key}`}
                                          value={line.material_id}
                                          onChange={(v) => updateLine(line.key, { material_id: v })}
                                          options={materialMakOptionsByLineKey.get(line.key) ?? []}
                                          placeholder="Malzeme seçiniz"
                                          searchPlaceholder="Malzeme numarası, adı veya türü…"
                                          disabled={
                                            loadingRefs ||
                                            postedViewReadOnly ||
                                            (receiptMode === 'sas' && Boolean(line.purchase_order_line_id?.trim()))
                                          }
                                          allowEmpty
                                          emptyLabel="Malzeme atanmadı"
                                          debounceMs={120}
                                          presentation="modal"
                                          modalTitle="Mal kabul satırı malzeme"
                                          modalSubtitle={makMaterialModalSubtitle}
                                          triggerAppearance="picker"
                                          aria-label={`Satır ${idx + 1} malzeme`}
                                          className="w-full min-w-0"
                                          compact
                                        />
                                      </div>
                                      <div className="min-w-0">
                                        <label className={makFldLbl}>Giriş deposu</label>
                                        {warehousesForBranch.length === 0 ? (
                                          <span
                                            className={cn(
                                              tdSelectClass,
                                              cellMuted,
                                              'inline-flex h-8 w-full items-center px-2',
                                            )}
                                          >
                                            —
                                          </span>
                                        ) : (
                                          <ProcurementSearchableSelect
                                            value={line.warehouse_id}
                                            onChange={(v) => updateLine(line.key, { warehouse_id: v })}
                                            options={warehouseProcurementOptions}
                                            placeholder={multiWh ? 'Depo seçin' : 'Varsayılan'}
                                            searchPlaceholder="Depo kodu veya adı…"
                                            disabled={
                                              loadingRefs ||
                                              postedViewReadOnly ||
                                              (!multiWh && warehousesForBranch.length === 1) ||
                                              (receiptMode === 'sas' && Boolean(line.purchase_order_line_id?.trim()))
                                            }
                                            debounceMs={120}
                                            presentation="modal"
                                            modalTitle="Satır giriş deposu"
                                            modalSubtitle="Bu kalem için stok giriş deposunu seçin."
                                            triggerAppearance="picker"
                                            aria-label={`Satır ${idx + 1} giriş deposu`}
                                            className="w-full min-w-0"
                                            compact
                                          />
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
                                      <div className="w-[3.5rem] shrink-0">
                                        <label className={makFldLbl}>Birim</label>
                                        <span
                                          className={cn(
                                            tdSelectClass,
                                            'flex h-8 w-full items-center justify-center border-transparent px-1 text-[11px] font-semibold tabular-nums sm:justify-start sm:px-2',
                                            procShell
                                              ? 'bg-[var(--pr-paper)] text-[var(--pr-ink)]'
                                              : 'bg-muted/45 text-text-heading',
                                            !line.material_id && cellMuted,
                                          )}
                                          title="Malzeme kartındaki temel ölçü birimi"
                                        >
                                          {line.material_id && line.unit_of_measure_id
                                            ? unitById.get(line.unit_of_measure_id)?.code ?? '—'
                                            : '—'}
                                        </span>
                                      </div>
                                      <div className="w-[5.25rem] shrink-0">
                                        <label className={makFldLbl}>Miktar</label>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          className={cn(tdQtyCls, 'w-full')}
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
                                      </div>
                                      <div className="min-w-[7.5rem] flex-1 basis-[8rem]">
                                        <label className={makFldLbl}>B.fiyat (net)</label>
                                        <LineUnitPriceField
                                          value={line.unit_price}
                                          onChange={(v) => updateLine(line.key, { unit_price: v })}
                                          disabled={loadingRefs || postedViewReadOnly}
                                          currency={currency}
                                          procurementVisual={procShell}
                                          dense
                                        />
                                      </div>
                                      <div className="w-[5.75rem] shrink-0">
                                        <label className={makFldLbl}>KDV</label>
                                        <ProcurementSearchableSelect
                                          value={vatKeySel}
                                          onChange={(v) => updateLine(line.key, { vat_rate_percent: v })}
                                          options={vatOpts.map((o) => {
                                            const k = canonicalVatRateKey(o.rate_percent);
                                            return {
                                              value: k,
                                              title: procShell ? vatOptionListDisplayText(o) : o.label,
                                              subtitle: procShell ? o.label : undefined,
                                            };
                                          })}
                                          placeholder="KDV %"
                                          searchPlaceholder="Oran veya açıklama ara…"
                                          disabled={loadingRefs || postedViewReadOnly}
                                          debounceMs={0}
                                          triggerTitle={vatRowTitle || undefined}
                                          presentation="modal"
                                          modalTitle="KDV oranı"
                                          modalSubtitle="Satır için geçerli KDV yüzdesi"
                                          triggerAppearance="picker"
                                          aria-label={`Satır ${idx + 1} KDV oranı`}
                                          className={cn(tdVatSelCls, 'w-full min-w-0')}
                                          compact
                                          listMaxHeight="min(20rem, 52vh)"
                                        />
                                      </div>
                                      <div className="w-[3.75rem] shrink-0">
                                        <label className={makFldLbl}>ÖTV %</label>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          className={cn(tdQtyCls, 'w-full')}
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
                                      </div>
                                    </div>

                                    <div
                                      className={cn(
                                        'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-dotted pt-1.5',
                                        procShell ? 'border-[var(--pr-line)]/55' : 'border-border',
                                      )}
                                    >
                                      <div
                                        className={cn(
                                          'flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[10px] tabular-nums sm:text-[11px]',
                                          procShell ? 'text-[var(--pr-ink-2)]' : 'text-text-body',
                                        )}
                                      >
                                        {mat ? (
                                          <>
                                            <span title="Miktar × net birim fiyat">
                                              <span className={cn('font-semibold uppercase tracking-wide', cellMuted)}>
                                                Net{' '}
                                              </span>
                                              <span className={cn('font-semibold', cellStrong)}>
                                                {fmtMoney(mat.net)} {currency}
                                              </span>
                                            </span>
                                            <span className={cn('hidden sm:inline', cellMuted)} aria-hidden>
                                              ·
                                            </span>
                                            <span title="Satır KDV tutarı">
                                              <span className={cn('font-semibold uppercase tracking-wide', cellMuted)}>
                                                KDV {lineTaxPercentLabel(line.vat_rate_percent)}{' '}
                                              </span>
                                              <span className={cn('font-semibold', cellStrong)}>
                                                {fmtMoney(mat.vat)} {currency}
                                              </span>
                                            </span>
                                            <span className={cn('hidden sm:inline', cellMuted)} aria-hidden>
                                              ·
                                            </span>
                                            <span title="Satır ÖTV tutarı">
                                              <span className={cn('font-semibold uppercase tracking-wide', cellMuted)}>
                                                ÖTV {lineTaxPercentLabel(line.additional_tax_rate_percent)}{' '}
                                              </span>
                                              <span className={cn('font-semibold', cellStrong)}>
                                                {fmtMoney(mat.extra)} {currency}
                                              </span>
                                            </span>
                                          </>
                                        ) : (
                                          <span className={cn('text-[10px]', cellMuted)}>
                                            Özet: malzeme ve birim seçildiğinde hesaplanır.
                                          </span>
                                        )}
                                      </div>
                                      {mat ? (
                                        <div className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                                          <span className={cn('text-[10px] font-bold uppercase tracking-wide', cellMuted)}>
                                            Brüt
                                          </span>
                                          <span className={cn('text-sm font-bold sm:text-base', cellGross)}>
                                            {fmtMoney(mat.gross)} {currency}
                                          </span>
                                        </div>
                                      ) : null}
                                    </div>

                                    {rowSapmaSas ? (
                                      <div
                                        className={cn(
                                          'rounded-md px-2 py-1.5 text-[10px] leading-snug sm:text-[11px]',
                                          procShell
                                            ? 'bg-amber-50/85 ring-1 ring-amber-200/55'
                                            : 'bg-amber-50/90 ring-1 ring-amber-200/60',
                                        )}
                                      >
                                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                          {polMissingSas ? (
                                            <span className={sasHintPill}>Sipariş satırı eşlemesi bulunamadı</span>
                                          ) : null}
                                          {siparisDisiSas ? (
                                            <span className={sasHintPill}>Sipariş satırına bağlı değil</span>
                                          ) : null}
                                          {polSas && !polMissingSas ? (
                                            <span
                                              className={cn(
                                                'tabular-nums',
                                                procShell ? 'text-[var(--pr-ink-2)]' : 'text-text-body',
                                              )}
                                              title={
                                                postedViewReadOnly
                                                  ? 'Kesinleşmiş belgede siparişteki güncel kalan, bu satırın miktarını zaten içerir. Sapma metni, kayıt öncesi teslime açık (güncel kalan + bu satır) ile karşılaştırır.'
                                                  : 'Teslime açık = sipariş miktarı − teslim alınan toplam (bu kayıt öncesi).'
                                              }
                                            >
                                              SAS {polSas.line_no}: teslime açık{' '}
                                              {Number.isFinite(remKiyasSas)
                                                ? remKiyasSas.toLocaleString('tr-TR', { maximumFractionDigits: 4 })
                                                : '—'}{' '}
                                              · VH birim fiyat{' '}
                                              {poUnitSas != null && Number.isFinite(poUnitSas)
                                                ? `${poUnitSas.toLocaleString('tr-TR', {
                                                    minimumFractionDigits: 2,
                                                    maximumFractionDigits: 4,
                                                  })} ${currency}`
                                                : '—'}
                                            </span>
                                          ) : null}
                                          {qtyDiffSas ? (
                                            <span className={sasHintPill}>
                                              Teslim miktarı siparişteki açık miktardan farklı
                                            </span>
                                          ) : null}
                                          {priceDiffSas ? (
                                            <span className={sasHintPill}>Birim fiyat sipariş satırından farklı</span>
                                          ) : null}
                                          {matDiffSas ? (
                                            <span className={sasHintPill}>
                                              Malzeme veya ölçü birimi sipariş satırından farklı
                                            </span>
                                          ) : null}
                                        </div>
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  </>
                  )}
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
                    Varsayılan mod siparişe bağlıdır; sipariş dışı giriş için üstte siparişsiz giriş seçiniz.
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
            <aside className="pr-side-panel pr-mak-side-panel w-full min-w-0" aria-label="Mal kabul özeti">
              <ProcurementBelgeFiscalBlock belgeValue={documentNo} isUnassigned={!documentNo.trim()} />
              <div className="pr-mak-summary-card">
                <div className="pr-mak-summary-card-hd">
                  <div className="pr-mak-summary-card-hd-icon" aria-hidden>
                    <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                  </div>
                  <p className="pr-mak-summary-card-hd-title">Mal kabul özeti</p>
                </div>
                <div className="pr-mak-summary-card-body">
                  <div className="pr-summary-total-val pr-mono">
                    {(currency.trim().toUpperCase() || 'TRY') === 'TRY'
                      ? `₺${fmtMoney(draftTotals.net)}`
                      : `${fmtMoney(draftTotals.net)} ${currency.trim().toUpperCase().slice(0, 3) || 'TRY'}`}
                  </div>
                  <div className="pr-summary-label">
                    Net tutar (KDV hariç; miktar ve birim fiyat üzerinden)
                  </div>
                  <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[11.5px] leading-snug">
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0 text-[var(--pr-ink-3)]">Şube</span>
                      <span className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)] break-words">
                        {receiptBranchCode}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0 text-[var(--pr-ink-3)]">Depo</span>
                      <span className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)] break-words">
                        {lineWarehouseCodesSummary}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0 text-[var(--pr-ink-3)]">Tedarikçi</span>
                      <span className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)] break-words">
                        {receiptPartnerCode}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0 text-[var(--pr-ink-3)]">Giriş türü</span>
                      <span className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)]">
                        {receiptMode === 'sas' ? 'Siparişe bağlı' : 'Siparişsiz giriş'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--pr-ink-3)]">Geçerli kalem sayısı</span>
                      <span className="font-semibold tabular-nums">{validLineCount}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                      <span className="font-semibold text-[var(--pr-ink-3)]">
                        {postedViewReadOnly ? 'Kesinleşmiş' : submitting ? 'İşlemde' : 'Yeni'}
                      </span>
                    </div>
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

      <ProcurementErrorDialog
        open={Boolean(formError)}
        message={formError}
        onClose={() => setFormError('')}
      />
      <ProcurementConfirmDialog
        open={siparisUyumsuzConfirmOpen}
        onCancel={() => setSiparisUyumsuzConfirmOpen(false)}
        onConfirm={() => {
          skipSiparisUyumsuzGuardRef.current = true;
          setSiparisUyumsuzConfirmOpen(false);
          requestDirectPost();
        }}
        tone="warning"
        badge="Sipariş ile uyumsuzluk"
        title="Sipariş ile mal kabul uyumsuz"
        cancelLabel="Vazgeç"
        confirmLabel="Devam et"
        message="Sipariş ile mal kabul kalemleri uyuşmamaktadır. Devam etmek istiyor musunuz?"
      />
      <ProcurementConfirmDialog
        open={postConfirmOpen}
        onCancel={() => {
          if (submitting) return;
          setPostConfirmOpen(false);
        }}
        onConfirm={() => void runCreateAndPost()}
        confirmLoading={submitting}
        closeOnBackdrop={!submitting}
        tone="warning"
        badge="Mal kabul"
        title="Stok girişini onaylama"
        message={
          'Mal kabul belgesi kesinleşecek; stok giriş hareketi oluşturulacak ve ortalama maliyet güncellenecektir.\n\n' +
          'İşlem geri alınamaz. Devam etmek istiyor musunuz?'
        }
        cancelLabel="Vazgeç"
        confirmLabel="Stok girişini kaydet"
      />

      <ProcurementMultiBelgePickModalShell
        open={sasPickerOpen}
        onClose={() => setSasPickerOpen(false)}
        eyebrow="Çoklu seçim"
        title="Mal kabul için SAS belgelerini seç"
        description="Satırları işaretleyin. Aynı tedarikçi, para birimi, şube ve teslimat deposundaki siparişler tek mal kabul taslağında birleştirilir."
        searchPlaceholder="SAS no, referans veya cari kodu ara…"
        searchValue={sasPickerQuery}
        onSearchChange={setSasPickerQuery}
        draftCount={sasDraftIds.length}
        onClearDraft={() => setSasDraftIds([])}
        scopeHint={sasPickerScopeHint}
        footerHint={
          sasDraftIds.length > 0
            ? `${sasDraftIds.length} sipariş tek MAK için birleştirilecek.`
            : 'En az bir SAS seçerek devam edin.'
        }
        applyLabel="Seçimi uygula"
        onApply={applySasPicker}
        applyDisabled={sasDraftIds.length === 0}
      >
        {sasPickerVisibleRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-3)]">
            Arama sonucu veya uygun sipariş bulunamadı.
          </div>
        ) : (
          <div className="grid gap-2">
            {sasPickerVisibleRows.map((o) => {
              const h = poForSas.find((x) => x.id === o.headerId);
              const selected = sasDraftIds.includes(o.headerId);
              const pcode = h ? suppliers.find((p) => p.id === h.partner_id)?.code ?? '—' : '—';
              const curRaw = h ? String(h.currency_code ?? 'TRY').trim().toUpperCase() : 'TRY';
              const cur = /^[A-Z]{3}$/.test(curRaw) ? curRaw : 'TRY';
              const dateStr =
                h?.order_date && String(h.order_date).length >= 10
                  ? String(h.order_date).slice(0, 10)
                  : '—';
              return (
                <ProcurementMultiPickToggleRow
                  key={o.headerId}
                  selected={selected}
                  onToggle={() => toggleSasDraft(o.headerId)}
                  primaryLeft={<span className="pr-mono font-bold text-[var(--pr-ink)]">{o.doc}</span>}
                  badges={
                    <>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {o.openLineCount} açık
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {cur}
                      </span>
                    </>
                  }
                  tertiary={`${pcode} · ${dateStr}`}
                />
              );
            })}
          </div>
        )}
      </ProcurementMultiBelgePickModalShell>

      <ProcurementDocumentSuccessDialog
        open={!!makDocSuccess}
        onClose={() => {
          setMakDocSuccess(null);
          if (procShell) {
            router.replace(PROCUREMENT_MAK_LISTE_HREF);
          }
        }}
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
