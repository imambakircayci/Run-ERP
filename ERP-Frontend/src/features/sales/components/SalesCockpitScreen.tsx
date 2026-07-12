'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ChevronRight,
  FileSpreadsheet,
  Filter,
  Loader2,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Truck,
  type LucideIcon,
} from 'lucide-react';

import { getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import {
  getSalesHubKpiSummary,
  listSalesOrdersFlowSummary,
  type SalesHubKpiSummary,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import { getPeriodDateRange, type SalesHubPeriod } from '@/features/sales/utils/salesHubMetrics';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type FlowTab = 'all' | 'open' | 'delivery' | 'invoice' | 'draft';
type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type DotKind = 'idle' | 'current' | 'done' | 'bad';

const PERIODS: { key: SalesHubPeriod; label: string }[] = [
  { key: 'today', label: 'Bugün' },
  { key: 'week', label: 'Bu hafta' },
  { key: 'month', label: 'Bu ay' },
  { key: 'quarter', label: 'Bu çeyrek' },
  { key: 'year', label: 'Bu yıl' },
];

const ORDER_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Taslak', tone: 'default' },
  ACTIVE: { label: 'Aktif', tone: 'info' },
  ON_HOLD: { label: 'Beklemede', tone: 'warning' },
  CANCELLED: { label: 'İptal', tone: 'danger' },
  DONE: { label: 'Tamamlandı', tone: 'success' },
};

function money(value: string | number | null | undefined): string {
  if (value == null || value === '') return '₺ —';
  return `₺ ${formatTrAmount(String(value))}`;
}

function fmtDate(value?: string | null): string {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtRangeDate(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
}

/* 5 noktalı süreç akışı — Teklif · Sipariş · Teslim · Fatura · e-Fatura */
const DOT_CLASS: Record<DotKind, string> = {
  idle: 'bg-[var(--border)]',
  current: 'bg-primary ring-[3px] ring-primary/20',
  done: 'bg-success',
  bad: 'bg-error',
};
function FlowDots({ states }: { states: DotKind[] }) {
  return (
    <span className="inline-flex items-center gap-1.5" aria-label="Süreç akışı">
      {states.map((k, i) => (
        <span key={i} className={cn('h-[7px] w-[7px] shrink-0 rounded-full', DOT_CLASS[k])} />
      ))}
    </span>
  );
}

function FlowMeter({ ratio }: { ratio: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-1 w-[50px] overflow-hidden rounded-full bg-slate-200">
        <span
          className="block h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: pct >= 100 ? 'var(--success)' : 'linear-gradient(90deg,var(--primary-glow),var(--primary))',
          }}
        />
      </span>
      <span className="font-mono text-[10.5px] text-text-muted">%{pct}</span>
    </span>
  );
}

const KPI_CHIP_TONE: Record<StatusTone, string> = {
  default: 'bg-slate-100 text-text-body',
  info: 'bg-primary-soft text-primary',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  danger: 'bg-rose-50 text-rose-700',
};

function KpiCard({
  label,
  value,
  sub,
  chips,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  chips?: { label: string; tone: StatusTone }[];
  accent?: 'danger';
}) {
  return (
    <div className="relative overflow-hidden rounded-[14px] border border-border bg-white px-[18px] pb-4 pt-[18px] shadow-sm">
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{
          background:
            accent === 'danger'
              ? 'linear-gradient(180deg,#fca5a5,var(--error))'
              : 'linear-gradient(180deg,var(--primary-glow),var(--primary))',
        }}
      />
      <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em] text-text-muted">{label}</div>
      <div className={cn('font-mono text-[22px] font-semibold tracking-[-0.01em]', accent === 'danger' ? 'text-error' : 'text-text-heading')}>
        {value}
      </div>
      {sub ? <div className="mt-1 text-[11.5px] text-text-muted">{sub}</div> : null}
      {chips && chips.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {chips.map((c, i) => (
            <span key={i} className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', KPI_CHIP_TONE[c.tone])}>
              {c.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function QuickAction({
  icon: Icon,
  label,
  href,
  primary,
}: {
  icon: LucideIcon;
  label: string;
  href: string;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-xs font-medium transition',
        primary
          ? 'bg-gradient-to-r from-primary to-primary-hover text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] hover:brightness-105'
          : 'border border-border bg-white text-text-heading hover:bg-slate-50',
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </Link>
  );
}

const TH = 'px-3.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.08em] text-text-muted border-b border-border-soft whitespace-nowrap';
const TD = 'px-3.5 py-3 align-top';

export function SalesCockpitScreen() {
  const [period, setPeriod] = useState<SalesHubPeriod>('month');
  const [tab, setTab] = useState<FlowTab>('all');
  const [query, setQuery] = useState('');

  const [kpi, setKpi] = useState<SalesHubKpiSummary | null>(null);
  const [flow, setFlow] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [partnerMap, setPartnerMap] = useState<Map<string, PartnerResponse>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => getPeriodDateRange(period), [period]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [kpiData, flowData, partners] = await Promise.all([
        getSalesHubKpiSummary({ date_from: range.from, date_to: range.to }),
        listSalesOrdersFlowSummary(),
        getPartners(),
      ]);
      setKpi(kpiData);
      setFlow(flowData);
      const map = new Map<string, PartnerResponse>();
      for (const p of partners) map.set(p.id, p);
      setPartnerMap(map);
    } catch (e) {
      setError(getAxiosErrorMessage(e as never, 'Satış kokpiti yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const tabs = useMemo(() => {
    const open = flow.filter((r) => (r.status ?? '').toUpperCase() === 'ACTIVE' && r.fatura_step !== 'done').length;
    const delivery = flow.filter((r) => r.teslimat_step === 'pending' || r.teslimat_step === 'partial').length;
    const invoice = flow.filter((r) => r.fatura_step === 'pending' || r.fatura_step === 'partial').length;
    const draft = flow.filter((r) => r.siparis_step === 'draft').length;
    return [
      { key: 'all' as FlowTab, label: 'Tümü', count: flow.length },
      { key: 'open' as FlowTab, label: 'Açık siparişler', count: open },
      { key: 'delivery' as FlowTab, label: 'Teslimat bekleyen', count: delivery },
      { key: 'invoice' as FlowTab, label: 'Fatura bekleyen', count: invoice },
      { key: 'draft' as FlowTab, label: 'Taslak', count: draft },
    ];
  }, [flow]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return flow.filter((r) => {
      if (tab === 'open' && !((r.status ?? '').toUpperCase() === 'ACTIVE' && r.fatura_step !== 'done')) return false;
      if (tab === 'delivery' && !(r.teslimat_step === 'pending' || r.teslimat_step === 'partial')) return false;
      if (tab === 'invoice' && !(r.fatura_step === 'pending' || r.fatura_step === 'partial')) return false;
      if (tab === 'draft' && r.siparis_step !== 'draft') return false;
      if (!q) return true;
      const p = partnerMap.get(r.partner_id);
      return (
        (r.document_no ?? '').toLowerCase().includes(q) ||
        (r.reference_no ?? '').toLowerCase().includes(q) ||
        (r.quote_reference ?? '').toLowerCase().includes(q) ||
        (p?.legal_name ?? '').toLowerCase().includes(q) ||
        (p?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [flow, tab, query, partnerMap]);

  const byStatus = kpi?.open_orders.by_status ?? {};

  return (
    <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-10 sm:px-4 lg:px-6">
      {/* Hero */}
      <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
        <div className="relative z-10">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / KOKPIT
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Satış kokpiti</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
            Teklif → Sipariş → Teslimat → Fatura → İade. Tüm akış tek ekranda; satır üzerinden ilgili belgeye atlayabilirsin.
          </p>
          <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                className={cn(
                  'rounded-full border px-3 py-[5px] transition',
                  period === p.key
                    ? 'border-white/24 bg-white/[0.18] font-semibold text-white'
                    : 'border-transparent text-white/70 hover:bg-white/10',
                )}
              >
                {p.label}
              </button>
            ))}
            <span className="ml-auto text-white/70">
              {fmtRangeDate(range.from)} — {fmtRangeDate(range.to)} · {flow.length} sipariş kaydı
            </span>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}{' '}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            Tekrar dene
          </button>
        </div>
      ) : null}

      {/* KPI grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Açık siparişler"
          value={loading ? '…' : String(kpi?.open_orders.count ?? 0)}
          sub={`${money(kpi?.open_orders.open_volume_try)} açık hacim`}
          chips={[
            { label: `${byStatus.DRAFT ?? 0} Taslak`, tone: 'default' },
            { label: `${byStatus.ACTIVE ?? 0} Aktif`, tone: 'info' },
            { label: `${byStatus.ON_HOLD ?? 0} Beklemede`, tone: 'warning' },
          ]}
        />
        <KpiCard
          label="Faturalanan (dönem)"
          value={loading ? '…' : money(kpi?.invoices.posted_total_try)}
          sub={`${kpi?.invoices.posted_in_period_count ?? 0} fatura · ${kpi?.invoices.e_invoice_count ?? 0} e-Fatura`}
        />
        <KpiCard
          label="Vadesi geçmiş"
          value={loading ? '…' : money(kpi?.invoices.overdue_amount_try)}
          sub={`${kpi?.invoices.overdue_days_threshold ?? 0} gün üzeri açık`}
          accent="danger"
        />
        <KpiCard
          label="İadeler"
          value={loading ? '…' : String((kpi?.returns.return_order_count ?? 0) + (kpi?.returns.credit_note_count ?? 0))}
          sub={`${money(kpi?.returns.return_amount_try)} iade tutarı`}
          chips={[
            { label: `${kpi?.returns.return_order_count ?? 0} sipariş`, tone: 'warning' },
            { label: `${kpi?.returns.credit_note_count ?? 0} fatura`, tone: 'warning' },
          ]}
        />
      </div>

      {/* Quick actions */}
      <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
        <div className="flex flex-col">
          <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
          <span className="text-[11.5px] text-text-muted">Yeni belge yaratmak için kısayollar</span>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <QuickAction icon={FileSpreadsheet} label="+ Teklif" href="/dashboard/sales/teklif" />
          <QuickAction icon={ShoppingCart} label="+ Sipariş" href="/dashboard/sales/siparis" primary />
          <QuickAction icon={Truck} label="+ Teslimat" href="/dashboard/sales/teslimat" />
          <QuickAction icon={Receipt} label="+ Fatura" href="/dashboard/sales/fatura" />
          <QuickAction icon={RotateCcw} label="+ İade" href="/dashboard/sales/iade" />
        </div>
      </div>

      {/* Flow summary table */}
      <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
          <strong className="text-sm text-text-heading">Belge akış listesi</strong>
          <span className="font-mono text-[11px] text-text-muted">flow-summary</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Belge no, cari, referans ara…"
                className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
              />
            </div>
            <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50">
              <Filter className="h-3.5 w-3.5" aria-hidden /> Süz
            </button>
            <button type="button" onClick={() => void load()} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50">
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden /> Yenile
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-border-soft px-[18px]">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'relative inline-flex items-center gap-1.5 px-3.5 py-3 text-[12.5px] font-medium transition',
                tab === t.key ? 'text-primary' : 'text-text-muted hover:text-text-body',
              )}
            >
              {t.label}
              <span
                className={cn(
                  'rounded-full px-[7px] py-px font-mono text-[10px] font-semibold',
                  tab === t.key ? 'bg-primary-soft text-primary' : 'bg-slate-100 text-text-muted',
                )}
              >
                {t.count}
              </span>
              {tab === t.key ? (
                <span
                  aria-hidden
                  className="absolute inset-x-3.5 -bottom-px h-0.5 rounded-t"
                  style={{ background: 'linear-gradient(90deg,var(--primary),var(--primary-glow))' }}
                />
              ) : null}
            </button>
          ))}
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-slate-50/60">
                <th className={TH}>Belge No</th>
                <th className={TH}>Tarih</th>
                <th className={TH}>Cari</th>
                <th className={TH}>Referans</th>
                <th className={TH}>Akış Durumu</th>
                <th className={TH}>İrsaliye</th>
                <th className={TH}>Fatura</th>
                <th className={cn(TH, 'text-right')}>Tutar</th>
                <th className={TH}>Durum</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-16 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-text-muted">Eşleşen kayıt yok.</td>
                </tr>
              ) : (
                rows.map((r) => {
                  const p = partnerMap.get(r.partner_id);
                  const meta = ORDER_STATUS_META[(r.status ?? '').toUpperCase()] ?? { label: r.status ?? '—', tone: 'default' as StatusTone };
                  const states: DotKind[] = [
                    r.teklif_step === 'linked' ? 'done' : 'idle',
                    r.siparis_step === 'draft' ? 'current' : r.siparis_step === 'active' ? 'done' : r.siparis_step === 'cancelled' ? 'bad' : 'idle',
                    r.teslimat_step === 'done' ? 'done' : r.teslimat_step === 'partial' ? 'current' : 'idle',
                    r.fatura_step === 'done' ? 'done' : r.fatura_step === 'partial' ? 'current' : 'idle',
                    r.efatura_step === 'done' ? 'done' : r.efatura_step === 'partial' ? 'current' : 'idle',
                  ];
                  const draft = r.siparis_step === 'draft';
                  return (
                    <tr key={r.id} className="row-hover border-t border-border-soft">
                      <td className={cn(TD, 'pl-[18px]')}>
                        <div className="flex flex-col gap-0.5">
                          <strong className="font-mono text-[12.5px] text-text-heading">{r.document_no ?? '—'}</strong>
                          {r.quote_reference ? (
                            <span className="font-mono text-[10.5px] text-text-muted">↩ {r.quote_reference}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="font-mono text-[12.5px] text-text-body">{fmtDate(r.order_date)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">vade {fmtDate(r.due_date)}</div>
                      </td>
                      <td className={TD}>
                        <div className="text-[12.5px] font-medium text-text-heading">{p?.legal_name ?? r.partner_id}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{[p?.code, p?.addresses?.[0]?.city].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className={TD}>
                        <span className="font-mono text-[11px] text-text-muted">{r.reference_no || '—'}</span>
                      </td>
                      <td className={TD}>
                        <div className="flex items-center gap-2.5">
                          <FlowDots states={states} />
                          <FlowMeter ratio={Math.max(r.delivery_ratio ?? 0, r.invoice_ratio ?? 0)} />
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-text-muted">Teklif · Sipariş · Teslim · Fatura · e-Fatura</div>
                      </td>
                      <td className={TD}>
                        {r.delivery_note_policy === 'NOT_USED' ? (
                          <span className="text-[11px] text-text-muted">İrsaliye dışı</span>
                        ) : (
                          <span className="font-mono text-[11.5px] text-text-body">{r.posted_delivery_count} adet</span>
                        )}
                      </td>
                      <td className={TD}>
                        <span className="font-mono text-[11.5px] text-text-body">{r.posted_invoice_count} adet</span>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <div className="font-mono text-[13px] font-semibold text-text-heading">{money(r.grand_total_inc_vat)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{r.currency_code}</div>
                      </td>
                      <td className={TD}>
                        <StatusPill label={meta.label} tone={meta.tone} />
                      </td>
                      <td className={cn(TD, 'pr-4 text-right')}>
                        <Link
                          href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}${draft ? '' : '&mode=view'}`}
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
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border-soft px-[18px] py-3 text-[11.5px] text-text-muted">
          <span>
            {rows.length} kayıt gösteriliyor · toplam {flow.length}
          </span>
          <div className="flex items-center gap-1.5">
            <Link
              href="/dashboard/sales/teklif-listesi"
              className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft"
            >
              Tüm belgeler <ChevronRight className="h-3 w-3" aria-hidden />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
