'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  FileText,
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
} from '@/features/procurement/services/procurementApi';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { inputClass, lineTotal, parseNum, selectClass, todayIsoDate } from '@/features/procurement/purchaseRequisitionFormUtils';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { cn } from '@/utils/cn';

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
};

function emptyLine(): OrderLineDraft {
  return {
    key: crypto.randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    ordered_quantity: '1',
    unit_price: '',
    purchase_requisition_line_id: null,
    requisition_qty: null,
    already_ordered: null,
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

/** Yalnızca sipariş oluşturma formu; liste ayrı ekranda (`PurchaseOrderListView`). */
export function PurchaseOrderCreateScreen() {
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
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [lines, setLines] = useState<OrderLineDraft[]>([emptyLine()]);

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const prFromUrlApplied = useRef(false);
  const poFromUrlAppliedRef = useRef(false);
  const [viewingSavedPoId, setViewingSavedPoId] = useState<string | null>(null);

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
        eligible_for_po: true,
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
      reqsForSelect.map((r) => ({
        value: r.id,
        prefix: `Talep ${shortSatLabel(r.id)}`,
        title: `Talep tarihi: ${r.request_date}`,
        subtitle: r.notes?.trim() || undefined,
      })),
    [reqsForSelect],
  );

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

  useEffect(() => {
    if (viewingSavedPoId) return;
    if (!warehouseId) return;
    if (!warehousesForBranch.some((w) => w.id === warehouseId)) setWarehouseId('');
  }, [warehousesForBranch, warehouseId, viewingSavedPoId]);

  useEffect(() => {
    poFromUrlAppliedRef.current = false;
  }, [urlPoHeaderId]);

  useEffect(() => {
    if (!urlPoHeaderId || loadingRefs) return;
    if (poFromUrlAppliedRef.current) return;
    let cancelled = false;
    void (async () => {
      setFormError('');
      setSuccess('');
      try {
        const po = await getPurchaseOrder(urlPoHeaderId);
        if (cancelled) return;
        setViewingSavedPoId(urlPoHeaderId);
        setPartnerId(po.partner_id ?? '');
        setBranchId(po.branch_id ?? '');
        setWarehouseId(po.warehouse_id ?? '');
        setOrderDate((po.order_date || '').slice(0, 10) || todayIsoDate());
        setCurrency((po.currency_code || 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY');
        setDocumentNo(po.document_no ?? '');
        setReferenceNo(po.reference_no ?? '');
        setSelectedReqId(po.purchase_requisition_id ?? '');
        const mapped: OrderLineDraft[] = (po.lines ?? []).map((ln) => ({
          key: crypto.randomUUID(),
          material_id: ln.material_id,
          unit_of_measure_id: ln.unit_of_measure_id,
          ordered_quantity: String(Number(ln.ordered_quantity)),
          unit_price: ln.unit_price != null && String(ln.unit_price).trim() !== '' ? String(ln.unit_price) : '',
          purchase_requisition_line_id: ln.purchase_requisition_line_id,
          requisition_qty: null,
          already_ordered: null,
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
    setCurrency('TRY');
    setDocumentNo('');
    setReferenceNo('');
    setLines([emptyLine()]);
    setFormError('');
    setSuccess('');
  }, [urlPoHeaderId, viewingSavedPoId]);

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
          if (h.has_open_po_capacity === false) {
            setFormError(
              'Bu onaylı talep tamamen siparişlenmiş; siparişe kalan miktar yok (mükerrer sipariş engellendi).',
            );
            return;
          }
          setSelectedReqId(urlPrId);
        } catch {
          setFormError('Talep yüklenemedi veya siparişe uygun değil.');
        }
      })();
    }
  }, [urlPrId, urlPoHeaderId, approvedReqs, loadingReqList]);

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
        const nextLines: OrderLineDraft[] = (h.lines ?? [])
          .map((ln) => {
            const reqQ = Number(ln.quantity);
            const already = orderedMap.get(ln.id) ?? 0;
            const remaining = Math.max(0, reqQ - already);
            return {
              key: crypto.randomUUID(),
              material_id: ln.material_id,
              unit_of_measure_id: ln.unit_of_measure_id,
              ordered_quantity: String(remaining),
              unit_price: ln.unit_price != null ? String(ln.unit_price) : '',
              purchase_requisition_line_id: ln.id,
              requisition_qty: reqQ,
              already_ordered: already,
            };
          })
          .filter((row) => (parseNum(row.ordered_quantity) ?? 0) > 0);
        if (!nextLines.length) {
          setFormError(
            'Bu talebin siparişe konu kalan miktarı yok (kalemler tamamen siparişlenmiş). Mükerrer sipariş oluşturulamaz.',
          );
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
    let prQtyOk = true;
    for (const l of linesForSubmit) {
      const q = parseNum(l.ordered_quantity);
      if (q == null || q <= 0) qtyOk = false;
      const upRaw = l.unit_price.trim();
      const up = upRaw === '' ? null : parseNum(upRaw);
      if (upRaw === '' || up == null || !Number.isFinite(up) || up < 0) priceOk = false;
      if (l.purchase_requisition_line_id && l.requisition_qty != null && l.already_ordered != null) {
        const max = l.requisition_qty - l.already_ordered;
        if (q != null && q > max + 1e-9) prQtyOk = false;
      }
    }
    return {
      hasBranch,
      hasWarehouse,
      hasSupplier,
      hasLines,
      hasOrderDate,
      qtyOk,
      priceOk,
      prQtyOk,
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
      !validationChecks.priceOk ||
      !validationChecks.prQtyOk
    )
      return 2;
    return 3;
  }, [validationChecks]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (viewingSavedPoId) return;
    setFormError('');
    setSuccess('');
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
      setFormError('Sipariş tarihi YYYY-AA-GG biçiminde olmalıdır.');
      return;
    }
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      setFormError('Para birimi üç harfli ISO kod olmalıdır (ör. TRY).');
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
    for (const l of linesForSubmit) {
      if (l.purchase_requisition_line_id && l.requisition_qty != null && l.already_ordered != null) {
        const q = parseNum(l.ordered_quantity) ?? 0;
        const max = l.requisition_qty - l.already_ordered;
        if (q > max + 1e-9) {
          setFormError(
            `Talep satırı için kalan miktar ${max.toLocaleString('tr-TR')} aşılamaz (talep: ${l.requisition_qty.toLocaleString('tr-TR')}, mevcut siparişler: ${l.already_ordered.toLocaleString('tr-TR')}).`,
          );
          return;
        }
      }
    }
    const orderLines = payloadLines.map((pl) => ({
      material_id: pl.material_id,
      unit_of_measure_id: pl.unit_of_measure_id,
      ordered_quantity: pl.ordered_quantity,
      unit_price: pl.unit_price!,
      purchase_requisition_line_id: pl.purchase_requisition_line_id,
    }));
    setSubmitting(true);
    try {
      await createPurchaseOrder({
        partner_id: partnerId,
        order_date: orderDate,
        currency_code: cur,
        document_no: documentNo.trim() || null,
        reference_no: referenceNo.trim() || null,
        purchase_requisition_id: selectedReqId || null,
        branch_id: branchId.trim(),
        warehouse_id: warehouseId.trim(),
        lines: orderLines,
      });
      setSuccess('Satın alma siparişi oluşturuldu.');
      if (selectedReqId) {
        void (async () => {
          try {
            const poRows = await listPurchaseOrders({ purchase_requisition_id: selectedReqId, limit: 200 });
            const orderedMap = sumOrderedByPrLine(poRows);
            setLines((prev) =>
              prev.map((l) => {
                if (!l.purchase_requisition_line_id) return l;
                const already = orderedMap.get(l.purchase_requisition_line_id) ?? l.already_ordered ?? 0;
                return { ...l, already_ordered: already };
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
    }
  };

  const displayCurrency = (currency.trim().toUpperCase() || 'TRY').slice(0, 3);
  const poViewOnly = Boolean(viewingSavedPoId);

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
              desc: 'Talep (isteğe bağlı), şube, depo, tedarikçi ve belge',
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

      {(formError || success) && (
        <div
          className={cn(
            'mb-4 rounded-xl border px-3 py-2.5 text-sm',
            formError
              ? 'border-rose-200 bg-rose-50/90 text-rose-800'
              : 'border-emerald-200 bg-emerald-50/90 text-emerald-900',
          )}
          role="alert"
        >
          {formError || success}
        </div>
      )}

      {loadingRefs ? (
        <div className="flex items-center gap-2 py-12 text-sm text-[var(--pr-ink-3)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
          Tanımlar yüklenmektedir…
        </div>
      ) : (
        <form onSubmit={onSubmit} className="pr-form-layout">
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
                    listMaxHeight="min(24rem, 52vh)"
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
                      sipariş oluşturabilirsiniz. Listede yalnızca siparişe{' '}
                      <span className="font-medium text-[var(--pr-ink-2)]">açık miktarı kalan</span> onaylı talepler
                      gösterilir; arama kutusu sonuçları daraltır.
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
                    listMaxHeight="min(24rem, 52vh)"
                    aria-label="Tedarikçi"
                    emptyContent="Tedarikçi cari kaydı bulunamadı. Cari tanımlarını kontrol edin."
                  />
                </div>

                <div className="max-w-md">
                  <label className="pr-field-label">Sipariş tarihi</label>
                  <input
                    type="date"
                    className={cn(inputClass, 'pr-inp w-full')}
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    required
                    disabled={poViewOnly}
                  />
                </div>

                <div className="pr-grid-2 pr-grid-gap">
                  <div>
                    <label className="pr-field-label">Para birimi</label>
                    <input
                      className={cn(inputClass, 'pr-inp')}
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
                  <div>
                    <label className="pr-field-label flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5 text-[var(--pr-blue)]" />
                      Belge numarası (isteğe bağlı)
                    </label>
                    <input
                      className={cn(inputClass, 'pr-inp')}
                      value={documentNo}
                      onChange={(e) => setDocumentNo(e.target.value)}
                      maxLength={64}
                      disabled={poViewOnly}
                    />
                  </div>
                </div>

                <div>
                  <label className="pr-field-label">Dış referans (isteğe bağlı)</label>
                  <input
                    className={cn(inputClass, 'pr-inp')}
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
                <span className="pr-card-hint">Talep satırlarında malzeme ve birim değiştirilemez</span>
              </div>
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
                    const locked = Boolean(line.purchase_requisition_line_id) || poViewOnly;
                    const maxRem =
                      line.requisition_qty != null && line.already_ordered != null
                        ? Math.max(0, line.requisition_qty - line.already_ordered)
                        : null;
                    return (
                      <div key={line.key} className="pr-line-card overflow-hidden">
                        <div className="pr-line-card-hd flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--pr-ink-2)]">
                            <ShoppingCart className="h-3.5 w-3.5 text-[var(--pr-blue)]" />
                            {line.purchase_requisition_line_id ? (
                              <span className="text-[11px] tabular-nums text-[var(--pr-ink-3)]">
                                Talep satırı · max kalan:{' '}
                                {maxRem != null ? maxRem.toLocaleString('tr-TR') : '—'}
                              </span>
                            ) : poViewOnly ? (
                              <span className="text-[var(--pr-ink-3)]">Kayıtlı sipariş satırı</span>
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
                        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
                          <div className="sm:col-span-2">
                            <label className="pr-field-label">Malzeme</label>
                            <ProcurementSearchableSelect
                              value={line.material_id}
                              onChange={(v) => updateLine(line.key, { material_id: v })}
                              options={materialPoOptions}
                              placeholder="Malzeme seçiniz"
                              searchPlaceholder="Malzeme no, ad veya tür…"
                              disabled={locked || loadingRefs}
                              allowEmpty
                              emptyLabel="Malzeme seçilmedi"
                              debounceMs={120}
                              searchHelp="Numara, ad veya tür; büyük/küçük harf duyarsız."
                              listMaxHeight="min(22rem, 50vh)"
                              aria-label="Sipariş satırı malzeme"
                            />
                          </div>
                          <div>
                            <label className="pr-field-label">Birim</label>
                            <select
                              className={cn(selectClass, 'pr-sel')}
                              value={line.unit_of_measure_id}
                              onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                              disabled={locked}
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
                            <label className="pr-field-label">Sipariş miktarı</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={cn(inputClass, 'pr-inp tabular-nums')}
                              value={line.ordered_quantity}
                              onChange={(e) => updateLine(line.key, { ordered_quantity: e.target.value })}
                              disabled={locked}
                            />
                          </div>
                          <div>
                            <label className="pr-field-label">Birim fiyat</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={cn(inputClass, 'pr-inp tabular-nums')}
                              value={line.unit_price}
                              onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                              placeholder="Opsiyonel"
                              disabled={locked}
                            />
                          </div>
                          <div className="flex flex-col justify-end text-[11px] text-[var(--pr-ink-3)]">
                            {line.material_id ? (
                              <span>
                                Satır tutarı:{' '}
                                <span className="font-semibold tabular-nums text-[var(--pr-ink)]">
                                  {lineTotal(line.ordered_quantity, line.unit_price).toLocaleString('tr-TR', {
                                    maximumFractionDigits: 2,
                                  })}{' '}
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
                    ? `₺${estimatedTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : `${estimatedTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${displayCurrency}`}
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                  {linesForSubmit.length} geçerli kalem, {lines.length} satır —{' '}
                  {poViewOnly ? 'salt okunur' : success ? 'kayıt oluşturuldu' : 'yeni kayıt'}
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
                    Yeni sipariş oluştur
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
                      !validationChecks.priceOk ||
                      !validationChecks.prQtyOk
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
            <div className="pr-mini-card">
              <div className="pr-mini-card-title">
                <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                Sipariş özeti
              </div>
              <div className="pr-summary-total-val pr-mono">
                {displayCurrency === 'TRY'
                  ? `₺${estimatedTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : `${estimatedTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${displayCurrency}`}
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
                  <span className="text-[var(--pr-ink-3)]">Bağlı talep</span>
                  <span className="max-w-[55%] truncate text-right text-xs font-semibold tabular-nums text-[var(--pr-ink-2)]">
                    {selectedReqId ? `Talep ${shortSatLabel(selectedReqId)}` : '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">Geçerli kalem sayısı</span>
                  <span className="font-semibold">{linesForSubmit.length}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                  <span className="font-semibold text-[var(--pr-ink-3)]">
                    {success ? 'Kayıt oluşturuldu' : 'Yeni'}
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
                  { ok: validationChecks.qtyOk, label: 'Miktarlar sıfırdan büyük' },
                  { ok: validationChecks.priceOk, label: 'Birim fiyatlar girildi' },
                  { ok: validationChecks.prQtyOk, label: 'Talep kalan miktarı aşılmıyor' },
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
    </div>
  );
}
