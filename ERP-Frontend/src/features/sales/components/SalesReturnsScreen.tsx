'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Download,
  Filter,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';

import { getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import {
  listSalesInvoices,
  listSalesOrdersFlowSummary,
  type SalesInvoiceListItem,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type TabKey = 'siparis' | 'fatura';
type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';

const ORDER_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Taslak', tone: 'default' },
  ACTIVE: { label: 'Aktif', tone: 'info' },
  CONFIRMED: { label: 'Onaylı', tone: 'info' },
  ON_HOLD: { label: 'Beklemede', tone: 'warning' },
  DONE: { label: 'Tamamlandı', tone: 'success' },
  CANCELLED: { label: 'İptal', tone: 'danger' },
};

const CREDIT_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Taslak', tone: 'default' },
  POSTED: { label: 'Onaylı', tone: 'success' },
  CANCELLED: { label: 'İptal', tone: 'danger' },
};

function fmtDate(value?: string | null): string {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function money(value: string | number | null | undefined): string {
  if (value == null || value === '') return '—';
  return formatTrAmount(String(value));
}

const THEAD =
  'sticky top-0 z-[2] bg-[rgba(245,247,250,0.92)] px-2.5 py-2 text-left text-[9.5px] font-bold uppercase tracking-[0.08em] text-text-muted backdrop-blur';
const TD = 'border-b border-[rgba(15,45,98,0.05)] px-2.5 py-[7px] align-middle';

function MiniMeter({ ratio }: { ratio: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-[3px] w-8 overflow-hidden rounded-full bg-slate-200">
        <span
          className="block h-full rounded-full"
          style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--success)' : 'var(--primary)' }}
        />
      </span>
      <span className="font-mono text-[10px] text-text-muted">%{pct}</span>
    </span>
  );
}

function KpiInline({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: string | number;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex flex-col leading-[1.15]">
      <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.10em] text-white/60">{label}</span>
      <span className={cn('mt-0.5 font-mono font-bold text-white', highlight ? 'text-[20px]' : 'text-[17px]')}>
        {value}
      </span>
      {sub ? <span className="mt-px text-[10.5px] text-white/70">{sub}</span> : null}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-md border px-2.5 py-1 text-[11px] font-medium transition',
        active
          ? 'border-primary bg-primary-soft text-primary'
          : 'border-border-soft bg-white text-text-body hover:bg-slate-50',
      )}
    >
      {children}
    </button>
  );
}

const SEC_BTN =
  'inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-white px-2.5 py-1.5 text-xs font-medium text-text-body transition hover:bg-slate-50';
const PRIMARY_BTN =
  'inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-primary to-primary-hover px-3 py-1.5 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(0,102,204,0.24)] transition hover:brightness-105';

const INVOICE_RETURN_HREF = '/dashboard/sales/teklif-listesi?tab=invoice';
const ORDER_RETURN_HREF = '/dashboard/sales/teklif-listesi?tab=order';

export function SalesReturnsScreen() {
  const [tab, setTab] = useState<TabKey>('siparis');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const [returnOrders, setReturnOrders] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [creditNotes, setCreditNotes] = useState<SalesInvoiceListItem[]>([]);
  const [partnerMap, setPartnerMap] = useState<Map<string, PartnerResponse>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [flow, invoices, partners] = await Promise.all([
        listSalesOrdersFlowSummary(),
        listSalesInvoices({ invoice_kind: 'CREDIT_NOTE' }),
        getPartners(),
      ]);
      setReturnOrders(flow.filter((o) => (o.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN'));
      setCreditNotes(invoices.filter((i) => (i.invoice_kind ?? '').toUpperCase() === 'CREDIT_NOTE'));
      const map = new Map<string, PartnerResponse>();
      for (const p of partners) map.set(p.id, p);
      setPartnerMap(map);
    } catch (e) {
      setError(getAxiosErrorMessage(e as never, 'İade kayıtları yüklenemedi.'));
      setReturnOrders([]);
      setCreditNotes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Sekme değişince statü filtresini sıfırla (statü değerleri sekmeye özgü).
  useEffect(() => {
    setStatusFilter('all');
  }, [tab]);

  const kpi = useMemo(() => {
    const openOrders = returnOrders.filter(
      (o) => !['DONE', 'CANCELLED'].includes((o.status ?? '').toUpperCase()),
    ).length;
    const draftOrders = returnOrders.filter((o) => (o.status ?? '').toUpperCase() === 'DRAFT').length;
    const returnTotal = returnOrders.reduce((s, o) => s + Number(o.grand_total_inc_vat ?? 0), 0);
    const postedCn = creditNotes.filter((c) => (c.status ?? '').toUpperCase() === 'POSTED').length;
    const eInvoiceCn = creditNotes.filter((c) => (c.e_invoice_status ?? '').toUpperCase() === 'SENT').length;
    return { openOrders, draftOrders, returnTotal, postedCn, eInvoiceCn };
  }, [returnOrders, creditNotes]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return returnOrders.filter((o) => {
      if (statusFilter !== 'all' && (o.status ?? '').toUpperCase() !== statusFilter) return false;
      if (!q) return true;
      const p = partnerMap.get(o.partner_id);
      return (
        (o.document_no ?? '').toLowerCase().includes(q) ||
        (o.reference_no ?? '').toLowerCase().includes(q) ||
        (p?.legal_name ?? '').toLowerCase().includes(q) ||
        (p?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [returnOrders, statusFilter, query, partnerMap]);

  const filteredCredits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return creditNotes.filter((c) => {
      if (statusFilter !== 'all' && (c.status ?? '').toUpperCase() !== statusFilter) return false;
      if (!q) return true;
      const p = partnerMap.get(c.partner_id);
      return (
        (c.document_no ?? '').toLowerCase().includes(q) ||
        (c.order_document_no ?? '').toLowerCase().includes(q) ||
        (p?.legal_name ?? '').toLowerCase().includes(q) ||
        (p?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [creditNotes, statusFilter, query, partnerMap]);

  const shownCount = tab === 'siparis' ? filteredOrders.length : filteredCredits.length;
  const totalCount = tab === 'siparis' ? returnOrders.length : creditNotes.length;

  return (
    <div className="flex w-full max-w-none flex-col gap-3.5 px-3 pb-8 sm:px-4 lg:px-6">
      {/* Header banner + KPI strip */}
      <section className="page-banner rounded-[14px] px-5 py-[18px] text-white sm:px-6">
        <div className="relative z-10 flex flex-wrap items-center gap-5">
          <div className="min-w-[280px] flex-1">
            <div className="mb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
              SATIŞ / İADE YÖNETİMİ
            </div>
            <h1 className="text-[20px] font-bold leading-tight tracking-[-0.01em]">
              İade siparişleri ve iade faturaları
            </h1>
            <p className="mt-1 max-w-[560px] text-xs text-white/80">
              Kaynak fatura üzerinden iade siparişi ya da doğrudan iade faturası oluşturun. Açık iade tavanı ve
              durum her satırda izlenir.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-7 gap-y-3 sm:grid-cols-4">
            <KpiInline label="Açık iade sipariş" value={kpi.openOrders} sub={`${kpi.draftOrders} taslak`} />
            <KpiInline label="İade tutarı (TRY)" value={money(kpi.returnTotal)} sub={`${returnOrders.length} sipariş`} />
            <KpiInline label="İade faturası" value={creditNotes.length} sub={`${kpi.postedCn} onaylı`} />
            <KpiInline label="e-Fatura iade" value={kpi.eInvoiceCn} sub="gönderildi" highlight />
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-soft bg-white px-3.5 py-2.5 shadow-sm">
        <div className="inline-flex gap-0.5 rounded-[10px] bg-slate-100 p-[3px]">
          <button
            type="button"
            onClick={() => setTab('siparis')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
              tab === 'siparis' ? 'bg-white text-primary shadow-sm' : 'text-text-muted hover:text-text-body',
            )}
          >
            <RotateCcw className="h-3 w-3" aria-hidden /> İade siparişleri
            <span
              className={cn(
                'ml-0.5 rounded-full px-1.5 py-px font-mono text-[10px] font-bold',
                tab === 'siparis' ? 'bg-primary-soft text-primary' : 'bg-[rgba(15,45,98,0.06)] text-text-muted',
              )}
            >
              {returnOrders.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('fatura')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
              tab === 'fatura' ? 'bg-white text-primary shadow-sm' : 'text-text-muted hover:text-text-body',
            )}
          >
            <Receipt className="h-3 w-3" aria-hidden /> İade faturaları
            <span
              className={cn(
                'ml-0.5 rounded-full px-1.5 py-px font-mono text-[10px] font-bold',
                tab === 'fatura' ? 'bg-primary-soft text-primary' : 'bg-[rgba(15,45,98,0.06)] text-text-muted',
              )}
            >
              {creditNotes.length}
            </span>
          </button>
        </div>

        <div className="relative min-w-[220px] max-w-[360px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Belge no, cari, referans ara…"
            className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {tab === 'siparis' ? (
            <>
              <FilterChip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>Tümü</FilterChip>
              <FilterChip active={statusFilter === 'DRAFT'} onClick={() => setStatusFilter('DRAFT')}>Taslak</FilterChip>
              <FilterChip active={statusFilter === 'ACTIVE'} onClick={() => setStatusFilter('ACTIVE')}>Aktif</FilterChip>
              <FilterChip active={statusFilter === 'DONE'} onClick={() => setStatusFilter('DONE')}>Tamamlandı</FilterChip>
              <FilterChip active={statusFilter === 'CANCELLED'} onClick={() => setStatusFilter('CANCELLED')}>İptal</FilterChip>
            </>
          ) : (
            <>
              <FilterChip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>Tümü</FilterChip>
              <FilterChip active={statusFilter === 'POSTED'} onClick={() => setStatusFilter('POSTED')}>Onaylı</FilterChip>
              <FilterChip active={statusFilter === 'DRAFT'} onClick={() => setStatusFilter('DRAFT')}>Taslak</FilterChip>
            </>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={() => void load()} className={SEC_BTN} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden /> Yenile
          </button>
          <Link href={tab === 'siparis' ? ORDER_RETURN_HREF : INVOICE_RETURN_HREF} className={PRIMARY_BTN}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> {tab === 'siparis' ? 'Yeni iade siparişi' : 'Yeni iade faturası'}
          </Link>
        </div>
      </div>

      {/* Table */}
      <div className="flex min-h-[320px] flex-col overflow-hidden rounded-xl border border-border-soft bg-white shadow-sm">
        {error ? (
          <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}{' '}
            <button type="button" onClick={() => void load()} className="font-semibold underline">
              Tekrar dene
            </button>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 px-4 py-16 text-sm text-text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
            </div>
          ) : tab === 'siparis' ? (
            <table className="w-full border-collapse text-[11.5px] tabular-nums">
              <thead>
                <tr>
                  <th className={THEAD}>Belge No</th>
                  <th className={THEAD}>Cari</th>
                  <th className={THEAD}>Tarih</th>
                  <th className={cn(THEAD, 'text-right')}>İade Tutarı</th>
                  <th className={THEAD}>PB</th>
                  <th className={THEAD}>Teslim</th>
                  <th className={cn(THEAD, 'text-right')}>İade Fat.</th>
                  <th className={THEAD}>Durum</th>
                  <th className={THEAD}>Kaynak</th>
                  <th className={THEAD} />
                </tr>
              </thead>
              <tbody>
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-text-muted">
                      Eşleşen iade siparişi yok.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((o) => {
                    const p = partnerMap.get(o.partner_id);
                    const meta = ORDER_STATUS_META[(o.status ?? '').toUpperCase()] ?? {
                      label: o.status ?? '—',
                      tone: 'default' as StatusTone,
                    };
                    const draft = (o.status ?? '').toUpperCase() === 'DRAFT';
                    return (
                      <tr key={o.id} className="row-hover">
                        <td className={TD}>
                          <span className="font-mono text-[11.5px] font-bold text-primary">{o.document_no ?? '—'}</span>
                        </td>
                        <td className={TD}>
                          <div className="flex flex-col leading-tight">
                            <span className="text-[11.5px] font-medium text-text-heading">
                              {p?.legal_name ?? o.partner_id}
                            </span>
                            <span className="font-mono text-[10px] text-text-muted">{p?.code ?? ''}</span>
                          </div>
                        </td>
                        <td className={TD}>
                          <span className="font-mono text-[11px] text-text-body">{fmtDate(o.order_date)}</span>
                        </td>
                        <td className={cn(TD, 'text-right')}>
                          <span className="font-mono text-xs font-semibold text-text-heading">
                            {money(o.grand_total_inc_vat)}
                          </span>
                        </td>
                        <td className={TD}>
                          <span className="font-mono text-[10.5px] text-text-muted">{o.currency_code}</span>
                        </td>
                        <td className={TD}>
                          <MiniMeter ratio={o.delivery_ratio ?? 0} />
                        </td>
                        <td className={cn(TD, 'text-right')}>
                          <span className="text-[11px] text-text-body">
                            {o.posted_invoice_count > 0 ? `${o.posted_invoice_count} adet` : <span className="text-text-muted">—</span>}
                          </span>
                        </td>
                        <td className={TD}>
                          <StatusPill label={meta.label} tone={meta.tone} />
                        </td>
                        <td className={TD}>
                          {o.source_invoice_id ? (
                            <Link
                              href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(o.source_invoice_id)}`}
                              className="font-mono text-[10.5px] text-primary hover:underline"
                            >
                              Kaynak fatura ↗
                            </Link>
                          ) : (
                            <span className="text-[10.5px] text-text-muted">—</span>
                          )}
                        </td>
                        <td className={cn(TD, 'text-right')}>
                          <Link
                            href={`/dashboard/sales/siparis?id=${encodeURIComponent(o.id)}${draft ? '' : '&mode=view'}`}
                            className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                            title="Belgeyi aç"
                          >
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse text-[11.5px] tabular-nums">
              <thead>
                <tr>
                  <th className={THEAD}>Belge No</th>
                  <th className={THEAD}>Kaynak Fatura</th>
                  <th className={THEAD}>Kaynak Sipariş</th>
                  <th className={THEAD}>Cari</th>
                  <th className={THEAD}>Tarih</th>
                  <th className={THEAD}>PB</th>
                  <th className={THEAD}>Neden</th>
                  <th className={THEAD}>Durum</th>
                  <th className={THEAD}>e-Fatura</th>
                  <th className={THEAD} />
                </tr>
              </thead>
              <tbody>
                {filteredCredits.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-text-muted">
                      Eşleşen iade faturası yok.
                    </td>
                  </tr>
                ) : (
                  filteredCredits.map((c) => {
                    const p = partnerMap.get(c.partner_id);
                    const meta = CREDIT_STATUS_META[(c.status ?? '').toUpperCase()] ?? {
                      label: c.status ?? '—',
                      tone: 'default' as StatusTone,
                    };
                    const sent = (c.e_invoice_status ?? '').toUpperCase() === 'SENT';
                    return (
                      <tr key={c.id} className="row-hover">
                        <td className={TD}>
                          <span className="font-mono text-[11.5px] font-bold text-primary">{c.document_no ?? '—'}</span>
                        </td>
                        <td className={TD}>
                          {c.source_invoice_document_no ? (
                            <span className="font-mono text-[10.5px] text-text-body">↩ {c.source_invoice_document_no}</span>
                          ) : c.source_invoice_id ? (
                            <Link
                              href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(c.source_invoice_id)}`}
                              className="font-mono text-[10.5px] text-primary hover:underline"
                            >
                              Kaynak ↗
                            </Link>
                          ) : (
                            <span className="text-[10.5px] text-text-muted">—</span>
                          )}
                        </td>
                        <td className={TD}>
                          {c.order_document_no ? (
                            <span className="font-mono text-[10.5px] text-text-muted">{c.order_document_no}</span>
                          ) : (
                            <span className="text-[10.5px] text-text-muted">doğrudan</span>
                          )}
                        </td>
                        <td className={TD}>
                          <div className="flex flex-col leading-tight">
                            <span className="text-[11.5px] font-medium text-text-heading">
                              {p?.legal_name ?? c.partner_id}
                            </span>
                            <span className="font-mono text-[10px] text-text-muted">{p?.code ?? ''}</span>
                          </div>
                        </td>
                        <td className={TD}>
                          <span className="font-mono text-[11px] text-text-body">{fmtDate(c.invoice_date)}</span>
                        </td>
                        <td className={TD}>
                          <span className="font-mono text-[10.5px] text-text-muted">{c.currency_code}</span>
                        </td>
                        <td className={TD}>
                          <span className="text-[11px] text-text-body">{c.return_reason || <span className="text-text-muted">—</span>}</span>
                        </td>
                        <td className={TD}>
                          <StatusPill label={meta.label} tone={meta.tone} />
                        </td>
                        <td className={TD}>
                          {sent ? (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-success">
                              Gönderildi
                            </span>
                          ) : (
                            <span className="text-[10.5px] text-text-muted">—</span>
                          )}
                        </td>
                        <td className={cn(TD, 'text-right')}>
                          <Link
                            href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(c.id)}&entry=credit`}
                            className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                            title="İade faturasını aç"
                          >
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border-soft bg-slate-50/60 px-4 py-2.5 text-[11.5px] text-text-muted">
          <span>
            {shownCount} kayıt gösteriliyor · toplam {totalCount}
          </span>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1">
              <Filter className="h-3 w-3" aria-hidden /> Detaylı filtre yakında
            </span>
            <span className="inline-flex items-center gap-1">
              <Download className="h-3 w-3" aria-hidden /> Dışa aktar yakında
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
