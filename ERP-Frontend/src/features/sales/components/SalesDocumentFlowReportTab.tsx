'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { SalesHubFilterGrid } from '@/features/sales/components/hub/SalesHubFilterGrid';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import {
  documentFlowStatusLabel,
  documentFlowStatusTone,
  formatQtyTr,
} from '@/features/sales/utils/salesDocumentFlowReport';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

import {
  listSalesDocumentFlowReport,
  type DocumentFlowReportOrderHeader,
  type SalesDocumentFlowReportResponse,
} from '@/features/sales/services/salesApi';
import type { PartnerResponse } from '@/types';

type Props = {
  hubLinkBase: string;
  customers: PartnerResponse[];
  partnerById: Map<string, PartnerResponse>;
  partnerDisplayLabel: (p: PartnerResponse) => string;
};

const emptySummary = (): SalesDocumentFlowReportResponse['summary'] => ({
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
});

export function SalesDocumentFlowReportTab({ hubLinkBase, customers, partnerById, partnerDisplayLabel }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<SalesDocumentFlowReportResponse | null>(null);

  const [orderKindScope, setOrderKindScope] = useState<'normal_only' | 'returns_only' | 'all'>('normal_only');
  const [partnerId, setPartnerId] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [currencyCode, setCurrencyCode] = useState('');
  const [status, setStatus] = useState('');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [deliveryDateFrom, setDeliveryDateFrom] = useState('');
  const [deliveryDateTo, setDeliveryDateTo] = useState('');
  const [invoiceDateFrom, setInvoiceDateFrom] = useState('');
  const [invoiceDateTo, setInvoiceDateTo] = useState('');
  const [materialIdLike, setMaterialIdLike] = useState('');
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [multiDocOnly, setMultiDocOnly] = useState(false);
  const [returnOnly, setReturnOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const resp = await listSalesDocumentFlowReport({
        skip: 0,
        limit: 100,
        order_kind_scope: orderKindScope,
        partner_id: partnerId.trim() || undefined,
        document_no: documentNo.trim() || undefined,
        currency_code: currencyCode.trim() || undefined,
        status: status.trim() ? status.replace(/\s/g, '').replace(/;/g, ',') : undefined,
        order_date_from: orderDateFrom.trim() || undefined,
        order_date_to: orderDateTo.trim() || undefined,
        delivery_date_from: deliveryDateFrom.trim() || undefined,
        delivery_date_to: deliveryDateTo.trim() || undefined,
        invoice_date_from: invoiceDateFrom.trim() || undefined,
        invoice_date_to: invoiceDateTo.trim() || undefined,
        material_id: /^[0-9a-f-]{36}$/i.test(materialIdLike.trim())
          ? materialIdLike.trim()
          : undefined,
        include_draft_documents: includeDrafts,
      });
      let items = [...(resp.items ?? [])];
      if (openOnly) {
        items = items.filter((r) => {
          const t = parseFloat(String(r.totals.open_delivery_quantity).replace(',', '.')) || 0;
          const o = parseFloat(String(r.totals.open_invoice_quantity).replace(',', '.')) || 0;
          return t > 1e-6 || o > 1e-6;
        });
      }
      if (multiDocOnly) {
        items = items.filter(
          (r) =>
            (r.doc_counts.deliveries > 1 || r.doc_counts.standard_invoices > 1 || r.doc_counts.credit_notes > 1),
        );
      }
      if (returnOnly) {
        items = items.filter((r) => r.flow_status === 'has_return' || parseFloat(String(r.totals.credited_quantity).replace(',', '.')) > 0);
      }
      const summaryRow = computeClientSummary(items);
      setPayload({ ...resp, items, summary: summaryRow });
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [
    currencyCode,
    deliveryDateFrom,
    deliveryDateTo,
    documentNo,
    includeDrafts,
    invoiceDateFrom,
    invoiceDateTo,
    materialIdLike,
    multiDocOnly,
    openOnly,
    orderDateFrom,
    orderDateTo,
    orderKindScope,
    partnerId,
    returnOnly,
    status,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = payload?.summary ?? emptySummary();

  const toggleExpanded = useCallback((id: string) => {
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);

  const clearFilters = useCallback(() => {
    setOrderKindScope('normal_only');
    setPartnerId('');
    setDocumentNo('');
    setCurrencyCode('');
    setStatus('');
    setOrderDateFrom('');
    setOrderDateTo('');
    setDeliveryDateFrom('');
    setDeliveryDateTo('');
    setInvoiceDateFrom('');
    setInvoiceDateTo('');
    setMaterialIdLike('');
    setIncludeDrafts(false);
    setOpenOnly(false);
    setMultiDocOnly(false);
    setReturnOnly(false);
  }, []);

  const kpis = useMemo(
    () => [
      { label: 'Sipariş (satır)', value: `${summary.order_rows}` },
      { label: 'Sipariş miktarı', value: formatQtyTr(summary.total_order_quantity) },
      { label: 'Teslim', value: formatQtyTr(summary.total_delivered_quantity) },
      { label: 'Faturalanan', value: formatQtyTr(summary.total_invoiced_quantity) },
      { label: 'İade miktarı', value: formatQtyTr(summary.total_credited_quantity) },
      { label: 'Açık teslim', value: formatQtyTr(summary.total_open_delivery_quantity) },
      {
        label: 'Durum (tam / kısmi / açık)',
        value: `${summary.completed_orders} · ${summary.partial_orders} · ${summary.open_orders}`,
      },
      { label: 'İadeli başlıklar', value: `${summary.return_tagged_orders}` },
    ],
    [summary],
  );

  const returnTo = encodeURIComponent(`${hubLinkBase}?tab=flow-report`);

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-4">
        {kpis.slice(0, 8).map((k) => (
          <div key={k.label} className="rounded-xl border border-border bg-white px-3 py-2 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wide text-text-muted">{k.label}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">{k.value}</div>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden rounded-none border-0 border-border shadow-none">
        <div className="border-b border-border bg-background-strong/80 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-text-muted">Belge akış raporu</span>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" className="rounded-xl text-xs" onClick={clearFilters}>
                Temizle
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl text-xs"
                disabled={loading}
                onClick={() => void load()}
              >
                <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', loading && 'animate-spin')} />
                Yenile
              </Button>
            </div>
          </div>
          <SalesHubFilterGrid className="mt-3">
            <label className="text-xs font-medium text-text-muted">
              Sipariş türü
              <select
                className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                value={orderKindScope}
                onChange={(e) => setOrderKindScope(e.target.value as typeof orderKindScope)}
              >
                <option value="normal_only">Normal sipariş</option>
                <option value="returns_only">İade siparişi</option>
                <option value="all">Tümü</option>
              </select>
            </label>
            <label className="text-xs font-medium text-text-muted">
              Cari
              <select
                className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                value={partnerId}
                onChange={(e) => setPartnerId(e.target.value)}
              >
                <option value="">Tümü</option>
                {customers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {partnerDisplayLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-text-muted">
              Sipariş belge no
              <Input className="mt-1 rounded-xl" value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Para birimi
              <Input
                className="mt-1 rounded-xl"
                placeholder="TRY"
                maxLength={3}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
              />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Sipariş durumu (CSV)
              <Input
                className="mt-1 rounded-xl"
                placeholder="CONFIRMED,INVOICED"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Sipariş tarihi başlangıç
              <Input type="date" className="mt-1 rounded-xl" value={orderDateFrom} onChange={(e) => setOrderDateFrom(e.target.value)} />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Sipariş tarihi bitiş
              <Input type="date" className="mt-1 rounded-xl" value={orderDateTo} onChange={(e) => setOrderDateTo(e.target.value)} />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Teslim tarihi başlangıç
              <Input
                type="date"
                className="mt-1 rounded-xl"
                value={deliveryDateFrom}
                onChange={(e) => setDeliveryDateFrom(e.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Teslim tarihi bitiş
              <Input
                type="date"
                className="mt-1 rounded-xl"
                value={deliveryDateTo}
                onChange={(e) => setDeliveryDateTo(e.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Fatura tarihi başlangıç
              <Input
                type="date"
                className="mt-1 rounded-xl"
                value={invoiceDateFrom}
                onChange={(e) => setInvoiceDateFrom(e.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Fatura tarihi bitiş
              <Input type="date" className="mt-1 rounded-xl" value={invoiceDateTo} onChange={(e) => setInvoiceDateTo(e.target.value)} />
            </label>
            <label className="text-xs font-medium text-text-muted">
              Malzeme UUID (filtre)
              <Input
                className="mt-1 rounded-xl font-mono text-xs"
                placeholder="550e8400-e29b-41d4-a716-446655440000"
                value={materialIdLike}
                onChange={(e) => setMaterialIdLike(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-[22px] text-xs font-medium">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={includeDrafts} onChange={(e) => setIncludeDrafts(e.target.checked)} />
                Taslak belgeler
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
                Sadece açık teslim/fatura kalanlar
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={multiDocOnly} onChange={(e) => setMultiDocOnly(e.target.checked)} />
                Çoklu teslim/fatura olanlar
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={returnOnly} onChange={(e) => setReturnOnly(e.target.checked)} />
                İadeliler
              </label>
            </div>
          </SalesHubFilterGrid>
        </div>

        <div className="border-b border-border px-4 py-2">
          <p className="text-[11px] text-text-muted">
            Başlık satırından oklarla kalemleri açın. Belge bağlantıları sipariş, teslimat ve fatura ekranına götürür.
          </p>
        </div>

        {error ? (
          <div className="px-6 py-4 text-sm text-danger">{error}</div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                <th className="w-12 px-2 py-3" />
                <th className="px-4 py-3">Cari / Sipariş</th>
                <th className="px-4 py-3">Belgeler (#)</th>
                <th className="px-4 py-3 text-right">Sip · Tes · Fat</th>
                <th className="px-4 py-3 text-right">İade · NetFat</th>
                <th className="px-4 py-3">Teklif ref</th>
                <th className="px-4 py-3 text-right">Durum</th>
                <th className="px-4 py-3 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading && !(payload?.items?.length ?? 0) ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-5 w-5 animate-spin" /> Yükleniyor…
                  </td>
                </tr>
              ) : (payload?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-sm text-text-muted">
                    Kayıt yok.
                  </td>
                </tr>
              ) : (
                (payload?.items ?? []).map((row) => (
                  <HeaderRowWithDetail
                    key={row.id}
                    row={row}
                    expanded={expanded}
                    toggleExpanded={toggleExpanded}
                    returnTo={returnTo}
                    partnerById={partnerById}
                    partnerDisplayLabel={partnerDisplayLabel}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function computeClientSummary(rows: DocumentFlowReportOrderHeader[]): SalesDocumentFlowReportResponse['summary'] {
  let oq = 0;
  let dq = 0;
  let iq = 0;
  let cq = 0;
  let od = 0;
  let oinv = 0;
  let c = 0;
  let p = 0;
  let op = 0;
  let ret = 0;
  const num = (s: string) => parseFloat(String(s).replace(',', '.')) || 0;
  for (const r of rows) {
    oq += num(r.totals.order_quantity as unknown as string);
    dq += num(r.totals.delivered_quantity as unknown as string);
    iq += num(r.totals.invoiced_quantity as unknown as string);
    cq += num(r.totals.credited_quantity as unknown as string);
    od += num(r.totals.open_delivery_quantity as unknown as string);
    oinv += num(r.totals.open_invoice_quantity as unknown as string);
    if (r.flow_status === 'completed') c += 1;
    else if (r.flow_status === 'partial') p += 1;
    else op += 1;
    if (num(r.totals.credited_quantity as unknown as string) > 1e-6) ret += 1;
  }
  return {
    order_rows: rows.length,
    total_order_quantity: String(oq),
    total_delivered_quantity: String(dq),
    total_invoiced_quantity: String(iq),
    total_credited_quantity: String(cq),
    total_open_delivery_quantity: String(od),
    total_open_invoice_quantity: String(oinv),
    completed_orders: c,
    partial_orders: p,
    open_orders: op,
    return_tagged_orders: ret,
  };
}

function HeaderRowWithDetail(props: {
  row: DocumentFlowReportOrderHeader;
  expanded: Set<string>;
  toggleExpanded: (id: string) => void;
  returnTo: string;
  partnerById: Map<string, PartnerResponse>;
  partnerDisplayLabel: (p: PartnerResponse) => string;
}) {
  const { row, expanded, toggleExpanded, partnerById, partnerDisplayLabel } = props;
  const ex = expanded.has(row.id);
  const part = partnerById.get(row.partner_id);
  const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : row.partner_id.slice(0, 8);
  const status = row.flow_status;
  const sipHref = `/dashboard/sales/siparis?id=${encodeURIComponent(row.id)}&mode=view&returnTo=${props.returnTo}`;

  const docBrief = [
    `İrs:${row.doc_counts.deliveries}`,
    `Fat:${row.doc_counts.standard_invoices}`,
    `İad:${row.doc_counts.credit_notes}`,
  ].join(' · ');

  return (
    <>
      <tr className="border-b border-border/80 hover:bg-primary-soft/20">
        <td className="px-2 py-2 align-top">
          <button
            type="button"
            aria-expanded={ex}
            onClick={() => toggleExpanded(row.id)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white hover:bg-background-strong"
          >
            {ex ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
          </button>
        </td>
        <td className="px-4 py-2 align-top">
          <div className="font-mono text-xs font-semibold text-text-heading">{row.document_no ?? row.id.slice(0, 8)}</div>
          <div className="truncate text-[11px] text-text-muted" title={cari}>
            {cari}
          </div>
          <div className="mt-1 text-[10px] uppercase text-text-muted">
            Sip.: {String(row.order_date)}
            {(row.due_date ? ` · Termin: ${String(row.due_date)}` : '')} · {(row.currency_code ?? 'TRY').trim()}
          </div>
          {row.header_has_overage ? (
            <div className="mt-1 text-[10px] font-semibold text-danger">Sapma uyarısı (kalem miktarına göre kontrol)</div>
          ) : null}
        </td>
        <td className="px-4 py-2 align-top font-mono text-[11px] text-text-muted">
          <div>{docBrief}</div>
          <div className="mt-1 line-clamp-2 text-[11px] text-text-muted">
            {row.quote_reference?.trim()
              ? `Teklif: ${row.quote_reference.trim()}`
              : 'Teklif bağlı değil'}{' '}
            · irsaliye politikası: {(row.delivery_note_policy ?? 'REQUIRED').toUpperCase()}
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-2 align-top text-right font-mono text-[11px]">
          <div>{formatQtyTr(row.totals.order_quantity)}</div>
          <div>{formatQtyTr(row.totals.delivered_quantity)}</div>
          <div>{formatQtyTr(row.totals.invoiced_quantity)}</div>
        </td>
        <td className="whitespace-nowrap px-4 py-2 align-top text-right font-mono text-[11px]">
          <div>{formatQtyTr(row.totals.credited_quantity)}</div>
          <div className="text-text-muted">net</div>
          <div>{formatQtyTr(row.totals.net_invoiced_quantity)}</div>
          <div className="mt-1 text-[10px] text-text-muted">açık T:{formatQtyTr(row.totals.open_delivery_quantity)}</div>
          <div className="text-[10px] text-text-muted">açık F:{formatQtyTr(row.totals.open_invoice_quantity)}</div>
        </td>
        <td className="px-4 py-2 align-top font-mono text-[11px] text-text-muted">
          {row.quote_reference?.trim() || '—'}
          {row.quote_date ? (
            <>
              {' '}
              / {String(row.quote_date)}
            </>
          ) : null}
          {row.order_kind === 'RETURN' ? (
            <div className="mt-1 text-[10px] font-semibold text-danger">RETURN</div>
          ) : null}
        </td>
        <td className="px-4 py-2 align-top text-right">
          <StatusPill label={documentFlowStatusLabel(status)} tone={documentFlowStatusTone(status)} />
          {row.header_has_overage ? <div className="mt-2 text-[10px] text-danger font-semibold">SAPMA</div> : null}
        </td>
        <td className="whitespace-nowrap px-4 py-2 align-top text-right">
          <Link
            href={sipHref}
            className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
          >
            Sipariş
          </Link>
        </td>
      </tr>
      {ex ? (
        <tr className="border-b border-border bg-background-strong/35">
          <td colSpan={8} className="px-2 py-4">
            <div className="overflow-x-auto px-2">
              <table className="min-w-[900px] w-full text-xs">
                <thead>
                  <tr className="text-[10px] font-bold uppercase text-text-muted">
                    <th className="pb-2 pr-2 text-left">Kalem</th>
                    <th className="pb-2 pr-2 text-left">Malzeme</th>
                    <th className="pb-2 pr-2 text-right">Sip / Tes / Fat</th>
                    <th className="pb-2 pr-2 text-right">İade / NetFat</th>
                    <th className="pb-2 pr-2 text-left">Teslim belgeleri</th>
                    <th className="pb-2 pr-2 text-left">Faturalar</th>
                    <th className="pb-2 text-left">İade faturaları</th>
                  </tr>
                </thead>
                <tbody>
                  {row.lines.map((ln) => (
                    <tr key={ln.sales_order_line_id} className="border-t border-border/70 align-top">
                      <td className="py-2 pr-2">
                        #{ln.line_no}{' '}
                        <span className="rounded bg-border/60 px-1 font-mono text-[10px]">{ln.line_kind}</span>
                        {ln.line_has_overage ? (
                          <span className="ml-1 rounded bg-danger/10 px-1 text-[10px] font-semibold text-danger">
                            Sapma
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="font-mono">{ln.material_number_snapshot ?? ln.material_id?.slice(0, 8) ?? '—'}</div>
                        <div className="max-w-[240px] truncate text-text-muted" title={ln.material_name_snapshot ?? ''}>
                          {ln.material_name_snapshot ?? '—'}
                        </div>
                      </td>
                      <td className="py-2 pr-2 text-right font-mono">
                        <div>{formatQtyTr(ln.quantity)}</div>
                        <div>{formatQtyTr(ln.delivered_quantity)}</div>
                        <div>{formatQtyTr(ln.invoiced_quantity)}</div>
                      </td>
                      <td className="py-2 pr-2 text-right font-mono">
                        <div>{formatQtyTr(ln.credited_quantity)}</div>
                        <div className="text-text-muted">{formatQtyTr(ln.net_invoiced_quantity)} net</div>
                        <div className="mt-1 text-[10px] text-text-muted">açık T {formatQtyTr(ln.open_delivery_quantity)}</div>
                        <div className="text-[10px] text-text-muted">açık F {formatQtyTr(ln.open_invoice_quantity)}</div>
                      </td>
                      <td className="py-2 pr-2 align-top font-mono text-[11px]">
                        <div className="mb-1">{ln.delivery_documents.length} belge</div>
                        {ln.delivery_documents.map((d) => (
                          <div key={`${ln.sales_order_line_id}:${d.document_id}`} className="mb-1">
                            <Link
                              className="text-primary hover:underline"
                              href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(row.id)}&deliveryId=${encodeURIComponent(d.document_id)}&mode=view&returnTo=${props.returnTo}`}
                            >
                              {d.document_no ?? d.document_id.slice(0, 8)}
                            </Link>
                            <span className="text-text-muted"> · {formatQtyTr(d.quantity)}</span>
                          </div>
                        ))}
                        {!ln.delivery_documents.length ? '—' : null}
                      </td>
                      <td className="py-2 pr-2 align-top font-mono text-[11px]">
                        <div className="mb-1">{ln.invoice_documents.length} belge</div>
                        {ln.invoice_documents.map((d) => (
                          <div key={`${ln.sales_order_line_id}:inv:${d.document_id}`} className="mb-1">
                            <Link
                              className="text-primary hover:underline"
                              href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(row.id)}&invoiceId=${encodeURIComponent(d.document_id)}&returnTo=${props.returnTo}`}
                            >
                              {d.document_no ?? d.document_id.slice(0, 8)}
                            </Link>
                            <span className="text-text-muted"> · {formatQtyTr(d.quantity)}</span>
                          </div>
                        ))}
                        {!ln.invoice_documents.length ? '—' : null}
                      </td>
                      <td className="py-2 align-top font-mono text-[11px]">
                        <div className="mb-1">{ln.return_documents.length} belge</div>
                        {ln.return_documents.map((d) => (
                          <div key={`${ln.sales_order_line_id}:ret:${d.document_id}`} className="mb-1">
                            <Link
                              className="text-primary hover:underline"
                              href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(d.document_id)}&creditFlow=1&entry=credit&returnTo=${props.returnTo}`}
                            >
                              {d.document_no ?? d.document_id.slice(0, 8)}
                            </Link>
                            <span className="text-text-muted"> · {formatQtyTr(d.quantity)}</span>
                          </div>
                        ))}
                        {!ln.return_documents.length ? '—' : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** Detay bileşeni importları kolay görmek için (başlık satırına referans özeti için boş liste). */