'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ClipboardList,
  FileText,
  Link2,
  ListChecks,
  Loader2,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  deleteSupplierPurchaseInvoice,
  getPurchaseReceipt,
  listPurchaseReceipts,
  registerSupplierPurchaseInvoice,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { SupplierVoucherBalancePanel } from '@/features/procurement/SupplierVoucherBalancePanel';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import {
  ProcurementSearchableSelect,
  type ProcurementSelectOption,
} from '@/features/procurement/ProcurementSearchableSelect';
import { formatCurrencyLikeInputTr, formatDecimal, isProcurementMaterialSelectable, materialMatchesProcurementCurrency, parseNum, sanitizeTrDecimalInput, onLoneZeroDigitKeyDown, selectAllIfNumericZero, todayIsoDate } from '@/features/procurement/purchaseRequisitionFormUtils';
import {
  PROCUREMENT_FATURA_LISTE_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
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

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8) + '…';
  return `${p.code} — ${(p.legal_name || p.search_name || p.code).trim() || p.id}`;
}

function lineResolvedBranchId(
  ln: PurchaseReceiptLineResponse,
  whById: Map<string, WarehouseResponse>,
): string | null {
  const bid = ln.branch_id?.trim();
  if (bid) return bid;
  const wid = ln.warehouse_id?.trim();
  if (!wid) return null;
  return whById.get(wid)?.branch_id?.trim() ?? null;
}

/** MAK başlığındaki tüm satırlar aynı muhasebe şubesine çözülüyorsa o şube id; aksi halde null. */
function singleReceiptBranchId(
  r: PurchaseReceiptHeaderResponse | null | undefined,
  whById: Map<string, WarehouseResponse>,
): string | null {
  if (!r?.lines?.length) return null;
  const s = new Set<string>();
  for (const ln of r.lines) {
    const b = lineResolvedBranchId(ln, whById);
    if (b) s.add(b);
  }
  return s.size === 1 ? [...s][0]! : null;
}

function receiptStockLocationSummary(
  r: PurchaseReceiptHeaderResponse | null | undefined,
  whById: Map<string, WarehouseResponse>,
  brById: Map<string, AccountingBranch>,
): string | null {
  if (!r?.lines?.length) return null;
  const bits = new Set<string>();
  for (const ln of r.lines) {
    const wid = ln.warehouse_id?.trim();
    if (!wid) continue;
    const wh = whById.get(wid);
    const brFromLine = ln.branch_id?.trim();
    const brId = brFromLine || wh?.branch_id;
    const brCode = brId ? brById.get(brId)?.code?.trim() || brId.slice(0, 8) : null;
    const whCode = wh?.code?.trim() || wid.replace(/-/g, '').slice(0, 8).toUpperCase();
    bits.add(brCode ? `${brCode} · ${whCode}` : whCode);
  }
  if (!bits.size) return null;
  return bits.size === 1 ? [...bits][0]! : `${bits.size} depo`;
}

function faturaLineLocationSummary(
  branchId: string | null,
  warehouseId: string | null,
  whById: Map<string, WarehouseResponse>,
  brById: Map<string, AccountingBranch>,
): string | null {
  const wid = warehouseId?.trim();
  if (!wid) return null;
  const wh = whById.get(wid);
  const brFromLine = branchId?.trim();
  const brId = brFromLine || wh?.branch_id;
  const brCode = brId ? brById.get(brId)?.code?.trim() || brId.slice(0, 8) : null;
  const whCode = wh?.code?.trim() || wid.replace(/-/g, '').slice(0, 8).toUpperCase();
  return brCode ? `${brCode} · ${whCode}` : whCode;
}

function receiptDateDisplay(iso: string | undefined): string {
  if (!iso) return '—';
  const d = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : iso;
}

function isPostedReceipt(r: PurchaseReceiptHeaderResponse): boolean {
  return String(r.status ?? '').toLowerCase() === 'posted';
}

/** `YYYY-MM-DD` + tam gün (yerel takvim). */
function addCalendarDays(isoYmd: string, daysToAdd: number): string {
  const parts = isoYmd.trim().split('-').map((x) => Number(x));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const [y, m, d] = parts;
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + daysToAdd);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function fmtMoneyTr(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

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
  return [...base, { rate_percent: k, label: `%${k} — Mal kabul / fatura` }];
}

function vatOptionListDisplayText(o: { rate_percent: string; label: string }): string {
  const k = canonicalVatRateKey(o.rate_percent);
  if ((o.label || '').includes('fatura') || (o.label || '').includes('Mal kabul')) {
    return `%${k} · özel`;
  }
  return `%${k}`;
}

/* ============================================================
   prm- görsel dili — sipariş ekranıyla birebir aynı yardımcı
   stiller ve bileşenler (paylaşımlı dosyaya çıkarılmadı; referans
   ekranlar dokunulmadan kalsın diye burada çoğaltıldı).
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

type FaturaLineDraft = {
  rowKey: string;
  receiptId: string | null;
  /** Mal kabul satırı; fatura ekranında yalnızca MAK satırları kullanılır. */
  receiptLineId: string | null;
  lineNo: number;
  materialId: string;
  unitOfMeasureId: string;
  quantity: string;
  unit_price: string;
  vat_rate_percent: string;
  additional_tax_rate_percent: string;
  branch_id: string | null;
  warehouse_id: string | null;
};

type FaturaMakSapmaFlags = { qty: boolean; price: boolean; vat: boolean; otv: boolean };

function faturaTaxFromMaterial(mat: MaterialResponse | undefined): Pick<
  FaturaLineDraft,
  'vat_rate_percent' | 'additional_tax_rate_percent'
> {
  if (!mat) return { vat_rate_percent: '0', additional_tax_rate_percent: '0' };
  const vatSrc = mat.purchase_vat_rate ?? mat.vat_rate;
  const vat_rate_percent =
    vatSrc != null && String(vatSrc).trim() !== '' ? String(Number(vatSrc)) : '0';
  const addSrc = mat.special_consumption_tax_rate;
  const additional_tax_rate_percent =
    addSrc != null && String(addSrc).trim() !== '' ? String(Number(addSrc)) : '0';
  return { vat_rate_percent, additional_tax_rate_percent };
}

function faturaLineDraftFromReceiptLine(
  ln: PurchaseReceiptLineResponse,
  receiptId: string | null = null,
): FaturaLineDraft {
  const invoiceUnitPrice = ln.supplier_invoice_unit_price ?? null;
  const invoiceVatRate = ln.supplier_invoice_vat_rate_percent ?? null;
  const invoiceAdditionalTaxRate = ln.supplier_invoice_additional_tax_rate_percent ?? null;
  return {
    rowKey: `mak-${String(ln.id)}`,
    receiptId,
    receiptLineId: String(ln.id),
    lineNo: ln.line_no,
    materialId: String(ln.material_id),
    unitOfMeasureId: String(ln.unit_of_measure_id ?? ''),
    quantity: formatDecimal(String(ln.quantity), 4),
    unit_price: formatCurrencyLikeInputTr(String(invoiceUnitPrice ?? ln.unit_price)),
    vat_rate_percent: String(Number(invoiceVatRate ?? ln.vat_rate_percent)),
    additional_tax_rate_percent: formatDecimal(String(invoiceAdditionalTaxRate ?? ln.additional_tax_rate_percent), 2),
    branch_id: ln.branch_id ?? null,
    warehouse_id: ln.warehouse_id ?? null,
  };
}

function faturaDraftsVsMakLines(
  drafts: FaturaLineDraft[],
  receiptLines: PurchaseReceiptLineResponse[] | undefined | null,
): { uyumsuz: boolean; byLineId: Record<string, FaturaMakSapmaFlags> } {
  const byLineId: Record<string, FaturaMakSapmaFlags> = {};
  if (!receiptLines?.length || !drafts.length) return { uyumsuz: false, byLineId };

  const eps = 1e-6;
  let uyumsuz = false;
  for (const d of drafts) {
    if (d.receiptLineId == null || d.receiptLineId === '') continue;
    const ln = receiptLines.find((x) => String(x.id) === String(d.receiptLineId));
    if (!ln) continue;

    const qMak = Number(ln.quantity);
    const pMak = Number(ln.unit_price);
    const vMak = Number(ln.vat_rate_percent);
    const oMak = Number(ln.additional_tax_rate_percent);

    const qF = parseNum(d.quantity);
    const pF = parseNum(d.unit_price);
    const vF = parseNum(d.vat_rate_percent);
    const oF = parseNum(d.additional_tax_rate_percent);

    const qty =
      qF != null && Number.isFinite(qMak) && Number.isFinite(qF) && Math.abs(qF - qMak) > eps;
    const price =
      pF != null && Number.isFinite(pMak) && Number.isFinite(pF) && Math.abs(pF - pMak) > eps;
    const vat =
      vF != null && Number.isFinite(vMak) && Number.isFinite(vF) && Math.abs(vF - vMak) > eps;
    const otv =
      oF != null && Number.isFinite(oMak) && Number.isFinite(oF) && Math.abs(oF - oMak) > eps;

    const flags = { qty, price, vat, otv };
    if (qty || price || vat || otv) uyumsuz = true;
    byLineId[String(d.receiptLineId)] = flags;
  }
  return { uyumsuz, byLineId };
}

export default function ProcurementInvoiceEntryScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  /** Rota sorgusu — `useCallback` bağımlılığında `searchParams` nesnesinden kaçın. */
  const makFromUrlQuery = searchParams.get('mak')?.trim() ?? '';
  /** `?mak=` yalnızca URL’de ilk kez / değişince `makRef`’e yazılır; yoksa yenilemede kullanıcı seçimini ezer. */
  const lastAppliedMakFromUrlRef = useRef<string | null>(null);
  const can = true;

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [vatRateOptions, setVatRateOptions] = useState<TurkeyVatRateOption[]>([]);
  const [makRef, setMakRef] = useState('');
  const [selectedMakIds, setSelectedMakIds] = useState<string[]>([]);
  const [makMultiPickerOpen, setMakMultiPickerOpen] = useState(false);
  const [makMultiQuery, setMakMultiQuery] = useState('');
  const [makDraftIds, setMakDraftIds] = useState<string[]>([]);
  const [invoiceDate, setInvoiceDate] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [dueDate, setDueDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('30');
  const [docType, setDocType] = useState('efatura');
  const [postedReceipts, setPostedReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingInvoice, setRemovingInvoice] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveMsg, setSaveMsg] = useState('');
  const [removeInvoiceConfirmOpen, setRemoveInvoiceConfirmOpen] = useState(false);
  const [registerConfirmOpen, setRegisterConfirmOpen] = useState(false);
  const [makUyumsuzConfirmOpen, setMakUyumsuzConfirmOpen] = useState(false);
  const [faturaLineDrafts, setFaturaLineDrafts] = useState<FaturaLineDraft[]>([]);
  const skipMakUyumsuzGuardRef = useRef(false);

  const loadReceiptsAndSuppliers = useCallback(async () => {
    setReceiptsLoading(true);
    try {
      const makParam = makFromUrlQuery;
      const [rows, sup, mats, uoms, vats, whs, brs] = await Promise.all([
        listPurchaseReceipts({ limit: 200 }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
        listMaterials({ limit: 10000 }).catch(() => [] as MaterialResponse[]),
        listUnitsOfMeasure().catch(() => [] as UnitOfMeasureResponse[]),
        listTurkeyVatRates().catch(() => [] as TurkeyVatRateOption[]),
        listWarehouses().catch(() => [] as WarehouseResponse[]),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      let posted = rows.filter(
        (r) => isPostedReceipt(r) && !String(r.supplier_purchase_invoice_no ?? '').trim(),
      );
      if (makParam && !posted.some((r) => r.id === makParam)) {
        try {
          const one = await getPurchaseReceipt(makParam);
          if (isPostedReceipt(one)) {
            posted = [one, ...posted.filter((r) => r.id !== one.id)];
          }
        } catch {
          /* yok */
        }
      }
      if (makParam) {
        const selected = posted.find((r) => r.id === makParam) ?? rows.find((r) => r.id === makParam);
        const groupId = selected?.supplier_purchase_invoice_group_id?.trim();
        if (groupId) {
          const groupRows = rows.filter((r) => r.supplier_purchase_invoice_group_id === groupId && isPostedReceipt(r));
          posted = [
            ...groupRows,
            ...posted.filter((r) => !groupRows.some((g) => g.id === r.id)),
          ];
        }
      }
      setPostedReceipts(posted);
      setSuppliers(sup);
      setMaterials(mats);
      setUnits(uoms);
      setWarehouses(whs);
      setBranches(brs);
      setVatRateOptions(vats);
      if (makParam && posted.some((r) => r.id === makParam)) {
        const selected = posted.find((r) => r.id === makParam);
        const selectedLines = selected?.lines ?? [];
        // Siparişsiz MAK fatura akışına alınamaz; URL ile gelse bile bloğa al.
        const isFree =
          selectedLines.length > 0 && selectedLines.every((ln) => !ln.purchase_order_line_id);
        if (isFree) {
          setSaveError('Bu mal kabul siparişe bağlı değil; satınalma faturası kesilemez.');
          lastAppliedMakFromUrlRef.current = null;
        } else if (lastAppliedMakFromUrlRef.current !== makParam) {
          lastAppliedMakFromUrlRef.current = makParam;
          setMakRef(makParam);
          const groupId = selected?.supplier_purchase_invoice_group_id?.trim();
          const ids = groupId
            ? posted
                .filter((r) => r.supplier_purchase_invoice_group_id === groupId)
                .map((r) => r.id)
            : [makParam];
          setSelectedMakIds(ids.length ? ids : [makParam]);
        }
      } else if (!makParam) {
        lastAppliedMakFromUrlRef.current = null;
      }
    } catch {
      setPostedReceipts([]);
      setSuppliers([]);
      setMaterials([]);
      setUnits([]);
      setWarehouses([]);
      setBranches([]);
      setVatRateOptions([]);
    } finally {
      setReceiptsLoading(false);
    }
  }, [makFromUrlQuery]);

  useEffect(() => {
    // Yerel TR tarihi: `toISOString()` UTC verir → TR'de gece yarısı saat 03:00'a kadar
    // 1 gün önceki tarihi yazardı. Bu yüzden manuel YYYY-MM-DD üretiyoruz.
    setInvoiceDate(todayIsoDate());
  }, []);

  useEffect(() => {
    void loadReceiptsAndSuppliers();
  }, [loadReceiptsAndSuppliers]);

  const warehouseById = useMemo(() => {
    const m = new Map<string, WarehouseResponse>();
    for (const w of warehouses) m.set(w.id, w);
    return m;
  }, [warehouses]);

  const branchById = useMemo(() => {
    const m = new Map<string, AccountingBranch>();
    for (const b of branches) m.set(b.id, b);
    return m;
  }, [branches]);

  const selectedReceipts = useMemo(
    () => selectedMakIds.map((id) => postedReceipts.find((r) => r.id === id)).filter(Boolean) as PurchaseReceiptHeaderResponse[],
    [postedReceipts, selectedMakIds],
  );

  const selectedReceipt = selectedReceipts[0] ?? null;
  const selectedReceiptLines = useMemo(
    () => selectedReceipts.flatMap((r) => r.lines ?? []),
    [selectedReceipts],
  );

  useEffect(() => {
    const c = (selectedReceipt?.currency_code || 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY';
    setCurrency(c);
  }, [selectedReceipt?.id, selectedReceipt?.currency_code]);

  const partnerId = selectedReceipt?.partner_id?.trim() ?? '';
  const alreadyRegistered = selectedReceipts.some((r) => Boolean((r.supplier_purchase_invoice_no ?? '').trim()));
  /* Mal kabul (MAK) seçilmeden fatura başlık alanları kapalı kalır. */
  const makGateLocked = selectedMakIds.length === 0;

  useEffect(() => {
    if (!selectedReceipt || !alreadyRegistered) return;
    const docKindToUi: Record<string, string> = {
      E_INVOICE: 'efatura',
      E_ARCHIVE: 'earsiv',
      PAPER: 'paper',
      DELIVERY_NOTE: 'irsaliyeli',
    };
    setInvoiceNo((selectedReceipt.supplier_purchase_invoice_no ?? '').trim());
    setInvoiceDate((selectedReceipt.supplier_invoice_date ?? selectedReceipt.receipt_date ?? '').slice(0, 10));
    setDocType(docKindToUi[String(selectedReceipt.supplier_invoice_doc_kind ?? '').toUpperCase()] ?? 'efatura');
    setPaymentTerms(
      selectedReceipt.supplier_invoice_payment_term_days != null
        ? String(selectedReceipt.supplier_invoice_payment_term_days)
        : '',
    );
    setDueDate((selectedReceipt.supplier_invoice_due_date ?? '').slice(0, 10));
  }, [alreadyRegistered, selectedReceipt]);

  /** Vade = fatura tarihi + ödeme koşulu (gün). Kayıtlı SAF görüntülenirken kayıttaki vade korunur. */
  useEffect(() => {
    if (alreadyRegistered) return;
    const inv = invoiceDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inv)) return;
    const raw = parseInt(paymentTerms, 10);
    const days = Number.isFinite(raw) && raw >= 0 ? raw : 0;
    setDueDate(addCalendarDays(inv, days));
  }, [alreadyRegistered, invoiceDate, paymentTerms]);

  /** Seçilen tedarikçinin cari kartında tanımlı varsayılan satınalma vade günü (yoksa null). */
  const supplierDefaultPaymentTermDays = useMemo<number | null>(() => {
    if (!partnerId) return null;
    const p = suppliers.find((s) => s.id === partnerId);
    const v = p?.supplier?.purchase_term_days;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  }, [partnerId, suppliers]);

  /**
   * Vade gününü tedarikçi kartından otomatik doldur. Alan açık kalır; kullanıcı
   * isterse seçeneklerden veya ek değerden farklı bir değere geçebilir.
   * Sadece henüz kaydedilmemiş SAF'larda ve tedarikçi her değiştiğinde tetiklenir;
   * aynı tedarikçide kullanıcının manuel değişikliği korunur.
   */
  const lastAutoFilledPartnerRef = useRef<string>('');
  useEffect(() => {
    if (alreadyRegistered) return;
    if (!partnerId) return;
    if (lastAutoFilledPartnerRef.current === partnerId) return;
    if (supplierDefaultPaymentTermDays == null) {
      lastAutoFilledPartnerRef.current = partnerId;
      return;
    }
    setPaymentTerms(String(supplierDefaultPaymentTermDays));
    lastAutoFilledPartnerRef.current = partnerId;
  }, [alreadyRegistered, partnerId, supplierDefaultPaymentTermDays]);

  /** Yalnızca mak veya mal kabul satır kimlikleri değişince grid sıfırlanır; `lines` referansı her render'da yenilense bile kullanıcı eklemeleri silinmez. */
  const makFaturaHydrateKey = useMemo(() => {
    if (!selectedMakIds.length) return '';
    const lineKey = selectedReceipts
      .flatMap((r) => (r.lines ?? []).map((ln) => `${r.id}:${String(ln.id)}`))
      .sort()
      .join(',');
    return `${selectedMakIds.join(',')}:${lineKey || 'empty'}`;
  }, [selectedMakIds, selectedReceipts]);

  useEffect(() => {
    if (!selectedReceipts.length) {
      setFaturaLineDrafts([]);
      return;
    }
    const nextLines = selectedReceipts.flatMap((r) =>
      (r.lines ?? []).map((ln) => faturaLineDraftFromReceiptLine(ln, r.id)),
    );
    if (!nextLines.length) {
      setFaturaLineDrafts([]);
      return;
    }
    setFaturaLineDrafts(nextLines);
  }, [makFaturaHydrateKey, selectedReceipts]);

  const updateFaturaLine = useCallback((rowKey: string, patch: Partial<FaturaLineDraft>) => {
    setFaturaLineDrafts((prev) => prev.map((d) => (d.rowKey === rowKey ? { ...d, ...patch } : d)));
  }, []);

  const makLineSetMatches = useMemo(() => {
    const linkedDrafts = faturaLineDrafts.filter((d) => d.receiptLineId != null && String(d.receiptLineId).trim() !== '');
    const rLines = selectedReceiptLines;
    if (!rLines.length) return false;
    if (linkedDrafts.length !== rLines.length) return false;
    const ids = new Set(rLines.map((l) => String(l.id)));
    const seen = new Set<string>();
    for (const d of linkedDrafts) {
      const id = String(d.receiptLineId);
      if (!ids.has(id)) return false;
      if (seen.has(id)) return false;
      seen.add(id);
    }
    return seen.size === rLines.length;
  }, [selectedReceiptLines, faturaLineDrafts]);

  const faturaVsMak = useMemo(
    () => faturaDraftsVsMakLines(faturaLineDrafts, selectedReceiptLines),
    [faturaLineDrafts, selectedReceiptLines],
  );

  const faturaVsMakCounts = useMemo(() => {
    let miktar = 0;
    let fiyat = 0;
    let kdv = 0;
    let otv = 0;
    for (const fl of Object.values(faturaVsMak.byLineId)) {
      if (fl.qty) miktar++;
      if (fl.price) fiyat++;
      if (fl.vat) kdv++;
      if (fl.otv) otv++;
    }
    return { miktar, fiyat, kdv, otv };
  }, [faturaVsMak.byLineId]);

  const makSapmaHintPill =
    'rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900';
  const makDisiHintPill =
    'rounded bg-slate-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800';

  const makPickerDisabled = (receiptsLoading && postedReceipts.length === 0) || alreadyRegistered;

  const openMakMultiPicker = useCallback(() => {
    if (makPickerDisabled) return;
    setMakDraftIds(selectedMakIds);
    setMakMultiQuery('');
    setMakMultiPickerOpen(true);
  }, [makPickerDisabled, selectedMakIds]);

  const draftAnchorReceipt = useMemo(
    () => postedReceipts.find((r) => r.id === makDraftIds[0]) ?? null,
    [postedReceipts, makDraftIds],
  );

  const makMultiPickerRows = useMemo(() => {
    const q = makMultiQuery.trim().toLowerCase();
    const anchor = draftAnchorReceipt;
    const anchorBranch = anchor ? singleReceiptBranchId(anchor, warehouseById) : null;
    return postedReceipts.filter((r) => {
      const draftSelected = makDraftIds.includes(r.id);
      if (!draftSelected && (r.supplier_purchase_invoice_no ?? '').trim()) return false;
      /* Siparişsiz (serbest) MAK'lar fatura akışında seçilemez — tüm satırlar SAS'a bağsızsa hariç tut. */
      if (!draftSelected) {
        const lines = r.lines ?? [];
        if (lines.length > 0 && lines.every((ln) => !ln.purchase_order_line_id)) return false;
      }
      if (
        anchor &&
        !draftSelected &&
        (r.partner_id !== anchor.partner_id ||
          (r.currency_code || 'TRY').trim().toUpperCase() !== (anchor.currency_code || 'TRY').trim().toUpperCase())
      ) {
        return false;
      }
      if (anchor && !draftSelected && anchorBranch) {
        const br = singleReceiptBranchId(r, warehouseById);
        if (br && br !== anchorBranch) return false;
      }
      if (!q) return true;
      const blob = [
        r.document_no ?? '',
        r.receipt_date ?? '',
        r.partner_id ?? '',
        partnerLabel(r.partner_id, suppliers),
        r.currency_code ?? '',
      ].join(' ').toLowerCase();
      return blob.includes(q);
    });
  }, [draftAnchorReceipt, makDraftIds, makMultiQuery, postedReceipts, suppliers, warehouseById]);

  const toggleDraftMak = useCallback((id: string) => {
    setMakDraftIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const applyMakMultiSelection = useCallback(() => {
    setSelectedMakIds(makDraftIds);
    setMakRef(makDraftIds[makDraftIds.length - 1] ?? '');
    setMakMultiPickerOpen(false);
  }, [makDraftIds]);

  const removeSelectedMak = useCallback((id: string) => {
    setSelectedMakIds((prev) => {
      const next = prev.filter((x) => x !== id);
      setMakRef(next[next.length - 1] ?? '');
      return next;
    });
  }, []);

  const currencyOptions = useMemo(
    () => [
      { value: 'TRY', title: 'TRY', subtitle: 'Türk lirası' },
      { value: 'USD', title: 'USD', subtitle: 'ABD doları' },
      { value: 'EUR', title: 'EUR', subtitle: 'Euro' },
    ],
    [],
  );

  const materialsForReceipt = useMemo(
    () => materials.filter(isProcurementMaterialSelectable),
    [materials],
  );

  const materialById = useMemo(() => {
    const m = new Map<string, MaterialResponse>();
    for (const mat of materials) m.set(mat.id, mat);
    return m;
  }, [materials]);

  const unitById = useMemo(() => {
    const m = new Map<string, UnitOfMeasureResponse>();
    for (const u of units) m.set(u.id, u);
    return m;
  }, [units]);

  const unitProcurementOptions = useMemo(
    () =>
      units.map((u) => ({
        value: u.id,
        title: u.code,
        subtitle: (u.name || '').trim() || u.code,
      })),
    [units],
  );

  const materialProcurementOptions = useMemo(() => {
    const row = (m: MaterialResponse): ProcurementSelectOption => ({
      value: m.id,
      prefix: m.material_number,
      title: m.name,
      subtitle:
        m.bundle_type === 'STATIC'
          ? `${materialTypeLabel(m.material_type ?? '')} · paket`
          : materialTypeLabel(m.material_type ?? ''),
    });
    const byId = new Map<string, ProcurementSelectOption>();
    for (const m of materialsForReceipt) {
      if (!materialMatchesProcurementCurrency(m, currency)) continue;
      byId.set(m.id, row(m));
    }
    for (const d of faturaLineDrafts) {
      const mid = d.materialId?.trim();
      if (!mid || byId.has(mid)) continue;
      const found = materials.find((x) => x.id === mid);
      if (found) byId.set(found.id, row(found));
    }
    return Array.from(byId.values());
  }, [materialsForReceipt, materials, faturaLineDrafts, currency]);

  const docTypeOptions = useMemo(
    () => [
      { value: 'efatura', title: 'e-Fatura', subtitle: 'Elektronik' },
      { value: 'earsiv', title: 'e-Arşiv', subtitle: 'Elektronik arşiv' },
      { value: 'paper', title: 'Kağıt', subtitle: 'Basılı belge' },
      { value: 'irsaliyeli', title: 'İrsaliyeli', subtitle: 'Teslimat belgeli' },
    ],
    [],
  );

  /** Önizleme / cari fiş: düzenlenen kalem taslaklarından (kayıtta API’ye gönderilir). */
  const makTaxTotals = useMemo(() => {
    if (!faturaLineDrafts.length) return { net: 0, vat: 0, otv: 0, gross: 0 };
    let net = 0;
    let vat = 0;
    let otv = 0;
    for (const d of faturaLineDrafts) {
      const q = parseNum(d.quantity) ?? 0;
      const p = parseNum(d.unit_price) ?? 0;
      const n = q * p;
      const vp = (parseNum(d.vat_rate_percent) ?? 0) / 100;
      const ep = (parseNum(d.additional_tax_rate_percent) ?? 0) / 100;
      net += n;
      vat += n * vp;
      otv += n * ep;
    }
    return { net, vat, otv, gross: net + vat + otv };
  }, [faturaLineDrafts]);

  /** Eski hesap (mal kabul ham verisi); taslak boşken yan panel — pratikte taslak MAK ile dolar. */
  const makTaxTotalsFromReceipt = useMemo(() => {
    if (!selectedReceiptLines.length) return { net: 0, vat: 0, otv: 0, gross: 0 };
    let net = 0;
    let vat = 0;
    let otv = 0;
    for (const l of selectedReceiptLines) {
      const n = Number(l.line_amount) || 0;
      const vp = (Number(l.vat_rate_percent) || 0) / 100;
      const ep = (Number(l.additional_tax_rate_percent) || 0) / 100;
      net += n;
      vat += n * vp;
      otv += n * ep;
    }
    return { net, vat, otv, gross: net + vat + otv };
  }, [selectedReceiptLines]);

  const displayTotals = useMemo(
    () => (faturaLineDrafts.length > 0 ? makTaxTotals : makTaxTotalsFromReceipt),
    [faturaLineDrafts.length, makTaxTotals, makTaxTotalsFromReceipt],
  );

  const makDisplayCurrency = selectedReceipt?.currency_code?.trim() || 'TRY';

  const supplierReadonlyText = selectedMakIds.length === 0
    ? 'MAK seçildiğinde görüntülenir.'
    : partnerId
      ? partnerLabel(partnerId, suppliers)
      : 'Seçilen MAK’ta tedarikçi tanımlı değil.';

  const faturaLinesOk = useMemo(() => {
    if (!selectedMakIds.length || !selectedReceiptLines.length) return false;
    if (!makLineSetMatches) return false;
    for (const d of faturaLineDrafts) {
      const q = parseNum(d.quantity) ?? 0;
      const p = parseNum(d.unit_price) ?? 0;
      if (q <= 0 || p < 0) return false;
      if (q * p <= 1e-9) return false;
      if (d.receiptLineId == null || String(d.receiptLineId).trim() === '') return false;
    }
    return true;
  }, [selectedMakIds.length, selectedReceiptLines.length, faturaLineDrafts, makLineSetMatches]);

  const completionChecks = useMemo(
    () =>
      [
        { ok: Boolean(selectedMakIds.length && selectedReceipt), label: 'MAK seçildi' },
        { ok: Boolean(partnerId), label: 'Tedarikçi tanımlı' },
        { ok: Boolean(invoiceDate.trim() && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate.trim())), label: 'Belge tarihi geçerli' },
        { ok: Boolean(invoiceNo.trim()), label: 'Fatura numarası girildi' },
        {
          ok: makLineSetMatches,
          label: 'MAK satırları tablo ile eşleşiyor',
        },
        { ok: faturaLinesOk, label: 'Kalem doğrulaması tamam' },
      ] as const,
    [selectedMakIds.length, selectedReceipt, partnerId, invoiceDate, invoiceNo, faturaLinesOk, makLineSetMatches],
  );

  const canRegister = useMemo(
    () => completionChecks.every((c) => c.ok) && !alreadyRegistered,
    [completionChecks, alreadyRegistered],
  );

  const buildRegisterLinePayload = useCallback(() => {
    return faturaLineDrafts.map((d) => {
      const q = parseNum(d.quantity) ?? 0;
      const p = parseNum(d.unit_price) ?? 0;
      const net = q * p;
      const rid = d.receiptLineId?.trim() ?? '';
      return {
        receipt_line_id: rid.length ? rid : null,
        unit_price: Math.round(p * 10000) / 10000,
        line_amount: Math.round(net * 100) / 100,
        vat_rate_percent: Number(d.vat_rate_percent) || 0,
        additional_tax_rate_percent: Number(d.additional_tax_rate_percent) || 0,
      };
    });
  }, [faturaLineDrafts]);

  const executeRegister = useCallback(async () => {
    setRegisterConfirmOpen(false);
    const primaryMakId = selectedMakIds[0] ?? '';
    if (!primaryMakId || !selectedReceipt || !canRegister) return;
    setSaveError('');
    setSaveMsg('');
    setSaving(true);
    try {
      // Procurement formundaki docType radio değerini backend SupplierInvoiceDocKind enum'una map et.
      const docKindMap: Record<string, 'E_INVOICE' | 'E_ARCHIVE' | 'PAPER' | 'DELIVERY_NOTE'> = {
        efatura: 'E_INVOICE',
        earsiv: 'E_ARCHIVE',
        paper: 'PAPER',
        irsaliyeli: 'DELIVERY_NOTE',
      };
      const mappedDocKind = docKindMap[docType] ?? null;
      const ptd = Number.parseInt(paymentTerms, 10);
      const paymentTermDays = Number.isFinite(ptd) && ptd >= 0 ? ptd : null;
      const due = dueDate.trim();
      const updated = await registerSupplierPurchaseInvoice(primaryMakId, {
        supplier_purchase_invoice_no: invoiceNo.trim(),
        invoice_date: invoiceDate.trim(),
        receipt_ids: selectedMakIds,
        lines: buildRegisterLinePayload(),
        supplier_invoice_doc_kind: mappedDocKind,
        payment_term_days: paymentTermDays,
        due_date: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
      });
      setPostedReceipts((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setSaveMsg('Kayıt tamamlandı; cari fiş oluşturuldu.');
      router.replace(PROCUREMENT_FATURA_LISTE_HREF);
    } catch (e) {
      setSaveError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setSaving(false);
    }
  }, [
    selectedMakIds,
    selectedReceipt,
    canRegister,
    invoiceNo,
    invoiceDate,
    router,
    buildRegisterLinePayload,
    docType,
    paymentTerms,
    dueDate,
  ]);

  const onRemoveRegistration = useCallback(async () => {
    const primaryMakId = selectedReceipt?.supplier_purchase_invoice_primary_receipt_id || selectedMakIds[0] || '';
    if (!primaryMakId || !selectedReceipt) return;
    if (!String(selectedReceipt.supplier_purchase_invoice_no ?? '').trim()) return;
    setSaveError('');
    setSaveMsg('');
    setRemovingInvoice(true);
    try {
      const updated = await deleteSupplierPurchaseInvoice(primaryMakId);
      setPostedReceipts((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setSaveMsg('Fatura kaydı kaldırıldı.');
      setRemoveInvoiceConfirmOpen(false);
    } catch (e) {
      setSaveError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setRemovingInvoice(false);
    }
  }, [selectedMakIds, selectedReceipt]);

  useEffect(() => {
    setSaveError('');
    setSaveMsg('');
    setInvoiceNo('');
  }, [makRef]);

  useEffect(() => {
    skipMakUyumsuzGuardRef.current = false;
  }, [makRef]);

  useEffect(() => {
    if (!faturaVsMak.uyumsuz) skipMakUyumsuzGuardRef.current = false;
  }, [faturaVsMak.uyumsuz]);

  useEffect(() => {
    if (!makLineSetMatches) skipMakUyumsuzGuardRef.current = false;
  }, [makLineSetMatches]);

  // Kayıtlı bir fatura görüntüleniyorsa formdaki "Belge tarihi" / "Fatura no" alanlarını
  // DB'den hidrate et. Aksi halde form default değerleri (bugünün tarihi, boş no) gösterir
  // ve liste ile form arasında tutarsız tarih oluşur. Belge tarihi için liste ile aynı
  // fallback uygulanır: supplier_invoice_date > receipt_date (eski kayıtlarda fallback).
  useEffect(() => {
    if (!selectedReceipt) return;
    const no = (selectedReceipt.supplier_purchase_invoice_no ?? '').trim();
    if (!no) return;
    setInvoiceNo(no);
    const candidate =
      (selectedReceipt.supplier_invoice_date && String(selectedReceipt.supplier_invoice_date)) ||
      (selectedReceipt.receipt_date && String(selectedReceipt.receipt_date)) ||
      '';
    const k = candidate.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(k)) setInvoiceDate(k);
  }, [
    selectedReceipt,
  ]);

  if (!can) {
    return (
      <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] p-6 text-sm text-[var(--pr-ink-2)]">
        Bu işlem için tedarikçi faturası giriş yetkisi gerekir.
      </div>
    );
  }

  const registerActionDisabled = saving || alreadyRegistered || !canRegister;
  const onRegisterClick = () => {
    if (makLineSetMatches && faturaVsMak.uyumsuz && !skipMakUyumsuzGuardRef.current) {
      setMakUyumsuzConfirmOpen(true);
      return;
    }
    setRegisterConfirmOpen(true);
  };

  const renderActions = (placement: 'banner' | 'panel'): ReactNode[] => {
    const onBanner = placement === 'banner';
    const nodes: ReactNode[] = [];
    if (alreadyRegistered && makRef && selectedReceipt) {
      nodes.push(
        <button
          key="kaldir"
          type="button"
          style={{
            ...prmBtnStyle(onBanner ? 'bannerSecondary' : 'danger', 'md'),
            opacity: removingInvoice ? 0.6 : 1,
          }}
          disabled={removingInvoice}
          onClick={() => setRemoveInvoiceConfirmOpen(true)}
          title="Cari fişi iptal eder ve fatura no’yu siler; mal kabul stokta kalır."
        >
          {removingInvoice ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          )}
          {removingInvoice ? 'Kaldırılıyor…' : 'Fatura kaydını kaldır'}
        </button>,
      );
    }
    nodes.push(
      <button
        key="kaydet"
        type="button"
        style={{
          ...prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md'),
          opacity: registerActionDisabled ? 0.55 : 1,
        }}
        disabled={registerActionDisabled}
        title={
          alreadyRegistered
            ? 'Bu mal kabul için tedarikçi faturası zaten kaydedildi.'
            : !canRegister
              ? 'Mal kabul, tedarikçi, fatura no, tarih ve geçerli kalemler gerekir.'
              : makLineSetMatches && faturaVsMak.uyumsuz && !skipMakUyumsuzGuardRef.current
                ? 'Mal kabulden değer sapması nedeniyle önce uyarı onayı istenir.'
                : 'Satın alma faturası kaydı için onay penceresini açar'
        }
        onClick={onRegisterClick}
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} aria-hidden />
        ) : (
          <Send className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        )}
        {alreadyRegistered ? 'Kaydedildi' : saving ? 'Kaydediliyor…' : 'Faturayı kaydet'}
      </button>,
    );
    return nodes;
  };

  const bannerTitle = alreadyRegistered ? 'Tedarikçi alış faturası' : 'Yeni tedarikçi alış faturası';
  const bannerDesc = alreadyRegistered
    ? 'Bu tedarikçi faturası kaydı salt okunur olarak görüntülenmektedir. Bağlı mal kabul ve kalemler referans amaçlıdır.'
    : 'Kesinleşmiş mal kabul belgesini seçtikten sonra fatura başlığı ile kalem fiyat ve vergilerini tamamlayın. Zorunlu alanları doldurarak faturayı kaydedebilirsiniz.';

  return (
    <div className="prm-root" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 12 }}>
      {/* Üst gezinme */}
      <div>
        <Link href={PROCUREMENT_FATURA_LISTE_HREF} style={prmBtnStyle('ghost', 'sm')}>
          <ArrowLeft className="h-3.5 w-3.5" />
          Belge listesine dön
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
              Satınalma · {alreadyRegistered ? 'Fatura' : 'Yeni Fatura'}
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
              {bannerDesc}{' '}
              <Link
                href={PROCUREMENT_MAK_LISTE_HREF}
                style={{ color: '#fff', fontWeight: 600, textDecoration: 'underline' }}
              >
                Mal kabul belgeleri
              </Link>
              .
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>{renderActions('banner')}</div>
        </div>
      </div>

      {saveMsg ? (
        <div
          style={{
            borderRadius: 10,
            border: '1px solid rgba(16,185,129,0.4)',
            background: 'rgba(209,250,229,0.6)',
            padding: '10px 14px',
            fontSize: 13,
            color: '#065f46',
          }}
          role="status"
        >
          {saveMsg}
        </div>
      ) : null}
      {receiptsLoading && postedReceipts.length === 0 ? (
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
          Veriler yükleniyor…
        </div>
      ) : (
        <div className="prm-layout">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <PrmFormCard
                title="Üst Bilgiler"
                subtitle={
                  alreadyRegistered
                    ? 'Salt okunur görünüm; bağlı mal kabul kalemleri referans amaçlıdır.'
                    : 'Fatura kesinleşmiş bir mal kabule dayanır; tedarikçi ve kalemler MAK üzerinden gelir.'
                }
                icon={<FileText className="h-[15px] w-[15px]" strokeWidth={2} />}
                right={<span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>Genel bilgiler</span>}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="prm-bilgi-grid">
                    <div style={{ minWidth: 0, gridColumn: '1 / -1' }}>
                      <PrmField
                        label={
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                            Mal kabul (çoklu)
                          </span>
                        }
                      >
                      <button
                        type="button"
                        style={{
                          ...prmInput,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          height: 44,
                          cursor: makPickerDisabled ? 'not-allowed' : 'pointer',
                          opacity: makPickerDisabled ? 0.65 : 1,
                          textAlign: 'left',
                        }}
                        onClick={openMakMultiPicker}
                        disabled={makPickerDisabled}
                        aria-label="Çoklu mal kabul seçimi aç"
                      >
                        <span style={{ minWidth: 0 }}>
                          <span
                            style={{
                              display: 'block',
                              fontWeight: 600,
                              fontSize: 13,
                              color: 'var(--pm-ink)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {selectedReceipts.length > 0
                              ? `${selectedReceipts.length} mal kabul seçildi`
                              : 'Çoklu MAK seç'}
                          </span>
                          <span style={{ display: 'block', fontSize: 11, color: 'var(--pm-ink-3)' }}>
                            MAK seçim listesini açın
                          </span>
                        </span>
                        <span
                          style={{
                            marginLeft: 12,
                            display: 'inline-flex',
                            flexShrink: 0,
                            alignItems: 'center',
                            gap: 6,
                            borderRadius: 8,
                            background: 'var(--pm-primary)',
                            color: '#fff',
                            padding: '5px 10px',
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          <ListChecks className="h-3.5 w-3.5" aria-hidden />
                          Seç
                        </span>
                      </button>
                      {selectedReceipts.length > 0 ? (
                        <div className="mt-2 flex max-h-[min(34vh,13rem)] flex-col overflow-hidden rounded-xl border border-[var(--pr-line)] bg-white shadow-sm">
                          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pr-line)]/80 bg-[var(--pr-paper)] px-2.5 py-1.5">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--pr-ink-2)]">
                              Seçilen mal kabuller
                            </div>
                            <div className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-900">
                              {selectedReceipts.length} MAK
                            </div>
                          </div>
                          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                            <div className="space-y-1.5">
                            {selectedReceipts.map((r, idx) => {
                              const label = r.document_no?.trim() || r.id.slice(0, 8);
                              const lineCount = r.lines?.length ?? 0;
                              return (
                                <div
                                  key={r.id}
                                  className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-2.5 py-1.5 text-[11px] text-sky-950"
                                  title={partnerLabel(r.partner_id, suppliers)}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 font-bold">
                                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[9px] text-white">
                                        {idx + 1}
                                      </span>
                                      <span className="pr-mono truncate">{label}</span>
                                    </div>
                                    <div className="mt-0.5 text-[10px] font-medium text-sky-800">
                                      {receiptDateDisplay(r.receipt_date)} · {lineCount} satır
                                    </div>
                                  </div>
                                  {!alreadyRegistered ? (
                                    <button
                                      type="button"
                                      className="shrink-0 rounded-md border border-sky-200 bg-white px-2 py-1 text-[10px] font-bold text-sky-800 hover:border-sky-300 hover:bg-sky-50"
                                      onClick={() => removeSelectedMak(r.id)}
                                      aria-label={`${label} seçimini kaldır`}
                                    >
                                      Kaldır
                                    </button>
                                  ) : null}
                                </div>
                              );
                            })}
                            </div>
                          </div>
                        </div>
                      ) : null}
                      </PrmField>
                    </div>

                    <PrmField
                      label={
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                          Tedarikçi
                        </span>
                      }
                      gridColumn="1 / -1"
                    >
                      <input
                        id="inv-supplier-ro"
                        type="text"
                        readOnly
                        title={supplierReadonlyText}
                        value={supplierReadonlyText}
                        aria-readonly="true"
                        style={{
                          ...prmInput,
                          background: '#f1f5f9',
                          color: 'var(--pm-ink-3)',
                          cursor: 'not-allowed',
                          textOverflow: 'ellipsis',
                        }}
                      />
                      <SupplierVoucherBalancePanel partnerId={partnerId} procShell />
                    </PrmField>

                    <PrmField
                      label={
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                          Fatura numarası
                        </span>
                      }
                      hint="Resmi fatura numarası."
                    >
                      <input
                        id="inv-no"
                        type="text"
                        value={invoiceNo}
                        onChange={(e) => setInvoiceNo(e.target.value)}
                        placeholder="Seri / sıra no"
                        readOnly={alreadyRegistered || makGateLocked}
                        disabled={alreadyRegistered || makGateLocked}
                        style={{ ...prmInput, opacity: alreadyRegistered || makGateLocked ? 0.6 : 1 }}
                      />
                    </PrmField>

                    <PrmField
                      label={
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                          Fatura belge türü
                        </span>
                      }
                    >
                      <ProcurementSearchableSelect
                        value={docType}
                        onChange={setDocType}
                        options={docTypeOptions}
                        placeholder="Tür seçin"
                        searchPlaceholder="Belge türü ara…"
                        searchHelp="Tür adı veya kısaltma yazın; liste daralır."
                        presentation="modal"
                        modalTitle="Fatura belge türü"
                        modalSubtitle="e-Fatura, e-Arşiv veya kağıt belge türü."
                        aria-label="Fatura belge türü"
                        className="w-full min-w-0"
                        disabled={alreadyRegistered || makGateLocked}
                      />
                    </PrmField>

                    <PrmField label="Fatura tarihi" hint="Faturanın belge tarihi; KDV ve muhasebe dönemi buna bağlanır.">
                      <input
                        id="inv-date"
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        readOnly={alreadyRegistered || makGateLocked}
                        disabled={alreadyRegistered || makGateLocked}
                        style={{ ...prmInput, opacity: alreadyRegistered || makGateLocked ? 0.6 : 1 }}
                      />
                    </PrmField>

                    <PrmField
                      label="Vade tarihi"
                      hint="Belge tarihi ve vade günü ile hesaplanır; belge tarihi veya ödeme koşulu değişince güncellenir. Gerekirse el ile düzenlenebilir."
                    >
                      <input
                        id="inv-due"
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        readOnly={alreadyRegistered || makGateLocked}
                        disabled={alreadyRegistered || makGateLocked}
                        style={{ ...prmInput, opacity: alreadyRegistered || makGateLocked ? 0.6 : 1 }}
                      />
                    </PrmField>

                    <PrmField label="Para birimi" hint="MAK ile gelir.">
                      <ProcurementSearchableSelect
                        value={currency}
                        onChange={setCurrency}
                        options={currencyOptions}
                        placeholder="Para…"
                        searchPlaceholder="Para birimi ara…"
                        aria-label="Para birimi"
                        disabled={Boolean(makRef && selectedReceipt) || alreadyRegistered || makGateLocked}
                        searchHelp={
                          makRef && selectedReceipt
                            ? 'MAK para birimi (salt süzme).'
                            : 'Önce MAK seçin.'
                        }
                        presentation="modal"
                        modalTitle="Para birimi"
                        modalSubtitle="Para birimi seçimi."
                        modalTriggerIcon="chevron"
                        compact
                        className="w-full min-w-0"
                      />
                    </PrmField>

                    <PrmField
                      label="Ödeme koşulu (gün)"
                      hint={
                        alreadyRegistered
                          ? 'Kayıtlı belgede salt okunur.'
                          : supplierDefaultPaymentTermDays != null
                            ? `Cari varsayılan ${supplierDefaultPaymentTermDays} gün; farklı değer girebilirsiniz.`
                            : 'Peşin: 0 gün. Vade = belge tarihi + gün.'
                      }
                    >
                      <input
                        id="inv-pay"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={paymentTerms}
                        onChange={(e) => setPaymentTerms(e.target.value.replace(/\D/g, ''))}
                        placeholder="Örn. 30"
                        aria-label="Ödeme koşulu gün sayısı"
                        disabled={alreadyRegistered || makGateLocked}
                        style={{ ...prmInput, opacity: alreadyRegistered || makGateLocked ? 0.6 : 1 }}
                      />
                    </PrmField>
                  </div>
                </div>
              </PrmFormCard>

              <PrmFormCard
                title="Fatura Kalemleri"
                subtitle="Miktar MAK’tan salt okunur; birim fiyat ve vergi tabloda düzenlenir."
                icon={<ListChecks className="h-[15px] w-[15px]" strokeWidth={2} />}
                right={
                  faturaLineDrafts.length > 0 ? (
                    <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                      {faturaLineDrafts.length} kalem
                    </span>
                  ) : null
                }
              >
                <div>
                  {!selectedMakIds.length || !selectedReceiptLines.length ? (
                    <p style={{ padding: '24px 0', textAlign: 'center', fontSize: 12, color: 'var(--pm-ink-3)' }}>
                      Mal kabul seçildiğinde kalemler burada listelenir.
                    </p>
                  ) : (
                    <>
                      {faturaLineDrafts.length > 8 ? (
                        <div
                          style={{
                            marginBottom: 12,
                            borderRadius: 8,
                            border: '1px solid rgba(56,189,248,0.4)',
                            background: 'rgba(240,249,255,0.85)',
                            padding: '10px 12px',
                            fontSize: 12,
                            fontWeight: 600,
                            color: '#0c4a6e',
                          }}
                        >
                          Çok sayıda kalem — tabloda kaydırın.
                        </div>
                      ) : null}
                      {!alreadyRegistered && !makLineSetMatches ? (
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
                            <p style={{ fontWeight: 600, color: 'var(--pm-ink)' }}>MAK ile tablo eşleşmiyor</p>
                            <p style={{ marginTop: 4, color: 'var(--pm-ink-2)' }}>
                              Kayıt için her MAK satırı tabloda yalnızca bir kez olmalıdır. MAK seçimini güncelleyin.
                            </p>
                          </div>
                        </div>
                      ) : null}
                      {makLineSetMatches && faturaVsMak.uyumsuz && !alreadyRegistered ? (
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
                            <p style={{ fontWeight: 600, color: 'var(--pm-ink)' }}>MAK ile tutar / oran farkı</p>
                            <p style={{ marginTop: 4, color: 'var(--pm-ink-2)' }}>
                              Tablodaki birim fiyat veya vergi oranları kesin MAK ile örtüşmüyor.
                              {faturaVsMakCounts.miktar ? (
                                <span style={{ marginLeft: 4 }}>
                                  {faturaVsMakCounts.miktar} satırda miktar farkı
                                  {faturaVsMakCounts.fiyat || faturaVsMakCounts.kdv || faturaVsMakCounts.otv
                                    ? ';'
                                    : '.'}
                                </span>
                              ) : null}
                              {faturaVsMakCounts.fiyat ? (
                                <span style={{ marginLeft: 4 }}>
                                  {faturaVsMakCounts.fiyat} satırda birim fiyat farkı
                                  {faturaVsMakCounts.kdv || faturaVsMakCounts.otv ? ';' : '.'}
                                </span>
                              ) : null}
                              {faturaVsMakCounts.kdv ? (
                                <span style={{ marginLeft: 4 }}>
                                  {faturaVsMakCounts.kdv} satırda KDV farkı
                                  {faturaVsMakCounts.otv ? ';' : '.'}
                                </span>
                              ) : null}
                              {faturaVsMakCounts.otv ? (
                                <span style={{ marginLeft: 4 }}>{faturaVsMakCounts.otv} satırda ÖTV farkı.</span>
                              ) : null}{' '}
                              Cari fiş tablodaki matrah ve oranlara göre oluşur; kayıt öncesi onay istenir.
                            </p>
                          </div>
                        </div>
                      ) : makLineSetMatches && faturaLineDrafts.length > 0 && !alreadyRegistered ? (
                        <p style={{ marginBottom: 12, fontSize: 12, color: 'var(--pm-ink-2)' }}>
                          MAK satır sayısı ile uyumlu. Birim fiyat ve vergileri faturaya göre güncelleyebilirsiniz.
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
                                {['#', 'Malzeme', 'Birim', 'Miktar', 'B. Fiyat', 'Net', 'KDV %', 'ÖTV %', 'Satır Toplam'].map(
                                  (h, i) => (
                                    <th
                                      key={i}
                                      style={{
                                        textAlign:
                                          i >= 3 && i <= 8 ? 'right' : i === 0 || i === 2 ? 'center' : 'left',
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
                              {faturaLineDrafts.map((d, idx) => {
                                const displayLineNo = idx + 1;
                                const q = parseNum(d.quantity) ?? 0;
                                const p = parseNum(d.unit_price) ?? 0;
                                const net = q * p;
                                const vp = (parseNum(d.vat_rate_percent) ?? 0) / 100;
                                const ep = (parseNum(d.additional_tax_rate_percent) ?? 0) / 100;
                                const vatAmount = net * vp;
                                const otvAmount = net * ep;
                                const g = net + vatAmount + otvAmount;
                                const vatOpts = buildVatSelectOptions(vatRateOptions, d.vat_rate_percent);
                                const vatKeySel = canonicalVatRateKey(d.vat_rate_percent);
                                const vatRowTitle =
                                  vatOpts.find((o) => canonicalVatRateKey(o.rate_percent) === vatKeySel)?.label ?? '';
                                const isMakLinked = d.receiptLineId != null && String(d.receiptLineId).trim() !== '';
                                const sapmaKey = isMakLinked ? String(d.receiptLineId) : '';
                                const sapma = sapmaKey ? faturaVsMak.byLineId[sapmaKey] : undefined;
                                const rowSapma =
                                  makLineSetMatches && sapma && (sapma.qty || sapma.price || sapma.vat || sapma.otv);
                                const sourceMak = d.receiptId
                                  ? selectedReceipts.find((r) => r.id === d.receiptId)
                                  : null;
                                const sourceMakLabel =
                                  sourceMak?.document_no?.trim() || sourceMak?.id.slice(0, 8) || '';
                                const sourceHdrLoc = faturaLineLocationSummary(
                                  d.branch_id ?? null,
                                  d.warehouse_id ?? null,
                                  warehouseById,
                                  branchById,
                                );
                                const rowHighlight = Boolean(rowSapma);
                                const cellTd: CSSProperties = {
                                  padding: '6px 8px',
                                  borderBottom: '1px solid var(--pm-border-soft)',
                                  background: !isMakLinked
                                    ? 'rgba(241,245,249,0.4)'
                                    : rowHighlight
                                      ? 'rgba(254,243,199,0.4)'
                                      : undefined,
                                  verticalAlign: 'middle',
                                };
                                return (
                                  <Fragment key={d.rowKey}>
                                    <tr>
                                      <td style={{ ...cellTd, textAlign: 'center', width: 40 }}>
                                        <span
                                          style={{
                                            fontSize: 12,
                                            fontWeight: 600,
                                            color: 'var(--pm-ink-3)',
                                            fontVariantNumeric: 'tabular-nums',
                                          }}
                                        >
                                          {displayLineNo}
                                        </span>
                                      </td>
                                      <td style={{ ...cellTd, minWidth: 200 }}>
                                        <ProcurementSearchableSelect
                                          value={d.materialId}
                                          onChange={(mid) => {
                                            if (isMakLinked) return;
                                            const mat = materialById.get(mid);
                                            const uom =
                                              mat?.purchase_unit_of_measure_id?.trim() ||
                                              mat?.base_unit_of_measure_id ||
                                              '';
                                            updateFaturaLine(d.rowKey, {
                                              materialId: mid,
                                              unitOfMeasureId: uom,
                                              ...faturaTaxFromMaterial(mat),
                                            });
                                          }}
                                          options={materialProcurementOptions}
                                          placeholder="Malzeme seçiniz"
                                          searchPlaceholder="Malzeme numarası, adı veya türü…"
                                          disabled={alreadyRegistered || isMakLinked}
                                          allowEmpty
                                          emptyLabel="Malzeme atanmadı"
                                          debounceMs={120}
                                          searchHelp="Kod, ad veya tür ile süzün."
                                          presentation="modal"
                                          modalTitle="Fatura satırı malzeme"
                                          modalSubtitle="Satır malzemesi."
                                          triggerAppearance="picker"
                                          aria-label={`Satır ${displayLineNo} malzeme`}
                                          className="w-full min-w-0 max-w-full"
                                          compact
                                        />
                                        {sourceMakLabel ? (
                                          <div
                                            style={{
                                              marginTop: 4,
                                              fontSize: 10,
                                              fontWeight: 600,
                                              color: 'var(--pm-ink-3)',
                                            }}
                                          >
                                            MAK: <span className="pr-mono">{sourceMakLabel}</span>
                                            {sourceHdrLoc ? (
                                              <>
                                                {' '}
                                                · Şube / depo: <span>{sourceHdrLoc}</span>
                                              </>
                                            ) : null}
                                          </div>
                                        ) : null}
                                      </td>
                                      <td style={{ ...cellTd, minWidth: 120 }}>
                                        {isMakLinked ? (
                                          <span
                                            style={{
                                              display: 'block',
                                              textAlign: 'center',
                                              fontSize: 12,
                                              fontWeight: 600,
                                              color:
                                                d.materialId && d.unitOfMeasureId
                                                  ? 'var(--pm-ink-2)'
                                                  : 'var(--pm-ink-4)',
                                              fontVariantNumeric: 'tabular-nums',
                                            }}
                                            title="Mal kabul satırı ölçü birimi"
                                          >
                                            {d.materialId && d.unitOfMeasureId
                                              ? unitById.get(d.unitOfMeasureId)?.code ?? '—'
                                              : '—'}
                                          </span>
                                        ) : (
                                          <ProcurementSearchableSelect
                                            value={d.unitOfMeasureId}
                                            onChange={(uid) =>
                                              updateFaturaLine(d.rowKey, { unitOfMeasureId: uid })
                                            }
                                            options={unitProcurementOptions}
                                            placeholder="Birim"
                                            searchPlaceholder="Kod veya ad…"
                                            allowEmpty
                                            emptyLabel="—"
                                            disabled={alreadyRegistered}
                                            debounceMs={120}
                                            searchHelp="Birim kodu veya adı; yazdıkça süzülür."
                                            presentation="modal"
                                            modalTitle="Ölçü birimi"
                                            modalSubtitle="Fatura satırında kullanılacak ölçü birimini arayın."
                                            triggerAppearance="picker"
                                            aria-label={`Satır ${displayLineNo} ölçü birimi`}
                                            className="w-full min-w-0"
                                            compact
                                          />
                                        )}
                                      </td>
                                      <td style={{ ...cellTd, width: 96 }}>
                                        <input
                                          type="text"
                                          readOnly
                                          tabIndex={-1}
                                          disabled={alreadyRegistered}
                                          value={d.quantity}
                                          title="Miktar mal kabul satırından gelir ve faturada değiştirilemez"
                                          aria-label={`Satır ${displayLineNo} miktar`}
                                          style={{
                                            ...prmCellInput,
                                            textAlign: 'right',
                                            fontVariantNumeric: 'tabular-nums',
                                            fontWeight: 600,
                                            background: 'rgba(241,245,249,0.7)',
                                            opacity: 0.85,
                                          }}
                                        />
                                      </td>
                                      <td style={{ ...cellTd, width: 150 }}>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={d.unit_price}
                                          disabled={alreadyRegistered}
                                          onChange={(e) =>
                                            updateFaturaLine(d.rowKey, {
                                              unit_price: sanitizeTrDecimalInput(e.target.value),
                                            })
                                          }
                                          onFocus={(e) => selectAllIfNumericZero(e, d.unit_price)}
                                          onKeyDown={(e) =>
                                            onLoneZeroDigitKeyDown(
                                              e,
                                              d.unit_price,
                                              sanitizeTrDecimalInput,
                                              (next) => updateFaturaLine(d.rowKey, { unit_price: next }),
                                            )
                                          }
                                          onBlur={() =>
                                            updateFaturaLine(d.rowKey, {
                                              unit_price: formatCurrencyLikeInputTr(d.unit_price),
                                            })
                                          }
                                          aria-label={`Satır ${displayLineNo} birim fiyat`}
                                          style={{
                                            ...prmCellInput,
                                            textAlign: 'right',
                                            fontVariantNumeric: 'tabular-nums',
                                            fontWeight: 600,
                                            opacity: alreadyRegistered ? 0.6 : 1,
                                          }}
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
                                        {fmtMoneyTr(net)}
                                      </td>
                                      <td style={{ ...cellTd, width: 110 }}>
                                        <ProcurementSearchableSelect
                                          value={vatKeySel}
                                          onChange={(v) =>
                                            updateFaturaLine(d.rowKey, { vat_rate_percent: v })
                                          }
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
                                          disabled={alreadyRegistered}
                                          debounceMs={0}
                                          triggerTitle={vatRowTitle || undefined}
                                          searchHelp="Standart veya özel KDV oranını arayıp seçin."
                                          presentation="modal"
                                          modalTitle="KDV oranı"
                                          modalSubtitle="Satır için geçerli KDV yüzdesi"
                                          triggerAppearance="picker"
                                          aria-label={`Satır ${displayLineNo} KDV`}
                                          className="w-full min-w-0 max-w-full"
                                          compact
                                          listMaxHeight="min(20rem, 52vh)"
                                        />
                                      </td>
                                      <td style={{ ...cellTd, width: 84 }}>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={d.additional_tax_rate_percent}
                                          disabled={alreadyRegistered}
                                          onChange={(e) =>
                                            updateFaturaLine(d.rowKey, {
                                              additional_tax_rate_percent: sanitizeTrDecimalInput(e.target.value),
                                            })
                                          }
                                          onBlur={() =>
                                            updateFaturaLine(d.rowKey, {
                                              additional_tax_rate_percent: formatDecimal(
                                                d.additional_tax_rate_percent,
                                                2,
                                              ),
                                            })
                                          }
                                          aria-label={`Satır ${displayLineNo} ÖTV`}
                                          style={{
                                            ...prmCellInput,
                                            textAlign: 'right',
                                            fontVariantNumeric: 'tabular-nums',
                                            fontWeight: 600,
                                            opacity: alreadyRegistered ? 0.6 : 1,
                                          }}
                                        />
                                      </td>
                                      <td
                                        style={{
                                          ...cellTd,
                                          width: 120,
                                          textAlign: 'right',
                                          fontSize: 13,
                                          fontWeight: 600,
                                          color: 'var(--pm-primary-strong)',
                                          fontVariantNumeric: 'tabular-nums',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        {fmtMoneyTr(g)}
                                      </td>
                                    </tr>
                                    {!isMakLinked ? (
                                      <tr>
                                        <td
                                          colSpan={9}
                                          style={{
                                            padding: '4px 10px',
                                            borderBottom: '1px solid var(--pm-border-soft)',
                                            background: 'rgba(241,245,249,0.6)',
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
                                            <span className={makDisiHintPill}>MAK satırına bağlı değil</span>
                                            <span style={{ fontSize: 10, color: 'var(--pm-ink-3)' }}>
                                              Ek satır; cari fişe dahil edilir.
                                            </span>
                                          </div>
                                        </td>
                                      </tr>
                                    ) : sapma && rowSapma ? (
                                      <tr>
                                        <td
                                          colSpan={9}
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
                                            {sapma.qty ? (
                                              <span className={makSapmaHintPill}>Miktar MAK ile uyumsuz</span>
                                            ) : null}
                                            {sapma.price ? (
                                              <span className={makSapmaHintPill}>Birim fiyat MAK’tan farklı</span>
                                            ) : null}
                                            {sapma.vat ? (
                                              <span className={makSapmaHintPill}>KDV % MAK’tan farklı</span>
                                            ) : null}
                                            {sapma.otv ? (
                                              <span className={makSapmaHintPill}>ÖTV % MAK’tan farklı</span>
                                            ) : null}
                                          </div>
                                        </td>
                                      </tr>
                                    ) : null}
                                  </Fragment>
                                );
                              })}
                              {faturaLineDrafts.length > 0 ? (
                                <tr
                                  style={{
                                    background: 'rgba(232,244,255,0.5)',
                                    borderTop: '2px solid var(--pm-border)',
                                  }}
                                >
                                  <td
                                    colSpan={5}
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
                                    Toplam (tablo)
                                  </td>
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
                                    {fmtMoneyTr(displayTotals.net)}
                                  </td>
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
                                    <div>KDV {fmtMoneyTr(displayTotals.vat)}</div>
                                    <div>ÖTV {fmtMoneyTr(displayTotals.otv)}</div>
                                  </td>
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
                                    {fmtMoneyTr(displayTotals.gross)}
                                  </td>
                                </tr>
                              ) : null}
                            </tbody>
                          </table>
                        </div>
                      </div>
                      {alreadyRegistered ? (
                        <p style={{ marginTop: 8, fontSize: 11, color: 'var(--pm-ink-3)' }}>
                          Kayıtlı belge; kalemler salt okunur.
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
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
              {/* Fatura Özeti */}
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
                  Fatura Özeti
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
                  Ödenecek (KDV dahil)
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
                  {!makRef
                    ? '—'
                    : receiptsLoading && !selectedReceipt
                      ? '…'
                      : makDisplayCurrency === 'TRY'
                        ? `₺${fmtMoneyTr(displayTotals.gross)}`
                        : `${fmtMoneyTr(displayTotals.gross)} ${makDisplayCurrency}`}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 3 }}>
                  Matrah{' '}
                  {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(displayTotals.net) : '—'}{' '}
                  · KDV{' '}
                  {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(displayTotals.vat) : '—'}{' '}
                  · ÖTV{' '}
                  {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(displayTotals.otv) : '—'}
                </div>
              </div>

              {/* Özet */}
              <PrmSidePanelCard title="Özet" icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <PrmRowKV
                    label="Tedarikçi"
                    value={partnerId ? partnerLabel(partnerId, suppliers) : '—'}
                  />
                  <PrmRowKV label="Para birimi" value={makDisplayCurrency} />
                  <PrmRowKV label="Mal kabul" value={selectedReceipt?.document_no?.trim() || '—'} mono />
                  <PrmRowKV
                    label="SAF no"
                    value={selectedReceipt?.purchase_invoice_document_no?.trim() || '—'}
                    mono
                  />
                  <PrmRowKV
                    label="MAK satırı"
                    value={makRef && selectedReceipt ? `${selectedReceipt.lines?.length ?? 0} satır` : '—'}
                    mono
                  />
                  <PrmRowKV
                    label="İşlem durumu"
                    value={alreadyRegistered ? 'Kayıtlı' : 'Taslak'}
                  />
                </div>
              </PrmSidePanelCard>

              {/* Kontrol Listesi */}
              <PrmSidePanelCard
                title="Kontrol Listesi"
                icon={<ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {completionChecks.map((row) => (
                    <PrmCheckItem key={row.label} ok={row.ok} label={row.label} />
                  ))}
                </div>
              </PrmSidePanelCard>

              {/* Aksiyonlar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{renderActions('panel')}</div>
                {makRef && selectedReceipt ? (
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
                      SAF numarası kayıt ile atanır. Bağlı MAK:{' '}
                      <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                        {selectedReceipt.document_no?.trim() || '—'}
                      </span>
                      .
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
        </div>
      )}
      {makMultiPickerOpen ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="flex max-h-[88vh] min-h-0 w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Çoklu seçim</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">Mal kabul seçimi</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--pr-ink-2)]">
                  İşaretlenen MAK kayıtları aynı faturaya bağlanır.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-600 hover:bg-white hover:text-slate-900"
                onClick={() => setMakMultiPickerOpen(false)}
                aria-label="Çoklu seçim penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
                  <input
                    type="text"
                    value={makMultiQuery}
                    onChange={(e) => setMakMultiQuery(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none ring-sky-500/15 transition focus:border-sky-400 focus:ring-4"
                    placeholder="MAK no, tarih, tedarikçi…"
                    autoFocus
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-sky-100 px-3 py-1.5 text-xs font-bold text-sky-900">
                    {makDraftIds.length} seçildi
                  </span>
                  {makDraftIds.length > 0 ? (
                    <button
                      type="button"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      onClick={() => setMakDraftIds([])}
                    >
                      Temizle
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50/70 p-3">
              {draftAnchorReceipt ? (
                <p className="mb-3 text-[11px] font-medium leading-relaxed text-[var(--pr-ink-2)]">
                  Liste; ilk seçime göre tedarikçi, para birimi ve şube ile sınırlı:{' '}
                  <span className="font-bold text-[var(--pr-ink-2)]">
                    {partnerLabel(draftAnchorReceipt.partner_id, suppliers)} ·{' '}
                    {(draftAnchorReceipt.currency_code || 'TRY').trim()}
                    {(() => {
                      const loc = receiptStockLocationSummary(draftAnchorReceipt, warehouseById, branchById);
                      return loc ? ` · ${loc}` : '';
                    })()}
                  </span>
                </p>
              ) : (
                <p className="mb-3 text-[11px] font-medium leading-relaxed text-[var(--pr-ink-2)]">
                  Önce bir MAK seçin; liste uyumlu belgelerle daralır.
                </p>
              )}
              {makMultiPickerRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-2)]">
                  Uygun MAK bulunamadı.
                </div>
              ) : (
                <div className="grid gap-2">
                  {makMultiPickerRows.map((r) => {
                    const selected = makDraftIds.includes(r.id);
                    const doc = r.document_no?.trim() || r.id.slice(0, 8);
                    const lineCount = r.lines?.length ?? 0;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className={cn(
                          'flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left shadow-sm transition',
                          selected
                            ? 'border-sky-400 bg-sky-50 ring-2 ring-sky-500/15'
                            : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/60',
                        )}
                        onClick={() => toggleDraftMak(r.id)}
                        aria-pressed={selected}
                      >
                        <span
                          className={cn(
                            'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-white',
                            selected ? 'border-sky-600 bg-sky-600' : 'border-slate-300 bg-white',
                          )}
                          aria-hidden
                        >
                          {selected ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="pr-mono font-bold text-[var(--pr-ink)]">{doc}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {lineCount} satır
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {(r.currency_code || 'TRY').trim()}
                            </span>
                          </span>
                          <span className="mt-1 block truncate text-xs text-[var(--pr-ink-2)]">
                            {receiptDateDisplay(r.receipt_date)} · {partnerLabel(r.partner_id, suppliers)}
                          </span>
                        </span>
                        <span className={cn('shrink-0 text-xs font-bold', selected ? 'text-sky-700' : 'text-slate-600')}>
                          {selected ? 'Seçildi' : 'Seç'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-[var(--pr-ink-2)]">
                {makDraftIds.length > 0
                  ? `${makDraftIds.length} MAK tek faturaya bağlanacak.`
                  : 'En az bir MAK seçin.'}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  onClick={() => setMakMultiPickerOpen(false)}
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={applyMakMultiSelection}
                  disabled={makDraftIds.length === 0}
                >
                  Seçilenleri ekle
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <ProcurementConfirmDialog
        open={makUyumsuzConfirmOpen}
        onCancel={() => setMakUyumsuzConfirmOpen(false)}
        onConfirm={() => {
          skipMakUyumsuzGuardRef.current = true;
          setMakUyumsuzConfirmOpen(false);
          setRegisterConfirmOpen(true);
        }}
        tone="warning"
        badge="Mal kabul uyarısı"
        title="Mal kabul satırlarından sapma"
        message={
          'Tablodaki birim fiyat veya vergi oranları kesin MAK ile uyuşmuyor. Cari fiş bu tabloya göre oluşur.\n\nDevam edilsin mi?'
        }
        cancelLabel="Vazgeç"
        confirmLabel="Devam et"
      />
      <ProcurementConfirmDialog
        open={registerConfirmOpen}
        onCancel={() => {
          if (saving) return;
          setRegisterConfirmOpen(false);
          skipMakUyumsuzGuardRef.current = false;
        }}
        onConfirm={() => void executeRegister()}
        confirmLoading={saving}
        closeOnBackdrop={!saving}
        tone="positive"
        badge="Satın alma faturası"
        title="Fatura kaydı"
        message={
          `Tedarikçi carisine alış kaydı oluşur.\n\nGenel toplam (KDV ve ÖTV dahil): ${fmtMoneyTr(displayTotals.gross)} ${makDisplayCurrency}.\n\nOnaylıyor musunuz?`
        }
        cancelLabel="Vazgeç"
        confirmLabel="Kaydet"
      />
      <ProcurementConfirmDialog
        open={removeInvoiceConfirmOpen}
        tone="danger"
        badge="Tedarikçi faturası"
        title="Fatura kaydını kaldırın"
        message={
          'Tedarikçi faturası numarası ve buna bağlı tedarikçi cari fişi kaldırılacaktır. Mal kabul kaydı ve stok etkisi korunur.\n\n' +
          'Bu işlem geri alınamaz. Devam etmek istiyor musunuz?'
        }
        cancelLabel="Vazgeç"
        confirmLabel="Kaldır"
        confirmLoading={removingInvoice}
        closeOnBackdrop={!removingInvoice}
        onCancel={() => {
          if (removingInvoice) return;
          setRemoveInvoiceConfirmOpen(false);
        }}
        onConfirm={() => void onRemoveRegistration()}
      />
      <ProcurementErrorDialog
        open={Boolean(saveError)}
        message={saveError}
        onClose={() => setSaveError('')}
      />
    </div>
  );
}
