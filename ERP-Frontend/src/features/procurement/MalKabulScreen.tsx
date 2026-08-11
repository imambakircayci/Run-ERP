'use client';

import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ClipboardList,
  FileText,
  ListChecks,
  Loader2,
  PenLine,
  Plus,
  Link2,
  Send,
  Trash2,
  Truck,
  X,
} from 'lucide-react';

import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  createAndPostPurchaseReceipt,
  deletePurchaseReceipt,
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
  isServiceMaterial,
  materialMatchesProcurementBranchOnly,
  materialMatchesProcurementCurrency,
  materialMatchesProcurementLocation,
  onLoneZeroDigitKeyDown,
  parseNum,
  procurementLineLocationError,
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

const tdInputClass =
  'h-8 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-right text-sm text-text-heading tabular-nums outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/10';

/* ============================================================
   prm- görsel dili — sipariş ekranıyla birebir aynı yardımcı stiller
   ve bileşenler (paylaşımlı dosyaya çıkarılmadı; sipariş ekranı
   dokunulmadan kalsın diye burada çoğaltıldı).
============================================================ */

const prmInput: CSSProperties = {
  height: 38,
  padding: '0 12px',
  border: '1px solid var(--pm-border)',
  borderRadius: 10,
  fontSize: 13,
  color: 'var(--pm-ink)',
  background: '#f8fafc',
  outline: 'none',
  width: '100%',
  fontFamily: 'inherit',
  boxShadow: 'inset 0 1px 1px rgba(15,23,42,0.03)',
};

const prmCellInput: CSSProperties = {
  ...prmInput,
  height: 32,
  fontSize: 12.5,
  padding: '0 8px',
};

function PrmField({
  label,
  hint,
  required,
  gridColumn,
  children,
}: {
  label: ReactNode;
  hint?: string;
  required?: boolean;
  gridColumn?: string;
  children: ReactNode;
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn, minWidth: 0 }}>
      <span style={{ fontSize: 11.5, color: 'var(--pm-ink-2)', fontWeight: 600, letterSpacing: '.02em' }}>
        {label} {required ? <span style={{ color: 'var(--pm-error)' }}>*</span> : null}
      </span>
      {children}
      {hint ? <span style={{ fontSize: 11, color: 'var(--pm-ink-3)' }}>{hint}</span> : null}
    </label>
  );
}

function PrmFormCard({
  title,
  subtitle,
  icon,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="prm-surface" style={{ borderRadius: 'var(--pm-radius-lg)', padding: 0, overflow: 'hidden' }}>
      <div
        style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--pm-border-soft)',
          background: 'rgba(248,251,255,0.5)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            background: 'var(--pm-primary-soft)',
            color: 'var(--pm-primary)',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--pm-ink)' }}>{title}</div>
          {subtitle ? (
            <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 2 }}>{subtitle}</div>
          ) : null}
        </div>
        {right}
      </div>
      <div style={{ padding: 18 }}>{children}</div>
    </div>
  );
}

function PrmSidePanelCard({
  title,
  icon,
  children,
  style,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      className="prm-surface"
      style={{ borderRadius: 'var(--pm-radius-lg)', padding: '14px 16px', ...style }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            background: 'var(--pm-primary-soft)',
            color: 'var(--pm-primary)',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          {icon}
        </span>
        <span
          style={{
            fontSize: 11,
            color: 'var(--pm-ink-3)',
            textTransform: 'uppercase',
            letterSpacing: '.08em',
            fontWeight: 600,
          }}
        >
          {title}
        </span>
      </div>
      {children}
    </div>
  );
}

function PrmRowKV({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
      <span style={{ color: 'var(--pm-ink-3)', fontSize: 12, flexShrink: 0 }}>{label}</span>
      <span
        style={{
          fontWeight: 600,
          fontSize: 12.5,
          color: 'var(--pm-ink)',
          textAlign: 'right',
          minWidth: 0,
          fontVariantNumeric: mono ? 'tabular-nums' : undefined,
          wordBreak: 'break-word',
        }}
      >
        {value}
      </span>
    </div>
  );
}

function PrmCheckItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: 999,
          background: ok ? 'var(--pm-success-soft)' : 'var(--pm-neutral-soft)',
          color: ok ? 'var(--pm-success)' : 'var(--pm-ink-4)',
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        {ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : <X className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      <span style={{ color: ok ? 'var(--pm-ink)' : 'var(--pm-ink-3)' }}>{label}</span>
    </div>
  );
}

type PrmBtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'bannerPrimary' | 'bannerSecondary';

function prmBtnStyle(variant: PrmBtnVariant, size: 'sm' | 'md' | 'lg'): CSSProperties {
  const sz =
    size === 'sm'
      ? { height: 30, padding: '0 10px', fontSize: 12, borderRadius: 8 }
      : size === 'lg'
        ? { height: 44, padding: '0 18px', fontSize: 14, borderRadius: 12 }
        : { height: 38, padding: '0 14px', fontSize: 13, borderRadius: 10 };
  const variantStyle: CSSProperties =
    variant === 'primary'
      ? {
          background: 'linear-gradient(90deg, var(--pm-primary), var(--pm-primary-hover))',
          color: '#fff',
          border: '1px solid transparent',
          boxShadow: '0 16px 35px rgba(0,102,204,0.26)',
        }
      : variant === 'secondary'
        ? { background: '#fff', color: 'var(--pm-ink)', border: '1px solid var(--pm-border)' }
        : variant === 'ghost'
          ? { background: 'transparent', color: 'var(--pm-ink-2)', border: '1px solid transparent' }
          : variant === 'danger'
            ? { background: 'var(--pm-error)', color: '#fff', border: '1px solid var(--pm-error)' }
            : variant === 'bannerPrimary'
              ? { background: '#fff', color: 'var(--pm-primary-strong)', border: '1px solid #fff' }
              : {
                  background: 'rgba(255,255,255,0.14)',
                  color: '#fff',
                  border: '1px solid rgba(255,255,255,0.20)',
                };
  return {
    ...sz,
    ...variantStyle,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    fontFamily: 'inherit',
    transition: 'opacity .15s ease',
  };
}

/* ============================================================ */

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

/**
 * Mal kabul satırı için vergi oranları.
 * Siparişsiz (order-less) satırlarda vergi göstergesi sıfır gelir — kullanıcı satırda
 * elle değiştirebilir. Siparişe bağlı satırlarda malzeme kartından doldurulur.
 */
function taxRatesForReceiptLine(
  mat: MaterialResponse | undefined,
  orderless: boolean,
): Pick<LineDraft, 'vat_rate_percent' | 'additional_tax_rate_percent'> {
  if (orderless) return { vat_rate_percent: '0', additional_tax_rate_percent: '0' };
  return taxRatesFromMaterial(mat);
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
  /** Sipariş fazlası teslim: toplam teslim (kalan + bu mak) sipariş miktarını aşan satır sayısı. */
  siparisFazlasi: number;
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
  let siparisFazlasi = 0;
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

    // Sipariş fazlası teslim: yeni belgede toplam teslim (kalan + girilen) sipariş miktarını aşar;
    // kesinleşmiş görünümde `received` zaten bu mak'ı içerdiğinden doğrudan ord ile kıyaslanır.
    if (usrQ != null && Number.isFinite(usrQ) && usrQ > 0 && Number.isFinite(ord)) {
      const totalReceived = postedViewReadOnly ? recPr : recPr + usrQ;
      if (Number.isFinite(totalReceived) && totalReceived - ord > eps) {
        siparisFazlasi++;
      }
    }

    if (qtyDiff) miktarFarki++;
    if (priceDiff) fiyatFarki++;
  }
  const uyumsuz =
    miktarFarki > 0 ||
    fiyatFarki > 0 ||
    malzemeBirimFarki > 0 ||
    siparisSatirisiz > 0 ||
    polBulunamadi > 0;
  return { uyumsuz, miktarFarki, fiyatFarki, malzemeBirimFarki, siparisSatirisiz, polBulunamadi, siparisFazlasi };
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
  /** Görüntülenen post-edilmiş mal kabul silinebilir mi? (tedarikçi faturası yoksa) */
  const [canDeleteSavedReceipt, setCanDeleteSavedReceipt] = useState(false);
  const [deletingReceipt, setDeletingReceipt] = useState(false);
  const [deleteReceiptConfirmOpen, setDeleteReceiptConfirmOpen] = useState(false);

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

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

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

  /** Vergi sütunlarının görünürlüğü: SAS modunda her zaman; serbest modda yalnız görüntülenen
   * eski kayıtta sıfır-olmayan vergi varsa göster (yeni serbest MAK'lar vergi tutmaz). */
  const showTaxColumns = useMemo(() => {
    if (receiptMode !== 'free') return true;
    if (!postedViewReadOnly) return false;
    return lines.some((l) => {
      const v = Number(l.vat_rate_percent);
      const e = Number(l.additional_tax_rate_percent);
      return (Number.isFinite(v) && v > 0) || (Number.isFinite(e) && e > 0);
    });
  }, [receiptMode, postedViewReadOnly, lines]);

  /** SAS uyumsuzluk özeti — onay diyaloğu metnini zenginleştirmek için (özellikle sipariş fazlası teslim). */
  const sasMismatch = useMemo(
    () =>
      receiptMode === 'sas'
        ? makSasVersusSiparisSummary(lines, poForSas, postedViewReadOnly)
        : null,
    [receiptMode, lines, poForSas, postedViewReadOnly],
  );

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
      return <span>Bir SAS seçtikten sonra liste uyumlu belgelerle süzülür.</span>;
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
        <span className="font-bold text-[var(--pr-ink-2)]">satır deposu tanımsız</span>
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
            {uwh.length} teslimat deposu (satır bazlı)
          </span>
        </>
      );
    return (
      <span>
        Süzüm · tedarikçi · para birimi · şube:{' '}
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

  /* Satır giriş deposu — malzeme kartında varsayılan depo tanımlıysa yalnız o depo;
     aksi halde şubenin tüm depoları. */
  const lineWarehouseOptsByKey = useMemo(() => {
    const m = new Map<
      string,
      { value: string; prefix: string; title: string; subtitle: string | undefined }[]
    >();
    for (const line of lines) {
      const mat = line.material_id ? materials.find((x) => x.id === line.material_id) : undefined;
      const defWh = mat?.default_warehouse_id?.trim() || '';
      let scoped = warehousesForBranch;
      if (defWh) {
        const only = warehousesForBranch.filter((w) => w.id === defWh);
        if (only.length) scoped = only;
      }
      m.set(
        line.key,
        scoped.map((w) => ({
          value: w.id,
          prefix: w.code,
          title: w.name,
          subtitle: w.is_default ? 'Varsayılan depo' : undefined,
        })),
      );
    }
    return m;
  }, [lines, warehousesForBranch, materials]);

  const makBranchMaterialFilterActive = Boolean(receiptBranchId.trim());
  const makLocationMaterialFilterActive = Boolean(
    receiptBranchId.trim() && lines.some((l) => Boolean(l.warehouse_id?.trim())),
  );

  const makMaterialModalSubtitle = useMemo(() => {
    if (!makBranchMaterialFilterActive) {
      return 'Malzeme kodu, tanım veya sınıf ile arama. Liste şube ve satır deposu seçimine göre daralır.';
    }
    if (!makLocationMaterialFilterActive) {
      return 'Satır deposu seçildiğinde liste buna göre süzülür; kod veya tanımla arayın.';
    }
    return 'Kod veya tanım; liste şube ve bu satır giriş deposuna göre süzülür.';
  }, [makBranchMaterialFilterActive, makLocationMaterialFilterActive]);

  /**
   * Seçili şube + giriş deposuna göre süzülmüş katalog; her satırda o satırdaki mevcut malzeme (SAS satırı vb.) her zaman listede kalır.
   */
  const materialMakOptionsByLineKey = useMemo(() => {
    const selectable = materialsForReceipt.filter((m) =>
      materialMatchesProcurementCurrency(m, currency),
    );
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
  }, [materialsForReceipt, materials, lines, receiptBranchId, currency]);

  /** Satır bazlı malzeme–şube/depo uyumsuzlukları — anlık hata için. */
  const lineLocationErrorByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const line of lines) {
      const err = procurementLineLocationError(
        line.material_id,
        line.material_id ? materialById.get(line.material_id) : undefined,
        receiptBranchId,
        line.warehouse_id,
        currency,
      );
      if (err) m.set(line.key, err);
    }
    return m;
  }, [lines, materialById, receiptBranchId, currency]);

  const hasLocationError = lineLocationErrorByKey.size > 0;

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
      const tax = taxRatesForReceiptLine(mat, !first.purchase_order_line_id?.trim());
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
      setCanDeleteSavedReceipt(false);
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
        const hasInvoice = Boolean((receipt.supplier_purchase_invoice_no ?? '').trim());
        setCanDeleteSavedReceipt(st === 'posted' && !hasInvoice);
        receiptHydrateIdRef.current = raw;
        setFormError('');
        setMakDocSuccess(null);
      } catch (err) {
        if (!cancelled) {
          setFormError(getAxiosErrorMessage(err as AxiosError));
          setCanDeleteSavedReceipt(false);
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
            next.unit_price = '0';
          } else {
            const mat = materials.find((m) => m.id === patch.material_id);
            if (mat) {
              const inheritPurchaseFromCard =
                receiptMode === 'free' ||
                (receiptMode === 'sas' && !l.purchase_order_line_id?.trim());
              if (inheritPurchaseFromCard) {
                const pu = mat.purchase_unit_of_measure_id?.trim();
                next.unit_of_measure_id = pu || mat.base_unit_of_measure_id;
                const n = parseNum(mat.purchase_price);
                next.unit_price =
                  n != null && Number.isFinite(n) && n >= 0
                    ? formatCurrencyLikeInputTr(String(n))
                    : formatCurrencyLikeInputTr('0');
              } else {
                next.unit_of_measure_id = mat.base_unit_of_measure_id;
              }
              Object.assign(next, taxRatesForReceiptLine(mat, inheritPurchaseFromCard));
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
      .map((l) => {
        const service = isServiceMaterial(materialById.get(l.material_id));
        return {
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          quantity: parseNum(l.quantity) ?? NaN,
          unit_price: parseNum(l.unit_price) ?? NaN,
          vat_rate_percent: parseNum(l.vat_rate_percent) ?? NaN,
          additional_tax_rate_percent: parseNum(l.additional_tax_rate_percent) ?? NaN,
          purchase_order_line_id:
            receiptMode === 'sas' ? (l.purchase_order_line_id?.trim() || null) : null,
          warehouse_id: service ? null : effectiveLineWarehouseId(l),
        };
      });
  }

  function validatePayloadLines(
    payloadLines: ReturnType<typeof buildPayloadLines>,
  ): string | null {
    if (receiptMode === 'sas' && !partnerId.trim()) {
      return 'Siparişe bağlı mal kabulde tedarikçi cari seçimi zorunludur.';
    }
    if (!receiptDate.trim()) {
      return 'Mal kabul tarihi zorunludur.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(receiptDate.trim())) {
      return 'Mal kabul tarihi geçerli bir tarih olmalıdır (Yıl-Ay-Gün).';
    }
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      return 'Para birimi üç harfli para kodu ile yazılmalıdır (örneğin TRY).';
    }
    if (branchCatalog.length > 0 && !receiptBranchId.trim()) {
      return 'Şube seçimi zorunludur.';
    }
    if (hasLocationError) {
      return 'Bazı satırlarda malzeme, seçili şube/depo ile uyumlu değil. Kırmızı işaretli satırları düzeltin.';
    }
    const materialLines = lines.filter((l) => l.material_id && l.unit_of_measure_id);
    if (warehouses.length > 0) {
      for (const l of materialLines) {
        const service = isServiceMaterial(materialById.get(l.material_id));
        if (!service && !effectiveLineWarehouseId(l).trim()) {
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

  const executeDeleteReceipt = useCallback(async () => {
    const id = (initialPurchaseReceiptId ?? '').trim();
    if (!id) return;
    setDeletingReceipt(true);
    setFormError('');
    try {
      await deletePurchaseReceipt(id);
      setDeleteReceiptConfirmOpen(false);
      router.replace(PROCUREMENT_MAK_LISTE_HREF);
    } catch (e) {
      setDeleteReceiptConfirmOpen(false);
      setFormError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setDeletingReceipt(false);
    }
  }, [initialPurchaseReceiptId, router]);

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
        partner_id: partnerId.trim() || null,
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
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
      skipSiparisUyumsuzGuardRef.current = false;
    }
  };

  const modeToggleBtn = (mode: ReceiptMode, label: string) => {
    const active = receiptMode === mode;
    return (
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
        style={{
          height: 30,
          padding: '0 12px',
          fontSize: 12,
          fontWeight: 600,
          borderRadius: 8,
          border: '1px solid transparent',
          cursor: postedViewReadOnly ? 'not-allowed' : 'pointer',
          fontFamily: 'inherit',
          background: active ? '#fff' : 'transparent',
          color: active ? 'var(--pm-primary)' : 'var(--pm-ink-3)',
          boxShadow: active ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
          opacity: postedViewReadOnly ? 0.6 : 1,
          transition: 'background .15s ease',
        }}
      >
        {label}
      </button>
    );
  };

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

  const displayCurrency = (currency.trim().toUpperCase() || 'TRY').slice(0, 3);
  const lineWarehousesOk =
    warehouses.length === 0 ||
    lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .every((l) => {
        const service = isServiceMaterial(materialById.get(l.material_id));
        return service || Boolean(effectiveLineWarehouseId(l).trim());
      });
  const allQtyPositive = lines
    .filter((l) => l.material_id && l.unit_of_measure_id)
    .every((l) => {
      const q = parseNum(l.quantity);
      return q != null && Number.isFinite(q) && q > 0;
    });
  const allPriceOk = lines
    .filter((l) => l.material_id && l.unit_of_measure_id)
    .every((l) => {
      const p = parseNum(l.unit_price);
      return p != null && Number.isFinite(p) && p >= 0;
    });
  const validationChecks = {
    hasSupplier: Boolean(partnerId.trim()),
    hasBranch: branchCatalog.length === 0 || Boolean(receiptBranchId.trim()),
    hasReceiptDate:
      Boolean(receiptDate.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(receiptDate.trim()),
    currencyOk: /^[A-Z]{3}$/.test(currency.trim().toUpperCase()),
    hasSasSelected:
      receiptMode !== 'sas' ||
      Boolean(headerPurchaseOrderId.trim()) ||
      lines.some((l) => l.purchase_order_line_id?.trim()),
    lineWarehousesOk,
    hasLines: validLineCount > 0,
    qtyOk: validLineCount > 0 && allQtyPositive,
    priceOk: validLineCount > 0 && allPriceOk,
  };

  const bannerTitle = postedViewReadOnly
    ? 'Mal kabul belgesi — görüntüleme'
    : 'Yeni mal kabul belgesi';
  const bannerDesc = postedViewReadOnly
    ? 'Bu mal kabul belgesi salt okunur olarak görüntülenmektedir. Kesinleşmiş stok giriş kaydının alanları değiştirilemez.'
    : 'Tedarikçiden gelen malzemeleri stok girişi olarak kaydedin. Siparişe bağlı modda belge satırları açık satınalma siparişi kalemleriyle otomatik eşlenir.';

  const primaryDisabled = submitting || loadingRefs || !canDirectPost || hasLocationError;

  const renderActions = (placement: 'banner' | 'panel'): ReactNode[] => {
    const onBanner = placement === 'banner';
    const nodes: ReactNode[] = [];
    if (postedViewReadOnly) {
      nodes.push(
        <Link
          key="yeni"
          href={PROCUREMENT_MAK_YENI_HREF}
          prefetch={false}
          style={prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md')}
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Yeni mal kabul belgesi
        </Link>,
      );
      if (canDeleteSavedReceipt) {
        nodes.push(
          <button
            key="sil"
            type="button"
            style={{ ...prmBtnStyle(onBanner ? 'bannerSecondary' : 'danger', 'md'), opacity: deletingReceipt ? 0.55 : 1 }}
            onClick={() => setDeleteReceiptConfirmOpen(true)}
            disabled={deletingReceipt}
          >
            {deletingReceipt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Mal kabulü sil
          </button>,
        );
      }
    } else {
      nodes.push(
        <button
          key="kaydet"
          type="button"
          style={{
            ...prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md'),
            opacity: primaryDisabled ? 0.55 : 1,
          }}
          onClick={requestDirectPost}
          disabled={primaryDisabled}
        >
          {submitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" strokeWidth={2} />
          )}
          Stok girişini kaydet
        </button>,
      );
    }
    return nodes;
  };


  return (
    <div className="prm-root" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 12 }}>
      {/* Üst gezinme */}
      <div>
        <Link href={backHref} style={prmBtnStyle('ghost', 'sm')}>
          <ArrowLeft className="h-3.5 w-3.5" />
          {entryContext === 'materials' ? 'Malzeme yönetimine dön' : 'Satınalmaya dön'}
        </Link>
      </div>

      {/* Banner */}
      <div className="prm-banner" style={{ borderRadius: 'var(--pm-radius-xl)', padding: '22px 28px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 24,
            position: 'relative',
            zIndex: 1,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, minWidth: 240 }}>
            <div
              style={{
                fontSize: 11,
                color: 'rgba(255,255,255,0.72)',
                textTransform: 'uppercase',
                letterSpacing: '.15em',
                marginBottom: 8,
                fontWeight: 600,
              }}
            >
              Satınalma · Mal Kabul
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: '-.3px',
                color: '#fff',
                lineHeight: 1.15,
              }}
            >
              {bannerTitle}
            </h1>
            <p
              style={{
                marginTop: 8,
                marginBottom: 0,
                color: 'rgba(255,255,255,0.84)',
                fontSize: 13.5,
                maxWidth: 680,
                lineHeight: 1.55,
              }}
            >
              {bannerDesc}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>{renderActions('banner')}</div>
        </div>
      </div>

      {postedViewReadOnly ? (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid var(--pm-border-soft)',
            background: 'rgba(248,251,255,0.7)',
            fontSize: 12.5,
            color: 'var(--pm-ink-2)',
          }}
        >
          <strong style={{ color: 'var(--pm-ink)' }}>Kesinleştirilmiş</strong> kayıt; alanlar salt okunur.{' '}
          <Link
            href={PROCUREMENT_MAK_YENI_HREF}
            style={{ fontWeight: 600, color: 'var(--pm-primary)' }}
          >
            Yeni mal kabul
          </Link>
        </div>
      ) : null}

      {loadingRefs ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '48px 0',
            fontSize: 13,
            color: 'var(--pm-ink-3)',
          }}
        >
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--pm-primary)' }} />
          Tanım verileri yüklenmektedir…
        </div>
      ) : (
        <div className="prm-layout">
          {/* SOL */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Mod seçimi */}
            <div
              className="prm-surface"
              style={{
                borderRadius: 'var(--pm-radius-lg)',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', fontWeight: 600 }}>Giriş türü</span>
              <div
                style={{
                  display: 'flex',
                  gap: 4,
                  padding: 3,
                  borderRadius: 10,
                  background: 'var(--pm-neutral-soft, #f1f5f9)',
                }}
              >
                {modeToggleBtn('free', 'Siparişsiz giriş')}
                {modeToggleBtn('sas', 'Siparişe bağlı')}
              </div>
              <span
                style={{
                  marginLeft: 'auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: 'var(--pm-ink-3)',
                }}
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {submitting ? 'İşlemde' : 'Hazır'}
              </span>
            </div>

            <PrmFormCard
              title="Belge Bilgileri"
              subtitle={
                receiptMode === 'sas'
                  ? 'Tedarikçi ve para birimi bağlı satınalma siparişinden gelir; şube ve satır bazlı depolar ayrıca belirlenir.'
                  : 'Tedarikçi, şube, belge tarihi ve döviz parametrelerini tanımlayın.'
              }
              icon={<FileText className="h-[15px] w-[15px]" strokeWidth={2} />}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="prm-bilgi-grid">
                  {receiptMode === 'sas' ? (
                    <div style={{ minWidth: 0, gridColumn: '1 / -1' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                              ? 'Açık teslimat kalemi olan SAS yok; sipariş listesini kontrol edin.'
                              : undefined
                          }
                          onOpenPicker={openSasPicker}
                          badgeLabelShort="Seç"
                          buttonTitle={
                            sasBannerChips.length > 0
                              ? `${sasBannerChips.length} sipariş seçildi`
                              : 'Çoklu SAS seç'
                          }
                          buttonSubtitle="İlk seçimden sonra uyumlu siparişler listelenir (tedarikçi · para birimi · şube)."
                          chips={sasBannerChips}
                          onRemoveChip={postedViewReadOnly ? undefined : removeSasBannerChip}
                          removeDisabled={loadingPoForSas}
                          footerHelp="Uyumlu SAS seçimleri tek MAK taslağında birleştirilebilir."
                        />
                        {sasHeaderOptions.length === 0 && !loadingPoForSas ? (
                          <p style={{ fontSize: 11.5, color: 'var(--pm-warning, #b45309)' }}>
                            Uygun SAS bulunamadı.{' '}
                            <Link
                              href={PROCUREMENT_SIPARIS_LISTE_HREF}
                              style={{ fontWeight: 600, color: 'var(--pm-primary)' }}
                            >
                              Sipariş listesi
                            </Link>
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  <PrmField
                    label={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Truck className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Tedarikçi cari
                      </span>
                    }
                    hint={receiptMode === 'sas' ? 'Siparişe bağlı modda tedarikçi otomatik eşlenir.' : undefined}
                  >
                    <ProcurementSearchableSelect
                      value={partnerId}
                      onChange={setPartnerId}
                      options={supplierProcurementOptions}
                      placeholder={receiptMode === 'sas' ? 'Önce SAS seçiniz' : 'Tedarikçi seçiniz'}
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
                    <SupplierVoucherBalancePanel partnerId={partnerId} procShell />
                  </PrmField>

                  <PrmField
                    label="Para birimi"
                    hint={
                      receiptMode === 'sas'
                        ? 'Sipariş para birimi uygulanır.'
                        : 'ISO para birimi kodu (örn. TRY).'
                    }
                  >
                    <input
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                      maxLength={3}
                      placeholder="TRY"
                      disabled={receiptMode === 'sas' || postedViewReadOnly}
                      title={receiptMode === 'sas' ? 'Siparişteki para birimi kullanılır' : undefined}
                      aria-label="Para birimi kodu"
                      style={{
                        ...prmInput,
                        textTransform: 'uppercase',
                        letterSpacing: '.05em',
                        fontVariantNumeric: 'tabular-nums',
                        opacity: receiptMode === 'sas' || postedViewReadOnly ? 0.6 : 1,
                      }}
                    />
                  </PrmField>

                  <PrmField label="Mal kabul tarihi" required hint="Malların teslim alındığı tarih.">
                    {(() => {
                      const sasGateLocked = receiptMode === 'sas' && !headerPurchaseOrderId.trim();
                      return (
                        <input
                          type="date"
                          value={receiptDate}
                          onChange={(e) => setReceiptDate(e.target.value)}
                          required
                          readOnly={postedViewReadOnly || sasGateLocked}
                          disabled={postedViewReadOnly || sasGateLocked}
                          style={{ ...prmInput, opacity: postedViewReadOnly || sasGateLocked ? 0.6 : 1 }}
                        />
                      );
                    })()}
                  </PrmField>

                  <PrmField
                    label={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Şube
                      </span>
                    }
                    hint={
                      receiptMode === 'sas'
                        ? 'Siparişe bağlı modda şube siparişten gelir.'
                        : warehouses.length > 0 && warehousesForBranch.length > 0
                          ? 'Giriş deposu satır bazındadır.'
                          : undefined
                    }
                  >
                    {loadingRefs ? (
                      <p style={{ fontSize: 12, color: 'var(--pm-ink-3)' }}>
                        Şube ve depo tanımları yükleniyor…
                      </p>
                    ) : warehouses.length === 0 ? (
                      <p style={{ fontSize: 12, color: 'var(--pm-warning, #b45309)' }}>
                        Depo tanımları getirilememiştir.
                      </p>
                    ) : (
                      <>
                        <ProcurementSearchableSelect
                          value={receiptBranchId}
                          onChange={setReceiptBranchId}
                          options={branchProcurementOptions}
                          placeholder={branchCatalog.length === 0 ? 'Şube tanımı bulunmuyor' : 'Şube seçiniz'}
                          searchPlaceholder="Şube kodu veya adı…"
                          disabled={
                            loadingRefs ||
                            branchCatalog.length === 0 ||
                            postedViewReadOnly ||
                            receiptMode === 'sas'
                          }
                          debounceMs={120}
                          searchHelp="Şube kodu veya adı."
                          presentation="modal"
                          modalTitle="Şube seçimi"
                          modalSubtitle="Mal kabul belgesinin muhasebe şubesini arayın."
                          aria-label="Şube seçimi"
                          className="w-full min-w-0"
                        />
                        {warehousesForBranch.length === 0 ? (
                          <span style={{ fontSize: 11, color: 'var(--pm-warning, #b45309)' }}>
                            Seçilen şubeye bağlı depo tanımı bulunmamaktadır.
                          </span>
                        ) : null}
                      </>
                    )}
                  </PrmField>
                </div>

                {receiptMode === 'sas' && headerPurchaseOrderId.trim() ? (
                  <p style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                    <span style={{ fontWeight: 600, color: 'var(--pm-ink-2)' }}>SAS:</span> Seçilen siparişte teslimatta
                    açık tüm kalemler satıra yazılır; miktar (açık kalan dahilinde) ve vergi hariç birim fiyat
                    düzenlenebilir.
                  </p>
                ) : null}

                {postedViewReadOnly && referenceNo.trim() ? (
                  <p style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                    <span style={{ fontWeight: 600, color: 'var(--pm-ink-2)' }}>Kayıtlı referans:</span>{' '}
                    <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--pm-ink)' }}>
                      {referenceNo.trim()}
                    </span>
                  </p>
                ) : null}
              </div>
            </PrmFormCard>

            <PrmFormCard
              title="Mal Kabul Kalemleri"
              subtitle={
                showTaxColumns
                  ? 'Vergi hariç net birim fiyat; KDV ve ÖTV ile satır toplamları ayrı sütunlarda.'
                  : 'Siparişsiz mal kabul — vergi tutulmaz; yalnızca birim fiyat ve satır toplamı.'
              }
              icon={<ListChecks className="h-[15px] w-[15px]" strokeWidth={2} />}
              right={
                !postedViewReadOnly ? (
                  <button type="button" style={prmBtnStyle('secondary', 'sm')} onClick={addLine}>
                    <Plus className="h-3.5 w-3.5" />
                    Kalem Ekle
                  </button>
                ) : (
                  <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>{lines.length} kalem</span>
                )
              }
            >
              {receiptMode === 'sas' ? (
                <div
                  style={{
                    marginBottom: 12,
                    borderRadius: 8,
                    border: '1px solid rgba(124,58,237,0.22)',
                    background: 'rgba(245,243,255,0.7)',
                    padding: '10px 12px',
                    fontSize: 12,
                    lineHeight: 1.45,
                    color: '#5b21b6',
                  }}
                >
                  SAS modunda seçilen siparişte teslimatta açık tüm kalemler satıra yazılır. Tedarikçi ve para birimi
                  SAS’tan gelir.
                </div>
              ) : null}

              {receiptMode === 'sas' &&
              headerPurchaseOrderId.trim() &&
              makSasVsSiparisSummary?.uyumsuz ? (
                <div
                  style={{
                    marginBottom: 12,
                    display: 'flex',
                    gap: 8,
                    borderRadius: 8,
                    border: '1px solid rgba(245,158,11,0.4)',
                    background: 'rgba(254,243,199,0.6)',
                    padding: '10px 12px',
                    fontSize: 12,
                    lineHeight: 1.45,
                    color: '#78350f',
                  }}
                  role="status"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: '#d97706', marginTop: 1 }} aria-hidden />
                  <div>
                    <p style={{ fontWeight: 600, color: 'var(--pm-ink)' }}>SAS referansından sapma</p>
                    <p style={{ marginTop: 4, color: 'var(--pm-ink-2)' }}>
                      Satırlar teslime açık miktar, vergi hariç fiyat veya malzeme/birim eşlemesi bakımından siparişle
                      tam örtüşmüyor:
                      {makSasVsSiparisSummary.siparisSatirisiz ? (
                        <span style={{ marginLeft: 4 }}>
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
                        <span style={{ marginLeft: 4 }}>
                          {makSasVsSiparisSummary.polBulunamadi} satırda sipariş satırı eşlemesi bulunamadı;
                        </span>
                      ) : null}
                      {makSasVsSiparisSummary.miktarFarki ? (
                        <span style={{ marginLeft: 4 }}>
                          {makSasVsSiparisSummary.miktarFarki} satırda teslime açık miktardan farklı miktar;
                        </span>
                      ) : null}
                      {makSasVsSiparisSummary.fiyatFarki ? (
                        <span style={{ marginLeft: 4 }}>
                          {makSasVsSiparisSummary.fiyatFarki} satırda sipariş birim fiyatından farklı vergi hariç fiyat;
                        </span>
                      ) : null}
                      {makSasVsSiparisSummary.malzemeBirimFarki ? (
                        <span style={{ marginLeft: 4 }}>
                          {makSasVsSiparisSummary.malzemeBirimFarki} satırda malzeme veya ölçü birimi uyuşmazlığı.
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>
              ) : receiptMode === 'sas' &&
                headerPurchaseOrderId.trim() &&
                makSasVsSiparisSummary &&
                !makSasVsSiparisSummary.uyumsuz &&
                lines.some((l) => l.material_id && l.unit_of_measure_id) ? (
                <p style={{ marginBottom: 12, fontSize: 12, color: 'var(--pm-ink-2)' }}>
                  Siparişteki teslim ve fiyat parametreleriyle uyum görünümü doğrulandı.
                </p>
              ) : null}

              <div style={{ border: '1px solid var(--pm-border-soft)', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'separate',
                      borderSpacing: 0,
                      fontSize: 12.5,
                      minWidth: 920,
                    }}
                  >
                    <thead>
                      <tr>
                        {(showTaxColumns
                          ? ['#', 'Malzeme', 'Giriş Deposu', 'Birim', 'Miktar', 'B. Fiyat', 'Net', 'KDV %', 'ÖTV %', 'Satır Toplam', '']
                          : ['#', 'Malzeme', 'Giriş Deposu', 'Birim', 'Miktar', 'B. Fiyat', 'Net', 'Satır Toplam', '']).map(
                          (h, i) => (
                            <th
                              key={i}
                              style={{
                                textAlign:
                                  i >= 4 && i <= 9 ? 'right' : i === 0 || i === 3 ? 'center' : 'left',
                                padding: '9px 10px',
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: 'var(--pm-ink-3)',
                                textTransform: 'uppercase',
                                letterSpacing: '.07em',
                                background: 'rgba(248,251,255,0.7)',
                                borderBottom: '1px solid var(--pm-border-soft)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {h}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {lines.length === 0 ? (
                        <tr>
                          <td
                            colSpan={11}
                            style={{
                              padding: '32px 10px',
                              textAlign: 'center',
                              fontSize: 12,
                              color: 'var(--pm-ink-3)',
                            }}
                          >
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

                          const locErr = lineLocationErrorByKey.get(line.key) ?? '';
                          const rowHighlight = rowSapmaSas && !invalid;
                          const cellTd: CSSProperties = {
                            padding: '6px 8px',
                            borderBottom: '1px solid var(--pm-border-soft)',
                            background: invalid
                              ? 'rgba(254,226,226,0.45)'
                              : rowHighlight
                                ? 'rgba(254,243,199,0.4)'
                                : undefined,
                            verticalAlign: 'middle',
                          };

                          const mainRow = (
                            <tr key={line.key}>
                              <td style={{ ...cellTd, textAlign: 'center', width: 40 }}>
                                <span
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 600,
                                    color: 'var(--pm-ink-3)',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {idx + 1}
                                </span>
                              </td>
                              <td style={{ ...cellTd, minWidth: 200 }}>
                                <div
                                  style={
                                    locErr
                                      ? { borderRadius: 9, boxShadow: '0 0 0 1.5px #dc2626' }
                                      : undefined
                                  }
                                >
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
                                </div>
                                {locErr ? (
                                  <div
                                    style={{
                                      marginTop: 4,
                                      display: 'flex',
                                      alignItems: 'flex-start',
                                      gap: 4,
                                      fontSize: 11,
                                      lineHeight: 1.35,
                                      color: '#dc2626',
                                    }}
                                  >
                                    <AlertTriangle style={{ width: 12, height: 12, flexShrink: 0, marginTop: 1 }} aria-hidden />
                                    <span>{locErr}</span>
                                  </div>
                                ) : null}
                              </td>
                              <td style={{ ...cellTd, minWidth: 160 }}>
                                {isServiceMaterial(materialById.get(line.material_id)) ? (
                                  <span style={{ fontSize: 11, color: 'var(--pm-ink-3)', fontStyle: 'italic' }}>Hizmet — depo yok</span>
                                ) : warehousesForBranch.length === 0 ? (
                                  <span style={{ fontSize: 12, color: 'var(--pm-ink-4)' }}>—</span>
                                ) : (
                                  <ProcurementSearchableSelect
                                    value={line.warehouse_id}
                                    onChange={(v) => updateLine(line.key, { warehouse_id: v })}
                                    options={lineWarehouseOptsByKey.get(line.key) ?? []}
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
                              <td
                                style={{
                                  ...cellTd,
                                  width: 70,
                                  textAlign: 'center',
                                  fontSize: 12,
                                  fontWeight: 600,
                                  color: 'var(--pm-ink-2)',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {line.material_id && line.unit_of_measure_id
                                  ? unitById.get(line.unit_of_measure_id)?.code ?? '—'
                                  : '—'}
                              </td>
                              <td style={{ ...cellTd, width: 96 }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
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
                                  style={{
                                    ...prmCellInput,
                                    textAlign: 'right',
                                    fontVariantNumeric: 'tabular-nums',
                                    fontWeight: 600,
                                    opacity: postedViewReadOnly ? 0.6 : 1,
                                  }}
                                />
                              </td>
                              <td style={{ ...cellTd, width: 150 }}>
                                <LineUnitPriceField
                                  value={line.unit_price}
                                  onChange={(v) => updateLine(line.key, { unit_price: v })}
                                  disabled={loadingRefs || postedViewReadOnly}
                                  currency={currency}
                                  dense
                                />
                              </td>
                              <td
                                style={{
                                  ...cellTd,
                                  width: 110,
                                  textAlign: 'right',
                                  fontSize: 12.5,
                                  fontWeight: 600,
                                  color: 'var(--pm-ink)',
                                  fontVariantNumeric: 'tabular-nums',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {mat ? fmtMoney(mat.net) : '—'}
                              </td>
                              {showTaxColumns ? (
                                <>
                                  <td style={{ ...cellTd, width: 110 }}>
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
                                      className="w-full min-w-0 max-w-full"
                                      compact
                                      listMaxHeight="min(20rem, 52vh)"
                                    />
                                  </td>
                                  <td style={{ ...cellTd, width: 84 }}>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={line.additional_tax_rate_percent}
                                      onChange={(e) =>
                                        updateLine(line.key, {
                                          additional_tax_rate_percent: sanitizeTrDecimalInput(e.target.value),
                                        })
                                      }
                                      onFocus={(e) => selectAllIfNumericZero(e, line.additional_tax_rate_percent)}
                                      onKeyDown={(e) =>
                                        onLoneZeroDigitKeyDown(
                                          e,
                                          line.additional_tax_rate_percent,
                                          sanitizeTrDecimalInput,
                                          (next) => updateLine(line.key, { additional_tax_rate_percent: next }),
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
                                      style={{
                                        ...prmCellInput,
                                        textAlign: 'right',
                                        fontVariantNumeric: 'tabular-nums',
                                        fontWeight: 600,
                                        opacity: postedViewReadOnly ? 0.6 : 1,
                                      }}
                                    />
                                  </td>
                                </>
                              ) : null}
                              <td
                                style={{
                                  ...cellTd,
                                  width: 120,
                                  textAlign: 'right',
                                  fontSize: 13,
                                  fontWeight: 600,
                                  color: mat ? 'var(--pm-ink)' : 'var(--pm-ink-4)',
                                  fontVariantNumeric: 'tabular-nums',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {mat ? `${fmtMoney(mat.gross)}` : '—'}
                              </td>
                              <td style={{ ...cellTd, width: 44, textAlign: 'center' }}>
                                {!postedViewReadOnly ? (
                                  <button
                                    type="button"
                                    title="Kalemi kaldır"
                                    onClick={() => removeLine(line.key)}
                                    disabled={lines.length <= 1}
                                    aria-label="Mal kabul satırını sil"
                                    style={{
                                      height: 32,
                                      width: 32,
                                      border: '1px solid var(--pm-border-soft)',
                                      background: '#fff',
                                      borderRadius: 7,
                                      cursor: lines.length <= 1 ? 'not-allowed' : 'pointer',
                                      opacity: lines.length <= 1 ? 0.4 : 1,
                                      display: 'inline-grid',
                                      placeItems: 'center',
                                    }}
                                  >
                                    <Trash2 className="h-3 w-3" style={{ color: 'var(--pm-ink-3)' }} />
                                  </button>
                                ) : null}
                              </td>
                            </tr>
                          );

                          if (!rowSapmaSas) return [mainRow];

                          const sasRow = (
                            <tr key={`${line.key}-sas`}>
                              <td
                                colSpan={11}
                                style={{
                                  padding: '4px 10px',
                                  borderBottom: '1px solid var(--pm-border-soft)',
                                  background: 'rgba(254,243,199,0.55)',
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    gap: '4px 8px',
                                    fontSize: 10.5,
                                    lineHeight: 1.4,
                                    color: 'var(--pm-ink-2)',
                                  }}
                                >
                                  {polMissingSas ? (
                                    <span className={sasHintPill}>Sipariş satırı eşlemesi bulunamadı</span>
                                  ) : null}
                                  {siparisDisiSas ? (
                                    <span className={sasHintPill}>Sipariş satırına bağlı değil</span>
                                  ) : null}
                                  {polSas && !polMissingSas ? (
                                    <span
                                      style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--pm-ink-2)' }}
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
                      {lines.length ? (
                        <tr style={{ background: 'rgba(232,244,255,0.5)', borderTop: '2px solid var(--pm-border)' }}>
                          <td
                            colSpan={4}
                            style={{
                              padding: '9px 10px',
                              textAlign: 'right',
                              fontSize: 10.5,
                              color: 'var(--pm-ink-3)',
                              textTransform: 'uppercase',
                              letterSpacing: '.06em',
                              fontWeight: 600,
                            }}
                          >
                            Toplam (mal kabul)
                          </td>
                          <td
                            style={{
                              padding: '9px 10px',
                              textAlign: 'right',
                              fontSize: 12,
                              fontWeight: 700,
                              color: 'var(--pm-ink)',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {draftQtySum.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}
                          </td>
                          <td />
                          <td
                            style={{
                              padding: '9px 10px',
                              textAlign: 'right',
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--pm-ink)',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {fmtMoney(draftTotals.net)}
                          </td>
                          {showTaxColumns ? (
                            <td
                              colSpan={2}
                              style={{
                                padding: '9px 10px',
                                textAlign: 'right',
                                fontSize: 10.5,
                                color: 'var(--pm-ink-3)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              <div>KDV {fmtMoney(draftTotals.vat)}</div>
                              <div>ÖTV {fmtMoney(draftTotals.extra)}</div>
                            </td>
                          ) : null}
                          <td
                            style={{
                              padding: '9px 10px',
                              textAlign: 'right',
                              fontSize: 14,
                              fontWeight: 700,
                              color: 'var(--pm-primary-strong)',
                              fontVariantNumeric: 'tabular-nums',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {fmtMoney(draftTotals.gross)}
                          </td>
                          <td />
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
            </PrmFormCard>

            <PrmFormCard
              title="Açıklama ve Notlar"
              subtitle="Notlar belgeye işlenmez; yalnızca bu çalışma ekranında görüntülenir."
              icon={<PenLine className="h-[15px] w-[15px]" strokeWidth={2} />}
            >
              <textarea
                rows={3}
                placeholder="İrsaliye veya teslim notu"
                value={notesLocal}
                onChange={(e) => setNotesLocal(e.target.value)}
                style={{
                  ...prmInput,
                  height: 'auto',
                  minHeight: 88,
                  padding: '10px 12px',
                  resize: 'vertical',
                  lineHeight: 1.5,
                }}
              />
            </PrmFormCard>
          </div>

          {/* SAĞ */}
          <div
            style={{
              position: 'sticky',
              top: 16,
              alignSelf: 'start',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Mal Kabul Özeti */}
            <div
              className="prm-surface"
              style={{
                borderRadius: 'var(--pm-radius-lg)',
                padding: '16px 18px',
                background: 'linear-gradient(180deg, var(--pm-primary-soft), #fff)',
                border: '1px solid rgba(0,102,204,0.20)',
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--pm-ink-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '.08em',
                  fontWeight: 600,
                  marginBottom: 10,
                }}
              >
                Mal Kabul Özeti
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--pm-ink-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '.08em',
                  fontWeight: 600,
                }}
              >
                Genel Brüt Tutar
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 700,
                  color: 'var(--pm-primary)',
                  letterSpacing: '-.4px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {displayCurrency === 'TRY'
                  ? `₺${fmtMoney(draftTotals.gross)}`
                  : `${fmtMoney(draftTotals.gross)} ${displayCurrency}`}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 3 }}>
                {validLineCount} geçerli kalem · Net {fmtMoney(draftTotals.net)}
                {showTaxColumns
                  ? ` · KDV ${fmtMoney(draftTotals.vat)} · ÖTV ${fmtMoney(draftTotals.extra)}`
                  : ''}
              </div>
            </div>

            {/* Özet */}
            <PrmSidePanelCard title="Özet" icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <PrmRowKV label="Şube" value={receiptBranchCode} />
                <PrmRowKV label="Depolar (satır)" value={lineWarehouseCodesSummary} />
                <PrmRowKV label="Tedarikçi" value={receiptPartnerCode} />
                <PrmRowKV
                  label="Giriş türü"
                  value={receiptMode === 'sas' ? 'Siparişe bağlı' : 'Siparişsiz giriş'}
                />
                <PrmRowKV label="Kalem sayısı" value={String(validLineCount)} mono />
                <PrmRowKV
                  label="İşlem durumu"
                  value={postedViewReadOnly ? 'Kesinleşmiş' : submitting ? 'İşlemde' : 'Yeni'}
                />
              </div>
            </PrmSidePanelCard>

            {/* Kontrol Listesi */}
            <PrmSidePanelCard
              title="Kontrol Listesi"
              icon={<ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[
                  ...(receiptMode === 'sas'
                    ? [
                        { ok: validationChecks.hasSasSelected, label: 'Satın alma siparişi seçili' },
                        { ok: validationChecks.hasSupplier, label: 'Tedarikçi seçili' },
                      ]
                    : []),
                  { ok: validationChecks.hasBranch, label: 'Şube seçili' },
                  { ok: !hasLocationError, label: 'Kalemler şube/depo ile uyumlu' },
                  { ok: validationChecks.lineWarehousesOk, label: 'Tüm satırlarda giriş deposu' },
                  { ok: validationChecks.hasReceiptDate, label: 'Belge tarihi geçerli' },
                  { ok: validationChecks.currencyOk, label: 'Para birimi geçerli' },
                  { ok: validationChecks.hasLines, label: 'En az bir kalem' },
                  { ok: validationChecks.qtyOk, label: 'Pozitif miktar' },
                  { ok: validationChecks.priceOk, label: 'Birim fiyat tanımlı' },
                ].map((row) => (
                  <PrmCheckItem key={row.label} ok={row.ok} label={row.label} />
                ))}
              </div>
            </PrmSidePanelCard>

            {/* Aksiyonlar */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{renderActions('panel')}</div>
              {!postedViewReadOnly ? (
                <div
                  style={{
                    padding: '10px 12px',
                    background: 'var(--pm-info-soft)',
                    color: '#1e40af',
                    borderRadius: 8,
                    fontSize: 11.5,
                    lineHeight: 1.5,
                    border: '1px solid rgba(59,130,246,.2)',
                    display: 'flex',
                    gap: 8,
                    alignItems: 'flex-start',
                  }}
                >
                  <Check
                    className="h-3.5 w-3.5"
                    strokeWidth={3}
                    style={{ marginTop: 1, flexShrink: 0, color: 'var(--pm-primary)' }}
                  />
                  <span>
                    Kesinleştirmede stok girişi ve MAP güncellenir; işlem geri alınamaz. Kayıtlı belgelere mal kabul
                    listesinden erişilir.
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <ProcurementErrorDialog
        open={Boolean(formError)}
        message={formError}
        onClose={() => setFormError('')}
      />
      <ProcurementConfirmDialog
        open={deleteReceiptConfirmOpen}
        tone="danger"
        badge="Mal kabul"
        title="Mal kabulü silin"
        message={
          'Bu mal kabul belgesi iptal edilecek; stok girişi geri alınır, bağlı sipariş teslim miktarı ve fiyat geçmişi güncellenir.\n\n' +
          'Bu işlem geri alınamaz. Devam etmek istiyor musunuz?'
        }
        cancelLabel="Vazgeç"
        confirmLabel="Mal kabulü sil"
        confirmLoading={deletingReceipt}
        closeOnBackdrop={!deletingReceipt}
        onCancel={() => {
          if (deletingReceipt) return;
          setDeleteReceiptConfirmOpen(false);
        }}
        onConfirm={() => void executeDeleteReceipt()}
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
        message={
          (sasMismatch && sasMismatch.siparisFazlasi > 0
            ? `Dikkat: ${sasMismatch.siparisFazlasi} satırda sipariş fazlası teslim alınıyor (toplam teslim, sipariş miktarını aşıyor).\n\n`
            : '') + 'Sipariş ile mal kabul kalemleri uyuşmamaktadır. Devam etmek istiyor musunuz?'
        }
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
        title="SAS seçimi (mal kabul)"
        description="Aynı tedarikçi, para birimi, şube ve depo uyumlu SAS’lar tek MAK taslağında birleştirilir."
        searchPlaceholder="SAS no, referans veya cari kodu ara…"
        searchValue={sasPickerQuery}
        onSearchChange={setSasPickerQuery}
        draftCount={sasDraftIds.length}
        onClearDraft={() => setSasDraftIds([])}
        scopeHint={sasPickerScopeHint}
        footerHint={
          sasDraftIds.length > 0
            ? `${sasDraftIds.length} SAS MAK’ta birleştirilecek.`
            : 'Devam etmek için en az bir SAS seçin.'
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
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {o.openLineCount} açık
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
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
        message="Mal kabul kaydedildi; stok girişi ve MAP güncellemesi tamamlandı."
        documentNo={makDocSuccess?.documentNo ?? '—'}
        documentNoLabel="Mal kabul (MAK)"
        extraLines={makDocSuccess?.extraLines}
      />
    </div>
  );
}
