'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { getPartners } from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import {
  listSalesDocumentFlowReport,
  type DocumentFlowReportLine,
  type DocumentFlowReportOrderHeader,
  type SalesDocumentFlowReportResponse,
} from '@/features/sales/services/salesApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';
import type { PartnerResponse, UnitOfMeasureResponse } from '@/types';

type ReportMode = 'header' | 'line';

type Props = {
  mode: ReportMode;
};
type ProcessFilter = 'teklif' | 'siparis' | 'teslimat' | 'fatura' | 'iade';
type SubtotalMode = 'none' | 'partner' | 'status';
type SortDirection = 'asc' | 'desc';
type HeaderColumnKey =
  | 'document_no'
  | 'partner_code'
  | 'partner_name'
  | 'status'
  | 'flow_status'
  | 'order_date'
  | 'due_date'
  | 'currency_code'
  | 'order_quantity'
  | 'delivered_quantity'
  | 'invoiced_quantity'
  | 'credited_quantity'
  | 'open_delivery_quantity'
  | 'open_invoice_quantity'
  | 'net_invoiced_quantity'
  | 'deliveries'
  | 'standard_invoices'
  | 'credit_notes';
const PROCESS_OPTIONS: ProcessFilter[] = ['teklif', 'siparis', 'teslimat', 'fatura', 'iade'];

const PROCESS_LABELS: Record<ProcessFilter, string> = {
  teklif: 'Teklif',
  siparis: 'Sipariş',
  teslimat: 'Teslimat',
  fatura: 'Fatura',
  iade: 'İade',
};

const HEADER_COLUMN_OPTIONS: Array<{ key: HeaderColumnKey; label: string; type: 'text' | 'number' | 'date' }> = [
  { key: 'document_no', label: 'Belge no', type: 'text' },
  { key: 'partner_code', label: 'Cari no', type: 'text' },
  { key: 'partner_name', label: 'Cari adı', type: 'text' },
  { key: 'status', label: 'Sipariş durumu', type: 'text' },
  { key: 'flow_status', label: 'Akış durumu', type: 'text' },
  { key: 'order_date', label: 'Sipariş tarihi', type: 'date' },
  { key: 'due_date', label: 'Termin', type: 'date' },
  { key: 'currency_code', label: 'Para birimi', type: 'text' },
  { key: 'order_quantity', label: 'Sipariş', type: 'number' },
  { key: 'delivered_quantity', label: 'Teslim', type: 'number' },
  { key: 'invoiced_quantity', label: 'Fatura', type: 'number' },
  { key: 'credited_quantity', label: 'İade', type: 'number' },
  { key: 'open_delivery_quantity', label: 'Açık teslim', type: 'number' },
  { key: 'open_invoice_quantity', label: 'Açık fatura', type: 'number' },
  { key: 'net_invoiced_quantity', label: 'Net fatura', type: 'number' },
  { key: 'deliveries', label: 'İrsaliye adedi', type: 'number' },
  { key: 'standard_invoices', label: 'Fatura adedi', type: 'number' },
  { key: 'credit_notes', label: 'İade fatura adedi', type: 'number' },
];

const EMPTY_SUMMARY: SalesDocumentFlowReportResponse['summary'] = {
  order_rows: 0,
  total_order_quantity: '0',
  total_delivered_quantity: '0',
  total_invoiced_quantity: '0',
  total_credited_quantity: '0',
  total_open_delivery_quantity: '0',
  total_open_invoice_quantity: '0',
  completed_orders: 0,
  partial_orders: 0,
  open_orders: 0,
  return_tagged_orders: 0,
};

function fmtDateTr(isoLike: string | null | undefined): string {
  if (!isoLike) return '—';
  const raw = String(isoLike);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function num(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function fmtQty2(v: string | number | null | undefined): string {
  return num(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtQtyWithUnit(v: string | number | null | undefined, unitCode?: string | null): string {
  const unit = (unitCode || '').trim();
  return unit ? `${fmtQty2(v)} ${unit.toLowerCase()}` : fmtQty2(v);
}

function headerColumnType(key: HeaderColumnKey): 'text' | 'number' | 'date' {
  return HEADER_COLUMN_OPTIONS.find((c) => c.key === key)?.type ?? 'text';
}

function compareHeaderValues(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
  type: 'text' | 'number' | 'date',
  direction: SortDirection,
): number {
  const multiplier = direction === 'asc' ? 1 : -1;
  if (type === 'number') return (num(a) - num(b)) * multiplier;
  if (type === 'date') {
    const ta = a ? new Date(String(a)).getTime() : 0;
    const tb = b ? new Date(String(b)).getTime() : 0;
    return ((Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0)) * multiplier;
  }
  return String(a ?? '').localeCompare(String(b ?? ''), 'tr', { numeric: true, sensitivity: 'base' }) * multiplier;
}

function trOrderStatus(s: string): string {
  switch ((s || '').trim().toUpperCase()) {
    case 'DRAFT':
      return 'Taslak';
    case 'CONFIRMED':
      return 'Onaylı';
    case 'DELIVERED':
      return 'Teslim Edildi';
    case 'PARTIALLY_DELIVERED':
      return 'Kısmi Teslim';
    case 'INVOICED':
      return 'Faturalandı';
    case 'PARTIALLY_INVOICED':
      return 'Kısmi Faturalandı';
    case 'CANCELLED':
      return 'İptal';
    default:
      return s || '—';
  }
}

function trFlowStatus(s: string): string {
  switch ((s || '').trim().toLowerCase()) {
    case 'open':
      return 'Açık';
    case 'partial':
      return 'Kısmi';
    case 'completed':
      return 'Tamamlandı';
    case 'has_return':
      return 'İadeli';
    case 'overage':
      return 'Sapmalı';
    default:
      return s || '—';
  }
}

function trOrderKind(s: string): string {
  return (s || '').trim().toUpperCase() === 'RETURN' ? 'İade' : 'Normal';
}

function trDeliveryPolicy(s: string): string {
  return (s || '').trim().toUpperCase() === 'NOT_USED' ? 'Doğrudan Fatura' : 'İrsaliye Zorunlu';
}

function trLineKind(s: string): string {
  switch ((s || '').trim().toUpperCase()) {
    case 'PACKAGE_ROOT':
      return 'Paket Ana Satır';
    case 'PACKAGE_COMPONENT':
      return 'Paket Bileşeni';
    case 'NORMAL':
      return 'Normal';
    default:
      return s || '—';
  }
}

export function SalesDocumentFlowReportsPanel({ mode }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<SalesDocumentFlowReportResponse | null>(null);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);

  const [documentNo, setDocumentNo] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [processFilter, setProcessFilter] = useState<ProcessFilter[]>(PROCESS_OPTIONS);
  const [processFilterOpen, setProcessFilterOpen] = useState(false);
  const [subtotalMode, setSubtotalMode] = useState<SubtotalMode>('partner');
  const [headerSortKey, setHeaderSortKey] = useState<HeaderColumnKey>('order_quantity');
  const [headerSortDirection, setHeaderSortDirection] = useState<SortDirection>('desc');
  const [headerFilterKey, setHeaderFilterKey] = useState<HeaderColumnKey>('document_no');
  const [headerFilterValue, setHeaderFilterValue] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const resp = await listSalesDocumentFlowReport({
        skip: 0,
        limit: 300,
        document_no: documentNo.trim() || undefined,
        partner_id: partnerId.trim() || undefined,
        material_id: materialId.trim() || undefined,
        order_date_from: orderDateFrom.trim() || undefined,
        order_date_to: orderDateTo.trim() || undefined,
        include_draft_documents: includeDrafts,
      });
      setPayload(resp);
    } catch (e) {
      setPayload(null);
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setLoading(false);
    }
  }, [documentNo, includeDrafts, materialId, orderDateFrom, orderDateTo, partnerId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void getPartners()
      .then((rows) => {
        if (cancelled) return;
        setPartners((rows ?? []).filter((p) => p.roles?.is_customer));
      })
      .catch(() => {
        if (!cancelled) setPartners([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listUnitsOfMeasure()
      .then((rows) => {
        if (!cancelled) setUnits(rows ?? []);
      })
      .catch(() => {
        if (!cancelled) setUnits([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const headers = useMemo(() => payload?.items ?? [], [payload]);
  const summary = payload?.summary ?? EMPTY_SUMMARY;
  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u.code])), [units]);

  const lineRows = useMemo(() => {
    const rows: Array<{ header: DocumentFlowReportOrderHeader; line: DocumentFlowReportLine }> = [];
    for (const hdr of headers) {
      for (const ln of hdr.lines ?? []) {
        rows.push({ header: hdr, line: ln });
      }
    }
    return rows;
  }, [headers]);

  const processMatchHeader = useCallback(
    (h: DocumentFlowReportOrderHeader) => {
      if (processFilter.length === 0) return true;
      const hasQuote = Boolean(h.quote_reference?.trim());
      const hasDelivery = h.doc_counts.deliveries > 0 || num(h.totals.delivered_quantity) > 0;
      const hasInvoice = h.doc_counts.standard_invoices > 0 || num(h.totals.invoiced_quantity) > 0;
      const hasReturn = h.doc_counts.credit_notes > 0 || num(h.totals.credited_quantity) > 0;
      return processFilter.some((f) => {
        if (f === 'teklif') return hasQuote;
        if (f === 'siparis') return true;
        if (f === 'teslimat') return hasDelivery;
        if (f === 'fatura') return hasInvoice;
        return hasReturn;
      });
    },
    [processFilter],
  );

  const toggleProcessFilter = useCallback((id: ProcessFilter) => {
    setProcessFilter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const processMatchLine = useCallback(
    (row: { header: DocumentFlowReportOrderHeader; line: DocumentFlowReportLine }) => {
      if (processFilter.length === 0) return true;
      const hasQuote = Boolean(row.header.quote_reference?.trim());
      const hasDelivery = row.line.delivery_documents.length > 0 || num(row.line.delivered_quantity) > 0;
      const hasInvoice = row.line.invoice_documents.length > 0 || num(row.line.invoiced_quantity) > 0;
      const hasReturn = row.line.return_documents.length > 0 || num(row.line.credited_quantity) > 0;
      return processFilter.some((f) => {
        if (f === 'teklif') return hasQuote;
        if (f === 'siparis') return true;
        if (f === 'teslimat') return hasDelivery;
        if (f === 'fatura') return hasInvoice;
        return hasReturn;
      });
    },
    [processFilter],
  );

  const filteredHeaders = useMemo(() => headers.filter(processMatchHeader), [headers, processMatchHeader]);
  const filteredLineRows = useMemo(() => lineRows.filter(processMatchLine), [lineRows, processMatchLine]);

  const processFilterLabel = useMemo(() => {
    if (processFilter.length === 0) return 'Tüm süreçler';
    if (processFilter.length === PROCESS_OPTIONS.length) return 'Tümü seçili';
    return processFilter.map((id) => PROCESS_LABELS[id]).join(', ');
  }, [processFilter]);

  const getHeaderColumnValue = useCallback(
    (r: DocumentFlowReportOrderHeader, key: HeaderColumnKey): string | number | null | undefined => {
      const p = partnerById.get(r.partner_id);
      switch (key) {
        case 'document_no':
          return r.document_no;
        case 'partner_code':
          return p?.code;
        case 'partner_name':
          return p ? partnerDisplayName(p) : '';
        case 'status':
          return trOrderStatus(r.status);
        case 'flow_status':
          return trFlowStatus(r.flow_status);
        case 'order_date':
          return r.order_date;
        case 'due_date':
          return r.due_date;
        case 'currency_code':
          return r.currency_code;
        case 'order_quantity':
          return num(r.totals.order_quantity);
        case 'delivered_quantity':
          return num(r.totals.delivered_quantity);
        case 'invoiced_quantity':
          return num(r.totals.invoiced_quantity);
        case 'credited_quantity':
          return num(r.totals.credited_quantity);
        case 'open_delivery_quantity':
          return num(r.totals.open_delivery_quantity);
        case 'open_invoice_quantity':
          return num(r.totals.open_invoice_quantity);
        case 'net_invoiced_quantity':
          return num(r.totals.net_invoiced_quantity);
        case 'deliveries':
          return r.doc_counts.deliveries;
        case 'standard_invoices':
          return r.doc_counts.standard_invoices;
        case 'credit_notes':
          return r.doc_counts.credit_notes;
        default:
          return '';
      }
    },
    [partnerById],
  );

  const headerRows = useMemo(() => {
    const query = headerFilterValue.trim().toLocaleLowerCase('tr-TR');
    const filtered = query
      ? filteredHeaders.filter((r) => {
          const raw = getHeaderColumnValue(r, headerFilterKey);
          const value =
            headerColumnType(headerFilterKey) === 'date'
              ? fmtDateTr(raw == null ? undefined : String(raw))
              : String(raw ?? '');
          return value.toLocaleLowerCase('tr-TR').includes(query);
        })
      : filteredHeaders;
    const sortType = headerColumnType(headerSortKey);
    return [...filtered].sort((a, b) =>
      compareHeaderValues(
        getHeaderColumnValue(a, headerSortKey),
        getHeaderColumnValue(b, headerSortKey),
        sortType,
        headerSortDirection,
      ),
    );
  }, [
    filteredHeaders,
    getHeaderColumnValue,
    headerFilterKey,
    headerFilterValue,
    headerSortDirection,
    headerSortKey,
  ]);

  const headerGrand = useMemo(() => {
    let order = 0;
    let del = 0;
    let inv = 0;
    let ret = 0;
    let openDel = 0;
    let openInv = 0;
    headerRows.forEach((r) => {
      order += num(r.totals.order_quantity);
      del += num(r.totals.delivered_quantity);
      inv += num(r.totals.invoiced_quantity);
      ret += num(r.totals.credited_quantity);
      openDel += num(r.totals.open_delivery_quantity);
      openInv += num(r.totals.open_invoice_quantity);
    });
    return { order, del, inv, ret, openDel, openInv };
  }, [headerRows]);

  const lineGrand = useMemo(() => {
    let order = 0;
    let del = 0;
    let inv = 0;
    let ret = 0;
    let openDel = 0;
    let openInv = 0;
    filteredLineRows.forEach(({ line }) => {
      order += num(line.quantity);
      del += num(line.delivered_quantity);
      inv += num(line.invoiced_quantity);
      ret += num(line.credited_quantity);
      openDel += num(line.open_delivery_quantity);
      openInv += num(line.open_invoice_quantity);
    });
    return { order, del, inv, ret, openDel, openInv };
  }, [filteredLineRows]);

  const headerRowsWithSubtotals = useMemo(() => {
    if (subtotalMode === 'none') return headerRows.map((row) => ({ type: 'row' as const, row }));
    const groups = new Map<
      string,
      { rows: DocumentFlowReportOrderHeader[]; order: number; del: number; inv: number; ret: number; openDel: number; openInv: number }
    >();
    headerRows.forEach((row) => {
      const p = partnerById.get(row.partner_id);
      const key =
        subtotalMode === 'partner'
          ? `${p?.code ?? '—'} — ${p ? partnerDisplayName(p) : 'Bilinmeyen'}`
          : trOrderStatus(row.status);
      const cur = groups.get(key) ?? { rows: [], order: 0, del: 0, inv: 0, ret: 0, openDel: 0, openInv: 0 };
      cur.rows.push(row);
      cur.order += num(row.totals.order_quantity);
      cur.del += num(row.totals.delivered_quantity);
      cur.inv += num(row.totals.invoiced_quantity);
      cur.ret += num(row.totals.credited_quantity);
      cur.openDel += num(row.totals.open_delivery_quantity);
      cur.openInv += num(row.totals.open_invoice_quantity);
      groups.set(key, cur);
    });
    return [...groups.entries()].flatMap(([key, group]) => [
      { type: 'group' as const, key, count: group.rows.length },
      ...group.rows.map((row) => ({ type: 'row' as const, row })),
      { type: 'subtotal' as const, key, count: group.rows.length, ...group },
    ]);
  }, [headerRows, partnerById, subtotalMode]);

  return (
    <div className="space-y-4 p-3 sm:p-4">
      {/* Başlık şeridi + rapor modu seçimi */}
      <section className="page-banner flex flex-wrap items-center gap-4 rounded-[14px] px-5 py-4 text-white">
        <div className="relative z-10 min-w-[220px] flex-1">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / BELGE AKIŞI
          </div>
          <h1 className="mt-0.5 text-[18px] font-bold leading-tight">Belge akış raporu</h1>
          <p className="mt-0.5 text-[11.5px] text-white/75">Sipariş → Teslim → Fatura → İade akışının kalem düzeyinde özeti.</p>
        </div>

        {/* KPI şeridi — gerçek sayfa özeti */}
        <div className="relative z-10 flex flex-1 flex-wrap items-center justify-end gap-x-5 gap-y-2">
          {[
            { label: 'Sipariş satırı', value: String(summary.order_rows) },
            { label: 'Tamamlanan', value: String(summary.completed_orders) },
            { label: 'Kısmi', value: String(summary.partial_orders) },
            { label: 'Açık', value: String(summary.open_orders) },
            { label: 'İade etiketli', value: String(summary.return_tagged_orders) },
          ].map((t) => (
            <div key={t.label} className="flex flex-col leading-tight">
              <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.10em] text-white/55">{t.label}</span>
              <span className="font-mono text-[17px] font-bold text-white">{t.value}</span>
            </div>
          ))}
          <span className="h-8 w-px bg-white/20" aria-hidden />
          {[
            { label: 'Top. sipariş mik.', value: fmtQty2(summary.total_order_quantity) },
            { label: 'Top. teslim', value: fmtQty2(summary.total_delivered_quantity) },
            { label: 'Top. faturalanan', value: fmtQty2(summary.total_invoiced_quantity) },
          ].map((t) => (
            <div key={t.label} className="flex flex-col leading-tight">
              <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.10em] text-white/55">{t.label}</span>
              <span className="font-mono text-[14px] font-bold text-white">{t.value}</span>
            </div>
          ))}
        </div>

        <div className="relative z-10 inline-flex gap-0.5 rounded-[10px] bg-white/15 p-[3px] backdrop-blur-sm">
          <Link
            href="/dashboard/sales/raporlar/baslik-raporu"
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-semibold transition',
              mode === 'header' ? 'bg-white text-primary-strong shadow-sm' : 'text-white/80 hover:bg-white/10',
            )}
          >
            Başlık raporu
          </Link>
          <Link
            href="/dashboard/sales/raporlar/kalem-raporu"
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-semibold transition',
              mode === 'line' ? 'bg-white text-primary-strong shadow-sm' : 'text-white/80 hover:bg-white/10',
            )}
          >
            Kalem raporu
          </Link>
        </div>
      </section>

      <Card className="border border-border">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[180px] flex-1 text-xs font-medium text-text-muted">
            Belge numarası
            <Input className="mt-1 rounded-xl" value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} />
          </label>
          <label className="min-w-[180px] flex-1 text-xs font-medium text-text-muted">
            Cari
            <select
              className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
              value={partnerId}
              onChange={(e) => setPartnerId(e.target.value)}
            >
              <option value="">Tümü</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {partnerDisplayName(p)}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[180px] flex-1 text-xs font-medium text-text-muted">
            Malzeme ID
            <Input className="mt-1 rounded-xl font-mono" value={materialId} onChange={(e) => setMaterialId(e.target.value)} />
          </label>
          <label className="text-xs font-medium text-text-muted">
            Sip. tarih başlangıç
            <Input type="date" className="mt-1 rounded-xl" value={orderDateFrom} onChange={(e) => setOrderDateFrom(e.target.value)} />
          </label>
          <label className="text-xs font-medium text-text-muted">
            Sip. tarih bitiş
            <Input type="date" className="mt-1 rounded-xl" value={orderDateTo} onChange={(e) => setOrderDateTo(e.target.value)} />
          </label>
          <label className="mb-1 inline-flex items-center gap-2 text-xs text-text-body">
            <input type="checkbox" checked={includeDrafts} onChange={(e) => setIncludeDrafts(e.target.checked)} />
            Taslak belgeler
          </label>    
          <div className="relative min-w-[220px] max-w-[260px]">
            <div className="text-xs font-medium text-text-muted">Süreç filtresi (çoklu)</div>
            <button
              type="button"
              className="mt-1 flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-white px-3 py-2 text-left text-sm text-text-body shadow-sm transition hover:border-primary/40"
              aria-haspopup="listbox"
              aria-expanded={processFilterOpen}
              onClick={() => setProcessFilterOpen((open) => !open)}
            >
              <span className="min-w-0 truncate">{processFilterLabel}</span>
              <span className="shrink-0 text-[10px] text-text-muted">{processFilterOpen ? '▲' : '▼'}</span>
            </button>
            {processFilterOpen ? (
              <div className="absolute right-0 z-20 mt-1 w-[260px] overflow-hidden rounded-xl border border-border bg-white shadow-lg">
                <div className="flex flex-wrap items-center gap-1 border-b border-border bg-slate-50/80 px-2 py-1.5">
                  <button
                    type="button"
                    className="rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary hover:bg-primary/10"
                    onClick={() => setProcessFilter([...PROCESS_OPTIONS])}
                  >
                    Tümü
                  </button>
                  <span className="text-slate-300" aria-hidden>
                    |
                  </span>
                  <button
                    type="button"
                    className="rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted hover:bg-slate-100"
                    onClick={() => setProcessFilter([])}
                    title="Süreç filtresini kapatır; tüm kayıtlar gösterilir."
                  >
                    Filtreyi kapat
                  </button>
                  <button
                    type="button"
                    className="ml-auto rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted hover:bg-slate-100"
                    onClick={() => setProcessFilterOpen(false)}
                  >
                    Kapat
                  </button>
                </div>
                <ul
                  className="max-h-[180px] overflow-y-auto overscroll-contain p-1.5"
                  role="listbox"
                  aria-label="Süreç aşamaları"
                  aria-multiselectable="true"
                >
                  {PROCESS_OPTIONS.map((id) => {
                    const selected = processFilter.includes(id);
                    return (
                      <li key={id} role="option" aria-selected={selected} className="list-none">
                        <label
                          className={cn(
                            'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-text-body transition-colors',
                            selected ? 'bg-primary/10 font-medium text-text-heading' : 'hover:bg-slate-50',
                          )}
                        >
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 shrink-0 rounded border-border text-primary focus:ring-primary"
                            checked={selected}
                            onChange={() => toggleProcessFilter(id)}
                          />
                          <span className="select-none">{PROCESS_LABELS[id]}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
          <Button type="button" variant="secondary" className="rounded-xl" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} />
            Yenile
          </Button>
        </div>
      </Card>

      <Card className="border border-border">
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <StatCell label="Başlık adedi" value={String(summary.order_rows)} />
          <StatCell label="Toplam sipariş" value={`${fmtQty2(summary.total_order_quantity)} birim`} />
          <StatCell label="Toplam teslim" value={`${fmtQty2(summary.total_delivered_quantity)} birim`} />
          <StatCell label="Toplam fatura" value={`${fmtQty2(summary.total_invoiced_quantity)} birim`} />
          <StatCell label="Toplam iade" value={`${fmtQty2(summary.total_credited_quantity)} birim`} />
          <StatCell label="Açık teslim / açık fatura" value={`${fmtQty2(summary.total_open_delivery_quantity)} / ${fmtQty2(summary.total_open_invoice_quantity)} birim`} />
        </div>
      </Card>

      {error ? <Card className="border border-danger/30 text-sm text-danger">{error}</Card> : null}

      <Card noPadding className="overflow-hidden border border-border">
        <div className="border-b border-border bg-background-strong/60 px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-text-heading">
                {mode === 'header' ? 'Başlık raporu' : 'Kalem raporu'}
              </h2>
              <p className="text-[11px] text-text-muted">
                Tablolar yatay ve dikey kaydırılabilir.
              </p>
            </div>
            {mode === 'header' ? (
              <div className="rounded-xl border border-border bg-white px-3 py-2 text-[11px] text-text-muted shadow-sm">
                Toplam: <span className="font-semibold text-text-heading">{headerRows.length}</span> kayıt · Sipariş{' '}
                <span className="font-semibold text-text-heading">{fmtQty2(headerGrand.order)}</span> · Teslim{' '}
                <span className="font-semibold text-text-heading">{fmtQty2(headerGrand.del)}</span> · Fatura{' '}
                <span className="font-semibold text-text-heading">{fmtQty2(headerGrand.inv)}</span>
              </div>
            ) : null}
          </div>
          {mode === 'header' ? (
            <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-border bg-white p-2 shadow-sm">
              <label className="min-w-[170px] text-[11px] font-medium text-text-muted">
                Sırala
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-white px-2 py-1.5 text-xs text-text-body"
                  value={headerSortKey}
                  onChange={(e) => setHeaderSortKey(e.target.value as HeaderColumnKey)}
                >
                  {HEADER_COLUMN_OPTIONS.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                variant="secondary"
                className="rounded-lg px-3 py-1.5 text-xs"
                onClick={() => setHeaderSortDirection((d) => (d === 'desc' ? 'asc' : 'desc'))}
              >
                {headerSortDirection === 'desc' ? 'Büyükten küçüğe' : 'Küçükten büyüğe'}
              </Button>
              <label className="min-w-[170px] text-[11px] font-medium text-text-muted">
                Filtre sütunu
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-white px-2 py-1.5 text-xs text-text-body"
                  value={headerFilterKey}
                  onChange={(e) => setHeaderFilterKey(e.target.value as HeaderColumnKey)}
                >
                  {HEADER_COLUMN_OPTIONS.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-[220px] flex-1 text-[11px] font-medium text-text-muted">
                Filtre değeri
                <Input
                  className="mt-1 rounded-lg text-xs"
                  value={headerFilterValue}
                  onChange={(e) => setHeaderFilterValue(e.target.value)}
                  placeholder="Seçili sütunda ara"
                />
              </label>
              <label className="min-w-[160px] text-[11px] font-medium text-text-muted">
                Ara toplam
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-white px-2 py-1.5 text-xs text-text-body"
                  value={subtotalMode}
                  onChange={(e) => setSubtotalMode(e.target.value as SubtotalMode)}
                >
                  <option value="none">Yok</option>
                  <option value="partner">Cari bazlı</option>
                  <option value="status">Durum bazlı</option>
                </select>
              </label>
              <Button
                type="button"
                variant="secondary"
                className="rounded-lg px-3 py-1.5 text-xs"
                onClick={() => {
                  setHeaderFilterValue('');
                  setSubtotalMode('none');
                  setHeaderSortKey('order_quantity');
                  setHeaderSortDirection('desc');
                }}
              >
                Temizle
              </Button>
            </div>
          ) : null}
        </div>
        <div className="max-h-[66vh] overflow-auto overscroll-contain">
          {mode === 'header' ? (
            <table className="min-w-[1500px] w-full text-left text-xs">
              <thead>
                <tr className="sticky top-0 z-[1] border-b border-border bg-white text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-3 py-2">Belge no</th>
                  <th className="px-3 py-2">Cari no</th>
                  <th className="px-3 py-2">Cari adı</th>
                  <th className="px-3 py-2">Sipariş durumu</th>
                  <th className="px-3 py-2">Akış durumu</th>
                  <th className="px-3 py-2">Sipariş türü</th>
                  <th className="px-3 py-2">İrsaliye politikası</th>
                  <th className="px-3 py-2">Sipariş tarihi</th>
                  <th className="px-3 py-2">Termin</th>
                  <th className="px-3 py-2">Para birimi</th>
                  <th className="px-3 py-2">Sipariş</th>
                  <th className="px-3 py-2">Teslim</th>
                  <th className="px-3 py-2">Fatura</th>
                  <th className="px-3 py-2">İade</th>
                  <th className="px-3 py-2">Açık teslim</th>
                  <th className="px-3 py-2">Açık fatura</th>
                  <th className="px-3 py-2">Net fatura</th>
                  <th className="px-3 py-2">İrsaliye adedi</th>
                  <th className="px-3 py-2">Fatura adedi</th>
                  <th className="px-3 py-2">İade fatura adedi</th>
                </tr>
              </thead>
              <tbody>
                {loading && headerRows.length === 0 ? (
                  <tr>
                    <td colSpan={20} className="px-4 py-8 text-center text-text-muted">
                      <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                      Yükleniyor...
                    </td>
                  </tr>
                ) : headerRows.length === 0 ? (
                  <tr>
                    <td colSpan={20} className="px-4 py-8 text-center text-text-muted">
                      Kayıt yok.
                    </td>
                  </tr>
                ) : (
                  headerRowsWithSubtotals.map((item) => {
                    if (item.type === 'group') {
                      return (
                        <tr key={`group:${item.key}`} className="border-b border-border bg-primary-soft/70 text-[11px] font-semibold text-primary">
                          <td className="px-3 py-2" colSpan={20}>
                            Ara toplam grubu: {item.key} ({item.count} kayıt)
                          </td>
                        </tr>
                      );
                    }
                    if (item.type === 'subtotal') {
                      return (
                        <tr key={`subtotal:${item.key}`} className="border-b border-border bg-slate-50 text-[11px] font-semibold text-text-heading">
                          <td className="px-3 py-2" colSpan={10}>
                            {item.key} ara toplamı · Kayıt: {item.count}
                          </td>
                          <td className="px-3 py-2">{fmtQty2(item.order)}</td>
                          <td className="px-3 py-2">{fmtQty2(item.del)}</td>
                          <td className="px-3 py-2">{fmtQty2(item.inv)}</td>
                          <td className="px-3 py-2">{fmtQty2(item.ret)}</td>
                          <td className="px-3 py-2">{fmtQty2(item.openDel)}</td>
                          <td className="px-3 py-2">{fmtQty2(item.openInv)}</td>
                          <td className="px-3 py-2">—</td>
                          <td className="px-3 py-2" colSpan={3}>—</td>
                        </tr>
                      );
                    }
                    const r = item.row;
                    const p = partnerById.get(r.partner_id);
                    const unitSet = new Set(
                      (r.lines ?? [])
                        .map((ln) => (ln.unit_of_measure_id ? unitById.get(ln.unit_of_measure_id) : null))
                        .filter((x): x is string => Boolean(x)),
                    );
                    const unitCode = unitSet.size === 1 ? [...unitSet][0] : unitSet.size > 1 ? 'karma' : '';
                    return (
                    <tr key={r.id} className="border-b border-border/60">
                      <td className="px-3 py-2">{r.document_no ?? '—'}</td>
                      <td className="px-3 py-2">{p?.code ?? '—'}</td>
                      <td className="px-3 py-2">{p ? partnerDisplayName(p) : '—'}</td>
                      <td className="px-3 py-2">{trOrderStatus(r.status)}</td>
                      <td className="px-3 py-2">{trFlowStatus(r.flow_status)}</td>
                      <td className="px-3 py-2">{trOrderKind(r.order_kind)}</td>
                      <td className="px-3 py-2">{trDeliveryPolicy(r.delivery_note_policy)}</td>
                      <td className="px-3 py-2">{fmtDateTr(r.order_date)}</td>
                      <td className="px-3 py-2">{fmtDateTr(r.due_date)}</td>
                      <td className="px-3 py-2">{r.currency_code}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.order_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.delivered_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.invoiced_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.credited_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.open_delivery_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.open_invoice_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(r.totals.net_invoiced_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{r.doc_counts.deliveries}</td>
                      <td className="px-3 py-2">{r.doc_counts.standard_invoices}</td>
                      <td className="px-3 py-2">{r.doc_counts.credit_notes}</td>
                    </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="sticky bottom-0 border-t border-border bg-slate-50 text-[11px] font-semibold text-text-heading">
                  <td className="px-3 py-2" colSpan={10}>Dip Toplam</td>
                  <td className="px-3 py-2">{fmtQty2(headerGrand.order)}</td>
                  <td className="px-3 py-2">{fmtQty2(headerGrand.del)}</td>
                  <td className="px-3 py-2">{fmtQty2(headerGrand.inv)}</td>
                  <td className="px-3 py-2">{fmtQty2(headerGrand.ret)}</td>
                  <td className="px-3 py-2">{fmtQty2(headerGrand.openDel)}</td>
                  <td className="px-3 py-2">{fmtQty2(headerGrand.openInv)}</td>
                  <td className="px-3 py-2">—</td>
                  <td className="px-3 py-2" colSpan={3}>Kayıt: {headerRows.length}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <table className="min-w-[1500px] w-full text-left text-xs">
              <thead>
                <tr className="sticky top-0 z-[1] border-b border-border bg-white text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-3 py-2">Belge no</th>
                  <th className="px-3 py-2">Cari no</th>
                  <th className="px-3 py-2">Cari adı</th>
                  <th className="px-3 py-2">Sipariş durumu</th>
                  <th className="px-3 py-2">Akış durumu</th>
                  <th className="px-3 py-2">Kalem no</th>
                  <th className="px-3 py-2">Kalem tipi</th>
                  <th className="px-3 py-2">Malzeme kodu</th>
                  <th className="px-3 py-2">Malzeme adı</th>
                  <th className="px-3 py-2">Sipariş</th>
                  <th className="px-3 py-2">Teslim</th>
                  <th className="px-3 py-2">Fatura</th>
                  <th className="px-3 py-2">İade</th>
                  <th className="px-3 py-2">Açık teslim</th>
                  <th className="px-3 py-2">Açık fatura</th>
                  <th className="px-3 py-2">Net fatura</th>
                  <th className="px-3 py-2">İrsaliye belgeleri</th>
                  <th className="px-3 py-2">Fatura belgeleri</th>
                  <th className="px-3 py-2">İade belgeleri</th>
                </tr>
              </thead>
              <tbody>
                {loading && filteredLineRows.length === 0 ? (
                  <tr>
                    <td colSpan={19} className="px-4 py-8 text-center text-text-muted">
                      <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                      Yükleniyor...
                    </td>
                  </tr>
                ) : filteredLineRows.length === 0 ? (
                  <tr>
                    <td colSpan={19} className="px-4 py-8 text-center text-text-muted">
                      Kayıt yok.
                    </td>
                  </tr>
                ) : (
                  filteredLineRows.map(({ header, line }) => {
                    const p = partnerById.get(header.partner_id);
                    const unitCode = line.unit_of_measure_id ? unitById.get(line.unit_of_measure_id) : '';
                    return (
                    <tr key={`${header.id}:${line.sales_order_line_id}`} className="border-b border-border/60">
                      <td className="px-3 py-2">{header.document_no ?? '—'}</td>
                      <td className="px-3 py-2">{p?.code ?? '—'}</td>
                      <td className="px-3 py-2">{p ? partnerDisplayName(p) : '—'}</td>
                      <td className="px-3 py-2">{trOrderStatus(header.status)}</td>
                      <td className="px-3 py-2">{trFlowStatus(header.flow_status)}</td>
                      <td className="px-3 py-2">{line.line_no}</td>
                      <td className="px-3 py-2">{trLineKind(line.line_kind)}</td>
                      <td className="px-3 py-2">{line.material_number_snapshot ?? '—'}</td>
                      <td className="px-3 py-2">{line.material_name_snapshot ?? '—'}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.delivered_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.invoiced_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.credited_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.open_delivery_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.open_invoice_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{fmtQtyWithUnit(line.net_invoiced_quantity, unitCode)}</td>
                      <td className="px-3 py-2">{line.delivery_documents.map((d) => d.document_no ?? d.document_id).join(', ') || '—'}</td>
                      <td className="px-3 py-2">{line.invoice_documents.map((d) => d.document_no ?? d.document_id).join(', ') || '—'}</td>
                      <td className="px-3 py-2">{line.return_documents.map((d) => d.document_no ?? d.document_id).join(', ') || '—'}</td>
                    </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="sticky bottom-0 border-t border-border bg-slate-50 text-[11px] font-semibold text-text-heading">
                  <td className="px-3 py-2" colSpan={9}>Dip Toplam</td>
                  <td className="px-3 py-2">{fmtQty2(lineGrand.order)}</td>
                  <td className="px-3 py-2">{fmtQty2(lineGrand.del)}</td>
                  <td className="px-3 py-2">{fmtQty2(lineGrand.inv)}</td>
                  <td className="px-3 py-2">{fmtQty2(lineGrand.ret)}</td>
                  <td className="px-3 py-2">{fmtQty2(lineGrand.openDel)}</td>
                  <td className="px-3 py-2">{fmtQty2(lineGrand.openInv)}</td>
                  <td className="px-3 py-2">—</td>
                  <td className="px-3 py-2" colSpan={3}>Kayıt: {filteredLineRows.length}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-white px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wide text-text-muted">{label}</div>
      <div className="mt-0.5 text-sm font-semibold text-text-heading">{value}</div>
    </div>
  );
}
