'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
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
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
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
  createPurchaseReturn,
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
import {
  inputClass,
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
  } | null>(null);

  useEffect(() => {
    if (viewReceiptId) return;
    if (sourceId) setSelectedSourceIds([sourceId]);
    else if (forceBlankNew) setSelectedSourceIds([]);
  }, [forceBlankNew, sourceId, viewReceiptId]);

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

  /** Üst bilgiler / kalemler / kayıt — tedarikçi fatura girişi stepper ile aynı mantık (salt görsel). */
  const returnStepActive = useMemo(() => {
    const browse = Boolean(viewReceiptId.trim()) && postedReturnReceipt != null;
    const effSrc = browse || Boolean(source);
    if (browse) return 3;
    if (!effSrc) return 1;
    if (!supplierInvoiceNo.trim() || !receiptDate.trim() || !invoiceDate.trim()) return 1;
    if (!validation.ok) return 2;
    return 3;
  }, [
    viewReceiptId,
    postedReturnReceipt,
    source,
    supplierInvoiceNo,
    receiptDate,
    invoiceDate,
    validation.ok,
  ]);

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
      const created = await createPurchaseReturn({
        source_purchase_receipt_id: source.source_purchase_receipt_id,
        source_purchase_receipt_ids: selectedSourceIds,
        receipt_date: receiptDate,
        invoice_date: invoiceDate,
        supplier_purchase_invoice_no: supplierInvoiceNo.trim(),
        supplier_invoice_doc_kind: 'INVOICE_RETURN',
        // Vade ve ödeme koşulu iade ekranında girilmez; backend
        // tedarikçi cari iade fişinin (borç) vade alanını boş geçer.
        payment_term_days: null,
        due_date: null,
        lines: linesPayload,
      });
      const mia = created.document_no?.trim();
      setSuccessPayload({
        safiNo: created.purchase_invoice_document_no?.trim() || '—',
        ...(mia ? { miaNo: mia } : {}),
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
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
        {viewReceiptId.trim() ? 'İade belgesi yükleniyor…' : 'Kaynak fatura yükleniyor…'}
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

  // Üst-bilgi salt-okunur input/label sınıfları (normal fatura ekranıyla aynı).
  const lbl = 'pr-field-label';
  const inp = cn(inputClass, 'pr-inp pr-inp-elevate w-full');
  const inpReadonly = cn(
    inputClass,
    'pr-inp pr-inp-elevate w-full min-h-9 cursor-not-allowed bg-[var(--pr-paper)]/80',
  );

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

  return (
    <div className="pr-page pr-page-has-sticky-footer max-w-full">
      <div className="pr-page-hd pr-entry-header">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            Satınalma iade faturası
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            {browseOnly ? (
              <>
                Yeni iade için{' '}
                <Link
                  href={PROCUREMENT_FATURA_IADE_YENI_HREF}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  iade faturası girişi
                </Link>{' '}
                veya{' '}
                <Link
                  href={PROCUREMENT_FATURA_LISTE_HREF}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  fatura listesi
                </Link>
                .
              </>
            ) : (
              <>
                Kaynak <span className="font-medium text-[var(--pr-ink-2)]">SAF</span> belgesi üzerinden satır
                seçip iade miktarını girin; tek atışta{' '}
                <span className="pr-mono font-medium text-[var(--pr-blue)]">SAFI</span> numaralı satın alma iade
                faturası, <strong className="font-semibold text-[var(--pr-ink-2)]">122</strong> stok çıkışı ve
                tedarikçi cari iade fişi (borç yönü) oluşur. Ayrı mal kabul (MIA) belgesi oluşturulmaz.
                <Link
                  href={PROCUREMENT_FATURA_LISTE_HREF}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  Fatura listesine dön
                </Link>
                .
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:gap-2">
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-center text-xs font-semibold tracking-wide text-rose-900 sm:whitespace-nowrap">
            Satınalma iade faturası
          </div>
          <Link
            href={PROCUREMENT_FATURA_LISTE_HREF}
            className="pr-btn pr-btn-outline pr-btn-sm gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Fatura listesine dön
          </Link>
        </div>
      </div>

      {loadError ? (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <ShieldAlert className="-mt-0.5 mr-1.5 inline h-4 w-4" /> {loadError}
        </div>
      ) : null}

      <div className="pr-stepper" data-active-step={returnStepActive} aria-hidden>
        {(
          [
            {
              n: 1,
              label: 'Üst bilgiler',
              desc: 'Kaynak SAF seçimi, cari bilgisi ve iade fatura üst alanları',
            },
            { n: 2, label: 'İade kalemleri', desc: 'Satır bazında iade miktarı ve tutar özeti' },
            {
              n: 3,
              label: 'Kayıt',
              desc: 'Onay sonrası SAFI numarası, stok çıkışı ve tedarikçi cari iade fişi',
            },
          ] as const
        ).map((s) => (
          <div
            key={s.n}
            className={cn(
              'pr-step-item',
              returnStepActive === s.n && 'pr-step-item-active',
              returnStepActive > s.n && 'pr-step-item-done',
            )}
          >
            <div className="pr-step-num">{returnStepActive > s.n ? '✓' : s.n}</div>
            <div className="min-w-0">
              <div className="pr-step-label">{s.label}</div>
              <div className="pr-step-desc">{s.desc}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="pr-form-layout pr-return-form-layout pr-mak-form-layout">
        <div className="flex min-w-0 flex-col gap-5">
          {/* 1 — Kaynak fatura bilgileri (salt okunur) */}
          <div className="pr-card pr-return-ust-card">
            <div className="pr-card-hd pr-return-ust-card-hd">
              <div className="pr-card-title pr-return-ust-card-title">
                <span className="pr-card-num">1</span>
                <div className="min-w-0">
                  <span className="block leading-tight">Kaynak fatura</span>
                  <span className="mt-0.5 block text-[11px] font-medium leading-snug text-[var(--pr-ink-3)]">
                    {browseOnly
                      ? 'Bu kayıtta kullanılan kaynak SAF belgeleri ve cari bilgisi salt okunur.'
                      : 'İade edilecek SAF belgelerini çoklu seçimle seçin; tedarikçi ve para birimi kaynak faturalardan gelir.'}
                  </span>
                </div>
              </div>
              <span className="pr-card-hint pr-return-ust-card-hint shrink-0">
                {browseOnly ? 'Salt okunur' : 'Kaynak SAF'}
              </span>
            </div>
            <div className="pr-card-body pr-return-ust-card-body space-y-5">
              <div className="pr-talep-ust-bilgi-row">
                <div className="pr-talep-field min-w-0 max-w-full">
                  {browseOnly ? (
                    <>
                      <div className="min-w-0">
                        <label className={cn(lbl, 'flex items-center gap-1')}>
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                          Satın alma fatura no (SAF)
                        </label>
                        <div
                          className={cn(
                            inpReadonly,
                            'flex h-11 w-full cursor-not-allowed items-center justify-between px-3',
                          )}
                          role="presentation"
                          aria-hidden
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-bold text-[var(--pr-ink)]">
                              {browseSelectedSafSnapshots.length > 0
                                ? `${browseSelectedSafSnapshots.length} SAF seçildi`
                                : 'Kaynak SAF yok'}
                            </span>
                            <span className="block truncate text-[11px] text-[var(--pr-ink-3)]">
                              Bu kayıtta kullanılmış kaynak SAF belgeleri (salt okunur)
                            </span>
                          </span>
                          <span className="ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700">
                            <ListChecks className="h-3.5 w-3.5" aria-hidden />
                            Özet
                          </span>
                        </div>
                      </div>
                      {browseSelectedSafSnapshots.length > 0 ? (
                        <div className="mt-2 rounded-xl border border-[var(--pr-line)] bg-white p-2 shadow-sm">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--pr-ink-3)]">
                              Seçilen kaynak faturalar
                            </div>
                            <div className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-900">
                              {browseSelectedSafSnapshots.length} SAF
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            {browseSelectedSafSnapshots.map((card, idx) => (
                              <div
                                key={card.key}
                                className="flex min-w-0 items-start gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-2.5 py-1.5 text-[11px] text-sky-950"
                              >
                                <span className="inline-flex mt-px h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[9px] text-white">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-baseline gap-2 font-bold">
                                    <span className="pr-mono truncate">{card.label}</span>
                                  </div>
                                  <div className="mt-0.5 text-[10px] font-medium text-sky-800">
                                    {card.lineCount} satır iade tablosuna eklendi
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <label className={cn(lbl, 'flex items-center gap-1')}>
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Satın alma fatura no (SAF)
                      </label>
                      <button
                        type="button"
                        className={cn(
                          'flex h-11 w-full items-center justify-between rounded-xl border px-3 text-left text-sm shadow-sm transition',
                          groupedReturnableInvoices.length === 0
                            ? 'cursor-not-allowed border-[var(--pr-line)] bg-[var(--pr-paper)] text-[var(--pr-ink-3)]'
                            : 'border-sky-300 bg-white text-[var(--pr-ink)] hover:border-sky-500 hover:bg-sky-50',
                        )}
                        onClick={openSourcePicker}
                        disabled={groupedReturnableInvoices.length === 0}
                        aria-label="Çoklu kaynak SAF seçimi aç"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-bold">
                            {selectedSourceReceipts.length > 0
                              ? `${selectedSourceReceipts.length} SAF seçildi`
                              : 'Çoklu SAF seç'}
                          </span>
                          <span className="block truncate text-[11px] text-[var(--pr-ink-3)]">
                            Checkbox ile birden fazla kaynak faturayı işaretleyin
                          </span>
                        </span>
                        <span className="ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-bold text-white">
                          <ListChecks className="h-3.5 w-3.5" aria-hidden />
                          Seç
                        </span>
                      </button>
                      {selectedSourceReceipts.length > 0 ? (
                        <div className="mt-2 rounded-xl border border-[var(--pr-line)] bg-white p-2 shadow-sm">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--pr-ink-3)]">
                              Seçilen kaynak faturalar
                            </div>
                            <div className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-900">
                              {selectedSourceReceipts.length} SAF
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            {selectedSourceReceipts.map((r, idx) => {
                              const label =
                                r.purchase_invoice_document_no?.trim() ||
                                r.supplier_purchase_invoice_no?.trim() ||
                                r.id.slice(0, 8);
                              const lineCount = r.lines?.length ?? 0;
                              return (
                                <div
                                  key={r.id}
                                  className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-2.5 py-1.5 text-[11px] text-sky-950"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 font-bold">
                                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[9px] text-white">
                                        {idx + 1}
                                      </span>
                                      <span className="pr-mono truncate">{label}</span>
                                    </div>
                                    <div className="mt-0.5 text-[10px] font-medium text-sky-800">
                                      {lineCount} satır iade tablosuna eklendi
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="shrink-0 rounded-md border border-sky-200 bg-white px-2 py-1 text-[10px] font-bold text-sky-800 hover:border-sky-300 hover:bg-sky-50"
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
                    </>
                  )}
                </div>
                <div className="pr-talep-field min-w-0 max-w-full">
                  <label className={cn(lbl, 'flex items-center gap-1')}>
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                    Tedarikçi
                  </label>
                  <input
                    type="text"
                    readOnly
                    aria-readonly
                    className={cn(inpReadonly, 'truncate text-sm font-medium text-[var(--pr-ink-2)]')}
                    value={supplierTxt}
                    title={supplierTxt}
                  />
                  <SupplierVoucherBalancePanel
                    partnerId={
                      browseOnly ? postedReturnReceipt?.partner_id ?? null : source?.partner_id ?? null
                    }
                    procShell
                  />
                </div>
              </div>
              <div className="pr-talep-personel-aciklama-row">
                <div className="pr-talep-field pr-talep-field-panel min-w-0">
                  <label className={cn(lbl, 'flex items-center gap-1')}>
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                    Tedarikçi alış fatura no
                  </label>
                  <input
                    type="text"
                    readOnly
                    aria-readonly
                    className={cn(inpReadonly, 'pr-mono text-sm text-[var(--pr-ink-2)]')}
                    value={sourceSupplierInvoiceNo || '—'}
                  />
                </div>
                <div className="pr-talep-field pr-talep-field-panel min-w-0">
                  <label className={cn(lbl, 'flex items-center gap-1')}>
                    <FileText className="pointer-events-none h-3.5 w-3.5 shrink-0 opacity-0" aria-hidden />
                    Para birimi
                  </label>
                  <input
                    type="text"
                    readOnly
                    aria-readonly
                    className={cn(inpReadonly, 'tabular-nums text-sm font-medium text-[var(--pr-ink-2)]')}
                    value={sourceCurrency}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 2 — İade fatura bilgileri */}
          <div className="pr-card pr-return-ust-card">
            <div className="pr-card-hd pr-return-ust-card-hd">
              <div className="pr-card-title pr-return-ust-card-title">
                <span className="pr-card-num">2</span>
                <div className="min-w-0">
                  <span className="block leading-tight">İade fatura bilgileri</span>
                  <span className="mt-0.5 block text-[11px] font-medium leading-snug text-[var(--pr-ink-3)]">
                    {browseOnly
                      ? 'Kayıtlı iade belgesinin numara ve tarih alanları salt okunur.'
                      : 'Tedarikçi iade fatura numarası zorunlu; belge tarihleri kayıt için gereklidir.'}
                  </span>
                </div>
              </div>
              <span className="pr-card-hint pr-return-ust-card-hint shrink-0">
                {browseOnly ? 'Salt okunur' : 'İade tanımı'}
              </span>
            </div>
            <div className="pr-card-body pr-return-ust-card-body space-y-5">
              <div className="pr-talep-personel-aciklama-row">
                <div className="pr-talep-field pr-talep-field-panel min-w-0">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="pr-talep-field min-w-0">
                      <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="ret-supplier-no">
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden />
                        Tedarikçi iade fatura no {!browseOnly ? <span className="text-rose-600">*</span> : null}
                      </label>
                      <input
                        id="ret-supplier-no"
                        type="text"
                        className={cn(browseOnly ? inpReadonly : inp, 'min-h-9')}
                        readOnly={browseOnly}
                        value={supplierInvoiceNo}
                        onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                        placeholder="Örn. IADE-2026-000123"
                        maxLength={64}
                        disabled={!browseOnly && !effectiveHasSource}
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Tedarikçinin (e-Fatura mükellefi ise) düzenlediği iade faturasındaki resmi numaradır;
                        e-Fatura kullanıcıları için iadeyi alıcı düzenliyorsa kendi iade faturanızın numarası.
                      </p>
                    </div>
                    <div className="pr-talep-field min-w-0">
                      <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="ret-doctype-ro">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Fatura türü
                      </label>
                      <input
                        id="ret-doctype-ro"
                        type="text"
                        readOnly
                        aria-readonly
                        tabIndex={-1}
                        className={inpReadonly}
                        value="Fatura iadesi"
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Satın alma iade faturası için belge türü her zaman{' '}
                        <strong className="text-[var(--pr-ink-2)]">fatura iadesi</strong> (cari fişte PRI) olarak
                        kaydedilir.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="pr-talep-field pr-talep-field-panel min-w-0">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="pr-talep-field min-w-0">
                      <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="ret-receipt-date">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        İade belge tarihi
                      </label>
                      <input
                        id="ret-receipt-date"
                        type="date"
                        className={cn(browseOnly ? inpReadonly : inp, 'min-h-9')}
                        value={receiptDate}
                        onChange={(e) => setReceiptDate(e.target.value)}
                        disabled={browseOnly || !effectiveHasSource}
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        İade kaydının işlem / belge takvim günü (mal kabul listesinde ayrı satır oluşturmaz).
                      </p>
                    </div>
                    <div className="pr-talep-field min-w-0">
                      <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="ret-invoice-date">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Belge tarihi (SAFI)
                      </label>
                      <input
                        id="ret-invoice-date"
                        type="date"
                        className={cn(browseOnly ? inpReadonly : inp, 'min-h-9')}
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        disabled={browseOnly || !effectiveHasSource}
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        İade faturasının efektif tarihi; mali yıl bu tarihten türetilir.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sağ bilgi paneli — toplam özeti alttaki sabit bara taşındı. */}
        <aside className="pr-side-panel pr-mak-side-panel w-full min-w-0" aria-label="İade faturası belge bilgisi">
          <ProcurementBelgeFiscalBlock
            belgeValue={
              browseOnly
                ? postedReturnReceipt!.purchase_invoice_document_no?.trim() ?? ''
                : successPayload?.safiNo && successPayload.safiNo !== '—'
                  ? successPayload.safiNo
                  : ''
            }
            isUnassigned={browseOnly ? false : true}
          />
          <p className="mt-2 text-[10px] leading-snug text-[var(--pr-ink-3)]">
            {browseOnly ? (
              <>
                <span className="font-semibold text-[var(--pr-ink-2)]">SAFI</span> belge numarası ve mali yıl bu
                kayıtta atanmıştır. Kaynak SAF:{' '}
                <span className="pr-mono font-medium text-[var(--pr-ink-2)]">{selectedSafNo || '—'}</span>.
              </>
            ) : (
              <>
                <span className="font-semibold text-[var(--pr-ink-2)]">SAFI</span> belge numarası ve mali yıl,
                iade kaydı tamamlandığında sistem tarafından atanır. Kaynak SAF:{' '}
                <span className="pr-mono font-medium text-[var(--pr-ink-2)]">{selectedSafNo || '—'}</span>.
              </>
            )}
          </p>

          <div className="pr-mini-card pr-return-side-total-card">
            <div className="pr-mini-card-title">
              <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
              Tutar özeti
            </div>
            <div className="pr-summary-total-val pr-mono">
              {sourceCurrency === 'TRY'
                ? `₺${fmtMoney(totals.gross)}`
                : `${fmtMoney(totals.gross)} ${sourceCurrency}`}
            </div>
            <div className="pr-summary-label">KDV ve ÖTV dahil iade tutarı</div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] tabular-nums">
              <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                <div className="text-[var(--pr-ink-3)]">Matrah</div>
                <div className="pr-mono font-semibold text-[var(--pr-ink)]">{fmtMoney(totals.net)}</div>
              </div>
              <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                <div className="text-[var(--pr-ink-3)]">Vergi</div>
                <div className="pr-mono font-semibold text-[var(--pr-ink)]">
                  {fmtMoney(totals.vat + totals.otv)}
                </div>
              </div>
              <div className="rounded-lg bg-rose-50 px-2 py-1.5">
                <div className="text-rose-700/75">Bu iade</div>
                <div className="pr-mono font-semibold text-rose-700">{fmtQty(enteredQtySum)}</div>
              </div>
              <div className="rounded-lg bg-emerald-50 px-2 py-1.5">
                <div className="text-emerald-700/75">Kalan</div>
                <div className="pr-mono font-semibold text-emerald-700">{fmtQty(remainingAfterEntrySum)}</div>
              </div>
            </div>
          </div>
        </aside>

        {/* 3 — İade satırları (yan paneller dolduktan sonra full-width) */}
        <div className="pr-full-width">
          <div className="pr-card">
            <div className="pr-card-hd">
              <div className="flex flex-wrap items-center gap-2">
                <div className="pr-card-title">
                  <span className="pr-card-num">3</span>
                  İade kalemleri
                </div>
                {rows.length > 0 ? (
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900">
                    {rows.length} kalem · tablo içinde kaydır
                  </span>
                ) : null}
              </div>
              <span className="pr-card-hint">
                {browseOnly
                  ? `${rows.length} kalem — kesinleşmiş iade miktarları`
                  : `${rows.length} kaynak satır — yalnızca iade miktarı sıfırdan büyük olanlar iadeye yansır`}
              </span>
            </div>
            <div className="pr-card-body p-0">
              <div className="pr-iade-tbl-wrap overflow-auto px-4 py-3">
                {rows.length > 8 ? (
                  <div className="sticky top-0 z-[4] mb-2 rounded-xl border border-sky-200 bg-sky-50/95 px-3 py-2 text-[12px] font-semibold text-sky-950 shadow-sm">
                    Bu alanda {rows.length} iade kalemi var. Kalemleri görmek için tablo içinde aşağı kaydırın; sayfa sabit kalır.
                  </div>
                ) : null}
                <table className="pr-iade-tbl">
                  <colgroup>
                    <col className="pr-iade-c-no" />
                    <col className="pr-iade-c-mat" />
                    <col className="pr-iade-c-uom" />
                    <col className="pr-iade-c-qty" />
                    <col className="pr-iade-c-qty" />
                    <col className="pr-iade-c-qty" />
                    <col className="pr-iade-c-input" />
                    <col className="pr-iade-c-money" />
                    <col className="pr-iade-c-money" />
                    <col className="pr-iade-c-rate" />
                    <col className="pr-iade-c-rate" />
                    <col className="pr-iade-c-total" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="text-center">#</th>
                      <th className="text-left">Malzeme</th>
                      <th className="text-center" title="Ölçü birimi">Birim</th>
                      <th className="pr-iade-th-grp text-right" title="Faturadaki orijinal miktar">
                        Faturadaki
                      </th>
                      <th className="pr-iade-th-grp text-right" title="Bu satır için daha önce iade edilen toplam">
                        Daha önce iade
                      </th>
                      <th className="pr-iade-th-grp text-right text-emerald-700" title="İade edilebilecek kalan miktar">
                        Kalan
                      </th>
                      <th className="pr-iade-th-grp text-right text-rose-700">İade miktarı</th>
                      <th className="text-right">B. fiyat</th>
                      <th className="text-right">Net</th>
                      <th className="text-right">KDV %</th>
                      <th className="text-right">ÖTV %</th>
                      <th className="pr-iade-th-total text-right">Satır toplam</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-4 py-8 text-center text-xs text-[var(--pr-ink-3)]">
                          Kaynak fatura seçildiğinde iade edilebilir kalemler burada listelenir.
                        </td>
                      </tr>
                    ) : (
                      rows.map((r) => {
                      const net = lineNet(r);
                      const vat = lineVat(r);
                      const otv = lineOtv(r);
                      const inputQty = parseNum(r.return_qty_input) ?? 0;
                      const isOver =
                        inputQty > 0 && inputQty - r.remaining_quantity > 0.0001;
                      const remainingAfterInput = r.remaining_quantity - Math.max(0, inputQty);
                      const isFullyReturned = r.remaining_quantity <= 0.0001;
                      const hdrLoc = faturaLineLocationSummary(
                        r.branch_id,
                        r.warehouse_id,
                        warehouseById,
                        branchById,
                      );
                      return (
                        <tr
                          key={r.source_purchase_receipt_line_id}
                          className={cn(
                            isFullyReturned && 'pr-iade-row-done',
                            isOver && 'pr-iade-row-over',
                          )}
                        >
                          <td className="text-center font-semibold text-[var(--pr-ink-3)] tabular-nums">
                            {r.line_no}
                          </td>
                          <td className="align-middle">
                            <span
                              className="block truncate text-[var(--pr-ink)] font-medium"
                              title={matName(r.material_id)}
                            >
                              {matName(r.material_id)}
                            </span>
                            {((browseOnly && browseSelectedSafSnapshots.length > 1) ||
                              (!browseOnly && selectedSourceReceipts.length > 1)) ? (
                              <span className="mt-0.5 block truncate text-[10px] font-semibold text-[var(--pr-ink-3)]">
                                Kaynak: <span className="pr-mono">{r.source_label}</span>
                              </span>
                            ) : null}
                            {hdrLoc ? (
                              <span className="mt-0.5 block truncate text-[10px] font-semibold text-[var(--pr-ink-3)]">
                                Şube · depo: <span>{hdrLoc}</span>
                              </span>
                            ) : null}
                          </td>
                          <td className="text-center text-[var(--pr-ink-2)]">
                            {uomName(r.unit_of_measure_id)}
                          </td>
                          <td className="pr-iade-td-grp text-right tabular-nums text-[var(--pr-ink-2)]">
                            {fmtQty(r.invoiced_quantity)}
                          </td>
                          <td className="pr-iade-td-grp text-right tabular-nums text-[var(--pr-ink-3)]">
                            {fmtQty(r.already_returned_quantity)}
                          </td>
                          <td className="pr-iade-td-grp text-right tabular-nums font-semibold text-emerald-700">
                            <span className={cn(isOver ? 'text-rose-700' : 'text-emerald-700')}>
                              {fmtQty(Math.max(0, remainingAfterInput))}
                            </span>
                          </td>
                          <td className="pr-iade-td-grp text-right">
                            <div className="flex flex-col items-end gap-0.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                className={cn(
                                  inputClass,
                                  'pr-inp pr-iade-input h-9 w-full text-right tabular-nums text-[13px] font-semibold',
                                  isOver ? 'border-rose-400 ring-1 ring-rose-200' : null,
                                  isFullyReturned ? 'cursor-not-allowed bg-[var(--pr-paper)]/80 opacity-70' : null,
                                )}
                                value={r.return_qty_input}
                                onChange={(e) => updateRow(r.source_purchase_receipt_line_id, e.target.value)}
                                disabled={browseOnly || isFullyReturned}
                                placeholder={isFullyReturned ? '—' : '0'}
                                aria-label={`Satır ${r.line_no} iade miktarı`}
                              />
                              {isOver ? (
                                <span className="text-[10px] font-medium text-rose-700">
                                  Maks. {fmtQty(r.remaining_quantity)}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="text-right tabular-nums text-[var(--pr-ink-2)]">
                            {fmtMoney(r.unit_price)}
                          </td>
                          <td className="text-right tabular-nums text-[var(--pr-ink)]">
                            {fmtMoney(net)}
                          </td>
                          <td className="text-right tabular-nums text-[var(--pr-ink-3)]">
                            %{formatDecimal(String(r.vat_rate_percent), 0)}
                          </td>
                          <td className="text-right tabular-nums text-[var(--pr-ink-3)]">
                            %{formatDecimal(String(r.additional_tax_rate_percent), 0)}
                          </td>
                          <td className="pr-iade-td-total text-right tabular-nums font-semibold text-[var(--pr-blue)]">
                            {fmtMoney(net + vat + otv)}
                          </td>
                        </tr>
                      );
                    })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="pr-iade-foot">
                      <td colSpan={6} className="text-right uppercase tracking-wider text-[10px] font-bold text-[var(--pr-ink-3)]">
                        Toplam (iade)
                      </td>
                      <td className="pr-iade-td-grp text-right tabular-nums font-bold text-rose-700">
                        {fmtQty(enteredQtySum)}
                      </td>
                      <td></td>
                      <td className="text-right tabular-nums font-semibold text-[var(--pr-ink)]">
                        {fmtMoney(totals.net)}
                      </td>
                      <td colSpan={2} className="text-right tabular-nums text-[10px] text-[var(--pr-ink-3)]">
                        <div>KDV {fmtMoney(totals.vat)}</div>
                        <div>ÖTV {fmtMoney(totals.otv)}</div>
                      </td>
                      <td className="pr-iade-td-total text-right tabular-nums text-[15px] font-extrabold text-[var(--pr-blue)]">
                        {fmtMoney(totals.gross)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {!browseOnly ? (
                rows.length > 10 ? (
                  <details className="border-t border-[var(--pr-line)] bg-slate-50/55 px-4 py-0 [open]:bg-[var(--pr-white)]/90">
                    <summary className="cursor-pointer select-none px-0 py-2.5 text-[11px] font-semibold leading-relaxed text-[var(--pr-ink-2)] [&::-webkit-details-marker]:hidden">
                      <span className="inline-flex items-start gap-1.5">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" aria-hidden />
                        <span>
                          Kayıt onayı: stok, MAP ve cari fiş (<span className="pr-mono font-medium">SUPPLIER_PURCHASE_RETURN_INVOICE</span>
                          ); ayrıntıları göster
                        </span>
                        <ChevronDown className="ml-auto mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--pr-ink-3)] lg:ml-0" />
                      </span>
                    </summary>
                    <div className="pb-3 pl-6 text-[11px] leading-relaxed text-[var(--pr-ink-3)]">
                      Onaylandığında <strong className="text-[var(--pr-ink-2)]">SAFI</strong> belge numarası atanır,{' '}
                      <strong className="text-[var(--pr-ink-2)]">122</strong> stok hareketi ile iade edilen miktar stoktan
                      düşer (malzeme MAP&apos;i yeniden hesaplanır) ve{' '}
                      <strong className="text-[var(--pr-ink-2)]">SUPPLIER_PURCHASE_RETURN_INVOICE</strong> türünde
                      tedarikçi cari fişi (borç yönü) otomatik kesinleşir. Aynı SAF üzerinden birden fazla kısmi iade
                      düzenlenebilir; her birinin kendi SAFI numarası olur.
                    </div>
                  </details>
                ) : (
                  <div className="border-t border-[var(--pr-line)] px-4 py-3 text-[11px] leading-relaxed text-[var(--pr-ink-3)]">
                    <Info className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5 text-sky-500" aria-hidden />
                    Onaylandığında <strong className="text-[var(--pr-ink-2)]">SAFI</strong> belge numarası atanır,{' '}
                    <strong className="text-[var(--pr-ink-2)]">122</strong> stok hareketi ile iade edilen miktar stoktan
                    düşer (malzeme MAP&apos;i yeniden hesaplanır) ve{' '}
                    <strong className="text-[var(--pr-ink-2)]">SUPPLIER_PURCHASE_RETURN_INVOICE</strong> türünde
                    tedarikçi cari fişi (borç yönü) otomatik kesinleşir. Aynı SAF üzerinden birden fazla kısmi iade
                    düzenlenebilir; her birinin kendi SAFI numarası olur.
                  </div>
                )
              ) : null}

              {fullyReturnable ? (
                <div className="border-t border-[var(--pr-line)] bg-amber-50/80 px-4 py-2.5 text-[11px] text-amber-900">
                  <ShieldAlert className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5" aria-hidden />
                  Bu kaynak SAF'ın tüm kalemleri zaten iade edilmiş. Yeni iade kaydı yapılamaz.
                </div>
              ) : null}
            </div>
          </div>

          {!browseOnly && !validation.ok && supplierInvoiceNo.trim() ? (
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <ShieldAlert className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5" aria-hidden />
              {validation.reason}
            </div>
          ) : null}
        </div>
      </div>

      <div className="pr-sticky-footer">
        <div className="min-w-0">
          <div className="text-[12.5px] text-[var(--pr-ink-3)]">İade toplamı (KDV ve ÖTV dahil)</div>
          <div className="pr-footer-total-amt pr-mono">
            {sourceCurrency === 'TRY'
              ? `₺${fmtMoney(totals.gross)}`
              : `${fmtMoney(totals.gross)} ${sourceCurrency}`}
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
            Matrah {fmtMoney(totals.net)} · KDV {fmtMoney(totals.vat)} · ÖTV {fmtMoney(totals.otv)} · Bu iadede{' '}
            <span className="font-semibold text-rose-700">{fmtQty(enteredQtySum)}</span> / Kalan{' '}
            <span className="font-semibold text-emerald-700">{fmtQty(remainingAfterEntrySum)}</span>
          </p>
        </div>
        <div className="pr-footer-actions">
          {!browseOnly && !validation.ok && supplierInvoiceNo.trim() ? (
            <span className="max-w-[22rem] text-right text-[11px] leading-snug text-amber-700">
              {validation.reason}
            </span>
          ) : null}
          <Link
            href={browseOnly ? PROCUREMENT_LISTELER_IADE_HREF : PROCUREMENT_FATURA_LISTE_HREF}
            className="pr-btn pr-btn-outline"
          >
            {browseOnly ? 'İade listesine dön' : 'Vazgeç'}
          </Link>
          {!browseOnly ? (
          <button
            type="button"
            className="pr-btn pr-btn-primary inline-flex items-center gap-1.5"
            disabled={!validation.ok || submitting || fullyReturnable}
            onClick={() => setConfirmOpen(true)}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}
            İade faturasını oluştur
          </button>
          ) : null}
        </div>
      </div>

      {sourcePickerOpen ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Çoklu kaynak seçimi</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">İade edilecek SAF belgelerini seç</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--pr-ink-3)]">
                  Checkbox'ları işaretleyin. Seçilen kaynak faturaların kalan iade satırları tek SAFI altında birleşir.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
                onClick={() => setSourcePickerOpen(false)}
                aria-label="Kaynak seçim penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="border-b border-slate-200 bg-white px-4 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    type="text"
                    value={sourcePickerQuery}
                    onChange={(e) => setSourcePickerQuery(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none ring-sky-500/15 transition focus:border-sky-400 focus:ring-4"
                    placeholder="SAF no, fatura no, tedarikçi veya MAK ara..."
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
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                      onClick={() => setSourceDraftIds([])}
                    >
                      Temizle
                    </button>
                  ) : null}
                </div>
              </div>
              {sourcePickerAnchor ? (
                <p className="mt-2 text-[11px] font-medium text-[var(--pr-ink-3)]">
                  İlk seçime göre liste aynı tedarikçi, para birimi ve şube (MAK satır depolarından) ile sınırlandı:{' '}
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
                <p className="mt-2 text-[11px] font-medium text-[var(--pr-ink-3)]">
                  Önce herhangi bir SAF seçin; sonraki seçenekler otomatik uyumlu faturalarla sınırlandırılır.
                </p>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-3">
              {sourcePickerRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-3)]">
                  Uygun kaynak SAF bulunamadı.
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
                          <span className="mt-1 block truncate text-xs text-[var(--pr-ink-3)]">
                            {partnerLabel(r.partner_id, suppliers)} · {(r.currency_code || 'TRY').trim()}
                          </span>
                        </span>
                        <span className={cn('shrink-0 text-xs font-bold', selected ? 'text-sky-700' : 'text-slate-400')}>
                          {selected ? 'Seçildi' : 'Seç'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-[var(--pr-ink-3)]">
                {sourceDraftIds.length > 0
                  ? `${sourceDraftIds.length} SAF tek iade faturasına bağlanacak.`
                  : 'En az bir kaynak SAF seçerek devam edin.'}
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
                  Seçilenleri iade faturasına ekle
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
        title="Satınalma iade faturasını oluştur"
        message={`Toplam ${fmtMoney(totals.gross)} ${sourceCurrency} tutarında iade faturası oluşturulacak. Sistem otomatik olarak SAFI belge numarasını atayacak, 122 stok hareketi ile iade edilen miktarı stoktan düşecek (malzeme MAP'i yeniden hesaplanacak) ve tedarikçi cari fişini (borç yönü) kesinleştirecek. Devam edilsin mi?`}
        confirmLabel="Evet, iade faturasını oluştur"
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
        message="Satın alma iade faturası kayıt altına alındı; 122 stok hareketi düşüldü ve tedarikçi cari fişi (borç yönü) kesinleşti."
        documentNo={successPayload?.safiNo ?? '—'}
        documentNoLabel="SAFI belge numarası"
        extraLines={
          successPayload?.miaNo
            ? [{ label: 'Mal kabul iade (MIA, legacy)', value: successPayload.miaNo }]
            : undefined
        }
      />
    </div>
  );
}
