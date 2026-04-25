'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Loader2,
  Printer,
  RefreshCw,
  TriangleAlert,
  Truck,
  ReceiptText,
} from 'lucide-react';

import { getPartner } from '@/features/partners/services/partnerApi';
import {
  getSalesOrder,
  getGeneralExchangeRatesByDate,
  listSalesOrders,
  postSalesInvoice,
  type SalesInvoiceHeaderResponse,
  type SalesOrderHeaderResponse,
  type SalesOrderLineResponse,
} from '@/features/sales/services/salesApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import {
  applyLineDiscounts,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { ExchangeRateDatePayload, PartnerAddressDto, PartnerResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

type ToastTone = 'brand' | 'success' | 'gray';

type Totals = {
  subtotal: number;
  discount: number;
  net: number;
  otv: number;
  vat: number;
  grand: number;
  filledCount: number;
  validLines: number;
};

const pageVars: CSSProperties = {
  '--brand': '#534AB7',
  '--brand-dk': '#3C3489',
  '--brand-lt': '#f1f0f8',
  '--brand-mid': '#c8c4f0',
  '--brand-text': '#26215C',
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

function invoiceableLines(order: SalesOrderHeaderResponse): SalesOrderLineResponse[] {
  return order.lines.filter((l) => l.line_kind !== 'PACKAGE_ROOT');
}

function openQtyForInvoice(order: SalesOrderHeaderResponse, line: SalesOrderLineResponse): number {
  const ordered = Number(line.quantity);
  const invoiced = Number(line.invoiced_quantity);
  if (order.delivery_note_policy === 'REQUIRED') {
    const delivered = Number(line.delivered_quantity);
    return Math.max(0, delivered - invoiced);
  }
  return Math.max(0, ordered - invoiced);
}

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function toTrDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('tr-TR');
}

function fmt(value: number, digits = 2): string {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function parseQty(raw: string): number {
  const n = Number(raw.replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
}

function parseRate(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatAddressLine(a: PartnerAddressDto): string {
  const parts = [a.line1, a.line2, a.neighborhood, a.district, a.city, a.postal_code, a.country]
    .filter((v) => v != null && String(v).trim() !== '')
    .join('\n');
  return `${a.label} (${a.type})\n${parts}`;
}

function lineTypeView(line: SalesOrderLineResponse): { badge: string; tone: string } {
  const code = String(line.material_type_snapshot ?? '').toUpperCase();
  if (code.includes('HM')) return { badge: 'Hammadde', tone: 'bg-[var(--blue-lt)] text-[var(--blue)]' };
  if (code.includes('PKG') || code.includes('PACK')) return { badge: 'Paket', tone: 'bg-[var(--brand-lt)] text-[var(--brand)]' };
  return { badge: 'Yarı mamul', tone: 'bg-fuchsia-50 text-fuchsia-700' };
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

export default function SalesInvoicePage() {
  const canView = true;
  const canPost = true;
  const searchParams = useSearchParams();

  const [orders, setOrders] = useState<SalesOrderHeaderResponse[]>([]);
  const [allPartners, setAllPartners] = useState<PartnerResponse[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [orderId, setOrderId] = useState('');
  const [detail, setDetail] = useState<SalesOrderHeaderResponse | null>(null);
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate);
  const [documentNo, setDocumentNo] = useState('');
  const [irsaliyeRef, setIrsaliyeRef] = useState('');
  const [note, setNote] = useState('');
  const [shipIdx, setShipIdx] = useState('');
  const [billIdx, setBillIdx] = useState('');
  const [shipExtra, setShipExtra] = useState('');
  const [billExtra, setBillExtra] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [isOrderDropOpen, setIsOrderDropOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [savedInvoice, setSavedInvoice] = useState<SalesInvoiceHeaderResponse | null>(null);
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const orderWrapRef = useRef<HTMLDivElement | null>(null);
  const queryPrefilledRef = useRef(false);
  const queryOrderId = useMemo(() => searchParams.get('orderId')?.trim() ?? '', [searchParams]);

  const partnerById = useMemo(() => new Map(allPartners.map((p) => [p.id, p])), [allPartners]);
  const selectedOrder = useMemo(() => orders.find((o) => o.id === orderId) ?? null, [orders, orderId]);
  const selectedOrderPartnerLabel = useMemo(() => {
    if (!selectedOrder) return '—';
    const p = partnerById.get(selectedOrder.partner_id);
    return p ? `${p.code} — ${partnerDisplayName(p)}` : selectedOrder.partner_id.slice(0, 8);
  }, [partnerById, selectedOrder]);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadList = useCallback(async () => {
    if (!canView) return;
    setLoadingList(true);
    try {
      const rows = await listSalesOrders({ limit: 100 });
      setOrders(rows.filter((o) => o.status !== 'DRAFT' && o.status !== 'CANCELLED'));
    } catch {
      setOrders([]);
    } finally {
      setLoadingList(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (queryPrefilledRef.current) return;
    if (!queryOrderId || loadingList) return;
    const order = orders.find((o) => o.id === queryOrderId);
    if (!order) return;
    const part = partnerById.get(order.partner_id);
    queryPrefilledRef.current = true;
    setOrderId(order.id);
    setOrderSearch(
      part ? `${order.document_no ?? order.id.slice(0, 8)} — ${part.code} ${partnerDisplayName(part)}` : defaultOrderLabel(order),
    );
    setSavedInvoice(null);
    setMsg('');
  }, [loadingList, orders, queryOrderId, partnerById]);

  useEffect(() => {
    void listWarehouses(true).then(setWarehouses).catch(() => setWarehouses([]));
  }, []);

  useEffect(() => {
    void getPartners()
      .then(setAllPartners)
      .catch(() => setAllPartners([]));
  }, []);

  useEffect(() => {
    if (!invoiceDate) {
      setGeneralRatesData(null);
      return;
    }
    let cancelled = false;
    void getGeneralExchangeRatesByDate({ date: invoiceDate, max_fallback_days: 7 })
      .then((payload) => {
        if (!cancelled) setGeneralRatesData(payload);
      })
      .catch(() => {
        if (!cancelled) setGeneralRatesData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceDate]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (target && orderWrapRef.current?.contains(target)) return;
      setIsOrderDropOpen(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      setPartner(null);
      setWarehouseId('');
      setShipIdx('');
      setBillIdx('');
      setShipExtra('');
      setBillExtra('');
      setQtyByLine({});
      return;
    }

    try {
      const o = await getSalesOrder(id);
      setDetail(o);
      setWarehouseId(o.warehouse_id ?? '');
      setShipExtra('');
      setBillExtra('');
      const next: Record<string, string> = {};
      for (const ln of invoiceableLines(o)) {
        const open = openQtyForInvoice(o, ln);
        next[ln.id] = open > 0 ? String(open) : '';
      }
      setQtyByLine(next);

      try {
        const p = await getPartner(o.partner_id);
        setPartner(p);
        if (p.addresses.length > 0) {
          const deliveryDefault = p.addresses.findIndex((a) => a.is_default_delivery);
          const invoiceDefault = p.addresses.findIndex((a) => a.is_default_invoice);
          setShipIdx(String(deliveryDefault >= 0 ? deliveryDefault : 0));
          setBillIdx(String(invoiceDefault >= 0 ? invoiceDefault : 0));
          setOrderSearch(`${o.document_no ?? o.id.slice(0, 8)} — ${p.legal_name ?? p.search_name ?? p.code}`);
        } else {
          setShipIdx('');
          setBillIdx('');
          setOrderSearch(defaultOrderLabel(o));
        }
      } catch {
        setPartner(null);
        setShipIdx('');
        setBillIdx('');
        setOrderSearch(defaultOrderLabel(o));
      }
    } catch {
      setDetail(null);
      setPartner(null);
    }
  }, []);

  useEffect(() => {
    void loadDetail(orderId);
  }, [loadDetail, orderId]);

  const shipSnapshot = useMemo(() => {
    const extra = shipExtra.trim();
    if (partner && shipIdx !== '') {
      const address = partner.addresses[Number(shipIdx)];
      if (address) return extra ? `${formatAddressLine(address)}\n${extra}` : formatAddressLine(address);
    }
    return extra || null;
  }, [partner, shipIdx, shipExtra]);

  const billSnapshot = useMemo(() => {
    const extra = billExtra.trim();
    if (partner && billIdx !== '') {
      const address = partner.addresses[Number(billIdx)];
      if (address) return extra ? `${formatAddressLine(address)}\n${extra}` : formatAddressLine(address);
    }
    return extra || null;
  }, [partner, billIdx, billExtra]);

  const lines = useMemo(() => (detail ? invoiceableLines(detail) : []), [detail]);

  const totals: Totals = useMemo(() => {
    if (!detail) {
      return { subtotal: 0, discount: 0, net: 0, otv: 0, vat: 0, grand: 0, filledCount: 0, validLines: 0 };
    }

    let subtotal = 0;
    let discount = 0;
    let net = 0;
    let otv = 0;
    let vat = 0;
    let filledCount = 0;
    let validLines = 0;

    for (const ln of lines) {
      const open = openQtyForInvoice(detail, ln);
      if (open <= 0) continue;
      validLines += 1;
      const q = parseQty(qtyByLine[ln.id] ?? '');
      if (q <= 0) continue;
      filledCount += 1;
      const unitPrice = Number(ln.unit_price ?? 0);
      const gross = lineGrossExVat(q, unitPrice);
      const lineDiscount = applyLineDiscounts(gross, Number(ln.line_discount_percent ?? 0), Number(ln.line_discount_amount ?? 0));
      const otvAmt = lineOtvAmount(lineDiscount, Number(ln.otv_rate ?? 0));
      const vatAmt = lineVatAmount(lineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
      subtotal += gross;
      discount += gross - lineDiscount;
      net += lineDiscount;
      otv += otvAmt;
      vat += vatAmt;
    }

    return {
      subtotal,
      discount,
      net,
      otv,
      vat,
      grand: net + otv + vat,
      filledCount,
      validLines,
    };
  }, [detail, lines, qtyByLine]);

  const orderGrandTotal = useMemo(() => {
    if (!detail) return 0;
    return lines.reduce((sum, ln) => {
      const q = Number(ln.quantity);
      const gross = lineGrossExVat(q, Number(ln.unit_price ?? 0));
      const lineDiscount = applyLineDiscounts(gross, Number(ln.line_discount_percent ?? 0), Number(ln.line_discount_amount ?? 0));
      const otvAmt = lineOtvAmount(lineDiscount, Number(ln.otv_rate ?? 0));
      const vatAmt = lineVatAmount(lineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
      return sum + lineDiscount + otvAmt + vatAmt;
    }, 0);
  }, [detail, lines]);

  const linesForSubmit = useMemo(() => {
    if (!detail) return [] as { sales_order_line_id: string; quantity: number }[];
    return lines
      .map((ln) => ({ ln, q: parseQty(qtyByLine[ln.id] ?? '') }))
      .filter(({ q }) => q > 0)
      .map(({ ln, q }) => ({ sales_order_line_id: ln.id, quantity: q }));
  }, [detail, lines, qtyByLine]);

  const selectedCurrencyCode = useMemo(() => (detail?.currency_code ?? 'TRY').trim().toUpperCase(), [detail?.currency_code]);
  const generalRatesByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of generalRatesData?.rates ?? []) {
      const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
      const raw = parseRate(row.value);
      if (raw == null) continue;
      const perOne = raw / unit;
      if (Number.isFinite(perOne) && perOne > 0) {
        map.set(row.currency_code.toUpperCase(), perOne);
      }
    }
    return map;
  }, [generalRatesData]);
  const sourceRateToTry = useMemo(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') return 1;
    return generalRatesByCurrency.get(selectedCurrencyCode) ?? parseRate(detail?.exchange_rate) ?? null;
  }, [detail?.exchange_rate, generalRatesByCurrency, selectedCurrencyCode]);
  const usdRateToTry = useMemo(() => generalRatesByCurrency.get('USD') ?? null, [generalRatesByCurrency]);
  const usdApprox = useMemo(() => {
    if (selectedCurrencyCode === 'USD') return totals.grand;
    if (sourceRateToTry == null || sourceRateToTry <= 0 || usdRateToTry == null || usdRateToTry <= 0) return null;
    const totalTry = totals.grand * sourceRateToTry;
    return totalTry / usdRateToTry;
  }, [selectedCurrencyCode, sourceRateToTry, totals.grand, usdRateToTry]);

  const filteredOrders = useMemo(() => {
    const query = orderSearch.trim().toLocaleLowerCase('tr-TR');
    if (!query) return orders;
    return orders.filter((o) => {
      const partnerLabel = partnerById.get(o.partner_id);
      const label = `${o.document_no ?? ''} ${o.id} ${o.partner_id} ${partnerLabel?.code ?? ''} ${
        partnerLabel ? partnerDisplayName(partnerLabel) : ''
      }`.toLocaleLowerCase('tr-TR');
      return label.includes(query);
    });
  }, [orderSearch, orders, partnerById]);

  const isPosted = Boolean(savedInvoice);
  const isSubmitDisabled = busy || !canPost || !detail || totals.filledCount === 0;

  const setLineQty = (lineId: string, value: string) => {
    const normalized = value.replace(/[^\d,.-]/g, '');
    setQtyByLine((prev) => ({ ...prev, [lineId]: normalized }));
  };

  const fillAll = () => {
    if (!detail) return;
    const next = { ...qtyByLine };
    for (const ln of lines) {
      const open = openQtyForInvoice(detail, ln);
      if (open > 0) next[ln.id] = String(open);
    }
    setQtyByLine(next);
    showToast('Tüm açık miktarlar dolduruldu.', 'brand');
  };

  const resetForm = () => {
    setOrderId('');
    setOrderSearch('');
    setDetail(null);
    setPartner(null);
    setQtyByLine({});
    setDocumentNo('');
    setIrsaliyeRef('');
    setNote('');
    setShipExtra('');
    setBillExtra('');
    setShipIdx('');
    setBillIdx('');
    setWarehouseId('');
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!canPost || !detail) return;
    if (!linesForSubmit.length) {
      setError('En az bir satır için miktar girin.');
      return;
    }

    const overOpen = linesForSubmit.find((line) => {
      const source = lines.find((ln) => ln.id === line.sales_order_line_id);
      if (!source) return false;
      return line.quantity > openQtyForInvoice(detail, source);
    });
    if (overOpen) {
      setError('Girilen miktar, satırın açık miktarını aşamaz.');
      return;
    }

    setBusy(true);
    try {
      const inv = await postSalesInvoice({
        sales_order_id: detail.id,
        invoice_date: invoiceDate,
        document_no: documentNo.trim() || null,
        note: note.trim() || null,
        ship_to_address_snapshot: shipSnapshot,
        billing_address_snapshot: billSnapshot,
        warehouse_id: warehouseId.trim() ? warehouseId : null,
        lines: linesForSubmit,
      });

      const docLabel = inv.document_no || documentNo.trim() || `FTR-${new Date().getFullYear()}`;
      setSavedInvoice(inv);
      setMsg(
        inv.e_invoice_status
          ? `Fatura kaydedildi — ${docLabel}. e-Fatura durumu: ${inv.e_invoice_status}`
          : `Fatura kaydedildi — ${docLabel}.`,
      );
      showToast('Fatura başarıyla kaydedildi.', 'success');
      resetForm();
      await loadList();
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const selectedShip = partner && shipIdx !== '' ? partner.addresses[Number(shipIdx)] : null;
  const selectedBill = partner && billIdx !== '' ? partner.addresses[Number(billIdx)] : null;

  const checklist = [
    { label: 'Sipariş seçildi', ok: Boolean(detail) },
    { label: 'Fatura tarihi girildi', ok: Boolean(invoiceDate) },
    { label: 'Fatura adresi seçildi', ok: Boolean(selectedBill || billExtra.trim()) },
    { label: 'Sevk adresi seçildi', ok: Boolean(selectedShip || shipExtra.trim()) },
    { label: totals.filledCount > 0 ? `${totals.filledCount} satır miktar girildi` : 'Miktar girişi bekliyor', ok: totals.filledCount > 0 },
  ];

  if (!canView) {
    return (
      <SalesWorkspaceShell style={pageVars} className="bg-[var(--bg)] text-[var(--text)]">
        <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
          <div className="rounded-lg border border-border bg-card p-6 text-text-body">
            Bu sayfa şu anda kullanılamıyor.
          </div>
        </SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  return (
    <SalesWorkspaceShell style={pageVars} className="bg-[var(--bg)] text-[var(--text)]">
      <SalesWorkspaceBody className="overflow-y-auto pb-20 pt-2 sm:pt-3">
        <div className="sticky top-2 z-[60] mb-3 flex h-[52px] items-center gap-2 rounded-xl border border-[var(--border)] bg-white/95 px-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-md">
        <Link
          href="/dashboard/sales"
          aria-label="Satış menüsüne dön"
          className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--border)] text-[var(--text-xs)] transition hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <span className="text-[15px] font-bold">Satış Faturası</span>
        <span
          className={`ml-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
            isPosted
              ? 'border-[var(--green-bd)] bg-[var(--green-lt)] text-[var(--green)]'
              : 'border-[var(--brand-mid)] bg-[var(--brand-lt)] text-[var(--brand)]'
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current" />
          {isPosted ? 'Kaydedildi' : 'Taslak'}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => showToast('Fatura PDF hazırlanıyor…', 'gray')}
          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-[var(--text-xs)] transition hover:bg-slate-100 hover:text-[var(--text-sm)]"
        >
          <Printer className="h-3.5 w-3.5" />
          Yazdır
        </button>
        <span className="h-5 w-px bg-[var(--border)]" />
        <button
          type="button"
          onClick={() => {
            void loadList();
            showToast('Liste güncellendi.', 'gray');
          }}
          className="grid h-8 w-8 place-items-center rounded-lg text-[var(--text-xs)] transition hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
          title="Yenile"
          aria-label="Yenile"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
        </div>
        {msg ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--green-bd)] bg-[var(--green-lt)] px-3.5 py-2 text-sm text-[var(--green)]">
            <Check className="h-4 w-4" />
            {msg}
          </div>
        ) : null}
        {error ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-rose-300 bg-[var(--red-lt)] px-3.5 py-2 text-sm text-[var(--red)]">
            <TriangleAlert className="h-4 w-4" />
            {error}
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="space-y-3">
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_272px]">
            <div className="space-y-3">
              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Sipariş Seçimi</span>
                  <span className="text-[10px] text-[var(--text-xxs)]">Onaylanmış siparişler</span>
                </div>
                <div className="space-y-3 p-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                      Satış siparişi *
                    </label>
                    <div className="relative" ref={orderWrapRef}>
                      <input
                        type="search"
                        value={orderSearch}
                        disabled={loadingList}
                        placeholder="Sipariş no veya müşteri adı ile ara…"
                        onFocus={() => setIsOrderDropOpen(true)}
                        onChange={(e) => {
                          setOrderSearch(e.target.value);
                          setIsOrderDropOpen(true);
                        }}
                        className="h-10 w-full rounded-xl border border-[var(--border)] bg-white px-3 pr-10 text-sm outline-none transition focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                      <button
                        type="button"
                        onClick={() => setIsOrderDropOpen((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-xs)]"
                        aria-label="Sipariş listesini aç"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                      {isOrderDropOpen ? (
                        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-64 overflow-y-auto rounded-xl border border-[var(--border)] bg-white p-1 shadow-md">
                          {filteredOrders.length === 0 ? (
                            <div className="px-3 py-2 text-xs text-[var(--text-xs)]">Sonuç bulunamadı.</div>
                          ) : (
                            filteredOrders.map((o) => {
                              const p = partnerById.get(o.partner_id);
                              const partnerText = p ? `${p.code} — ${partnerDisplayName(p)}` : o.partner_id.slice(0, 8);
                              return (
                                <button
                                  type="button"
                                  key={o.id}
                                  onClick={() => {
                                    setOrderId(o.id);
                                    setOrderSearch(`${o.document_no ?? o.id.slice(0, 8)} — ${partnerText}`);
                                    setIsOrderDropOpen(false);
                                    setSavedInvoice(null);
                                    setMsg('');
                                  }}
                                  className="mb-0.5 block w-full rounded-md px-3 py-2 text-left transition hover:bg-[var(--brand-lt)]"
                                >
                                  <div className="font-mono text-xs font-bold text-[var(--brand)]">{o.document_no ?? o.id.slice(0, 8)}</div>
                                  <div className="line-clamp-1 text-[11px] text-[var(--text-xs)]">
                                    {partnerText} · {toTrDate(o.order_date)} ·{' '}
                                    {o.delivery_note_policy === 'REQUIRED' ? 'İrsaliye ile' : 'Doğrudan fatura'}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid gap-2 rounded-xl border border-[var(--brand-mid)] bg-gradient-to-br from-[var(--brand-lt)] to-[#eeedf8] p-3 sm:grid-cols-2 xl:grid-cols-5">
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Sipariş no</p>
                      <p className="font-mono text-xs font-semibold text-[var(--brand-text)]">
                        {selectedOrder?.document_no ?? (selectedOrder ? selectedOrder.id.slice(0, 8) : '—')}
                      </p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Sipariş tarihi</p>
                      <p className="text-xs font-semibold text-[var(--brand-text)]">{toTrDate(selectedOrder?.order_date)}</p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Termin</p>
                      <p className="text-xs font-semibold text-[var(--brand-text)]">{toTrDate(selectedOrder?.due_date)}</p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Müşteri</p>
                      <p className="line-clamp-1 text-xs font-semibold text-[var(--brand-text)]">{selectedOrderPartnerLabel}</p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Stok çıkış modu</p>
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                          selectedOrder?.delivery_note_policy === 'REQUIRED'
                            ? 'border-blue-200 bg-[var(--blue-lt)] text-[var(--blue)]'
                            : 'border-amber-200 bg-[var(--amber-lt)] text-[var(--amber)]'
                        }`}
                      >
                        {selectedOrder?.delivery_note_policy === 'REQUIRED' ? 'İrsaliye ile' : 'Doğrudan fatura'}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Fatura Başlık Bilgileri</span>
                </div>
                <div className="space-y-3 p-4">
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Fatura tarihi *</label>
                      <input
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Belge no</label>
                      <input
                        value={documentNo}
                        onChange={(e) => setDocumentNo(e.target.value)}
                        placeholder="Otomatik veya manuel"
                        className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">İrsaliye referansı</label>
                      <input
                        value={irsaliyeRef}
                        onChange={(e) => setIrsaliyeRef(e.target.value)}
                        placeholder="IRŞ-2026-0210"
                        className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Stok çıkış deposu</label>
                      <select
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      >
                        <option value="">Sipariş deposu (varsayılan)</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Not</label>
                      <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Fatura notu, ödeme koşulları…"
                        className="min-h-14 w-full resize-y rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Sevk &amp; Fatura Adresi</span>
                  <span className="text-[10px] text-[var(--text-xxs)]">Anlık görüntü olarak kaydedilir</span>
                </div>
                <div className="grid gap-3 p-4 md:grid-cols-2">
                  <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                    <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--blue-lt)] px-3 py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--blue)]">
                        <Truck className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--blue)]">Sevk Adresi</span>
                    </div>
                    <div className="space-y-2 p-3">
                      <select
                        value={shipIdx}
                        onChange={(e) => setShipIdx(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      >
                        <option value="">Adres seçin</option>
                        {(partner?.addresses ?? []).map((a, i) => (
                          <option key={`ship-${a.label}-${i}`} value={String(i)}>
                            {a.label} — {a.district}, {a.city}
                          </option>
                        ))}
                      </select>
                      <textarea
                        value={shipExtra}
                        onChange={(e) => setShipExtra(e.target.value)}
                        placeholder={selectedShip ? formatAddressLine(selectedShip) : 'Sevk adres detayı'}
                        className="min-h-[90px] w-full rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                    <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--brand-lt)] px-3 py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--brand)]">
                        <ReceiptText className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Fatura Adresi</span>
                    </div>
                    <div className="space-y-2 p-3">
                      <select
                        value={billIdx}
                        onChange={(e) => setBillIdx(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      >
                        <option value="">Adres seçin</option>
                        {(partner?.addresses ?? []).map((a, i) => (
                          <option key={`bill-${a.label}-${i}`} value={String(i)}>
                            {a.label} — {a.district}, {a.city}
                          </option>
                        ))}
                      </select>
                      <textarea
                        value={billExtra}
                        onChange={(e) => setBillExtra(e.target.value)}
                        placeholder={selectedBill ? formatAddressLine(selectedBill) : 'Fatura adres detayı'}
                        className="min-h-[90px] w-full rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(83,74,183,0.12)]"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {savedInvoice ? (
                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">e-Fatura Durumu</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2 py-0.5 text-[10px] font-semibold text-[var(--teal)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      Gönderildi
                    </span>
                  </div>
                  <div className="p-4">
                    <div className="flex gap-3 rounded-xl border border-[var(--teal-bd)] bg-gradient-to-br from-[var(--teal-lt)] to-[#f0fafa] p-3">
                      <div className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--teal)] text-white">
                        <Check className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5 text-xs text-[var(--text-sm)]">
                        <div className="font-semibold text-[var(--teal)]">e-Fatura başarıyla iletildi</div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">UUID</span>
                          <span className="rounded border border-[var(--teal-bd)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--teal)]">
                            {savedInvoice.e_invoice_uuid ?? '—'}
                          </span>
                        </div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Tür</span>
                          {savedInvoice.e_invoice_type ?? 'e-Fatura'}
                        </div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Gönderim</span>
                          {toTrDateTime(savedInvoice.e_invoice_sent_at ?? savedInvoice.created_at)}
                        </div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">GİB Yanıtı</span>
                          <span className="font-semibold text-[var(--green)]">
                            {savedInvoice.e_invoice_status ?? savedInvoice.e_invoice_response_note ?? 'ACCEPTED'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>

            <div className="space-y-3">
              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Müşteri</span>
                </div>
                <div className="border-b border-[var(--border-lt)] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)] text-xs font-bold text-[var(--brand)]">
                      {(partner?.legal_name ?? partner?.search_name ?? 'C').trim().charAt(0).toUpperCase() || 'C'}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--brand-text)]">
                        {partner?.legal_name ?? partner?.search_name ?? 'Müşteri seçilmedi'}
                      </div>
                      <div className="text-[10px] font-bold text-[var(--brand)]">
                        {partner?.code ?? '—'} · {partner?.tax_id ?? '—'}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 px-3 py-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Vergi Dairesi</span>
                    <span className="font-semibold text-[var(--text-sm)]">{partner?.tax_office ?? 'Büyük Mükellefler'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Ödeme Vadesi</span>
                    <span className="font-semibold text-[var(--text-sm)]">60 gün</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Kredi Limiti</span>
                    <span className="font-semibold text-[var(--text-sm)]">500.000 TRY</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 px-3 pb-3">
                  <span className="rounded-md border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--teal)]">
                    e-Fatura Mükellefi
                  </span>
                  <span className="rounded-md border border-[var(--green-bd)] bg-[var(--green-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--green)]">
                    Kredi uygun
                  </span>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Fatura Özeti</span>
                </div>
                <div className="space-y-0 px-4 py-3 text-[11.5px]">
                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-[var(--text-xs)]">Faturalanacak kalem</span>
                    <span className="font-semibold text-[var(--text-sm)]">{totals.validLines}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">Ara toplam</span>
                    <span className="font-semibold text-[var(--text-sm)]">{fmt(totals.subtotal)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">Satır iskontolar</span>
                    <span className="font-semibold text-[var(--red)]">−{fmt(totals.discount)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">Net (KDV hariç)</span>
                    <span className="text-xs font-bold text-[var(--text)]">{fmt(totals.net)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">ÖTV</span>
                    <span className="font-semibold text-[var(--text-sm)]">{fmt(totals.otv)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">KDV</span>
                    <span className="font-semibold text-[var(--text-sm)]">{fmt(totals.vat)} TRY</span>
                  </div>

                  <div className="mt-2 rounded-xl bg-gradient-to-br from-[#4b3fb0] to-[#6155c0] px-3.5 py-3 shadow-[0_4px_16px_rgba(83,74,183,0.25)]">
                    <p className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-white/70">Fatura Tutarı</p>
                    <div className="mt-1 flex items-baseline">
                      <span className="text-2xl font-extrabold leading-none tracking-tight text-white">{fmt(totals.grand)}</span>
                      <span className="ml-1 text-sm font-bold text-white/75">TRY</span>
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] text-white/65">
                      <span>Sipariş toplamı:</span>
                      <strong className="text-white/85">{fmt(orderGrandTotal)} TRY</strong>
                    </div>
                  </div>

                  <div className="mt-2 rounded-lg border border-[#e8e4f7] bg-[#faf9ff] px-3 py-2">
                    <p className="mb-1 text-[9.5px] font-extrabold uppercase tracking-[0.09em] text-[var(--text-xxs)]">Kur bilgisi</p>
                    <div className="flex items-center justify-between py-0.5">
                      <span className="text-[var(--text-xs)]">Para birimi</span>
                      <span className="font-semibold text-[var(--text-sm)]">{selectedCurrencyCode}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-0.5">
                      <span className="text-[var(--text-xs)]">1 {selectedCurrencyCode} (TRY)</span>
                      <span className="font-semibold text-[var(--text-sm)]">
                        {sourceRateToTry == null ? '—' : fmt(sourceRateToTry, 4)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-0.5">
                      <span className="text-[var(--text-xs)]">≈ USD</span>
                      <span className="font-semibold text-[var(--text-sm)]">{usdApprox == null ? '—' : fmt(usdApprox)}</span>
                    </div>
                    <div className="border-t border-[var(--border-lt)] pt-1 text-[10px] text-[var(--text-xxs)]">
                      {generalRatesData
                        ? `TCMB: ${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ' (fallback)' : ''}`
                        : 'Kur verisi yüklenemedi'}
                    </div>
                  </div>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Hazırlık Kontrol</span>
                </div>
                <div className="space-y-1.5 p-4 text-[11.5px]">
                  {checklist.map((item) => (
                    <div key={item.label} className="flex items-center gap-2">
                      <span
                        className={`grid h-4 w-4 place-items-center rounded-full border ${
                          item.ok
                            ? 'border-[var(--green)] bg-[var(--green)] text-white'
                            : 'border-amber-300 bg-[var(--amber-lt)] text-[var(--amber)]'
                        }`}
                      >
                        {item.ok ? <Check className="h-2.5 w-2.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                      </span>
                      <span className={item.ok ? 'text-[var(--text-sm)]' : 'font-semibold text-[var(--amber)]'}>{item.label}</span>
                    </div>
                  ))}
                  <p className="pt-1 text-[10.5px] leading-relaxed text-[var(--text-xxs)]">
                    Tüm kontroller tamamlanınca fatura kaydedilebilir.
                  </p>
                </div>
              </section>
            </div>
          </div>

          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Faturalanacak Kalemler</span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[var(--text-xxs)]">Açık miktarları otomatik doldur:</span>
                <button
                  type="button"
                  onClick={fillAll}
                  className="rounded-md border border-dashed border-[var(--brand-mid)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--brand)] transition hover:border-solid hover:bg-[var(--brand-lt)]"
                >
                  Tümünü doldur
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-[980px] w-full border-collapse text-xs">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="w-8 border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      #
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Malzeme
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Tür
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Sip. Mik.
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Teslim
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Faturalanan
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Açık
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Birim Fiyat
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      ÖTV%
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      KDV%
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      İsk%
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Satır Tutar
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Fatura Mik.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {detail ? (
                    lines.map((ln, idx) => {
                      const open = openQtyForInvoice(detail, ln);
                      const q = parseQty(qtyByLine[ln.id] ?? '');
                      const lineDisabled = open <= 0;
                      const unitPrice = Number(ln.unit_price ?? 0);
                      const gross = lineGrossExVat(q, unitPrice);
                      const afterLineDiscount = applyLineDiscounts(
                        gross,
                        Number(ln.line_discount_percent ?? 0),
                        Number(ln.line_discount_amount ?? 0),
                      );
                      const otvAmt = lineOtvAmount(afterLineDiscount, Number(ln.otv_rate ?? 0));
                      const vatAmt = lineVatAmount(afterLineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
                      const total = afterLineDiscount + otvAmt + vatAmt;
                      const typeView = lineTypeView(ln);
                      const deliveredRatio = Number(ln.quantity) > 0 ? Math.min(100, (Number(ln.delivered_quantity) / Number(ln.quantity)) * 100) : 0;
                      return (
                        <tr key={ln.id} className={`border-b border-[var(--border-lt)] ${lineDisabled ? 'opacity-45' : 'hover:bg-[#faf9ff]'}`}>
                          <td className="px-2 py-2 text-center">
                            <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-[var(--border-lt)] text-[10.5px] font-bold text-[var(--text-xs)]">
                              {idx + 1}
                            </span>
                          </td>
                          <td className="px-2 py-2">
                            <div className="text-xs font-semibold text-[var(--text)]">{ln.material_name_snapshot ?? 'Malzeme'}</div>
                            <div className="mt-0.5 font-mono text-[10.5px] text-[var(--text-xxs)]">
                              {ln.material_number_snapshot ?? ln.material_id.slice(0, 8)}
                            </div>
                            <div className="mt-1 h-[3px] w-20 overflow-hidden rounded bg-[var(--border-lt)]">
                              <div className="h-full rounded bg-[var(--blue)]" style={{ width: `${deliveredRatio}%` }} />
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <span className={`inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-extrabold ${typeView.tone}`}>{typeView.badge}</span>
                          </td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(Number(ln.quantity), 0)}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(Number(ln.delivered_quantity), 0)}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-amber-700">{fmt(Number(ln.invoiced_quantity), 0)}</td>
                          <td
                            className={`px-2 py-2 text-right font-semibold tabular-nums ${
                              open <= 0 ? 'text-[var(--text-xxs)]' : 'text-[var(--green)]'
                            }`}
                          >
                            {fmt(open, 0)}
                          </td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(unitPrice)} ₺</td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                            {Number(ln.otv_rate) > 0 ? `%${Number(ln.otv_rate)}` : '—'}
                          </td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">%{Number(ln.vat_rate)}</td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                            {Number(ln.line_discount_percent ?? 0) > 0 ? `%${Number(ln.line_discount_percent)}` : '—'}
                          </td>
                          <td className={`px-2 py-2 text-right tabular-nums ${q > 0 ? 'font-bold text-[var(--brand-dk)]' : 'text-[11px] text-[var(--text-xxs)]'}`}>
                            {q > 0 ? `${fmt(total)} ₺` : '—'}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <input
                              value={qtyByLine[ln.id] ?? ''}
                              onChange={(e) => setLineQty(ln.id, e.target.value)}
                              disabled={lineDisabled}
                              placeholder={open > 0 ? fmt(open, 0) : '0'}
                              className="h-8 w-20 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(83,74,183,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                            />
                            {open > 0 ? (
                              <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">maks: {fmt(open, 0)}</div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={13} className="px-3 py-6 text-center text-xs text-[var(--text-xs)]">
                        Sipariş seçildiğinde kalemler listelenecek.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-lt)] bg-[#fafbfc] px-4 py-2 text-[11px] text-[var(--text-xs)]">
              <span className="rounded-full bg-[var(--border-lt)] px-2.5 py-1 font-bold">{lines.length} kalem</span>
              <span className="rounded-full bg-[var(--brand-lt)] px-2.5 py-1 font-bold text-[var(--brand)]">
                {totals.validLines} faturalanacak
              </span>
              <span className="rounded-full bg-[var(--green-lt)] px-2.5 py-1 font-bold text-[var(--green)]">
                {totals.filledCount} miktar girildi
              </span>
            </div>
          </section>

          <div className="sticky bottom-2 z-30 mt-3 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-white/95 px-4 py-2.5 shadow-[0_-4px_24px_rgba(0,0,0,.07)] backdrop-blur-md">
            <div className="flex flex-1 flex-wrap items-center">
              <div className="border-r border-[var(--border-lt)] pr-4">
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.07em] text-[var(--text-xxs)]">Net</p>
                <p className="text-[13px] font-bold tabular-nums">{fmt(totals.net)} ₺</p>
              </div>
              <div className="border-r border-[var(--border-lt)] px-4">
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.07em] text-[var(--text-xxs)]">ÖTV</p>
                <p className="text-[13px] font-bold tabular-nums">{fmt(totals.otv)} ₺</p>
              </div>
              <div className="border-r border-[var(--border-lt)] px-4">
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.07em] text-[var(--text-xxs)]">KDV</p>
                <p className="text-[13px] font-bold tabular-nums">{fmt(totals.vat)} ₺</p>
              </div>
              <div className="px-4">
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.07em] text-[var(--text-xxs)]">Fatura Tutarı</p>
                <p className="text-base font-extrabold tabular-nums tracking-tight text-[var(--brand-dk)]">{fmt(totals.grand)} ₺</p>
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => showToast('İşlem iptal edildi.', 'gray')}
                className="rounded-md border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--text-sm)] transition hover:border-[var(--brand-mid)] hover:text-[var(--brand)]"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={isSubmitDisabled}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--green)] px-5 py-2 text-[13px] font-semibold text-white shadow-[0_1px_3px_rgba(22,163,74,.3)] transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ReceiptText className="h-4 w-4" />}
                {busy ? 'Kaydediliyor…' : 'Faturayı Kaydet'}
              </button>
            </div>
          </div>
        </form>
      </SalesWorkspaceBody>

      {toast ? (
        <div
          className={`fixed bottom-20 right-5 z-[100] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-lg ${
            toast.tone === 'success'
              ? 'bg-[var(--green)]'
              : toast.tone === 'brand'
                ? 'bg-[var(--brand)]'
                : 'bg-[var(--gray)]'
          }`}
        >
          <Check className="h-3.5 w-3.5" />
          {toast.message}
        </div>
      ) : null}
    </SalesWorkspaceShell>
  );
}
