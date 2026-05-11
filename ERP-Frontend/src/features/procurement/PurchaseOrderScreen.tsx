'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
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
  Wallet,
} from 'lucide-react';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import { getPartnerVoucherBalanceSummary, getSuppliers } from '@/features/partners/services/partnerApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import {
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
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
import {
  ProcurementMultiBelgePickModalShell,
  ProcurementMultiBelgePickTrigger,
  ProcurementMultiPickToggleRow,
} from '@/features/procurement/ProcurementMultiBelgePickField';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import {
  formatCurrencyLikeInputTr,
  formatDecimal,
  formatMoneyDisplayTr,
  inputClass,
  isProcurementMaterialSelectable,
  lineTotal,
  materialMatchesProcurementBranchOnly,
  materialMatchesProcurementLocation,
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
  const pathname = usePathname();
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
  const [satPickerOpen, setSatPickerOpen] = useState(false);
  const [satDraftIds, setSatDraftIds] = useState<string[]>([]);
  const [satPickerQuery, setSatPickerQuery] = useState('');
  /** Çoklu SAT uygulaması sonrası rozet gösterimi (tek talep dropdown’da []). */
  const [bundledSatIds, setBundledSatIds] = useState<string[]>([]);
  const [loadingReqDoc, setLoadingReqDoc] = useState(false);

  const [partnerId, setPartnerId] = useState('');
  /** Seçili tedarikçi: onaylı fişlerden borç / alacak / bakiye (TRY). */
  const [supplierVoucherBal, setSupplierVoucherBal] = useState<{
    borc: string;
    alacak: string;
    bakiye: string;
  } | null>(null);
  const [supplierBalLoading, setSupplierBalLoading] = useState(false);
  const [supplierBalError, setSupplierBalError] = useState(false);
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

  const poBranchMaterialFilterActive = Boolean(branchId.trim());
  const poLocationMaterialFilterActive = Boolean(branchId.trim() && warehouseId.trim());

  const purchaseOrderMaterialModalSubtitle = useMemo(() => {
    const base =
      'Sipariş satırına eklenecek malzemeyi numara, ad veya tür ile arayın. Satın alma talebi ile aynı süzüm uygulanır.';
    if (!poBranchMaterialFilterActive) {
      return `${base} Şube seçildiğinde liste önce şubeye göre daralır; teslimat deposu seçilince karttaki varsayılan depo tanımına göre de süzülür.`;
    }
    if (!poLocationMaterialFilterActive) {
      return `${base} Liste şu an seçili şubedeki tanıma göre süzülüyor; depo seçildiğinde varsayılan depo kuralı da devreye girer (malzeme kartı).`;
    }
    return `${base} Liste: seçili teslimat şubesi ve deposuyla uyumlu kalemler; kartta varsayılan depo varsa satın alma talebinde olduğu gibi eşlenir.`;
  }, [poBranchMaterialFilterActive, poLocationMaterialFilterActive]);

  /**
   * Her satırda yalnızca şube/depoya göre süzülmüş katalog + o satırın mevcut `material_id`'si (talep satırında
   * zorunlu kalem dahil). Tüm satırların mallarını tek listeye gömmek seçici modalı şişiriyordu.
   */
  const materialPoOptionsByLineKey = useMemo(() => {
    const selectable = materials.filter(isProcurementMaterialSelectable);
    const scoped =
      branchId.trim() && warehouseId.trim()
        ? selectable.filter((m) => materialMatchesProcurementLocation(m, branchId, warehouseId))
        : branchId.trim()
          ? selectable.filter((m) => materialMatchesProcurementBranchOnly(m, branchId))
          : selectable;
    const baseOpts: ProcurementSelectOption[] = scoped.map((m) => ({
      value: m.id,
      prefix: m.material_number,
      title: m.name,
      subtitle: materialTypeLabel(m.material_type ?? ''),
    }));

    const pushLineMaterialInto = (
      opts: ProcurementSelectOption[],
      seen: Set<string>,
      line: OrderLineDraft,
    ) => {
      const mid = line.material_id?.trim();
      if (!mid || seen.has(mid)) return;
      const m = materials.find((x) => x.id === mid);
      if (m && isProcurementMaterialSelectable(m)) {
        seen.add(mid);
        opts.push({
          value: m.id,
          prefix: m.material_number,
          title: m.name,
          subtitle: materialTypeLabel(m.material_type ?? ''),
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
      const opts = [...baseOpts];
      const seen = new Set(opts.map((o) => o.value));
      pushLineMaterialInto(opts, seen, line);
      byKey.set(line.key, opts);
    }
    return byKey;
  }, [materials, lines, branchId, warehouseId]);

  const unitPoSelectOptions = useMemo<ProcurementSelectOption[]>(() => {
    const base = units.map((u) => ({
      value: u.id,
      title: u.code,
      subtitle: u.name?.trim() || undefined,
    }));
    const seen = new Set(base.map((b) => b.value));
    const extras: ProcurementSelectOption[] = [];
    for (const l of lines) {
      const uid = l.unit_of_measure_id?.trim();
      if (!uid || seen.has(uid)) continue;
      const u = units.find((x) => x.id === uid);
      if (u) {
        extras.push({ value: u.id, title: u.code, subtitle: u.name?.trim() || undefined });
        seen.add(uid);
      } else {
        const short = uid.replace(/-/g, '').slice(0, 8).toUpperCase();
        extras.push({
          value: uid,
          title: short,
          subtitle: 'Tanım listesinde yok; satırdaki birim',
        });
        seen.add(uid);
      }
    }
    return extras.length ? [...extras, ...base] : base;
  }, [units, lines]);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [s, m, u, br, wh] = await Promise.all([
        getSuppliers(),
        listMaterials({ limit: 10000 }),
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

  const satIdsForBanner = useMemo(
    () => (bundledSatIds.length ? bundledSatIds : selectedReqId ? [selectedReqId] : []),
    [bundledSatIds, selectedReqId],
  );

  const satBannerChips = useMemo(() => {
    return satIdsForBanner.map((id) => {
      const r = reqsForSelect.find((x) => x.id === id);
      const label = r?.document_no?.trim() || `SAT-${shortSatLabel(id)}`;
      const sup = r?.partner_id ? suppliers.find((p) => p.id === r.partner_id)?.code : '';
      const secondary = r
        ? `${r.request_date ?? '—'} · ${r.lines?.length ?? 0} kalem${sup ? ` · ${sup}` : ''}`
        : 'Belge özeti yüklenemedi';
      return { id, primary: label, secondary };
    });
  }, [satIdsForBanner, reqsForSelect, suppliers]);

  const selectedTalepDocLabel = useMemo(() => {
    const ids = bundledSatIds.length ? bundledSatIds : selectedReqId ? [selectedReqId] : [];
    if (ids.length === 0) return '—';
    if (ids.length > 1) return `${ids.length} talep (SAT)`;
    const id = ids[0]!;
    const r = reqsForSelect.find((x) => x.id === id);
    const d = r?.document_no?.trim();
    if (d) return d;
    return `SAT-${shortSatLabel(id)}`;
  }, [bundledSatIds, selectedReqId, reqsForSelect]);

  const satPickerAnchorReq = useMemo(
    () => reqsForSelect.find((r) => r.id === satDraftIds[0]) ?? null,
    [reqsForSelect, satDraftIds],
  );

  const satPickerVisibleRows = useMemo(() => {
    const q = satPickerQuery.trim().toLowerCase();
    const anchor = satPickerAnchorReq;
    return reqsForSelect.filter((r) => {
      if (anchor && r.id !== anchor.id) {
        if ((r.partner_id ?? '') !== (anchor.partner_id ?? '')) return false;
        if ((r.branch_id ?? '') !== (anchor.branch_id ?? '')) return false;
        if ((r.warehouse_id ?? '') !== (anchor.warehouse_id ?? '')) return false;
      }
      if (!q) return true;
      const blob = [
        r.document_no ?? '',
        r.request_date ?? '',
        r.notes ?? '',
        r.id,
        suppliers.find((p) => p.id === r.partner_id)?.code ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [reqsForSelect, satPickerAnchorReq, satPickerQuery, suppliers]);

  const satPickerScopeHint = useMemo(() => {
    if (!satPickerAnchorReq) {
      return (
        <span>
          Önce bir talep seçin; sonraki seçenekler otomatik uyumlu belgelerle sınırlandırılır.
        </span>
      );
    }
    const whCode = warehouses.find((w) => w.id === satPickerAnchorReq.warehouse_id)?.code ?? '—';
    const brCode = satPickerAnchorReq.branch_id
      ? branchById.get(satPickerAnchorReq.branch_id)?.code ?? '—'
      : '—';
    return (
      <span>
        İlk seçime göre liste aynı tedarikçi, şube ve teslimat deposu ile sınırlandı:{' '}
        <span className="font-bold text-[var(--pr-ink-2)]">
          {suppliers.find((p) => p.id === satPickerAnchorReq.partner_id)?.code ?? '—'} · {brCode} · {whCode}
        </span>
      </span>
    );
  }, [satPickerAnchorReq, suppliers, warehouses, branchById]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadApprovedReqs();
  }, [loadApprovedReqs]);

  useEffect(() => {
    const pid = partnerId.trim();
    if (!pid) {
      setSupplierVoucherBal(null);
      setSupplierBalError(false);
      setSupplierBalLoading(false);
      return;
    }
    let cancelled = false;
    setSupplierBalLoading(true);
    setSupplierBalError(false);
    void getPartnerVoucherBalanceSummary(pid)
      .then((rows) => {
        if (cancelled) return;
        const hit = rows[0];
        setSupplierVoucherBal(
          hit
            ? { borc: hit.borc_total, alacak: hit.alacak_total, bakiye: hit.bakiye }
            : { borc: '0', alacak: '0', bakiye: '0' },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setSupplierVoucherBal(null);
          setSupplierBalError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setSupplierBalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [partnerId]);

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
        setBundledSatIds([]);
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
    setBundledSatIds([]);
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

  /**
   * URL `?pr=` ile seçilen talep kimliği: onaylı liste henüz gelmeden de doğrudan GET ile eşlenir;
   * `loadingReqList` beklemek bazı geçişlerde seçimin hiç uygulanmamasına yol açıyordu.
   */
  useEffect(() => {
    if (urlPoHeaderId) return;
    const prId = urlPrId.trim();
    if (!prId) return;

    let cancelled = false;

    if (approvedReqs.some((r) => r.id === prId)) {
      setSelectedReqId(prId);
      return;
    }

    void (async () => {
      try {
        const h = await getPurchaseRequisition(prId);
        if (cancelled) return;
        const st = (h.status || '').toLowerCase();
        if (st !== 'approved') {
          setFormError('Bağlantıdaki talep onaylı değil veya bulunamadı.');
          return;
        }
        setSelectedReqId(prId);
      } catch {
        if (!cancelled) setFormError('Talep yüklenemedi veya siparişe uygun değil.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [urlPrId, urlPoHeaderId, approvedReqs]);

  /**
   * Tek talep (URL veya seçim sonrası `selectedReqId` / rozet dizisinde tek id): şube, depo ve satırlar
   * ilgili talepten anında doğrulanır. Çoklu SAT (`bundledSatIds.length > 1`): veri tamamen modal
   * hidrasyonundan gelir; burada beklenmez (iki kaynak yarışması / eski şube kalması önlenir).
   */
  useEffect(() => {
    if (viewingSavedPoId) return;

    const multiBundled = bundledSatIds.length > 1;
    if (multiBundled) return;

    const singleIdRaw =
      bundledSatIds.length === 1 ? bundledSatIds[0] : selectedReqId;
    const singleId = singleIdRaw?.trim() ?? '';

    if (!singleId) {
      setLines([emptyLine()]);
      setFormError('');
      setBranchId('');
      setWarehouseId('');
      return;
    }

    let cancelled = false;
    void (async () => {
      setLoadingReqDoc(true);
      setFormError('');
      try {
        const [h, poRows] = await Promise.all([
          getPurchaseRequisition(singleId),
          listPurchaseOrders({ purchase_requisition_id: singleId, limit: 200 }),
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
          const defaultQty = reqQ > 0 ? reqQ : 1;
          const ru =
            ln.unit_price != null && String(ln.unit_price).trim() !== ''
              ? Number(ln.unit_price)
              : null;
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
          setBundledSatIds([]);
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
  }, [selectedReqId, viewingSavedPoId, bundledSatIds]);

  const clearRequisition = () => {
    setSelectedReqId('');
    setBundledSatIds([]);
    setLines([emptyLine()]);
    setFormError('');
    setBranchId('');
    setWarehouseId('');
    const params = new URLSearchParams(searchParams.toString());
    if (!params.has('pr')) return;
    params.delete('pr');
    const next = params.toString();
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const hydratePurchaseOrderFromSatIds = useCallback(async (ids: string[]): Promise<boolean> => {
    setLoadingReqDoc(true);
    setFormError('');
    try {
      const docs = await Promise.all(ids.map((id) => getPurchaseRequisition(id)));
      const poRowsByReq = await Promise.all(ids.map((id) => listPurchaseOrders({ purchase_requisition_id: id, limit: 200 })));
      const first = docs[0];
      if (!first) {
        return false;
      }
      if (docs.some((h) => (h.status || '').toLowerCase() !== 'approved')) {
        setFormError('Çoklu seçime yalnızca onaylı SAT belgeleri eklenebilir.');
        return false;
      }
      if (docs.some((h) => h.partner_id !== first.partner_id)) {
        setFormError('Tek SAS içinde yalnız aynı tedarikçiye ait SAT belgeleri seçilebilir.');
        return false;
      }
      const satPartnerRaw = first.partner_id;
      const satPartner = (satPartnerRaw != null ? String(satPartnerRaw) : '').trim();
      const existingPartner = partnerId.trim();
      const refBranch = first.branch_id ?? null;
      const refWh = first.warehouse_id ?? null;
      if (
        docs.some(
          (h) => (h.branch_id ?? null) !== refBranch || (h.warehouse_id ?? null) !== refWh,
        )
      ) {
        setFormError(
          'Birleştirilecek talepler aynı şube ve aynı teslimat deposunu paylaşmalıdır; farklı şube veya depolu SAT seçilemez.',
        );
        return false;
      }
      if (!refBranch || !refWh) {
        setFormError('Seçilen taleplerde şube ve teslimat deposu tanımlı olmalıdır.');
        return false;
      }
      const nextLines = docs.flatMap((h, docIndex) => {
        const orderedMap = sumOrderedByPrLine(poRowsByReq[docIndex] ?? []);
        const amountOrderedMap = sumOrderedAmountByPrLine(poRowsByReq[docIndex] ?? []);
        return (h.lines ?? []).map((ln) => {
          const reqQ = Number(ln.quantity);
          const already = orderedMap.get(ln.id) ?? 0;
          const defaultQty = reqQ > 0 ? reqQ : 1;
          const ru = ln.unit_price != null && String(ln.unit_price).trim() !== '' ? Number(ln.unit_price) : null;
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
      });
      if (!nextLines.length) {
        setFormError('Seçilen SAT belgelerinde siparişe aktarılacak kalem bulunamadı.');
        return false;
      }
      if (satPartner) {
        const normPid = (s: string) => s.trim().toLowerCase().replace(/[{}]/g, '');
        if (existingPartner && normPid(existingPartner) !== normPid(satPartner)) {
          setFormError(
            'Önceden seçtiğiniz tedarikçi ile talepte kayıtlı talep eden cari uyuşmuyor.',
          );
          return false;
        }
      }

      setBundledSatIds(ids);
      setSelectedReqId(ids.length === 1 ? ids[0] : '');
      if (satPartner) {
        setPartnerId(satPartner);
      }
      /* Talepte cari yoksa kullanıcı tedarikçi seçimi korunur (önce seçildiyse silinmez). */
      setBranchId(refBranch ?? '');
      setWarehouseId(refWh ?? '');
      setLines(nextLines);
      setReferenceNo('');
      return true;
    } catch {
      setFormError('Seçilen SAT belgeleri yüklenemedi.');
      return false;
    } finally {
      setLoadingReqDoc(false);
    }
  }, [partnerId]);

  const openSatPicker = () => {
    setSatPickerQuery('');
    setSatDraftIds(satIdsForBanner.length ? [...satIdsForBanner] : []);
    setSatPickerOpen(true);
  };

  const toggleSatDraft = useCallback((id: string) => {
    setSatDraftIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const applySatPicker = async () => {
    if (!satDraftIds.length) {
      setSatPickerOpen(false);
      return;
    }
    const ok = await hydratePurchaseOrderFromSatIds(satDraftIds);
    if (ok) setSatPickerOpen(false);
  };

  const removeSatBannerChip = async (id: string) => {
    const next = satIdsForBanner.filter((x) => x !== id);
    if (!next.length) {
      clearRequisition();
      return;
    }
    await hydratePurchaseOrderFromSatIds(next);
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

  /** Tedarikçi seçilince: onaylı fiş özetinden borç / alacak / bakiye (TRY). */
  const supplierVoucherBalancePanel = useMemo(() => {
    const pid = partnerId.trim();
    if (!pid) return null;
    const money = (v: string) => `₺${formatTrAmount(v)}`;
    return (
      <div
        className="mt-2 rounded-xl border border-[var(--pr-line)] bg-slate-50/90 p-2.5 shadow-sm"
        role="region"
        aria-label="Tedarikçi cari fiş özeti TRY"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--pr-ink-3)]">
            <Wallet className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden strokeWidth={2} />
            Cari borç · alacak · bakiye
          </span>
          <Link
            href={`/dashboard/cari/goruntule/${encodeURIComponent(pid)}`}
            className="shrink-0 text-[11px] font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline"
            prefetch={false}
          >
            Cari detayı
          </Link>
        </div>
        {supplierBalLoading ? (
          <p className="flex items-center gap-2 text-[12px] text-[var(--pr-ink-3)]">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--pr-blue)]" aria-hidden />
            Fiş özeti getiriliyor…
          </p>
        ) : supplierBalError ? (
          <p className="text-[12px] leading-snug text-rose-700" role="alert">
            Borç/alacak özeti yüklenemedi. İzninizi veya ağı kontrol edin.
          </p>
        ) : supplierVoucherBal ? (
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-rose-200/70 bg-rose-50/80 px-2 py-1.5">
              <div className="text-[9px] font-bold uppercase tracking-wide text-rose-900/90">Borç</div>
              <div className="mt-0.5 pr-mono text-[12px] font-semibold tabular-nums text-[var(--pr-ink)]">
                {money(supplierVoucherBal.borc)}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/80 px-2 py-1.5">
              <div className="text-[9px] font-bold uppercase tracking-wide text-emerald-900/90">Alacak</div>
              <div className="mt-0.5 pr-mono text-[12px] font-semibold tabular-nums text-[var(--pr-ink)]">
                {money(supplierVoucherBal.alacak)}
              </div>
            </div>
            <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/80 px-2 py-1.5">
              <div className="text-[9px] font-bold uppercase tracking-wide text-indigo-900/90">Bakiye</div>
              <div className="mt-0.5 pr-mono text-[12px] font-semibold tabular-nums text-[var(--pr-ink)]">
                {money(supplierVoucherBal.bakiye)}
              </div>
            </div>
          </div>
        ) : null}
        <p className="mt-2 border-t border-[var(--pr-line)]/70 pt-2 text-[10px] leading-snug text-[var(--pr-ink-3)]">
          Kaynak: onaylı muhasebe fişleri (TRY yerel tutar özeti); sipariş para biriminiz ile ayrıdır.
        </p>
      </div>
    );
  }, [partnerId, supplierBalLoading, supplierBalError, supplierVoucherBal]);

  return (
    <div className="pr-page max-w-full">
      <div className="pr-page-hd pr-entry-header">
        <div>
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            {poViewOnly ? 'Satın alma siparişi — görüntüleme' : 'Yeni satın alma siparişi'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            {poViewOnly ? (
              <>
                Bu sayfa kayıtlı siparişi salt okunur gösterir. Yeni belge oluşturmak için{' '}
                <Link
                  href={PROCUREMENT_SIPARIS_YENI_HREF}
                  prefetch={false}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                  onClick={(e) => {
                    e.preventDefault();
                    router.push(procurementSiparisYeniHrefWithFreshQuery());
                  }}
                >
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
              desc: 'Talep (isteğe bağlı), tedarikçi, şube, depo ve dış referans',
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
                  Onaylı talep seçmek zorunlu değildir; talep yalnızca izlenebilirlik ve önceki sipariş özetleri için kullanılır.
                  Aynı talepten birden fazla sipariş oluşturabilirsiniz.
                </span>
              </div>
              <div className="pr-card-body space-y-4">
                {!poViewOnly ? (
                  <>
                    <div className="grid gap-3 xl:grid-cols-12 xl:items-start xl:gap-4">
                      <div className="min-w-0 xl:col-span-8">
                      <ProcurementMultiBelgePickTrigger
                        density="compact"
                        label={
                          <span className="flex items-center gap-1 font-semibold leading-tight">
                            <Link2 className="h-3 w-3 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                            Talepler (SAT)
                          </span>
                        }
                        pickerDisabled={loadingReqDoc || poViewOnly || loadingReqList || approvedReqs.length === 0}
                        disabledHint={
                          approvedReqs.length === 0 && !loadingReqList
                            ? 'Onaylı SAT listesi boş. Talep listesinde onaylı belge olduğundan emin olun.'
                            : undefined
                        }
                        onOpenPicker={openSatPicker}
                        badgeLabelShort="Seç"
                        buttonTitle={
                          satBannerChips.length > 0 ? `${satBannerChips.length} talep` : 'SAT seç'
                        }
                        buttonSubtitle="Modalda ara; uyumlu birden fazla talep seçilebilir."
                        chips={satBannerChips}
                        onRemoveChip={loadingReqDoc ? undefined : removeSatBannerChip}
                        removeDisabled={loadingReqDoc}
                        footerHelp="İsteğe bağlıdır."
                      />
                      {satIdsForBanner.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" className="pr-btn pr-btn-outline pr-btn-sm" onClick={clearRequisition}>
                            Talep bağlantılarını kaldır
                          </button>
                          {satIdsForBanner.map((id) => {
                            const r = reqsForSelect.find((x) => x.id === id);
                            const short = id.replace(/-/g, '').slice(0, 8).toUpperCase();
                            const lbl = r?.document_no?.trim() || `SAT-${short}`;
                            return (
                              <Link
                                key={id}
                                href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(id)}`}
                                className="pr-btn pr-btn-ghost pr-btn-sm"
                                prefetch={false}
                              >
                                Talebi aç ({lbl})
                              </Link>
                            );
                          })}
                        </div>
                      ) : null}
                      </div>
                      <div className="min-w-0 xl:col-span-4">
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
                        searchHelp="Tedarikçi kod veya unvan; net kelime büyük listelerde işe yarar."
                        presentation="modal"
                        modalTitle="Tedarikçi seçimi"
                        modalSubtitle="Siparişin tedarikçi cari kartını kod, unvan veya arama adı ile bulun."
                        aria-label="Tedarikçi"
                        emptyContent="Tedarikçi cari kaydı bulunamadı. Cari tanımlarını kontrol edin."
                      />
                      {supplierVoucherBalancePanel}
                      </div>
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
                          searchHelp="Şube kodu veya adı."
                          disabled={loadingRefs || poViewOnly}
                          presentation="modal"
                          modalTitle="Şube seçimi"
                          modalSubtitle="Siparişin muhasebe şubesini arayın ve seçin."
                          aria-label="Muhasebe şubesi"
                        />
                        <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                          Malzeme listesi şubeye göre daralır; depo seçilince talepteki gibi varsayılan depo kuralı da uygulanır.
                        </p>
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
                          searchHelp="Depo kodu veya adı."
                          disabled={loadingRefs || !branchId || poViewOnly}
                          presentation="modal"
                          modalTitle="Teslimat deposu"
                          modalSubtitle="Seçili şubeye bağlı teslimat deposunu arayın."
                          aria-label="Teslimat deposu"
                        />
                        <p className="mt-1 text-[11px] text-[var(--pr-ink-3)]">
                          {branchId
                            ? 'Yalnızca seçilen şubeye bağlı depolar listelenir.'
                            : 'Depo seçmek için önce şube seçiniz.'}
                        </p>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-[11px] text-[var(--pr-ink-3)]">
                      Talep bağlantısı:{' '}
                      <span className="font-semibold text-[var(--pr-ink-2)]">{selectedTalepDocLabel}</span>
                    </p>
                    <div>
                      <label className="pr-field-label flex items-center gap-1">
                        <Truck className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                        Tedarikçi cari
                      </label>
                      <ProcurementSearchableSelect
                        value={partnerId}
                        onChange={setPartnerId}
                        options={supplierSelectOptions}
                        placeholder="—"
                        searchPlaceholder="Kod veya ünvan…"
                        disabled
                        presentation="modal"
                        modalTitle="Tedarikçi"
                        modalSubtitle="Kayıtlı sipariş tedarikçisi"
                        aria-label="Tedarikçi salt okunur"
                      />
                      {supplierVoucherBalancePanel}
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
                          placeholder="—"
                          searchPlaceholder="Şube kodu veya adı…"
                          searchHelp="Şube kodu veya adı."
                          disabled
                          presentation="modal"
                          modalTitle="Şube"
                          modalSubtitle="Kayıtlı sipariş teslimat şubesi"
                          aria-label="Muhasebe şubesi salt okunur"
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
                          placeholder="—"
                          searchPlaceholder="Depo kodu veya adı…"
                          searchHelp="Depo kodu veya adı."
                          disabled
                          presentation="modal"
                          modalTitle="Teslimat deposu"
                          modalSubtitle="Kayıtlı sipariş teslimat deposu"
                          aria-label="Teslimat deposu salt okunur"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {loadingReqDoc ? (
                  <p className="flex items-center gap-1 text-[11px] text-[var(--pr-ink-3)]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Talep bilgileri yüklenmektedir…
                  </p>
                ) : !poViewOnly ? (
                  <p className="text-[11px] text-[var(--pr-ink-3)]">
                    <span className="font-medium text-[var(--pr-ink-2)]">Talepsiz sipariş:</span> Talep seçmeden de oluşturabilirsiniz.
                    Talep/satır ön seçimi yalnızca «Sipariş» veya bağlantılı URL ile gelindiğinde uygulanır; boş forma dönmek için «Yeni sipariş» düğmesi adresi kısa süreli olarak yenileyerek sıfırlar.
                  </p>
                ) : null}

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
                <div className="pr-card-title flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <span className="inline-flex shrink-0 items-center gap-1.5">
                    <span className="pr-card-num">2</span>
                    Sipariş kalemleri
                  </span>
                  {lines.length >= 2 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-sky-950 shadow-sm">
                      <ListChecks className="h-3 w-3 shrink-0" aria-hidden strokeWidth={2.5} />
                      {lines.length} kalem
                    </span>
                  ) : null}
                </div>
                <span className="pr-card-hint">
                  Talep satırlarında malzeme ve birim sabittir; miktar ve birim fiyat tedarikçiye göre değişebilir.
                  Teslimat şubesi ve deposu belge başlığındadır. Talebe bağlı değilken eklediğiniz satırlar
                  &quot;talep dışı&quot; olarak işaretlenir. Aynı talep üzerinden birden fazla sipariş
                  açılabilir; miktar üst sınırı ve iadeye özgü kalan takibi satın alma siparişinde zorunlu değildir.
                </span>
              </div>
              {lines.length >= 2 ? (
                <div
                  className="border-b border-sky-200 bg-gradient-to-r from-sky-50 to-white px-4 py-2.5 text-[12px] leading-snug text-sky-950"
                  role="status"
                >
                  <p className="font-semibold text-[var(--pr-ink)]">
                    Bu belgede {lines.length} kalem bulunuyor.
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-sky-900/85">
                    Tümünü görüntülemek için aşağıdaki listeyi kaydırın.
                    {linesForSubmit.length !== lines.length
                      ? ` (${linesForSubmit.length} dolu malzeme satırı; boş ek satırlar sayı dahil.)`
                      : ''}
                  </p>
                </div>
              ) : null}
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
                <div className="flex min-h-0 max-h-[min(70vh,36rem)] flex-col overflow-hidden sm:max-h-[min(75vh,40rem)]">
                  <div className="sticky top-0 z-[1] flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--pr-line)] bg-[var(--pr-paper)] px-4 py-2 shadow-[0_1px_0_0_rgba(15,23,42,0.04)]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <p
                        className={cn(
                          'text-[11px] font-semibold tabular-nums',
                          lines.length >= 2 ? 'text-sky-950' : 'text-[var(--pr-ink-3)]',
                        )}
                      >
                        Kalemler: <span>{lines.length}</span>
                      </p>
                      {lines.length >= 2 ? (
                        <span className="text-[11px] font-semibold text-sky-800">↓ Liste kaydırmalıdır</span>
                      ) : (
                        <span className="hidden text-[10px] text-[var(--pr-ink-3)] sm:inline">
                          Liste alanı kaydırılır — çok satırda sayfa boyu uzamaz.
                        </span>
                      )}
                    </div>
                    {!poViewOnly ? (
                      <button type="button" className="pr-btn pr-btn-outline pr-btn-sm" onClick={addLine}>
                        <Plus className="h-3.5 w-3.5" />
                        Satır ekle
                      </button>
                    ) : null}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain divide-y divide-[var(--pr-line)]">
                  {lines.map((line, index) => {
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
                    const maxRefAmt =
                      line.requisition_qty != null &&
                      line.requisition_unit_price != null &&
                      Number.isFinite(line.requisition_unit_price)
                        ? line.requisition_qty * line.requisition_unit_price
                        : null;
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
                                  Talep satırı · talepte{' '}
                                  {line.requisition_qty != null
                                    ? line.requisition_qty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })
                                    : '—'}{' '}
                                  miktar
                                  {line.already_ordered != null && line.already_ordered > 0 ? (
                                    <>
                                      {' '}
                                      · önceki siparişlerde bu satır için toplam{' '}
                                      {line.already_ordered.toLocaleString('tr-TR', {
                                        maximumFractionDigits: 4,
                                      })}
                                    </>
                                  ) : null}
                                  {maxRefAmt != null ? (
                                    <>
                                      {' '}
                                      · talep referans tutarı (bilgi):{' '}
                                      {maxRefAmt.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}{' '}
                                      {displayCurrency}
                                      {line.already_ordered_amount != null && line.already_ordered_amount > 0 ? (
                                        <>
                                          {' '}
                                          (önceki sipariş tutarları bu satır:{' '}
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
                                      · talep birim fiyatı yok — önceki sipariş tutarı takibi yok
                                    </span>
                                  )}
                                  {qtyDiffersFromReq ? (
                                    <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                      Talep miktarından farklı
                                    </span>
                                  ) : null}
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
                        </div>
                        {line.purchase_requisition_line_id && !poViewOnly ? (
                          <p className="border-b border-[var(--pr-line)] px-4 pb-2.5 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                            Malzeme ve birim taleple sabittir. Sipariş miktarı ve birim fiyatı tedarik anlaşmasına göre
                            değiştirilebilir; talep belgesindeki miktar veya birim fiyatından farklıysanız kayıt öncesi
                            onay istenir.
                          </p>
                        ) : null}
                        {(qtyDiffersFromReq || priceDiffersFromReq || materialDiffersFromTalep) ? (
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
                            ) : null}{' '}
                            Bilgilendirme amaçlıdır.
                          </p>
                        ) : null}
                        <div className="grid gap-3 px-3 py-3 sm:grid-cols-12">
                          <div className="sm:col-span-4">
                            <label className="pr-field-label">Malzeme</label>
                            <ProcurementSearchableSelect
                              key={`po-mat-${branchId}-${warehouseId}-${line.key}`}
                              value={line.material_id}
                              onChange={(v) => updateLine(line.key, { material_id: v })}
                              options={materialPoOptionsByLineKey.get(line.key) ?? []}
                              placeholder="Malzeme seçiniz"
                              searchPlaceholder="Malzeme no, ad veya tür…"
                              disabled={poViewOnly || prLineLocked || loadingRefs}
                              allowEmpty
                              emptyLabel="Malzeme seçilmedi"
                              debounceMs={120}
                              searchHelp="No, ad veya tür yazın; kısa metin tercih edin."
                              presentation="modal"
                              modalTitle="Sipariş satırı malzeme"
                              modalSubtitle={purchaseOrderMaterialModalSubtitle}
                              aria-label="Sipariş satırı malzeme"
                              compact
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="pr-field-label">Birim</label>
                            <ProcurementSearchableSelect
                              value={line.unit_of_measure_id}
                              onChange={(v) => updateLine(line.key, { unit_of_measure_id: v })}
                              options={unitPoSelectOptions}
                              placeholder="Birim seçiniz"
                              searchPlaceholder="Birim kodu veya adı…"
                              disabled={poViewOnly || prLineLocked}
                              allowEmpty
                              emptyLabel="—"
                              debounceMs={80}
                              searchHelp="Kod veya ad; malzeme seçildikten sonra kontrol edin."
                              presentation="modal"
                              modalTitle="Ölçü birimi"
                              modalSubtitle="Sipariş satırında kullanılacak ölçü birimini arayın."
                              aria-label="Sipariş satırı ölçü birimi"
                              className="w-full min-w-0"
                              compact
                            />
                          </div>
                          <div className="sm:col-span-2">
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
                          <div className="sm:col-span-2">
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
                          <div className="sm:col-span-2 flex justify-end pt-6 sm:pt-0">
                            {!poViewOnly ? (
                              <button
                                type="button"
                                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200/80 bg-white/90 text-rose-700 shadow-sm transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                                onClick={() => removeLine(line.key)}
                                disabled={lines.length <= 1}
                                title="Satırı sil"
                                aria-label="Sipariş satırını sil"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 border-t border-indigo-100/60 bg-slate-50/50 px-3 py-2 text-[11px]">
                          <span className="rounded-full bg-white/90 px-2 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200/80">
                            Satır {index + 1}
                          </span>
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5',
                              line.purchase_requisition_line_id
                                ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-100'
                                : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
                            )}
                          >
                            {line.purchase_requisition_line_id ? 'Talep bağlantılı' : 'Serbest satır'}
                          </span>
                          {qtyDiffersFromReq || priceDiffersFromReq || materialDiffersFromTalep ? (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-100">
                              Talep ile farklılık var
                            </span>
                          ) : null}
                          <span className="ml-auto font-semibold tabular-nums text-indigo-800">
                            {formatMoneyDisplayTr(lineTotal(line.ordered_quantity, line.unit_price))} {displayCurrency}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  </div>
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
                    prefetch={false}
                    className="pr-btn pr-btn-primary pr-btn-sm shadow-md shadow-[var(--pr-blue)]/20"
                    onClick={(e) => {
                      e.preventDefault();
                      router.push(procurementSiparisYeniHrefWithFreshQuery());
                    }}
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
                {partnerId.trim() ? (
                  <div className="space-y-1 rounded-lg bg-slate-50/90 px-2 py-1.5 text-[11px] ring-1 ring-[var(--pr-line)]/80">
                    <div className="font-semibold text-[var(--pr-ink-2)]">Tedarikçi fiş özeti (TRY)</div>
                    {supplierBalLoading ? (
                      <span className="flex items-center gap-1 text-[var(--pr-ink-3)]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Özet…
                      </span>
                    ) : supplierBalError ? (
                      <span className="text-rose-700">Özet alınamadı</span>
                    ) : supplierVoucherBal ? (
                      <div className="space-y-0.5 pr-mono tabular-nums">
                        <div className="flex justify-between gap-1">
                          <span className="text-[var(--pr-ink-3)]">Borç</span>
                          <span>₺{formatTrAmount(supplierVoucherBal.borc)}</span>
                        </div>
                        <div className="flex justify-between gap-1">
                          <span className="text-[var(--pr-ink-3)]">Alacak</span>
                          <span>₺{formatTrAmount(supplierVoucherBal.alacak)}</span>
                        </div>
                        <div className="flex justify-between gap-1 font-semibold text-[var(--pr-ink)]">
                          <span className="text-[var(--pr-ink-3)]">Bakiye</span>
                          <span>₺{formatTrAmount(supplierVoucherBal.bakiye)}</span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]" title="Bir önceki adım: talep (SAT)">
                    Talep
                  </span>
                  <span className="max-w-[55%] truncate text-right text-xs font-semibold tabular-nums text-[var(--pr-ink-2)]">
                    {selectedTalepDocLabel}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--pr-ink-3)]">Kalem satırları</span>
                  <span
                    className={cn(
                      'text-right font-semibold tabular-nums',
                      lines.length >= 2 && 'rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-950 ring-1 ring-sky-200/80',
                    )}
                  >
                    {lines.length >= 2
                      ? `${lines.length} satır${linesForSubmit.length !== lines.length ? ` (${linesForSubmit.length} gönderilir)` : ''}`
                      : String(linesForSubmit.length)}
                  </span>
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
      <ProcurementMultiBelgePickModalShell
        open={satPickerOpen}
        onClose={() => setSatPickerOpen(false)}
        eyebrow="Çoklu seçim"
        title="Sipariş için SAT belgelerini seç"
        description="Satırları işaretleyin. Aynı tedarikçi, şube ve teslimat deposundaki onaylı talepler tek satın alma siparişinde birleştirilir."
        searchPlaceholder="SAT no, tarih veya not ara…"
        searchValue={satPickerQuery}
        onSearchChange={setSatPickerQuery}
        draftCount={satDraftIds.length}
        onClearDraft={() => setSatDraftIds([])}
        scopeHint={satPickerScopeHint}
        footerHint={
          satDraftIds.length > 0
            ? `${satDraftIds.length} talep tek SAS için birleştirilecek.`
            : 'En az bir SAT seçerek devam edin.'
        }
        applyLabel="Seçimi uygula"
        onApply={applySatPicker}
        applyDisabled={satDraftIds.length === 0}
      >
        {satPickerVisibleRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-3)]">
            Arama sonucu veya uygun talep bulunamadı.
          </div>
        ) : (
          <div className="grid gap-2">
            {satPickerVisibleRows.map((r) => {
              const selected = satDraftIds.includes(r.id);
              const doc = r.document_no?.trim() || `SAT-${shortSatLabel(r.id)}`;
              const lc = r.lines?.length ?? 0;
              const pcode = suppliers.find((p) => p.id === r.partner_id)?.code ?? '—';
              return (
                <ProcurementMultiPickToggleRow
                  key={r.id}
                  selected={selected}
                  onToggle={() => toggleSatDraft(r.id)}
                  primaryLeft={<span className="pr-mono font-bold text-[var(--pr-ink)]">{doc}</span>}
                  badges={
                    <>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {lc} kalem
                      </span>
                    </>
                  }
                  tertiary={`${r.request_date ?? '—'} · ${pcode}`}
                />
              );
            })}
          </div>
        )}
      </ProcurementMultiBelgePickModalShell>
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
          'Talep belgesi ile uyumsuz sipariş kaydı oluşturulacaktır.\n\n' +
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
