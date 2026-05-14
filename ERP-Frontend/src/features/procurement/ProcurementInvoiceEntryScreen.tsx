'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  RefreshCw,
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
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
import { SupplierVoucherBalancePanel } from '@/features/procurement/SupplierVoucherBalancePanel';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import {
  ProcurementSearchableSelect,
  type ProcurementSelectOption,
} from '@/features/procurement/ProcurementSearchableSelect';
import { inputClass, formatCurrencyLikeInputTr, formatDecimal, isProcurementMaterialSelectable, parseNum, sanitizeTrDecimalInput, onLoneZeroDigitKeyDown, selectAllIfNumericZero, todayIsoDate } from '@/features/procurement/purchaseRequisitionFormUtils';
import {
  PROCUREMENT_FATURA_HREF,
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

/** UTC ISO datetime → Europe/Istanbul takvim günü YYYY-MM-DD (`type="date"`); belge listesi `formatRecordDate` ile aynı TZ mantığı. */
function recordDateIsoForInput(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Europe/Istanbul',
    }).format(d);
  } catch {
    return '';
  }
}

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
        if (lastAppliedMakFromUrlRef.current !== makParam) {
          lastAppliedMakFromUrlRef.current = makParam;
          setMakRef(makParam);
          const selected = posted.find((r) => r.id === makParam);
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

  /**
   * Kayıt tarihi (read-only):
   *   - Yeni SAF yaratılırken (henüz fatura kaydı atılmamış) → bugün.
   *   - Mevcut SAF görüntüleniyor (fatura kaydı atılmış) → header'ın
   *     son güncellenme anı (`updated_at`); SAF kaydı sırasında header
   *     güncellendiği için fiili kayıt tarihine eşittir.
   *   - MAK'ın `created_at`'i kullanılmaz; aksi halde mal kabul tarihi
   *     "kayıt tarihi" olarak yanlış görünür.
   */
  const recordCreatedAtInputValue = useMemo(() => {
    if (!alreadyRegistered) return todayIsoDate();
    const ref = selectedReceipt?.updated_at || selectedReceipt?.created_at || '';
    return ref ? recordDateIsoForInput(ref) : todayIsoDate();
  }, [alreadyRegistered, selectedReceipt?.updated_at, selectedReceipt?.created_at]);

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
      byId.set(m.id, row(m));
    }
    for (const d of faturaLineDrafts) {
      const mid = d.materialId?.trim();
      if (!mid || byId.has(mid)) continue;
      const found = materials.find((x) => x.id === mid);
      if (found) byId.set(found.id, row(found));
    }
    return Array.from(byId.values());
  }, [materialsForReceipt, materials, faturaLineDrafts]);

  const docTypeOptions = useMemo(
    () => [
      { value: 'efatura', title: 'e-Fatura', subtitle: 'Elektronik ortam' },
      { value: 'earsiv', title: 'e-Arşiv', subtitle: 'Elektronik arşiv belge' },
      { value: 'paper', title: 'Kağıt fatura', subtitle: 'Basılı belge' },
      { value: 'irsaliyeli', title: 'İrsaliyeli fatura', subtitle: 'Teslimat belgesi ile birlikte' },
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

  const inp = cn(inputClass, 'pr-inp pr-inp-elevate w-full');
  const lbl = 'pr-field-label';

  const supplierReadonlyText = selectedMakIds.length === 0
    ? 'Mal kabul kaydı seçildiğinde tedarikçi unvanı burada görüntülenir.'
    : partnerId
      ? partnerLabel(partnerId, suppliers)
      : 'Seçilen mal kabul başlığında tedarikçi atanmamıştır.';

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

  const stepActive = useMemo(() => {
    if (!selectedMakIds.length || !selectedReceipt) return 1;
    if (!invoiceDate.trim() || !invoiceNo.trim() || !faturaLinesOk) return 2;
    return 3;
  }, [selectedMakIds.length, selectedReceipt, invoiceDate, invoiceNo, faturaLinesOk]);

  const completionChecks = useMemo(
    () =>
      [
        { ok: Boolean(selectedMakIds.length && selectedReceipt), label: 'İşlenmiş mal kabul bağlantısı seçildi' },
        { ok: Boolean(partnerId), label: 'Tedarikçi cari kaydı mal kabul üzerinden tanımlı' },
        { ok: Boolean(invoiceDate.trim() && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate.trim())), label: 'Belge tarihi geçerli formatta' },
        { ok: Boolean(invoiceNo.trim()), label: 'Fatura numarası girildi' },
        {
          ok: makLineSetMatches,
          label: 'Tüm mal kabul satırları fatura tablosunda tek tek eşleştirilmiş',
        },
        { ok: faturaLinesOk, label: 'Fatura kalemleri geçerli (sabit miktar, vergi hariç birim fiyat, KDV ve ÖTV)' },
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
      setSaveMsg('Tedarikçi faturası kaydedildi; tedarikçi cari fişi oluşturuldu.');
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
      setSaveMsg('Tedarikçi faturası ve cari fişi kaldırıldı.');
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
        Bu modül için tedarikçi faturası girişi yetkisi gerekmektedir.
      </div>
    );
  }

  return (
    <div className="pr-page max-w-full pr-page-has-sticky-footer">
      <div className="pr-page-hd pr-entry-header">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            Yeni tedarikçi alış faturası
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            Kayıt, işlemi tamamlanmış mal kabul belgesi ile bağlantılıdır; tedarikçi ve kalemler bu belgeden gelir.{' '}
            <Link href={PROCUREMENT_FATURA_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
              Tedarikçi faturası listesi
            </Link>
            {' · '}
            <Link href={PROCUREMENT_MAK_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
              Mal kabul belgeleri
            </Link>
            .
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:gap-2">
          <div className="rounded-lg border border-[var(--pr-line)] bg-[var(--pr-paper)] px-3 py-1.5 text-center text-xs font-semibold tracking-wide text-[var(--pr-ink-2)] sm:whitespace-nowrap">
            Tedarikçi faturası
          </div>
          <button
            type="button"
            className="pr-btn pr-btn-outline pr-btn-sm gap-1.5"
            onClick={() => void loadReceiptsAndSuppliers()}
            disabled={receiptsLoading}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', receiptsLoading && 'animate-spin')} />
            Verileri yenile
          </button>
        </div>
      </div>

      <div className="pr-stepper" data-active-step={stepActive} aria-hidden>
        {(
          [
            { n: 1, label: 'Bağlantı ve üst bilgiler', desc: 'Mal kabul seçimi, tedarikçi ve fatura tanımları' },
            { n: 2, label: 'Fatura kalemleri', desc: 'Mal kabul satırlarından beslenir; gerekirse fatura bilgisine göre güncellenir' },
            { n: 3, label: 'Kayıt', desc: 'Onay sonrası tedarikçi cari fişi oluşturulur' },
          ] as const
        ).map((s) => (
          <div
            key={s.n}
            className={cn(
              'pr-step-item',
              stepActive === s.n && 'pr-step-item-active',
              stepActive > s.n && 'pr-step-item-done',
            )}
          >
            <div className="pr-step-num">{stepActive > s.n ? '✓' : s.n}</div>
            <div className="min-w-0">
              <div className="pr-step-label">{s.label}</div>
              <div className="pr-step-desc">{s.desc}</div>
            </div>
          </div>
        ))}
      </div>

      {saveMsg ? (
        <div
          className="mb-4 rounded-xl border border-emerald-200/90 bg-emerald-50/90 px-3 py-2.5 text-sm text-emerald-950"
          role="status"
        >
          {saveMsg}
        </div>
      ) : null}
      {receiptsLoading && postedReceipts.length === 0 ? (
        <div className="flex items-center gap-2 py-12 text-sm text-[var(--pr-ink-3)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
          Tanım ve belge verileri yüklenmektedir…
        </div>
      ) : (
        <div className="flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col overflow-x-hidden">
          <div className="pr-form-layout pr-invoice-form-layout pr-mak-form-layout">
            <div className="flex min-w-0 flex-col gap-5">
              <div className="pr-card pr-invoice-ust-card">
                <div className="pr-card-hd pr-invoice-ust-card-hd">
                  <div className="pr-card-title pr-invoice-ust-card-title">
                    <span className="pr-card-num">1</span>
                    <div className="min-w-0">
                      <span className="block leading-tight">Üst bilgiler</span>
                      <span className="mt-0.5 block text-[11px] font-medium leading-snug text-[var(--pr-ink-3)]">
                        Mal kabul bağlantısı, tedarikçi (salt okunur), fatura ve tarih alanları.
                      </span>
                    </div>
                  </div>
                  <span className="pr-card-hint pr-invoice-ust-card-hint shrink-0">Genel bilgiler</span>
                </div>
                <div className="pr-card-body pr-invoice-ust-card-body space-y-5">
                  <div className="pr-talep-ust-bilgi-row">
                    <div className="pr-talep-field min-w-0 max-w-full">
                      <label className={cn(lbl, 'flex items-center gap-1')}>
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Mal kabul belgeleri (çoklu seçim)
                      </label>
                      <div className="mb-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-[11px] leading-relaxed text-sky-950">
                        <span className="font-bold">Çoklu seçim ekranı.</span>{' '}
                        Butona basın, açılan listede istediğiniz MAK belgelerini checkbox ile işaretleyin ve tek seferde ekleyin.
                      </div>
                      <button
                        type="button"
                        className={cn(
                          'flex h-11 w-full items-center justify-between rounded-xl border px-3 text-left text-sm shadow-sm transition',
                          makPickerDisabled
                            ? 'cursor-not-allowed border-[var(--pr-line)] bg-[var(--pr-paper)] text-[var(--pr-ink-3)]'
                            : 'border-sky-300 bg-white text-[var(--pr-ink)] hover:border-sky-500 hover:bg-sky-50',
                        )}
                        onClick={openMakMultiPicker}
                        disabled={makPickerDisabled}
                        aria-label="Çoklu mal kabul seçimi aç"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-bold">
                            {selectedReceipts.length > 0
                              ? `${selectedReceipts.length} mal kabul seçildi`
                              : 'Çoklu MAK seç'}
                          </span>
                          <span className="block truncate text-[11px] text-[var(--pr-ink-3)]">
                            Checkbox ile birden fazla belgeyi aynı anda işaretleyin
                          </span>
                        </span>
                        <span className="ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-bold text-white">
                          <ListChecks className="h-3.5 w-3.5" aria-hidden />
                          Seç
                        </span>
                      </button>
                      {selectedReceipts.length > 0 ? (
                        <div className="mt-2 flex max-h-[min(34vh,13rem)] flex-col overflow-hidden rounded-xl border border-[var(--pr-line)] bg-white shadow-sm">
                          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pr-line)]/80 bg-[var(--pr-paper)] px-2.5 py-1.5">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--pr-ink-3)]">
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
                                      {receiptDateDisplay(r.receipt_date)} · {lineCount} satır faturaya eklendi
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
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Seçilen her MAK'ın satırları aşağıdaki fatura kalemleri tablosuna otomatik eklenir.
                      </p>
                    </div>
                    <div className="pr-talep-field min-w-0 max-w-full">
                      <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="inv-supplier-ro">
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Tedarikçi (mal kabul üzerinden)
                      </label>
                      <input
                        id="inv-supplier-ro"
                        type="text"
                        readOnly
                        title={supplierReadonlyText}
                        className={cn(
                          inputClass,
                          'pr-inp pr-inp-elevate min-h-9 w-full min-w-0 cursor-not-allowed truncate bg-[var(--pr-paper)]/80 text-sm text-[var(--pr-ink-2)]',
                        )}
                        value={supplierReadonlyText}
                        aria-readonly="true"
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Tedarikçi bilgisi seçili mal kabulden gelir.
                      </p>
                      <SupplierVoucherBalancePanel partnerId={partnerId} procShell />
                    </div>
                  </div>

                  <div className="pr-talep-personel-aciklama-row">
                    <div className="pr-talep-field pr-talep-field-panel min-w-0">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="pr-talep-field min-w-0">
                          <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="inv-no">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                            Fatura numarası
                          </label>
                          <input
                            id="inv-no"
                            type="text"
                            className={cn(inp, 'min-h-9 py-2 text-sm', alreadyRegistered ? 'cursor-not-allowed bg-[var(--pr-paper)]/80' : null)}
                            value={invoiceNo}
                            onChange={(e) => setInvoiceNo(e.target.value)}
                            placeholder="Seri / sıra no"
                            aria-describedby="inv-no-hint"
                            readOnly={alreadyRegistered}
                            disabled={alreadyRegistered}
                          />
                          <p
                            id="inv-no-hint"
                            className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]"
                          >
                            Tedarikçinin resmi fatura numarası.
                          </p>
                        </div>
                        <div className="pr-talep-field min-w-0">
                          <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="inv-doctype">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                            Fatura belge türü
                          </label>
                          <ProcurementSearchableSelect
                            value={docType}
                            onChange={setDocType}
                            options={docTypeOptions}
                            placeholder="Tür seçin"
                            searchPlaceholder="Belge türü ara…"
                            searchHelp="Tür adı veya kısaltma yazın; liste daralır."
                            presentation="modal"
                            modalTitle="Fatura belge türü"
                            modalSubtitle="Tedarikçi belgesinin e-Fatura, e-Arşiv veya kağıt türünü seçin."
                            aria-label="Fatura belge türü"
                            className="w-full min-w-0"
                            disabled={alreadyRegistered}
                          />
                          <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Search help ile belge türünü seçin.
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="pr-talep-field pr-talep-field-panel min-w-0">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="pr-talep-field min-w-0">
                          <label className={lbl} htmlFor="inv-date">
                            Belge tarihi
                          </label>
                          <input
                            id="inv-date"
                            type="date"
                            className={cn(inp, 'min-h-9', alreadyRegistered ? 'cursor-not-allowed bg-[var(--pr-paper)]/80' : null)}
                            value={invoiceDate}
                            onChange={(e) => setInvoiceDate(e.target.value)}
                            readOnly={alreadyRegistered}
                            disabled={alreadyRegistered}
                          />
                          <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Belgenin efektif tarihi (eskiden &laquo;Fatura tarihi&raquo;).
                          </p>
                        </div>
                        <div className="pr-talep-field min-w-0">
                          <label className={lbl} htmlFor="inv-record-date">
                            Kayıt tarihi
                          </label>
                          <input
                            id="inv-record-date"
                            type="date"
                            className={cn(inp, 'min-h-9')}
                            value={recordCreatedAtInputValue}
                            readOnly
                            disabled
                            aria-readonly
                          />
                          <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Kaydın oluşturulduğu tarih (otomatik, değiştirilemez).
                          </p>
                        </div>
                      </div>
                      <div className="pr-talep-field mt-3 min-w-0">
                        <label className={lbl} htmlFor="inv-due">
                          Vade tarihi
                        </label>
                        <input
                          id="inv-due"
                          type="date"
                          className={cn(inp, 'min-h-9', alreadyRegistered ? 'cursor-not-allowed bg-[var(--pr-paper)]/80' : null)}
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          aria-describedby="inv-due-hint"
                          readOnly={alreadyRegistered}
                          disabled={alreadyRegistered}
                        />
                        <p id="inv-due-hint" className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                          Belge tarihi ve ödeme koşuluna göre otomatik hesaplanır; farklı vade gerekiyorsa tarihi elle
                          değiştirebilirsiniz (belge tarihi veya ödeme koşulu değişince yeniden hesaplanır).
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="pr-talep-personel-aciklama-row">
                    <div className="pr-talep-field pr-talep-field-panel min-w-0">
                      <label className={lbl} htmlFor="inv-cur">
                        Para birimi
                      </label>
                      <ProcurementSearchableSelect
                        value={currency}
                        onChange={setCurrency}
                        options={currencyOptions}
                        placeholder="Para birimi seçiniz"
                        searchPlaceholder="Para birimi ara…"
                        aria-label="Para birimi"
                        disabled={Boolean(makRef && selectedReceipt) || alreadyRegistered}
                        searchHelp={
                          makRef && selectedReceipt
                            ? 'Para birimi mal kabulden gelir; burada yalnız süzme.'
                            : 'Önce mal kabul seçin; para birimi otomatik dolar.'
                        }
                        presentation="modal"
                        modalTitle="Para birimi"
                        modalSubtitle="Fatura para birimini arayın ve seçin."
                        className="w-full min-w-0"
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Para birimi mal kabulden otomatik gelir.
                      </p>
                    </div>
                    <div className="pr-talep-field pr-talep-field-panel min-w-0">
                      <label className={lbl} htmlFor="inv-pay">
                        Ödeme koşulu (gün)
                      </label>
                      <input
                        id="inv-pay"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        className={cn(inp, 'min-h-9', alreadyRegistered ? 'cursor-not-allowed bg-[var(--pr-paper)]/80' : null)}
                        value={paymentTerms}
                        onChange={(e) => setPaymentTerms(e.target.value.replace(/\D/g, ''))}
                        placeholder="Örn. 30"
                        aria-label="Ödeme koşulu gün sayısı"
                        disabled={alreadyRegistered}
                      />
                      {!alreadyRegistered ? (
                        supplierDefaultPaymentTermDays != null ? (
                          <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Tedarikçi cari kartında varsayılan{' '}
                            <span className="font-semibold text-[var(--pr-ink-2)]">
                              {supplierDefaultPaymentTermDays} gün
                            </span>{' '}
                            tanımlı; bu fatura için istediğiniz gün sayısını yazabilirsiniz.
                          </p>
                        ) : (
                          <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Peşin için 0 yazın; belge tarihi değişince vade tarihi bu gün sayısına göre hesaplanır.
                          </p>
                        )
                      ) : (
                        <p className="pr-talep-field-help mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                          Kayıtlı faturada ödeme koşulu salt okunur.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="pr-card-title">
                      <span className="pr-card-num">2</span>
                      Fatura kalemleri
                    </div>
                    {faturaLineDrafts.length > 0 ? (
                      <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900">
                        {faturaLineDrafts.length} kalem · tablo içinde kaydır
                      </span>
                    ) : null}
                  </div>
                  <span className="pr-card-hint">
                    {faturaLineDrafts.length} satır · miktar mal kabulden salt okunur; birim fiyat ve vergiler tabloda — mal
                    kabul satırlarıyla eşlenir
                  </span>
                </div>
                <div className="pr-card-body p-0">
                  {!selectedMakIds.length || !selectedReceiptLines.length ? (
                    <p className="px-4 py-6 text-center text-xs text-[var(--pr-ink-3)]">
                      Mal kabul seçildiğinde kalemler burada listelenir.
                    </p>
                  ) : (
                    <>
                      <div className="pr-iade-tbl-wrap overflow-auto px-4 py-3">
                      {faturaLineDrafts.length > 8 ? (
                        <div className="sticky top-0 z-[4] mb-2 rounded-xl border border-sky-200 bg-sky-50/95 px-3 py-2 text-[12px] font-semibold text-sky-950 shadow-sm">
                          Bu alanda {faturaLineDrafts.length} fatura kalemi var. Kalemleri görmek için tablo içinde aşağı
                          kaydırın; sayfa sabit kalır.
                        </div>
                      ) : null}
                      {!alreadyRegistered && !makLineSetMatches ? (
                        <div
                          className="border-b border-amber-200/90 bg-amber-50/90 px-3 py-3"
                          role="status"
                        >
                          <div className="flex gap-2 text-[12px] leading-snug text-amber-950">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                            <div>
                              <p className="font-semibold text-[var(--pr-ink)]">
                                Mal kabul satırları ile fatura tablosu eşleşmiyor
                              </p>
                              <p className="mt-1 text-[var(--pr-ink-2)]">
                                Kayıt için her mal kabul satırının tabloda yalnızca bir kez yer alması gerekir. Mal kabul
                                seçimini değiştirerek yeniden yükleyin.
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : null}
                      {makLineSetMatches && faturaVsMak.uyumsuz && !alreadyRegistered ? (
                        <div
                          className="border-b border-amber-200/90 bg-amber-50/90 px-3 py-3"
                          role="status"
                        >
                          <div className="flex gap-2 text-[12px] leading-snug text-amber-950">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                            <div>
                              <p className="font-semibold text-[var(--pr-ink)]">
                                Mal kabul satırlarına göre değer farkları
                              </p>
                              <p className="mt-1 text-[var(--pr-ink-2)]">
                                Tedarikçi faturasında girdiğiniz değerler, kesinleşmiş mal kabul satırlarıyla tam
                                örtüşmüyor:
                                {faturaVsMakCounts.miktar ? (
                                  <span className="ml-1">
                                    {faturaVsMakCounts.miktar} satırda miktar farkı
                                    {faturaVsMakCounts.fiyat || faturaVsMakCounts.kdv || faturaVsMakCounts.otv
                                      ? ';'
                                      : '.'}
                                  </span>
                                ) : null}
                                {faturaVsMakCounts.fiyat ? (
                                  <span className="ml-1">
                                    {faturaVsMakCounts.fiyat} satırda vergi hariç birim fiyat farkı
                                    {faturaVsMakCounts.kdv || faturaVsMakCounts.otv ? ';' : '.'}
                                  </span>
                                ) : null}
                                {faturaVsMakCounts.kdv ? (
                                  <span className="ml-1">
                                    {faturaVsMakCounts.kdv} satırda KDV oranı farkı
                                    {faturaVsMakCounts.otv ? ';' : '.'}
                                  </span>
                                ) : null}
                                {faturaVsMakCounts.otv ? (
                                  <span className="ml-1">{faturaVsMakCounts.otv} satırda ÖTV oranı farkı.</span>
                                ) : null}{' '}
                                Kayıt yine de mümkündür; tedarikçi cari fişi bu tablodaki matrah ve oranlara göre oluşur —
                                kaydetmeden önce onay istenir.
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : makLineSetMatches && faturaLineDrafts.length > 0 && !alreadyRegistered ? (
                        <div className="border-b border-[var(--pr-line)] bg-[var(--pr-paper)] px-3 py-2.5 text-[12px] text-[var(--pr-ink-2)]">
                          Fatura kalemleri mal kabul satır sayısı ile eşleşiyor. Miktar mal kabulden sabit gelir; tedarikçi
                          faturasına göre birim fiyat veya vergi oranlarını güncelleyebilirsiniz.
                        </div>
                      ) : null}
                      <table className="pr-iade-tbl">
                        <colgroup>
                          <col className="pr-iade-c-no" />
                          <col className="pr-iade-c-mat" />
                          <col className="pr-iade-c-uom" />
                          <col className="pr-iade-c-qty" />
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
                            <th className="text-center" title="Ölçü birimi">
                              Birim
                            </th>
                            <th className="pr-iade-th-grp text-right">Miktar</th>
                            <th className="text-right" title="Vergi hariç birim fiyat">
                              B. fiyat
                            </th>
                            <th className="text-right">Net</th>
                            <th className="text-right">KDV %</th>
                            <th className="text-right">ÖTV %</th>
                            <th className="pr-iade-th-total text-right">Satır toplam</th>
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
                            const tdInp = cn(
                              inputClass,
                              'pr-inp pr-iade-input h-9 w-full min-h-0 min-w-0 max-w-full text-right tabular-nums text-[13px] font-semibold',
                            );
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
                            const sourceMakLabel = sourceMak?.document_no?.trim() || sourceMak?.id.slice(0, 8) || '';
                            const sourceHdrLoc = faturaLineLocationSummary(
                              d.branch_id ?? null,
                              d.warehouse_id ?? null,
                              warehouseById,
                              branchById,
                            );
                            return (
                              <Fragment key={d.rowKey}>
                                <tr
                                  className={cn(
                                    rowSapma && 'pr-iade-row-over',
                                    !isMakLinked && 'pr-iade-row-done',
                                  )}
                                >
                                  <td className="text-center font-semibold text-[var(--pr-ink-3)] tabular-nums">
                                    {displayLineNo}
                                  </td>
                                  <td className="align-middle pr-mak-td-clip min-w-0">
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
                                      searchHelp="No, ad veya tür yazın; çok kayıtta kısa metin kullanın."
                                      presentation="modal"
                                      modalTitle="Fatura satırı malzeme"
                                      modalSubtitle="Fatura satırına yazılacak malzemeyi arayın."
                                      aria-label={`Satır ${displayLineNo} malzeme`}
                                      className="w-full min-w-0"
                                      compact
                                    />
                                    {sourceMakLabel ? (
                                      <div className="mt-1 text-[10px] font-semibold text-[var(--pr-ink-3)]">
                                        MAK: <span className="pr-mono">{sourceMakLabel}</span>
                                        {sourceHdrLoc ? (
                                          <>
                                            {' '}
                                            · Şube · depo: <span>{sourceHdrLoc}</span>
                                          </>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </td>
                                  <td className="text-center align-middle text-[var(--pr-ink-2)]">
                                    {isMakLinked ? (
                                      <span
                                        className={cn(
                                          'inline-flex h-9 w-full min-w-0 items-center justify-center rounded-md border border-transparent bg-[var(--pr-paper)]/80 px-2 text-[12px] font-semibold text-[var(--pr-ink)] tabular-nums',
                                          (!d.materialId || !d.unitOfMeasureId) && 'text-[var(--pr-ink-3)]',
                                        )}
                                        title="Mal kabul satırı ölçü birimi"
                                      >
                                        {d.materialId && d.unitOfMeasureId
                                          ? unitById.get(d.unitOfMeasureId)?.code ?? '—'
                                          : '—'}
                                      </span>
                                    ) : (
                                      <ProcurementSearchableSelect
                                        value={d.unitOfMeasureId}
                                        onChange={(uid) => updateFaturaLine(d.rowKey, { unitOfMeasureId: uid })}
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
                                        aria-label={`Satır ${displayLineNo} ölçü birimi`}
                                        className="w-full min-w-0"
                                        compact
                                      />
                                    )}
                                  </td>
                                  <td className="pr-iade-td-grp text-right align-middle">
                                    <input
                                      type="text"
                                      readOnly
                                      tabIndex={-1}
                                      disabled={alreadyRegistered}
                                      className={tdInp}
                                      value={d.quantity}
                                      title="Miktar mal kabul satırından gelir ve faturada değiştirilemez"
                                      aria-label={`Satır ${displayLineNo} miktar`}
                                    />
                                  </td>
                                  <td className="text-right tabular-nums align-middle text-[var(--pr-ink)]">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className={tdInp}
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
                                    />
                                  </td>
                                  <td className="text-right tabular-nums text-[var(--pr-ink)]">{fmtMoneyTr(net)}</td>
                                  <td className="align-middle min-w-0 text-right tabular-nums">
                                    <ProcurementSearchableSelect
                                      value={vatKeySel}
                                      onChange={(v) => updateFaturaLine(d.rowKey, { vat_rate_percent: v })}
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
                                      aria-label={`Satır ${displayLineNo} KDV`}
                                      className="w-full min-w-0 max-w-full"
                                      compact
                                      listMaxHeight="min(20rem, 52vh)"
                                    />
                                  </td>
                                  <td className="align-middle min-w-0">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className={tdInp}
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
                                    />
                                  </td>
                                  <td className="pr-iade-td-total text-right tabular-nums font-semibold text-[var(--pr-blue)]">
                                    {fmtMoneyTr(g)}
                                  </td>
                                </tr>
                                {!isMakLinked ? (
                                  <tr className="border-b border-[var(--pr-line)]/80 bg-slate-50/40">
                                    <td colSpan={9} className="px-3 py-2 text-[11px] text-[var(--pr-ink-2)]">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
                                        <span className={makDisiHintPill}>Mal kabul satırına bağlı değil</span>
                                        <span className="text-[10px] text-[var(--pr-ink-3)]">
                                          Ek kalem; kayıtta cari fiş matrahına bu satırdan da dahil edilir.
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                ) : sapma && rowSapma ? (
                                  <tr className="border-b border-[var(--pr-line)]/80 bg-amber-50/35">
                                    <td colSpan={9} className="px-3 py-2 text-[11px] text-[var(--pr-ink-2)]">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
                                        {sapma.qty ? (
                                          <span className={makSapmaHintPill}>Miktar mal kabulden farklı; satırı yeniden yükleyin</span>
                                        ) : null}
                                        {sapma.price ? (
                                          <span className={makSapmaHintPill}>
                                            Vergi hariç birim fiyat mal kabul ile farklı
                                          </span>
                                        ) : null}
                                        {sapma.vat ? (
                                          <span className={makSapmaHintPill}>KDV % mal kabulden farklı</span>
                                        ) : null}
                                        {sapma.otv ? (
                                          <span className={makSapmaHintPill}>ÖTV % mal kabulden farklı</span>
                                        ) : null}
                                      </div>
                                    </td>
                                  </tr>
                                ) : null}
                              </Fragment>
                            );
                          })}
                        </tbody>
                        {faturaLineDrafts.length > 0 ? (
                          <tfoot>
                            <tr className="pr-iade-foot">
                              <td
                                colSpan={5}
                                className="text-right uppercase tracking-wider text-[10px] font-bold text-[var(--pr-ink-3)]"
                              >
                                Toplam (tedarikçi faturası)
                              </td>
                              <td className="text-right tabular-nums font-semibold text-[var(--pr-ink)]">
                                {fmtMoneyTr(displayTotals.net)}
                              </td>
                              <td colSpan={2} className="text-right tabular-nums text-[10px] text-[var(--pr-ink-3)]">
                                <div>KDV {fmtMoneyTr(displayTotals.vat)}</div>
                                <div>ÖTV {fmtMoneyTr(displayTotals.otv)}</div>
                              </td>
                              <td className="pr-iade-td-total text-right tabular-nums text-[15px] font-extrabold text-[var(--pr-blue)]">
                                {fmtMoneyTr(displayTotals.gross)}
                              </td>
                            </tr>
                          </tfoot>
                        ) : null}
                      </table>
                    </div>
                    {alreadyRegistered ? (
                      <p className="border-t border-[var(--pr-line)] px-4 py-2 text-[11px] text-[var(--pr-ink-3)]">
                        Fatura kaydı tamamlandığı için kalemler salt okunurdur.
                      </p>
                    ) : null}
                  </>
                  )}
                </div>
              </div>
            </div>

            <aside className="pr-side-panel pr-mak-side-panel w-full min-w-0" aria-label="Fatura giriş özeti">
              <ProcurementBelgeFiscalBlock
                belgeValue={selectedReceipt?.purchase_invoice_document_no?.trim() || ''}
                isUnassigned={!String(selectedReceipt?.purchase_invoice_document_no ?? '').trim()}
              />

              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                  Fatura özeti
                </div>
                <div className="pr-summary-total-val pr-mono">
                  {makRef && selectedReceipt
                    ? makDisplayCurrency === 'TRY'
                      ? `₺${fmtMoneyTr(displayTotals.gross)}`
                      : `${fmtMoneyTr(displayTotals.gross)} ${makDisplayCurrency}`
                    : '—'}
                </div>
                <div className="pr-summary-label">
                  Genel toplam (KDV ve ÖTV dahil) — tablodaki kalemlerden hesaplanır; tedarikçi cari fişi bu tutara göre oluşur
                </div>
                <div className="mt-2 space-y-1 text-[11px] tabular-nums text-[var(--pr-ink-2)]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Matrah (KDV hariç)</span>
                    <span className="pr-mono font-medium">
                      {makRef && selectedReceipt ? `${fmtMoneyTr(displayTotals.net)} ${makDisplayCurrency}` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">KDV</span>
                    <span className="pr-mono">{makRef && selectedReceipt ? `${fmtMoneyTr(displayTotals.vat)}` : '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">ÖTV vb.</span>
                    <span className="pr-mono">{makRef && selectedReceipt ? `${fmtMoneyTr(displayTotals.otv)}` : '—'}</span>
                  </div>
                </div>
                <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[12px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Tedarikçi</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {partnerId ? partnerLabel(partnerId, suppliers) : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Para birimi</span>
                    <span className="font-semibold">{makDisplayCurrency}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Mal kabul belgesi (MAK)</span>
                    <span
                      className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)] pr-mono"
                      title={selectedReceipt?.document_no ?? undefined}
                    >
                      {selectedReceipt?.document_no?.trim() || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Satın alma fatura no (SAF)</span>
                    <span
                      className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)] pr-mono"
                      title={
                        selectedReceipt?.purchase_invoice_document_no?.trim()
                          ? selectedReceipt.purchase_invoice_document_no
                          : 'Fatura kaydı tamamlanınca atanır'
                      }
                    >
                      {selectedReceipt?.purchase_invoice_document_no?.trim() || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Kalem (MAK satırı · fatura tablosu)</span>
                    <span className="font-semibold tabular-nums">
                      {makRef && selectedReceipt ? `${selectedReceipt.lines?.length ?? 0} satır` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                    <span
                      className={cn(
                        'font-semibold',
                        alreadyRegistered ? 'text-[var(--pr-green)]' : 'text-[var(--pr-ink-3)]',
                      )}
                    >
                      {alreadyRegistered ? 'Tedarikçi faturası / cari fiş' : 'Beklemede'}
                    </span>
                  </div>
                </div>
              </div>

              {makRef && selectedReceipt ? (
                <p className="mt-2 text-[10px] leading-snug text-[var(--pr-ink-3)]">
                  Gösterilen <span className="font-semibold text-[var(--pr-ink-2)]">SAF</span> numarası mal kabul belge
                  numarasından farklıdır; tedarikçi fatura kaydı tamamlandığında atanır. İlgili mal kabul:{' '}
                  <span className="pr-mono font-medium text-[var(--pr-ink-2)]">
                    {selectedReceipt.document_no?.trim() || '—'}
                  </span>
                  .
                </p>
              ) : null}

              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />
                  Tamamlanma kontrolleri
                </div>
                {completionChecks.map((row) => (
                  <div key={row.label} className="pr-check-item">
                    <div className={cn('pr-check-icon', row.ok ? 'pr-ci-ok' : 'pr-ci-no')}>
                      {row.ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                    </div>
                    <span>{row.label}</span>
                  </div>
                ))}
              </div>
            </aside>
          </div>

          <div className="pr-sticky-footer">
            <div>
              <div className="text-[12.5px] text-[var(--pr-ink-3)]">KDV dahil ödenecek tutar (mal kabul referansı)</div>
              <div className="pr-footer-total-amt pr-mono">
                {!makRef
                  ? '—'
                  : receiptsLoading && !selectedReceipt
                    ? '…'
                    : `${fmtMoneyTr(displayTotals.gross)} ${makDisplayCurrency}`}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                Matrah {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(displayTotals.net) : '—'}{' '}
                {makDisplayCurrency} · KDV {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(displayTotals.vat) : '—'}{' '}
                {makDisplayCurrency}
              </p>
            </div>
            <div className="pr-footer-actions">
              <Link href={PROCUREMENT_FATURA_LISTE_HREF} className="pr-btn pr-btn-ghost pr-btn-sm">
                <ArrowLeft className="h-3.5 w-3.5" />
                Belge listesine dön
              </Link>
              {alreadyRegistered && makRef && selectedReceipt ? (
                <button
                  type="button"
                  className="pr-btn pr-btn-outline pr-btn-sm gap-1.5 border-rose-200 text-rose-800 hover:border-rose-300 hover:bg-rose-50"
                  disabled={removingInvoice}
                  onClick={() => setRemoveInvoiceConfirmOpen(true)}
                  title="Cari fişi iptal eder ve fatura no’yu siler; mal kabul stokta kalır."
                >
                  {removingInvoice ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
                  {removingInvoice ? 'Kaldırılıyor…' : 'Fatura kaydını kaldır'}
                </button>
              ) : null}
              <button
                type="button"
                className={cn(
                  'pr-btn pr-btn-primary pr-btn-sm gap-1.5',
                  (!canRegister && !alreadyRegistered) || saving ? 'opacity-60' : null,
                )}
                disabled={saving || alreadyRegistered || !canRegister}
                title={
                  alreadyRegistered
                    ? 'Bu mal kabul için tedarikçi faturası zaten kaydedildi.'
                    : !canRegister
                      ? 'Mal kabul, tedarikçi, fatura no, tarih ve geçerli kalemler gerekir.'
                      : makLineSetMatches && faturaVsMak.uyumsuz && !skipMakUyumsuzGuardRef.current
                        ? 'Mal kabulden değer sapması nedeniyle önce uyarı onayı istenir.'
                        : 'Satın alma faturası kaydı için onay penceresini açar'
                }
                onClick={() => {
                  if (makLineSetMatches && faturaVsMak.uyumsuz && !skipMakUyumsuzGuardRef.current) {
                    setMakUyumsuzConfirmOpen(true);
                    return;
                  }
                  setRegisterConfirmOpen(true);
                }}
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} aria-hidden /> : null}
                {!saving ? <Send className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> : null}
                {alreadyRegistered ? 'Kayıtlı' : saving ? 'Kaydediliyor…' : 'Satın alma faturasını kaydet'}
              </button>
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
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">Mal kabul belgelerini seç</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--pr-ink-3)]">
                  Checkbox'ları işaretleyin. Seçilen tüm MAK satırları tek tedarikçi faturasına eklenecek.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
                onClick={() => setMakMultiPickerOpen(false)}
                aria-label="Çoklu seçim penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    type="text"
                    value={makMultiQuery}
                    onChange={(e) => setMakMultiQuery(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none ring-sky-500/15 transition focus:border-sky-400 focus:ring-4"
                    placeholder="MAK no, tarih veya tedarikçi ara..."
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
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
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
                <p className="mb-3 text-[11px] font-medium leading-relaxed text-[var(--pr-ink-3)]">
                  İlk seçime göre liste aynı tedarikçi, para birimi ve şube (MAK satır depolarından) ile sınırlandı:{' '}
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
                <p className="mb-3 text-[11px] font-medium leading-relaxed text-[var(--pr-ink-3)]">
                  Önce herhangi bir MAK seçin; sonraki seçenekler otomatik uyumlu belgelerle sınırlandırılır.
                </p>
              )}
              {makMultiPickerRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-3)]">
                  Uygun mal kabul belgesi bulunamadı.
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
                          <span className="mt-1 block truncate text-xs text-[var(--pr-ink-3)]">
                            {receiptDateDisplay(r.receipt_date)} · {partnerLabel(r.partner_id, suppliers)}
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
            <div className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-[var(--pr-ink-3)]">
                {makDraftIds.length > 0
                  ? `${makDraftIds.length} MAK tek satınalma faturasına bağlanacak.`
                  : 'En az bir MAK seçerek devam edin.'}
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
                  Seçilenleri faturaya ekle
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
          'Fatura kalemlerindeki vergi hariç birim fiyat veya vergi oranları kesinleşmiş mal kabul satırlarıyla uyuşmuyor. ' +
          'Tedarikçi cari fişi bu ekrandaki matrah ve oranlara göre oluşturulacaktır.\n\n' +
          'Devam etmek istiyor musunuz?'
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
        title="Satın alma faturasını kaydedin"
        message={
          `Tedarikçi cari hesabına alış kaydı (borç) oluşturulacaktır.\n\n` +
          `Genel toplam (KDV ve ÖTV dahil): ${fmtMoneyTr(displayTotals.gross)} ${makDisplayCurrency}.\n\n` +
          `Devam etmek istiyor musunuz?`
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
