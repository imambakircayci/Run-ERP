'use client';

/**
 * RUN ERP — Sipariş Listesi (satış sipariş listesi ekranı)
 *
 * Teklif listesi (SalesQuoteListScreen) ile aynı görünüm: page-banner hero + 4'lü
 * KPI grid + hızlı eylemler + tablo kartı. Veri: listSalesOrdersFlowSummary
 * (mockup'taki kokpit sipariş akış tablosu baz alındı) + getPartners.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  FileSpreadsheet,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';

import { getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import {
  listSalesOrdersFlowSummary,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type DotKind = 'idle' | 'current' | 'done' | 'bad';
type ListTab = 'all' | 'open' | 'delivery' | 'invoice' | 'draft';

const ORDER_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Taslak', tone: 'default' },
  ACTIVE: { label: 'Aktif', tone: 'info' },
  CONFIRMED: { label: 'Onaylı', tone: 'info' },
  ON_HOLD: { label: 'Beklemede', tone: 'warning' },
  PARTIALLY_DELIVERED: { label: 'Kısmen teslim', tone: 'info' },
  DELIVERED: { label: 'Teslim', tone: 'success' },
  PARTIALLY_INVOICED: { label: 'Kısmen faturalı', tone: 'info' },
  INVOICED: { label: 'Faturalı', tone: 'success' },
  CANCELLED: { label: 'İptal', tone: 'danger' },
  DONE: { label: 'Tamamlandı', tone: 'success' },
};

function money(value: string | number | null | undefined): string {
  if (value == null || value === '') return '₺ —';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '₺ —';
  return `₺ ${formatTrAmount(n.toFixed(2))}`;
}

function fmtDate(value?: string | null): string {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function partnerLabel(p: PartnerResponse | undefined, partnerId: string): string {
  if (!p) return partnerId ? 'Bilinmeyen cari' : '—';
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (person) return person;
  return p.code;
}

/**
 * Sipariş `notes` alanı kaydederken kullanıcı açıklaması + "Teslimat adresi:" / "Başlık:" /
 * "Özel durum:" blokları birleştirilerek saklanıyor. Listede yalnız kullanıcı açıklamasını
 * (ilk blok markörüne kadarki kısım) göster.
 */
function orderDescriptionFromNotes(notes?: string | null): string {
  const raw = (notes ?? '').trim();
  if (!raw) return '';
  const m = raw.search(/(?:^|\n)(?:Teslimat adresi:|Başlık:|Özel durum:|Özel durum notu:)/);
  return (m >= 0 ? raw.slice(0, m) : raw).trim();
}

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

const TH = 'px-3.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.08em] text-text-muted border-b border-border-soft whitespace-nowrap';
const TD = 'px-3.5 py-3 align-top';

export function SalesOrderListScreen() {
  const [rows, setRows] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [partnerMap, setPartnerMap] = useState<Map<string, PartnerResponse>>(new Map());
  const [tab, setTab] = useState<ListTab>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listSalesOrdersFlowSummary(), getPartners()])
      .then(([flow, partners]) => {
        if (cancelled) return;
        setRows(flow);
        setPartnerMap(new Map(partners.map((p) => [p.id, p])));
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(getAxiosErrorMessage(e as never, 'Sipariş listesi yüklenemedi.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const isOpen = (r: SalesOrderFlowSummaryItem) => (r.status ?? '').toUpperCase() === 'ACTIVE' && r.fatura_step !== 'done';
  const needsDelivery = (r: SalesOrderFlowSummaryItem) => r.teslimat_step === 'pending' || r.teslimat_step === 'partial';
  const needsInvoice = (r: SalesOrderFlowSummaryItem) => r.fatura_step === 'pending' || r.fatura_step === 'partial';

  const tabs = useMemo(
    () => [
      { key: 'all' as ListTab, label: 'Tümü', count: rows.length },
      { key: 'open' as ListTab, label: 'Açık siparişler', count: rows.filter(isOpen).length },
      { key: 'delivery' as ListTab, label: 'Teslimat bekleyen', count: rows.filter(needsDelivery).length },
      { key: 'invoice' as ListTab, label: 'Fatura bekleyen', count: rows.filter(needsInvoice).length },
      { key: 'draft' as ListTab, label: 'Taslak', count: rows.filter((r) => r.siparis_step === 'draft').length },
    ],
    [rows],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (tab === 'open' && !isOpen(r)) return false;
      if (tab === 'delivery' && !needsDelivery(r)) return false;
      if (tab === 'invoice' && !needsInvoice(r)) return false;
      if (tab === 'draft' && r.siparis_step !== 'draft') return false;
      if (!q) return true;
      const p = partnerMap.get(r.partner_id);
      return (
        (r.document_no ?? '').toLowerCase().includes(q) ||
        (r.reference_no ?? '').toLowerCase().includes(q) ||
        (r.quote_reference ?? '').toLowerCase().includes(q) ||
        orderDescriptionFromNotes(r.notes).toLowerCase().includes(q) ||
        partnerLabel(p, r.partner_id).toLowerCase().includes(q) ||
        (p?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, tab, query, partnerMap]);

  const kpi = useMemo(() => {
    let totalValue = 0;
    let openValue = 0;
    const byStatus: Record<string, number> = {};
    for (const r of rows) {
      totalValue += Number(r.grand_total_inc_vat ?? 0) || 0;
      const s = (r.status ?? '').toUpperCase();
      byStatus[s] = (byStatus[s] ?? 0) + 1;
      if (isOpen(r)) openValue += Number(r.grand_total_inc_vat ?? 0) || 0;
    }
    return {
      totalValue,
      openValue,
      openCount: rows.filter(isOpen).length,
      deliveryCount: rows.filter(needsDelivery).length,
      invoiceCount: rows.filter(needsInvoice).length,
      draft: byStatus.DRAFT ?? 0,
      active: byStatus.ACTIVE ?? 0,
    };
  }, [rows]);

  return (
    <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-10 sm:px-4 lg:px-6">
      {/* Hero */}
      <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
        <div className="relative z-10">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / SİPARİŞLER
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Satış Siparişi</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
            Tüm satış siparişlerini tek listede izleyin; akış durumu, teslimat ve faturaya göre süzün,
            satırdan siparişi açın.
          </p>
          <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
            <span className="ml-auto text-white/70">
              {rows.length} sipariş kaydı · {money(kpi.totalValue)} toplam
            </span>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}{' '}
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="font-semibold underline">
            Tekrar dene
          </button>
        </div>
      ) : null}

      {/* KPI grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Toplam sipariş"
          value={String(rows.length)}
          sub={`${money(kpi.totalValue)} toplam tutar`}
          chips={[
            { label: `${kpi.draft} Taslak`, tone: 'default' },
            { label: `${kpi.active} Aktif`, tone: 'info' },
          ]}
        />
        <KpiCard
          label="Açık siparişler"
          value={String(kpi.openCount)}
          sub={`${money(kpi.openValue)} açık tutar`}
        />
        <KpiCard
          label="Teslimat bekleyen"
          value={String(kpi.deliveryCount)}
          sub="kısmen / hiç teslim edilmemiş"
          chips={[{ label: `${kpi.deliveryCount} sipariş`, tone: kpi.deliveryCount > 0 ? 'warning' : 'default' }]}
        />
        <KpiCard
          label="Fatura bekleyen"
          value={String(kpi.invoiceCount)}
          sub="kısmen / hiç faturalanmamış"
          accent="danger"
        />
      </div>

      {/* Quick actions */}
      <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
        <div className="flex flex-col">
          <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
          <span className="text-[11.5px] text-text-muted">Sipariş ve sonraki belgeler için kısayollar</span>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Link
            href="/dashboard/sales/siparis"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] transition hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> Yeni sipariş
          </Link>
          <Link
            href="/dashboard/sales/iade"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> İade siparişi
          </Link>
          <Link
            href="/dashboard/sales"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Satış kokpiti
          </Link>
        </div>
      </div>

      {/* Order list table */}
      <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
          <strong className="text-sm text-text-heading">Satış Siparişi</strong>
          <span className="font-mono text-[11px] text-text-muted">flow-summary</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Belge no, cari, açıklama ara…"
                className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
              />
            </div>
            <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50">
              <Filter className="h-3.5 w-3.5" aria-hidden /> Süz
            </button>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50"
            >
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
                <th className={TH}>Açıklama</th>
                <th className={TH}>Akış Durumu</th>
                <th className={TH}>İrsaliye</th>
                <th className={TH}>Fatura</th>
                <th className={cn(TH, 'text-right')}>Tutar</th>
                <th className={TH}>Durum</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-16 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-text-muted">
                    {rows.length === 0 ? 'Henüz sipariş kaydı yok.' : 'Eşleşen sipariş yok.'}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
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
                  const desc = orderDescriptionFromNotes(r.notes);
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
                        <div className="text-[12.5px] font-medium text-text-heading">{partnerLabel(p, r.partner_id)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{[p?.code, p?.addresses?.[0]?.city].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className={TD}>
                        {desc ? (
                          <span
                            className="block max-w-[240px] truncate text-[11.5px] text-text-body"
                            title={desc}
                          >
                            {desc}
                          </span>
                        ) : (
                          <span className="text-[11px] text-text-muted">—</span>
                        )}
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
                          title="Siparişi aç"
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
            {filtered.length} kayıt gösteriliyor · toplam {rows.length}
          </span>
          <Link
            href="/dashboard/sales/siparis"
            className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft"
          >
            <Plus className="h-3 w-3" aria-hidden /> Yeni sipariş
          </Link>
        </div>
      </div>
    </div>
  );
}
