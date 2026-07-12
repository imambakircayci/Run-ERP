'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import {
  getSalesOrder,
  listSalesDeliveries,
  listSalesInvoices,
  listSalesOrders,
  type SalesDeliveryListItem,
  type SalesInvoiceListItem,
  type SalesOrderHeaderResponse,
} from '@/features/sales/services/salesApi';
import type { PartnerResponse } from '@/types';
import type { DeliveryPickerKindFilter } from '@/features/sales/utils/salesOrderDeliveryComplete';

export type InvoiceDocumentPickerMainTab = 'order_linked' | 'invoice_linked';

export type SalesInvoiceCreditDocumentPickerDialogProps = {
  open: boolean;
  onClose: () => void;
  /** Satış faturası: yalnız sipariş/teslimat (NORMAL); İade faturası: iade kaynakları + fatura sekmesi */
  pickerMode: 'sales' | 'credit';
  partners: PartnerResponse[];
  /** listSalesOrders `status` (örn. CONFIRMED,PARTIALLY_DELIVERED,…) */
  invoiceOrderStatusFilter: string;
  hasInvoiceableOpenQuantity: (o: SalesOrderHeaderResponse) => boolean;
  /** RETURN sipariş — henüz iade faturası ile tamamlanmamış satır var */
  hasReturnOrderOpenCreditInvoiceNeed: (o: SalesOrderHeaderResponse) => boolean;
  deliveryListUninvoicedQty: (d: SalesDeliveryListItem) => number;
  /** İade teslimatında iade faturası için kalan miktar */
  deliveryListOpenCreditInvoiceQty: (d: SalesDeliveryListItem) => number;
  onPickSalesOrderInvoice: (o: SalesOrderHeaderResponse) => void;
  /** Satış faturası — aynı müşteriye ait bir veya birden fazla sipariş seçimi */
  onPickSalesOrders: (orders: SalesOrderHeaderResponse[]) => void;
  /** Açılışta ön-seçili gelecek siparişler (mevcut seçim); satış faturasında kullanılır. */
  initialSelectedOrders?: SalesOrderHeaderResponse[];
  /** İade siparişi — iade faturası kabuğu */
  onPickReturnOrderCredit: (orderId: string) => void;
  onPickDeliveryInvoice: (d: SalesDeliveryListItem) => void;
  /** İade teslimatından kaynaklı iade fatura akışı */
  onPickReturnDeliveryCredit: (d: SalesDeliveryListItem) => void;
  /** Kayıtlı normal fatura → iade faturası başlat */
  onPickPostedInvoiceCredit: (invoiceId: string) => void;
};

function orderIsReturn(o: SalesOrderHeaderResponse): boolean {
  return (o.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
}

function filterOrdersByKind(
  rows: SalesOrderHeaderResponse[],
  kind: DeliveryPickerKindFilter,
): SalesOrderHeaderResponse[] {
  if (kind === 'orders') return rows.filter((o) => !orderIsReturn(o));
  if (kind === 'returns') return rows.filter((o) => orderIsReturn(o));
  return rows;
}

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString('tr-TR');
}

function mergeById<T extends { id: string }>(prev: T[], chunk: T[]): T[] {
  const m = new Map(prev.map((x) => [x.id, x]));
  for (const x of chunk) m.set(x.id, x);
  return [...m.values()];
}

const INITIAL_PAGE_LIMIT = 150;
const EXPAND_PAGE_LIMIT = 100;

/** Eski fatura picker stilleri pageVars kaldırıldıktan sonra dialog içinde alias. */
const pickerDialogVars: CSSProperties = {
  ['--brand' as string]: 'var(--primary)',
  ['--brand-lt' as string]: 'var(--primary-soft)',
  ['--brand-mid' as string]: 'rgba(0, 102, 204, 0.35)',
  ['--brand-text' as string]: 'var(--primary-strong)',
  ['--text' as string]: 'var(--text-heading)',
  ['--text-sm' as string]: 'var(--text-body)',
  ['--text-xs' as string]: 'var(--text-muted)',
  ['--text-xxs' as string]: '#94a3b8',
  ['--border' as string]: 'var(--border)',
  ['--border-lt' as string]: 'var(--border-soft)',
  ['--green' as string]: 'var(--success)',
  ['--teal-bd' as string]: '#99f6e4',
  ['--teal-lt' as string]: '#f0fdfa',
  ['--teal' as string]: '#0d9488',
};

export function SalesInvoiceCreditDocumentPickerDialog({
  open,
  onClose,
  pickerMode,
  partners,
  invoiceOrderStatusFilter,
  hasInvoiceableOpenQuantity,
  hasReturnOrderOpenCreditInvoiceNeed,
  deliveryListUninvoicedQty,
  deliveryListOpenCreditInvoiceQty,
  onPickSalesOrderInvoice,
  onPickSalesOrders,
  initialSelectedOrders,
  onPickReturnOrderCredit,
  onPickDeliveryInvoice,
  onPickReturnDeliveryCredit,
  onPickPostedInvoiceCredit,
}: SalesInvoiceCreditDocumentPickerDialogProps) {
  const [mainTab, setMainTab] = useState<InvoiceDocumentPickerMainTab>('order_linked');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [kindFilter, setKindFilter] = useState<DeliveryPickerKindFilter>('all');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [orders, setOrders] = useState<SalesOrderHeaderResponse[]>([]);
  const [deliveries, setDeliveries] = useState<SalesDeliveryListItem[]>([]);
  const [postedInvoices, setPostedInvoices] = useState<SalesInvoiceListItem[]>([]);
  const [deliveryOrderIsReturn, setDeliveryOrderIsReturn] = useState<Map<string, boolean>>(new Map());
  const orderApiSkipRef = useRef(0);
  const deliveryApiSkipRef = useRef(0);
  const invoiceApiSkipRef = useRef(0);
  const [ordersHasMore, setOrdersHasMore] = useState(true);
  const [deliveriesHasMore, setDeliveriesHasMore] = useState(true);
  const [invoicesHasMore, setInvoicesHasMore] = useState(true);

  const deliveryKindRef = useRef<Map<string, boolean>>(new Map());
  useEffect(() => {
    deliveryKindRef.current = deliveryOrderIsReturn;
  }, [deliveryOrderIsReturn]);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const filteredOrders = useMemo(() => {
    const base = pickerMode === 'credit' ? orders : filterOrdersByKind(orders, kindFilter);
    const qq = q.trim().toLocaleLowerCase('tr-TR');
    if (!qq) return base;
    return base.filter((o) => {
      const p = partnerById.get(o.partner_id);
      const hay = `${o.document_no ?? ''} ${o.reference_no ?? ''} ${o.id} ${p?.code ?? ''} ${
        p ? partnerDisplayName(p) : ''
      }`.toLocaleLowerCase('tr-TR');
      return hay.includes(qq);
    });
  }, [orders, kindFilter, pickerMode, q, partnerById]);

  const filteredDeliveries = useMemo(() => {
    const rows = deliveries.filter((d) => {
      const isRet = deliveryOrderIsReturn.get(d.sales_order_id) ?? false;
      if (pickerMode === 'credit') return true;
      if (kindFilter === 'orders') return !isRet;
      if (kindFilter === 'returns') return isRet;
      return true;
    });
    const qq = q.trim().toLocaleLowerCase('tr-TR');
    if (!qq) return rows;
    return rows.filter((d) => {
      const p = partnerById.get(d.partner_id);
      const hay = `${d.document_no ?? ''} ${d.order_document_no ?? ''} ${d.order_reference_no ?? ''} ${d.id} ${
        p?.code ?? ''
      } ${p ? partnerDisplayName(p) : ''}`.toLocaleLowerCase('tr-TR');
      return hay.includes(qq);
    });
  }, [deliveries, deliveryOrderIsReturn, kindFilter, pickerMode, q, partnerById]);

  const filteredPostedInvoices = useMemo(() => {
    const qq = q.trim().toLocaleLowerCase('tr-TR');
    if (!qq) return postedInvoices;
    return postedInvoices.filter((x) => {
      const p = partnerById.get(x.partner_id);
      const hay = `${x.document_no ?? ''} ${x.order_document_no ?? ''} ${x.id} ${
        p ? `${p.code} ${partnerDisplayName(p)}` : ''
      }`.toLocaleLowerCase('tr-TR');
      return hay.includes(qq);
    });
  }, [postedInvoices, q, partnerById]);

  const buildDeliveryReturnKindMap = useCallback(async (delRows: SalesDeliveryListItem[]) => {
    const map = new Map<string, boolean>();
    const needFetch: string[] = [];
    for (const d of delRows) {
      const sk = d.sales_order_kind;
      if (sk != null && String(sk).trim() !== '') {
        map.set(d.sales_order_id, String(sk).trim().toUpperCase() === 'RETURN');
      } else if (!map.has(d.sales_order_id)) {
        needFetch.push(d.sales_order_id);
      }
    }
    const ids = [...new Set(needFetch)].slice(0, 56);
    await Promise.all(
      ids.map(async (id) => {
        try {
          const o = await getSalesOrder(id);
          map.set(id, orderIsReturn(o));
        } catch {
          map.set(id, false);
        }
      }),
    );
    return map;
  }, []);

  const syncDocuments = useCallback(
    async (mode: 'replace' | 'append') => {
      const replace = mode === 'replace';
      const pageLimit = replace ? INITIAL_PAGE_LIMIT : EXPAND_PAGE_LIMIT;
      const oSkip = replace ? 0 : orderApiSkipRef.current;
      const dSkip = replace ? 0 : deliveryApiSkipRef.current;
      const iSkip = replace ? 0 : invoiceApiSkipRef.current;

      if (replace) setLoading(true);
      else setLoadingMore(true);

      try {
        if (mainTab === 'order_linked') {
          const [orows, drows] = await Promise.all([
            listSalesOrders({
              skip: oSkip,
              limit: pageLimit,
              status: invoiceOrderStatusFilter,
            }),
            listSalesDeliveries({
              skip: dSkip,
              limit: pageLimit,
              status: 'POSTED',
            }),
          ]);

          const deltaKindMap = await buildDeliveryReturnKindMap(drows);
          const mergedKindMap = replace ? deltaKindMap : new Map([...deliveryKindRef.current, ...deltaKindMap]);

          let ordersEligible: SalesOrderHeaderResponse[];
          let delEligible: SalesDeliveryListItem[];

          if (pickerMode === 'sales') {
            ordersEligible = orows.filter(
              (o) =>
                o.status !== 'DRAFT' &&
                o.status !== 'CANCELLED' &&
                !orderIsReturn(o) &&
                o.delivery_note_policy !== 'REQUIRED' &&
                hasInvoiceableOpenQuantity(o),
            );
            delEligible = drows.filter(
              (d) => deliveryListUninvoicedQty(d) > 0 && !(mergedKindMap.get(d.sales_order_id) ?? false),
            );
          } else {
            ordersEligible = orows.filter(
              (o) =>
                o.status !== 'DRAFT' &&
                o.status !== 'CANCELLED' &&
                orderIsReturn(o) &&
                hasReturnOrderOpenCreditInvoiceNeed(o),
            );
            delEligible = drows.filter(
              (d) =>
                (mergedKindMap.get(d.sales_order_id) ?? false) &&
                (deliveryListOpenCreditInvoiceQty(d) > 0 || deliveryListUninvoicedQty(d) > 0),
            );
          }

          setOrdersHasMore(orows.length >= pageLimit);
          setDeliveriesHasMore(drows.length >= pageLimit);
          orderApiSkipRef.current = oSkip + orows.length;
          deliveryApiSkipRef.current = dSkip + drows.length;

          setOrders((prev) => mergeById(replace ? [] : prev, ordersEligible));
          setDeliveries((prev) => mergeById(replace ? [] : prev, delEligible));
          setDeliveryOrderIsReturn(() => mergedKindMap);
          deliveryKindRef.current = mergedKindMap;
        } else {
          const inv = await listSalesInvoices({
            skip: iSkip,
            limit: pageLimit,
            status: 'POSTED',
            invoice_kind: 'STANDARD',
          });
          const rows = inv.filter((x) => String(x.return_coverage ?? '').toUpperCase() !== 'FULL');
          setInvoicesHasMore(inv.length >= pageLimit);
          invoiceApiSkipRef.current = iSkip + inv.length;
          setPostedInvoices((prev) => mergeById(replace ? [] : prev, rows));
        }
      } catch {
        if (replace) {
          setOrders([]);
          setDeliveries([]);
          setPostedInvoices([]);
          setDeliveryOrderIsReturn(new Map());
          deliveryKindRef.current = new Map();
          orderApiSkipRef.current = 0;
          deliveryApiSkipRef.current = 0;
          invoiceApiSkipRef.current = 0;
          setOrdersHasMore(false);
          setDeliveriesHasMore(false);
          setInvoicesHasMore(false);
        }
      } finally {
        if (replace) setLoading(false);
        else setLoadingMore(false);
      }
    },
    [
      mainTab,
      pickerMode,
      invoiceOrderStatusFilter,
      hasInvoiceableOpenQuantity,
      hasReturnOrderOpenCreditInvoiceNeed,
      deliveryListUninvoicedQty,
      deliveryListOpenCreditInvoiceQty,
      buildDeliveryReturnKindMap,
    ],
  );

  const appendDocuments = useCallback(() => void syncDocuments('append'), [syncDocuments]);

  useEffect(() => {
    if (!open) return;
    setMainTab('order_linked');
    setKindFilter('all');
    setQ('');
    setSelectedOrderIds(
      pickerMode === 'sales' ? (initialSelectedOrders ?? []).map((o) => o.id) : [],
    );
    setOrders([]);
    setDeliveries([]);
    setPostedInvoices([]);
    setDeliveryOrderIsReturn(new Map());
    deliveryKindRef.current = new Map();
    orderApiSkipRef.current = 0;
    deliveryApiSkipRef.current = 0;
    invoiceApiSkipRef.current = 0;
    setOrdersHasMore(true);
    setDeliveriesHasMore(true);
    setInvoicesHasMore(true);
    setLoadingMore(false);
  }, [open, pickerMode, initialSelectedOrders]);

  useEffect(() => {
    if (!open) return;
    void syncDocuments('replace');
  }, [open, mainTab, pickerMode, syncDocuments]);

  const onPickOrderRow = (o: SalesOrderHeaderResponse) => {
    if (orderIsReturn(o)) {
      onPickReturnOrderCredit(o.id);
    } else {
      onPickSalesOrderInvoice(o);
    }
    onClose();
  };

  const onPickDeliveryRow = (d: SalesDeliveryListItem) => {
    const isRet = deliveryOrderIsReturn.get(d.sales_order_id) ?? false;
    if (isRet) {
      onPickReturnDeliveryCredit(d);
    } else {
      onPickDeliveryInvoice(d);
    }
    onClose();
  };

  /** Satış faturasında siparişler çoklu seçilebilir; backend çoklu siparişte aynı müşteri,
   *  para birimi, döviz kuru VE depo şartını arar (aksi halde 400). UI'da alan-bazlı engelleme. */
  const salesMultiMode = pickerMode === 'sales';
  const lockedOrder =
    selectedOrderIds.length > 0
      ? orders.find((o) => o.id === selectedOrderIds[0]) ??
        (initialSelectedOrders ?? []).find((o) => o.id === selectedOrderIds[0]) ??
        null
      : null;
  const normCurrency = (c?: string | null) => ((c ?? 'TRY').trim().toUpperCase() || 'TRY');
  const normRate = (r?: string | number | null) => {
    if (r == null || String(r).trim() === '') return null;
    const n = Number(String(r).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  /** Çoklu seçimde bu sipariş ilk seçilenle birleştirilemiyorsa nedeni döner; uygunsa null. */
  const multiOrderMismatchReason = (o: SalesOrderHeaderResponse): string | null => {
    if (!lockedOrder || o.id === lockedOrder.id) return null;
    if (o.partner_id !== lockedOrder.partner_id) return 'Farklı müşteri — aynı faturaya eklenemez';
    if (normCurrency(o.currency_code) !== normCurrency(lockedOrder.currency_code))
      return 'Farklı para birimi — aynı faturaya eklenemez';
    if (normRate(o.exchange_rate) !== normRate(lockedOrder.exchange_rate))
      return 'Farklı döviz kuru — aynı faturaya eklenemez';
    if ((o.warehouse_id ?? '') !== (lockedOrder.warehouse_id ?? ''))
      return 'Farklı depo — aynı faturaya eklenemez';
    return null;
  };

  const toggleOrderSelected = (o: SalesOrderHeaderResponse) => {
    setSelectedOrderIds((prev) =>
      prev.includes(o.id) ? prev.filter((x) => x !== o.id) : [...prev, o.id],
    );
  };

  const confirmSelectedOrders = () => {
    const initialById = new Map((initialSelectedOrders ?? []).map((o) => [o.id, o]));
    const picked = selectedOrderIds
      .map((id) => orders.find((o) => o.id === id) ?? initialById.get(id))
      .filter((o): o is SalesOrderHeaderResponse => o != null);
    if (picked.length === 0) return;
    onPickSalesOrders(picked);
    onClose();
  };

  const expandListShown =
    (mainTab === 'order_linked' && (ordersHasMore || deliveriesHasMore)) ||
    (mainTab === 'invoice_linked' && pickerMode === 'credit' && invoicesHasMore);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Belge seç"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <Card
        noPadding
        style={pickerDialogVars as CSSProperties}
        className="flex max-h-[min(92vh,760px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[var(--text)]">
              {pickerMode === 'sales' ? 'Satış faturası — belge seç' : 'İade faturası — belge seç'}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-xs)]">
              {pickerMode === 'sales'
                ? 'Faturalanabilir siparişler ve teslimatlar doğrudan listelenir. Arama kutusu yalnızca yüklenen listede süzer; daha fazlası için Listeyi genişlet düğmesine tıklayın.'
                : 'İade için uygun sipariş, teslimat veya kaynak fatura doğrudan listelenir. Arama kutusu yüklenen listede süzer; devamı Listeyi genişlet ile gelir.'}
            </p>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-[var(--text-xs)] hover:bg-slate-200"
            onClick={onClose}
            aria-label="Kapat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2 border-b border-[var(--border)] px-5 py-3">
          <button
            type="button"
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              mainTab === 'order_linked'
                ? 'bg-[var(--brand)] text-white shadow-sm'
                : 'border border-[var(--border)] bg-white text-[var(--text-sm)] hover:bg-slate-50'
            }`}
            onClick={() => setMainTab('order_linked')}
          >
            Sipariş ilişkili
          </button>
          {pickerMode === 'credit' ? (
          <button
            type="button"
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              mainTab === 'invoice_linked'
                ? 'bg-[var(--brand)] text-white shadow-sm'
                : 'border border-[var(--border)] bg-white text-[var(--text-sm)] hover:bg-slate-50'
            }`}
            onClick={() => setMainTab('invoice_linked')}
          >
            Fatura ilişkili
          </button>
          ) : null}
        </div>

        <div className="border-b border-[var(--border)] px-5 py-3">
          {mainTab === 'order_linked' && pickerMode === 'sales' ? (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-xs)]" htmlFor="inv-picker-kind">
                Tür
              </label>
              <select
                id="inv-picker-kind"
                className="h-9 min-w-[200px] rounded-xl border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--text)] shadow-sm outline-none focus:border-[var(--brand)]"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as DeliveryPickerKindFilter)}
              >
                <option value="all">Tümü</option>
                <option value="orders">Satış</option>
                <option value="returns">İade</option>
              </select>
            </div>
          ) : null}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-xxs)]" />
            <Input
              className="pl-10"
              placeholder={
                mainTab === 'order_linked'
                  ? 'Sipariş / irsaliye no veya müşteri…'
                  : 'Kaynak fatura no veya müşteri…'
              }
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-10 w-10 animate-spin text-[var(--brand)]" />
            </div>
          ) : (
            <>
          {mainTab === 'invoice_linked' ? (
            <>
              <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-xs)]">
                Kayıtlı satış faturaları (kaynak)
              </p>
              {filteredPostedInvoices.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--text-xs)]">Kayıt bulunamadı.</p>
              ) : (
                <ul className="space-y-2">
                  {filteredPostedInvoices.map((inv) => {
                    const p = partnerById.get(inv.partner_id);
                    return (
                      <li key={inv.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onPickPostedInvoiceCredit(inv.id);
                            onClose();
                          }}
                          className="w-full rounded-xl border border-[var(--border-lt)] bg-white px-4 py-3 text-left transition hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]/40"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-primary-soft px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-primary">
                              {String(inv.return_coverage ?? 'NONE').toUpperCase() === 'PARTIAL' ? 'Kısmi iade' : 'Kaynak'}
                            </span>
                            <span className="font-mono text-sm font-bold text-[var(--brand)]">
                              {inv.document_no ?? inv.id.slice(0, 8)}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-2 text-[11px] text-[var(--text-xs)]">
                            <span>{toTrDate(inv.invoice_date)}</span>
                            <span className="text-[var(--text-xxs)]">
                              Kalan iade (KDV dahil):{' '}
                              {Number(String(inv.returnable_amount_local ?? '0').replace(',', '.')).toLocaleString('tr-TR', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              {inv.currency_code}
                            </span>
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[10px] text-[var(--text-xxs)]">
                            {p ? `${p.code} — ${partnerDisplayName(p)}` : inv.partner_id.slice(0, 8)}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : (
            <>
              <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-xs)]">
                {pickerMode === 'sales' ? 'Siparişler (satış faturalanabilir)' : 'İade siparişleri'}
              </p>
              {salesMultiMode ? (
                <p className="mb-2 px-1 text-[11px] text-[var(--text-xs)]">
                  Aynı müşteriye ait birden fazla siparişi işaretleyip tek faturada birleştirebilirsiniz.
                </p>
              ) : null}
              {filteredOrders.length === 0 ? (
                <p className="mb-6 px-1 text-xs text-[var(--text-xxs)]">Uygun sipariş yok.</p>
              ) : (
                <ul className="mb-6 space-y-2">
                  {filteredOrders.map((o) => {
                    const p = partnerById.get(o.partner_id);
                    const ret = orderIsReturn(o);
                    const multiRow = salesMultiMode && !ret;
                    const checked = selectedOrderIds.includes(o.id);
                    const disabledReason = multiRow ? multiOrderMismatchReason(o) : null;
                    const rowDisabled = disabledReason != null;
                    const activateRow = () => {
                      if (rowDisabled) return;
                      if (multiRow) toggleOrderSelected(o);
                      else onPickOrderRow(o);
                    };
                    return (
                      <li key={o.id}>
                        <div
                          role="button"
                          tabIndex={rowDisabled ? -1 : 0}
                          aria-disabled={rowDisabled || undefined}
                          aria-pressed={multiRow ? checked : undefined}
                          onClick={activateRow}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              activateRow();
                            }
                          }}
                          className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                            checked
                              ? 'border-[var(--brand)] bg-[var(--brand-lt)]/60'
                              : 'border-[var(--border-lt)] bg-white hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]/40'
                          } ${rowDisabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`}
                        >
                          {multiRow ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              readOnly
                              tabIndex={-1}
                              className="pointer-events-none mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]"
                            />
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-[var(--brand-lt)] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[var(--brand-text)]">
                                Sipariş
                              </span>
                              {ret ? (
                                <span className="rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-teal-900">
                                  İade
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-[var(--text-xs)]">Satış</span>
                              )}
                              <span className="font-mono text-sm font-bold text-[var(--brand)]">
                                {o.document_no ?? o.id.slice(0, 8)}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-[var(--text-xs)]">
                              {toTrDate(o.order_date)}
                              {' · '}
                              {o.delivery_note_policy === 'REQUIRED' ? 'İrsaliye ile sevk' : 'Doğrudan fatura'}
                            </div>
                            <div className="mt-0.5 line-clamp-1 text-[10px] text-[var(--text-xxs)]">
                              {p ? `${p.code} — ${partnerDisplayName(p)}` : o.partner_id.slice(0, 8)}
                            </div>
                            {disabledReason ? (
                              <div className="mt-0.5 text-[9px] font-semibold text-amber-700">
                                {disabledReason}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-xs)]">
                {pickerMode === 'sales' ? 'Teslimat (satış faturası açığı)' : 'Teslimat (iade faturası açığı)'}
              </p>
              {filteredDeliveries.length === 0 ? (
                <p className="px-1 text-xs text-[var(--text-xxs)]">Uygun teslimat yok.</p>
              ) : (
                <ul className="space-y-2">
                  {filteredDeliveries.map((d) => {
                    const p = partnerById.get(d.partner_id);
                    const isRet = deliveryOrderIsReturn.get(d.sales_order_id) ?? false;
                    return (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => onPickDeliveryRow(d)}
                          className="group w-full cursor-pointer rounded-xl border border-[var(--border-lt)] bg-white px-4 py-3 text-left transition hover:border-primary/40 hover:bg-primary-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-teal-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-teal-900">
                              Teslimat
                            </span>
                            {isRet ? (
                              <span className="rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-teal-900">
                                İade
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-[var(--text-xs)]">Satış</span>
                            )}
                            <span className="font-mono text-sm font-bold text-[var(--brand)]">
                              {d.document_no ?? d.id.slice(0, 8)}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-[var(--text-xs)]">
                            {toTrDate(d.delivery_date)} · Sip: {d.order_document_no ?? d.sales_order_id.slice(0, 8)} ·{' '}
                            <span className="font-semibold">Durum: {d.status}</span>
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[10px] text-[var(--text-xxs)]">
                            {p ? `${p.code} — ${partnerDisplayName(p)}` : d.partner_id.slice(0, 8)}
                          </div>
                          <div className="mt-1 text-[10px] font-semibold text-primary opacity-0 transition group-hover:opacity-100">
                            Seç →
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
              {expandListShown ? (
                <div className="mt-6 flex flex-col items-center gap-2 border-t border-[var(--border)] pt-4">
                  <button
                    type="button"
                    aria-label="Daha fazla belge yükle"
                    disabled={loadingMore}
                    className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold text-[var(--brand)] underline-offset-4 hover:bg-slate-50 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50"
                    onClick={() => appendDocuments()}
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        <span>Yükleniyor…</span>
                      </>
                    ) : (
                      'Listeyi genişlet'
                    )}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
        {salesMultiMode && mainTab === 'order_linked' ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] bg-slate-50 px-5 py-3">
            <span className="text-xs font-semibold text-[var(--text-sm)]">
              {selectedOrderIds.length > 0
                ? `${selectedOrderIds.length} sipariş seçildi`
                : 'Siparişleri işaretleyin veya teslimat satırına tıklayın'}
            </span>
            <button
              type="button"
              disabled={selectedOrderIds.length === 0}
              onClick={confirmSelectedOrders}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              Seçili siparişleri faturala
            </button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
