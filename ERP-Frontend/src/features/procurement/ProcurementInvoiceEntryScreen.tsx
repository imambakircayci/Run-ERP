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
  Plus,
  RefreshCw,
  Send,
  Trash2,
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
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import {
  ProcurementSearchableSelect,
  type ProcurementSelectOption,
} from '@/features/procurement/ProcurementSearchableSelect';
import { inputClass, formatDecimal, parseNum, sanitizeTrDecimalInput, onLoneZeroDigitKeyDown, selectAllIfNumericZero, todayIsoDate } from '@/features/procurement/purchaseRequisitionFormUtils';
import {
  PROCUREMENT_FATURA_HREF,
  PROCUREMENT_FATURA_LISTE_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';
import type { AxiosError } from 'axios';

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8) + '…';
  return `${p.code} — ${(p.legal_name || p.search_name || p.code).trim() || p.id}`;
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
  /** Mal kabul satırı; null = cari fişe yansıyan ek kalem (receipt_line_id gönderilmez). */
  receiptLineId: string | null;
  lineNo: number;
  materialId: string;
  unitOfMeasureId: string;
  quantity: string;
  unit_price: string;
  vat_rate_percent: string;
  additional_tax_rate_percent: string;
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

function faturaLineDraftFromReceiptLine(ln: PurchaseReceiptLineResponse): FaturaLineDraft {
  return {
    rowKey: `mak-${String(ln.id)}`,
    receiptLineId: String(ln.id),
    lineNo: ln.line_no,
    materialId: String(ln.material_id),
    unitOfMeasureId: String(ln.unit_of_measure_id ?? ''),
    quantity: formatDecimal(String(ln.quantity), 4),
    unit_price: formatDecimal(String(ln.unit_price), 4),
    vat_rate_percent: String(Number(ln.vat_rate_percent)),
    additional_tax_rate_percent: formatDecimal(String(ln.additional_tax_rate_percent), 2),
  };
}

function emptyExtraFaturaLine(prev: FaturaLineDraft[]): FaturaLineDraft {
  const maxNo = prev.reduce((m, d) => Math.max(m, d.lineNo), 0);
  return {
    rowKey: `extra-${randomUUID()}`,
    receiptLineId: null,
    lineNo: maxNo + 1,
    materialId: '',
    unitOfMeasureId: '',
    quantity: formatDecimal('1', 4),
    unit_price: formatDecimal('0', 4),
    vat_rate_percent: '0',
    additional_tax_rate_percent: '0',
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
  const can = true;

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [makRef, setMakRef] = useState('');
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
      const makParam = searchParams.get('mak')?.trim() ?? '';
      const [rows, sup, mats, uoms] = await Promise.all([
        listPurchaseReceipts({ limit: 200 }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
        listMaterials({ limit: 10000 }).catch(() => [] as MaterialResponse[]),
        listUnitsOfMeasure().catch(() => [] as UnitOfMeasureResponse[]),
      ]);
      let posted = rows.filter(isPostedReceipt);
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
      setPostedReceipts(posted);
      setSuppliers(sup);
      setMaterials(mats);
      setUnits(uoms);
      if (makParam && posted.some((r) => r.id === makParam)) {
        setMakRef(makParam);
      }
    } catch {
      setPostedReceipts([]);
      setSuppliers([]);
      setMaterials([]);
      setUnits([]);
    } finally {
      setReceiptsLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    // Yerel TR tarihi: `toISOString()` UTC verir → TR'de gece yarısı saat 03:00'a kadar
    // 1 gün önceki tarihi yazardı. Bu yüzden manuel YYYY-MM-DD üretiyoruz.
    setInvoiceDate(todayIsoDate());
  }, []);

  useEffect(() => {
    void loadReceiptsAndSuppliers();
  }, [loadReceiptsAndSuppliers]);

  /** Vade = fatura tarihi + ödeme koşulu (gün). Fatura tarihi veya vade seçimi değişince güncellenir. */
  useEffect(() => {
    const inv = invoiceDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inv)) return;
    const raw = parseInt(paymentTerms, 10);
    const days = Number.isFinite(raw) && raw >= 0 ? raw : 0;
    setDueDate(addCalendarDays(inv, days));
  }, [invoiceDate, paymentTerms]);

  const selectedReceipt = useMemo(
    () => postedReceipts.find((r) => r.id === makRef),
    [postedReceipts, makRef],
  );

  useEffect(() => {
    const c = (selectedReceipt?.currency_code || 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY';
    setCurrency(c);
  }, [selectedReceipt?.id, selectedReceipt?.currency_code]);

  const partnerId = selectedReceipt?.partner_id?.trim() ?? '';
  const alreadyRegistered = Boolean((selectedReceipt?.supplier_purchase_invoice_no ?? '').trim());

  const recordCreatedAtInputValue = useMemo(() => {
    const fromReceipt = selectedReceipt?.created_at
      ? recordDateIsoForInput(selectedReceipt.created_at)
      : '';
    if (fromReceipt) return fromReceipt;
    return todayIsoDate();
  }, [selectedReceipt?.created_at]);

  /** Yalnızca mak veya mal kabul satır kimlikleri değişince grid sıfırlanır; `lines` referansı her render'da yenilense bile kullanıcı eklemeleri silinmez. */
  const makFaturaHydrateKey = useMemo(() => {
    const m = makRef.trim();
    if (!m) return '';
    const r = postedReceipts.find((x) => x.id === m);
    const lines = r?.lines ?? [];
    if (!lines.length) return `${m}:empty`;
    return `${m}:${lines
      .map((ln) => String(ln.id))
      .sort()
      .join(',')}`;
  }, [makRef, postedReceipts]);

  useEffect(() => {
    const m = makRef.trim();
    if (!m) {
      setFaturaLineDrafts([]);
      return;
    }
    const r = postedReceipts.find((x) => x.id === m);
    if (!r?.lines?.length) {
      setFaturaLineDrafts([]);
      return;
    }
    setFaturaLineDrafts(r.lines.map(faturaLineDraftFromReceiptLine));
  }, [makFaturaHydrateKey]);

  const updateFaturaLine = useCallback((rowKey: string, patch: Partial<FaturaLineDraft>) => {
    setFaturaLineDrafts((prev) => prev.map((d) => (d.rowKey === rowKey ? { ...d, ...patch } : d)));
  }, []);

  const makLineSetMatches = useMemo(() => {
    const linkedDrafts = faturaLineDrafts.filter((d) => d.receiptLineId != null && String(d.receiptLineId).trim() !== '');
    const rLines = selectedReceipt?.lines ?? [];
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
  }, [selectedReceipt?.lines, faturaLineDrafts]);

  const makLinkedLineCount = useMemo(
    () =>
      faturaLineDrafts.filter((d) => d.receiptLineId != null && String(d.receiptLineId).trim() !== '').length,
    [faturaLineDrafts],
  );

  const hasExtraFaturaLines = useMemo(
    () => faturaLineDrafts.some((d) => d.receiptLineId == null || String(d.receiptLineId).trim() === ''),
    [faturaLineDrafts],
  );

  const missingMakLinesForDrafts = useMemo(() => {
    const rLines = selectedReceipt?.lines ?? [];
    const have = new Set(
      faturaLineDrafts.filter((d) => d.receiptLineId).map((d) => String(d.receiptLineId)),
    );
    return rLines.filter((ln) => !have.has(String(ln.id))).sort((a, b) => a.line_no - b.line_no);
  }, [selectedReceipt?.lines, faturaLineDrafts]);

  const addFaturaLine = useCallback(() => {
    if (alreadyRegistered) return;
    const lines = selectedReceipt?.lines;
    if (!lines?.length) return;
    setFaturaLineDrafts((prev) => {
      const have = new Set(prev.filter((d) => d.receiptLineId).map((d) => String(d.receiptLineId)));
      const add = lines.filter((ln) => !have.has(String(ln.id))).map(faturaLineDraftFromReceiptLine);
      if (add.length) return [...prev, ...add].sort((a, b) => a.lineNo - b.lineNo);
      return [...prev, emptyExtraFaturaLine(prev)].sort((a, b) => a.lineNo - b.lineNo);
    });
  }, [alreadyRegistered, selectedReceipt?.lines]);

  const removeFaturaLine = useCallback(
    (rowKey: string) => {
      if (alreadyRegistered) return;
      setFaturaLineDrafts((prev) => (prev.length <= 1 ? prev : prev.filter((d) => d.rowKey !== rowKey)));
    },
    [alreadyRegistered],
  );

  const faturaVsMak = useMemo(
    () => faturaDraftsVsMakLines(faturaLineDrafts, selectedReceipt?.lines),
    [faturaLineDrafts, selectedReceipt?.lines],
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

  const makLinkOptions = useMemo(
    () =>
      postedReceipts.map((r) => {
        const docBit = r.document_no?.trim() || 'Belgesiz';
        const pName = partnerLabel(r.partner_id, suppliers);
        return {
          value: r.id,
          prefix: docBit,
          title: receiptDateDisplay(r.receipt_date),
          subtitle: `${pName} · ${(r.currency_code || 'TRY').trim()}`,
        };
      }),
    [postedReceipts, suppliers],
  );

  const currencyOptions = useMemo(
    () => [
      { value: 'TRY', title: 'TRY', subtitle: 'Türk lirası' },
      { value: 'USD', title: 'USD', subtitle: 'ABD doları' },
      { value: 'EUR', title: 'EUR', subtitle: 'Euro' },
    ],
    [],
  );

  const materialsForReceipt = useMemo(
    () => materials.filter((m) => String(m.bundle_type ?? '').toUpperCase() !== 'DYNAMIC'),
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

  const paymentOptions = useMemo(
    () => [
      { value: '0', title: 'Peşin', subtitle: 'Vade: anında' },
      { value: '30', title: '30 gün', subtitle: 'Vade: 30 gün net' },
      { value: '60', title: '60 gün', subtitle: 'Vade: 60 gün net' },
    ],
    [],
  );

  const docTypeOptions = useMemo(
    () => [
      { value: 'efatura', title: 'e-Fatura', subtitle: 'Elektronik ortam' },
      { value: 'paper', title: 'Kağıt fatura', subtitle: 'Basılı belge' },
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
    if (!selectedReceipt?.lines?.length) return { net: 0, vat: 0, otv: 0, gross: 0 };
    let net = 0;
    let vat = 0;
    let otv = 0;
    for (const l of selectedReceipt.lines) {
      const n = Number(l.line_amount) || 0;
      const vp = (Number(l.vat_rate_percent) || 0) / 100;
      const ep = (Number(l.additional_tax_rate_percent) || 0) / 100;
      net += n;
      vat += n * vp;
      otv += n * ep;
    }
    return { net, vat, otv, gross: net + vat + otv };
  }, [selectedReceipt]);

  const displayTotals = useMemo(
    () => (faturaLineDrafts.length > 0 ? makTaxTotals : makTaxTotalsFromReceipt),
    [faturaLineDrafts.length, makTaxTotals, makTaxTotalsFromReceipt],
  );

  const makDisplayCurrency = selectedReceipt?.currency_code?.trim() || 'TRY';

  const inp = cn(inputClass, 'pr-inp pr-inp-elevate w-full');
  const inpReadonly = cn(inputClass, 'pr-inp w-full');
  const lbl = 'pr-field-label';

  const supplierReadonlyText = !makRef
    ? 'Mal kabul kaydı seçildiğinde tedarikçi unvanı burada görüntülenir.'
    : partnerId
      ? partnerLabel(partnerId, suppliers)
      : 'Seçilen mal kabul başlığında tedarikçi atanmamıştır.';

  const makLinkTriggerTitle = useMemo(() => {
    if (!selectedReceipt) return undefined;
    const doc = selectedReceipt.document_no?.trim() || selectedReceipt.id.slice(0, 8);
    const d = receiptDateDisplay(selectedReceipt.receipt_date);
    const p = partnerLabel(selectedReceipt.partner_id, suppliers);
    return `${doc} · ${d} · ${p}`;
  }, [selectedReceipt, suppliers]);

  const faturaLinesOk = useMemo(() => {
    if (!makRef.trim() || !selectedReceipt?.lines?.length) return false;
    if (!makLineSetMatches) return false;
    for (const d of faturaLineDrafts) {
      const q = parseNum(d.quantity) ?? 0;
      const p = parseNum(d.unit_price) ?? 0;
      if (q <= 0 || p < 0) return false;
      if (q * p <= 1e-9) return false;
      if (d.receiptLineId == null || String(d.receiptLineId).trim() === '') {
        if (!d.materialId?.trim() || !d.unitOfMeasureId?.trim()) return false;
      }
    }
    return true;
  }, [makRef, selectedReceipt, faturaLineDrafts, makLineSetMatches]);

  const stepActive = useMemo(() => {
    if (!makRef.trim() || !selectedReceipt) return 1;
    if (!invoiceDate.trim() || !invoiceNo.trim() || !faturaLinesOk) return 2;
    return 3;
  }, [makRef, selectedReceipt, invoiceDate, invoiceNo, faturaLinesOk]);

  const completionChecks = useMemo(
    () =>
      [
        { ok: Boolean(makRef.trim() && selectedReceipt), label: 'İşlenmiş mal kabul bağlantısı seçildi' },
        { ok: Boolean(partnerId), label: 'Tedarikçi cari kaydı mal kabul üzerinden tanımlı' },
        { ok: Boolean(invoiceDate.trim() && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate.trim())), label: 'Belge tarihi geçerli formatta' },
        { ok: Boolean(invoiceNo.trim()), label: 'Fatura numarası girildi' },
        {
          ok: makLineSetMatches,
          label: 'Tüm mal kabul satırları fatura tablosunda tek tek eşleştirilmiş',
        },
        { ok: faturaLinesOk, label: 'Fatura kalemleri geçerli (miktar ve vergi hariç birim fiyat)' },
      ] as const,
    [makRef, selectedReceipt, partnerId, invoiceDate, invoiceNo, faturaLinesOk, makLineSetMatches],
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
        line_amount: Math.round(net * 100) / 100,
        vat_rate_percent: Number(d.vat_rate_percent) || 0,
        additional_tax_rate_percent: Number(d.additional_tax_rate_percent) || 0,
      };
    });
  }, [faturaLineDrafts]);

  const executeRegister = useCallback(async () => {
    setRegisterConfirmOpen(false);
    if (!makRef || !selectedReceipt || !canRegister) return;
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
      const updated = await registerSupplierPurchaseInvoice(makRef, {
        supplier_purchase_invoice_no: invoiceNo.trim(),
        invoice_date: invoiceDate.trim(),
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
    makRef,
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
    if (!makRef.trim() || !selectedReceipt) return;
    if (!String(selectedReceipt.supplier_purchase_invoice_no ?? '').trim()) return;
    setSaveError('');
    setSaveMsg('');
    setRemovingInvoice(true);
    try {
      const updated = await deleteSupplierPurchaseInvoice(makRef.trim());
      setPostedReceipts((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setSaveMsg('Tedarikçi faturası ve cari fişi kaldırıldı.');
      setRemoveInvoiceConfirmOpen(false);
    } catch (e) {
      setSaveError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setRemovingInvoice(false);
    }
  }, [makRef, selectedReceipt]);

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
    <div className="pr-page max-w-full">
      <div className="pr-page-hd">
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

      <div className="pr-stepper" aria-hidden>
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
            <div>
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
        <>
          <div className="pr-form-layout">
            <div>
              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">
                    <span className="pr-card-num">1</span>
                    Üst bilgiler
                  </div>
                  <span className="pr-card-hint">Mal kabul bağlantısı, tedarikçi (salt okunur), fatura alanları</span>
                </div>
                <div className="pr-card-body space-y-4">
                  <div className="pr-grid-2 pr-grid-gap items-start">
                    <div className="min-w-0">
                      <label className={cn(lbl, 'flex items-center gap-1')}>
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Mal kabul bağlantısı
                      </label>
                      <ProcurementSearchableSelect
                        value={makRef}
                        onChange={setMakRef}
                        options={makLinkOptions}
                        placeholder="İşlenmiş mal kabul seçiniz (zorunlu)"
                        searchPlaceholder="Belge numarası, tarih, cari veya kayıt bilgisi ile arayın…"
                        disabled={(receiptsLoading && postedReceipts.length === 0) || alreadyRegistered}
                        loading={receiptsLoading && postedReceipts.length === 0}
                        debounceMs={120}
                        searchHelp="Yalnızca işlenmiş (posted) mal kabul başlıkları listelenmektedir."
                        aria-label="Mal kabul bağlantısı"
                        triggerTitle={makLinkTriggerTitle}
                        className="w-full min-w-0"
                        allowEmpty
                        emptyLabel="Seçimi kaldır"
                        emptyDescription="Bağlantı olmadan tedarikçi bilgisi getirilmez."
                      />
                    </div>
                    <div className="min-w-0">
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
                          inpReadonly,
                          'min-w-0 cursor-not-allowed truncate bg-[var(--pr-paper)]/80 text-sm text-[var(--pr-ink-2)]',
                        )}
                        value={supplierReadonlyText}
                        aria-readonly="true"
                      />
                    </div>
                  </div>

                  <div className="pr-grid-gap">
                    <div className="grid grid-cols-1 items-start gap-y-2.5 sm:grid-cols-2 sm:gap-x-3 sm:gap-y-0">
                      <div className="min-w-0">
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
                      </div>
                      <div className="min-w-0">
                        <label className={lbl} htmlFor="inv-doctype">
                          Fatura belge türü
                        </label>
                        <ProcurementSearchableSelect
                          value={docType}
                          onChange={setDocType}
                          options={docTypeOptions}
                          placeholder="Tür seçin"
                          searchPlaceholder="Belge türü ara…"
                          aria-label="Fatura belge türü"
                          className="w-full"
                          disabled={alreadyRegistered}
                        />
                      </div>
                    </div>
                    <p
                      id="inv-no-hint"
                      className="mt-1.5 text-[10px] leading-snug text-[var(--pr-ink-3)]"
                    >
                      Fatura numarası: tedarikçinin kestiği faturadaki resmi numara (irsaliye no değil).
                    </p>
                  </div>

                  <div className="pr-grid-2 pr-grid-gap">
                    <div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className={lbl} htmlFor="inv-date">
                            Belge tarihi
                          </label>
                          <input
                            id="inv-date"
                            type="date"
                            className={cn(inp, alreadyRegistered ? 'cursor-not-allowed bg-[var(--pr-paper)]/80' : null)}
                            value={invoiceDate}
                            onChange={(e) => setInvoiceDate(e.target.value)}
                            readOnly={alreadyRegistered}
                            disabled={alreadyRegistered}
                          />
                          <p className="mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Belgenin efektif tarihi (eskiden &laquo;Fatura tarihi&raquo;).
                          </p>
                        </div>
                        <div>
                          <label className={lbl} htmlFor="inv-record-date">
                            Kayıt tarihi
                          </label>
                          <input
                            id="inv-record-date"
                            type="date"
                            className={inp}
                            value={recordCreatedAtInputValue}
                            readOnly
                            disabled
                            aria-readonly
                          />
                          <p className="mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Kaydın oluşturulduğu tarih (otomatik, değiştirilemez).
                          </p>
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className={lbl} htmlFor="inv-due">
                        Vade tarihi
                      </label>
                      <input
                        id="inv-due"
                        type="date"
                        className={cn(inp, alreadyRegistered ? 'cursor-not-allowed bg-[var(--pr-paper)]/80' : null)}
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        aria-describedby="inv-due-hint"
                        readOnly={alreadyRegistered}
                        disabled={alreadyRegistered}
                      />
                      <p id="inv-due-hint" className="mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Belge tarihi ve ödeme koşuluna göre otomatik hesaplanır; farklı vade gerekiyorsa tarihi elle
                        değiştirebilirsiniz (belge tarihi veya ödeme koşulu değişince yeniden hesaplanır).
                      </p>
                    </div>
                  </div>

                  <div className="pr-grid-2 pr-grid-gap">
                    <div>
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
                            ? 'Mal kabul belgesindeki para birimi; kayıtta bu belge esas alınır.'
                            : 'Mal kabul seçildiğinde para birimi belgeden gelir.'
                        }
                      />
                    </div>
                    <div>
                      <label className={lbl} htmlFor="inv-pay">
                        Ödeme koşulu
                      </label>
                      <ProcurementSearchableSelect
                        value={paymentTerms}
                        onChange={setPaymentTerms}
                        options={paymentOptions}
                        placeholder="Ödeme koşulu seçiniz"
                        searchPlaceholder="Ödeme koşulu ara…"
                        aria-label="Ödeme koşulu"
                        disabled={alreadyRegistered}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="pr-card">
                <div className="pr-card-hd flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="pr-card-title">
                      <span className="pr-card-num">2</span>
                      Fatura kalemleri
                    </div>
                    <span className="pr-card-hint mt-0.5 block">
                      Miktar ile vergi hariç birim fiyatın çarpımı matrahı verir; KDV ve ÖTV dahil brüt tutar hesaplanır.
                      Mal kabul ile farklılıklar satır uyarılarıyla gösterilir.
                    </span>
                  </div>
                  {makRef && selectedReceipt?.lines?.length && !alreadyRegistered ? (
                    <button
                      type="button"
                      className="pr-btn pr-btn-outline pr-btn-sm shrink-0 gap-1"
                      onClick={addFaturaLine}
                      title={
                        missingMakLinesForDrafts.length
                          ? `${missingMakLinesForDrafts.length} eksik mal kabul satırını tabloya ekler`
                          : 'Mal kabulde yer almayan ek bir kalem satırı ekler; tutar cari fiş özetine yansır.'
                      }
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      Kalem ekle
                    </button>
                  ) : null}
                </div>
                <div className="pr-card-body p-0">
                  {!makRef || !selectedReceipt?.lines?.length ? (
                    <p className="px-4 py-6 text-center text-xs text-[var(--pr-ink-3)]">
                      Mal kabul seçildiğinde kalemler burada listelenir.
                    </p>
                  ) : (
                    <div className="w-full min-w-0 overflow-x-auto [scrollbar-gutter:stable]">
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
                                Kayıt için her mal kabul satırının tabloda yalnızca bir kez yer alması gerekir. Eksik veya
                                hatalı eşleme varken kayıt yapılamaz. Çıkardığınız mal kabul satırlarını{' '}
                                <strong className="font-semibold text-[var(--pr-ink)]">&quot;Kalem ekle&quot;</strong>{' '}
                                ile geri yükleyin; tüm satırlar tamamlandığında aynı düğme mal kabul dışı ek kalem eklemenizi sağlar.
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
                          {hasExtraFaturaLines ? (
                            <>
                              Bağlı mal kabul satırları tabloda eksiksiz; ek{' '}
                              {faturaLineDrafts.length - makLinkedLineCount > 1 ? 'kalemler' : 'kalem'} cari fiş
                              toplamına matrah ve vergi oranlarıyla dahil edilir.
                            </>
                          ) : (
                            <>
                              Fatura kalemleri, bağlı mal kabul satırlarıyla (miktar, vergi hariç birim fiyat, KDV ve ÖTV)
                              uyumlu görünüyor.
                            </>
                          )}
                        </div>
                      ) : null}
                      <table className="w-full min-w-[980px] border-collapse text-[12px] text-[var(--pr-ink)]">
                        <thead>
                          <tr className="border-b border-[var(--pr-line)] bg-[var(--pr-paper)] text-left text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                            <th className="w-9 px-2 py-2.5">#</th>
                            <th className="min-w-[11rem] px-2 py-2.5">Malzeme</th>
                            <th className="w-11 px-1.5 py-2.5 sm:w-[3.25rem]" title="Ölçü birimi">
                              <span className="max-sm:hidden">Ölçü birimi</span>
                              <span className="sm:hidden" aria-label="Ölçü birimi">
                                ÖB
                              </span>
                            </th>
                            <th className="min-w-[4.5rem] px-2 py-2.5 text-right">Miktar</th>
                            <th
                              className="min-w-[5.5rem] px-2 py-2.5 text-right"
                              title="Vergi hariç birim fiyat"
                            >
                              B. fiyat (VH)
                            </th>
                            <th className="min-w-[5.5rem] px-2 py-2.5 text-right">Matrah</th>
                            <th className="min-w-[3.25rem] px-1.5 py-2.5 text-right">KDV %</th>
                            <th className="min-w-[3.25rem] px-1.5 py-2.5 text-right">ÖTV %</th>
                            <th className="min-w-[8rem] px-3 py-2.5 text-right whitespace-nowrap">Brüt</th>
                            <th className="w-10 px-1 py-2.5 text-center" title="Satırı tablodan kaldırın (mal kabul satırını yeniden ekleyebilirsiniz)">
                              <span className="sr-only">Sil</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {faturaLineDrafts.map((d) => {
                            const q = parseNum(d.quantity) ?? 0;
                            const p = parseNum(d.unit_price) ?? 0;
                            const net = q * p;
                            const vp = (parseNum(d.vat_rate_percent) ?? 0) / 100;
                            const ep = (parseNum(d.additional_tax_rate_percent) ?? 0) / 100;
                            const g = net + net * vp + net * ep;
                            const tdInp = cn(inputClass, 'pr-inp h-8 min-w-0 text-right tabular-nums text-xs');
                            const isMakLinked = d.receiptLineId != null && String(d.receiptLineId).trim() !== '';
                            const sapmaKey = isMakLinked ? String(d.receiptLineId) : '';
                            const sapma = sapmaKey ? faturaVsMak.byLineId[sapmaKey] : undefined;
                            const rowSapma =
                              makLineSetMatches && sapma && (sapma.qty || sapma.price || sapma.vat || sapma.otv);
                            return (
                              <Fragment key={d.rowKey}>
                                <tr
                                  className={cn(
                                    'border-b border-[var(--pr-line)]/80',
                                    rowSapma && 'bg-amber-50/65 ring-1 ring-amber-300/45',
                                    !isMakLinked && 'bg-slate-50/50',
                                  )}
                                >
                                  <td className="px-2 py-1.5 font-semibold tabular-nums text-[var(--pr-ink-3)]">
                                    {d.lineNo}
                                  </td>
                                  <td className="min-w-0 px-2 py-1.5 align-middle">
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
                                      searchHelp="Malzeme numarası, adı veya türü ile arayınız."
                                      aria-label={`Satır ${d.lineNo} malzeme`}
                                      className="w-full min-w-0 min-w-[11rem]"
                                    />
                                  </td>
                                  <td className="px-1.5 py-1.5 align-middle">
                                    {isMakLinked ? (
                                      <span
                                        className={cn(
                                          'inline-flex h-8 w-full min-w-0 items-center rounded-md border border-transparent bg-[var(--pr-paper)]/80 px-1.5 text-left text-xs font-semibold text-[var(--pr-ink)]',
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
                                        searchHelp="Ölçü birimi kodu veya adı."
                                        aria-label={`Satır ${d.lineNo} ölçü birimi`}
                                        className="w-full min-w-0 min-w-[4.5rem]"
                                      />
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className={tdInp}
                                      value={d.quantity}
                                      disabled={alreadyRegistered}
                                      onChange={(e) =>
                                        updateFaturaLine(d.rowKey, {
                                          quantity: sanitizeTrDecimalInput(e.target.value),
                                        })
                                      }
                                      onFocus={(e) => selectAllIfNumericZero(e, d.quantity)}
                                      onKeyDown={(e) =>
                                        onLoneZeroDigitKeyDown(
                                          e,
                                          d.quantity,
                                          sanitizeTrDecimalInput,
                                          (next) => updateFaturaLine(d.rowKey, { quantity: next }),
                                        )
                                      }
                                      onBlur={() =>
                                        updateFaturaLine(d.rowKey, {
                                          quantity: formatDecimal(d.quantity, 4),
                                        })
                                      }
                                      aria-label={`Satır ${d.lineNo} miktar`}
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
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
                                          unit_price: formatDecimal(d.unit_price, 4),
                                        })
                                      }
                                      aria-label={`Satır ${d.lineNo} birim fiyat`}
                                    />
                                  </td>
                                  <td className="px-2 py-1.5 pr-mono text-right tabular-nums text-[var(--pr-ink)]">
                                    {fmtMoneyTr(net)}
                                  </td>
                                  <td className="px-1.5 py-1.5">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className={tdInp}
                                      value={d.vat_rate_percent}
                                      disabled={alreadyRegistered}
                                      onChange={(e) =>
                                        updateFaturaLine(d.rowKey, {
                                          vat_rate_percent: sanitizeTrDecimalInput(e.target.value),
                                        })
                                      }
                                      onBlur={() =>
                                        updateFaturaLine(d.rowKey, {
                                          vat_rate_percent: formatDecimal(d.vat_rate_percent, 2),
                                        })
                                      }
                                      aria-label={`Satır ${d.lineNo} KDV`}
                                    />
                                  </td>
                                  <td className="px-1.5 py-1.5">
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
                                      aria-label={`Satır ${d.lineNo} ÖTV`}
                                    />
                                  </td>
                                  <td className="px-3 py-1.5 pr-mono text-right text-[13px] font-semibold tabular-nums whitespace-nowrap text-[var(--pr-blue)]">
                                    {fmtMoneyTr(g)}
                                  </td>
                                  <td className="px-1 py-1.5 text-center align-middle">
                                    <button
                                      type="button"
                                      title="Kalemi tablodan kaldır"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--pr-ink-3)] transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-35"
                                      onClick={() => removeFaturaLine(d.rowKey)}
                                      disabled={alreadyRegistered || faturaLineDrafts.length <= 1}
                                      aria-label={`Satır ${d.lineNo} kaldır`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                    </button>
                                  </td>
                                </tr>
                                {!isMakLinked ? (
                                  <tr className="border-b border-[var(--pr-line)]/80 bg-slate-50/40">
                                    <td colSpan={10} className="px-3 py-2 text-[11px] text-[var(--pr-ink-2)]">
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
                                    <td colSpan={10} className="px-3 py-2 text-[11px] text-[var(--pr-ink-2)]">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
                                        {sapma.qty ? (
                                          <span className={makSapmaHintPill}>Miktar mal kabulden farklı</span>
                                        ) : null}
                                        {sapma.price ? (
                                          <span className={makSapmaHintPill}>Vergi hariç birim fiyat mal kabul ile farklı</span>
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
                      </table>
                    </div>
                  )}
                  {alreadyRegistered ? (
                    <p className="border-t border-[var(--pr-line)] px-4 py-2 text-[11px] text-[var(--pr-ink-3)]">
                      Fatura kaydı tamamlandığı için kalemler salt okunurdur.
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            <aside className="pr-side-panel" aria-label="Fatura giriş özeti">
              <ProcurementBelgeFiscalBlock
                belgeValue={selectedReceipt?.purchase_invoice_document_no?.trim() || ''}
                isUnassigned={!String(selectedReceipt?.purchase_invoice_document_no ?? '').trim()}
              />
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
                      {makRef && selectedReceipt
                        ? `${makLinkedLineCount} / ${selectedReceipt.lines?.length ?? 0} · ${faturaLineDrafts.length}`
                        : '—'}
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
        </>
      )}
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
          'Fatura kalemlerinde girdiğiniz miktar, vergi hariç birim fiyat veya vergi oranları kesinleşmiş mal kabul satırlarıyla uyuşmuyor. ' +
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
