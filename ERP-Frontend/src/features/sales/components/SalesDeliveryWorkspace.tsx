'use client';

import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Package,
  Pencil,
  RefreshCw,
  Search,
  TriangleAlert,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import MessageDialog from '@/components/ui/MessageDialog';

import { getPartner, getPartners, getPartnerVoucherBalanceSummary } from '@/features/partners/services/partnerApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import {
  getSalesDelivery,
  getSalesOrder,
  listSalesDeliveries,
  listSalesOrdersFlowSummary,
  patchSalesDelivery,
  postSalesDelivery,
  type SalesDeliveryDetailResponse,
  type SalesDeliveryListItem,
  type SalesDeliveryTransportMethod,
  type SalesOrderFlowSummaryItem,
  type SalesOrderHeaderResponse,
  type SalesOrderLineResponse,
} from '@/features/sales/services/salesApi';
import { findFlowSummaryByOrderId, findLocalQuoteForOrder } from '@/features/sales/utils/salesFlowDocumentResolve';
import { SalesOrderDeliverySearchHelpDialog } from '@/features/sales/components/SalesOrderDeliverySearchHelpDialog';
import {
  DELIVERY_LIST_ORDER_STATUS,
  deliveryInputLines,
  isPackageComponentOfRoot,
  openDeliveryQty,
  orderDeliveryFullyComplete,
  orderFlowSummaryEligibleForDeliveryPicker,
} from '@/features/sales/utils/salesOrderDeliveryComplete';
import { loadQuoteIndex } from '@/features/sales/utils/quoteStorage';
import { parseSalesDecimal } from '@/features/sales/utils/salesTotals';
import { salesOrderLinesDisplayTree, visibleSalesOrderTreeRows } from '@/features/sales/utils/salesOrderLineTree';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getMaterial } from '@/features/materials/services/materialApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { getBomTree, listBomsByMaterial } from '@/features/bom/services/bomApi';
import type { BomTreeNode, MaterialResponse, PartnerAddressDto, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesFlowLinks, type SalesFlowNavMode } from '@/features/sales/components/workspace/SalesFlowLinks';
import { PartnerInsightCard } from '@/features/sales/components/workspace/PartnerInsightCard';
import { SummaryCard } from '@/features/sales/components/workspace/SummaryCard';
import { SalesViewBannerStack } from '@/features/sales/components/workspace/SalesViewBannerStack';
import {
  SalesFlowActionPopup,
  type SalesFlowPopupAction,
} from '@/features/sales/components/workspace/SalesFlowActionPopup';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import {
  SalesFooterListLink,
  SalesFooterMetric,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SALES_VIEW_TABLE_CLASS } from '@/features/sales/components/workspace/salesViewLineTableClasses';

type LineBomState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error'; message?: string }
  | { status: 'dynamic'; message: string }
  | { status: 'tree'; tree: BomTreeNode; bomCode: string };

/** Mockup (asset_05) Field/Card stilleri — Teklif/Sipariş ile birebir */
const qField =
  'h-9 w-full rounded-lg border border-border bg-[#f1f5f9] px-3 text-[13px] text-text-heading shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] outline-none transition-[border,box-shadow,background] focus:border-primary/50 focus:bg-white focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[11px] font-medium tracking-[0.02em] text-text-body';
const qCard = 'overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]';
const qCardHead = 'flex items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3';
const qCardHeadTitle = 'text-[13.5px] font-semibold text-text-heading';
const qCardSub = 'text-[11px] text-text-muted';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Stok / KPi: paket kökü hariç (hareket bileşenlerde). */
function stockTrackedOrderLines(order: SalesOrderHeaderResponse): SalesOrderLineResponse[] {
  return order.lines.filter((l) => l.line_kind !== 'PACKAGE_ROOT');
}

/** Paket üst biriminde, bileşen faturalarından türetilen faturalanan paket adedi (min oran). */
function rootPackageInvoicedEquivalent(root: SalesOrderLineResponse, order: SalesOrderHeaderResponse): number {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0) return 0;
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  if (!children.length) return 0;
  let m = Infinity;
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    const equiv = (Number(ch.invoiced_quantity) * rq) / cq;
    m = Math.min(m, equiv);
  }
  return m === Infinity ? 0 : m;
}

function formatAddress(a: PartnerAddressDto): string {
  const parts = [a.line1, a.line2, a.neighborhood, a.district, a.city, a.postal_code, a.country].filter(
    (x) => x != null && String(x).trim() !== '',
  );
  return `${a.label}: ${parts.join(', ')}`;
}

function defaultOrderLabel(order: SalesOrderHeaderResponse): string {
  const no = order.document_no ?? order.id.slice(0, 8);
  return `${no} — ${order.partner_id.slice(0, 8)}`;
}

function partnerDisplayName(p: PartnerResponse): string {
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return person || p.code;
}

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function orderLineUnitCode(ln: SalesOrderLineResponse, units: UnitOfMeasureResponse[]): string {
  const u = units.find((x) => x.id === ln.unit_of_measure_id);
  return u?.code?.trim() || '—';
}

function parseQty(raw: string): number {
  // Locale-aware: "1.500,00" → 1500 (naif replace binlik noktayı temizlemez → NaN/yanlış miktar).
  return parseSalesDecimal(raw) ?? 0;
}

/** Pozitif sayı veya boş → API için null */
function parseOptionalMetric(raw: string): number | null {
  const n = parseSalesDecimal(raw);
  if (n == null || n < 0) return null;
  return n;
}

type TransportMethod = SalesDeliveryTransportMethod;

const TRANSPORT_CARDS: { id: TransportMethod; label: string; hint: string }[] = [
  { id: 'OWN_VEHICLE', label: 'Kendi aracımız', hint: 'Şirket aracı' },
  { id: 'CARGO_COMPANY', label: 'Kargo firması', hint: 'Üçüncü parti' },
  { id: 'CUSTOMER_PICKUP', label: 'Müşteri teslim alır', hint: 'Depodan alım' },
];

const VEHICLE_TYPE_OPTIONS = ['Kamyonet', 'Kamyon', 'Tır', 'Panelvan', 'Diğer'];

function transportMethodLabel(id: TransportMethod): string {
  return TRANSPORT_CARDS.find((x) => x.id === id)?.label ?? id;
}

function normalizeTransportForForm(raw: string | null | undefined): '' | TransportMethod {
  if (!raw) return '';
  const u = raw.toUpperCase();
  if (u === 'OWN_VEHICLE' || u === 'CARGO_COMPANY' || u === 'CUSTOMER_PICKUP') return u as TransportMethod;
  return '';
}

function recordTransportLabel(raw: string | null | undefined): string {
  const n = normalizeTransportForForm(raw);
  return n ? transportMethodLabel(n) : raw?.trim() ? raw : '—';
}

function decimalStrFromApi(v: string | null | undefined): string {
  if (v == null || v === '') return '';
  return String(v);
}

function parseOptionalDecimalInput(raw: string): number | null {
  return parseSalesDecimal(raw);
}

/** API ISO → datetime-local input */
function datetimeLocalFromIso(raw: string | null | undefined): string {
  if (!raw?.trim()) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** datetime-local → API ISO (UTC) */
function isoFromDatetimeLocal(local: string): string | null {
  const t = local.trim();
  if (!t) return null;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function formatEstimatedArrivalDisplay(raw: string | null | undefined): string {
  if (!raw?.trim()) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SalesDeliveryWorkspace() {
  const canView = true;
  const canPost = true;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryOrderId = useMemo(() => searchParams.get('orderId')?.trim() ?? '', [searchParams]);
  const queryDeliveryId = useMemo(() => searchParams.get('deliveryId')?.trim() ?? '', [searchParams]);
  const queryRecordMode = useMemo(() => {
    const m = (searchParams.get('mode') ?? 'view').toLowerCase();
    return m === 'edit' ? 'edit' : 'view';
  }, [searchParams]);
  const returnTo = useMemo(() => searchParams.get('returnTo')?.trim() ?? '', [searchParams]);
  // "Teslimat listesine dön" her zaman doğrudan listeye gitsin (önceki sayfa/returnTo'ya değil).
  const backHref = '/dashboard/sales/teslimat-listesi';
  const returnToTeslimatSelf = useMemo(() => {
    const q = searchParams.toString();
    const base = pathname?.startsWith('/') ? pathname : '/dashboard/sales/teslimat';
    return q ? `${base}?${q}` : base;
  }, [pathname, searchParams]);

  const buildTeslimatHref = useCallback(
    (opts: { orderId: string; deliveryId?: string; mode?: 'view' | 'edit' }) => {
      const p = new URLSearchParams();
      const oid = opts.orderId.trim();
      if (oid) p.set('orderId', oid);
      if (opts.deliveryId?.trim()) p.set('deliveryId', opts.deliveryId.trim());
      if (opts.mode) p.set('mode', opts.mode);
      if (returnTo.trim()) p.set('returnTo', returnTo.trim());
      return `/dashboard/sales/teslimat?${p.toString()}`;
    },
    [returnTo],
  );

  const [orderPickerSummaries, setOrderPickerSummaries] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [allPartners, setAllPartners] = useState<PartnerResponse[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [orderId, setOrderId] = useState('');
  const [detail, setDetail] = useState<SalesOrderHeaderResponse | null>(null);
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [postedDeliveries, setPostedDeliveries] = useState<SalesDeliveryListItem[]>([]);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  const [deliveryDate, setDeliveryDate] = useState(todayIsoDate);
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [note, setNote] = useState('');
  const [transportMethod, setTransportMethod] = useState<TransportMethod>('OWN_VEHICLE');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [vehicleType, setVehicleType] = useState('Kamyonet');
  const [packageCount, setPackageCount] = useState('');
  const [grossWeightKg, setGrossWeightKg] = useState('');
  const [volumeM3, setVolumeM3] = useState('');
  const [estimatedArrivalAt, setEstimatedArrivalAt] = useState('');
  const [addressIdx, setAddressIdx] = useState<string>('');
  const [addressFreeText, setAddressFreeText] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderShOpen, setOrderShOpen] = useState(false);
  const [expandedPackages, setExpandedPackages] = useState<Record<string, boolean>>({});
  /** Alt bileşen (paket/BOM) detay paneli için: yüklenen BOM ağacı, lazy malzeme kartı ve paket/BOM tespiti. */
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});
  const [materialCardById, setMaterialCardById] = useState<Record<string, MaterialResponse>>({});
  const [materialBomPresence, setMaterialBomPresence] = useState<Record<string, boolean>>({});
  const [stockStatusOpen, setStockStatusOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [flowPopup, setFlowPopup] = useState<{ message: string; actions: SalesFlowPopupAction[] } | null>(null);

  const [recordDelivery, setRecordDelivery] = useState<SalesDeliveryDetailResponse | null>(null);
  const [recordDeliveryLoading, setRecordDeliveryLoading] = useState(false);
  const [recordDeliveryErr, setRecordDeliveryErr] = useState('');
  const [recordEditSaving, setRecordEditSaving] = useState(false);
  const [toolbarOrderFlow, setToolbarOrderFlow] = useState<SalesOrderFlowSummaryItem | null>(null);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [voucherBalance, setVoucherBalance] = useState<{
    borc: string;
    alacak: string;
    bakiye: string;
  } | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const [recordEditForm, setRecordEditForm] = useState({
    delivery_date: '',
    document_no: '',
    reference_no: '',
    note: '',
    ship_to_address_snapshot: '',
    transport_method: '' as '' | TransportMethod,
    driver_name: '',
    driver_phone: '',
    vehicle_plate: '',
    vehicle_type: '',
    package_count: '',
    gross_weight_kg: '',
    volume_m3: '',
    estimated_arrival_at: '',
  });

  const partnerById = useMemo(() => new Map(allPartners.map((p) => [p.id, p])), [allPartners]);
  /** Özet kartı: tam sipariş yüklenene kadar flow-summary satırı yeterli. */
  const orderSidebarMeta = useMemo(() => {
    if (!orderId) return null;
    if (detail?.id === orderId) {
      return {
        document_no: detail.document_no,
        order_date: detail.order_date,
        due_date: detail.due_date ?? null,
        partner_id: detail.partner_id,
        id: detail.id,
      };
    }
    const s = orderPickerSummaries.find((x) => x.id === orderId);
    if (!s) return null;
    return {
      document_no: s.document_no,
      order_date: s.order_date,
      due_date: s.due_date ?? null,
      partner_id: s.partner_id,
      id: s.id,
    };
  }, [orderId, detail, orderPickerSummaries]);
  const selectedOrderPartnerLabel = useMemo(() => {
    if (!orderSidebarMeta) return '—';
    const p = partnerById.get(orderSidebarMeta.partner_id);
    return p ? `${p.code} — ${partnerDisplayName(p)}` : orderSidebarMeta.partner_id.slice(0, 8);
  }, [partnerById, orderSidebarMeta]);

  const quoteRecordForToolbar = useMemo(
    () =>
      detail
        ? findLocalQuoteForOrder(loadQuoteIndex(), detail.quote_reference ?? '', detail.quote_date ?? null)
        : null,
    [detail],
  );

  useEffect(() => {
    if (!detail?.id || !detail.partner_id) {
      setToolbarOrderFlow(null);
      return;
    }
    let cancelled = false;
    void listSalesOrdersFlowSummary({ partner_id: detail.partner_id, limit: 400 }).then((rows) => {
      if (cancelled) return;
      setToolbarOrderFlow(findFlowSummaryByOrderId(rows, detail.id));
    });
    return () => {
      cancelled = true;
    };
  }, [detail?.id, detail?.partner_id]);

  const loadList = useCallback(async () => {
    if (!canView) return;
    setLoadingList(true);
    try {
      const rows = await listSalesOrdersFlowSummary({
        limit: 700,
        status: DELIVERY_LIST_ORDER_STATUS,
      });
      setOrderPickerSummaries(rows.filter(orderFlowSummaryEligibleForDeliveryPicker));
    } catch {
      setOrderPickerSummaries([]);
    } finally {
      setLoadingList(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void getPartners()
      .then(setAllPartners)
      .catch(() => setAllPartners([]));
  }, []);

  useEffect(() => {
    void listWarehouses(true).then(setWarehouses).catch(() => setWarehouses([]));
    void listUnitsOfMeasure().then(setUnits).catch(() => setUnits([]));
    void listBranches()
      .then(setBranches)
      .catch(() => setBranches([]));
  }, []);

  useEffect(() => {
    const pid = partner?.id?.trim() ?? detail?.partner_id?.trim() ?? '';
    if (!pid) {
      setVoucherBalance(null);
      setBalanceLoading(false);
      return;
    }
    let cancelled = false;
    setBalanceLoading(true);
    void getPartnerVoucherBalanceSummary(pid)
      .then((rows) => {
        if (cancelled) return;
        const hit = rows[0];
        if (hit) {
          setVoucherBalance({
            borc: hit.borc_total,
            alacak: hit.alacak_total,
            bakiye: hit.bakiye,
          });
        } else {
          setVoucherBalance({ borc: '0', alacak: '0', bakiye: '0' });
        }
      })
      .catch(() => {
        if (!cancelled) setVoucherBalance(null);
      })
      .finally(() => {
        if (!cancelled) setBalanceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [partner?.id, detail?.partner_id]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      setPartner(null);
      setPostedDeliveries([]);
      setWarehouseId('');
      setAddressIdx('');
      setAddressFreeText('');
      setQtyByLine({});
      return;
    }
    try {
      const o = await getSalesOrder(id);
      setDetail(o);
      setWarehouseId(o.warehouse_id ?? '');
      setAddressIdx('');
      setAddressFreeText('');

      try {
        const rows = await listSalesDeliveries({ sales_order_id: o.id, status: 'POSTED', limit: 200 });
        setPostedDeliveries(rows);
      } catch {
        setPostedDeliveries([]);
      }

      try {
        const p = await getPartner(o.partner_id);
        setPartner(p);
        const deliveryDefaults = p.addresses.map((a, i) => ({ a, i })).filter(({ a }) => a.is_default_delivery);
        const pickIdx = deliveryDefaults[0]?.i ?? 0;
        if (p.addresses.length > 0) setAddressIdx(String(pickIdx));
        setOrderSearch(
          `${o.document_no ?? o.id.slice(0, 8)} — ${p.code} ${partnerDisplayName(p)}`,
        );
      } catch {
        setPartner(null);
        setOrderSearch(defaultOrderLabel(o));
      }
    } catch {
      setDetail(null);
      setPartner(null);
      setPostedDeliveries([]);
    }
  }, []);

  useEffect(() => {
    void loadDetail(orderId);
  }, [orderId, loadDetail]);

  /** Sipariş ekranı / URL ?orderId= ile gelince listeyi beklemeden seçimi uygula; detay yüklendikçe arama metni güncellenir. */
  useEffect(() => {
    if (!queryOrderId) return;
    if (queryDeliveryId.trim()) return;
    setOrderId(queryOrderId);
    setMsg('');
  }, [queryOrderId, queryDeliveryId]);

  useEffect(() => {
    const did = queryDeliveryId.trim();
    if (!did) {
      setRecordDelivery(null);
      setRecordDeliveryErr('');
      setRecordDeliveryLoading(false);
      return;
    }
    let cancelled = false;
    setRecordDeliveryLoading(true);
    setRecordDeliveryErr('');
    void getSalesDelivery(did)
      .then((d) => {
        if (cancelled) return;
        setRecordDelivery(d);
        const urlOid = queryOrderId.trim();
        if (urlOid && urlOid !== d.sales_order_id) {
          setRecordDeliveryErr(
            "URL'deki sipariş numarası bu irsaliye ile uyuşmuyor; içerik doğru siparişe göre yüklendi.",
          );
        } else {
          setRecordDeliveryErr('');
        }
        setOrderId(d.sales_order_id);
      })
      .catch((e) => {
        if (!cancelled) {
          setRecordDelivery(null);
          setRecordDeliveryErr(getAxiosErrorMessage(e as AxiosError));
        }
      })
      .finally(() => {
        if (!cancelled) setRecordDeliveryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryDeliveryId, queryOrderId]);

  useEffect(() => {
    if (!recordDelivery || queryRecordMode !== 'edit') return;
    const d = recordDelivery;
    setRecordEditForm({
      delivery_date: (d.delivery_date ?? '').slice(0, 10),
      document_no: d.document_no ?? '',
      reference_no: d.reference_no ?? '',
      note: d.note ?? '',
      ship_to_address_snapshot: d.ship_to_address_snapshot ?? '',
      transport_method: normalizeTransportForForm(d.transport_method),
      driver_name: d.driver_name ?? '',
      driver_phone: d.driver_phone ?? '',
      vehicle_plate: d.vehicle_plate ?? '',
      vehicle_type: d.vehicle_type ?? '',
      package_count: decimalStrFromApi(d.package_count),
      gross_weight_kg: decimalStrFromApi(d.gross_weight_kg),
      volume_m3: decimalStrFromApi(d.volume_m3),
      estimated_arrival_at: datetimeLocalFromIso(d.estimated_arrival_at),
    });
  }, [recordDelivery, queryRecordMode]);

  useEffect(() => {
    if (!recordDelivery || queryRecordMode !== 'edit') return;
    if (recordDelivery.status === 'POSTED' && recordDelivery.linked_invoice_count === 0) {
      const n = Number(String(recordDelivery.uninvoiced_open_total_qty ?? '0').replace(',', '.'));
      const uninvoiced = Number.isFinite(n) ? n : 0;
      if (uninvoiced > 0) return;
    }
    const p = new URLSearchParams();
    p.set('orderId', recordDelivery.sales_order_id);
    p.set('deliveryId', recordDelivery.id);
    p.set('mode', 'view');
    if (returnTo.trim()) p.set('returnTo', returnTo.trim());
    router.replace(`/dashboard/sales/teslimat?${p.toString()}`);
  }, [recordDelivery, queryRecordMode, returnTo, router]);

  useEffect(() => {
    setExpandedPackages({});
  }, [detail?.id]);

  useEffect(() => {
    if (!detail?.id) {
      setReferenceNo('');
      return;
    }
    setReferenceNo((detail.reference_no ?? '').trim());
  }, [detail?.id, detail?.reference_no]);

  /** Sipariş değişince veya teslimat sonrası güncellenince formu doldur; düzenleme modunda belge satırlarından. */
  useEffect(() => {
    if (!detail) return;
    const uninvoicedN = recordDelivery
      ? Number(String(recordDelivery.uninvoiced_open_total_qty ?? '0').replace(',', '.'))
      : NaN;
    const uninvoicedQty = Number.isFinite(uninvoicedN) ? uninvoicedN : 0;
    const editingLines =
      Boolean(queryDeliveryId.trim()) &&
      queryRecordMode === 'edit' &&
      recordDelivery &&
      detail.id === recordDelivery.sales_order_id &&
      recordDelivery.status === 'POSTED' &&
      recordDelivery.linked_invoice_count === 0 &&
      uninvoicedQty > 0;
    if (editingLines) {
      const docMap = new Map<string, number>();
      for (const dl of recordDelivery.lines ?? []) {
        const q = Number(String(dl.quantity ?? '0').replace(',', '.'));
        if (!Number.isFinite(q) || q <= 0) continue;
        docMap.set(dl.sales_order_line_id, (docMap.get(dl.sales_order_line_id) ?? 0) + q);
      }
      const next: Record<string, string> = {};
      for (const ln of deliveryInputLines(detail)) {
        const docQ = docMap.get(ln.id) ?? 0;
        next[ln.id] = docQ > 0 ? String(docQ) : '';
      }
      setQtyByLine(next);
      return;
    }
    const next: Record<string, string> = {};
    for (const ln of deliveryInputLines(detail)) {
      const open = openDeliveryQty(ln);
      next[ln.id] = open > 0 ? String(open) : '';
    }
    setQtyByLine(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- detail nesnesi referansı sık değişebilir
  }, [
    detail?.id,
    detail?.updated_at,
    queryDeliveryId,
    queryRecordMode,
    recordDelivery?.id,
    recordDelivery?.updated_at,
    recordDelivery?.uninvoiced_open_total_qty,
  ]);

  const lineDisplayRows = useMemo(() => (detail ? salesOrderLinesDisplayTree(detail) : []), [detail]);
  const visibleLineRows = useMemo(
    () => visibleSalesOrderTreeRows(lineDisplayRows, expandedPackages),
    [lineDisplayRows, expandedPackages],
  );
  /** İrsaliye kalemleri kartı başlığı: kalem (depth 0) ve paket-kök sayıları + topluca aç/kapat. */
  const linePackageRootIds = useMemo(
    () => lineDisplayRows.filter((r) => r.isPackageRoot).map((r) => r.line.id),
    [lineDisplayRows],
  );
  const lineKalemCount = useMemo(() => lineDisplayRows.filter((r) => r.depth === 0).length, [lineDisplayRows]);
  const linePackageCount = linePackageRootIds.length;
  const allPackagesOpen =
    linePackageRootIds.length > 0 && linePackageRootIds.every((id) => expandedPackages[id]);

  /** Kayıtlı irsaliye görüntüleme: sipariş satırı → bu belgedeki teslim miktarı */
  const deliveryDocQtyByOrderLineId = useMemo(() => {
    const m = new Map<string, number>();
    if (!recordDelivery?.lines?.length) return m;
    for (const dl of recordDelivery.lines) {
      const q = Number(String(dl.quantity ?? '0').replace(',', '.'));
      if (!Number.isFinite(q) || q <= 0) continue;
      const id = dl.sales_order_line_id;
      m.set(id, (m.get(id) ?? 0) + q);
    }
    return m;
  }, [recordDelivery]);

  const isDeliveryDocumentView = useMemo(
    () =>
      Boolean(queryDeliveryId.trim()) &&
      queryRecordMode === 'view' &&
      recordDelivery != null &&
      detail?.id === recordDelivery.sales_order_id,
    [queryDeliveryId, queryRecordMode, recordDelivery, detail?.id],
  );

  /** Görüntülemede: bu irsaliyede veya siparişte teslim açığı olan satırlar */
  const visibleLineRowsForDeliveryTable = useMemo(() => {
    if (!isDeliveryDocumentView) return visibleLineRows;
    return visibleLineRows.filter((row) => {
      const ln = row.line;
      const docQ = deliveryDocQtyByOrderLineId.get(ln.id) ?? 0;
      const open = openDeliveryQty(ln);
      return docQ > 0 || open > 0;
    });
  }, [isDeliveryDocumentView, visibleLineRows, deliveryDocQtyByOrderLineId]);

  const shipSnapshot = useMemo(() => {
    const extra = addressFreeText.trim();
    if (partner && addressIdx !== '') {
      const i = Number(addressIdx);
      const a = partner.addresses[i];
      if (a) {
        const base = formatAddress(a);
        return extra ? `${base}\n${extra}` : base;
      }
    }
    return extra || null;
  }, [addressIdx, addressFreeText, partner]);

  const orderWarehouseLabel = useMemo(() => {
    if (!detail?.warehouse_id) return 'Varsayılan depo (siparişte belirtilmedi)';
    const w = warehouses.find((x) => x.id === detail.warehouse_id);
    return w ? `${w.code} — ${w.name}` : detail.warehouse_id;
  }, [detail, warehouses]);

  const stockStatusRows = useMemo(() => {
    if (!detail) return [];
    return stockTrackedOrderLines(detail).map((ln) => ({
      id: ln.id,
      name: ln.material_name_snapshot ?? '—',
      ord: Math.max(Number(ln.quantity), 0),
      del: Math.max(Number(ln.delivered_quantity), 0),
      inv: Math.max(Number(ln.invoiced_quantity), 0),
      open: openDeliveryQty(ln),
      draft: parseQty(qtyByLine[ln.id] ?? ''),
    }));
  }, [detail, qtyByLine]);

  const deliveryFullyComplete = useMemo(
    () => (detail ? orderDeliveryFullyComplete(detail) : false),
    [detail],
  );

  const isReturnDeliveryOrder = useMemo(
    () => (detail?.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN',
    [detail?.order_kind],
  );

  const flowTotals = useMemo(() => {
    if (!detail) {
      return {
        ordered: 0,
        delivered: 0,
        invoiced: 0,
        openDelivery: 0,
        deliveryRatio: 0,
        invoiceRatio: 0,
      };
    }
    let ordered = 0;
    let delivered = 0;
    let invoiced = 0;
    for (const ln of stockTrackedOrderLines(detail)) {
      ordered += Number(ln.quantity);
      delivered += Number(ln.delivered_quantity);
      invoiced += Number(ln.invoiced_quantity);
    }
    const openDelivery = Math.max(0, ordered - delivered);
    const deliveryRatio = ordered > 0 ? Math.round((delivered / ordered) * 1000) / 10 : 0;
    const invoiceRatio = ordered > 0 ? Math.round((invoiced / ordered) * 1000) / 10 : 0;
    return { ordered, delivered, invoiced, openDelivery, deliveryRatio, invoiceRatio };
  }, [detail]);

  const recordUninvoicedQty = useMemo(() => {
    if (!recordDelivery) return 0;
    const n = Number(String(recordDelivery.uninvoiced_open_total_qty ?? '0').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }, [recordDelivery]);

  const recordCanEdit = useMemo(
    () =>
      Boolean(
        recordDelivery &&
          recordDelivery.status === 'POSTED' &&
          recordDelivery.linked_invoice_count === 0 &&
          recordUninvoicedQty > 0,
      ),
    [recordDelivery, recordUninvoicedQty],
  );

  /** Kayıtlı irsaliye düzenleme: satır PATCH + başlık; fatura bağlıysa kapalı (recordCanEdit). */
  const isDeliveryLineEditMode = useMemo(
    () =>
      Boolean(
        queryDeliveryId.trim() &&
          queryRecordMode === 'edit' &&
          recordCanEdit &&
          detail?.id &&
          recordDelivery?.sales_order_id === detail.id,
      ),
    [queryDeliveryId, queryRecordMode, recordCanEdit, detail?.id, recordDelivery?.sales_order_id],
  );

  useEffect(() => {
    if (!isDeliveryLineEditMode || !recordDelivery) return;
    setDeliveryDate((recordDelivery.delivery_date ?? '').slice(0, 10));
    setDocumentNo(recordDelivery.document_no ?? '');
    setReferenceNo((recordDelivery.reference_no ?? '').trim());
    setNote(recordDelivery.note ?? '');
    const snap = recordDelivery.ship_to_address_snapshot?.trim();
    setAddressFreeText(snap ?? '');
    const tm = normalizeTransportForForm(recordDelivery.transport_method);
    setTransportMethod(tm || 'OWN_VEHICLE');
    setDriverName(recordDelivery.driver_name?.trim() ?? '');
    setDriverPhone(recordDelivery.driver_phone?.trim() ?? '');
    setVehiclePlate(recordDelivery.vehicle_plate?.trim() ?? '');
    setVehicleType((recordDelivery.vehicle_type?.trim() || 'Kamyonet').trim());
    setPackageCount(decimalStrFromApi(recordDelivery.package_count));
    setGrossWeightKg(decimalStrFromApi(recordDelivery.gross_weight_kg));
    setVolumeM3(decimalStrFromApi(recordDelivery.volume_m3));
    setEstimatedArrivalAt(datetimeLocalFromIso(recordDelivery.estimated_arrival_at));
    if (recordDelivery.warehouse_id) setWarehouseId(recordDelivery.warehouse_id);
  }, [isDeliveryLineEditMode, recordDelivery]);

  const linesForSubmit = useMemo(() => {
    if (!detail) return [];
    return deliveryInputLines(detail)
      .map((ln) => {
        const raw = (qtyByLine[ln.id] ?? '').trim();
        const q = raw === '' ? 0 : parseQty(raw);
        const open = openDeliveryQty(ln);
        const docQ = deliveryDocQtyByOrderLineId.get(ln.id) ?? 0;
        const cap = isDeliveryLineEditMode ? docQ + open : open;
        const clamped = Math.min(Math.max(0, q), cap);
        return { ln, q: clamped };
      })
      .filter(({ q }) => q > 0);
  }, [detail, qtyByLine, isDeliveryLineEditMode, deliveryDocQtyByOrderLineId]);

  /** Açık miktarı aşan satırlar — sessiz clamp yerine submit'i engellemek için. */
  const overCapLineIds = useMemo(() => {
    if (!detail) return [] as string[];
    return deliveryInputLines(detail)
      .filter((ln) => {
        const q = parseQty(qtyByLine[ln.id] ?? '');
        const open = openDeliveryQty(ln);
        const docQ = deliveryDocQtyByOrderLineId.get(ln.id) ?? 0;
        const cap = isDeliveryLineEditMode ? docQ + open : open;
        return q > cap + 1e-9;
      })
      .map((ln) => ln.id);
  }, [detail, qtyByLine, isDeliveryLineEditMode, deliveryDocQtyByOrderLineId]);

  const faturaAktarToolbarHref = useMemo(() => {
    if (!detail?.id) return '';
    const did = queryDeliveryId.trim();
    if (did) {
      if (!recordDelivery || recordDelivery.id !== did) return '';
      if (recordUninvoicedQty <= 0) return '';
    }
    const isRet = isReturnDeliveryOrder;
    const p = new URLSearchParams({
      orderId: detail.id,
      returnTo: returnToTeslimatSelf,
    });
    if (isRet) {
      const src = detail.source_invoice_id?.trim();
      if (src) p.set('sourceInvoiceId', src);
      p.set('creditFlow', '1');
      p.set('entry', 'credit');
      return `/dashboard/sales/fatura?${p.toString()}`;
    }
    if (did) p.set('deliveryIds', did);
    return `/dashboard/sales/fatura?${p.toString()}`;
  }, [
    detail?.id,
    detail?.source_invoice_id,
    isReturnDeliveryOrder,
    queryDeliveryId,
    recordDelivery,
    recordUninvoicedQty,
    returnToTeslimatSelf,
  ]);

  const buildDeliveryFlowPopupActions = useCallback(
    (nextOrderId: string, nextDeliveryId: string) => {
      const actions: SalesFlowPopupAction[] = [
        {
          label: 'Teslimatı aç',
          href: buildTeslimatHref({ orderId: nextOrderId, deliveryId: nextDeliveryId, mode: 'view' }),
        },
      ];
      const isReturn = isReturnDeliveryOrder;
      if (isReturn) {
        const q = new URLSearchParams({ orderId: nextOrderId, deliveryIds: nextDeliveryId, creditFlow: '1', entry: 'credit' });
        const src = detail?.source_invoice_id?.trim();
        if (src) q.set('sourceInvoiceId', src);
        q.set('returnTo', returnToTeslimatSelf);
        actions.push({ label: 'İade faturasına aktar', href: `/dashboard/sales/fatura?${q.toString()}`, variant: 'primary' });
      } else {
        const q = new URLSearchParams({ orderId: nextOrderId, deliveryIds: nextDeliveryId, returnTo: returnToTeslimatSelf });
        actions.push({ label: 'Faturaya aktar', href: `/dashboard/sales/fatura?${q.toString()}`, variant: 'primary' });
      }
      return actions;
    },
    [buildTeslimatHref, detail?.source_invoice_id, isReturnDeliveryOrder, returnToTeslimatSelf],
  );

  const teslimatFlowLinksRow = useMemo(() => {
    const rt = returnToTeslimatSelf;

    const quoteStep: SalesFlowNavMode = quoteRecordForToolbar
      ? {
          kind: 'href',
          state: 'created',
          href: `/dashboard/sales/teklif?id=${encodeURIComponent(quoteRecordForToolbar.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
        }
      : { kind: 'disabled', title: 'Bağlı teklif bulunamadı' };

    const orderStep: SalesFlowNavMode = detail
      ? {
          kind: 'href',
          state: 'created',
          href: `/dashboard/sales/siparis?id=${encodeURIComponent(detail.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
        }
      : { kind: 'disabled', title: 'Sipariş seçilmedi' };

    const deliveryStep: SalesFlowNavMode = detail ? { kind: 'current' } : { kind: 'disabled', title: '—' };

    let invoiceStep: SalesFlowNavMode;
    if (!detail) {
      invoiceStep = { kind: 'disabled', title: '—' };
    } else if (toolbarOrderFlow?.latest_posted_invoice_id) {
      invoiceStep = {
        kind: 'href',
        state: 'created',
        href: `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(toolbarOrderFlow.latest_posted_invoice_id)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (faturaAktarToolbarHref) {
      invoiceStep = {
        kind: 'href',
        state: 'next',
        href: faturaAktarToolbarHref,
        label: isReturnDeliveryOrder ? 'İade faturası' : 'Fatura',
      };
    } else {
      invoiceStep = { kind: 'disabled', title: 'Faturalanacak açık miktar yok veya belge kapalı' };
    }

    // Satış iadesi yalnızca fatura ekranında ve fatura numarası dolu iken seçilebilir.
    const creditStep: SalesFlowNavMode = {
      kind: 'disabled',
      label: 'Satış iadesi',
      title: 'Satış iadesi yalnızca fatura ekranından, kayıtlı (numaralı) fatura üzerinden açılır',
    };

    return (
      <SalesFlowLinks quote={quoteStep} order={orderStep} delivery={deliveryStep} invoice={invoiceStep} credit={creditStep} />
    );
  }, [
    returnToTeslimatSelf,
    quoteRecordForToolbar,
    detail,
    toolbarOrderFlow?.latest_posted_invoice_id,
    faturaAktarToolbarHref,
    isReturnDeliveryOrder,
  ]);

  const recordWarehouseLabel = useMemo(() => {
    if (!recordDelivery?.warehouse_id) return '—';
    const w = warehouses.find((x) => x.id === recordDelivery.warehouse_id);
    return w ? `${w.code} — ${w.name}` : `${recordDelivery.warehouse_id.slice(0, 8)}…`;
  }, [recordDelivery, warehouses]);

  const shipmentUnitSummary = useMemo(() => {
    if (!linesForSubmit.length) return '—';
    const byUom = new Map<string, number>();
    for (const { ln, q } of linesForSubmit) {
      const uom = orderLineUnitCode(ln, units);
      byUom.set(uom, (byUom.get(uom) ?? 0) + q);
    }
    return (
      [...byUom.entries()]
        .map(([u, q]) => `${q.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${u}`)
        .join(' + ') || '—'
    );
  }, [linesForSubmit, units]);

  const branchLabel = useMemo(() => {
    const whId = warehouseId.trim() || detail?.warehouse_id || recordDelivery?.warehouse_id || '';
    if (!whId) return '—';
    const w = warehouses.find((x) => x.id === whId);
    if (!w) return '—';
    const b = w.branch_id ? branches.find((x) => x.id === w.branch_id) : undefined;
    return b ? `${b.code} — ${b.name}` : `${w.code} — ${w.name}`;
  }, [warehouseId, detail?.warehouse_id, recordDelivery?.warehouse_id, warehouses, branches]);

  const customerRole = partner?.customer;

  const warehouseOk = useMemo(() => {
    if (!detail?.warehouse_id) return true;
    return (warehouseId.trim() || detail.warehouse_id) === detail.warehouse_id;
  }, [detail, warehouseId]);

  const checklist = useMemo(() => {
    const hasLines = linesForSubmit.length > 0;
    const hasDate = Boolean(deliveryDate);
    const hasAddress = Boolean(shipSnapshot?.trim());
    return {
      hasLines,
      hasDate,
      hasAddress,
      warehouseOk,
      allOk: hasLines && hasDate && hasAddress && warehouseOk,
    };
  }, [linesForSubmit.length, deliveryDate, shipSnapshot, warehouseOk]);

  const teslimatSubmitDisabled =
    busy ||
    !canPost ||
    !checklist.allOk ||
    isDeliveryDocumentView ||
    (!isDeliveryLineEditMode && deliveryFullyComplete);

  const teslimatFooterHint = isDeliveryLineEditMode
    ? !checklist.allOk
      ? 'Hazırlık listesindeki eksikleri tamamlayın.'
      : isReturnDeliveryOrder
        ? 'İrsaliye güncellenir; iade teslimatta stok (603) satır farkına göre düzeltilir.'
        : 'İrsaliye güncellenir; stok çıkışı ve sipariş teslim miktarları satır farkına göre düzeltilir.'
    : deliveryFullyComplete
      ? 'Tüm kalemler teslimata bağlandı; yeni irsaliye kaydı açılamaz.'
      : !checklist.allOk
        ? 'Hazırlık listesindeki eksikleri tamamlayın.'
        : isReturnDeliveryOrder
          ? 'İade teslimatı: çıkış / rezerv kontrolü yapılmaz; kayıt stok girişi (603) oluşturur.'
          : 'Kayıt stok çıkışı ve rezerv düşümü (601) oluşturur.';
  const deliveryBadgeDocumentNo = queryDeliveryId
    ? recordDelivery?.document_no ?? (recordDelivery ? recordDelivery.id.slice(0, 8) : '')
    : detail?.document_no ?? (detail ? detail.id.slice(0, 8) : '');
  const deliveryViewBannerItems = useMemo(() => {
    const items: { id: string; tone: 'info' | 'warning' | 'success' | 'error'; content: ReactNode }[] = [];
    if (msg) {
      items.push({
        id: 'success-msg',
        tone: 'success',
        content: (
          <div className="flex flex-wrap items-center gap-2">
            <span>{msg}</span>
            {detail ? (
              <Link
                href={
                  isReturnDeliveryOrder
                    ? (() => {
                        const p = new URLSearchParams({
                          orderId: detail.id,
                          returnTo: backHref,
                        });
                        const src = detail.source_invoice_id?.trim();
                        if (src) p.set('sourceInvoiceId', src);
                        p.set('creditFlow', '1');
                        p.set('entry', 'credit');
                        return `/dashboard/sales/fatura?${p.toString()}`;
                      })()
                    : `/dashboard/sales/fatura?orderId=${encodeURIComponent(detail.id)}&returnTo=${encodeURIComponent(backHref)}`
                }
                className="text-xs font-bold underline underline-offset-2"
              >
                {isReturnDeliveryOrder ? 'İade faturasına geç →' : 'Faturaya geç →'}
              </Link>
            ) : null}
          </div>
        ),
      });
    }
    // Hatalar üst şeritte değil, popup (MessageDialog) ile gösterilir — takip kolaylığı için.
    if (detail && deliveryFullyComplete && !isDeliveryLineEditMode) {
      items.push({
        id: 'complete',
        tone: 'success',
        content: 'Teslimat tamam. İrsaliye giriş satırlarında açık miktar kalmadı; bu siparişe yeni teslimat oluşturulamaz.',
      });
    }
    if (isDeliveryDocumentView) {
      items.push({
        id: 'readonly',
        tone: 'info',
        content: 'Kayıtlı irsaliye salt okunur görünümde. Düzenleme için "Düzenle" akışına geçin.',
      });
    }
    return items;
  }, [msg, detail, deliveryFullyComplete, isDeliveryLineEditMode, isDeliveryDocumentView, backHref, isReturnDeliveryOrder]);

  const fillAllOpen = () => {
    if (!detail) return;
    const next: Record<string, string> = {};
    for (const ln of deliveryInputLines(detail)) {
      const open = openDeliveryQty(ln);
      const docQ = deliveryDocQtyByOrderLineId.get(ln.id) ?? 0;
      const cap = isDeliveryLineEditMode ? docQ + open : open;
      next[ln.id] = cap > 0 ? String(cap) : '';
    }
    setQtyByLine(next);
  };

  /** Satır malzemesinin BOM/paket ağacını (alt bileşen detayı) yükler. Salt görüntüleme. */
  const loadBomForLine = useCallback(
    async (lineKey: string, materialId: string) => {
      const card = materialCardById[materialId];
      setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'loading' } }));
      try {
        const boms = await listBomsByMaterial(materialId);
        const active = boms.find((b) => b.is_active) ?? boms[0];
        if (active) {
          const tree = await getBomTree(active.id);
          setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'tree', tree, bomCode: active.bom_code } }));
          return;
        }
        if (card?.bundle_type === 'DYNAMIC') {
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: {
              status: 'dynamic',
              message: 'Dinamik paket: bileşen ihtiyaçları BOM’a göre hesaplanır; sabit BOM ağacı yok.',
            },
          }));
          return;
        }
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'none' } }));
      } catch {
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'error', message: 'BOM / paket bilgisi yüklenemedi.' } }));
      }
    },
    [materialCardById],
  );

  const togglePackageExpanded = (lineId: string) => {
    const nextOpen = !(expandedPackages[lineId] ?? false);
    setExpandedPackages((prev) => ({ ...prev, [lineId]: nextOpen }));
    if (nextOpen) {
      const ln = detail?.lines.find((l) => l.id === lineId);
      if (ln && ln.material_id) {
        if (!materialCardById[ln.material_id]) {
          void getMaterial(ln.material_id)
            .then((card) => setMaterialCardById((p) => ({ ...p, [card.id]: card })))
            .catch(() => {});
        }
        if (ln.line_kind !== 'PACKAGE_ROOT') void loadBomForLine(lineId, ln.material_id);
      }
    }
  };

  /** Başlıktaki "Paketleri aç / kapat": tüm paket-kök satırlarını topluca açar/kapatır. */
  const toggleAllPackages = () => {
    if (allPackagesOpen) {
      setExpandedPackages({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const id of linePackageRootIds) next[id] = true;
    setExpandedPackages(next);
    for (const id of linePackageRootIds) {
      const ln = detail?.lines.find((l) => l.id === id);
      if (ln?.material_id && !materialCardById[ln.material_id]) {
        void getMaterial(ln.material_id)
          .then((card) => setMaterialCardById((p) => ({ ...p, [card.id]: card })))
          .catch(() => {});
      }
    }
  };

  /** Paket-kök olmayan satır malzemeleri için BOM varlığını tek seferlik tara (alt bileşen detay butonu görünürlüğü). */
  useEffect(() => {
    const rootMaterialIds = new Set(
      (detail?.lines ?? []).filter((l) => l.line_kind === 'PACKAGE_ROOT').map((l) => l.material_id),
    );
    const probeIds = Array.from(
      new Set(
        (detail?.lines ?? [])
          .filter(
            (l) =>
              l.line_kind !== 'PACKAGE_ROOT' &&
              l.line_kind !== 'PACKAGE_COMPONENT' &&
              (l.material_id ?? '').trim() &&
              !rootMaterialIds.has(l.material_id),
          )
          .map((l) => l.material_id),
      ),
    ).filter((id) => !(id in materialBomPresence));
    if (!probeIds.length) return;
    let cancelled = false;
    void (async () => {
      const resolved: Array<[string, boolean]> = [];
      for (const id of probeIds) {
        try {
          const boms = await listBomsByMaterial(id);
          resolved.push([id, boms.length > 0]);
        } catch {
          resolved.push([id, false]);
        }
      }
      if (cancelled) return;
      setMaterialBomPresence((prev) => {
        const next = { ...prev };
        for (const [k, v] of resolved) next[k] = v;
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [detail, materialBomPresence]);

  const saveRecordEdit = async () => {
    if (!recordDelivery || !recordCanEdit) return;
    setRecordEditSaving(true);
    setError('');
    try {
      await patchSalesDelivery(recordDelivery.id, {
        delivery_date: recordEditForm.delivery_date,
        document_no: recordEditForm.document_no.trim() || null,
        reference_no: recordEditForm.reference_no.trim() || null,
        note: recordEditForm.note.trim() || null,
        ship_to_address_snapshot: recordEditForm.ship_to_address_snapshot.trim() || null,
        transport_method: recordEditForm.transport_method || null,
        driver_name: recordEditForm.driver_name.trim() || null,
        driver_phone: recordEditForm.driver_phone.trim() || null,
        vehicle_plate: recordEditForm.vehicle_plate.trim() || null,
        vehicle_type: recordEditForm.vehicle_type.trim() || null,
        package_count: parseOptionalDecimalInput(recordEditForm.package_count),
        gross_weight_kg: parseOptionalDecimalInput(recordEditForm.gross_weight_kg),
        volume_m3: parseOptionalDecimalInput(recordEditForm.volume_m3),
        estimated_arrival_at: isoFromDatetimeLocal(recordEditForm.estimated_arrival_at),
      });
      const refreshed = await getSalesDelivery(recordDelivery.id);
      setRecordDelivery(refreshed);
      setMsg('İrsaliye bilgileri güncellendi.');
      await loadDetail(refreshed.sales_order_id);
      await loadList();
      const p = new URLSearchParams();
      p.set('orderId', refreshed.sales_order_id);
      p.set('deliveryId', refreshed.id);
      p.set('mode', 'view');
      if (returnTo.trim()) p.set('returnTo', returnTo.trim());
      router.replace(`/dashboard/sales/teslimat?${p.toString()}`);
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setRecordEditSaving(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (isDeliveryDocumentView) return;
    if (!canPost || !detail) return;

    if (overCapLineIds.length > 0) {
      setError('Bazı satırlarda girilen miktar açık miktarı aşıyor (kırmızı). Lütfen düzeltin.');
      return;
    }

    if (isDeliveryLineEditMode && recordDelivery) {
      if (!linesForSubmit.length) {
        setError('En az bir satır için miktar girin.');
        return;
      }
      setBusy(true);
      try {
        await patchSalesDelivery(recordDelivery.id, {
          delivery_date: deliveryDate,
          document_no: documentNo.trim() || null,
          reference_no: referenceNo.trim() || null,
          note: note.trim() || null,
          ship_to_address_snapshot: shipSnapshot?.trim() || null,
          transport_method: transportMethod,
          driver_name: driverName.trim() || null,
          driver_phone: driverPhone.trim() || null,
          vehicle_plate: vehiclePlate.trim() || null,
          vehicle_type: vehicleType.trim() || null,
          package_count: parseOptionalMetric(packageCount),
          gross_weight_kg: parseOptionalMetric(grossWeightKg),
          volume_m3: parseOptionalMetric(volumeM3),
          estimated_arrival_at: isoFromDatetimeLocal(estimatedArrivalAt),
          lines: linesForSubmit.map(({ ln, q }) => ({ sales_order_line_id: ln.id, quantity: q })),
        });
        const refreshed = await getSalesDelivery(recordDelivery.id);
        setRecordDelivery(refreshed);
        setMsg('Teslimat güncellendi.');
        setFlowPopup({
          message: 'Teslimat güncellendi.',
          actions: buildDeliveryFlowPopupActions(refreshed.sales_order_id, refreshed.id),
        });
        await loadDetail(detail.id);
        await loadList();
        const p = new URLSearchParams();
        p.set('orderId', refreshed.sales_order_id);
        p.set('deliveryId', refreshed.id);
        p.set('mode', 'view');
        if (returnTo.trim()) p.set('returnTo', returnTo.trim());
        router.replace(`/dashboard/sales/teslimat?${p.toString()}`);
      } catch (err) {
        setError(getAxiosErrorMessage(err as AxiosError));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (orderDeliveryFullyComplete(detail)) {
      setError('Bu siparişte teslim edilmemiş kalem kalmadı; yeni irsaliye oluşturulamaz.');
      return;
    }
    if (!linesForSubmit.length) {
      setError('En az bir satır için miktar girin.');
      return;
    }
    setBusy(true);
    try {
      const created = await postSalesDelivery({
        sales_order_id: detail.id,
        delivery_date: deliveryDate,
        document_no: documentNo.trim() || null,
        reference_no: referenceNo.trim() || null,
        note: note.trim() || null,
        ship_to_address_snapshot: shipSnapshot,
        warehouse_id: warehouseId.trim() ? warehouseId : null,
        transport_method: transportMethod,
        driver_name: driverName.trim() || null,
        driver_phone: driverPhone.trim() || null,
        vehicle_plate: vehiclePlate.trim() || null,
        vehicle_type: vehicleType.trim() || null,
        package_count: parseOptionalMetric(packageCount),
        gross_weight_kg: parseOptionalMetric(grossWeightKg),
        volume_m3: parseOptionalMetric(volumeM3),
        estimated_arrival_at: isoFromDatetimeLocal(estimatedArrivalAt),
        lines: linesForSubmit.map(({ ln, q }) => ({ sales_order_line_id: ln.id, quantity: q })),
      });
      setMsg('Teslimat kaydedildi. İsterseniz aynı siparişten kısmi teslimata devam edebilirsiniz.');
      setFlowPopup({
        message: 'Teslimat kaydedildi.',
        actions: buildDeliveryFlowPopupActions(created.sales_order_id, created.id),
      });
      await loadDetail(detail.id);
      await loadList();
      setDocumentNo('');
      setTransportMethod('OWN_VEHICLE');
      setDriverName('');
      setDriverPhone('');
      setVehiclePlate('');
      setVehicleType('Kamyonet');
      setPackageCount('');
      setGrossWeightKg('');
      setVolumeM3('');
      setEstimatedArrivalAt('');
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const goNewDeliveryFromEdit = () => {
    if (!detail) return;
    if (
      !window.confirm(
        'Yeni teslimat oluşturma ekranına geçilecek. Bu irsaliyedeki kaydedilmemiş değişiklikler kaybolur. Devam edilsin mi?',
      )
    ) {
      return;
    }
    router.push(buildTeslimatHref({ orderId: detail.id }));
  };

  if (!canView) {
    return (
      <SalesWorkspaceShell>
        <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
          <div className="rounded-lg border border-border bg-card p-6 text-text-body">
            Bu sayfa şu anda kullanılamıyor.
          </div>
        </SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  return (
    <SalesWorkspaceShell className="min-h-0 bg-page-background text-text-body">
      <SalesWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-0 pt-2 sm:px-4 sm:pt-3 lg:px-5">
        <form
          onSubmit={onSubmit}
          onKeyDown={(e) => {
            // Enter ile istemsiz teslimat (601 stok çıkışı) kesilmesini engelle; textarea/submit hariç.
            const t = e.target as HTMLElement;
            if (e.key === 'Enter' && t.tagName !== 'TEXTAREA' && t.getAttribute('type') !== 'submit') e.preventDefault();
          }}
          className="flex min-h-0 flex-1 flex-col text-[13px] leading-normal"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-y-contain pb-4">
            <WorkspaceTopbar
              eyebrow={isReturnDeliveryOrder ? 'SATIŞ / İADE TESLİMATI' : 'SATIŞ / TESLİMAT'}
              title="Satış teslimatı"
              subtitle="İrsaliye ve sevk; sonraki belge adımları üst şeritte."
              backHref={backHref}
              backLabel="Teslimat listesine dön"
              statusPills={
                <>
                  <StatusPill
                    label={isReturnDeliveryOrder ? 'İade teslim · stok girişi (603)' : 'İrsaliye / stok çıkışı (601)'}
                    tone="info"
                  />
                  {deliveryBadgeDocumentNo ? <StatusPill label={`Belge: ${deliveryBadgeDocumentNo}`} /> : null}
                  {detail && deliveryFullyComplete && !isDeliveryLineEditMode ? (
                    <StatusPill label="Teslimat tamam" tone="success" />
                  ) : null}
                </>
              }
              flowLinks={teslimatFlowLinksRow}
              utilityActions={
                <>
                  {recordDelivery && queryDeliveryId ? (
                    <>
                      <Link
                        href={buildTeslimatHref({
                          orderId: recordDelivery.sales_order_id,
                          deliveryId: recordDelivery.id,
                          mode: 'view',
                        })}
                        title="Görüntüle"
                        aria-label="Görüntüle"
                        className={cn(
                          'grid h-8 w-8 place-items-center rounded-lg border transition',
                          isDeliveryDocumentView
                            ? 'border-primary bg-primary-soft text-primary'
                            : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
                        )}
                      >
                        <Eye className="h-4 w-4" />
                      </Link>
                      {recordCanEdit ? (
                        <Link
                          href={buildTeslimatHref({
                            orderId: recordDelivery.sales_order_id,
                            deliveryId: recordDelivery.id,
                            mode: 'edit',
                          })}
                          title="Değiştir"
                          aria-label="Değiştir"
                          className={cn(
                            'grid h-8 w-8 place-items-center rounded-lg border transition',
                            isDeliveryLineEditMode
                              ? 'border-primary bg-primary-soft text-primary'
                              : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
                          )}
                        >
                          <Pencil className="h-4 w-4" />
                        </Link>
                      ) : null}
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      void loadList();
                      if (orderId) void loadDetail(orderId);
                    }}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-border text-text-muted transition hover:bg-primary-soft/80 hover:text-primary"
                    title="Yenile"
                    aria-label="Yenile"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </>
              }
              className="top-2 z-[60] mb-1 shadow-[0_1px_8px_rgba(0,0,0,0.04)]"
            />

            <SalesViewBannerStack items={deliveryViewBannerItems} />

            {queryDeliveryId ? (
              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                    Kayıtlı irsaliye
                  </span>
                  {recordDelivery ? (
                    <span className="font-mono text-xs font-semibold text-[var(--text-sm)]">
                      {recordDelivery.document_no ?? recordDelivery.id.slice(0, 8)}
                    </span>
                  ) : null}
                </div>
                <div className="space-y-3 p-4">
                  {recordDeliveryLoading ? (
                    <div className="flex items-center gap-2 text-sm text-[var(--text-xs)]">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--brand)]" />
                      İrsaliye yükleniyor…
                    </div>
                  ) : null}
                  {recordDeliveryErr && !recordDelivery ? (
                    <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-[var(--red-lt)] px-3 py-2 text-sm text-[var(--red)]">
                      <TriangleAlert className="h-4 w-4 shrink-0" />
                      {recordDeliveryErr}
                    </div>
                  ) : null}
                  {recordDeliveryErr && recordDelivery ? (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                      <TriangleAlert className="h-4 w-4 shrink-0" />
                      {recordDeliveryErr}
                    </div>
                  ) : null}
                  {recordDelivery && recordDelivery.linked_invoice_count > 0 ? (
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-slate-50 px-3 py-2 text-sm text-[var(--text)]">
                      <TriangleAlert className="h-4 w-4 shrink-0 text-[var(--amber)]" aria-hidden />
                      <span>
                        Faturalanan teslimat güncellenemez (başlık ve satır). Aynı sipariş için kalan teslim açığından{' '}
                        <strong>yeni teslimat</strong> oluşturabilirsiniz.
                      </span>
                    </div>
                  ) : null}
                  {recordDelivery && !recordDeliveryLoading ? (
                    <>
                      <div className="flex flex-wrap gap-2">
                        {detail?.id === recordDelivery.sales_order_id && deliveryFullyComplete ? (
                          <span
                            className="inline-flex h-9 cursor-not-allowed items-center rounded-lg border border-[var(--border)] bg-slate-100 px-3 text-xs font-semibold text-[var(--text-xs)] opacity-60 shadow-sm"
                            title="Tüm kalemler teslimata bağlandı; siparişte yeni irsaliye oluşturulamaz."
                          >
                            Bu siparişe yeni teslimat
                          </span>
                        ) : (
                          <Link
                            href={buildTeslimatHref({ orderId: recordDelivery.sales_order_id })}
                            className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--text)] shadow-sm transition hover:bg-slate-50"
                          >
                            Bu siparişe yeni teslimat
                          </Link>
                        )}
                        {queryRecordMode === 'view' && recordCanEdit ? (
                          <Link
                            href={buildTeslimatHref({
                              orderId: recordDelivery.sales_order_id,
                              deliveryId: recordDelivery.id,
                              mode: 'edit',
                            })}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-950 shadow-sm transition hover:bg-amber-100"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                            Düzenle
                          </Link>
                        ) : null}
                        {queryRecordMode === 'edit' ? (
                          <Link
                            href={buildTeslimatHref({
                              orderId: recordDelivery.sales_order_id,
                              deliveryId: recordDelivery.id,
                              mode: 'view',
                            })}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-semibold shadow-sm transition hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                            Görüntüle
                          </Link>
                        ) : null}
                        {recordUninvoicedQty > 0 ? (
                          <Link
                            href={
                              detail?.id === recordDelivery.sales_order_id && isReturnDeliveryOrder
                                ? (() => {
                                    const p = new URLSearchParams({
                                      orderId: recordDelivery.sales_order_id,
                                      returnTo: backHref,
                                    });
                                    const src = detail.source_invoice_id?.trim();
                                    if (src) p.set('sourceInvoiceId', src);
                                    p.set('creditFlow', '1');
                                    p.set('entry', 'credit');
                                    return `/dashboard/sales/fatura?${p.toString()}`;
                                  })()
                                : `/dashboard/sales/fatura?orderId=${encodeURIComponent(recordDelivery.sales_order_id)}&deliveryIds=${encodeURIComponent(recordDelivery.id)}&returnTo=${encodeURIComponent(backHref)}`
                            }
                            className="inline-flex h-9 items-center rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3 text-xs font-bold text-[var(--teal)] shadow-sm transition hover:opacity-90"
                          >
                            {detail?.id === recordDelivery.sales_order_id && isReturnDeliveryOrder
                              ? 'İade faturasına aktar'
                              : 'Faturaya aktar'}
                          </Link>
                        ) : null}
                      </div>
                      {queryRecordMode === 'view' ? (
                        <div className="space-y-4">
                          <div className="grid gap-2 text-sm text-[var(--text)] sm:grid-cols-2">
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Belge:</span>{' '}
                              <span className="font-mono">
                                {recordDelivery.document_no ?? recordDelivery.id.slice(0, 8)}
                              </span>
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Tarih:</span>{' '}
                              {recordDelivery.delivery_date}
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Durum:</span>{' '}
                              {recordDelivery.status}
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Sipariş:</span>{' '}
                              <span className="font-mono">
                                {recordDelivery.order_document_no ?? recordDelivery.sales_order_id.slice(0, 8)}
                              </span>
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Sipariş ref / PO:</span>{' '}
                              {recordDelivery.order_reference_no?.trim() ? recordDelivery.order_reference_no : '—'}
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Teslimat ref / PO:</span>{' '}
                              {recordDelivery.reference_no?.trim() ? recordDelivery.reference_no : '—'}
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">
                                {isReturnDeliveryOrder ? 'Stok işlem deposu (giriş):' : 'Stok çıkış deposu:'}
                              </span>{' '}
                              {recordWarehouseLabel}
                            </p>
                            <p>
                              <span className="font-semibold text-[var(--text-xs)]">Taşıma:</span>{' '}
                              {recordTransportLabel(recordDelivery.transport_method)}
                            </p>
                            <p className="sm:col-span-2">
                              <span className="font-semibold text-[var(--text-xs)]">Bağlı fatura sayısı:</span>{' '}
                              {recordDelivery.linked_invoice_count}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--border)] bg-slate-50/80 p-3 text-sm text-[var(--text)]">
                            <p className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-xs)]">
                              Lojistik
                            </p>
                            <div className="mt-2 grid gap-1 sm:grid-cols-2">
                              <p>
                                <span className="font-semibold text-[var(--text-xs)]">Sürücü:</span>{' '}
                                {recordDelivery.driver_name?.trim() || '—'}
                              </p>
                              <p>
                                <span className="font-semibold text-[var(--text-xs)]">Telefon:</span>{' '}
                                {recordDelivery.driver_phone?.trim() || '—'}
                              </p>
                              <p>
                                <span className="font-semibold text-[var(--text-xs)]">Plaka:</span>{' '}
                                {recordDelivery.vehicle_plate?.trim() || '—'}
                              </p>
                              <p>
                                <span className="font-semibold text-[var(--text-xs)]">Araç tipi:</span>{' '}
                                {recordDelivery.vehicle_type?.trim() || '—'}
                              </p>
                            </div>
                            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--border)] pt-3 text-xs">
                              <p>
                                <span className="block font-semibold text-[var(--text-xs)]">Koli</span>
                                <span className="tabular-nums">{recordDelivery.package_count ?? '—'}</span>
                              </p>
                              <p>
                                <span className="block font-semibold text-[var(--text-xs)]">Brüt (kg)</span>
                                <span className="tabular-nums">{recordDelivery.gross_weight_kg ?? '—'}</span>
                              </p>
                              <p>
                                <span className="block font-semibold text-[var(--text-xs)]">Hacim (m³)</span>
                                <span className="tabular-nums">{recordDelivery.volume_m3 ?? '—'}</span>
                              </p>
                            </div>
                          </div>
                          {recordDelivery.note ? (
                            <p className="text-sm text-[var(--text)]">
                              <span className="font-semibold text-[var(--text-xs)]">Müşteri notu:</span> {recordDelivery.note}
                            </p>
                          ) : null}
                          {recordDelivery.ship_to_address_snapshot ? (
                            <div className="whitespace-pre-wrap rounded-xl border border-[var(--border)] bg-slate-50/80 p-3 text-sm text-[var(--text)]">
                              <span className="font-semibold text-[var(--text-xs)]">Sevk adresi (anlık görüntü):</span>
                              {'\n'}
                              {recordDelivery.ship_to_address_snapshot}
                            </div>
                          ) : null}
                          <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                            <table className="w-full min-w-[360px] text-left text-xs">
                              <thead className="border-b border-[var(--border)] bg-slate-50 text-[var(--text-xs)]">
                                <tr>
                                  <th className="px-3 py-2">Sipariş satırı</th>
                                  <th className="px-3 py-2 text-right">Miktar</th>
                                </tr>
                              </thead>
                              <tbody>
                                {recordDelivery.lines.map((ln) => (
                                  <tr key={ln.id} className="border-b border-[var(--border-lt)]">
                                    <td className="px-3 py-2 font-mono">{ln.sales_order_line_id.slice(0, 8)}…</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{ln.quantity}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : isDeliveryLineEditMode ? (
                        <div className="rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3 py-2 text-xs text-[var(--text)]">
                          Başlık ve satır miktarlarını aşağıdaki irsaliye formundan güncelleyin; kayıt için{' '}
                          <span className="font-semibold">Teslimatı kaydet</span> kullanın. Bu sipariş için başka bir irsaliye açmak isterseniz{' '}
                          <span className="font-semibold">Yeni teslimat oluştur</span>.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <p className="text-xs text-[var(--text-xs)]">
                            Satır miktarları ve stok bu ekrandan değişmez; başlık, referans, sevk adresi, lojistik ve paket bilgileri güncellenir.
                            Faturaya bağlı teslimatlarda düzenleme yapılamaz.
                          </p>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Teslimat tarihi
                              <Input
                                type="date"
                                className="mt-1 rounded-xl"
                                required
                                value={recordEditForm.delivery_date}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, delivery_date: ev.target.value }))
                                }
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              İrsaliye no
                              <Input
                                className="mt-1 rounded-xl font-mono text-sm"
                                value={recordEditForm.document_no}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, document_no: ev.target.value }))
                                }
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)] sm:col-span-2">
                              Referans / PO (irsaliye)
                              <Input
                                className="mt-1 rounded-xl"
                                value={recordEditForm.reference_no}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, reference_no: ev.target.value }))
                                }
                                placeholder="Müşteri PO no…"
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)] sm:col-span-2">
                              Müşteri notu (irsaliyede)
                              <Input
                                className="mt-1 rounded-xl"
                                value={recordEditForm.note}
                                onChange={(ev) => setRecordEditForm((p) => ({ ...p, note: ev.target.value }))}
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)] sm:col-span-2">
                              Taşıma yöntemi
                              <select
                                className="mt-1 h-10 w-full rounded-xl border border-[var(--border)] bg-white px-3 text-sm text-[var(--text)] outline-none transition focus:border-[var(--brand)]"
                                value={recordEditForm.transport_method}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({
                                    ...p,
                                    transport_method: ev.target.value as '' | TransportMethod,
                                  }))
                                }
                              >
                                <option value="">— Belirtilmedi —</option>
                                {TRANSPORT_CARDS.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Sürücü adı
                              <Input
                                className="mt-1 rounded-xl"
                                value={recordEditForm.driver_name}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, driver_name: ev.target.value }))
                                }
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Telefon
                              <Input
                                className="mt-1 rounded-xl"
                                value={recordEditForm.driver_phone}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, driver_phone: ev.target.value }))
                                }
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Araç plakası
                              <Input
                                className="mt-1 rounded-xl font-mono text-sm"
                                value={recordEditForm.vehicle_plate}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, vehicle_plate: ev.target.value }))
                                }
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Araç tipi
                              <Input
                                className="mt-1 rounded-xl"
                                value={recordEditForm.vehicle_type}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, vehicle_type: ev.target.value }))
                                }
                                placeholder="Kamyonet, TIR…"
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Koli sayısı
                              <Input
                                className="mt-1 rounded-xl tabular-nums"
                                value={recordEditForm.package_count}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, package_count: ev.target.value }))
                                }
                                placeholder="0"
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Brüt ağırlık (kg)
                              <Input
                                className="mt-1 rounded-xl tabular-nums"
                                value={recordEditForm.gross_weight_kg}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, gross_weight_kg: ev.target.value }))
                                }
                                placeholder="0"
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Hacim (m³)
                              <Input
                                className="mt-1 rounded-xl tabular-nums"
                                value={recordEditForm.volume_m3}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, volume_m3: ev.target.value }))
                                }
                                placeholder="0"
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              Tahmini varış
                              <Input
                                type="datetime-local"
                                className="mt-1 rounded-xl"
                                value={recordEditForm.estimated_arrival_at}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({ ...p, estimated_arrival_at: ev.target.value }))
                                }
                              />
                            </label>
                            <label className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)] sm:col-span-2">
                              Sevk adresi (anlık görüntü metni)
                              <textarea
                                className="mt-1 min-h-[88px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text)] outline-none transition focus:border-[var(--brand)]"
                                value={recordEditForm.ship_to_address_snapshot}
                                onChange={(ev) =>
                                  setRecordEditForm((p) => ({
                                    ...p,
                                    ship_to_address_snapshot: ev.target.value,
                                  }))
                                }
                              />
                            </label>
                          </div>
                          <div className="flex justify-end pt-1">
                            <Button
                              type="button"
                              onClick={() => void saveRecordEdit()}
                              loading={recordEditSaving}
                              className="rounded-xl"
                            >
                              Kaydet
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              </section>
            ) : null}

            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-4">
                {!queryDeliveryId ? (
                  <div className={qCard}>
                    <div className={qCardHead}>
                      <span className={qCardHeadTitle}>Sipariş seçimi</span>
                      <span className={qCardSub}>Satış ve iade · irsaliyeli · açık teslim · onaylı / kısmi teslim / kısmi fatura</span>
                    </div>
                    <div className="space-y-3 p-[18px]">
                      <p className={qCardSub}>
                        {loadingList
                          ? 'Siparişler yükleniyor…'
                          : `${orderPickerSummaries.length} uygun belge önbellekte (satış + iade). Seçim penceresinde tür filtresi, liste süzümü ve 2+ karakterle sunucu araması kullanılır.`}
                      </p>
                      <div className="flex flex-col gap-1">
                        <span className={qLabel}>Sipariş / iade seç</span>
                        <div className="flex flex-wrap items-stretch gap-2">
                          <div
                            className={`${qField} flex min-h-9 flex-1 items-center`}
                            title={orderSearch || 'Henüz sipariş seçilmedi'}
                          >
                            {orderSearch.trim() ? (
                              <span className="line-clamp-2">{orderSearch}</span>
                            ) : (
                              <span className="text-text-muted">Sipariş seçmek için butona tıklayın…</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setOrderShOpen(true)}
                            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-primary/30 bg-primary-soft px-4 text-xs font-semibold text-primary transition hover:bg-primary/10"
                          >
                            <Search className="h-4 w-4" strokeWidth={2} aria-hidden />
                            Belge seç
                          </button>
                        </div>
                      </div>
                      <div className="grid gap-2 rounded-xl border border-primary/20 bg-primary-soft/40 p-3 sm:grid-cols-2 xl:grid-cols-4">
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Sipariş no</p>
                          <p className="font-mono text-xs font-semibold text-text-heading">
                            {orderSidebarMeta?.document_no ?? (orderSidebarMeta ? orderSidebarMeta.id.slice(0, 8) : '—')}
                          </p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Tarih / termin</p>
                          <p className="text-xs font-semibold text-text-heading">
                            {toTrDate(orderSidebarMeta?.order_date)} · {toTrDate(orderSidebarMeta?.due_date)}
                          </p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Müşteri</p>
                          <p className="line-clamp-1 text-xs font-semibold text-text-heading">{selectedOrderPartnerLabel}</p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Önceki irsaliye</p>
                          <p className="text-xs font-semibold text-text-heading">
                            {detail ? postedDeliveries.length : '—'} adet (POSTED)
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {detail ? (
                  <>
                    <div className={qCard}>
                      <div className={qCardHead}>
                        <span className={qCardHeadTitle}>Sevkiyat başlığı</span>
                        <span className={qCardSub}>İrsaliye genel bilgileri ve teslim adresi</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 p-[18px] lg:grid-cols-4">
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>İrsaliye no</span>
                          <input
                            className={`${qField} font-mono`}
                            value={documentNo}
                            onChange={(e) => setDocumentNo(e.target.value)}
                            placeholder="İRS-2026-… veya boş (otomatik)"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Sevk tarihi *</span>
                          <input
                            type="date"
                            className={qField}
                            value={deliveryDate}
                            onChange={(e) => setDeliveryDate(e.target.value)}
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Referans / PO no</span>
                          <input
                            className={qField}
                            value={referenceNo}
                            onChange={(e) => setReferenceNo(e.target.value)}
                            placeholder="Müşteri PO no…"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Sipariş no</span>
                          <input
                            className={qField}
                            value={detail.document_no ?? detail.id.slice(0, 8)}
                            readOnly
                            disabled
                          />
                        </div>
                        <div className="flex flex-col gap-1 lg:col-span-2">
                          <span className={qLabel}>Müşteri</span>
                          <input className={qField} value={selectedOrderPartnerLabel} readOnly disabled />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>
                            {isReturnDeliveryOrder ? 'Stok işlem deposu (iade girişi)' : 'Stok çıkış deposu'}
                          </span>
                          <select
                            className={qField}
                            value={warehouseId}
                            onChange={(e) => setWarehouseId(e.target.value)}
                            // Edit modunda depo PATCH ile gönderilmiyor → değişiklik sessizce yok sayılmasın diye kilitli (D-8).
                            disabled={isDeliveryDocumentView || isDeliveryLineEditMode}
                          >
                            <option value="">Sipariş / varsayılan</option>
                            {warehouses.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.code} — {w.name}
                              </option>
                            ))}
                          </select>
                          {isDeliveryLineEditMode ? (
                            <p className="text-[11px] text-text-muted">Kayıtlı teslimatta depo değiştirilemez.</p>
                          ) : null}
                          {!warehouseOk ? (
                            <p className="text-[11px] font-semibold text-amber-600">Sipariş deposu ile aynı depoyu seçmelisiniz.</p>
                          ) : (
                            <p className="text-[11px] text-text-muted">
                              {isReturnDeliveryOrder
                                ? 'İade teslimatında çıkış / müsait stok kontrolü yapılmaz; kayıt bu depoya stok girişi (603) oluşturur.'
                                : 'Siparişte depo seçiliyse aynı depo kullanılmalıdır.'}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Şube</span>
                          <input className={qField} value={branchLabel} readOnly disabled />
                        </div>
                        <div className="flex flex-col gap-2 lg:col-span-2">
                          <span className={qLabel}>Teslim adresi</span>
                          {partner && partner.addresses.length > 0 ? (
                            <select
                              className={qField}
                              value={addressIdx}
                              onChange={(e) => setAddressIdx(e.target.value)}
                              disabled={isDeliveryDocumentView}
                            >
                              <option value="">Seçin</option>
                              {partner.addresses.map((a, i) => (
                                <option key={`${i}-${a.label}`} value={String(i)}>
                                  {formatAddress(a)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="flex h-9 items-center text-[11px] text-amber-800">
                              Cari adresi yüklenemedi; aşağıya serbest metin girin.
                            </div>
                          )}
                          <textarea
                            className={`${qField} h-auto min-h-[72px] resize-y leading-relaxed`}
                            value={addressFreeText}
                            onChange={(e) => setAddressFreeText(e.target.value)}
                            placeholder="Kapı, iletişim, yönlendirme…"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-2 lg:col-span-2">
                          <span className={qLabel}>Sevkiyat notu</span>
                          {/* Adres kolonundaki select/uyarı yüksekliğine hizalama boşluğu */}
                          <div className="hidden h-9 lg:block" aria-hidden />
                          <textarea
                            className={`${qField} h-auto min-h-[72px] resize-y leading-relaxed`}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="İrsaliye üzerinde görünür…"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                      </div>
                    </div>

                    <div className={qCard}>
                      <div className={qCardHead}>
                        <span className={qCardHeadTitle}>Sevkiyat detayı</span>
                        <span className={qCardSub}>Araç, sürücü ve paket bilgileri</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 p-[18px] lg:grid-cols-4">
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Sevkiyat şekli</span>
                          <select
                            className={qField}
                            value={transportMethod}
                            onChange={(e) => setTransportMethod(e.target.value as TransportMethod)}
                            disabled={isDeliveryDocumentView}
                          >
                            {TRANSPORT_CARDS.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Araç plakası</span>
                          <input
                            className={`${qField} font-mono`}
                            value={vehiclePlate}
                            onChange={(e) => setVehiclePlate(e.target.value)}
                            placeholder="34 ABC 123"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Araç tipi</span>
                          <select
                            className={qField}
                            value={vehicleType}
                            onChange={(e) => setVehicleType(e.target.value)}
                            disabled={isDeliveryDocumentView}
                          >
                            {VEHICLE_TYPE_OPTIONS.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Sürücü</span>
                          <input
                            className={qField}
                            value={driverName}
                            onChange={(e) => setDriverName(e.target.value)}
                            placeholder="Ad soyad"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Sürücü telefon</span>
                          <input
                            className={`${qField} font-mono`}
                            value={driverPhone}
                            onChange={(e) => setDriverPhone(e.target.value)}
                            placeholder="+90 …"
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Paket sayısı</span>
                          <div className="relative">
                            <input
                              className={`${qField} pr-12 tabular-nums`}
                              value={packageCount}
                              onChange={(e) => setPackageCount(e.target.value)}
                              placeholder="0"
                              disabled={isDeliveryDocumentView}
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-text-muted">
                              adet
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Brüt ağırlık</span>
                          <div className="relative">
                            <input
                              className={`${qField} pr-9 tabular-nums`}
                              value={grossWeightKg}
                              onChange={(e) => setGrossWeightKg(e.target.value)}
                              placeholder="0"
                              disabled={isDeliveryDocumentView}
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-text-muted">
                              kg
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Hacim</span>
                          <div className="relative">
                            <input
                              className={`${qField} pr-9 tabular-nums`}
                              value={volumeM3}
                              onChange={(e) => setVolumeM3(e.target.value)}
                              placeholder="0"
                              disabled={isDeliveryDocumentView}
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-text-muted">
                              m³
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Tahmini varış</span>
                          <input
                            type="datetime-local"
                            className={qField}
                            value={estimatedArrivalAt}
                            onChange={(e) => setEstimatedArrivalAt(e.target.value)}
                            disabled={isDeliveryDocumentView}
                          />
                        </div>
                      </div>
                    </div>

                    <div className={qCard}>
                      <div className={cn(qCardHead, 'flex-wrap gap-x-3 gap-y-2')}>
                        <span className={qCardHeadTitle}>İrsaliye kalemleri</span>
                        <span className="font-mono text-[11px] text-text-muted">
                          {lineKalemCount} kalem
                          {linePackageCount > 0 ? ` · ${linePackageCount} paket` : ''} · sipariş satırlarından seçildi
                        </span>
                        {linePackageCount > 0 ? (
                          <button
                            type="button"
                            onClick={toggleAllPackages}
                            className="inline-flex h-6 items-center gap-1 rounded-md border border-primary/20 bg-primary-soft px-2 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-primary transition hover:bg-primary/10"
                          >
                            <Package className="h-3 w-3" />
                            {allPackagesOpen ? 'Paketleri kapat' : 'Paketleri aç'}
                          </button>
                        ) : null}
                        {isDeliveryDocumentView ? (
                          <span className="ml-auto max-w-[280px] text-[11px] font-medium leading-snug text-text-muted">
                            Bu irsaliye kaydı — &quot;Bu sevkiyat&quot; sütunu bu belgedeki miktarı gösterir.
                          </span>
                        ) : null}
                      </div>
                      <div className="overflow-x-auto p-3 sm:p-[18px]">
                        <table className={cn('w-full min-w-[640px] text-left text-sm', isDeliveryDocumentView && SALES_VIEW_TABLE_CLASS)}>
                          <thead>
                            <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                              <th className="w-10 py-2 pr-2">#</th>
                              <th className="py-2 pr-3">Malzeme</th>
                              <th className="py-2 pr-3">Birim</th>
                              <th className="py-2 pr-2 text-right">Sip. miktar</th>
                              <th className="py-2 pr-2 text-right">Önc. teslim</th>
                              <th className="py-2 pr-2 text-right">Bu sevkiyat</th>
                              <th className="py-2 text-right">Kalan</th>
                            </tr>
                          </thead>
                          <tbody>
                            {isDeliveryDocumentView && visibleLineRowsForDeliveryTable.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-6 text-center text-sm text-[var(--text-xs)]">
                                  Bu sipariş satırında teslim açığı kalmadı; bu irsaliye görünümünde listelenecek kalem yok.
                                </td>
                              </tr>
                            ) : null}
                            {visibleLineRowsForDeliveryTable.map((row, rowIdx) => {
                              const ln = row.line;
                              const childN = row.packageChildCount ?? 0;
                              const underPkg = detail ? isPackageComponentOfRoot(ln, detail) : false;
                              const ord = Math.max(Number(ln.quantity), 0);
                              const del = Math.max(Number(ln.delivered_quantity), 0);
                              const inv =
                                detail && row.isPackageRoot && childN > 0
                                  ? rootPackageInvoicedEquivalent(ln, detail)
                                  : Math.max(Number(ln.invoiced_quantity), 0);
                              const open = openDeliveryQty(ln);
                              const docQThis = deliveryDocQtyByOrderLineId.get(ln.id) ?? 0;
                              // Önc. teslim: bu sevkiyattan önce teslim edilen miktar. Kayıtlı/edit görünümünde
                              // delivered_quantity bu belgeyi de içerdiğinden bu belgenin miktarı düşülür.
                              const prevDelivered =
                                isDeliveryDocumentView || isDeliveryLineEditMode ? Math.max(0, del - docQThis) : del;
                              const draftCap = isDeliveryLineEditMode ? docQThis + open : open;
                              // Girilen miktar açık miktarı aşıyor mu — sessiz clamp yerine görsel uyarı.
                              const draftQtyThis = parseQty(qtyByLine[ln.id] ?? '');
                              const overCap = draftQtyThis > draftCap + 1e-9;
                              const strikeRow = isDeliveryDocumentView && docQThis <= 0;
                              const lineCard = ln.material_id ? materialCardById[ln.material_id] : undefined;
                              const lineBom = bomByLineKey[ln.id];
                              const isPkgRootWithChildren = row.isPackageRoot && childN > 0;
                              const matIsPackage = Boolean(lineCard?.bundle_type);
                              const matHasBom =
                                matIsPackage ||
                                (ln.material_id ? materialBomPresence[ln.material_id] === true : false) ||
                                lineBom?.status === 'tree';
                              const showSubComponentButton =
                                row.depth === 0 &&
                                ln.line_kind !== 'PACKAGE_COMPONENT' &&
                                (isPkgRootWithChildren || matHasBom);
                              const subComponentButtonTitle = isPkgRootWithChildren
                                ? expandedPackages[ln.id]
                                  ? 'Alt kalemleri gizle'
                                  : `Paket üst kalemi — ${childN} alt kalem`
                                : matIsPackage
                                  ? 'Paket alt bileşen detayı'
                                  : 'BOM alt bileşen detayı';
                              const flowTooltip = `Teslim: ${del.toLocaleString('tr-TR')} · Faturalanan: ${inv.toLocaleString('tr-TR')}`;
                              const expandToggle = showSubComponentButton ? (
                                <button
                                  type="button"
                                  onClick={() => togglePackageExpanded(ln.id)}
                                  className="mr-1.5 mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-white text-primary transition hover:bg-primary-soft disabled:opacity-50"
                                  title={subComponentButtonTitle}
                                  aria-expanded={Boolean(expandedPackages[ln.id])}
                                >
                                  {expandedPackages[ln.id] ? (
                                    <ChevronDown className="h-4 w-4" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4" />
                                  )}
                                </button>
                              ) : null;
                              return (
                                <Fragment key={ln.id}>
                                <tr
                                  className={`border-b border-[var(--border-lt)] align-top ${
                                    row.isPackageRoot ? 'bg-[var(--brand-lt)]/50' : ''
                                  } ${strikeRow ? 'text-slate-500' : ''}`}
                                  title={flowTooltip}
                                >
                                  <td
                                    className={`py-3 pr-2 text-center tabular-nums text-[11px] text-text-muted ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {rowIdx + 1}
                                  </td>
                                  <td className={`py-3 pr-3 ${strikeRow ? 'line-through decoration-slate-400' : ''}`}>
                                    <div className={`relative flex items-start gap-2 ${row.depth > 0 ? 'pl-7' : ''}`}>
                                      {row.depth > 0 ? (
                                        <span className="absolute left-0 top-0 flex w-5 items-start pt-1 text-text-muted">
                                          <svg width="16" height="20" viewBox="0 0 16 20" fill="none" aria-hidden>
                                            <path d="M4 0 V10 Q4 14 8 14 H14" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                                          </svg>
                                        </span>
                                      ) : null}
                                      {row.depth === 0 ? expandToggle : null}
                                      <div className="min-w-0 flex-1" title={flowTooltip}>
                                        <div className="flex items-center gap-1.5">
                                          <strong
                                            className={`font-mono text-[11.5px] ${
                                              row.depth > 0 ? 'font-semibold text-text-muted' : 'text-primary'
                                            } ${row.isPackageRoot ? '!font-bold' : 'font-semibold'}`}
                                          >
                                            {ln.material_number_snapshot ?? '—'}
                                          </strong>
                                          {row.isPackageRoot ? (
                                            <span className="inline-flex items-center gap-1 rounded-[5px] bg-primary-soft px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.06em] text-primary-strong">
                                              <Package className="h-2.5 w-2.5" />
                                              Paket
                                            </span>
                                          ) : row.depth > 0 ? (
                                            <span className="text-[9px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                                              bileşen
                                            </span>
                                          ) : null}
                                        </div>
                                        <span
                                          className={`block ${
                                            row.depth > 0 ? 'text-[11.5px] text-text-body' : 'text-[12.5px] text-text-heading'
                                          } ${row.isPackageRoot ? 'font-semibold' : ''}`}
                                        >
                                          {ln.material_name_snapshot}
                                        </span>
                                        {row.isPackageRoot && childN > 0 ? (
                                          <span className="text-[10px] text-text-muted">{childN} alt kalem</span>
                                        ) : ln.material_type_snapshot ? (
                                          <span className="text-[10px] text-text-muted">{ln.material_type_snapshot}</span>
                                        ) : null}
                                      </div>
                                    </div>
                                  </td>
                                  <td
                                    className={`py-3 pr-3 text-[11px] text-text-body ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {orderLineUnitCode(ln, units)}
                                  </td>
                                  <td
                                    className={`py-3 pr-2 text-right tabular-nums text-[var(--text-sm)] ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {ord}
                                  </td>
                                  <td
                                    className={`py-3 pr-2 text-right tabular-nums text-[11px] ${prevDelivered > 0 ? 'text-text-body' : 'text-text-muted'} ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                    title="Bu sevkiyattan önce teslim edilen miktar"
                                  >
                                    {prevDelivered.toLocaleString('tr-TR')}
                                  </td>
                                  <td className={`py-3 pr-2 text-right ${strikeRow ? 'line-through decoration-slate-400' : ''}`}>
                                    {isDeliveryDocumentView ? (
                                      <span
                                        className={`inline-block min-w-[4rem] text-right text-sm font-semibold tabular-nums ${
                                          docQThis > 0 ? 'text-[var(--brand)]' : 'text-slate-500'
                                        }`}
                                        title="Bu irsaliye belgesindeki miktar"
                                      >
                                        {docQThis > 0 ? docQThis : '0'}
                                      </span>
                                    ) : underPkg ? (
                                      <span
                                        className="inline-block text-[11px] text-[var(--text-xs)]"
                                        title="İrsaliye paket üst satırından; stok hareketi bu alt malzemede"
                                      >
                                        —
                                      </span>
                                    ) : (
                                      <div className="ml-auto flex flex-col items-end gap-0.5">
                                        <input
                                          className={`h-8 w-[110px] rounded-lg border-[1.5px] px-2.5 text-right font-mono text-[13px] font-semibold tabular-nums text-text-heading outline-none transition focus:ring-2 disabled:cursor-not-allowed disabled:border-border disabled:bg-slate-50 disabled:opacity-60 ${
                                            overCap
                                              ? 'border-rose-500 bg-rose-50 focus:ring-rose-500/20'
                                              : 'border-primary bg-primary-soft focus:ring-primary/20'
                                          }`}
                                          inputMode="decimal"
                                          value={qtyByLine[ln.id] ?? ''}
                                          onChange={(e) =>
                                            setQtyByLine((p) => ({
                                              ...p,
                                              [ln.id]: e.target.value,
                                            }))
                                          }
                                          disabled={draftCap <= 0}
                                          placeholder="0"
                                          title={`Açık miktar (maks): ${draftCap.toLocaleString('tr-TR')}`}
                                        />
                                        {overCap ? (
                                          <span className="text-[9.5px] font-semibold text-rose-600">
                                            maks {draftCap.toLocaleString('tr-TR')}
                                          </span>
                                        ) : null}
                                      </div>
                                    )}
                                  </td>
                                  <td
                                    className={`py-3 text-right ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                    title={flowTooltip}
                                  >
                                    <div className="inline-flex flex-col items-end gap-0.5">
                                      <span
                                        className={`font-mono text-[12px] tabular-nums ${
                                          open === 0 ? 'text-emerald-600' : 'text-text-body'
                                        }`}
                                      >
                                        {open.toLocaleString('tr-TR')}
                                      </span>
                                      {open === 0 ? (
                                        <span className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-emerald-600">
                                          tamamlandı
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                </tr>
                                {row.depth === 0 && expandedPackages[ln.id] ? (
                                  <tr className="border-b border-[var(--border-lt)] bg-[#fafafa]">
                                    <td colSpan={7} className="px-4 py-3 text-[11px] text-[#444]">
                                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                        <p>
                                          <span className="text-[#888]">Malzeme:</span>{' '}
                                          <span className="font-medium text-[#111]">
                                            {ln.material_number_snapshot ?? '—'} — {ln.material_name_snapshot ?? '—'}
                                          </span>
                                        </p>
                                        <p>
                                          <span className="text-[#888]">Malzeme türü:</span>{' '}
                                          {lineCard ? materialTypeLabel(lineCard.material_type) : ln.material_type_snapshot ?? '—'}
                                        </p>
                                        <p>
                                          <span className="text-[#888]">Kısa ad:</span> {lineCard?.short_name ?? '—'}
                                        </p>
                                        <p>
                                          <span className="text-[#888]">Liste satış fiyatı:</span> {lineCard?.sales_price ?? '—'}
                                        </p>
                                        <p>
                                          <span className="text-[#888]">Paket tipi:</span> {lineCard?.bundle_type ?? '—'}
                                        </p>
                                        <p>
                                          <span className="text-[#888]">Teslim / faturalanan:</span>{' '}
                                          {del.toLocaleString('tr-TR')} / {inv.toLocaleString('tr-TR')}
                                        </p>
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
                      {!isDeliveryDocumentView ? (
                        <div className="flex flex-wrap items-center gap-3 border-t border-border-soft bg-slate-50/50 px-[18px] py-2.5">
                          <button
                            type="button"
                            onClick={fillAllOpen}
                            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-[11px] text-text-body transition hover:bg-white"
                          >
                            <Check className="h-3.5 w-3.5 text-primary" />
                            Tüm kalan miktarları getir
                          </button>
                          <span className="ml-auto text-[11px] text-text-muted">
                            Klavye: <span className="font-mono">↵ kaydet</span>
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                      <button
                        type="button"
                        onClick={() => setStockStatusOpen((v) => !v)}
                        className="flex w-full items-center justify-between gap-2 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5 text-left transition hover:bg-slate-100/90"
                        aria-expanded={stockStatusOpen}
                      >
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                          Stok &amp; sipariş durumu
                          {detail && isReturnDeliveryOrder ? (
                            <span className="ml-1 font-normal normal-case text-emerald-800">(iade teslim · giriş odaklı)</span>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--text-xs)]">
                          {stockStatusOpen ? 'Gizle' : 'Göster'}
                          <ChevronRight
                            className={`h-4 w-4 shrink-0 text-[var(--brand)] transition-transform ${stockStatusOpen ? 'rotate-90' : ''}`}
                            aria-hidden
                          />
                        </span>
                      </button>
                      {stockStatusOpen ? (
                        <div className="space-y-3 p-4">
                          <div className="mb-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-[var(--border)]">
                            <div className="flex h-full w-full">
                              <div
                                className="h-full bg-emerald-500 transition-all"
                                style={{ width: `${Math.min(100, flowTotals.invoiceRatio)}%` }}
                              />
                              <div
                                className="h-full bg-[var(--teal)] transition-all"
                                style={{
                                  width: `${Math.max(0, Math.min(100 - flowTotals.invoiceRatio, flowTotals.deliveryRatio - flowTotals.invoiceRatio))}%`,
                                }}
                              />
                              <div
                                className="h-full bg-slate-200 transition-all"
                                style={{ width: `${Math.max(0, 100 - flowTotals.deliveryRatio)}%` }}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                            <div>
                              <span className="text-[var(--text-xxs)]">Sipariş</span>
                              <p className="font-semibold text-[var(--text-sm)]">{flowTotals.ordered.toLocaleString('tr-TR')}</p>
                            </div>
                            <div>
                              <span className="text-[var(--text-xxs)]">Teslim</span>
                              <p className="font-semibold text-[var(--teal)]">{flowTotals.delivered.toLocaleString('tr-TR')}</p>
                            </div>
                            <div>
                              <span className="text-[var(--text-xxs)]">Faturalanan</span>
                              <p className="font-semibold text-emerald-700">{flowTotals.invoiced.toLocaleString('tr-TR')}</p>
                            </div>
                            <div>
                              <span className="text-[var(--text-xxs)]">Teslim açığı</span>
                              <p className="font-semibold text-[var(--amber)]">{flowTotals.openDelivery.toLocaleString('tr-TR')}</p>
                            </div>
                          </div>
                          <p className="text-[10px] text-[var(--text-xs)]">
                            Sipariş deposu{' '}
                            {isReturnDeliveryOrder ? '(stok girişi / hedef depo)' : '(rezerv / çıkış)'}:{' '}
                            <span className="font-semibold text-[var(--text-sm)]">{orderWarehouseLabel}</span>
                          </p>
                          <div className="overflow-x-auto rounded-lg border border-[var(--border-lt)]">
                            <table className="w-full min-w-[520px] text-left text-xs">
                              <thead className="border-b border-[var(--border)] bg-slate-50 text-[10px] font-extrabold uppercase text-[var(--text-xs)]">
                                <tr>
                                  <th className="px-2 py-2">Malzeme</th>
                                  <th className="px-2 py-2 text-right">Sip.</th>
                                  <th className="px-2 py-2 text-right">Tes.</th>
                                  <th className="px-2 py-2 text-right">Fat.</th>
                                  <th className="px-2 py-2 text-right">Açık</th>
                                  <th className="px-2 py-2 text-right">Bu sevk</th>
                                </tr>
                              </thead>
                              <tbody>
                                {stockStatusRows.map((r) => (
                                  <tr key={r.id} className="border-b border-[var(--border-lt)]">
                                    <td className="max-w-[200px] truncate px-2 py-2 font-medium" title={r.name}>
                                      {r.name}
                                    </td>
                                    <td className="px-2 py-2 text-right tabular-nums">{r.ord}</td>
                                    <td className="px-2 py-2 text-right tabular-nums text-[var(--teal)]">{r.del}</td>
                                    <td className="px-2 py-2 text-right tabular-nums text-emerald-800">{r.inv}</td>
                                    <td className="px-2 py-2 text-right tabular-nums font-semibold text-[var(--amber)]">{r.open}</td>
                                    <td className="px-2 py-2 text-right tabular-nums text-[var(--brand)]">{r.draft > 0 ? r.draft : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <p className="text-[9px] text-[var(--text-xxs)]">
                            Bu sevk: bu irsaliyede girdiğiniz taslak miktar.{' '}
                            {detail && isReturnDeliveryOrder
                              ? 'İade teslimatında çıkış / müsait stok kontrolü yoktur; kayıtta depoya stok girişi işlenir (603).'
                              : 'Stok çıkışı kayıtta sipariş satırı ve depo bazında işlenir (601).'}
                          </p>
                        </div>
                      ) : null}
                    </section>
                  </>
                ) : (
                  <div className="rounded-xl border border-dashed border-[var(--border)] bg-white/60 p-8 text-center text-sm text-[var(--text-xs)]">
                    <Package className="mx-auto mb-2 h-10 w-10 text-[var(--brand-mid)]" />
                    Teslimat oluşturmak için yukarıdan satış siparişi veya iade siparişi seçin.
                  </div>
                )}
              </div>

              <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start">
                {partner ? (
                  <PartnerInsightCard
                    partnerDetail={partner}
                    customerRole={customerRole}
                    voucherBalance={voucherBalance}
                    balanceLoading={balanceLoading}
                    className="mt-0"
                  />
                ) : null}
                <SummaryCard
                  title="SEVKİYAT ÖZETİ"
                  rows={[
                    { label: 'Sipariş', value: detail?.document_no ?? orderSidebarMeta?.document_no ?? '—' },
                    {
                      label: 'Satır sayısı',
                      value: detail ? `${linesForSubmit.length} kalem` : '—',
                    },
                    { label: 'Toplam birim (bu sevk)', value: shipmentUnitSummary },
                    { label: 'Paket', value: packageCount.trim() ? `${packageCount} adet` : '—' },
                    {
                      label: 'Brüt ağırlık',
                      value: grossWeightKg.trim() ? `${grossWeightKg} kg` : '—',
                    },
                    {
                      label: 'Hacim',
                      value: volumeM3.trim() ? `${volumeM3} m³` : '—',
                      highlight: Boolean(volumeM3.trim() || grossWeightKg.trim()),
                    },
                  ]}
                />
                <SummaryCard
                  title="ARAÇ / SÜRÜCÜ"
                  rows={[
                    { label: 'Plaka', value: vehiclePlate.trim() || '—' },
                    { label: 'Sürücü', value: driverName.trim() || '—' },
                    { label: 'Telefon', value: driverPhone.trim() || '—' },
                    {
                      label: 'Tahmini varış',
                      value: formatEstimatedArrivalDisplay(isoFromDatetimeLocal(estimatedArrivalAt)),
                      highlight: Boolean(estimatedArrivalAt.trim()),
                    },
                  ]}
                  footer={
                    !checklist.allOk && detail && !isDeliveryDocumentView ? (
                      <ul className="space-y-1.5 text-[11px] text-text-muted">
                        {!checklist.hasDate ? <li>• Teslimat tarihi gerekli</li> : null}
                        {!checklist.hasLines && !deliveryFullyComplete ? <li>• En az bir satırda miktar</li> : null}
                        {!checklist.hasAddress ? <li>• Sevk adresi gerekli</li> : null}
                        {!checklist.warehouseOk ? <li>• Depo siparişle uyumlu olmalı</li> : null}
                      </ul>
                    ) : null
                  }
                />
              </aside>
            </div>
          </div>

          <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full shrink-0 rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
            <WorkspaceFooterTotalsSection
              metrics={
                <>
                  <SalesFooterMetric label="Toplam satır" value={`${linesForSubmit.length} kalem`} />
                  <SalesFooterMetric label="Toplam birim" value={shipmentUnitSummary} />
                  <SalesFooterMetric label="Paket" value={packageCount.trim() ? `${packageCount} adet` : '—'} />
                  <SalesFooterMetric
                    label="Ağırlık · Hacim"
                    value={`${grossWeightKg.trim() || '0'} kg · ${volumeM3.trim() || '0'} m³`}
                    highlight
                    last
                  />
                </>
              }
              rightSlot={
                <SalesFooterProfitabilityButton
                  disabled
                  title="Kârlılık teklif ve sipariş ekranlarında kullanılabilir"
                />
              }
            />
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-xs)]">{teslimatFooterHint}</p>
            <WorkspaceFooterActionsSection
              secondary={
                <>
                  <SalesFooterPrintPdfButton onClick={() => window.print()} disabled={!detail} />
                  <SalesFooterListLink href={backHref} label="Teslimat listesi" />
                </>
              }
              primary={
                <>
                  {isDeliveryLineEditMode || (detail && !deliveryFullyComplete) ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-w-[180px] shrink-0 rounded-xl"
                      disabled={busy}
                      onClick={isDeliveryLineEditMode ? goNewDeliveryFromEdit : () => detail && router.push(buildTeslimatHref({ orderId: detail.id }))}
                    >
                      Yeni teslimat oluştur
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={teslimatSubmitDisabled} className="min-w-[180px] shrink-0">
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isDeliveryLineEditMode ? (
                      'Teslimatı güncelle'
                    ) : (
                      'Teslimatı kaydet'
                    )}
                  </Button>
                </>
              }
            />
          </WorkspaceFooter>
        </form>
      </SalesWorkspaceBody>
      <SalesOrderDeliverySearchHelpDialog
        open={orderShOpen}
        onClose={() => setOrderShOpen(false)}
        onSelect={(o) => {
          const p = partnerById.get(o.partner_id);
          const partnerText = p ? `${p.code} — ${partnerDisplayName(p)}` : o.partner_id.slice(0, 8);
          setOrderId(o.id);
          setOrderSearch(`${o.document_no ?? o.id.slice(0, 8)} — ${partnerText}`);
          setMsg('');
        }}
        partners={allPartners}
        cachedSummaries={orderPickerSummaries}
        listLoading={loadingList}
        onOpen={() => void loadList()}
        currentOrderId={orderId || undefined}
      />
      <SalesFlowActionPopup
        open={flowPopup != null}
        message={flowPopup?.message ?? ''}
        actions={flowPopup?.actions ?? []}
        onClose={() => setFlowPopup(null)}
      />
      <MessageDialog
        open={Boolean(error)}
        title="İşlem başarısız"
        description={error}
        onClose={() => setError('')}
      />
    </SalesWorkspaceShell>
  );
}
