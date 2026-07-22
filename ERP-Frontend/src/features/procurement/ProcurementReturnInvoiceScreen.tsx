'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardList,
  FileText,
  Info,
  Link2,
  ListChecks,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { SupplierVoucherBalancePanel } from '@/features/procurement/SupplierVoucherBalancePanel';
import {
  PROCUREMENT_FATURA_IADE_YENI_HREF,
  PROCUREMENT_FATURA_LISTE_HREF,
  PROCUREMENT_LISTELER_IADE_HREF,
} from '@/features/procurement/procurementUi';
import {
  createPurchaseReturnWithEInvoice,
  getPurchaseReceipt,
  getReturnableSource,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
  type PurchaseReceiptSourceRef,
  type PurchaseReturnableSourceResponse,
} from '@/features/procurement/services/procurementApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { fetchMatchByReceipt, type MatchRecord } from '@/features/e-belge/services/ebelgeApi';
import {
  formatDecimal,
  parseNum,
  sanitizeTrDecimalInput,
  todayIsoDate,
} from '@/features/procurement/purchaseRequisitionFormUtils';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

type RowState = {
  source_purchase_receipt_line_id: string;
  source_label: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  invoiced_quantity: number;
  already_returned_quantity: number;
  remaining_quantity: number;
  unit_price: number;
  vat_rate_percent: number;
  additional_tax_rate_percent: number;
  branch_id: string | null;
  warehouse_id: string | null;
  /** Kullanıcının girdiği iade miktarı (string olarak; tr-TR ondalıklı) */
  return_qty_input: string;
};

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtQty(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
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

/** Kaynak belge satırı: `document_no` her zaman ilgili MAK; `purchase_invoice_document_no` birleşik SAF ise birden fazla MAK’ta tekrar edebilir — tekrar, aynı satır iki kez değil iki ayrı mal kabul demektir. */
function procurementKaynakSafStubHeader(ref: PurchaseReceiptSourceRef): PurchaseReceiptHeaderResponse {
  const lines: PurchaseReceiptHeaderResponse['lines'] = [];
  return {
    id: ref.id,
    partner_id: null,
    receipt_date: '',
    document_no: ref.document_no ?? null,
    reference_no: null,
    supplier_purchase_invoice_no: null,
    supplier_invoice_date: null,
    supplier_invoice_doc_kind: null,
    supplier_invoice_payment_term_days: null,
    supplier_invoice_due_date: null,
    supplier_invoice_fx_rate: null,
    purchase_invoice_document_no: ref.purchase_invoice_document_no ?? null,
    supplier_purchase_invoice_group_id: null,
    supplier_purchase_invoice_primary_receipt_id: null,
    status: 'posted',
    currency_code: 'TRY',
    created_by: null,
    posted_at: null,
    created_at: '',
    updated_at: '',
    lines,
    linked_purchase_orders: [],
    kind: 'STANDARD',
  } as PurchaseReceiptHeaderResponse;
}

function bindingKaynakSafSystemNo(members: PurchaseReceiptHeaderResponse[]): string {
  if (members.length === 0) return '—';
  const m0 = members[0];
  const pid = String(m0.supplier_purchase_invoice_primary_receipt_id ?? '').trim();
  const prim = pid ? members.find((x) => String(x.id) === pid) : undefined;
  const head = prim ?? m0;
  return (
    head.purchase_invoice_document_no?.trim() ||
    members.map((x) => x.purchase_invoice_document_no).find((v) => v && String(v).trim())?.trim() ||
    head.document_no?.trim() ||
    members[0].id.slice(0, 8)
  );
}

/** Görüntülemek için: MAK başlık id → kayıtlı STANDARD başlık (limitli liste grupla birleştirilir). */
function procurementReturnViewHeaderLookup(
  postedHdr: PurchaseReceiptHeaderResponse,
  standards: PurchaseReceiptHeaderResponse[],
  grpMaks: PurchaseReceiptHeaderResponse[],
): Map<string, PurchaseReceiptHeaderResponse> {
  const m = new Map<string, PurchaseReceiptHeaderResponse>();
  const put = (h: PurchaseReceiptHeaderResponse) => m.set(String(h.id).trim(), h);
  for (const h of standards) put(h);
  for (const h of grpMaks) put(h);
  for (const ref of postedHdr.linked_source_receipts ?? []) {
    const s = procurementKaynakSafStubHeader(ref);
    const id = String(s.id ?? '').trim();
    if (!m.has(id)) put(s);
  }
  const srcId = String(postedHdr.source_purchase_receipt_id ?? '').trim();
  if (srcId && !m.has(srcId)) {
    put(
      procurementKaynakSafStubHeader({
        id: srcId,
        document_no: postedHdr.source_purchase_receipt_document_no ?? null,
        purchase_invoice_document_no: null,
      }),
    );
  }
  return m;
}

/** Aynı sistem SAF kalemlerinde satır özet kartlarını tekilleştirmek için. */
function browseViewSafAggKey(h: PurchaseReceiptHeaderResponse | undefined, hid: string): string {
  const saf = (h?.purchase_invoice_document_no ?? '').trim();
  if (saf) return saf;
  const grp = (h?.supplier_purchase_invoice_group_id ?? '').trim();
  if (grp) return `grp:${grp}`;
  return hid.trim() ? `mak:${hid}` : '__';
}

/** Kart ve satır etiketi: önce sistem SAF no. */
function browseViewSafAggLabel(h: PurchaseReceiptHeaderResponse | undefined, hid: string): string {
  return (
    (h?.purchase_invoice_document_no ?? '').trim() ||
    (h?.supplier_purchase_invoice_no ?? '').trim() ||
    (hid ? hid.slice(0, 8) : '—')
  );
}

async function purchaseReturnResolveSourceSafBindingMaks(
  returnHdr: PurchaseReceiptHeaderResponse,
  standardsRaw: PurchaseReceiptHeaderResponse[],
): Promise<PurchaseReceiptHeaderResponse[]> {
  const anchorId =
    String(returnHdr.source_purchase_receipt_id ?? '').trim() ||
    (returnHdr.linked_source_receipts?.[0] && String(returnHdr.linked_source_receipts[0].id).trim()) ||
    '';
  if (!anchorId) return [];
  const standards = standardsRaw ?? [];
  let anchor: PurchaseReceiptHeaderResponse | undefined = standards.find((x) => String(x.id) === anchorId);
  if (!anchor) {
    try {
      anchor = await getPurchaseReceipt(anchorId);
    } catch {
      return [];
    }
  }
  const gid = anchor.supplier_purchase_invoice_group_id?.trim();
  if (!gid) return [anchor];
  const grouped = standards.filter((r) => (r.supplier_purchase_invoice_group_id?.trim() || '') === gid);
  return grouped.length > 0 ? grouped : [anchor];
}

/** Kaynak seçim listesinden tamamen iadesi bitmiş SAF gruplarını düşür. */
async function purchaseReturnGroupedHasRemainingEligible(
  members: PurchaseReceiptHeaderResponse[],
): Promise<boolean> {
  if (members.length === 0) return false;
  const m0 = members[0];
  const pid = String(m0.supplier_purchase_invoice_primary_receipt_id || m0.id);
  const primaryHeader = members.find((x) => String(x.id) === pid) ?? m0;
  try {
    const src = await getReturnableSource(primaryHeader.id);
    let sumRem = 0;
    for (const ln of src.lines ?? []) {
      sumRem += Number(String(ln.remaining_quantity ?? 0).replace(',', '.')) || 0;
    }
    return sumRem > 1e-6;
  } catch {
    /* Ağ/sunucu hatasında seçimi sakın kilitleme; backend yine doğrular. */
    return true;
  }
}

/* ============================================================
   prm- görsel dili — sipariş ekranıyla birebir aynı yardımcı
   stiller ve bileşenler (paylaşımlı dosyaya çıkarılmadı; sipariş
   ekranı dokunulmadan kalsın diye burada çoğaltıldı).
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

export default function ProcurementReturnInvoiceScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const forceBlankNew = searchParams.get('new') === '1';
  const sourceId = forceBlankNew ? '' : (searchParams.get('source') || '').trim();
  const viewReceiptId = (searchParams.get('view') || '').trim();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [source, setSource] = useState<PurchaseReturnableSourceResponse | null>(null);
  /** Salt okunur modda yüklenen SAFI / RETURN başlığı (`?view=`). */
  const [postedReturnReceipt, setPostedReturnReceipt] = useState<PurchaseReceiptHeaderResponse | null>(null);
  /** Görünüm modunda: kaynak SAF fatura grubundaki tam MAK başlıkları (fatura tablosuyla aynı kümle). */
  const [viewSourceSafBindingMembers, setViewSourceSafBindingMembers] = useState<
    PurchaseReceiptHeaderResponse[]
  >([]);
  /** Görünüm modunda: listelenen STANDARD faturalar (satır kaynağı ve çoklu SAF özetinde arama). */
  const [viewStandardInvoices, setViewStandardInvoices] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [sourceHeader, setSourceHeader] = useState<PurchaseReceiptHeaderResponse | null>(null);
  const [returnableInvoices, setReturnableInvoices] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(() => (sourceId ? [sourceId] : []));
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [sourcePickerQuery, setSourcePickerQuery] = useState('');
  const [sourceDraftIds, setSourceDraftIds] = useState<string[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);

  const [rows, setRows] = useState<RowState[]>([]);
  const [eInvoiceMatch, setEInvoiceMatch] = useState<(MatchRecord & { found: boolean }) | null>(null);

  const [receiptDate, setReceiptDate] = useState(todayIsoDate());
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate());
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successPayload, setSuccessPayload] = useState<{
    safiNo: string;
    /** Yalnız eski RETURN (ayrı MIA) kayıtlarında dolu */
    miaNo?: string;
    /** Tedarikçiye iade e-faturası durumu (tek işlemde oluşturuldu) */
    einvoiceText?: string;
    einvoiceOk?: boolean;
  } | null>(null);

  useEffect(() => {
    if (viewReceiptId) return;
    if (sourceId) setSelectedSourceIds([sourceId]);
    else if (forceBlankNew) setSelectedSourceIds([]);
  }, [forceBlankNew, sourceId, viewReceiptId]);

  useEffect(() => {
    const id = sourceHeader?.id?.trim();
    if (!id) { setEInvoiceMatch(null); return; }
    let cancelled = false;
    fetchMatchByReceipt(id).then((m) => { if (!cancelled) setEInvoiceMatch(m); }).catch(() => { if (!cancelled) setEInvoiceMatch(null); });
    return () => { cancelled = true; };
  }, [sourceHeader?.id]);

  const reload = useCallback(async () => {
    const sourceIds = selectedSourceIds;
    setLoading(true);
    setLoadError(null);
    try {
      const viewId = viewReceiptId.trim();
      if (!viewId) {
        setViewSourceSafBindingMembers([]);
        setViewStandardInvoices([]);
      }
      if (viewId) {
        setPostedReturnReceipt(null);
        setSource(null);
        const [mats, ums, sups, whs, brs, hdr, standardsForBinding] = await Promise.all([
          listMaterials({ limit: 10000 }).catch(() => [] as MaterialResponse[]),
          listUnitsOfMeasure().catch(() => [] as UnitOfMeasureResponse[]),
          getSuppliers().catch(() => [] as PartnerResponse[]),
          listWarehouses().catch(() => [] as WarehouseResponse[]),
          listBranches().catch(() => [] as AccountingBranch[]),
          getPurchaseReceipt(viewId),
          listPurchaseReceipts({
            limit: 500,
            status: 'posted',
            kind: 'STANDARD',
            has_supplier_purchase_invoice: true,
          }).catch(() => [] as PurchaseReceiptHeaderResponse[]),
        ]);
        setMaterials(mats);
        setUnits(ums);
        setSuppliers(sups);
        setWarehouses(whs);
        setBranches(brs);
        setReturnableInvoices([]);
        const k = String(hdr.kind ?? '').toUpperCase();
        if (k !== 'RETURN_INV' && k !== 'RETURN') {
          setLoadError('Bu belge satınalma iade faturası (SAFI) kaydı değil.');
          setViewSourceSafBindingMembers([]);
          setViewStandardInvoices([]);
          setSourceHeader(null);
          setRows([]);
          return;
        }
        const grpMaks = await purchaseReturnResolveSourceSafBindingMaks(hdr, standardsForBinding);
        setViewSourceSafBindingMembers(grpMaks);
        setViewStandardInvoices(standardsForBinding);
        setPostedReturnReceipt(hdr);
        setSourceHeader(hdr);
        setReceiptDate((hdr.receipt_date || '').slice(0, 10) || todayIsoDate());
        setInvoiceDate((hdr.supplier_invoice_date || hdr.receipt_date || '').slice(0, 10) || todayIsoDate());
        setSupplierInvoiceNo(String(hdr.supplier_purchase_invoice_no ?? '').trim());

        const retHdrLookup = procurementReturnViewHeaderLookup(hdr, standardsForBinding, grpMaks);
        const labelFallback =
          hdr.source_purchase_receipt_document_no?.trim() || 'Kaynak SAF';
        setRows(
          (hdr.lines ?? []).map((ln) => {
            let hid = (ln.source_purchase_receipt_header_id ?? '').trim();
            if (!hid) hid = (hdr.source_purchase_receipt_id ?? '').trim();
            const uh = hid ? retHdrLookup.get(hid) : undefined;
            const srcLabel = browseViewSafAggLabel(uh, hid) || labelFallback;
            const qNum = Number(String(ln.quantity).replace(',', '.')) || 0;
            const up = Number(String(ln.unit_price).replace(',', '.')) || 0;
            const vr = Number(String(ln.vat_rate_percent).replace(',', '.')) || 0;
            const ar = Number(String(ln.additional_tax_rate_percent).replace(',', '.')) || 0;
            const qtyInput =
              qNum <= 0 ? '' : sanitizeTrDecimalInput(String(qNum).replace('.', ','));
            return {
              source_purchase_receipt_line_id: ln.id,
              source_label: srcLabel,
              line_no: ln.line_no,
              material_id: ln.material_id,
              unit_of_measure_id: ln.unit_of_measure_id,
              invoiced_quantity: qNum,
              already_returned_quantity: 0,
              remaining_quantity: qNum,
              return_qty_input: qtyInput,
              unit_price: up,
              vat_rate_percent: vr,
              additional_tax_rate_percent: ar,
              branch_id: ln.branch_id ?? null,
              warehouse_id: ln.warehouse_id ?? null,
            };
          }),
        );
        return;
      }

      setPostedReturnReceipt(null);
      setViewSourceSafBindingMembers([]);
      setViewStandardInvoices([]);

      const [mats, ums, sups, whs, brs, invoices] = await Promise.all([
        listMaterials({ limit: 10000 }).catch(() => [] as MaterialResponse[]),
        listUnitsOfMeasure().catch(() => [] as UnitOfMeasureResponse[]),
        getSuppliers().catch(() => [] as PartnerResponse[]),
        listWarehouses().catch(() => [] as WarehouseResponse[]),
        listBranches().catch(() => [] as AccountingBranch[]),
        listPurchaseReceipts({
          limit: 500,
          status: 'posted',
          kind: 'STANDARD',
          has_supplier_purchase_invoice: true,
        }).catch(() => [] as PurchaseReceiptHeaderResponse[]),
      ]);
      setMaterials(mats);
      setUnits(ums);
      setSuppliers(sups);
      setWarehouses(whs);
      setBranches(brs);
      const invoicedFiltered = invoices.filter((r) => {
        if (!String(r.supplier_purchase_invoice_no ?? '').trim()) return false;
        const invoicedQty = (r.lines ?? []).reduce((acc, ln) => acc + (Number(ln.quantity) || 0), 0);
        return invoicedQty > 0.0001;
      });

      /** Aynı tedarikçi fatura (group) → birincil MAK üzerinden kalan iade tavanı. */
      const membersByGroupKey = new Map<string, PurchaseReceiptHeaderResponse[]>();
      for (const r of invoicedFiltered) {
        const gk = r.supplier_purchase_invoice_group_id?.trim() || r.id;
        const arr = membersByGroupKey.get(gk) ?? [];
        arr.push(r);
        membersByGroupKey.set(gk, arr);
      }

      const eligibleByGroupResults = await Promise.all(
        [...membersByGroupKey.entries()].map(async ([gk, members]) => {
          const ok = await purchaseReturnGroupedHasRemainingEligible(members);
          return [gk, ok] as const;
        }),
      );
      const eligibleGroup = new Map<string, boolean>(eligibleByGroupResults);
      const eligibleInvoices = invoicedFiltered.filter((r) => {
        const gk = r.supplier_purchase_invoice_group_id?.trim() || r.id;
        return eligibleGroup.get(gk) !== false;
      });
      setReturnableInvoices(eligibleInvoices);

      const allowHeaderIds = new Set(eligibleInvoices.map((x) => x.id));
      const effectiveSourceIds = sourceIds.filter((id) => allowHeaderIds.has(id));
      if (effectiveSourceIds.length !== sourceIds.length) {
        setSelectedSourceIds(effectiveSourceIds);
      }

      if (effectiveSourceIds.length === 0) {
        setSource(null);
        setSourceHeader(null);
        setRows([]);
        return;
      }

      const [sources, srcHdr] = await Promise.all([
        Promise.all(effectiveSourceIds.map((id) => getReturnableSource(id))),
        getPurchaseReceipt(effectiveSourceIds[0]).catch(() => null),
      ]);
      const primary = sources[0];
      setSource({
        ...primary,
        lines: sources.flatMap((src) => src.lines),
      });
      setSourceHeader(srcHdr);
      setRows(
        sources.flatMap((src, sourceIdx) => {
          const sourceLabel =
            src.source_supplier_invoice_no?.trim() ||
            src.source_document_no?.trim() ||
            `SAF ${sourceIdx + 1}`;
          return src.lines.map((ln) => ({
            source_purchase_receipt_line_id: ln.source_purchase_receipt_line_id,
            source_label: sourceLabel,
            line_no: ln.line_no,
            material_id: ln.material_id,
            unit_of_measure_id: ln.unit_of_measure_id,
            invoiced_quantity: Number(ln.invoiced_quantity) || 0,
            already_returned_quantity: Number(ln.already_returned_quantity) || 0,
            remaining_quantity: Number(ln.remaining_quantity) || 0,
            unit_price: Number(ln.unit_price) || 0,
            vat_rate_percent: Number(ln.vat_rate_percent) || 0,
            additional_tax_rate_percent: Number(ln.additional_tax_rate_percent) || 0,
            branch_id: ln.branch_id ?? null,
            warehouse_id: ln.warehouse_id ?? null,
            return_qty_input: '',
          }));
        }),
      );
    } catch (e) {
      const msg = getAxiosErrorMessage(e as AxiosError, 'Kaynak fatura yüklenemedi.');
      setLoadError(msg);
      setSource(null);
      setPostedReturnReceipt(null);
      setViewSourceSafBindingMembers([]);
      setViewStandardInvoices([]);
      setSourceHeader(null);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [selectedSourceIds, viewReceiptId]);

  useEffect(() => {
    void reload();
  }, [reload]);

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

  const updateRow = useCallback((sid: string, value: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.source_purchase_receipt_line_id === sid
          ? { ...r, return_qty_input: sanitizeTrDecimalInput(value) }
          : r,
      ),
    );
  }, []);

  const lineNet = useCallback((row: RowState): number => {
    const qty = parseNum(row.return_qty_input) ?? 0;
    return qty * row.unit_price;
  }, []);

  const lineVat = useCallback(
    (row: RowState): number => lineNet(row) * (row.vat_rate_percent / 100),
    [lineNet],
  );

  const lineOtv = useCallback(
    (row: RowState): number => lineNet(row) * (row.additional_tax_rate_percent / 100),
    [lineNet],
  );

  const totals = useMemo(() => {
    let net = 0;
    let vat = 0;
    let otv = 0;
    for (const r of rows) {
      const n = lineNet(r);
      net += n;
      vat += n * (r.vat_rate_percent / 100);
      otv += n * (r.additional_tax_rate_percent / 100);
    }
    return { net, vat, otv, gross: net + vat + otv };
  }, [rows, lineNet]);

  const validation = useMemo<{ ok: boolean; reason?: string }>(() => {
    if (!source) return { ok: false, reason: 'Kaynak fatura yüklenmedi.' };
    if (!supplierInvoiceNo.trim())
      return { ok: false, reason: 'Tedarikçi iade fatura numarası zorunludur.' };
    if (!receiptDate) return { ok: false, reason: 'İade tarihi zorunludur.' };
    if (!invoiceDate) return { ok: false, reason: 'İade fatura tarihi zorunludur.' };
    let anyPositive = false;
    for (const r of rows) {
      const qty = parseNum(r.return_qty_input) ?? 0;
      if (qty < 0) return { ok: false, reason: `Satır ${r.line_no}: iade miktarı negatif olamaz.` };
      if (qty > 0) {
        anyPositive = true;
        if (qty - r.remaining_quantity > 0.0001) {
          return {
            ok: false,
            reason: `Satır ${r.line_no}: iade miktarı kalan iade tavanını aşıyor (kalan: ${fmtQty(
              r.remaining_quantity,
            )}).`,
          };
        }
      }
    }
    if (!anyPositive)
      return { ok: false, reason: "En az bir satırda iade miktarı 0'dan büyük olmalıdır." };
    return { ok: true };
  }, [source, supplierInvoiceNo, receiptDate, invoiceDate, rows]);

  const onSubmit = useCallback(async () => {
    if (!source || !validation.ok) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const linesPayload = rows
        .map((r) => ({
          source_purchase_receipt_line_id: r.source_purchase_receipt_line_id,
          quantity: parseNum(r.return_qty_input) || 0,
        }))
        .filter((x) => x.quantity > 0);
      // TEK İŞLEM: iade kaydı (stok 122 + cari ters) + tedarikçiye IADE e-faturası (taslak).
      const created = await createPurchaseReturnWithEInvoice({
        source_purchase_receipt_id: source.source_purchase_receipt_id,
        source_purchase_receipt_ids: selectedSourceIds,
        receipt_date: receiptDate,
        invoice_date: invoiceDate,
        supplier_purchase_invoice_no: supplierInvoiceNo.trim(),
        supplier_invoice_doc_kind: 'INVOICE_RETURN',
        payment_term_days: null,
        due_date: null,
        lines: linesPayload,
      });
      const ev = created.einvoice;
      const einvoiceText = ev?.created
        ? ev.sent
          ? 'Tedarikçiye iade e-faturası GİB’e gönderildi.'
          : 'Tedarikçiye iade e-faturası taslağı oluşturuldu (e-Belge’den gönderebilirsiniz).'
        : `İade e-faturası oluşturulamadı: ${ev?.message || ev?.error || 'bilinmeyen sebep'} — e-Belge ekranından tekrar deneyebilirsiniz.`;
      setSuccessPayload({
        safiNo: created.document_no?.trim() || '—',
        einvoiceText,
        einvoiceOk: Boolean(ev?.created),
      });
    } catch (e) {
      const msg = getAxiosErrorMessage(e as AxiosError, 'İade faturası oluşturulamadı.');
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  }, [
    source,
    validation,
    rows,
    receiptDate,
    invoiceDate,
    supplierInvoiceNo,
    selectedSourceIds,
  ]);

  const handleSuccessClose = useCallback(() => {
    setSuccessPayload(null);
    router.push(PROCUREMENT_LISTELER_IADE_HREF);
  }, [router]);

  const returnableInvoiceMembersByKey = useMemo(() => {
    const m = new Map<string, PurchaseReceiptHeaderResponse[]>();
    for (const r of returnableInvoices) {
      const key = r.supplier_purchase_invoice_group_id?.trim() || r.id;
      const arr = m.get(key) ?? [];
      arr.push(r);
      m.set(key, arr);
    }
    return m;
  }, [returnableInvoices]);

  const groupedReturnableInvoices = useMemo(() => {
    const rows: PurchaseReceiptHeaderResponse[] = [];
    for (const members of returnableInvoiceMembersByKey.values()) {
      const primary =
        members.find((r) => r.id === r.supplier_purchase_invoice_primary_receipt_id) ?? members[0];
      rows.push({
        ...primary,
        lines: members.flatMap((r) => r.lines ?? []),
      });
    }
    return rows;
  }, [returnableInvoiceMembersByKey]);

  const selectedSourceReceipts = useMemo(
    () =>
      selectedSourceIds
        .map((id) => groupedReturnableInvoices.find((r) => r.id === id))
        .filter(Boolean) as PurchaseReceiptHeaderResponse[],
    [groupedReturnableInvoices, selectedSourceIds],
  );

  const sourcePickerAnchor = useMemo(
    () => groupedReturnableInvoices.find((r) => r.id === sourceDraftIds[0]) ?? null,
    [groupedReturnableInvoices, sourceDraftIds],
  );

  const sourcePickerRows = useMemo(() => {
    const q = sourcePickerQuery.trim().toLowerCase();
    const anchorBranch = sourcePickerAnchor ? singleReceiptBranchId(sourcePickerAnchor, warehouseById) : null;
    return groupedReturnableInvoices.filter((r) => {
      const draftSelected = sourceDraftIds.includes(r.id);
      if (
        sourcePickerAnchor &&
        !draftSelected &&
        (r.partner_id !== sourcePickerAnchor.partner_id ||
          (r.currency_code || 'TRY').trim().toUpperCase() !==
            (sourcePickerAnchor.currency_code || 'TRY').trim().toUpperCase())
      ) {
        return false;
      }
      if (sourcePickerAnchor && !draftSelected && anchorBranch) {
        const br = singleReceiptBranchId(r, warehouseById);
        if (br && br !== anchorBranch) return false;
      }
      if (!q) return true;
      const members = returnableInvoiceMembersByKey.get(r.supplier_purchase_invoice_group_id?.trim() || r.id) ?? [r];
      const blob = [
        r.purchase_invoice_document_no ?? '',
        r.supplier_purchase_invoice_no ?? '',
        r.document_no ?? '',
        partnerLabel(r.partner_id ?? null, suppliers),
        r.currency_code ?? '',
        ...members.map((m) => m.document_no ?? ''),
      ].join(' ').toLowerCase();
      return blob.includes(q);
    });
  }, [
    groupedReturnableInvoices,
    returnableInvoiceMembersByKey,
    sourceDraftIds,
    sourcePickerAnchor,
    sourcePickerQuery,
    suppliers,
    warehouseById,
  ]);

  const openSourcePicker = useCallback(() => {
    setSourceDraftIds(selectedSourceIds);
    setSourcePickerQuery('');
    setSourcePickerOpen(true);
  }, [selectedSourceIds]);

  const toggleSourceDraft = useCallback((id: string) => {
    setSourceDraftIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const applySourceSelection = useCallback(() => {
    setSelectedSourceIds(sourceDraftIds);
    setSourcePickerOpen(false);
  }, [sourceDraftIds]);

  const removeSelectedSource = useCallback((id: string) => {
    setSelectedSourceIds((prev) => prev.filter((x) => x !== id));
  }, []);

  const browseOnlyDraft = Boolean(viewReceiptId.trim()) && postedReturnReceipt != null;

  const browseReturnHeaderLookup = useMemo(() => {
    if (!browseOnlyDraft || !postedReturnReceipt) return new Map<string, PurchaseReceiptHeaderResponse>();
    return procurementReturnViewHeaderLookup(
      postedReturnReceipt,
      viewStandardInvoices,
      viewSourceSafBindingMembers,
    );
  }, [browseOnlyDraft, postedReturnReceipt, viewStandardInvoices, viewSourceSafBindingMembers]);

  const browseSelectedSafSnapshots = useMemo(() => {
    if (!browseOnlyDraft || !postedReturnReceipt) return [];
    const lines = postedReturnReceipt.lines ?? [];
    const lk = browseReturnHeaderLookup;
    type Card = { key: string; label: string; lineCount: number };
    const accum = new Map<string, Card>();
    for (const ln of lines) {
      let hid = (ln.source_purchase_receipt_header_id ?? '').trim();
      if (!hid) hid = (postedReturnReceipt.source_purchase_receipt_id ?? '').trim();
      const uh = hid ? lk.get(hid) : undefined;
      const k = browseViewSafAggKey(uh, hid);
      const label = browseViewSafAggLabel(uh, hid);
      const cur = accum.get(k) ?? { key: k, label: label || '—', lineCount: 0 };
      cur.lineCount += 1;
      if (label && label !== '—') cur.label = label;
      accum.set(k, cur);
    }
    if (accum.size === 0 && lines.length > 0) {
      const members =
        viewSourceSafBindingMembers.length > 0
          ? viewSourceSafBindingMembers
          : (postedReturnReceipt.linked_source_receipts ?? []).map(procurementKaynakSafStubHeader);
      const fb =
        bindingKaynakSafSystemNo(members) ||
        postedReturnReceipt.source_purchase_receipt_document_no?.trim() ||
        'Kaynak SAF';
      return [{ key: 'fb', label: fb, lineCount: lines.length }];
    }
    return [...accum.values()].sort((a, b) =>
      String(a.label).localeCompare(String(b.label), 'tr'),
    );
  }, [browseOnlyDraft, postedReturnReceipt, browseReturnHeaderLookup, viewSourceSafBindingMembers]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-2)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
        {viewReceiptId.trim() ? 'İade belgesi…' : 'Kaynak veriler…'}
      </div>
    );
  }

  const browseOnly = browseOnlyDraft;
  const hasSource = Boolean(source);
  const effectiveHasSource = browseOnly || hasSource;
  const supplierTxt = browseOnly
    ? partnerLabel(postedReturnReceipt!.partner_id ?? null, suppliers)
    : source
      ? partnerLabel(source.partner_id ?? null, suppliers)
      : '—';
  const matName = (id: string) => {
    const m = materials.find((x) => x.id === id);
    if (!m) return id.slice(0, 8);
    return `${m.material_number} — ${m.name || m.short_name || ''}`.trim();
  };
  const uomName = (id: string) => {
    const u = units.find((x) => x.id === id);
    if (!u) return id.slice(0, 6);
    return u.code || u.name || u.id.slice(0, 6);
  };

  const remainingSum = rows.reduce((acc, r) => acc + (Number(r.remaining_quantity) || 0), 0);
  const enteredQtySum = rows.reduce(
    (acc, r) => acc + (parseNum(r.return_qty_input) ?? 0),
    0,
  );
  const remainingAfterEntrySum = rows.reduce((acc, r) => {
    const entered = Math.max(0, parseNum(r.return_qty_input) ?? 0);
    return acc + Math.max(0, r.remaining_quantity - entered);
  }, 0);
  const fullyReturnable = !browseOnly && hasSource && remainingSum <= 0.0001;
  const sourceCurrency =
    browseOnly && postedReturnReceipt
      ? postedReturnReceipt.currency_code ?? 'TRY'
      : source?.currency_code ?? 'TRY';
  const selectedSafNo = browseOnly
    ? browseSelectedSafSnapshots.length === 1
      ? browseSelectedSafSnapshots[0].label
      : browseSelectedSafSnapshots.length > 1
        ? `${browseSelectedSafSnapshots.length} SAF`
        : postedReturnReceipt!.source_purchase_receipt_document_no?.trim() ||
          postedReturnReceipt!.source_purchase_receipt_id?.slice(0, 8) ||
          '—'
    : selectedSourceReceipts.length > 1
      ? `${selectedSourceReceipts.length} SAF`
      : sourceHeader?.purchase_invoice_document_no?.trim() ||
        source?.source_supplier_invoice_no?.trim() ||
        source?.source_document_no ||
        '';
  const sourceSupplierInvoiceNo = browseOnly
    ? browseSelectedSafSnapshots.length > 1
      ? `${browseSelectedSafSnapshots.length} kaynak fatura`
      : '—'
    : selectedSourceReceipts.length > 1
      ? `${selectedSourceReceipts.length} kaynak fatura`
      : source?.source_supplier_invoice_no || '';

  const primaryDisabled = !validation.ok || submitting || fullyReturnable;

  /* Aksiyon butonları — banner ve sağ panelde paylaşılır */
  const renderActions = (placement: 'banner' | 'panel'): ReactNode[] => {
    const onBanner = placement === 'banner';
    const nodes: ReactNode[] = [];
    if (browseOnly) {
      if (viewReceiptId) {
        nodes.push(
          <Link
            key="iade-efatura"
            href={`/dashboard/e-belge/yeni?source-return=${encodeURIComponent(viewReceiptId)}`}
            prefetch={false}
            style={prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md')}
            title="Bu iade için tedarikçiye giden IADE e-faturası oluştur"
          >
            <FileText className="h-3.5 w-3.5" strokeWidth={2} />
            Tedarikçiye İADE e-Faturası
          </Link>,
        );
      }
      nodes.push(
        <Link
          key="yeni"
          href={PROCUREMENT_FATURA_IADE_YENI_HREF}
          prefetch={false}
          style={prmBtnStyle(onBanner ? 'bannerSecondary' : 'secondary', 'md')}
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          Yeni iade faturası
        </Link>,
      );
    } else {
      nodes.push(
        <button
          key="kaydet"
          type="button"
          style={{
            ...prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md'),
            opacity: primaryDisabled ? 0.55 : 1,
          }}
          disabled={primaryDisabled}
          onClick={() => setConfirmOpen(true)}
        >
          {submitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          )}
          İade faturasını kaydet
        </button>,
      );
    }
    return nodes;
  };

  return (
    <div className="prm-root" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 12 }}>
      {/* Üst gezinme */}
      <div>
        <Link
          href={browseOnly ? PROCUREMENT_LISTELER_IADE_HREF : PROCUREMENT_FATURA_LISTE_HREF}
          style={prmBtnStyle('ghost', 'sm')}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {browseOnly ? 'İade listesine dön' : 'Fatura listesine dön'}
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
              Satınalma · {browseOnly ? 'İade Faturası' : 'Yeni İade Faturası'}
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
              {browseOnly ? 'Satın alma iade faturası — görüntüleme' : 'Yeni satın alma iade faturası'}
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
              {browseOnly
                ? 'Bu iade faturası kaydı salt okunur olarak görüntülenmektedir. Yeni bir iade için yeni iade faturası oluşturabilirsiniz.'
                : 'Kaynak SAF üzerinden iade miktarı girilir; kayıtta SAFI numarası, stok çıkışı (122) ve tedarikçi cari fişi oluşur. Zorunlu alanları eksiksiz doldurun.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>{renderActions('banner')}</div>
        </div>
      </div>

      {loadError ? (
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
            borderRadius: 10,
            border: '1px solid rgba(244,63,94,0.35)',
            background: 'rgba(254,242,242,0.9)',
            padding: '12px 14px',
            fontSize: 13,
            color: '#9f1239',
          }}
          role="alert"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" style={{ marginTop: 1 }} aria-hidden />
          {loadError}
        </div>
      ) : null}

      <div className="prm-layout">
        {/* SOL */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Kaynak fatura bilgileri (salt okunur) */}
          <PrmFormCard
            title="Kaynak Fatura"
            subtitle={
              browseOnly
                ? 'Kaynak SAF özeti ve cari (salt okunur).'
                : 'Çoklu SAF seçilebilir; cari ve para birimi kaynaktan gelir.'
            }
            icon={<FileText className="h-[15px] w-[15px]" strokeWidth={2} />}
            right={
              <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                {browseOnly ? 'Salt okunur' : 'Kaynak SAF'}
              </span>
            }
          >
            <div className="prm-bilgi-grid">
              <div style={{ minWidth: 0, gridColumn: '1 / -1' }}>
                <PrmField
                  label={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                      SAF no
                    </span>
                  }
                >
                  {browseOnly ? (
                    <div
                      style={{
                        ...prmInput,
                        height: 'auto',
                        minHeight: 38,
                        padding: '8px 12px',
                        background: '#f1f5f9',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        cursor: 'default',
                      }}
                      role="presentation"
                      aria-hidden
                    >
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontWeight: 700, color: 'var(--pm-ink)' }}>
                          {browseSelectedSafSnapshots.length > 0
                            ? `${browseSelectedSafSnapshots.length} SAF seçildi`
                            : 'Kaynak SAF yok'}
                        </span>
                        <span style={{ display: 'block', fontSize: 11, color: 'var(--pm-ink-3)' }}>
                          Kaynak SAF özeti (salt okunur)
                        </span>
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          borderRadius: 8,
                          background: '#e2e8f0',
                          color: '#334155',
                          padding: '5px 9px',
                          fontSize: 11.5,
                          fontWeight: 700,
                        }}
                      >
                        <ListChecks className="h-3.5 w-3.5" aria-hidden />
                        Özet
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      style={{
                        ...prmInput,
                        height: 'auto',
                        minHeight: 38,
                        padding: '8px 12px',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        background: groupedReturnableInvoices.length === 0 ? '#f1f5f9' : '#fff',
                        cursor: groupedReturnableInvoices.length === 0 ? 'not-allowed' : 'pointer',
                      }}
                      onClick={openSourcePicker}
                      disabled={groupedReturnableInvoices.length === 0}
                      aria-label="Çoklu kaynak SAF seçimi aç"
                    >
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontWeight: 700, color: 'var(--pm-ink)' }}>
                          {selectedSourceReceipts.length > 0
                            ? `${selectedSourceReceipts.length} SAF seçildi`
                            : 'Çoklu SAF seç'}
                        </span>
                        <span style={{ display: 'block', fontSize: 11, color: 'var(--pm-ink-3)' }}>
                          SAF seçim listesini açın
                        </span>
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          borderRadius: 8,
                          background: 'var(--pm-primary)',
                          color: '#fff',
                          padding: '5px 9px',
                          fontSize: 11.5,
                          fontWeight: 700,
                        }}
                      >
                        <ListChecks className="h-3.5 w-3.5" aria-hidden />
                        Seç
                      </span>
                    </button>
                  )}
                </PrmField>

                {browseOnly && browseSelectedSafSnapshots.length > 0 ? (
                  <div
                    style={{
                      marginTop: 8,
                      borderRadius: 10,
                      border: '1px solid var(--pm-border-soft)',
                      background: '#fff',
                      padding: 8,
                    }}
                  >
                    <div
                      style={{
                        marginBottom: 6,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '.05em',
                          color: 'var(--pm-ink-3)',
                        }}
                      >
                        Kaynak SAF
                      </span>
                      <span
                        style={{
                          borderRadius: 999,
                          background: 'var(--pm-primary-soft)',
                          color: 'var(--pm-primary)',
                          padding: '2px 8px',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        {browseSelectedSafSnapshots.length} SAF
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {browseSelectedSafSnapshots.map((card, idx) => (
                        <div
                          key={card.key}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 8,
                            borderRadius: 8,
                            border: '1px solid var(--pm-border-soft)',
                            background: 'rgba(248,251,255,0.7)',
                            padding: '6px 10px',
                            fontSize: 11.5,
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-grid',
                              placeItems: 'center',
                              width: 16,
                              height: 16,
                              borderRadius: 999,
                              background: 'var(--pm-primary)',
                              color: '#fff',
                              fontSize: 9,
                              flexShrink: 0,
                              marginTop: 1,
                            }}
                          >
                            {idx + 1}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              className="pr-mono"
                              style={{ fontWeight: 700, color: 'var(--pm-ink)', overflow: 'hidden', textOverflow: 'ellipsis' }}
                            >
                              {card.label}
                            </div>
                            <div style={{ marginTop: 1, fontSize: 10.5, color: 'var(--pm-ink-3)' }}>
                              {card.lineCount} satır
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {!browseOnly && selectedSourceReceipts.length > 0 ? (
                  <div
                    style={{
                      marginTop: 8,
                      borderRadius: 10,
                      border: '1px solid var(--pm-border-soft)',
                      background: '#fff',
                      padding: 8,
                    }}
                  >
                    <div
                      style={{
                        marginBottom: 6,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '.05em',
                          color: 'var(--pm-ink-3)',
                        }}
                      >
                        Kaynak SAF
                      </span>
                      <span
                        style={{
                          borderRadius: 999,
                          background: 'var(--pm-primary-soft)',
                          color: 'var(--pm-primary)',
                          padding: '2px 8px',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        {selectedSourceReceipts.length} SAF
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {selectedSourceReceipts.map((r, idx) => {
                        const label =
                          r.purchase_invoice_document_no?.trim() ||
                          r.supplier_purchase_invoice_no?.trim() ||
                          r.id.slice(0, 8);
                        const lineCount = r.lines?.length ?? 0;
                        return (
                          <div
                            key={r.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              borderRadius: 8,
                              border: '1px solid var(--pm-border-soft)',
                              background: 'rgba(248,251,255,0.7)',
                              padding: '6px 10px',
                              fontSize: 11.5,
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                                <span
                                  style={{
                                    display: 'inline-grid',
                                    placeItems: 'center',
                                    width: 16,
                                    height: 16,
                                    borderRadius: 999,
                                    background: 'var(--pm-primary)',
                                    color: '#fff',
                                    fontSize: 9,
                                    flexShrink: 0,
                                  }}
                                >
                                  {idx + 1}
                                </span>
                                <span
                                  className="pr-mono"
                                  style={{ color: 'var(--pm-ink)', overflow: 'hidden', textOverflow: 'ellipsis' }}
                                >
                                  {label}
                                </span>
                              </div>
                              <div style={{ marginTop: 1, fontSize: 10.5, color: 'var(--pm-ink-3)' }}>
                                {lineCount} satır
                              </div>
                            </div>
                            <button
                              type="button"
                              style={{ ...prmBtnStyle('secondary', 'sm'), flexShrink: 0 }}
                              onClick={() => removeSelectedSource(r.id)}
                              aria-label={`${label} seçimini kaldır`}
                            >
                              Kaldır
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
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
                  type="text"
                  readOnly
                  aria-readonly
                  value={supplierTxt}
                  title={supplierTxt}
                  style={{ ...prmInput, background: '#f1f5f9', color: 'var(--pm-ink-3)' }}
                />
                <SupplierVoucherBalancePanel
                  partnerId={
                    browseOnly ? postedReturnReceipt?.partner_id ?? null : source?.partner_id ?? null
                  }
                  procShell
                />
              </PrmField>

              <PrmField
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                    Tedarikçi fatura no
                  </span>
                }
              >
                <input
                  type="text"
                  readOnly
                  aria-readonly
                  value={sourceSupplierInvoiceNo || '—'}
                  style={{ ...prmInput, background: '#f1f5f9', color: 'var(--pm-ink-3)' }}
                />
              </PrmField>

              <PrmField label="Para birimi">
                <input
                  type="text"
                  readOnly
                  aria-readonly
                  value={sourceCurrency}
                  style={{
                    ...prmInput,
                    background: '#f1f5f9',
                    color: 'var(--pm-ink-3)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                />
              </PrmField>
            </div>
          </PrmFormCard>

          {eInvoiceMatch?.found ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 14px',
                borderRadius: 10,
                background: 'rgba(139,92,246,0.06)',
                border: '1px solid rgba(139,92,246,0.18)',
                fontSize: 12,
                color: '#5b21b6',
              }}
            >
              <FileText className="h-4 w-4 shrink-0" style={{ color: '#7c3aed' }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600 }}>
                  e-Fatura Eşleşmesi:{' '}
                  <span style={{ fontWeight: 700 }}>
                    {eInvoiceMatch.status === 'direct_accepted'
                      ? 'Doğrudan Kabul'
                      : eInvoiceMatch.status === 'created'
                        ? 'Oluşturuldu'
                        : 'Eşleştirildi'}
                  </span>
                </div>
                {eInvoiceMatch.incoming_uuid ? (
                  <div style={{ fontSize: 11, color: '#6d28d9', marginTop: 2 }}>
                    Gelen e-fatura: {eInvoiceMatch.incoming_uuid.slice(0, 12)}…
                  </div>
                ) : null}
              </div>
              <Link
                href="/dashboard/procurement/e-fatura-eslestirme"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#7c3aed',
                  textDecoration: 'underline',
                  whiteSpace: 'nowrap',
                }}
              >
                Eşleştirmeye Git →
              </Link>
            </div>
          ) : null}

          {/* İade fatura bilgileri */}
          <PrmFormCard
            title="İade Fatura Bilgileri"
            subtitle={
              browseOnly ? 'Kayıtlı belge (salt okunur).' : 'İade fatura no ve tarihler zorunludur.'
            }
            icon={<Link2 className="h-[15px] w-[15px]" strokeWidth={2} />}
            right={
              <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                {browseOnly ? 'Salt okunur' : 'İade tanımı'}
              </span>
            }
          >
            <div className="prm-bilgi-grid">
              <PrmField
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden />
                    Tedarikçi iade fatura no
                  </span>
                }
                required={!browseOnly}
                hint="Tedarikçinin düzenlediği iade faturasındaki resmi numara."
              >
                <input
                  id="ret-supplier-no"
                  type="text"
                  readOnly={browseOnly}
                  value={supplierInvoiceNo}
                  onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                  placeholder="Örn. IADE-2026-000123"
                  maxLength={64}
                  disabled={!browseOnly && !effectiveHasSource}
                  style={{
                    ...prmInput,
                    ...(browseOnly ? { background: '#f1f5f9', color: 'var(--pm-ink-3)' } : {}),
                    opacity: !browseOnly && !effectiveHasSource ? 0.6 : 1,
                  }}
                />
              </PrmField>

              <PrmField
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                    Fatura türü
                  </span>
                }
                hint="Tür sabit; cari fişte PRI."
              >
                <input
                  id="ret-doctype-ro"
                  type="text"
                  readOnly
                  aria-readonly
                  tabIndex={-1}
                  value="Fatura iadesi"
                  style={{ ...prmInput, background: '#f1f5f9', color: 'var(--pm-ink-3)' }}
                />
              </PrmField>

              <PrmField
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                    İade tarihi
                  </span>
                }
                hint="İadenin yapıldığı tarih (MAK satırı oluşturmaz)."
              >
                <input
                  id="ret-receipt-date"
                  type="date"
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                  disabled={browseOnly || !effectiveHasSource}
                  style={{
                    ...prmInput,
                    ...(browseOnly ? { background: '#f1f5f9', color: 'var(--pm-ink-3)' } : {}),
                    opacity: !browseOnly && !effectiveHasSource ? 0.6 : 1,
                  }}
                />
              </PrmField>

              <PrmField
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                    Fatura tarihi (SAFI)
                  </span>
                }
                hint="İade faturasının belge tarihi; mali dönem buna bağlanır."
              >
                <input
                  id="ret-invoice-date"
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  disabled={browseOnly || !effectiveHasSource}
                  style={{
                    ...prmInput,
                    ...(browseOnly ? { background: '#f1f5f9', color: 'var(--pm-ink-3)' } : {}),
                    opacity: !browseOnly && !effectiveHasSource ? 0.6 : 1,
                  }}
                />
              </PrmField>
            </div>
          </PrmFormCard>

          {/* İade kalemleri */}
          <PrmFormCard
            title="İade Kalemleri"
            subtitle={
              browseOnly
                ? 'Kayıtlı iade kalemleri (salt okunur).'
                : 'Kaynak SAF satırlarında sıfırdan büyük iade miktarı işlenir.'
            }
            icon={<ListChecks className="h-[15px] w-[15px]" strokeWidth={2} />}
            right={
              <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                {browseOnly ? `${rows.length} kalem` : `${rows.length} satır`}
              </span>
            }
          >
            <div style={{ border: '1px solid var(--pm-border-soft)', borderRadius: 10, overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'separate',
                    borderSpacing: 0,
                    fontSize: 12.5,
                    minWidth: 980,
                  }}
                >
                  <thead>
                    <tr>
                      {[
                        { label: '#', align: 'center' as const },
                        { label: 'Malzeme', align: 'left' as const },
                        { label: 'Birim', align: 'center' as const, title: 'Ölçü birimi' },
                        { label: 'Faturadaki', align: 'right' as const, title: 'Faturadaki orijinal miktar' },
                        {
                          label: 'Daha önce iade',
                          align: 'right' as const,
                          title: 'Bu satır için daha önce iade edilen toplam',
                        },
                        {
                          label: 'Kalan',
                          align: 'right' as const,
                          title: 'İade edilebilecek kalan miktar',
                          color: '#047857',
                        },
                        { label: 'İade miktarı', align: 'right' as const, color: '#be123c' },
                        { label: 'B. Fiyat', align: 'right' as const },
                        { label: 'Net', align: 'right' as const },
                        { label: 'KDV %', align: 'right' as const },
                        { label: 'ÖTV %', align: 'right' as const },
                        { label: 'Satır Toplam', align: 'right' as const },
                      ].map((h, i) => (
                        <th
                          key={i}
                          title={h.title}
                          style={{
                            textAlign: h.align,
                            padding: '9px 10px',
                            fontSize: 10.5,
                            fontWeight: 600,
                            color: h.color ?? 'var(--pm-ink-3)',
                            textTransform: 'uppercase',
                            letterSpacing: '.07em',
                            background: 'rgba(248,251,255,0.7)',
                            borderBottom: '1px solid var(--pm-border-soft)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {h.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={12}
                          style={{
                            padding: '32px 10px',
                            textAlign: 'center',
                            fontSize: 12,
                            color: 'var(--pm-ink-3)',
                          }}
                        >
                          Kaynak SAF seçildiğinde kalemler listelenir.
                        </td>
                      </tr>
                    ) : (
                      rows.map((r) => {
                        const net = lineNet(r);
                        const vat = lineVat(r);
                        const otv = lineOtv(r);
                        const inputQty = parseNum(r.return_qty_input) ?? 0;
                        const isOver = inputQty > 0 && inputQty - r.remaining_quantity > 0.0001;
                        const remainingAfterInput = r.remaining_quantity - Math.max(0, inputQty);
                        const isFullyReturned = r.remaining_quantity <= 0.0001;
                        const hdrLoc = faturaLineLocationSummary(
                          r.branch_id,
                          r.warehouse_id,
                          warehouseById,
                          branchById,
                        );
                        const cellTd: CSSProperties = {
                          padding: '6px 8px',
                          borderBottom: '1px solid var(--pm-border-soft)',
                          background: isOver
                            ? 'rgba(254,226,226,0.45)'
                            : isFullyReturned
                              ? 'rgba(248,250,252,0.7)'
                              : undefined,
                          verticalAlign: 'middle',
                        };
                        return (
                          <tr key={r.source_purchase_receipt_line_id}>
                            <td
                              style={{
                                ...cellTd,
                                textAlign: 'center',
                                width: 40,
                                fontSize: 12,
                                fontWeight: 600,
                                color: 'var(--pm-ink-3)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {r.line_no}
                            </td>
                            <td style={{ ...cellTd, minWidth: 220 }}>
                              <span
                                style={{
                                  display: 'block',
                                  fontSize: 12.5,
                                  fontWeight: 600,
                                  color: 'var(--pm-ink)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={matName(r.material_id)}
                              >
                                {matName(r.material_id)}
                              </span>
                              {((browseOnly && browseSelectedSafSnapshots.length > 1) ||
                                (!browseOnly && selectedSourceReceipts.length > 1)) ? (
                                <span
                                  style={{
                                    marginTop: 2,
                                    display: 'block',
                                    fontSize: 10.5,
                                    fontWeight: 600,
                                    color: 'var(--pm-ink-3)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  Kaynak: {r.source_label}
                                </span>
                              ) : null}
                              {hdrLoc ? (
                                <span
                                  style={{
                                    marginTop: 2,
                                    display: 'block',
                                    fontSize: 10.5,
                                    fontWeight: 600,
                                    color: 'var(--pm-ink-3)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  Şube / depo: {hdrLoc}
                                </span>
                              ) : null}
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
                              {uomName(r.unit_of_measure_id)}
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 96,
                                textAlign: 'right',
                                fontSize: 12,
                                color: 'var(--pm-ink-2)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {fmtQty(r.invoiced_quantity)}
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 96,
                                textAlign: 'right',
                                fontSize: 12,
                                color: 'var(--pm-ink-2)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {fmtQty(r.already_returned_quantity)}
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 96,
                                textAlign: 'right',
                                fontSize: 12,
                                fontWeight: 600,
                                color: isOver ? '#be123c' : '#047857',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {fmtQty(Math.max(0, remainingAfterInput))}
                            </td>
                            <td style={{ ...cellTd, width: 110 }}>
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'flex-end',
                                  gap: 2,
                                }}
                              >
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={r.return_qty_input}
                                  onChange={(e) =>
                                    updateRow(r.source_purchase_receipt_line_id, e.target.value)
                                  }
                                  disabled={browseOnly || isFullyReturned}
                                  placeholder={isFullyReturned ? '—' : '0'}
                                  aria-label={`Satır ${r.line_no} iade miktarı`}
                                  style={{
                                    ...prmCellInput,
                                    textAlign: 'right',
                                    fontVariantNumeric: 'tabular-nums',
                                    fontWeight: 600,
                                    ...(isOver
                                      ? {
                                          borderColor: '#fb7185',
                                          boxShadow: '0 0 0 2px rgba(254,205,211,0.6)',
                                        }
                                      : null),
                                    ...(isFullyReturned
                                      ? { opacity: 0.6, cursor: 'not-allowed' }
                                      : null),
                                  }}
                                />
                                {isOver ? (
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 500,
                                      color: '#be123c',
                                    }}
                                  >
                                    Maks. {fmtQty(r.remaining_quantity)}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 110,
                                textAlign: 'right',
                                fontSize: 12,
                                color: 'var(--pm-ink-2)',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {fmtMoney(r.unit_price)}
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
                              {fmtMoney(net)}
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 72,
                                textAlign: 'right',
                                fontSize: 12,
                                color: 'var(--pm-ink-2)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              %{formatDecimal(String(r.vat_rate_percent), 0)}
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 72,
                                textAlign: 'right',
                                fontSize: 12,
                                color: 'var(--pm-ink-2)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              %{formatDecimal(String(r.additional_tax_rate_percent), 0)}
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
                              {fmtMoney(net + vat + otv)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                    {rows.length ? (
                      <tr
                        style={{
                          background: 'rgba(232,244,255,0.5)',
                          borderTop: '2px solid var(--pm-border)',
                        }}
                      >
                        <td
                          colSpan={6}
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
                          Toplam (iade)
                        </td>
                        <td
                          style={{
                            padding: '9px 10px',
                            textAlign: 'right',
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#be123c',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {fmtQty(enteredQtySum)}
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
                          {fmtMoney(totals.net)}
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
                          <div>KDV {fmtMoney(totals.vat)}</div>
                          <div>ÖTV {fmtMoney(totals.otv)}</div>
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
                          {fmtMoney(totals.gross)}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>

            {!browseOnly ? (
              rows.length > 10 ? (
                <details
                  style={{
                    marginTop: 12,
                    borderRadius: 10,
                    border: '1px solid var(--pm-border-soft)',
                    background: 'rgba(248,251,255,0.6)',
                    padding: '0 12px',
                  }}
                >
                  <summary
                    style={{
                      cursor: 'pointer',
                      userSelect: 'none',
                      padding: '10px 0',
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: 'var(--pm-ink-2)',
                      listStyle: 'none',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 6 }}>
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--pm-primary)' }} aria-hidden />
                      <span>Kayıt sonrası işlemler (detay)</span>
                      <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--pm-ink-3)' }} />
                    </span>
                  </summary>
                  <div style={{ paddingBottom: 12, paddingLeft: 22, fontSize: 11.5, color: 'var(--pm-ink-2)' }}>
                    SAFI numarası atanır; stok çıkışı (122), MAP güncellemesi ve tedarikçi cari fişi oluşur. Aynı
                    SAF için kısmi iadelere izin verilir.
                  </div>
                </details>
              ) : (
                <p style={{ marginTop: 12, fontSize: 11.5, color: 'var(--pm-ink-2)', lineHeight: 1.5 }}>
                  <Info className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5" style={{ color: 'var(--pm-primary)' }} aria-hidden />
                  Kayıtta SAFI atanır; stok çıkışı (122), MAP ve tedarikçi cari fişi oluşur. Kısmi iade mümkündür.
                </p>
              )
            ) : null}

            {fullyReturnable ? (
              <div
                style={{
                  marginTop: 12,
                  borderRadius: 8,
                  border: '1px solid rgba(245,158,11,0.4)',
                  background: 'rgba(254,243,199,0.6)',
                  padding: '8px 12px',
                  fontSize: 11.5,
                  color: '#78350f',
                }}
              >
                <ShieldAlert className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5" aria-hidden />
                Kaynak SAF için iade edilebilir miktar kalmadı.
              </div>
            ) : null}

            {!browseOnly && !validation.ok && supplierInvoiceNo.trim() ? (
              <div
                style={{
                  marginTop: 12,
                  borderRadius: 8,
                  border: '1px solid rgba(245,158,11,0.4)',
                  background: 'rgba(254,243,199,0.6)',
                  padding: '8px 12px',
                  fontSize: 11.5,
                  color: '#78350f',
                }}
              >
                <ShieldAlert className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5" aria-hidden />
                {validation.reason}
              </div>
            ) : null}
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
          {/* İade Özeti */}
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
              İade Özeti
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
              Ödenecek İade Tutarı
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
              {sourceCurrency === 'TRY'
                ? `₺${fmtMoney(totals.gross)}`
                : `${fmtMoney(totals.gross)} ${sourceCurrency}`}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 3 }}>
              {rows.length} satır · KDV ve ÖTV dahil
            </div>
            <div
              style={{
                marginTop: 12,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                fontSize: 11,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <div style={{ borderRadius: 8, background: 'rgba(248,250,252,0.9)', padding: '6px 8px' }}>
                <div style={{ color: 'var(--pm-ink-3)' }}>Matrah</div>
                <div className="pr-mono" style={{ fontWeight: 600, color: 'var(--pm-ink)' }}>
                  {fmtMoney(totals.net)}
                </div>
              </div>
              <div style={{ borderRadius: 8, background: 'rgba(248,250,252,0.9)', padding: '6px 8px' }}>
                <div style={{ color: 'var(--pm-ink-3)' }}>Vergi</div>
                <div className="pr-mono" style={{ fontWeight: 600, color: 'var(--pm-ink)' }}>
                  {fmtMoney(totals.vat + totals.otv)}
                </div>
              </div>
              <div style={{ borderRadius: 8, background: 'rgba(254,242,242,0.9)', padding: '6px 8px' }}>
                <div style={{ color: '#b91c1c' }}>Bu iade</div>
                <div className="pr-mono" style={{ fontWeight: 600, color: '#b91c1c' }}>
                  {fmtQty(enteredQtySum)}
                </div>
              </div>
              <div style={{ borderRadius: 8, background: 'rgba(236,253,245,0.9)', padding: '6px 8px' }}>
                <div style={{ color: '#047857' }}>Kalan</div>
                <div className="pr-mono" style={{ fontWeight: 600, color: '#047857' }}>
                  {fmtQty(remainingAfterEntrySum)}
                </div>
              </div>
            </div>
          </div>

          {/* Özet */}
          <PrmSidePanelCard title="Özet" icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <PrmRowKV label="Kaynak SAF" value={selectedSafNo || '—'} mono />
              <PrmRowKV label="Tedarikçi" value={supplierTxt} />
              <PrmRowKV label="Para birimi" value={sourceCurrency} mono />
              <PrmRowKV label="Kalem sayısı" value={String(rows.length)} mono />
              <PrmRowKV label="Matrah" value={fmtMoney(totals.net)} mono />
              <PrmRowKV
                label="Vergi (KDV+ÖTV)"
                value={`${fmtMoney(totals.vat)} + ${fmtMoney(totals.otv)}`}
                mono
              />
              <PrmRowKV
                label="İşlem durumu"
                value={browseOnly ? 'Sistemde' : 'Yeni'}
              />
            </div>
          </PrmSidePanelCard>

          {/* Kontrol Listesi */}
          {!browseOnly ? (
            <PrmSidePanelCard
              title="Kontrol Listesi"
              icon={<ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[
                  { ok: hasSource, label: 'Kaynak SAF seçili' },
                  { ok: Boolean(supplierInvoiceNo.trim()), label: 'Tedarikçi iade fatura no' },
                  { ok: Boolean(receiptDate), label: 'İade belge tarihi' },
                  { ok: Boolean(invoiceDate), label: 'Belge tarihi (SAFI)' },
                  { ok: enteredQtySum > 0, label: 'En az bir iade miktarı' },
                  { ok: validation.ok, label: 'İade miktarları geçerli' },
                  { ok: !fullyReturnable, label: 'İade edilebilir miktar var' },
                ].map((row) => (
                  <PrmCheckItem key={row.label} ok={row.ok} label={row.label} />
                ))}
              </div>
              {!validation.ok && validation.reason ? (
                <p style={{ marginTop: 10, fontSize: 11, color: '#b45309', lineHeight: 1.5 }}>
                  {validation.reason}
                </p>
              ) : null}
            </PrmSidePanelCard>
          ) : null}

          {/* Aksiyonlar — sağ özet paneliyle birlikte sticky kalır */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{renderActions('panel')}</div>
            {!browseOnly ? (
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
                  Kayıtta SAFI atanır; stok çıkışı (122) ve tedarikçi cari fişi oluşur. Belge numarası kayıt
                  sonrası özetin üstünde görünür.
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {sourcePickerOpen ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Çoklu seçim</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">Kaynak SAF seçimi</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--pr-ink-2)]">
                  İşaretlenen SAF kayıtlarının iade satırları tek SAFI altında birleşir.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-600 hover:bg-white hover:text-slate-900"
                onClick={() => setSourcePickerOpen(false)}
                aria-label="Kaynak seçim penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="border-b border-slate-200 bg-white px-4 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
                  <input
                    type="text"
                    value={sourcePickerQuery}
                    onChange={(e) => setSourcePickerQuery(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none ring-sky-500/15 transition focus:border-sky-400 focus:ring-4"
                    placeholder="SAF, fatura no veya tedarikçi…"
                    autoFocus
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-sky-100 px-3 py-1.5 text-xs font-bold text-sky-900">
                    {sourceDraftIds.length} seçildi
                  </span>
                  {sourceDraftIds.length > 0 ? (
                    <button
                      type="button"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      onClick={() => setSourceDraftIds([])}
                    >
                      Temizle
                    </button>
                  ) : null}
                </div>
              </div>
              {sourcePickerAnchor ? (
                <p className="mt-2 text-[11px] font-medium text-[var(--pr-ink-2)]">
                  Liste; ilk seçime göre tedarikçi, para birimi ve şube ile sınırlı:{' '}
                  <span className="font-bold text-[var(--pr-ink-2)]">
                    {partnerLabel(sourcePickerAnchor.partner_id, suppliers)} ·{' '}
                    {(sourcePickerAnchor.currency_code || 'TRY').trim()}
                    {(() => {
                      const loc = receiptStockLocationSummary(sourcePickerAnchor, warehouseById, branchById);
                      return loc ? ` · ${loc}` : '';
                    })()}
                  </span>
                </p>
              ) : (
                <p className="mt-2 text-[11px] font-medium text-[var(--pr-ink-2)]">
                  Önce bir SAF seçin; liste uyumlu belgelerle daralır.
                </p>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-3">
              {sourcePickerRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-2)]">
                  Uygun SAF bulunamadı.
                </div>
              ) : (
                <div className="grid gap-2">
                  {sourcePickerRows.map((r) => {
                    const selected = sourceDraftIds.includes(r.id);
                    const members = returnableInvoiceMembersByKey.get(r.supplier_purchase_invoice_group_id?.trim() || r.id) ?? [r];
                    const doc =
                      r.purchase_invoice_document_no?.trim() ||
                      r.supplier_purchase_invoice_no?.trim() ||
                      r.id.slice(0, 8);
                    const lineCount = r.lines?.length ?? 0;
                    const makLabel = members.length > 1 ? `${members.length} MAK` : members[0]?.document_no?.trim() || 'MAK';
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
                        onClick={() => toggleSourceDraft(r.id)}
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
                              {makLabel}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {lineCount} satır
                            </span>
                          </span>
                          <span className="mt-1 block truncate text-xs text-[var(--pr-ink-2)]">
                            {partnerLabel(r.partner_id, suppliers)} · {(r.currency_code || 'TRY').trim()}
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
            <div className="flex flex-col gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-[var(--pr-ink-2)]">
                {sourceDraftIds.length > 0
                  ? `${sourceDraftIds.length} SAF tek iadeye bağlanacak.`
                  : 'En az bir SAF seçin.'}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  onClick={() => setSourcePickerOpen(false)}
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={applySourceSelection}
                  disabled={sourceDraftIds.length === 0}
                >
                  Seçilenleri ekle
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <ProcurementConfirmDialog
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void onSubmit()}
        title="İade faturası kaydı"
        message={`Toplam ${fmtMoney(totals.gross)} ${sourceCurrency}. SAFI atanır; stok çıkışı ve cari fiş oluşur.\n\nOnaylıyor musunuz?`}
        confirmLabel="Kaydet"
        cancelLabel="Vazgeç"
        confirmLoading={submitting}
        tone="positive"
      />

      <ProcurementErrorDialog
        open={!!errorMsg}
        onClose={() => setErrorMsg(null)}
        title="İade faturası oluşturulamadı"
        message={errorMsg ?? ''}
      />

      <ProcurementDocumentSuccessDialog
        open={!!successPayload}
        onClose={handleSuccessClose}
        title="İade faturası oluşturuldu"
        badge="SAFI"
        message={
          successPayload?.einvoiceOk
            ? 'Kayıt tamamlandı; stok (122) ve cari fiş güncellendi, tedarikçiye iade e-faturası oluşturuldu.'
            : 'Kayıt tamamlandı; stok (122) ve cari fiş güncellendi.'
        }
        documentNo={successPayload?.safiNo ?? '—'}
        documentNoLabel="SAFI belge numarası"
        extraLines={[
          ...(successPayload?.miaNo
            ? [{ label: 'Mal kabul iade (MIA, legacy)', value: successPayload.miaNo }]
            : []),
          ...(successPayload?.einvoiceText
            ? [{ label: 'İade e-Faturası', value: successPayload.einvoiceText }]
            : []),
        ]}
      />
    </div>
  );
}
