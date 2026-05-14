'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ClipboardList,
  Link2,
  ListChecks,
  Loader2,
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
  procurementSiparisYeniHrefWithFreshQuery,
  PROCUREMENT_TALEP_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import {
  createPurchaseOrder,
  getPurchaseOrder,
  getPurchaseRequisition,
  listPurchaseOrders,
  listPurchaseRequisitions,
  type PurchaseOrderHeaderResponse,
  type PurchaseOrderLinkedRequisitionRef,
  type PurchaseRequisitionHeaderResponse,
  type PurchaseRequisitionLineResponse,
} from '@/features/procurement/services/procurementApi';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
import { SupplierVoucherBalancePanel } from '@/features/procurement/SupplierVoucherBalancePanel';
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
  warehouse_id: string;
  /** Talep satırı talep miktarı (gösterim) */
  requisition_qty: number | null;
  /** Bu talep satırı için diğer siparişlerin toplamı */
  already_ordered: number | null;
  /** Talep satırındaki birim fiyat (referans tutar tavanı için) */
  requisition_unit_price: number | null;
  /** Talep satırı teslimat deposu (sipariş deposu ile karşılaştırma) */
  requisition_warehouse_id: string;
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
    warehouse_id: '',
    requisition_qty: null,
    already_ordered: null,
    requisition_unit_price: null,
    requisition_warehouse_id: '',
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

function prLineWarehouseNorm(wid: string | null | undefined): string {
  return (wid ?? '').trim().replace(/[{}]/g, '').toLowerCase();
}

function warehouseLineLabel(id: string | null | undefined, whList: WarehouseResponse[]): string {
  const raw = (id ?? '').trim();
  if (!raw) return '—';
  const w = whList.find((x) => x.id === raw);
  if (!w) return raw.replace(/-/g, '').slice(0, 8).toUpperCase();
  const code = w.code?.trim() ?? '';
  const name = w.name?.trim() ?? '';
  if (code && name) return `${code} — ${name}`;
  return code || name || raw.replace(/-/g, '').slice(0, 8).toUpperCase();
}

/** Talep satırlarındaki teslimat depoları — yalnızca gösterim / arama (çoklu seçim süzmesinde kullanılmaz). */
function warehouseKeySetFromPr(h: PurchaseRequisitionHeaderResponse): Set<string> {
  const s = new Set<string>();
  for (const ln of h.lines ?? []) {
    s.add(prLineWarehouseNorm(ln.warehouse_id));
  }
  return s;
}

function formatPrWarehouseCodesSummary(h: PurchaseRequisitionHeaderResponse, whList: WarehouseResponse[]): string {
  const keys = [...warehouseKeySetFromPr(h)].sort();
  if (keys.length === 0) return '—';
  return keys
    .map((k) => {
      if (!k) return 'Depo atanmamış';
      const w = whList.find((x) => prLineWarehouseNorm(x.id) === k);
      return w?.code?.trim() || k.replace(/-/g, '').slice(0, 8).toUpperCase();
    })
    .join(' · ');
}

function prWarehouseSearchBlob(h: PurchaseRequisitionHeaderResponse, whList: WarehouseResponse[]): string {
  const parts: string[] = [];
  for (const ln of h.lines ?? []) {
    const k = prLineWarehouseNorm(ln.warehouse_id);
    if (!k) continue;
    const w = whList.find((x) => prLineWarehouseNorm(x.id) === k);
    parts.push(w?.code ?? '', w?.name ?? '', ln.warehouse_id ?? '');
  }
  return parts.join(' ');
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
  /** Kayıtlı SAS API’sinden gelen bağlı SAT listesi (belge no fallback için). */
  const [savedPoLinkedRefs, setSavedPoLinkedRefs] = useState<PurchaseOrderLinkedRequisitionRef[]>([]);
  const [loadingReqDoc, setLoadingReqDoc] = useState(false);

  const [partnerId, setPartnerId] = useState('');
  const [branchId, setBranchId] = useState('');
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
  /** Kayıtlı sipariş + bağlı talep(ler): görüntülemede talep ile satır karşılaştırması (çoklu SAT’ta tüm başlıklar). */
  const [comparisonPrDocs, setComparisonPrDocs] = useState<PurchaseRequisitionHeaderResponse[]>([]);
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

  const poBranchMaterialFilterActive = Boolean(branchId.trim());

  const purchaseOrderMaterialModalSubtitle = useMemo(() => {
    const base =
      'Sipariş satırına eklenecek malzemeyi numara, ad veya tür ile arayın. Satın alma talebi ile aynı süzüm uygulanır.';
    if (!poBranchMaterialFilterActive) {
      return `${base} Şube seçildiğinde liste önce şubeye göre daralır; satırda teslimat deposu seçildiğinde karttaki varsayılan depo tanımına göre de süzülür.`;
    }
    return `${base} Liste şubeye göre süzülür; ilgili satırda depo seçildiğinde varsayılan depo kuralı da devreye girer.`;
  }, [poBranchMaterialFilterActive]);

  /**
   * Her satırda yalnızca şube/depoya göre süzülmüş katalog + o satırın mevcut `material_id`'si (talep satırında
   * zorunlu kalem dahil). Tüm satırların mallarını tek listeye gömmek seçici modalı şişiriyordu.
   */
  const materialPoOptionsByLineKey = useMemo(() => {
    const selectable = materials.filter(isProcurementMaterialSelectable);

    const buildScoped = (lineWh: string) => {
      const wh = lineWh.trim();
      return branchId.trim() && wh
        ? selectable.filter((m) => materialMatchesProcurementLocation(m, branchId, wh))
        : branchId.trim()
          ? selectable.filter((m) => materialMatchesProcurementBranchOnly(m, branchId))
          : selectable;
    };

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
      const scoped = buildScoped(line.warehouse_id ?? '');
      const baseOpts: ProcurementSelectOption[] = scoped.map((m) => ({
        value: m.id,
        prefix: m.material_number,
        title: m.name,
        subtitle: materialTypeLabel(m.material_type ?? ''),
      }));
      const opts = [...baseOpts];
      const seen = new Set(opts.map((o) => o.value));
      pushLineMaterialInto(opts, seen, line);
      byKey.set(line.key, opts);
    }
    return byKey;
  }, [materials, lines, branchId]);

  const lineWarehouseOptsByKey = useMemo(() => {
    const m = new Map<string, ProcurementSelectOption[]>();
    for (const line of lines) {
      const base = warehousesForBranch.map((w) => ({
        value: w.id,
        title: `${w.code} — ${w.name}`,
        subtitle: w.is_default ? 'Varsayılan depo' : undefined,
      }));
      const wid = line.warehouse_id?.trim() ?? '';
      if (!wid || base.some((o) => o.value === wid)) {
        m.set(line.key, base);
        continue;
      }
      const w = warehouses.find((x) => x.id === wid);
      const short = wid.replace(/-/g, '').slice(0, 8).toUpperCase();
      m.set(line.key, [
        ...base,
        {
          value: wid,
          title: w ? `${w.code} — ${w.name}` : `Depo (${short})`,
          subtitle: w ? 'Şube filtresi dışında; kayıttaki değer korunur.' : 'Tanım listesinde bulunamadı.',
        },
      ]);
    }
    return m;
  }, [lines, warehousesForBranch, warehouses]);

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
      const savedRef = savedPoLinkedRefs.find((x) => x.id === id);
      const label =
        r?.document_no?.trim() ||
        savedRef?.document_no?.trim() ||
        `SAT-${shortSatLabel(id)}`;
      const secondary = r
        ? `${r.request_date ?? '—'} · ${r.lines?.length ?? 0} kalem · ${formatPrWarehouseCodesSummary(r, warehouses)}`
        : savedRef
          ? 'Kayıtlı sipariş bağlantısı'
          : 'Belge özeti yüklenemedi';
      return { id, primary: label, secondary };
    });
  }, [satIdsForBanner, reqsForSelect, warehouses, savedPoLinkedRefs]);

  /** Yeni siparişte önce SAT seçilmeden şube / tedarikçi / tarih / kalem alanları kapalı. */
  const satGateLocked = !viewingSavedPoId && satIdsForBanner.length === 0;

  const selectedTalepDocLabel = useMemo(() => {
    const ids = bundledSatIds.length ? bundledSatIds : selectedReqId ? [selectedReqId] : [];
    if (ids.length === 0) return '—';
    if (ids.length > 1) return `${ids.length} talep (SAT)`;
    const id = ids[0]!;
    const r = reqsForSelect.find((x) => x.id === id);
    const d = r?.document_no?.trim();
    if (d) return d;
    const lr = savedPoLinkedRefs.find((x) => x.id === id);
    const dn = lr?.document_no?.trim();
    if (dn) return dn;
    return `SAT-${shortSatLabel(id)}`;
  }, [bundledSatIds, selectedReqId, reqsForSelect, savedPoLinkedRefs]);

  const satPickerAnchorReq = useMemo(
    () => reqsForSelect.find((r) => r.id === satDraftIds[0]) ?? null,
    [reqsForSelect, satDraftIds],
  );

  const satPickerVisibleRows = useMemo(() => {
    const q = satPickerQuery.trim().toLowerCase();
    const anchor = satPickerAnchorReq;
    return reqsForSelect.filter((r) => {
      if (anchor && r.id !== anchor.id) {
        if ((r.branch_id ?? '') !== (anchor.branch_id ?? '')) return false;
      }
      if (!q) return true;
      const blob = [
        r.document_no ?? '',
        r.request_date ?? '',
        r.notes ?? '',
        prWarehouseSearchBlob(r, warehouses),
        r.id,
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [reqsForSelect, satPickerAnchorReq, satPickerQuery, warehouses]);

  const satPickerScopeHint = useMemo(() => {
    if (!satPickerAnchorReq) {
      return (
        <span>
          Önce bir talep seçin; sonraki seçenekler otomatik uyumlu belgelerle sınırlandırılır.
        </span>
      );
    }
    const brCode = satPickerAnchorReq.branch_id
      ? branchById.get(satPickerAnchorReq.branch_id)?.code ?? '—'
      : '—';
    return (
      <span>
        İlk seçilen talebe göre liste yalnızca{' '}
        <strong className="font-semibold text-[var(--pr-ink-2)]">aynı şube</strong>
        ile süzülür; depo kalem bazındadır, çoklu seçimde depoya göre süzülmez. Tedarikçi sipariş formundan seçilir.
        Özet şube:{' '}
        <span className="font-bold text-[var(--pr-ink-2)]">{brCode}</span>
      </span>
    );
  }, [satPickerAnchorReq, branchById]);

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
   * Şube değişince satır depoları şube dışı kalırsa temizlenir.
   */
  useEffect(() => {
    if (viewingSavedPoId) return;
    if (loadingRefs) return;
    if (!warehouses.length) return;
    setLines((prev) =>
      prev.map((line) => {
        const w = line.warehouse_id?.trim();
        if (!w) return line;
        if (warehousesForBranch.some((x) => x.id === w)) return line;
        return { ...line, warehouse_id: '' };
      }),
    );
  }, [warehousesForBranch, viewingSavedPoId, loadingRefs, warehouses.length]);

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
        setOrderDate((po.order_date || '').slice(0, 10) || todayIsoDate());
        setRecordCreatedAt(
          typeof po.created_at === 'string' && po.created_at.length >= 10
            ? po.created_at.slice(0, 10)
            : todayIsoDate(),
        );
        setCurrency((po.currency_code || 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY');
        setDocumentNo(po.document_no ?? '');
        setReferenceNo(po.reference_no ?? '');
        const linkedRaw = po.linked_purchase_requisitions ?? [];
        setSavedPoLinkedRefs(linkedRaw);
        const idsFromLinked = linkedRaw.map((ref) => ref.id).filter(Boolean);
        if (idsFromLinked.length > 1) {
          setBundledSatIds(idsFromLinked);
          setSelectedReqId(idsFromLinked[0] ?? '');
        } else if (idsFromLinked.length === 1) {
          setBundledSatIds([]);
          setSelectedReqId(idsFromLinked[0]!);
        } else {
          setBundledSatIds([]);
          const hdrId = (po.purchase_requisition_id ?? '').trim();
          setSelectedReqId(hdrId);
          if (hdrId && linkedRaw.length === 0) {
            setSavedPoLinkedRefs([
              { id: hdrId, document_no: po.purchase_requisition_document_no ?? null },
            ]);
          }
        }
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
          warehouse_id: ln.warehouse_id ?? '',
          requisition_qty: null,
          already_ordered: null,
          requisition_unit_price: null,
          requisition_warehouse_id: '',
          already_ordered_amount: null,
        }));
        setLines(mapped.length ? mapped : [emptyLine()]);
        poFromUrlAppliedRef.current = true;
      } catch (e) {
        if (!cancelled) {
          setFormError(getAxiosErrorMessage(e as AxiosError));
          setViewingSavedPoId(null);
          setSavedPoLinkedRefs([]);
          setBundledSatIds([]);
          setSelectedReqId('');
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
    setSavedPoLinkedRefs([]);
    setBranchId('');
    setOrderDate(todayIsoDate());
    setRecordCreatedAt(todayIsoDate());
    setCurrency('TRY');
    setDocumentNo('');
    setReferenceNo('');
    setLines([emptyLine()]);
    setFormError('');
    setOrderDocSuccess(null);
  }, [urlPoHeaderId, viewingSavedPoId]);

  /** Salt okunur sipariş: bağlı tüm talepleri çekerek satır satır karşılaştırma (tek SAT kimliği yetmez). */
  useEffect(() => {
    if (!viewingSavedPoId) {
      setComparisonPrDocs([]);
      setComparisonPrError('');
      setComparisonPrLoading(false);
      return;
    }
    const rawIds =
      bundledSatIds.length > 0
        ? bundledSatIds
        : selectedReqId.trim()
          ? [selectedReqId.trim()]
          : [];
    const uniq = [...new Set(rawIds.filter(Boolean))];
    if (!uniq.length) {
      setComparisonPrDocs([]);
      setComparisonPrError('');
      setComparisonPrLoading(false);
      return;
    }
    let cancelled = false;
    setComparisonPrLoading(true);
    setComparisonPrError('');
    setComparisonPrDocs([]);
    void Promise.all(uniq.map((id) => getPurchaseRequisition(id)))
      .then((headers) => {
        if (!cancelled) setComparisonPrDocs(headers);
      })
      .catch(() => {
        if (!cancelled) {
          setComparisonPrDocs([]);
          setComparisonPrError(
            'Bağlı talep(ler) yüklenemedi; miktar/fiyat/talep satırı göstergeleri kullanılamıyor.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setComparisonPrLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewingSavedPoId, bundledSatIds, selectedReqId]);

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
      setCurrency('TRY');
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
            warehouse_id: ln.warehouse_id ?? '',
            requisition_qty: reqQ,
            already_ordered: already,
            requisition_unit_price: ru,
            requisition_warehouse_id: ln.warehouse_id ?? '',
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
    setCurrency('TRY');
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
      const refBranch = first.branch_id ?? null;
      if (docs.some((h) => (h.branch_id ?? null) !== refBranch)) {
        setFormError(
          'Birleştirilecek talepler aynı şubeyi paylaşmalıdır; farklı şubeli SAT seçilemez.',
        );
        return false;
      }
      if (!refBranch) {
        setFormError('Seçilen taleplerde şube tanımlı olmalıdır.');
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
            warehouse_id: ln.warehouse_id ?? '',
            requisition_qty: reqQ,
            already_ordered: already,
            requisition_unit_price: ru,
            requisition_warehouse_id: ln.warehouse_id ?? '',
            already_ordered_amount: amountOrderedMap.get(ln.id) ?? 0,
          };
        });
      });
      if (!nextLines.length) {
        setFormError('Seçilen SAT belgelerinde siparişe aktarılacak kalem bulunamadı.');
        return false;
      }

      setBundledSatIds(ids);
      setSelectedReqId(ids.length === 1 ? ids[0] : '');
      setBranchId(refBranch ?? '');
      setLines(nextLines);
      setReferenceNo('');
      return true;
    } catch {
      setFormError('Seçilen SAT belgeleri yüklenemedi.');
      return false;
    } finally {
      setLoadingReqDoc(false);
    }
  }, []);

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

  const summaryWarehouseCodes = useMemo(() => {
    const ids = [
      ...new Set(
        linesForSubmit.map((l) => l.warehouse_id?.trim()).filter((x): x is string => Boolean(x)),
      ),
    ];
    if (!ids.length) return '—';
    return ids
      .map((id) => {
        const w = warehouses.find((x) => x.id === id);
        return w?.code?.trim() || id.replace(/-/g, '').slice(0, 8).toUpperCase();
      })
      .join(', ');
  }, [linesForSubmit, warehouses]);

  const validationChecks = useMemo(() => {
    const hasBranch = Boolean(branchId.trim());
    const lineWarehousesOk = linesForSubmit.every((l) => Boolean(l.warehouse_id?.trim()));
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
    const hasSatSelected = satIdsForBanner.length > 0;
    return {
      hasSatSelected,
      hasBranch,
      lineWarehousesOk,
      hasSupplier,
      hasLines,
      hasOrderDate,
      qtyOk,
      priceOk,
      currencyOk,
    };
  }, [branchId, partnerId, linesForSubmit, currencyOk, orderDate, viewingSavedPoId, satIdsForBanner.length]);

  const stepActive = useMemo(() => {
    if (!viewingSavedPoId && !validationChecks.hasSatSelected) return 1;
    if (
      !validationChecks.hasBranch ||
      !validationChecks.hasSupplier ||
      !validationChecks.currencyOk ||
      !validationChecks.hasOrderDate
    )
      return 1;
    if (
      !validationChecks.hasLines ||
      !validationChecks.qtyOk ||
      !validationChecks.priceOk ||
      !validationChecks.lineWarehousesOk
    )
      return 2;
    return 3;
  }, [validationChecks]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (viewingSavedPoId) return;
    setFormError('');
    setOrderDocSuccess(null);
    if (satIdsForBanner.length === 0) {
      setFormError('Önce en az bir onaylı talep (SAT) seçmelisiniz.');
      return;
    }
    if (!branchId.trim()) {
      setFormError('Şube seçimi zorunludur.');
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
        warehouse_id: l.warehouse_id.trim(),
      };
    });
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır girin (malzeme ve birim seçili).');
      return;
    }
    for (const pl of payloadLines) {
      if (!pl.warehouse_id?.trim()) {
        setFormError('Her sipariş satırı için teslimat deposu seçilmelidir.');
        return;
      }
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
      warehouse_id: pl.warehouse_id,
    }));
    setSubmitting(true);
    try {
      const created = await createPurchaseOrder({
        partner_id: partnerId,
        order_date: orderDate,
        currency_code: cur,
        document_no: null,
        reference_no: null,
        purchase_requisition_id: selectedReqId || null,
        branch_id: branchId.trim(),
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
    for (const doc of comparisonPrDocs) {
      for (const ln of doc.lines ?? []) {
        m.set(ln.id, ln);
      }
    }
    return m;
  }, [comparisonPrDocs]);

  const savedPoVersusTalep = useMemo(() => {
    if (!poViewOnly || comparisonPrDocs.length === 0) return null;
    let talepDisi = 0;
    let miktarFarki = 0;
    let fiyatFarki = 0;
    let depoFarki = 0;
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
      const whPr = prLineWarehouseNorm(prLn.warehouse_id);
      const whPo = prLineWarehouseNorm(line.warehouse_id);
      const whDiff = whPr !== '' && whPo !== '' && whPr !== whPo;
      if (qtyDiff) miktarFarki++;
      if (priceDiff) fiyatFarki++;
      if (matDiff) malzemeBirimFarki++;
      if (whDiff) depoFarki++;
    }
    const uyumsuz =
      talepDisi > 0 || miktarFarki > 0 || fiyatFarki > 0 || malzemeBirimFarki > 0 || depoFarki > 0;
    return { uyumsuz, talepDisi, miktarFarki, fiyatFarki, malzemeBirimFarki, depoFarki };
  }, [poViewOnly, comparisonPrDocs.length, lines, prLineById]);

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
                Önce onaylı talepten (SAT) seçim yapın; ardından şube, tedarikçi ve kalemleri tamamlayın.{' '}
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

      <div className="pr-stepper" data-active-step={stepActive} aria-hidden>
        {(
          [
            {
              n: 1,
              label: 'Üst bilgiler',
              desc: 'Onaylı talep (SAT), şube, tedarikçi, tarihler ve para birimi',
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
            <div className="min-w-0">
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
        <form ref={formRef} onSubmit={onSubmit} className="pr-form-layout pr-sas-form-layout">
          <div>
            <div className="pr-card pr-sas-belge-card">
              <div className="pr-card-hd pr-sas-belge-card-hd">
                <div className="pr-card-title pr-sas-belge-card-title">
                  <span className="pr-card-num">1</span>
                  <div className="min-w-0">
                    <span className="block leading-tight">Belge bilgileri</span>
                    <span className="mt-0.5 block text-[11px] font-medium leading-snug text-[var(--pr-ink-3)]">
                      {poViewOnly ? (
                        <>
                          Kayıtlı sipariş salt okunur. Talep bağlantısı ve satır özetleri izlenebilirlik içindir.
                        </>
                      ) : (
                        <>
                          Onaylı SAT seçimi zorunlu; ardından şube, tedarikçi, tarih ve para birimi düzenlenir. Teslimat
                          deposu satır bazındadır.
                        </>
                      )}
                    </span>
                  </div>
                </div>
                <span className="pr-card-hint pr-sas-belge-card-hint shrink-0">Genel bilgiler</span>
              </div>
              <div className="pr-card-body pr-sas-belge-card-body space-y-5">
                <div className="grid grid-cols-1 gap-x-4 gap-y-4 lg:grid-cols-6">
                  <div className="pr-talep-field min-w-0 lg:col-span-3">
                    <div className="space-y-2">
                    <ProcurementMultiBelgePickTrigger
                      chipPlacement="beside"
                      density="compact"
                      label={
                        <span className="flex items-center gap-1 font-semibold leading-tight">
                          <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                          Talepler (SAT)
                        </span>
                      }
                      pickerDisabled={loadingReqDoc || poViewOnly || loadingReqList || approvedReqs.length === 0}
                      disabledHint={
                        !poViewOnly && approvedReqs.length === 0 && !loadingReqList
                          ? 'Onaylı SAT listesi boş. Talep listesinde onaylı belge olduğundan emin olun.'
                          : undefined
                      }
                      onOpenPicker={poViewOnly ? () => undefined : openSatPicker}
                      badgeLabelShort="Seç"
                      buttonTitle={
                        poViewOnly
                          ? satBannerChips.length > 0
                            ? `${satBannerChips.length} talep`
                            : 'Bağlı talep yok'
                          : satBannerChips.length > 0
                            ? `${satBannerChips.length} talep`
                            : 'SAT seç'
                      }
                      buttonSubtitle={
                        poViewOnly ? 'Kayıtlı sipariş — talepler salt okunur.' : 'Modalda arayıp işaretleyin.'
                      }
                      chips={satBannerChips}
                      onRemoveChip={poViewOnly || loadingReqDoc ? undefined : removeSatBannerChip}
                      removeDisabled={loadingReqDoc}
                      footerHelp={
                        poViewOnly
                          ? undefined
                          : 'Birden fazla uyumlu SAT tek siparişte birleştirilebilir; tedarikçi ve para birimi buradan seçilir.'
                      }
                    />
                    {satIdsForBanner.length > 0 && !poViewOnly ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--pr-line)]/80 pt-2">
                        <button type="button" className="pr-btn pr-btn-outline pr-btn-sm" onClick={clearRequisition}>
                          Bağlantıları kaldır
                        </button>
                      </div>
                    ) : null}
                    {!poViewOnly && approvedReqs.length === 0 && !loadingReqList ? (
                      <p className="text-xs text-[var(--pr-amber)]">
                        Onaylı SAT bulunmuyor.{' '}
                        <Link
                          href={PROCUREMENT_TALEP_LISTE_HREF}
                          className="font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline"
                        >
                          Talep listesi
                        </Link>{' '}
                        üzerinden kontrol edin.
                      </p>
                    ) : null}
                    <p className="pr-talep-field-help text-[11px] text-[var(--pr-ink-3)]">
                      Talep satırları malzeme ve birim için temel oluşturur; miktar ve birim fiyat siparişte güncellenir.
                    </p>
                    </div>
                  </div>

                  <div className="pr-talep-field lg:col-span-3">
                    <label className="pr-field-label">
                      <span className="inline-flex items-center gap-1 leading-none">
                        <Truck className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Tedarikçi cari
                      </span>
                    </label>
                    <ProcurementSearchableSelect
                      value={partnerId}
                      onChange={setPartnerId}
                      options={supplierSelectOptions}
                      placeholder={poViewOnly ? '—' : 'Tedarikçi seçiniz (zorunlu)'}
                      searchPlaceholder="Kod, ünvan veya arama adı…"
                      disabled={loadingRefs || poViewOnly || satGateLocked}
                      debounceMs={120}
                      searchHelp="Tedarikçi kod veya unvan; net kelime büyük listelerde işe yarar."
                      presentation="modal"
                      modalTitle="Tedarikçi seçimi"
                      modalSubtitle="Siparişin tedarikçi cari kartını kod, unvan veya arama adı ile bulun."
                      aria-label="Tedarikçi"
                      className="w-full min-w-0"
                      emptyContent="Tedarikçi cari kaydı bulunamadı. Cari tanımlarını kontrol edin."
                    />
                    <SupplierVoucherBalancePanel partnerId={partnerId} procShell />
                  </div>

                  <div className="pr-talep-field lg:col-span-2">
                    <label className="pr-field-label">Belge tarihi</label>
                    <input
                      type="date"
                      className={cn(inputClass, 'pr-inp pr-inp-elevate w-full min-w-0 min-h-9')}
                      value={orderDate}
                      onChange={(e) => setOrderDate(e.target.value)}
                      required
                      disabled={poViewOnly || satGateLocked}
                    />
                    <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                      Belgenin efektif tarihi.
                    </p>
                  </div>
                  <div className="pr-talep-field lg:col-span-2">
                    <label className="pr-field-label">Kayıt tarihi</label>
                    <input
                      type="date"
                      className={cn(inputClass, 'pr-inp pr-inp-elevate w-full min-w-0 min-h-9')}
                      value={recordCreatedAt}
                      readOnly
                      disabled
                      aria-readonly
                    />
                    <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                      Otomatik (değiştirilemez).
                    </p>
                  </div>
                  <div className="pr-talep-field lg:col-span-2">
                    <label className="pr-field-label">Para birimi</label>
                    <input
                      className={cn(
                        inputClass,
                        'pr-inp pr-inp-elevate w-full min-w-0 min-h-9 uppercase tracking-wider tabular-nums',
                      )}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                      maxLength={3}
                      placeholder="TRY"
                      disabled={poViewOnly || satGateLocked}
                      aria-label="Para birimi kodu"
                    />
                    {!currencyOk && currency.trim() ? (
                      <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-amber)]">
                        Üç harfli kod giriniz (ör. TRY).
                      </p>
                    ) : (
                      <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                        Sipariş ve tutarların döviz kodu.
                      </p>
                    )}
                  </div>

                  <div className="pr-talep-field lg:col-span-2">
                    <label className="pr-field-label">
                      <span className="inline-flex items-center gap-1 leading-none">
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Şube
                      </span>
                    </label>
                    <ProcurementSearchableSelect
                      value={branchId}
                      onChange={setBranchId}
                      options={branchPoOptions}
                      placeholder={poViewOnly ? '—' : 'Şube seçiniz (zorunlu)'}
                      searchPlaceholder="Şube kodu veya adı…"
                      searchHelp="Şube kodu veya adı."
                      disabled={loadingRefs || poViewOnly || satGateLocked}
                      presentation="modal"
                      modalTitle="Şube seçimi"
                      modalSubtitle={
                        poViewOnly ? 'Kayıtlı sipariş şubesi' : 'Siparişin muhasebe şubesini arayın ve seçin.'
                      }
                      aria-label="Muhasebe şubesi"
                      className="w-full min-w-0"
                    />
                    <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                      {poViewOnly
                        ? 'Depolar satır bazında kayıtlıdır; özet için kalemlere bakın.'
                        : 'Teslimat deposu satırda seçilir; malzeme listesi şube ve satır deposuna göre süzülür.'}
                    </p>
                  </div>
                </div>


                {loadingReqDoc ? (
                  <p className="flex items-center gap-1 text-[11px] text-[var(--pr-ink-3)]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Talep bilgileri yüklenmektedir…
                  </p>
                ) : null}

                {!poViewOnly && satGateLocked ? (
                  <p className="text-[11px] text-[var(--pr-ink-3)]">
                    <span className="font-medium text-[var(--pr-ink-2)]">SAT zorunlu:</span> Önce üstteki alandan en az bir
                    onaylı talep (SAT) seçin. Seçim yapılmadan şube, tedarikçi, tarihler, para birimi ve sipariş kalemleri
                    düzenlenemez.
                  </p>
                ) : null}

                {poViewOnly && referenceNo.trim() ? (
                  <p className="text-[11px] text-[var(--pr-ink-3)]">
                    <span className="font-semibold text-[var(--pr-ink-2)]">Kayıtlı referans:</span>{' '}
                    <span className="pr-mono text-[var(--pr-ink)]">{referenceNo.trim()}</span>
                  </p>
                ) : null}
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
                  Şube belge başlığındadır; teslimat deposu satır bazındadır. Talebe bağlı değilken eklediğiniz satırlar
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
              {poViewOnly && satIdsForBanner.length > 0 ? (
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
                              savedPoVersusTalep.malzemeBirimFarki ||
                              savedPoVersusTalep.depoFarki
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
                          {savedPoVersusTalep.depoFarki ? (
                            <span className="ml-1">{savedPoVersusTalep.depoFarki} satırda teslimat deposu farkı;</span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-[var(--pr-ink-2)]">
                      Sipariş satırları, yüklenen talep ile malzeme, birim, miktar, birim fiyat ve teslimat deposu
                      açısından eşleşiyor.
                    </p>
                  )}
                </div>
              ) : null}
              <div className="pr-card-body border-t-0 p-0">
                <div className="flex min-h-0 flex-col overflow-hidden">
                  <div className="sticky top-0 z-[1] flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--pr-line)] bg-[var(--pr-paper)] px-4 py-2 shadow-[0_1px_0_0_rgba(15,23,42,0.04)]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <p className="text-[11px] font-semibold tabular-nums text-[var(--pr-ink-3)]">
                        Kalemler: <span>{lines.length}</span>
                      </p>
                      {lines.length > 0 ? (
                        <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900">
                          {lines.length} kalem · tablo içinde kaydır
                        </span>
                      ) : null}
                    </div>
                    {!poViewOnly ? (
                      <button
                        type="button"
                        className="pr-btn pr-btn-outline pr-btn-sm"
                        onClick={addLine}
                        disabled={satGateLocked}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Satır ekle
                      </button>
                    ) : null}
                  </div>
                  <div className="border-b border-[var(--pr-line)] bg-[var(--pr-white)]">
                    <div className="pr-iade-tbl-wrap pr-mak-tbl-wrap overflow-auto px-2 py-3 sm:px-3">
                      {lines.length > 8 ? (
                        <div className="sticky top-0 z-[4] mb-2 rounded-xl border border-sky-200 bg-sky-50/95 px-3 py-2 text-[12px] font-semibold text-sky-950 shadow-sm">
                          Bu alanda {lines.length} sipariş kalemi var. Kalemleri görmek için tablo içinde kaydırın; sayfa sabit
                          kalır.
                        </div>
                      ) : null}
                      <table className="pr-iade-tbl pr-mak-kalem-tbl pr-sas-kalem-tbl">
                        <colgroup>
                          <col className="pr-iade-c-no" />
                          <col className="pr-iade-c-mat" />
                          <col className="pr-mak-c-wh" />
                          <col className="pr-iade-c-uom" />
                          <col className="pr-iade-c-qty" />
                          <col className="pr-iade-c-money" />
                          <col className="pr-iade-c-total" />
                          <col className="pr-mak-c-act" />
                        </colgroup>
                        <thead>
                          <tr>
                            <th className="text-center">#</th>
                            <th className="text-left">Malzeme</th>
                            <th className="text-left">Teslimat deposu</th>
                            <th className="text-center" title="Ölçü birimi">
                              Birim
                            </th>
                            <th className="pr-iade-th-grp text-right">Miktar</th>
                            <th className="text-right">B. fiyat</th>
                            <th className="pr-iade-th-total text-right">Satır toplam</th>
                            <th className="text-center">
                              <span className="sr-only">Satır işlemleri</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {lines.flatMap((line, index) => {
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
                    const talepWhRaw = !poViewOnly
                      ? (line.requisition_warehouse_id ?? '').trim()
                      : (prLn?.warehouse_id ?? '').trim();
                    const talepWhNorm = prLineWarehouseNorm(talepWhRaw);
                    const orderWhNorm = prLineWarehouseNorm(line.warehouse_id);
                    const warehouseDiffersFromReq =
                      Boolean(pid) &&
                      talepWhNorm !== '' &&
                      orderWhNorm !== '' &&
                      talepWhNorm !== orderWhNorm;
                    const materialDiffersFromTalep =
                      poViewOnly &&
                      prLn != null &&
                      (line.material_id !== prLn.material_id ||
                        line.unit_of_measure_id !== prLn.unit_of_measure_id);
                    const rowSapmaHighlight =
                      poViewOnly &&
                      satIdsForBanner.length > 0 &&
                      Boolean(line.material_id && line.unit_of_measure_id) &&
                      ((!pid && !comparisonPrLoading) ||
                        qtyDiffersFromReq ||
                        priceDiffersFromReq ||
                        warehouseDiffersFromReq ||
                        materialDiffersFromTalep ||
                        (pid && comparisonPrDocs.length > 0 && !comparisonPrLoading && !prLn));
                    const maxRefAmt =
                      line.requisition_qty != null &&
                      line.requisition_unit_price != null &&
                      Number.isFinite(line.requisition_unit_price)
                        ? line.requisition_qty * line.requisition_unit_price
                        : null;
                    const sasRowInp = cn(
                      inputClass,
                      'pr-inp pr-iade-input h-8 min-h-0 w-full min-w-0 max-w-full tabular-nums text-[12px] font-semibold',
                    );
                    const lt =
                      line.material_id && line.unit_of_measure_id
                        ? lineTotal(line.ordered_quantity, line.unit_price)
                        : null;
                    const metaTdCls = cn(
                      'border-b border-[var(--pr-line)] bg-[var(--pr-paper)]/95 p-0 align-top',
                      rowSapmaHighlight &&
                        'bg-amber-50/65 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.45)] dark:bg-amber-950/20',
                    );
                    return [
                      <tr key={`${line.key}-meta`}>
                        <td colSpan={8} className={metaTdCls}>
                          <div className="px-2 py-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold leading-snug text-[var(--pr-ink-2)] sm:text-[11px]">
                                <ShoppingCart className="h-3 w-3 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                                {line.purchase_requisition_line_id ? (
                                  poViewOnly && satIdsForBanner.length > 0 ? (
                                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-semibold">
                                      {comparisonPrLoading ? (
                                        <span className="font-normal text-[var(--pr-ink-3)]">
                                          Talep ile karşılaştırılıyor…
                                        </span>
                                      ) : comparisonPrDocs.length === 0 ? (
                                        <span className="font-normal text-[var(--pr-ink-3)]">
                                          Talep belgesi yüklenemedi veya bağlı talep kimliği yok.
                                        </span>
                                      ) : !prLn || !prBaseSnap ? (
                                        <span className="font-normal text-[var(--pr-ink-3)]">
                                          Talep satırı eşlemesi bulunamadı
                                        </span>
                                      ) : (
                                        <>
                                          <span className="tabular-nums font-normal text-[var(--pr-ink-3)]">
                                            Talep satırı {prLn.line_no}: talepte{' '}
                                            {baselineQty != null
                                              ? baselineQty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })
                                              : '—'}{' '}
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
                                          {warehouseDiffersFromReq ? (
                                            <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                              Siparişte depo farklı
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
                                    <span className="tabular-nums text-[var(--pr-ink-3)]">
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
                                      {warehouseDiffersFromReq ? (
                                        <span className="rounded bg-[var(--pr-amber)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)]">
                                          Talep deposundan farklı
                                        </span>
                                      ) : null}
                                    </span>
                                  )
                                ) : poViewOnly ? (
                                  <span className="rounded bg-[var(--pr-amber)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)] sm:text-[11px]">
                                    Talep dışı ek satır
                                  </span>
                                ) : selectedReqId ? (
                                  <span className="rounded bg-[var(--pr-amber)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--pr-amber)] sm:text-[11px]">
                                    Talep dışı satır
                                  </span>
                                ) : (
                                  <span className="text-[var(--pr-ink-3)]">Serbest satır</span>
                                )}
                              </div>
                            </div>
                            {line.purchase_requisition_line_id && !poViewOnly ? (
                              <p className="mt-1 text-[10px] leading-snug text-[var(--pr-ink-3)]">
                                Malzeme/birim talepten gelir; miktar ve birim fiyat tedarik anlaşmasına göre değişebilir.
                                Talepten sapma varsa kayıt öncesi onay gerekebilir.
                              </p>
                            ) : null}
                            {(qtyDiffersFromReq ||
                              priceDiffersFromReq ||
                              warehouseDiffersFromReq ||
                              materialDiffersFromTalep) ? (
                              <p className="mt-1 rounded-md border border-amber-200/70 bg-amber-50/70 px-2 py-1 text-[10px] font-medium leading-snug text-amber-950">
                                Dikkat: talep ile tam örtüşmüyor.
                                {qtyDiffersFromReq && baselineQty != null ? (
                                  <>
                                    {' '}
                                    Talepte {baselineQty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })} miktar;
                                    siparişte farklı.
                                  </>
                                ) : null}
                                {priceDiffersFromReq ? (
                                  <>
                                    {' '}
                                    Birim fiyat talepten farklı
                                    {baselinePrice != null
                                      ? ` (talep ${baselinePrice.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${displayCurrency}).`
                                      : '.'}
                                  </>
                                ) : null}
                                {warehouseDiffersFromReq && talepWhRaw ? (
                                  <>
                                    {' '}
                                    Talep deposu:{' '}
                                    <span className="font-semibold">{warehouseLineLabel(talepWhRaw, warehouses)}</span>.
                                  </>
                                ) : null}
                                {materialDiffersFromTalep && prLn ? (
                                  <> Sipariş malzeme/birim talep satırı {prLn.line_no} ile uyumsuz.</>
                                ) : null}{' '}
                                Bilgilendirme.
                              </p>
                            ) : null}
                          </div>
                        </td>
                      </tr>,
                      <tr key={`${line.key}-fld`} className={cn(rowSapmaHighlight && '[&>td]:bg-amber-50/35')}>
                        <td className="text-center text-[12px] font-semibold tabular-nums text-[var(--pr-ink-3)]">
                          {index + 1}
                        </td>
                        <td className="align-middle pr-mak-td-clip min-w-0">
                          <ProcurementSearchableSelect
                            key={`po-mat-${branchId}-${line.warehouse_id}-${line.key}`}
                            value={line.material_id}
                            onChange={(v) => updateLine(line.key, { material_id: v })}
                            options={materialPoOptionsByLineKey.get(line.key) ?? []}
                            placeholder="Malzeme seçiniz"
                            searchPlaceholder="Malzeme no, ad veya tür…"
                            disabled={poViewOnly || prLineLocked || loadingRefs || satGateLocked}
                            allowEmpty
                            emptyLabel="Malzeme seçilmedi"
                            debounceMs={120}
                            searchHelp="No, ad veya tür yazın; kısa metin tercih edin."
                            presentation="modal"
                            modalTitle="Sipariş satırı malzeme"
                            modalSubtitle={purchaseOrderMaterialModalSubtitle}
                            triggerAppearance="picker"
                            aria-label="Sipariş satırı malzeme"
                            compact
                            className="w-full min-w-0 max-w-full"
                          />
                        </td>
                        <td className="align-middle pr-mak-td-clip min-w-0">
                          <ProcurementSearchableSelect
                            key={`po-wh-${branchId}-${line.key}`}
                            value={line.warehouse_id}
                            onChange={(v) => updateLine(line.key, { warehouse_id: v })}
                            options={lineWarehouseOptsByKey.get(line.key) ?? []}
                            placeholder={branchId ? 'Depo seçiniz (zorunlu)' : 'Önce şube'}
                            searchPlaceholder="Depo kodu veya adı…"
                            searchHelp="Depo kodu veya adı."
                            disabled={poViewOnly || !branchId.trim() || loadingRefs || satGateLocked}
                            presentation="modal"
                            modalTitle="Satır teslimat deposu"
                            modalSubtitle="Seçili şubeye bağlı depolar listelenir."
                            triggerAppearance="picker"
                            aria-label="Sipariş satırı teslimat deposu"
                            className="w-full min-w-0"
                            compact
                          />
                          {pid ? (
                            <p
                              className="mt-0.5 truncate text-[10px] leading-tight text-[var(--pr-ink-3)]"
                              title={
                                talepWhRaw
                                  ? `Talep deposu: ${warehouseLineLabel(talepWhRaw, warehouses)}${warehouseDiffersFromReq ? ' · Sipariş deposu farklı.' : ''}`
                                  : comparisonPrLoading
                                    ? 'Talep deposu bilgisi yükleniyor…'
                                    : !prLn
                                      ? 'Talep satırı yüklenen taleplerde bulunamadı.'
                                      : 'Talep satırında teslimat deposu tanımlı değil.'
                              }
                            >
                              {warehouseDiffersFromReq ? (
                                <span className="font-semibold text-[var(--pr-amber)]">Depo farklı · </span>
                              ) : null}
                              {talepWhRaw ? (
                                <>
                                  <span className="font-semibold text-[var(--pr-ink-2)]">Talep:</span>{' '}
                                  {warehouseLineLabel(talepWhRaw, warehouses)}
                                </>
                              ) : comparisonPrLoading ? (
                                'Talep deposu…'
                              ) : !prLn ? (
                                'Talep satırı eşleşmedi.'
                              ) : (
                                'Talep deposu tanımsız.'
                              )}
                            </p>
                          ) : null}
                        </td>
                        <td className="align-middle min-w-0 pr-sas-td-uom">
                          <ProcurementSearchableSelect
                            value={line.unit_of_measure_id}
                            onChange={(v) => updateLine(line.key, { unit_of_measure_id: v })}
                            options={unitPoSelectOptions}
                            placeholder="Birim seçiniz"
                            searchPlaceholder="Birim kodu veya adı…"
                            disabled={poViewOnly || prLineLocked || satGateLocked}
                            allowEmpty
                            emptyLabel="—"
                            debounceMs={80}
                            searchHelp="Kod veya ad; malzeme seçildikten sonra kontrol edin."
                            presentation="modal"
                            modalTitle="Ölçü birimi"
                            modalSubtitle="Sipariş satırında kullanılacak ölçü birimini arayın."
                            triggerAppearance="picker"
                            aria-label="Sipariş satırı ölçü birimi"
                            className="w-full min-w-[4.75rem]"
                            compact
                          />
                        </td>
                        <td className="pr-iade-td-grp text-right align-middle">
                          <input
                            type="text"
                            inputMode="decimal"
                            className={cn(sasRowInp, 'text-right')}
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
                            aria-label={`Sipariş satırı ${index + 1} miktarı`}
                            disabled={poViewOnly || satGateLocked}
                          />
                        </td>
                        <td className="align-middle">
                          <input
                            type="text"
                            inputMode="decimal"
                            className={cn(sasRowInp, 'text-right')}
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
                            aria-label={`Sipariş satırı ${index + 1} birim fiyat`}
                            disabled={poViewOnly || satGateLocked}
                          />
                        </td>
                        <td className="pr-iade-td-total text-right align-middle text-[13px] font-semibold tabular-nums text-[var(--pr-blue)]">
                          {lt != null ? (
                            displayCurrency === 'TRY' ? (
                              <>₺{formatMoneyDisplayTr(lt)}</>
                            ) : (
                              <>
                                {formatMoneyDisplayTr(lt)} {displayCurrency}
                              </>
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="text-center align-middle px-1">
                          {!poViewOnly ? (
                            <button
                              type="button"
                              title="Satırı sil"
                              className={cn(
                                'inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:opacity-40',
                                'text-[var(--pr-ink-3)] hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)]',
                              )}
                              onClick={() => removeLine(line.key)}
                              disabled={lines.length <= 1 || satGateLocked}
                              aria-label="Sipariş satırını sil"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </td>
                      </tr>,
                    ];
                  })}
                        </tbody>
                      </table>
                    </div>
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
                      !validationChecks.hasSatSelected ||
                      !validationChecks.hasBranch ||
                      !validationChecks.lineWarehousesOk ||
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

          <aside className="pr-side-panel pr-mak-side-panel w-full min-w-0" aria-label="Özet ve kontroller">
            <ProcurementBelgeFiscalBlock belgeValue={documentNo} isUnassigned={!documentNo.trim()} />
            <div className="pr-mak-summary-card">
              <div className="pr-mak-summary-card-hd">
                <div className="pr-mak-summary-card-hd-icon" aria-hidden>
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                </div>
                <p className="pr-mak-summary-card-hd-title">Sipariş özeti</p>
              </div>
              <div className="pr-mak-summary-card-body">
                <div className="pr-summary-total-val pr-mono">
                  {displayCurrency === 'TRY'
                    ? `₺${formatMoneyDisplayTr(estimatedTotal)}`
                    : `${formatMoneyDisplayTr(estimatedTotal)} ${displayCurrency}`}
                </div>
                <div className="pr-summary-label">
                  Tahmini tutar (KDV hariç; birim fiyat ve miktar üzerinden)
                </div>
                <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[11.5px] leading-snug">
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0 text-[var(--pr-ink-3)]">Şube</span>
                    <span className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)] break-words">
                      {branchId ? branchById.get(branchId)?.code ?? '—' : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0 text-[var(--pr-ink-3)]" title="Geçerli satırlardaki teslimat depoları">
                      Depolar (satır)
                    </span>
                    <span
                      className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)] break-words"
                      title={summaryWarehouseCodes}
                    >
                      {summaryWarehouseCodes}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0 text-[var(--pr-ink-3)]">Tedarikçi</span>
                    <span className="min-w-0 text-right font-semibold text-[var(--pr-ink-2)] break-words">
                      {partnerId ? suppliers.find((p) => p.id === partnerId)?.code ?? '—' : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0 text-[var(--pr-ink-3)]" title="Bir önceki adım: talep (SAT)">
                      Talep
                    </span>
                    <span className="min-w-0 text-right font-semibold tabular-nums text-[var(--pr-ink-2)] break-words">
                      {selectedTalepDocLabel}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Kalem satırları</span>
                    <span
                      className={cn(
                        'text-right font-semibold tabular-nums',
                        lines.length >= 2 &&
                          'rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-950 ring-1 ring-sky-200/80',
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
            </div>
            <div className="pr-mak-summary-card">
              <div className="pr-mak-summary-card-hd">
                <div className="pr-mak-summary-card-hd-icon" aria-hidden>
                  <ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />
                </div>
                <p className="pr-mak-summary-card-hd-title">Kontrol listesi</p>
              </div>
              <div className="pr-mak-summary-card-body pt-2">
                {[
                  { ok: validationChecks.hasSatSelected, label: 'Onaylı talep (SAT) seçildi' },
                  { ok: validationChecks.hasBranch, label: 'Şube belirlendi' },
                  { ok: validationChecks.lineWarehousesOk, label: 'Her kaleme teslimat deposu seçildi' },
                  { ok: validationChecks.hasSupplier, label: 'Tedarikçi belirlendi' },
                  { ok: validationChecks.hasOrderDate, label: 'Belge tarihi uygun' },
                  { ok: validationChecks.currencyOk, label: 'Para birimi uygun' },
                  { ok: validationChecks.hasLines, label: 'En az bir kalem var' },
                  { ok: validationChecks.qtyOk, label: 'Her kalemde miktar zorunlu (>0)' },
                  { ok: validationChecks.priceOk, label: 'Her kalemde birim fiyat zorunlu' },
                ].map((row) => (
                  <div key={row.label} className="pr-check-item">
                    <div className={cn('pr-check-icon', row.ok ? 'pr-ci-ok' : 'pr-ci-no')}>
                      {row.ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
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
        description="Satırları işaretleyin. Aynı şubedeki onaylı talepler tek siparişte birleştirilebilir; tedarikçi sipariş formundan seçilir. Çoklu seçim depoya göre süzülmez — teslimat deposu kalem bazında talepten gelir."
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
              const depoLbl = formatPrWarehouseCodesSummary(r, warehouses);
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
                  tertiary={`${r.request_date ?? '—'} · ${depoLbl}`}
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
