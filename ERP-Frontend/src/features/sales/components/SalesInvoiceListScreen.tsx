'use client';

/**
 * RUN ERP — Fatura Listesi (satış faturaları listesi ekranı)
 *
 * Teklif/Sipariş/Teslimat listesi ile aynı görünüm. Mockup fatura ekranının alanları
 * (tür, e-Fatura, bağlı sipariş, tutar) liste yapısında. Veri: listSalesInvoices + getPartners.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, FilePlus, FileSpreadsheet, Filter, Loader2, Plus, RefreshCw, RotateCcw, Search } from 'lucide-react';

import { getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import { listSalesInvoices, type SalesInvoiceListItem } from '@/features/sales/services/salesApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type ListTab = 'all' | 'posted' | 'draft' | 'credit';

const INVOICE_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Taslak', tone: 'default' },
  POSTING: { label: 'İşleniyor', tone: 'info' },
  POSTED: { label: 'Kayıtlı', tone: 'success' },
  CANCELLED: { label: 'İptal', tone: 'danger' },
};

const EINVOICE_META: Record<string, { label: string; tone: StatusTone }> = {
  SENT: { label: 'Gönderildi', tone: 'success' },
  PENDING: { label: 'Bekliyor', tone: 'warning' },
  ERROR: { label: 'Hata', tone: 'danger' },
  NOT_SENT: { label: 'Gönderilmedi', tone: 'default' },
};

function isCredit(r: SalesInvoiceListItem): boolean {
  // Backend "CREDIT_NOTE" döndürür; "CREDIT" varyantını da kapsa.
  return (r.invoice_kind ?? '').toUpperCase().startsWith('CREDIT');
}

/**
 * DURUM alanı için TEK durum rozeti:
 * - İade faturası (CREDIT_NOTE)
 * - Standart POSTED + tam iade → Tam iade
 * - Standart POSTED + kısmi iade → Kısmi iade
 * - Standart POSTED → Kayıtlı; DRAFT → Taslak; İptal → İptal
 */
function rowStatusMeta(r: SalesInvoiceListItem): { label: string; tone: StatusTone } {
  const st = (r.status ?? '').toUpperCase();
  if (isCredit(r)) return { label: 'İade faturası', tone: 'info' };
  if (st === 'POSTED') {
    const cov = (r.return_coverage ?? 'NONE').toUpperCase();
    if (cov === 'FULL') return { label: 'Tam iade', tone: 'danger' };
    if (cov === 'PARTIAL') return { label: 'Kısmi iade', tone: 'warning' };
    return { label: 'Kayıtlı', tone: 'success' };
  }
  return INVOICE_STATUS_META[st] ?? { label: r.status ?? '—', tone: 'default' };
}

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

export function SalesInvoiceListScreen() {
  const [rows, setRows] = useState<SalesInvoiceListItem[]>([]);
  const [partnerMap, setPartnerMap] = useState<Map<string, PartnerResponse>>(new Map());
  const [tab, setTab] = useState<ListTab>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listSalesInvoices(), getPartners()])
      .then(([list, partners]) => {
        if (cancelled) return;
        setRows(list);
        setPartnerMap(new Map(partners.map((p) => [p.id, p])));
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(getAxiosErrorMessage(e as never, 'Fatura listesi yüklenemedi.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const tabs = useMemo(
    () => [
      { key: 'all' as ListTab, label: 'Tümü', count: rows.length },
      { key: 'posted' as ListTab, label: 'Kayıtlı', count: rows.filter((r) => (r.status ?? '').toUpperCase() === 'POSTED').length },
      { key: 'draft' as ListTab, label: 'Taslak', count: rows.filter((r) => (r.status ?? '').toUpperCase() === 'DRAFT').length },
      { key: 'credit' as ListTab, label: 'İade faturaları', count: rows.filter(isCredit).length },
    ],
    [rows],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const st = (r.status ?? '').toUpperCase();
      if (tab === 'posted' && st !== 'POSTED') return false;
      if (tab === 'draft' && st !== 'DRAFT') return false;
      if (tab === 'credit' && !isCredit(r)) return false;
      if (!q) return true;
      const p = partnerMap.get(r.partner_id);
      return (
        (r.document_no ?? '').toLowerCase().includes(q) ||
        (r.order_document_no ?? '').toLowerCase().includes(q) ||
        (r.source_invoice_document_no ?? '').toLowerCase().includes(q) ||
        partnerLabel(p, r.partner_id).toLowerCase().includes(q) ||
        (p?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, tab, query, partnerMap]);

  const kpi = useMemo(() => {
    let totalValue = 0;
    for (const r of rows) totalValue += Number(r.grand_total_inc_vat ?? 0) || 0;
    return {
      totalValue,
      posted: rows.filter((r) => (r.status ?? '').toUpperCase() === 'POSTED').length,
      eInvoiceSent: rows.filter((r) => (r.e_invoice_status ?? '').toUpperCase() === 'SENT').length,
      credit: rows.filter(isCredit).length,
    };
  }, [rows]);

  /** Standart faturayı iade eden kredi notları (source_invoice_id → iade faturaları). */
  const creditsBySourceId = useMemo(() => {
    const m = new Map<string, SalesInvoiceListItem[]>();
    for (const r of rows) {
      if (!isCredit(r)) continue;
      const sid = r.source_invoice_id?.trim();
      if (!sid) continue;
      const arr = m.get(sid) ?? [];
      arr.push(r);
      m.set(sid, arr);
    }
    return m;
  }, [rows]);

  return (
    <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-10 sm:px-4 lg:px-6">
      {/* Hero */}
      <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
        <div className="relative z-10">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / FATURALAR
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Satış Faturası</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
            Tüm satış faturalarını tek listede izleyin; durum, tür ve e-Fatura durumuna göre süzün,
            satırdan faturayı açın.
          </p>
          <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
            <span className="ml-auto text-white/70">
              {rows.length} fatura kaydı · {money(kpi.totalValue)} toplam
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
        <KpiCard label="Toplam fatura" value={String(rows.length)} sub={`${money(kpi.totalValue)} toplam tutar`} />
        <KpiCard label="Kayıtlı" value={String(kpi.posted)} sub="POSTED faturalar" />
        <KpiCard
          label="e-Fatura gönderilen"
          value={String(kpi.eInvoiceSent)}
          sub="e-Fatura durumu gönderildi"
          chips={[{ label: `${kpi.eInvoiceSent} adet`, tone: 'success' }]}
        />
        <KpiCard label="İade faturaları" value={String(kpi.credit)} sub="CREDIT not faturaları" accent="danger" />
      </div>

      {/* Quick actions */}
      <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
        <div className="flex flex-col">
          <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
          <span className="text-[11.5px] text-text-muted">Fatura oluşturmak için kısayollar</span>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Link
            href="/dashboard/sales/fatura"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] transition hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> Yeni fatura
          </Link>
          <Link
            href="/dashboard/sales/fatura/serbest"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
          >
            <FilePlus className="h-3.5 w-3.5" aria-hidden /> Serbest fatura
          </Link>
          <Link
            href="/dashboard/sales/fatura?entry=credit"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> İade faturası
          </Link>
          <Link
            href="/dashboard/sales"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Satış kokpiti
          </Link>
        </div>
      </div>

      {/* Invoice list table */}
      <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
          <strong className="text-sm text-text-heading">Satış Faturası</strong>
          <span className="font-mono text-[11px] text-text-muted">satış faturaları</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Fatura no, sipariş, cari ara…"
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

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-slate-50/60">
                <th className={TH}>Fatura No</th>
                <th className={TH}>Sipariş</th>
                <th className={TH}>Cari</th>
                <th className={TH}>Tarih</th>
                <th className={cn(TH, 'text-right')}>Tutar</th>
                <th className={TH}>e-Fatura</th>
                <th className={TH}>İade Faturası</th>
                <th className={TH}>Durum</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-text-muted">
                    {rows.length === 0 ? 'Henüz fatura kaydı yok.' : 'Eşleşen fatura yok.'}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const p = partnerMap.get(r.partner_id);
                  const meta = rowStatusMeta(r);
                  const eInv = r.e_invoice_status ? EINVOICE_META[r.e_invoice_status.toUpperCase()] ?? { label: r.e_invoice_status, tone: 'default' as StatusTone } : null;
                  const linkedCredits = creditsBySourceId.get(r.id) ?? [];
                  return (
                    <tr key={r.id} className="row-hover border-t border-border-soft">
                      <td className={cn(TD, 'pl-[18px]')}>
                        <strong className="font-mono text-[12.5px] text-text-heading">{r.document_no || r.id.slice(0, 8)}</strong>
                      </td>
                      <td className={TD}>
                        <span className="font-mono text-[11.5px] text-text-body">{r.order_document_no || 'Serbest'}</span>
                      </td>
                      <td className={TD}>
                        <div className="text-[12.5px] font-medium text-text-heading">{partnerLabel(p, r.partner_id)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{p?.code ?? ''}</div>
                      </td>
                      <td className={TD}>
                        <div className="font-mono text-[12.5px] text-text-body">{fmtDate(r.invoice_date)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">vade {fmtDate(r.due_date)}</div>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <div className="font-mono text-[13px] font-semibold text-text-heading">{money(r.grand_total_inc_vat)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{r.currency_code}</div>
                      </td>
                      <td className={TD}>
                        {eInv ? <StatusPill label={eInv.label} tone={eInv.tone} /> : <span className="text-[11px] text-text-muted">—</span>}
                      </td>
                      <td className={TD}>
                        {linkedCredits.length > 0 ? (
                          <div className="flex flex-col gap-0.5" title="Bu faturayı iade eden fatura(lar)">
                            {linkedCredits.map((c) => (
                              <span key={c.id} className="font-mono text-[11.5px] font-semibold text-rose-700">
                                {c.document_no || c.id.slice(0, 8)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-text-muted">—</span>
                        )}
                      </td>
                      <td className={TD}>
                        <StatusPill label={meta.label} tone={meta.tone} />
                      </td>
                      <td className={cn(TD, 'pr-4 text-right')}>
                        <Link
                          href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(r.id)}&mode=view`}
                          className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                          title="Faturayı aç"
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

        <div className="flex items-center justify-between border-t border-border-soft px-[18px] py-3 text-[11.5px] text-text-muted">
          <span>
            {filtered.length} kayıt gösteriliyor · toplam {rows.length}
          </span>
          <Link
            href="/dashboard/sales/fatura"
            className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft"
          >
            <Plus className="h-3 w-3" aria-hidden /> Yeni fatura
          </Link>
        </div>
      </div>
    </div>
  );
}
