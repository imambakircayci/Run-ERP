'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Link2,
  ListChecks,
  Loader2,
  MapPin,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import {
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  PROCUREMENT_TALEP_LISTE_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
} from '@/features/procurement/procurementUi';
import {
  createPurchaseOrder,
  getPurchaseOrder,
  getPurchaseRequisition,
  listPurchaseOrders,
  listPurchaseRequisitions,
  type PurchaseOrderHeaderResponse,
  type PurchaseRequisitionHeaderResponse,
  type PurchaseRequisitionLineResponse,
} from '@/features/procurement/services/procurementApi';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import {
  formatCurrencyLikeInputTr,
  formatDecimal,
  formatMoneyDisplayTr,
  inputClass,
  lineTotal,
  onLoneZeroDigitKeyDown,
  parseNum,
  sanitizeTrDecimalInput,
  selectAllIfNumericZero,
  selectClass,
  todayIsoDate,
} from '@/features/procurement/purchaseRequisitionFormUtils';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';

type OrderLineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: string;
  unit_price: string;
  purchase_requisition_line_id: string | null;
  /** Talep satırı talep miktarı (gösterim) */
  requisition_qty: number | null;
  /** Bu talep satırı için diğer siparişlerin toplamı */
  already_ordered: number | null;
  /** Talep satırındaki birim fiyat (referans tutar tavanı için) */
  requisition_unit_price: number | null;
  /** Bu talep satırı için önceki siparişlerde toplam (miktar × birim fiyat) */
  already_ordered_amount: number | null;
};

function emptyLine(): OrderLineDraft {
  return {
    key: randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    ordered_quantity: '1',
    unit_price: '',
    purchase_requisition_line_id: null,
    requisition_qty: null,
    already_ordered: null,
    requisition_unit_price: null,
    already_ordered_amount: null,
  };
}

function shortSatLabel(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

function sumOrderedByPrLine(orders: PurchaseOrderHeaderResponse[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    for (const l of o.lines ?? []) {
      const pid = l.purchase_requisition_line_id;
      if (!pid) continue;
      m.set(pid, (m.get(pid) ?? 0) + Number(l.ordered_quantity));
    }
  }
  return m;
}

/** Önceki siparişlerde talep satırı başına toplam satır tutarı (miktar × birim fiyat). */
function sumOrderedAmountByPrLine(orders: PurchaseOrderHeaderResponse[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    for (const l of o.lines ?? []) {
      const pid = l.purchase_requisition_line_id;
      if (!pid) continue;
      const qty = Number(l.ordered_quantity);
      const upRaw = l.unit_price;
      const up = upRaw != null && String(upRaw).trim() !== '' ? Number(upRaw) : 0;
      if (!Number.isFinite(qty) || !Number.isFinite(up)) continue;
      m.set(pid, (m.get(pid) ?? 0) + qty * up);
    }
  }
  return m;
}

function aggregateFormQtyByPrLine(rows: OrderLineDraft[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of rows) {
    if (!l.material_id || !l.unit_of_measure_id || !l.purchase_requisition_line_id) continue;
    const q = parseNum(l.ordered_quantity) ?? 0;
    const pid = l.purchase_requisition_line_id;
    m.set(pid, (m.get(pid) ?? 0) + q);
  }
  return m;
}

function aggregateFormAmountByPrLine(rows: OrderLineDraft[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of rows) {
    if (!l.material_id || !l.unit_of_measure_id || !l.purchase_requisition_line_id) continue;
    const q = parseNum(l.ordered_quantity) ?? 0;
    const upRaw = l.unit_price.trim();
    const up = upRaw === '' ? 0 : parseNum(upRaw) ?? 0;
    const pid = l.purchase_requisition_line_id;
    m.set(pid, (m.get(pid) ?? 0) + q * up);
  }
  return m;
}

function baselineFromPrLine(
  prLn: PurchaseRequisitionLineResponse | undefined,
): { qty: number | null; unitPrice: number | null; material_id: string; uom_id: string } | null {
  if (!prLn) return null;
  const qty = Number(prLn.quantity);
  const qtyOk = Number.isFinite(qty);
  const upRaw = prLn.unit_price;
  const upNum =
    upRaw != null && String(upRaw).trim() !== '' ? Number(upRaw) : null;
  const upOk = upNum != null && Number.isFinite(upNum);
  return {
    qty: qtyOk ? qty : null,
    unitPrice: upOk ? upNum : null,
    material_id: prLn.material_id,
    uom_id: prLn.unit_of_measure_id,
  };
}

/** Yalnızca sipariş oluşturma formu; liste ayrı ekranda (`PurchaseOrderListView`). */
export function PurchaseOrderCreateScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlPrId = searchParams.get('pr')?.trim() || '';
  /** Liste / detaydan: kayıtlı siparişi aynı formda salt okunur göster. */
  const urlPoHeaderId = searchParams.get('id')?.trim() || '';

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [approvedReqs, setApprovedReqs] = useState<PurchaseRequisitionHeaderResponse[]>([]);
  const [loadingReqList, setLoadingReqList] = useState(true);
  const [orphanSelectedReq, setOrphanSelectedReq] = useState<PurchaseRequisitionHeaderResponse | null>(null);

  const [selectedReqId, setSelectedReqId] = useState('');
  const [loadingReqDoc, setLoadingReqDoc] = useState(false);

  const [partnerId, setPartnerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderDate, setOrderDate] = useState(todayIsoDate());
  /**
   * Kayıt tarihi — `created_at`'tan türer, yeni belgede bugün.
   * Sadece görüntülenir; her zaman readonly.
   */
  const [recordCreatedAt, setRecordCreatedAt] = useState<string>(todayIsoDate());
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [lines, setLines] = useState<OrderLineDraft[]>([emptyLine()]);

  const [formError, setFormError] = useState('');
  const [orderDocSuccess, setOrderDocSuccess] = useState<{ documentNo: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [talepMismatchDialogOpen, setTalepMismatchDialogOpen] = useState(false);
  const prFromUrlApplied = useRef(false);
  const poFromUrlAppliedRef = useRef(false);
  const skipTalepMismatchGuardRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [viewingSavedPoId, setViewingSavedPoId] = useState<string | null>(null);
  /** Kayıtlı sipariş + bağlı talep: görüntülemede talep ile satır karşılaştırması */
  const [comparisonPr, setComparisonPr] = useState<PurchaseRequisitionHeaderResponse | null>(null);
  const [comparisonPrLoading, setComparisonPrLoading] = useState(false);
  const [comparisonPrError, setComparisonPrError] = useState('');

  const supplierSelectOptions = useMemo<ProcurementSelectOption[]>(() => {
    const rows = suppliers.map((p) => ({
      value: p.id,
      prefix: p.code?.trim() || undefined,
      title: (p.legal_name || p.search_name || p.code || '').trim() || p.id,
      subtitle:
        p.legal_name && p.search_name && p.legal_name !== p.search_name ? p.search_name : undefined,
    }));
    if (partnerId && !rows.some((r) => r.value === partnerId)) {
      const cur = suppliers.find((p) => p.id === partnerId);
      if (cur) {
        return [
          {
            value: cur.id,
            prefix: cur.code?.trim() || undefined,
            title: (cur.legal_name || cur.search_name || cur.code || '').trim() || cur.id,
            subtitle:
              cur.legal_name && cur.search_name && cur.legal_name !== cur.search_name
                ? cur.search_name
                : undefined,
          },
          ...rows,
        ];
      }
    }
    return rows;
  }, [suppliers, partnerId]);

  const warehousesForBranch = useMemo(() => {
    if (!branchId) return warehouses;
    return warehouses.filter((w) => w.branch_id === branchId);
  }, [warehouses, branchId]);

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const branchPoOptions = useMemo(
    () =>
      branches.map((b) => ({
        value: b.id,
        title: `${b.code} — ${b.name}`,
        subtitle: b.is_default ? 'Varsayılan şube' : undefined,
      })),
    [branches],
  );

  const warehousePoOptions = useMemo(
    () =>
      warehousesForBranch.map((w) => ({
        value: w.id,
        title: `${w.code} — ${w.name}`,
        subtitle: w.is_default ? 'Varsayılan depo' : undefined,
      })),
    [warehousesForBranch],
  );

  const materialPoOptions = useMemo<ProcurementSelectOption[]>(() => {
    const base = materials.map((m) => ({
      value: m.id,
      prefix: m.material_number,
      title: m.name,
      subtitle: materialTypeLabel(m.material_type ?? ''),
    }));
    const seen = new Set(base.map((b) => b.value));
    const extras: ProcurementSelectOption[] = [];
    for (const l of lines) {
      if (!l.material_id || seen.has(l.material_id)) continue;
      const m = materials.find((x) => x.id === l.material_id);
      if (m) {
        extras.push({
          value: m.id,
          prefix: m.material_number,
          title: m.name,
          subtitle: materialTypeLabel(m.material_type ?? ''),
        });
        seen.add(m.id);
      }
    }
    return extras.length ? [...extras, ...base] : base;
  }, [materials, lines]);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [s, m, u, br, wh] = await Promise.all([
        getSuppliers(),
        listMaterials(),
        listUnitsOfMeasure(),
        listBranches().catch(() => [] as AccountingBranch[]),
        listWarehouses(true).catch(() => [] as WarehouseResponse[]),
      ]);
      setSuppliers(s);
      setMaterials(m);
      setUnits(u);
      setBranches(br.filter((b) => b.is_active));
      setWarehouses(wh);
    } catch {
      setSuppliers([]);
      setMaterials([]);
      setUnits([]);
      setBranches([]);
      setWarehouses([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  const loadApprovedReqs = useCallback(async () => {
    setLoadingReqList(true);
    try {
      const cy = new Date().getFullYear();
      const res = await listPurchaseRequisitions({
        status: 'approved',
        limit: 500,
        skip: 0,
        request_date_from: `${cy - 1}-01-01`,
        request_date_to: `${cy + 1}-12-31`,
      });
      setApprovedReqs(res.items ?? []);
    } catch {
      setApprovedReqs([]);
    } finally {
      setLoadingReqList(false);
    }
  }, []);

  const reqsForSelect = useMemo(() => {
    const base = [...approvedReqs];
    if (orphanSelectedReq && !base.some((r) => r.id === orphanSelectedReq.id)) {
      return [orphanSelectedReq, ...base];
    }
    return base;
  }, [approvedReqs, orphanSelectedReq]);

  const satSelectOptions = useMemo<ProcurementSelectOption[]>(
    () =>
      reqsForSelect.map((r) => {
        const doc = r.document_no?.trim();
        return {
          value: r.id,
          prefix: doc || `SAT-${shortSatLabel(r.id)}`,
          title: `Talep tarihi: ${r.request_date}`,
          subtitle: r.notes?.trim() || undefined,
        };
      }),
    [reqsForSelect],
  );

  const selectedTalepDocLabel = useMemo(() => {
    if (!selectedReqId) return '—';
    const r = reqsForSelect.find((x) => x.id === selectedReqId);
    const d = r?.document_no?.trim();
    if (d) return d;
    return `SAT-${shortSatLabel(selectedReqId)}`;
  }, [selectedReqId, reqsForSelect]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadApprovedReqs();
  }, [loadApprovedReqs]);

  useEffect(() => {
    if (!selectedReqId) {
      setOrphanSelectedReq(null);
      return;
    }
    if (approvedReqs.some((r) => r.id === selectedReqId)) {
      setOrphanSelectedReq(null);
      return;
    }
    let cancelled = false;
    void getPurchaseRequisition(selectedReqId)
      .then((h) => {
        if (!cancelled) setOrphanSelectedReq(h);
      })
      .catch(() => {
        if (!cancelled) setOrphanSelectedReq(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedReqId, approvedReqs]);

  /**
   * Depo seçenekleri `listWarehouses` gelmeden talep yüklemesi bazen daha hızlı biter:
   * `warehousesForBranch` boş iken doğrulama deposu sıfırlıyordu (şube kalırdı).
   */
  useEffect(() => {
    if (viewingSavedPoId) return;
    if (!warehouseId) return;
    if (loadingRefs) return;
    if (!warehouses.length) return;
    if (!warehousesForBranch.some((w) => w.id === warehouseId)) setWarehouseId('');
  }, [warehousesForBranch, warehouseId, viewingSavedPoId, loadingRefs, warehouses.length]);

  useEffect(() => {
    poFromUrlAppliedRef.current = false;
  }, [urlPoHeaderId]);

  useEffect(() => {
    if (!urlPoHeaderId || loadingRefs) return;
    if (poFromUrlAppliedRef.current) return;
    let cancelled = false;
    void (async () => {
      setFormError('');
      setOrderDocSuccess(null);
      try {
        const po = await getPurchaseOrder(urlPoHeaderId);
        if (cancelled) return;
        setViewingSavedPoId(urlPoHeaderId);
        setPartnerId(po.partner_id ?? '');
        setBranchId(po.branch_id ?? '');
        setWarehouseId(po.warehouse_id ?? '');
        setOrderDate((po.order_date || '').slice(0, 10) || todayIsoDate());
        setRecordCreatedAt(
          typeof po.created_at === 'string' && po.created_at.length >= 10
            ? po.created_at.slice(0, 10)
            : todayIsoDate(),
        );
        setCurrency((po.currency_code || 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY');
        setDocumentNo(po.document_no ?? '');
        setReferenceNo(po.reference_no ?? '');
        setSelectedReqId(po.purchase_requisition_id ?? '');
        const mapped: OrderLineDraft[] = (po.lines ?? []).map((ln) => ({
          key: randomUUID(),
          material_id: ln.material_id,
          unit_of_measure_id: ln.unit_of_measure_id,
          ordered_quantity: formatDecimal(String(ln.ordered_quantity), 4),
          unit_price:
            ln.unit_price != null && String(ln.unit_price).trim() !== ''
              ? formatCurrencyLikeInputTr(String(ln.unit_price))
              : '',
          purchase_requisition_line_id: ln.purchase_requisition_line_id,
          requisition_qty: null,
          already_ordered: null,
          requisition_unit_price: null,
          already_ordered_amount: null,
        }));
        setLines(mapped.length ? mapped : [emptyLine()]);
        poFromUrlAppliedRef.current = true;
      } catch (e) {
        if (!cancelled) {
          setFormError(getAxiosErrorMessage(e as AxiosError));
          setViewingSavedPoId(null);
        }
        poFromUrlAppliedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [urlPoHeaderId, loadingRefs]);

  useEffect(() => {
    if (urlPoHeaderId) return;
    poFromUrlAppliedRef.current = false;
    if (!viewingSavedPoId) return;
    setViewingSavedPoId(null);
    setPartnerId('');
    setSelectedReqId('');
    setBranchId('');
    setWarehouseId('');
    setOrderDate(todayIsoDate());
    setRecordCreatedAt(todayIsoDate());
    setCurrency('TRY');
    setDocumentNo('');
    setReferenceNo('');
    setLines([emptyLine()]);
    setFormError('');
    setOrderDocSuccess(null);
  }, [urlPoHeaderId, viewingSavedPoId]);

  /** Salt okunur sipariş: bağlı talebi çekerek satır satır karşılaştırma yapılır */
  useEffect(() => {
    if (!viewingSavedPoId || !selectedReqId.trim()) {
      setComparisonPr(null);
      setComparisonPrError('');
      setComparisonPrLoading(false);
      return;
    }
    let cancelled = false;
    setComparisonPrLoading(true);
    setComparisonPrError('');
    setComparisonPr(null);
    void getPurchaseRequisition(selectedReqId.trim())
      .then((h) => {
        if (!cancelled) setComparisonPr(h);
      })
      .catch(() => {
        if (!cancelled) {
          setComparisonPr(null);
          setComparisonPrError(
            'Bağlı talep yüklenemedi; miktar/fiyat/talep dışı satır göstergeleri kullanılamıyor.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setComparisonPrLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewingSavedPoId, selectedReqId]);

  useEffect(() => {
    if (urlPoHeaderId) return;
    if (prFromUrlApplied.current) return;
    if (!urlPrId || loadingReqList) return;
    if (approvedReqs.some((r) => r.id === urlPrId)) {
      setSelectedReqId(urlPrId);
      prFromUrlApplied.current = true;
      return;
    }
    if (!loadingReqList) {
      prFromUrlApplied.current = true;
      void (async () => {
        try {
          const h = await getPurchaseRequisition(urlPrId);
          const st = (h.status || '').toLowerCase();
          if (st !== 'approved') {
            setFormError('Bağlantıdaki talep onaylı değil veya bulunamadı.');
            return;
          }
          setSelectedReqId(urlPrId);
        } catch {
          setFormError('Talep yüklenemedi veya siparişe uygun değil.');
        }
      })();
    }
  }, [urlPrId, urlPoHeaderId, approvedReqs, loadingReqList]);

  /** Adres çubuğunda ?pr= yokken sonraki ziyaretler için URL-talebi tekrar uygulanabilsin */
  useEffect(() => {
    if (urlPoHeaderId) return;
    if (!urlPrId) prFromUrlApplied.current = false;
  }, [urlPoHeaderId, urlPrId]);

  useEffect(() => {
    if (viewingSavedPoId) return;
    if (!selectedReqId) {
      setLines([emptyLine()]);
      setFormError('');
      setBranchId('');
      setWarehouseId('');
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingReqDoc(true);
      setFormError('');
      try {
        const [h, poRows] = await Promise.all([
          getPurchaseRequisition(selectedReqId),
          listPurchaseOrders({ purchase_requisition_id: selectedReqId, limit: 200 }),
        ]);
        if (cancelled) return;
        if ((h.status || '').toLowerCase() !== 'approved') {
          setFormError('Seçilen kayıt onaylı değil; siparişe yalnızca onaylı talepler bağlanır.');
          setLines([emptyLine()]);
          return;
        }
        setBranchId(h.branch_id ?? '');
        setWarehouseId(h.warehouse_id ?? '');
        const orderedMap = sumOrderedByPrLine(poRows);
        const amountOrderedMap = sumOrderedAmountByPrLine(poRows);
        const rawLines = h.lines ?? [];
        const nextLines: OrderLineDraft[] = rawLines.map((ln) => {
          const reqQ = Number(ln.quantity);
          const already = orderedMap.get(ln.id) ?? 0;
          const remaining = Math.max(0, reqQ - already);
          const defaultQty =
            remaining > 0 ? remaining : reqQ > 0 ? reqQ : 1;
          const ru =
            ln.unit_price != null && String(ln.unit_price).trim() !== '' ? Number(ln.unit_price) : null;
          return {
            key: randomUUID(),
            material_id: ln.material_id,
            unit_of_measure_id: ln.unit_of_measure_id,
            ordered_quantity: formatDecimal(String(defaultQty), 4),
            unit_price:
              ln.unit_price != null && String(ln.unit_price).trim() !== ''
                ? formatCurrencyLikeInputTr(String(ln.unit_price))
                : '',
            purchase_requisition_line_id: ln.id,
            requisition_qty: reqQ,
            already_ordered: already,
            requisition_unit_price: ru,
            already_ordered_amount: amountOrderedMap.get(ln.id) ?? 0,
          };
        });
        if (!nextLines.length) {
          setFormError('Bu talepte sipariş satırı yok; önce talebe kalem ekleyin.');
          setLines([emptyLine()]);
          setSelectedReqId('');
          return;
        }
        setLines(nextLines);
        setReferenceNo('');
      } catch {
        if (!cancelled) {
          setFormError('Satın alma talebi yüklenemedi.');
        }
      } finally {
        if (!cancelled) setLoadingReqDoc(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedReqId, viewingSavedPoId]);

  const clearRequisition = () => {
    setSelectedReqId('');
    setLines([emptyLine()]);
    setFormError('');
    setBranchId('');
    setWarehouseId('');
  };

  const addLine = () => {
    setLines((prev) => [...prev, emptyLine()]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<OrderLineDraft>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id && !l.purchase_requisition_line_id) {
          const mat = materials.find((m) => m.id === patch.material_id);
          if (mat) next.unit_of_measure_id = mat.base_unit_of_measure_id;
        }
        return next;
      }),
    );
  };

  const estimatedTotal = useMemo(
    () => lines.reduce((s, l) => s + lineTotal(l.ordered_quantity, l.unit_price), 0),
    [lines],
  );

  const currencyOk = /^[A-Za-z]{3}$/.test(currency.trim());
  const linesForSubmit = useMemo(() => {
    return lines.filter((l) => l.material_id && l.unit_of_measure_id);
  }, [lines]);

  const validationChecks = useMemo(() => {
    const hasBranch = Boolean(branchId.trim());
    const hasWarehouse = Boolean(warehouseId.trim());
    const hasSupplier = Boolean(partnerId);
    const hasLines = linesForSubmit.length > 0;
    const hasOrderDate = Boolean(orderDate.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(orderDate.trim());
    let qtyOk = true;
    let priceOk = true;
    for (const l of linesForSubmit) {
      const q = parseNum(l.ordered_quantity);
      if (q == null || q <= 0) qtyOk = false;
      const upRaw = l.unit_price.trim();
      const up = upRaw === '' ? null : parseNum(upRaw);
      if (upRaw === '' || up == null || !Number.isFinite(up) || up < 0) priceOk = false;
    }
    return {
      hasBranch,
      hasWarehouse,
      hasSupplier,
      hasLines,
      hasOrderDate,
      qtyOk,
      priceOk,
      currencyOk,
    };
  }, [branchId, warehouseId, partnerId, linesForSubmit, currencyOk, orderDate]);

  const stepActive = useMemo(() => {
    if (
      !validationChecks.hasBranch ||
      !validationChecks.hasWarehouse ||
      !validationChecks.hasSupplier ||
      !validationChecks.currencyOk ||
      !validationChecks.hasOrderDate
    )
      return 1;
    if (
      !validationChecks.hasLines ||
      !validationChecks.qtyOk ||
      !validationChecks.priceOk
    )
      return 2;
    return 3;
  }, [validationChecks]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (viewingSavedPoId) return;
    setFormError('');
    setOrderDocSuccess(null);
    if (!branchId.trim()) {
      setFormError('Şube seçimi zorunludur.');
      return;
    }
    if (!warehouseId.trim()) {
      setFormError('Depo seçimi zorunludur.');
      return;
    }
    if (!partnerId) {
      setFormError('Tedarikçi seçimi zorunludur.');
      return;
    }
    if (!orderDate.trim()) {
      setFormError('Sipariş tarihi zorunludur.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate.trim())) {
      setFormError('Sipariş tarihi geçerli bir tarih olmalıdır (yıl-ay-gün).');
      return;
    }
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      setFormError('Para birimi üç harfli para kodu ile yazılmalıdır (örneğin TRY).');
      return;
    }
    const payloadLines = linesForSubmit.map((l) => {
      const up = l.unit_price.trim();
      return {
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        ordered_quantity: parseNum(l.ordered_quantity) ?? 0,
        unit_price: up === '' ? null : parseNum(up),
        purchase_requisition_line_id: l.purchase_requisition_line_id,
      };
    });
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır girin (malzeme ve birim seçili).');
      return;
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.ordered_quantity) || pl.ordered_quantity <= 0) {
        setFormError('Sipariş miktarları pozitif olmalıdır.');
        return;
      }
      if (pl.unit_price == null || !Number.isFinite(pl.unit_price) || pl.unit_price < 0) {
        setFormError('Her kalem için birim fiyat zorunludur ve negatif olamaz.');
        return;
      }
    }
    const mismatchesReq = linesForSubmit.filter((l) => {
      if (!l.purchase_requisition_line_id) return false;
      const q = parseNum(l.ordered_quantity);
      const up = parseNum(l.unit_price.trim());
      if (q == null || !Number.isFinite(q) || up == null || !Number.isFinite(up)) return false;
      const qtyDiffers =
        l.requisition_qty != null &&
        Number.isFinite(l.requisition_qty) &&
        Math.abs(q - l.requisition_qty) > 1e-9;
      const priceDiffers =
        l.requisition_unit_price != null &&
        Number.isFinite(l.requisition_unit_price) &&
        Math.abs(up - l.requisition_unit_price) > 1e-9;
      return qtyDiffers || priceDiffers;
    });
    if (mismatchesReq.length > 0 && !skipTalepMismatchGuardRef.current) {
      setTalepMismatchDialogOpen(true);
      return;
    }
    skipTalepMismatchGuardRef.current = false;
    const orderLines = payloadLines.map((pl) => ({
      material_id: pl.material_id,
      unit_of_measure_id: pl.unit_of_measure_id,
      ordered_quantity: pl.ordered_quantity,
      unit_price: pl.unit_price!,
      purchase_requisition_line_id: pl.purchase_requisition_line_id,
    }));
    setSubmitting(true);
    try {
      const created = await createPurchaseOrder({
        partner_id: partnerId,
        order_date: orderDate,
        currency_code: cur,
        document_no: null,
        reference_no: referenceNo.trim() || null,
        purchase_requisition_id: selectedReqId || null,
        branch_id: branchId.trim(),
        warehouse_id: warehouseId.trim(),
        lines: orderLines,
      });
      setDocumentNo(created.document_no?.trim() ?? '');
      setOrderDocSuccess({ documentNo: (created.document_no && created.document_no.trim()) || '—' });
      if (selectedReqId) {
        void (async () => {
          try {
            const poRows = await listPurchaseOrders({ purchase_requisition_id: selectedReqId, limit: 200 });
            const orderedMap = sumOrderedByPrLine(poRows);
            const amountMap = sumOrderedAmountByPrLine(poRows);
            setLines((prev) =>
              prev.map((l) => {
                if (!l.purchase_requisition_line_id) return l;
                const already = orderedMap.get(l.purchase_requisition_line_id) ?? l.already_ordered ?? 0;
                const alreadyAmt =
                  amountMap.get(l.purchase_requisition_line_id) ?? l.already_ordered_amount ?? 0;
                return { ...l, already_ordered: already, already_ordered_amount: alreadyAmt };
              }),
            );
          } catch {
            /* ignore */
          }
        })();
      }
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
      skipTalepMismatchGuardRef.current = false;
    }
  };

  const displayCurrency = (currency.trim().toUpperCase() || 'TRY').slice(0, 3);
  const poViewOnly = Boolean(viewingSavedPoId);

  const onOrderCreatedDialogClose = useCallback(() => {
    setOrderDocSuccess(null);
    if (!urlPoHeaderId && urlPrId) {
      prFromUrlApplied.current = false;
      setSelectedReqId('');
      setOrphanSelectedReq(null);
      setLines([emptyLine()]);
      setDocumentNo('');
      setReferenceNo('');
    }
    router.replace(PROCUREMENT_SIPARIS_LISTE_HREF);
  }, [router, urlPoHeaderId, urlPrId]);

  const prLineById = useMemo(() => {
    const m = new Map<string, PurchaseRequisitionLineResponse>();
    for (const ln of comparisonPr?.lines ?? []) {
      m.set(ln.id, ln);
    }
    return m;
  }, [comparisonPr]);

  const savedPoVersusTalep = useMemo(() => {
    if (!poViewOnly || !comparisonPr) return null;
    let talepDisi = 0;
    let miktarFarki = 0;
    let fiyatFarki = 0;
    let malzemeBirimFarki = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id) continue;
      if (!line.purchase_requisition_line_id) {
        talepDisi++;
        continue;
      }
      const prLn = prLineById.get(line.purchase_requisition_line_id);
      const base = baselineFromPrLine(prLn);
      if (!prLn || !base) continue;
      const qPo = parseNum(line.ordered_quantity);
      const upPo = parseNum(line.unit_price.trim());
      const qtyDiff =
        base.qty != null &&
        qPo != null &&
        Number.isFinite(qPo) &&
        Math.abs(qPo - base.qty) > 1e-6;
      const priceDiff =
        base.unitPrice != null &&
        upPo != null &&
        Number.isFinite(upPo) &&
        Math.abs(upPo - base.unitPrice) > 1e-6;
      const matDiff =
        line.material_id !== base.material_id || line.unit_of_measure_id !== base.uom_id;
      if (qtyDiff) miktarFarki++;
      if (priceDiff) fiyatFarki++;
      if (matDiff) malzemeBirimFarki++;
    }
    const uyumsuz =
      talepDisi > 0 || miktarFarki > 0 || fiyatFarki > 0 || malzemeBirimFarki > 0;
    return { uyumsuz, talepDisi, miktarFarki, fiyatFarki, malzemeBirimFarki };
  }, [poViewOnly, comparisonPr, lines, prLineById]);

  return (
    <div className="pr-page max-w-full">
      <div className="pr-page-hd">
        <div>
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            {poViewOnly ? 'Satın alma siparişi — görüntüleme' : 'Yeni satın alma siparişi'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            {poViewOnly ? (
              <>
                Bu sayfa kayıtlı siparişi salt okunur gösterir. Yeni belge oluşturmak için{' '}
                <Link href={PROCUREMENT_SIPARIS_YENI_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                  yeni sipariş formu
                </Link>{' '}
                bağlantısını kullanın.
              </>
            ) : (
              <>
                Onaylı talepten kalemleri aktarabilir veya doğrudan malzeme seçerek tedarikçiye sipariş verebilirsiniz.{' '}
                <Link
                  href={PROCUREMENT_SIPARIS_LISTE_HREF}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  Sipariş listesinden
                </Link>{' '}
                göz simgesiyle mevcut siparişi burada açabilir; yeni kayıt için aynı formu boş bırakın. Mal kabul için{' '}
                <Link href={PROCUREMENT_MAK_YENI_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                  yeni mal kabul
                </Link>{' '}
                ekranına geçebilirsiniz.
              </>
            )}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--pr-line)] bg-[var(--pr-paper)] px-3 py-1.5 text-xs font-semibold tracking-wide text-[var(--pr-ink-2)]">
          Sipariş
        </div>
      </div>

      <div className="pr-stepper" aria-hidden>
        {(
          [
            {
              n: 1,
              label: 'Üst bilgiler',
              desc: 'Talep (isteğe bağlı), şube, depo, tedarikçi ve dış referans',
            },
            { n: 2, label: 'Sipariş kalemleri', desc: 'Malzeme, miktar ve birim fiyat' },
            { n: 3, label: 'Kayıt', desc: 'Kontrol ve kaydetme' },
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

      {loadingRefs ? (
        <div className="flex items-center gap-2 py-12 text-sm text-[var(--pr-ink-3)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
          Tanımlar yüklenmektedir…
        </div>
      ) : (
        <form ref={formRef} onSubmit={onSubmit} className="pr-form-layout">
          <div>
            <div className="pr-card">
              <div className="pr-card-hd">
                <div className="pr-card-title">
                  <span className="pr-card-num">1</span>
                  Üst bilgiler
                </div>
                <span className="pr-card-hint">
                  Onaylı talep seçmek zorunlu değildir; talep yalnızca izlenebilirlik ve miktar üst sınırı için kullanılır
                </span>
              </div>
              <div className="pr-card-body space-y-4">
                <div>
                  <label className="pr-field-label flex items-center gap-1">
                    <Link2 className="h-3.5 w-3.5 text-[var(--pr-blue)]" />
                    Onaylı satın alma talebi
                  </label>
                  <ProcurementSearchableSelect
                    value={selectedReqId}
                    onChange={setSelectedReqId}
                    options={satSelectOptions}
                    placeholder="Talep seçin veya boş bırakın"
                    searchPlaceholder="Talep referansı, tarih veya açıklama…"
                    disabled={loadingReqDoc || poViewOnly}
                    loading={loadingReqList}
                    allowEmpty
                    emptyLabel="Talep olmadan"
                    emptyDescription="Talep seçmeden malzeme ve tedarikçiyi aşağıdan girin."
                    debounceMs={120}
                    searchHelp="Yazdıkça liste süzülür; arama yenilendiğinde özet görünüme döner."
                    aria-label="Onaylı satın alma talebi seçimi"
                    emptyContent={
                      <span>
                        Uygun onaylı talep bulunamadı veya liste henüz yüklenmedi. Talep seçmeden devam edebilir veya{' '}
                        <Link
                          href={PROCUREMENT_SIPARIS_LISTE_HREF}
                          className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                        >
                          sipariş listesinden
                        </Link>{' '}
                        kontrol edin.
                      </span>
                    }
                  />
                  {selectedReqId && !poViewOnly ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className="pr-btn pr-btn-outline pr-btn-sm" onClick={clearRequisition}>
                        Bağlantıyı kaldır
                      </button>
                      <Link
                        href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(selectedReqId)}`}
                        className="pr-btn pr-btn-ghost pr-btn-sm"
                        prefetch={false}
                      >
                        Talebi aç
                      </Link>
                    </div>
                  ) : null}
                  {loadingReqDoc ? (
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[var(--pr-ink-3)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Talep bilgileri yüklenmektedir…
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-[var(--pr-ink-3)]">
                      <span className="font-medium text-[var(--pr-ink-2)]">Talep olmadan:</span> Onaylı talep seçmeden de
                      sipariş oluşturabilirsiniz. Açılan listede onaylı talepler tarih aralığına göre yer alır; arama
                      kutusu sonuçları daraltır. Talebe bağlantılı link ile (`?pr=`) açıldıysanız siparişi kaydedip
                      pencereyi kapattıktan sonra adres temizlenir ve form yeni sipariş için sıfırlanır.
                    </p>
                  )}
                </div>

                <div className="pr-grid-2 pr-grid-gap">
                  <div>
                    <label className="pr-field-label flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                      Şube
                    </label>
                    <ProcurementSearchableSelect
                      value={branchId}
                      onChange={setBranchId}
                      options={branchPoOptions}
                      placeholder="Şube seçiniz (zorunlu)"
                      searchPlaceholder="Şube kodu veya adı…"
                      disabled={loadingRefs || poViewOnly}
                      aria-label="Muhasebe şubesi"
                    />
                  </div>
                  <div>
                    <label className="pr-field-label flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                      Depo
                    </label>
                    <ProcurementSearchableSelect
                      value={warehouseId}
                      onChange={setWarehouseId}
                      options={warehousePoOptions}
                      placeholder={branchId ? 'Depo seçiniz (zorunlu)' : 'Önce şube seçiniz'}
                      searchPlaceholder="Depo kodu veya adı…"
                      disabled={loadingRefs || !branchId || poViewOnly}
                      aria-label="Teslimat deposu"
                    />
                    <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                      {branchId
                        ? 'Yalnızca seçilen şubeye bağlı depolar listelenir.'
                        : 'Depo seçmek için önce şube seçiniz.'}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="pr-field-label flex items-center gap-1">
                    <Truck className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                    Tedarikçi cari
                  </label>
                  <ProcurementSearchableSelect
                    value={partnerId}
                    onChange={setPartnerId}
                    options={supplierSelectOptions}
                    placeholder="Tedarikçi seçiniz (zorunlu)"
                    searchPlaceholder="Kod, ünvan veya arama adı…"
                    disabled={loadingRefs || poViewOnly}
                    debounceMs={120}
                    searchHelp="Yazdıkça liste süzülür; arama yenilendiğinde özet görünüme döner."
                    aria-label="Tedarikçi"
                    emptyContent="Tedarikçi cari kaydı bulunamadı. Cari tanımlarını kontrol edin."
                  />
                </div>

                <div className="pr-grid-2 pr-grid-gap">
                  <div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="pr-field-label">Belge tarihi</label>
                        <input
                          type="date"
                          className={cn(inputClass, 'pr-inp pr-inp-elevate w-full')}
                          value={orderDate}
                          onChange={(e) => setOrderDate(e.target.value)}
                          required
                          disabled={poViewOnly}
                        />
                        <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                          Belgenin efektif tarihi (eskiden &laquo;Sipariş tarihi&raquo;).
                        </p>
                      </div>
                      <div>
                        <label className="pr-field-label">Kayıt tarihi</label>
                        <input
                          type="date"
                          className={cn(inputClass, 'pr-inp pr-inp-elevate w-full')}
                          value={recordCreatedAt}
                          readOnly
                          disabled
                          aria-readonly
                        />
                        <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                          Kaydın oluşturulduğu tarih (otomatik, değiştirilemez).
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="pr-field-label">Para birimi</label>
                    <input
                      className={cn(inputClass, 'pr-inp pr-inp-elevate w-full')}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                      maxLength={3}
                      placeholder="TRY"
                      disabled={poViewOnly}
                    />
                    {!currencyOk && currency.trim() ? (
                      <p className="mt-1 text-[11px] text-[var(--pr-amber)]">Üç harfli kod giriniz (ör. TRY).</p>
                    ) : null}
                  </div>
                </div>

                <div>
                  <label className="pr-field-label">Dış referans (isteğe bağlı)</label>
                  <input
                    className={cn(inputClass, 'pr-inp pr-inp-elevate')}
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    maxLength={128}
                    disabled={poViewOnly}
                    placeholder={
                      selectedReqId
                        ? 'Boş bırakılırsa otomatik referans atanır'
                        : 'Örn. tedarikçi teklif numarası'
                    }
                  />
                </div>
              </div>
            </div>

            <div className="pr-card mt-5">
              <div className="pr-card-hd">
                <div className="pr-card-title">
                  <span className="pr-card-num">2</span>
                  Sipariş kalemleri
                </div>
                <span className="pr-card-hint">
                  Talep satırlarında malzeme ve birim sabittir; miktar ve birim fiyat tedarikçiye göre değişebilir.
                  Talebe bağlı değilken eklediğiniz satırlar &quot;talep dışı&quot; olarak işaretlenir. Talep satırında
                  birim fiyat varsa, tüm siparişlerdeki toplam tutar talep referans tutarını aşamaz.
                </span>
              </div>
              {poViewOnly && selectedReqId ? (
                <div className="border-b border-[var(--pr-line)] bg-[var(--pr-paper)] px-4 py-3">
                  {comparisonPrLoading ? (
                    <p className="flex items-center gap-2 text-[12px] text-[var(--pr-ink-3)]">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--pr-blue)]" aria-hidden />
                      Talep belgesi yükleniyor (siparişle karşılaştırılıyor)…
                    </p>
                  ) : comparisonPrError ? (
                    <p className="text-[12px] text-rose-700" role="alert">
                      {comparisonPrError}
                    </p>
                  ) : savedPoVersusTalep?.uyumsuz ? (
                    <div
                      className="flex gap-2 rounded-lg border border-amber-200/90 bg-amber-50/90 px-3 py-2.5 text-[12px] leading-snug text-amber-950"
                      role="status"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--pr-amber)]" aria-hidden />
                      <div>
                        <p className="font-semibold text-[var(--pr-ink)]">Talebe göre farklar</p>
                        <p className="mt-1 text-[var(--pr-ink-2)]">
                          Kayıtlı sipariş, bağlı talepteki kalemlerle birebir aynı değil:
                          {savedPoVersusTalep.talepDisi ? (
                            <span className="ml-1">
                              {savedPoVersusTalep.talepDisi} talep dışı satır
                              {savedPoVersusTalep.miktarFarki ||
                              savedPoVersusTalep.fiyatFarki ||
                              savedPoVersusTalep.malzemeBirimFarki
                                ? ';'
                                : '.'}
                            </span>
                          ) : null}
                          {savedPoVersusTalep.miktarFarki ? (
                            <span className="ml-1">{savedPoVersusTalep.miktarFarki} satırda miktar farkı;</span>
                          ) : null}
                          {savedPoVersusTalep.fiyatFarki ? (
                            <span className="ml-1">{savedPoVersusTalep.fiyatFarki} satırda birim fiyat farkı;</span>
                          ) : null}
                          {savedPoVersusTalep.malzemeBirimFarki ? (
                            <span className="ml-1">
                              {savedPoVersusTalep.malzemeBirimFarki} satırda talep ile malzeme veya birim uyuşmazlığı.
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-[var(--pr-ink-2)]">
                      Sipariş satırları, yüklenen talep ile malzeme, birim, miktar ve birim fiyat açısından eşleşiyor.
                    </p>
                  )}
                </div>
              ) : null}
              <div className="pr-card-body border-t-0 p-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pr-line)] bg-[var(--pr-paper)] px-4 py-2">
                  <p className="text-[11px] font-semibold text-[var(--pr-ink-3)]">Kalemler</p>
                  {!poViewOnly ? (
                    <button type="button" className="pr-btn pr-btn-outline pr-btn-sm" onClick={addLine}>
                      <Plus className="h-3.5 w-3.5" />
                      Satır ekle
                    </button>
                  ) : null}
                </div>
                <div className="divide-y divide-[var(--pr-line)]">
                  {lines.map((line) => {
                    const prLineLocked =
                      Boolean(line.purchase_requisition_line_id) && !poViewOnly;
                    const pid = line.purchase_requisition_line_id;
                    const prLn = pid ? prLineById.get(pid) : undefined;
                    const prBaseSnap = baselineFromPrLine(prLn);
                    const qCur = parseNum(line.ordered_quantity);
                    const upCur = parseNum(line.unit_price.trim());
                    let baselineQty: number | null = null;
                    let baselinePrice: number | null = null;
                    if (poViewOnly && prBaseSnap) {
                      baselineQty = prBaseSnap.qty;
                      baselinePrice = prBaseSnap.unitPrice;
                    } else if (!poViewOnly) {
                      baselineQty = line.requisition_qty;
                      baselinePrice = line.requisition_unit_price;
                    }
                    const qtyDiffersFromReq =
                      baselineQty != null &&
                      Number.isFinite(baselineQty) &&
                      qCur != null &&
                      Number.isFinite(qCur) &&
                      Math.abs(qCur - baselineQty) > 1e-9;
                    const priceDiffersFromReq =
                      baselinePrice != null &&
                      Number.isFinite(baselinePrice) &&
                      upCur != null &&
                      Number.isFinite(upCur) &&
                      Math.abs(upCur - baselinePrice) > 1e-9;
                    const materialDiffersFromTalep =
                      poViewOnly &&
                      prLn != null &&
                      (line.material_id !== prLn.material_id ||
                        line.unit_of_measure_id !== prLn.unit_of_measure_id);
                    const rowSapmaHighlight =
                      poViewOnly &&
                      Boolean(selectedReqId) &&
                      Boolean(line.material_id && line.unit_of_measure_id) &&
                      ((!pid && !comparisonPrLoading) ||
                        qtyDiffersFromReq ||
                        priceDiffersFromReq ||
                        materialDiffersFromTalep ||
                        (pid && comparisonPr && !comparisonPrLoading && !prLn));
                    let othersQtySamePr = 0;
                    if (pid) {
                      for (const ol of lines) {
                        if (ol.key === line.key || ol.purchase_requisition_line_id !== pid || !ol.material_id)
                          continue;
                        othersQtySamePr += parseNum(ol.ordered_quantity) ?? 0;
                      }
                    }
                    const maxRemThisRow =
                      line.requisition_qty != null && line.already_ordered != null
                        ? Math.max(0, line.requisition_qty - line.already_ordered - othersQtySamePr)
                        : null;
                    const maxRefAmt =
                      line.requisition_qty != null &&
                      line.requisition_unit_price != null &&
                      Number.isFinite(line.requisition_unit_price)
                        ? line.requisition_qty * line.requisition_unit_price
                        : null;
                    let othersAmtSamePr = 0;
                    if (pid) {
                      for (const ol of lines) {
                        if (ol.key === line.key || ol.purchase_requisition_line_id !== pid || !ol.material_id)
                          continue;
                        const q = parseNum(ol.ordered_quantity) ?? 0;
                        const up = parseNum(ol.unit_price.trim()) ?? 0;
                        othersAmtSamePr += q * up;
                      }
                    }
                    const thisLineAmt = lineTotal(line.ordered_quantity, line.unit_price);
                    const alreadyAmt = line.already_ordered_amount ?? 0;
                    const overRefAmount =
                      maxRefAmt != null &&
                      line.requisition_unit_price != null &&
                      line.already_ordered_amount != null &&
                      alreadyAmt + othersAmtSamePr + thisLineAmt > maxRefAmt + 1e-6;
                    return (
                      <div
                        key={line.key}
                        className={cn(
                          'pr-line-card overflow-hidden',
                          rowSapmaHighlight &&
                            'rounded-lg bg-amber-50/65 ring-1 ring-amber-300/65 dark:bg-amber-950/25 dark:ring-amber-600/35',
                        )}
                      >
                        <div className="pr-line-card-hd flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold text-[var(--pr-ink-2)]">
                            <ShoppingCart className="h-3.5 w-3.5 text-[var(--pr-blue)] shrink-0" />
                            {line.purchase_requisition_line_id ? (
                              poViewOnly && selectedReqId ? (
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-[var(--pr-ink-2)]">
                                  {comparisonPrLoading || !comparisonPr ? (
                                    <span className="font-normal text-[var(--pr-ink-3)]">
                                      Talep ile karşılaştırılıyor…
                                    </span>
                                  ) : !prLn || !prBaseSnap ? (
                                    <span className="font-normal text-[var(--pr-ink-3)]">
                                      Talep satırı eşlemesi bulunamadı
                                    </span>
                                  ) : (
                                    <>
                                      <span className="tabular-nums font-normal text-[var(--pr-ink-3)]">
                                        Talep satırı {prLn.line_no}: talepte{' '}
                                        {baselineQty != null ? baselineQty.toLocaleString('tr-TR', { maximumFractionDigits: 4 }) : '—'}{' '}
                                        miktar
                                        {baselinePrice != null ? (
                                          <>
                                            {' '}
                                            ·{' '}
                                            {baselinePrice.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}{' '}
                                            {displayCurrency} / birim
                                          </>
                                        ) : (
                                          <span className="text-[var(--pr-ink-3)]"> · talepte birim fiyat yok</span>
                                        )}
                                      </span>
                                      {qtyDiffersFromReq ? (
                                        <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                          Siparişte miktar farklı
                                        </span>
                                      ) : null}
                                      {priceDiffersFromReq ? (
                                        <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                          Siparişte birim fiyat farklı
                                        </span>
                                      ) : null}
                                      {materialDiffersFromTalep ? (
                                        <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                          Malzeme veya birim talepten farklı
                                        </span>
                                      ) : null}
                                    </>
                                  )}
                                </span>
                              ) : (
                                <span className="text-[11px] tabular-nums text-[var(--pr-ink-3)]">
                                  Talep satırı · bu satır için max miktar:{' '}
                                  {maxRemThisRow != null ? maxRemThisRow.toLocaleString('tr-TR') : '—'}
                                  {maxRefAmt != null ? (
                                    <>
                                      {' '}
                                      · ref. tutar tavanı: {maxRefAmt.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}{' '}
                                      {displayCurrency}
                                      {line.already_ordered_amount != null ? (
                                        <>
                                          {' '}
                                          (önceki sip.:{' '}
                                          {line.already_ordered_amount.toLocaleString('tr-TR', {
                                            maximumFractionDigits: 2,
                                          })}
                                          )
                                        </>
                                      ) : null}
                                    </>
                                  ) : (
                                    <span className="font-normal text-[var(--pr-ink-3)]">
                                      {' '}
                                      · talep birim fiyatı yok — yalnızca miktar tavanı
                                    </span>
                                  )}
                                  {priceDiffersFromReq ? (
                                    <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                      Talep fiyatından farklı
                                    </span>
                                  ) : null}
                                </span>
                              )
                            ) : poViewOnly ? (
                              <span className="rounded bg-[var(--pr-amber)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--pr-amber)]">
                                Talep dışı ek satır
                              </span>
                            ) : selectedReqId ? (
                              <span className="rounded bg-[var(--pr-amber)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--pr-amber)]">
                                Talep dışı satır
                              </span>
                            ) : (
                              <span className="text-[var(--pr-ink-3)]">Serbest satır</span>
                            )}
                          </div>
                          {!poViewOnly ? (
                            <button
                              type="button"
                              className="pr-btn pr-btn-ghost pr-btn-sm text-[var(--pr-red)]"
                              onClick={() => removeLine(line.key)}
                              title="Satırı sil"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                        {line.purchase_requisition_line_id && !poViewOnly ? (
                          <p className="border-b border-[var(--pr-line)] px-4 pb-2.5 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Malzeme ve birim taleple sabittir. Sipariş miktarı ve birim fiyatı tedarik anlaşmasına göre
                            değiştirilebilir; talep değerlerinden farklı olsa da kayda izin verilir.
                          </p>
                        ) : null}
                        {(qtyDiffersFromReq ||
                          priceDiffersFromReq ||
                          materialDiffersFromTalep ||
                          overRefAmount) ? (
                          <p className="border-b border-[var(--pr-line)] px-4 py-2 text-[11px] font-medium text-[var(--pr-amber)]">
                            Dikkat: Bu satır talep ile tam örtüşmüyor.
                            {qtyDiffersFromReq && baselineQty != null ? (
                              <>
                                {' '}
                                Talepte {baselineQty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })} miktar vardı;
                                siparişte farklı miktar yazılmış.
                              </>
                            ) : null}
                            {priceDiffersFromReq ? (
                              <>
                                {' '}
                                Talepte birim fiyat{' '}
                                {baselinePrice != null
                                  ? `${baselinePrice.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${displayCurrency}`
                                  : 'tanımlı değildi'}
                                ; siparişte birim fiyat talepten (veya onay sürecinden) farklı.
                              </>
                            ) : null}
                            {materialDiffersFromTalep && prLn ? (
                              <>
                                {' '}
                                Siparişte seçilen malzeme veya birim talep satırı {prLn.line_no} ile uyumsuz.
                              </>
                            ) : null}
                            {qtyDiffersFromReq ||
                            priceDiffersFromReq ||
                            materialDiffersFromTalep ? null : overRefAmount ? (
                              <>
                                {' '}
                                Sipariş satır tutarı talep önceki siparişlerle birlikte referans tavanını aşıyor.
                              </>
                            ) : null}{' '}
                            Bilgilendirme amaçlıdır.
                          </p>
                        ) : null}
                        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
                          <div className="sm:col-span-2">
                            <label className="pr-field-label">Malzeme</label>
                            <ProcurementSearchableSelect
                              value={line.material_id}
                              onChange={(v) => updateLine(line.key, { material_id: v })}
                              options={materialPoOptions}
                              placeholder="Malzeme seçiniz"
                              searchPlaceholder="Malzeme no, ad veya tür…"
                              disabled={poViewOnly || prLineLocked || loadingRefs}
                              allowEmpty
                              emptyLabel="Malzeme seçilmedi"
                              debounceMs={120}
                              searchHelp="Numara, ad veya tür; büyük/küçük harf duyarsız."
                              aria-label="Sipariş satırı malzeme"
                            />
                          </div>
                          <div>
                            <label className="pr-field-label">Birim</label>
                            <select
                              className={cn(selectClass, 'pr-sel')}
                              value={line.unit_of_measure_id}
                              onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                              disabled={poViewOnly || prLineLocked}
                            >
                              <option value="">—</option>
                              {units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.code}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="pr-field-label">
                              Sipariş miktarı
                              {line.material_id && line.unit_of_measure_id ? (
                                <span className="font-semibold text-[var(--pr-ink-2)]"> · zorunlu</span>
                              ) : null}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={cn(inputClass, 'pr-inp tabular-nums')}
                              value={line.ordered_quantity}
                              onChange={(e) =>
                                updateLine(line.key, { ordered_quantity: sanitizeTrDecimalInput(e.target.value) })
                              }
                              onFocus={(e) => selectAllIfNumericZero(e, line.ordered_quantity)}
                              onKeyDown={(e) =>
                                onLoneZeroDigitKeyDown(
                                  e,
                                  line.ordered_quantity,
                                  sanitizeTrDecimalInput,
                                  (next) => updateLine(line.key, { ordered_quantity: next }),
                                )
                              }
                              onBlur={() =>
                                updateLine(line.key, {
                                  ordered_quantity: formatDecimal(line.ordered_quantity, 4),
                                })
                              }
                              aria-required={Boolean(line.material_id && line.unit_of_measure_id)}
                              disabled={poViewOnly}
                            />
                          </div>
                          <div>
                            <label className="pr-field-label">
                              Birim fiyat
                              {line.material_id && line.unit_of_measure_id ? (
                                <span className="font-semibold text-[var(--pr-ink-2)]"> · zorunlu</span>
                              ) : null}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={cn(inputClass, 'pr-inp tabular-nums')}
                              value={line.unit_price}
                              onChange={(e) =>
                                updateLine(line.key, { unit_price: sanitizeTrDecimalInput(e.target.value) })
                              }
                              onFocus={(e) => selectAllIfNumericZero(e, line.unit_price)}
                              onKeyDown={(e) =>
                                onLoneZeroDigitKeyDown(
                                  e,
                                  line.unit_price,
                                  sanitizeTrDecimalInput,
                                  (next) => updateLine(line.key, { unit_price: next }),
                                )
                              }
                              onBlur={() =>
                                updateLine(line.key, { unit_price: formatCurrencyLikeInputTr(line.unit_price) })
                              }
                              placeholder={line.material_id && line.unit_of_measure_id ? '' : undefined}
                              aria-required={Boolean(line.material_id && line.unit_of_measure_id)}
                              disabled={poViewOnly}
                            />
                          </div>
                          <div className="flex flex-col justify-end text-[11px] text-[var(--pr-ink-3)]">
                            {line.material_id ? (
                              <span>
                                Satır tutarı:{' '}
                                <span className="font-semibold tabular-nums text-[var(--pr-ink)]">
                                  {formatMoneyDisplayTr(lineTotal(line.ordered_quantity, line.unit_price))}{' '}
                                  {displayCurrency}
                                </span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pr-sticky-footer">
              <div>
                <div className="text-[12.5px] text-[var(--pr-ink-3)]">Tahmini tutar (KDV hariç)</div>
                <div className="pr-footer-total-amt pr-mono">
                  {displayCurrency === 'TRY'
                    ? `₺${formatMoneyDisplayTr(estimatedTotal)}`
                    : `${formatMoneyDisplayTr(estimatedTotal)} ${displayCurrency}`}
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                  {linesForSubmit.length} geçerli kalem, {lines.length} satır —{' '}
                  {poViewOnly
                    ? 'salt okunur'
                    : documentNo.trim()
                      ? 'sistemde kayıtlı (belge atandı)'
                      : 'yeni kayıt'}
                </p>
              </div>
              <div className="pr-footer-actions">
                <Link href={PROCUREMENT_TALEP_LISTE_HREF} className="pr-btn pr-btn-ghost pr-btn-sm">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Talep listesine dön
                </Link>
                {poViewOnly ? (
                  <Link
                    href={PROCUREMENT_SIPARIS_YENI_HREF}
                    className="pr-btn pr-btn-primary pr-btn-sm shadow-md shadow-[var(--pr-blue)]/20"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    Yeni satın alma siparişi
                  </Link>
                ) : (
                  <button
                    type="submit"
                    className="pr-btn pr-btn-send pr-btn-sm shadow-md shadow-[var(--pr-purple)]/25"
                    disabled={
                      submitting ||
                      loadingReqDoc ||
                      !validationChecks.hasBranch ||
                      !validationChecks.hasWarehouse ||
                      !validationChecks.hasSupplier ||
                      !validationChecks.currencyOk ||
                      !validationChecks.hasOrderDate ||
                      !validationChecks.hasLines ||
                      !validationChecks.qtyOk ||
                      !validationChecks.priceOk
                    }
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" strokeWidth={2} />
                    )}
                    Siparişi kaydet
                  </button>
                )}
              </div>
            </div>
          </div>

          <aside className="pr-side-panel" aria-label="Özet ve kontroller">
            <ProcurementBelgeFiscalBlock belgeValue={documentNo} isUnassigned={!documentNo.trim()} />
            <div className="pr-mini-card">
              <div className="pr-mini-card-title">
                <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                Sipariş özeti
              </div>
              <div className="pr-summary-total-val pr-mono">
                {displayCurrency === 'TRY'
                  ? `₺${formatMoneyDisplayTr(estimatedTotal)}`
                  : `${formatMoneyDisplayTr(estimatedTotal)} ${displayCurrency}`}
              </div>
              <div className="pr-summary-label">
                Tahmini tutar (KDV hariç; birim fiyat ve miktar üzerinden)
              </div>
              <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[12px]">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">Şube</span>
                  <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                    {branchId ? branchById.get(branchId)?.code ?? '—' : '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">Depo</span>
                  <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                    {warehouseId ? warehouses.find((w) => w.id === warehouseId)?.code ?? '—' : '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">Tedarikçi</span>
                  <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                    {partnerId ? suppliers.find((p) => p.id === partnerId)?.code ?? '—' : '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]" title="Bir önceki adım: talep (SAT)">
                    Talep
                  </span>
                  <span className="max-w-[55%] truncate text-right text-xs font-semibold tabular-nums text-[var(--pr-ink-2)]">
                    {selectedTalepDocLabel}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">Geçerli kalem sayısı</span>
                  <span className="font-semibold">{linesForSubmit.length}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                  <span className="font-semibold text-[var(--pr-ink-3)]">
                    {documentNo.trim() ? 'Sistemde' : 'Yeni'}
                  </span>
                </div>
              </div>
            </div>
            <div className="pr-mini-card">
              <div className="pr-mini-card-title">Kontrol listesi</div>
              <div className="mt-2 space-y-2">
                {[
                  { ok: validationChecks.hasBranch, label: 'Şube belirlendi' },
                  { ok: validationChecks.hasWarehouse, label: 'Depo belirlendi' },
                  { ok: validationChecks.hasSupplier, label: 'Tedarikçi belirlendi' },
                  { ok: validationChecks.hasOrderDate, label: 'Sipariş tarihi uygun' },
                  { ok: validationChecks.currencyOk, label: 'Para birimi uygun' },
                  { ok: validationChecks.hasLines, label: 'En az bir kalem var' },
                  { ok: validationChecks.qtyOk, label: 'Her kalemde miktar zorunlu (>0)' },
                  { ok: validationChecks.priceOk, label: 'Her kalemde birim fiyat zorunlu' },
                ].map((row) => (
                  <div key={row.label} className="pr-check-item">
                    <div className={cn('pr-check-icon', row.ok ? 'pr-ci-ok' : 'pr-ci-no')}>
                      {row.ok ? '✓' : '!'}
                    </div>
                    <span className={row.ok ? 'text-[var(--pr-ink)]' : 'text-[var(--pr-ink-3)]'}>{row.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </form>
      )}

      <ProcurementErrorDialog
        open={Boolean(formError)}
        message={formError}
        onClose={() => setFormError('')}
      />
      <ProcurementConfirmDialog
        open={talepMismatchDialogOpen}
        onCancel={() => setTalepMismatchDialogOpen(false)}
        onConfirm={() => {
          skipTalepMismatchGuardRef.current = true;
          setTalepMismatchDialogOpen(false);
          formRef.current?.requestSubmit();
        }}
        tone="warning"
        badge="Talep ile uyumsuzluk"
        title="Miktar veya birim fiyat talepten farklı"
        cancelLabel="Vazgeç"
        confirmLabel="Siparişi kaydet"
        message={
          'Bu siparişte talep satırından gelen en az bir kalem için miktar veya birim fiyat talepteki değerlerden farklıdır.\n\n' +
          'Talepte verilen miktar ve birim fiyat ile uyumsuz sipariş kaydı oluşturulacaktır.\n\n' +
          'Devam etmek istiyor musunuz?'
        }
      />
      <ProcurementDocumentSuccessDialog
        open={!!orderDocSuccess}
        onClose={onOrderCreatedDialogClose}
        title="Belge oluşturuldu"
        badge="Satın alma siparişi"
        message="Satın alma siparişi kaydınız oluşturuldu. Belge numarası sağdaki özetle uyumludur; listelerden bu numara ile arayabilirsiniz."
        documentNo={orderDocSuccess?.documentNo ?? '—'}
        documentNoLabel="Sipariş belge no (SAS)"
      />
    </div>
  );
}
