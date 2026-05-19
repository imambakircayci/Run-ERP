'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  ListChecks,
  Loader2,
  MapPin,
  Package,
  Package2,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Truck,
  TriangleAlert,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import MessageDialog from '@/components/ui/MessageDialog';

import { getPartner, getPartners } from '@/features/partners/services/partnerApi';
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
import { salesOrderLinesDisplayTree, visibleSalesOrderTreeRows } from '@/features/sales/utils/salesOrderLineTree';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { PartnerAddressDto, PartnerResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesFlowLinks, type SalesFlowNavMode } from '@/features/sales/components/workspace/SalesFlowLinks';
import { SalesWorkspaceFlowModalTrigger } from '@/features/sales/components/workspace/SalesWorkspaceFlowModalTrigger';
import { SalesViewBannerStack } from '@/features/sales/components/workspace/SalesViewBannerStack';
import {
  SalesFlowActionPopup,
  type SalesFlowPopupAction,
} from '@/features/sales/components/workspace/SalesFlowActionPopup';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import {
  SalesFooterListLink,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SALES_VIEW_TABLE_CLASS } from '@/features/sales/components/workspace/salesViewLineTableClasses';

const pageVars: CSSProperties = {
  '--brand': '#0066cc',
  '--brand-dk': '#002d62',
  '--brand-lt': '#e8f4ff',
  '--brand-mid': '#a8cce9',
  '--brand-text': '#002d62',
  '--green': '#16a34a',
  '--green-lt': '#dcfce7',
  '--green-bd': '#86efac',
  '--amber': '#d97706',
  '--amber-lt': '#fef3c7',
  '--red': '#dc2626',
  '--red-lt': '#fee2e2',
  '--blue': '#1d4ed8',
  '--blue-lt': '#eff6ff',
  '--teal': '#0d9488',
  '--teal-lt': '#f0fdfa',
  '--teal-bd': '#99f6e4',
  '--gray': '#64748b',
  '--bg': '#f3f4f8',
  '--card': '#ffffff',
  '--border': '#e4e8f0',
  '--border-lt': '#f1f5f9',
  '--text': '#111827',
  '--text-sm': '#374151',
  '--text-xs': '#6b7280',
  '--text-xxs': '#94a3b8',
} as CSSProperties;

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

function parseQty(raw: string): number {
  const n = Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
}

/** Pozitif sayı veya boş → API için null */
function parseOptionalMetric(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return null;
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
  const t = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

type DeliveryMode = 'partial' | 'full';

export default function SalesDeliveryPage() {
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
  const backHref = returnTo || '/dashboard/sales/teklif-listesi?tab=delivery';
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
  const [postedDeliveries, setPostedDeliveries] = useState<SalesDeliveryListItem[]>([]);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('partial');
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
  const [addressIdx, setAddressIdx] = useState<string>('');
  const [addressFreeText, setAddressFreeText] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderShOpen, setOrderShOpen] = useState(false);
  const [expandedPackages, setExpandedPackages] = useState<Record<string, boolean>>({});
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
  }, []);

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
      setDeliveryMode('partial');
      return;
    }
    const next: Record<string, string> = {};
    for (const ln of deliveryInputLines(detail)) {
      const open = openDeliveryQty(ln);
      next[ln.id] = open > 0 ? String(open) : '';
    }
    setQtyByLine(next);
    setDeliveryMode('partial');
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
    if (recordDelivery.warehouse_id) setWarehouseId(recordDelivery.warehouse_id);
  }, [isDeliveryLineEditMode, recordDelivery?.id]);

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
          href: `/dashboard/sales/teklif?id=${encodeURIComponent(quoteRecordForToolbar.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
        }
      : { kind: 'disabled', title: 'Bağlı teklif bulunamadı' };

    const orderStep: SalesFlowNavMode = detail
      ? {
          kind: 'href',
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
        href: `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(toolbarOrderFlow.latest_posted_invoice_id)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (faturaAktarToolbarHref) {
      invoiceStep = {
        kind: 'href',
        href: faturaAktarToolbarHref,
        label: isReturnDeliveryOrder ? 'İade faturası' : 'Fatura',
      };
    } else {
      invoiceStep = { kind: 'disabled', title: 'Faturalanacak açık miktar yok veya belge kapalı' };
    }

    const creditStep: SalesFlowNavMode = detail
      ? {
          kind: 'href',
          href: `/dashboard/sales/fatura?returnOrderId=${encodeURIComponent(detail.id)}&returnTo=${encodeURIComponent(rt)}`,
          label: 'Satış iadesi',
        }
      : { kind: 'disabled', title: '—' };

    return (
      <SalesWorkspaceFlowModalTrigger>
        <SalesFlowLinks quote={quoteStep} order={orderStep} delivery={deliveryStep} invoice={invoiceStep} credit={creditStep} />
      </SalesWorkspaceFlowModalTrigger>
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

  const thisShipmentQty = useMemo(() => linesForSubmit.reduce((s, x) => s + x.q, 0), [linesForSubmit]);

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
  }, [msg, detail, deliveryFullyComplete, isDeliveryLineEditMode, isDeliveryDocumentView]);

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

  const togglePackageExpanded = (packageLineId: string) => {
    setExpandedPackages((prev) => ({ ...prev, [packageLineId]: !(prev[packageLineId] ?? false) }));
  };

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
    <SalesWorkspaceShell style={pageVars} className="min-h-0 bg-[var(--bg)] text-[var(--text)]">
      <SalesWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-0 pt-2 sm:px-4 sm:pt-3 lg:px-5">
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain pb-4">
            <WorkspaceTopbar
              title="Satış teslimatı"
              subtitle="İrsaliye ve sevk; sonraki belge adımları üst şeritte."
              backHref={backHref}
              backLabel="Teslimat listesine dön"
              badges={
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

            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div className="space-y-3">
                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                      Sipariş seçimi
                    </span>
                    <span className="text-[10px] text-[var(--text-xxs)]">
                      Satış ve iade · irsaliyeli · açık teslim · onaylı / kısmi teslim / kısmi fatura
                    </span>
                  </div>
                  <div className="space-y-3 p-4">
                    <p className="text-[10px] text-[var(--text-xs)]">
                      {loadingList
                        ? 'Siparişler yükleniyor…'
                        : `${orderPickerSummaries.length} uygun belge önbellekte (satış + iade). Seçim penceresinde tür filtresi, liste süzümü ve 2+ karakterle sunucu araması kullanılır.`}
                    </p>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                        Sipariş / iade seç — search help
                      </label>
                      <div className="flex flex-wrap items-stretch gap-2">
                        <div
                          className="min-h-10 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-slate-50 px-3 py-2 text-sm text-[var(--text)]"
                          title={orderSearch || 'Henüz sipariş seçilmedi'}
                        >
                          {orderSearch.trim() ? (
                            <span className="line-clamp-2">{orderSearch}</span>
                          ) : (
                            <span className="text-[var(--text-xs)]">Sipariş seçmek için butona tıklayın…</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setOrderShOpen(true)}
                          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-[var(--brand-mid)] bg-[var(--brand-lt)] px-4 text-xs font-bold text-[var(--brand-text)] shadow-sm transition hover:bg-[var(--brand-mid)]/25"
                        >
                          <Search className="h-4 w-4 text-[var(--brand)]" strokeWidth={2} aria-hidden />
                          Belge seç
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-2 rounded-xl border border-[var(--brand-mid)] bg-gradient-to-br from-[var(--brand-lt)] to-[#eeedf8] p-3 sm:grid-cols-2 xl:grid-cols-4">
                      <div>
                        <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Sipariş no</p>
                        <p className="font-mono text-xs font-semibold text-[var(--brand-text)]">
                          {orderSidebarMeta?.document_no ?? (orderSidebarMeta ? orderSidebarMeta.id.slice(0, 8) : '—')}
                        </p>
                      </div>
                      <div>
                        <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Tarih / termin</p>
                        <p className="text-xs font-semibold text-[var(--brand-text)]">
                          {toTrDate(orderSidebarMeta?.order_date)} · {toTrDate(orderSidebarMeta?.due_date)}
                        </p>
                      </div>
                      <div>
                        <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Müşteri</p>
                        <p className="line-clamp-1 text-xs font-semibold text-[var(--brand-text)]">{selectedOrderPartnerLabel}</p>
                      </div>
                      <div>
                        <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Önceki irsaliye</p>
                        <p className="text-xs font-semibold text-[var(--brand-text)]">
                          {detail ? postedDeliveries.length : '—'} adet (POSTED)
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                {detail ? (
                  <>
                    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                          İrsaliye başlık bilgileri
                        </span>
                        <button
                          type="button"
                          onClick={() => setMsg('İrsaliye yazdırma yakında eklenecek.')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-[10px] font-bold text-[var(--text-sm)] shadow-sm transition hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5 text-[var(--brand)]" />
                          İrsaliye yazdır
                        </button>
                      </div>
                      <div className="grid gap-4 p-4 sm:grid-cols-2">
                        <div>
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Teslimat tarihi</label>
                          <Input type="date" className="mt-1" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
                        </div>
                        <div>
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">İrsaliye no</label>
                          <Input
                            className="mt-1 font-mono text-sm"
                            value={documentNo}
                            onChange={(e) => setDocumentNo(e.target.value)}
                            placeholder="İRS-2026-… veya boş (otomatik 3XXXXXXXXXX)"
                          />
                          <p className="mt-1 text-[10px] text-[var(--text-xxs)]">Boş bırakırsanız sistem sıradaki 10 haneli numarayı üretir.</p>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Referans / PO no</label>
                          <Input
                            className="mt-1"
                            value={referenceNo}
                            onChange={(e) => setReferenceNo(e.target.value)}
                            placeholder="Müşteri PO no… (sipariş referansı varsayılan olarak doldurulur)"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">
                            {isReturnDeliveryOrder ? 'Stok işlem deposu (iade girişi)' : 'Stok çıkış deposu'}
                          </label>
                          <select
                            className="mt-1 block h-11 w-full rounded-xl border border-[var(--border)] bg-white px-3 text-sm"
                            value={warehouseId}
                            onChange={(e) => setWarehouseId(e.target.value)}
                          >
                            <option value="">Sipariş / varsayılan</option>
                            {warehouses.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.code} — {w.name}
                              </option>
                            ))}
                          </select>
                          {!warehouseOk ? (
                            <p className="mt-1 text-xs font-semibold text-[var(--amber)]">Sipariş deposu ile aynı depoyu seçmelisiniz.</p>
                          ) : (
                            <p className="mt-1 text-[11px] text-[var(--text-xs)]">
                              {isReturnDeliveryOrder
                                ? 'İade teslimatında çıkış / müsait stok kontrolü yapılmaz; kayıt bu depoya stok girişi (603) oluşturur.'
                                : 'Siparişte depo seçiliyse aynı depo kullanılmalıdır.'}
                            </p>
                          )}
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Müşteri notu (irsaliyede görünür)</label>
                          <textarea
                            className="mt-1 min-h-[72px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="İrsaliye üzerinde görünür…"
                          />
                        </div>
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                          Lojistik &amp; taşıma
                        </span>
                        <span className="rounded-full bg-[var(--amber-lt)] px-2 py-0.5 text-[9px] font-extrabold text-[var(--amber)]">
                          {transportMethodLabel(transportMethod)}
                        </span>
                      </div>
                      <div className="p-4">
                        <p className="mb-3 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Taşıma yöntemi</p>
                        <div className="mb-6 grid gap-2 sm:grid-cols-3">
                          {TRANSPORT_CARDS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setTransportMethod(c.id)}
                              className={`rounded-xl border-2 px-3 py-3 text-left transition ${
                                transportMethod === c.id
                                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] shadow-sm ring-1 ring-[var(--brand-mid)]'
                                  : 'border-[var(--border)] bg-white hover:border-[var(--brand-mid)]/60'
                              }`}
                            >
                              <Truck className="mb-1 h-5 w-5 text-[var(--brand)]" />
                              <div className="text-xs font-bold text-[var(--text)]">{c.label}</div>
                              <div className="text-[10px] text-[var(--text-xs)]">{c.hint}</div>
                            </button>
                          ))}
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Sürücü adı</label>
                            <Input className="mt-1" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Ad soyad" />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Telefon</label>
                            <Input className="mt-1" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="+90 …" />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Araç plakası</label>
                            <Input className="mt-1 font-mono" value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Araç tipi</label>
                            <select
                              className="mt-1 block h-11 w-full rounded-xl border border-[var(--border)] bg-white px-3 text-sm"
                              value={vehicleType}
                              onChange={(e) => setVehicleType(e.target.value)}
                            >
                              {VEHICLE_TYPE_OPTIONS.map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="mt-5 border-t border-[var(--border-lt)] pt-4">
                          <p className="mb-3 flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                            <Package2 className="h-3.5 w-3.5 text-[var(--brand)]" />
                            Paket &amp; ağırlık
                          </p>
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div className="rounded-xl border border-[var(--border)] bg-slate-50/80 p-3">
                              <p className="text-[9px] font-extrabold uppercase text-[var(--text-xxs)]">Koli sayısı</p>
                              <Input
                                className="mt-1 border-0 bg-transparent p-0 text-lg font-bold tabular-nums shadow-none focus:ring-0"
                                value={packageCount}
                                onChange={(e) => setPackageCount(e.target.value)}
                                placeholder="0"
                              />
                              <p className="text-[9px] text-[var(--text-xxs)]">Adet</p>
                            </div>
                            <div className="rounded-xl border border-[var(--border)] bg-slate-50/80 p-3">
                              <p className="text-[9px] font-extrabold uppercase text-[var(--text-xxs)]">Brüt ağırlık</p>
                              <Input
                                className="mt-1 border-0 bg-transparent p-0 text-lg font-bold tabular-nums shadow-none focus:ring-0"
                                value={grossWeightKg}
                                onChange={(e) => setGrossWeightKg(e.target.value)}
                                placeholder="0"
                              />
                              <p className="text-[9px] text-[var(--text-xxs)]">kg</p>
                            </div>
                            <div className="rounded-xl border border-[var(--border)] bg-slate-50/80 p-3">
                              <p className="text-[9px] font-extrabold uppercase text-[var(--text-xxs)]">Hacim</p>
                              <Input
                                className="mt-1 border-0 bg-transparent p-0 text-lg font-bold tabular-nums shadow-none focus:ring-0"
                                value={volumeM3}
                                onChange={(e) => setVolumeM3(e.target.value)}
                                placeholder="0"
                              />
                              <p className="text-[9px] text-[var(--text-xxs)]">m³</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                      <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Sevk adresi</span>
                      </div>
                      <div className="space-y-3 p-4">
                        <div className="flex items-start gap-2 rounded-lg border border-[var(--blue-lt)] bg-[var(--blue-lt)] px-3 py-2 text-[11px] text-[var(--blue)]">
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            <strong>Sevk adresi</strong> — irsaliyede anlık görüntü olarak saklanır; sonradan cari adresi değişse bile bu kayıt
                            değişmez.
                          </span>
                        </div>
                        <div>
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Cari adres seçimi</label>
                          {partner && partner.addresses.length > 0 ? (
                            <select
                              className="mt-1 block h-11 w-full rounded-xl border border-[var(--border)] bg-white px-3 text-sm"
                              value={addressIdx}
                              onChange={(e) => setAddressIdx(e.target.value)}
                            >
                              <option value="">Seçin</option>
                              {partner.addresses.map((a, i) => (
                                <option key={`${i}-${a.label}`} value={String(i)}>
                                  {formatAddress(a)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <p className="mt-1 text-xs text-amber-800">Cari adresi yüklenemedi; aşağıya serbest metin girin.</p>
                          )}
                        </div>
                        <div>
                          <label className="text-[10px] font-extrabold uppercase text-[var(--text-xs)]">Adres ek metin</label>
                          <textarea
                            className="mt-1 min-h-[72px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                            value={addressFreeText}
                            onChange={(e) => setAddressFreeText(e.target.value)}
                            placeholder="Kapı, iletişim, yönlendirme…"
                          />
                        </div>
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                          Teslimat kalemleri
                        </span>
                        {isDeliveryDocumentView ? (
                          <span className="max-w-[min(100%,280px)] text-[10px] font-semibold leading-snug text-[var(--text-xs)]">
                            Bu irsaliye kaydı — &quot;Bu irs.&quot; sütunu bu belgedeki miktarı gösterir.
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex rounded-lg border border-[var(--border)] bg-white p-0.5 text-[10px] font-bold">
                              <button
                                type="button"
                                onClick={() => setDeliveryMode('partial')}
                                className={`rounded-md px-2.5 py-1 transition ${
                                  deliveryMode === 'partial'
                                    ? 'bg-[var(--brand)] text-white shadow-sm'
                                    : 'text-[var(--text-xs)] hover:bg-slate-50'
                                }`}
                              >
                                Kısmi
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeliveryMode('full');
                                  fillAllOpen();
                                }}
                                className={`rounded-md px-2.5 py-1 transition ${
                                  deliveryMode === 'full'
                                    ? 'bg-[var(--brand)] text-white shadow-sm'
                                    : 'text-[var(--text-xs)] hover:bg-slate-50'
                                }`}
                              >
                                Tam açık
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={fillAllOpen}
                              className="rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2.5 py-1 text-[10px] font-bold text-[var(--teal)] transition hover:bg-teal-100"
                            >
                              Tüm açık miktarları doldur
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="overflow-x-auto p-3 sm:p-4">
                        <table className={cn('w-full min-w-[520px] text-left text-sm', isDeliveryDocumentView && SALES_VIEW_TABLE_CLASS)}>
                          <thead>
                            <tr className="border-b border-[var(--border)] text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                              <th className="py-2 pr-3">Ürün / satır</th>
                              <th className="py-2 pr-3">İlerleme</th>
                              <th className="py-2 pr-2 text-right">Sip.</th>
                              <th className="py-2 pr-2 text-right">Tes.</th>
                              <th className="py-2 pr-2 text-right">Fat.</th>
                              <th className="py-2 pr-2 text-right">Açık</th>
                              <th className="py-2 text-right">Bu irs.</th>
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
                            {visibleLineRowsForDeliveryTable.map((row) => {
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
                              const draftCap = isDeliveryLineEditMode ? docQThis + open : open;
                              const strikeRow = isDeliveryDocumentView && docQThis <= 0;
                              const draft = underPkg
                                ? 0
                                : isDeliveryDocumentView
                                  ? docQThis
                                  : parseQty(qtyByLine[ln.id] ?? '');
                              const safeOrd = Math.max(ord, 1e-6);
                              const wInv = Math.min(100, (inv / safeOrd) * 100);
                              const wDelExtra = Math.min(100, (Math.max(0, del - inv) / safeOrd) * 100);
                              const wOpen = Math.min(100, (Math.max(0, ord - del) / safeOrd) * 100);
                              const expandToggle =
                                row.isPackageRoot && childN > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => togglePackageExpanded(ln.id)}
                                    className="mr-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-white text-[var(--brand)] transition hover:bg-[var(--brand-lt)]"
                                    title={expandedPackages[ln.id] ? 'Alt kalemleri gizle' : 'Alt kalemleri göster'}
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
                                <tr
                                  key={ln.id}
                                  className={`border-b border-[var(--border-lt)] align-top ${
                                    row.isPackageRoot ? 'bg-[var(--brand-lt)]/50' : ''
                                  } ${strikeRow ? 'text-slate-500' : ''}`}
                                >
                                  <td className={`py-3 pr-3 ${strikeRow ? 'line-through decoration-slate-400' : ''}`}>
                                    <div className={`flex items-start gap-0 ${row.depth > 0 ? 'pl-4' : ''}`}>
                                      {row.depth > 0 ? (
                                        <span className="mr-1 shrink-0 text-[11px] text-[var(--text-xxs)]">↳</span>
                                      ) : null}
                                      {row.depth === 0 ? expandToggle : null}
                                      <div className="min-w-0 flex-1">
                                        <div className="font-semibold text-[var(--text)]">{ln.material_name_snapshot}</div>
                                        <div className="text-[11px] text-[var(--text-xs)]">
                                          {row.isPackageRoot ? (
                                            <span className="font-bold text-[var(--brand)]">Paket üst kalem</span>
                                          ) : (
                                            ln.line_kind
                                          )}
                                          {ln.material_type_snapshot ? ` · ${ln.material_type_snapshot}` : ''}
                                          {row.isPackageRoot && childN > 0 ? (
                                            <span className="ml-1 font-semibold text-[var(--text-xxs)]">({childN} alt kalem)</span>
                                          ) : null}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className={`py-3 pr-3 ${strikeRow ? 'line-through decoration-slate-400' : ''}`}>
                                    <div className="relative h-2.5 w-full max-w-[160px] overflow-hidden rounded-full bg-slate-200">
                                      <div className="absolute inset-0 flex">
                                        <div className="h-full bg-emerald-600" style={{ width: `${wInv}%` }} />
                                        <div className="h-full bg-[var(--teal)]" style={{ width: `${wDelExtra}%` }} />
                                        <div className="h-full bg-slate-100" style={{ width: `${wOpen}%` }} />
                                      </div>
                                      {!underPkg && draft > 0 ? (
                                        <div
                                          className="absolute bottom-0 left-0 top-0 bg-[var(--brand)]/55"
                                          style={{
                                            width: `${Math.min(100, ((del + Math.min(draft, draftCap)) / safeOrd) * 100)}%`,
                                          }}
                                          title="Bu teslimat taslağı"
                                        />
                                      ) : null}
                                    </div>
                                    <p className="mt-1 text-[9px] text-[var(--text-xxs)]">Yeşil: faturalanan · Turkuaz: teslim · Gri: açık</p>
                                  </td>
                                  <td
                                    className={`py-3 pr-2 text-right tabular-nums text-[var(--text-sm)] ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {ord}
                                  </td>
                                  <td
                                    className={`py-3 pr-2 text-right tabular-nums text-[var(--teal)] ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {del}
                                  </td>
                                  <td
                                    className={`py-3 pr-2 text-right tabular-nums text-emerald-800 ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {inv}
                                  </td>
                                  <td
                                    className={`py-3 pr-2 text-right tabular-nums font-semibold text-[var(--amber)] ${strikeRow ? 'line-through decoration-slate-400' : ''}`}
                                  >
                                    {open}
                                  </td>
                                  <td className={`py-3 text-right ${strikeRow ? 'line-through decoration-slate-400' : ''}`}>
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
                                      <Input
                                        className="ml-auto h-9 w-[88px] text-right tabular-nums"
                                        value={qtyByLine[ln.id] ?? ''}
                                        onChange={(e) =>
                                          setQtyByLine((p) => ({
                                            ...p,
                                            [ln.id]: e.target.value,
                                          }))
                                        }
                                        disabled={draftCap <= 0}
                                        placeholder="0"
                                      />
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>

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

              <aside className="space-y-3 lg:sticky lg:top-[68px] lg:self-start">
                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Cari kartı</span>
                  </div>
                  <div className="space-y-2 p-4 text-sm">
                    {partner ? (
                      <>
                        <p className="font-bold text-[var(--text)]">{partnerDisplayName(partner)}</p>
                        <p className="text-xs text-[var(--text-xs)]">
                          Kod: <span className="font-mono font-semibold">{partner.code}</span>
                        </p>
                        {partner.tax_id ? (
                          <p className="text-xs text-[var(--text-xs)]">
                            VKN/TCKN: <span className="font-mono">{partner.tax_id}</span>
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-xs text-[var(--text-xs)]">{detail ? 'Cari yükleniyor…' : 'Sipariş seçilmedi.'}</p>
                    )}
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Teslimat özeti</span>
                  </div>
                  <div className="space-y-3 p-4 text-sm">
                    {detail && deliveryFullyComplete ? (
                      <p className="rounded-lg border border-[var(--green-bd)] bg-[var(--green-lt)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--green)]">
                        Teslimat tamam
                      </p>
                    ) : null}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-xs)]">Bu belgedeki kalem</span>
                      <span className="font-bold text-[var(--brand)]">{linesForSubmit.length}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-xs)]">Bu belgedeki miktar</span>
                      <span className="font-bold tabular-nums text-[var(--text)]">{thisShipmentQty.toLocaleString('tr-TR')}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--border-lt)] pt-2">
                      <span className="text-[var(--text-xs)]">Önceki POSTED irsaliye</span>
                      <span className="font-semibold">{detail ? postedDeliveries.length : '—'}</span>
                    </div>
                    {postedDeliveries.length > 0 ? (
                      <ul className="max-h-36 space-y-1 overflow-y-auto text-[11px] text-[var(--text-xs)]">
                        {postedDeliveries.slice(0, 8).map((d) => (
                          <li key={d.id} className="flex justify-between gap-2 rounded-md bg-slate-50 px-2 py-1">
                            <span className="truncate font-mono">{d.document_no ?? d.id.slice(0, 8)}</span>
                            <span className="shrink-0 text-[var(--text-xxs)]">{toTrDate(d.delivery_date)}</span>
                          </li>
                        ))}
                        {postedDeliveries.length > 8 ? (
                          <li className="text-center text-[10px] text-[var(--text-xxs)]">+{postedDeliveries.length - 8} daha…</li>
                        ) : null}
                      </ul>
                    ) : null}
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="flex items-center gap-2 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <ListChecks className="h-4 w-4 text-[var(--brand)]" />
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Hazırlık</span>
                  </div>
                  <ul className="space-y-2 p-4 text-[13px]">
                    {deliveryFullyComplete ? (
                      <li className="flex items-start gap-2 rounded-md border border-[var(--green-bd)] bg-[var(--green-lt)]/80 px-2 py-1.5">
                        <Check className="mt-0.5 h-4 w-4 text-[var(--green)]" />
                        <span className="text-[12px] font-semibold text-emerald-900">Siparişte yeni teslimat gerekmiyor (tamam)</span>
                      </li>
                    ) : null}
                    <li className="flex items-start gap-2">
                      {checklist.hasDate ? <Check className="mt-0.5 h-4 w-4 text-[var(--green)]" /> : <span className="mt-1 h-2 w-2 rounded-full bg-slate-300" />}
                      <span className={checklist.hasDate ? 'text-[var(--text-sm)]' : 'text-[var(--text-xs)]'}>Teslimat tarihi</span>
                    </li>
                    <li className="flex items-start gap-2">
                      {deliveryFullyComplete ? (
                        <span className="mt-1 h-2 w-2 rounded-full bg-slate-300" />
                      ) : checklist.hasLines ? (
                        <Check className="mt-0.5 h-4 w-4 text-[var(--green)]" />
                      ) : (
                        <span className="mt-1 h-2 w-2 rounded-full bg-slate-300" />
                      )}
                      <span
                        className={
                          deliveryFullyComplete
                            ? 'text-[var(--text-xs)] line-through opacity-70'
                            : checklist.hasLines
                              ? 'text-[var(--text-sm)]'
                              : 'text-[var(--text-xs)]'
                        }
                      >
                        En az bir satırda miktar
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      {checklist.hasAddress ? <Check className="mt-0.5 h-4 w-4 text-[var(--green)]" /> : <span className="mt-1 h-2 w-2 rounded-full bg-slate-300" />}
                      <span className={checklist.hasAddress ? 'text-[var(--text-sm)]' : 'text-[var(--text-xs)]'}>Sevk adresi / metin</span>
                    </li>
                    <li className="flex items-start gap-2">
                      {checklist.warehouseOk ? <Check className="mt-0.5 h-4 w-4 text-[var(--green)]" /> : <span className="mt-1 h-2 w-2 rounded-full bg-amber-400" />}
                      <span className={checklist.warehouseOk ? 'text-[var(--text-sm)]' : 'text-[var(--amber)]'}>Depo siparişle uyumlu</span>
                    </li>
                  </ul>
                </section>
              </aside>
            </div>
          </div>

          <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full shrink-0 rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
            <WorkspaceFooterTotalsSection
              metrics={
                <>
                  <span>
                    Bu sevk satırı: <strong>{linesForSubmit.length}</strong>
                  </span>
                  <span>
                    Sevk miktarı (toplam):{' '}
                    <strong className="tabular-nums">{thisShipmentQty}</strong>
                  </span>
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
                  {isDeliveryLineEditMode ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-w-[200px] shrink-0 rounded-xl"
                      disabled={busy}
                      onClick={goNewDeliveryFromEdit}
                    >
                      Yeni teslimat oluştur
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={teslimatSubmitDisabled} className="min-w-[180px] shrink-0">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Teslimatı kaydet'}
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
