'use client';

/**
 * RUN ERP — Teklif Listesi (Satış teklif listesi ekranı)
 *
 * Mockup `sales/screen-list.jsx` tasarım dilinde, Satış Kokpiti (`SalesCockpitScreen`)
 * idiomuyla birebir: page-banner hero + 4'lü KPI grid + hızlı eylemler + tablo kartı
 * (toolbar · sekme · tablo · footer). Yerel teklif index'inden (`loadQuoteIndex`) beslenir.
 *
 * Not: Bu ekran mevcut `TeklifSiparisHubScreen` (5-sekmeli eski hub) yerine
 * `/dashboard/sales/teklif-listesi` rotasında render edilir; eski hub bileşeni
 * şimdilik korunur (kullanıcı kararıyla sonra kaldırılacak).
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
  Search,
} from 'lucide-react';

import { getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import {
  loadQuoteIndex,
  QUOTE_STATUS_LABELS,
  type QuoteStatus,
  type SavedQuoteRecord,
} from '@/features/sales/utils/quoteStorage';
import {
  computeQuoteSnapshotTotals,
  countQuoteLinesWithMaterial,
} from '@/features/sales/utils/quoteSnapshotTotals';
import { getQuoteFlowDotStates, quoteValidityUi, type QuoteFlowDotKind } from '@/features/sales/utils/quoteHubFlow';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type ListTab = 'all' | 'open' | 'won' | 'lost' | 'expired';

const OPEN_STATUSES: QuoteStatus[] = ['DRAFT', 'SENT', 'FOLLOW_UP'];

function quoteStatusTone(status: QuoteStatus): StatusTone {
  switch (status) {
    case 'WON':
    case 'CONVERTED':
      return 'success';
    case 'LOST':
      return 'danger';
    case 'EXPIRED':
      return 'warning';
    case 'SENT':
    case 'FOLLOW_UP':
      return 'info';
    default:
      return 'default';
  }
}

function money(value: number | string | null | undefined): string {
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

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function partnerLabel(p: PartnerResponse | undefined, partnerId: string): string {
  if (!p) return partnerId ? 'Bilinmeyen cari' : '—';
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (person) return person;
  return p.code;
}

/* 4 noktalı teklif akışı — Taslak · Gönderildi · Takipte · Sonuç */
const DOT_CLASS: Record<QuoteFlowDotKind, string> = {
  idle: 'bg-[var(--border)]',
  current: 'bg-primary ring-[3px] ring-primary/20',
  done: 'bg-success',
  bad: 'bg-error',
};
function FlowDots({ states }: { states: QuoteFlowDotKind[] }) {
  return (
    <span className="inline-flex items-center gap-1.5" aria-label="Teklif akışı">
      {states.map((k, i) => (
        <span key={i} className={cn('h-[7px] w-[7px] shrink-0 rounded-full', DOT_CLASS[k])} />
      ))}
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

type QuoteRow = {
  rec: SavedQuoteRecord;
  partner?: PartnerResponse;
  partnerName: string;
  partnerSub: string;
  docNo: string;
  grandIncVat: number;
  lineCount: number;
  status: QuoteStatus;
  statusLabel: string;
  tone: StatusTone;
  dots: QuoteFlowDotKind[];
  validity: ReturnType<typeof quoteValidityUi>;
  isExpired: boolean;
};

export function SalesQuoteListScreen() {
  const [rawRows, setRawRows] = useState<SavedQuoteRecord[]>([]);
  const [partnerMap, setPartnerMap] = useState<Map<string, PartnerResponse>>(new Map());
  const [tab, setTab] = useState<ListTab>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    try {
      setRawRows(loadQuoteIndex());
    } catch {
      setRawRows([]);
    }
  };

  useEffect(() => {
    let cancelled = false;
    // setState yalnızca async callback'ler içinde (effect gövdesinde senkron değil).
    getPartners()
      .then((partners) => {
        if (cancelled) return;
        setPartnerMap(new Map(partners.map((p) => [p.id, p])));
      })
      .catch((e) => {
        if (cancelled) return;
        setError(getAxiosErrorMessage(e as never, 'Cari listesi yüklenemedi.'));
      })
      .finally(() => {
        if (cancelled) return;
        try {
          setRawRows(loadQuoteIndex());
        } catch {
          setRawRows([]);
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const today = todayIso();

  const allRows = useMemo<QuoteRow[]>(() => {
    return rawRows.map((rec) => {
      const partner = rec.snapshot.partner_id ? partnerMap.get(rec.snapshot.partner_id) : undefined;
      const totals = computeQuoteSnapshotTotals(rec.snapshot);
      const validity = quoteValidityUi(rec.snapshot.quote_valid_until ?? '', today);
      const status = rec.status;
      return {
        rec,
        partner,
        partnerName: partnerLabel(partner, rec.snapshot.partner_id ?? ''),
        partnerSub: [partner?.code, partner?.addresses?.[0]?.city].filter(Boolean).join(' · '),
        docNo: rec.quote_no?.trim() || rec.snapshot.document_no?.trim() || '—',
        grandIncVat: totals.grandIncVat,
        lineCount: countQuoteLinesWithMaterial(rec.snapshot),
        status,
        statusLabel: QUOTE_STATUS_LABELS[status] ?? status,
        tone: quoteStatusTone(status),
        dots: getQuoteFlowDotStates(status, false),
        validity,
        isExpired: status === 'EXPIRED' || validity.kind === 'expired',
      };
    });
  }, [rawRows, partnerMap, today]);

  const tabs = useMemo(() => {
    const open = allRows.filter((r) => OPEN_STATUSES.includes(r.status)).length;
    const won = allRows.filter((r) => r.status === 'WON' || r.status === 'CONVERTED').length;
    const lost = allRows.filter((r) => r.status === 'LOST').length;
    const expired = allRows.filter((r) => r.isExpired).length;
    return [
      { key: 'all' as ListTab, label: 'Tümü', count: allRows.length },
      { key: 'open' as ListTab, label: 'Açık', count: open },
      { key: 'won' as ListTab, label: 'Kazanıldı', count: won },
      { key: 'lost' as ListTab, label: 'Kaybedildi', count: lost },
      { key: 'expired' as ListTab, label: 'Süresi dolan', count: expired },
    ];
  }, [allRows]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (tab === 'open' && !OPEN_STATUSES.includes(r.status)) return false;
      if (tab === 'won' && !(r.status === 'WON' || r.status === 'CONVERTED')) return false;
      if (tab === 'lost' && r.status !== 'LOST') return false;
      if (tab === 'expired' && !r.isExpired) return false;
      if (!q) return true;
      return (
        r.rec.name.toLowerCase().includes(q) ||
        r.docNo.toLowerCase().includes(q) ||
        (r.rec.snapshot.reference_no ?? '').toLowerCase().includes(q) ||
        r.partnerName.toLowerCase().includes(q) ||
        (r.partner?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [allRows, tab, query]);

  const kpi = useMemo(() => {
    const counts: Record<QuoteStatus, number> = {
      DRAFT: 0,
      SENT: 0,
      FOLLOW_UP: 0,
      WON: 0,
      LOST: 0,
      EXPIRED: 0,
      CONVERTED: 0,
    };
    let totalValue = 0;
    let openValue = 0;
    let wonValue = 0;
    let soon = 0;
    for (const r of allRows) {
      counts[r.status] = (counts[r.status] ?? 0) + 1;
      totalValue += r.grandIncVat;
      if (OPEN_STATUSES.includes(r.status)) openValue += r.grandIncVat;
      if (r.status === 'WON' || r.status === 'CONVERTED') wonValue += r.grandIncVat;
      if (r.validity.kind === 'warn') soon += 1;
    }
    const openCount = counts.DRAFT + counts.SENT + counts.FOLLOW_UP;
    const wonCount = counts.WON + counts.CONVERTED;
    const expiredCount = allRows.filter((r) => r.isExpired).length;
    return { counts, totalValue, openValue, wonValue, soon, openCount, wonCount, expiredCount };
  }, [allRows]);

  return (
    <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-10 sm:px-4 lg:px-6">
      {/* Hero */}
      <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
        <div className="relative z-10">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / TEKLİFLER
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Satış teklifleri</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
            Tüm satış tekliflerini tek listede izleyin; durum, geçerlilik ve tutara göre süzün, satırdan teklifi açın
            veya siparişe dönüştürün.
          </p>
          <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
            <span className="ml-auto text-white/70">
              {allRows.length} teklif kaydı · {money(kpi.totalValue)} toplam
            </span>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}

      {/* KPI grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Toplam teklif"
          value={String(allRows.length)}
          sub={`${money(kpi.totalValue)} toplam tutar`}
          chips={[
            { label: `${kpi.counts.DRAFT} Taslak`, tone: 'default' },
            { label: `${kpi.counts.SENT} Gönderildi`, tone: 'info' },
            { label: `${kpi.counts.FOLLOW_UP} Takipte`, tone: 'info' },
          ]}
        />
        <KpiCard
          label="Açık teklifler"
          value={String(kpi.openCount)}
          sub={`${money(kpi.openValue)} açık tutar`}
          chips={[{ label: `${kpi.soon} yakında dolacak`, tone: kpi.soon > 0 ? 'warning' : 'default' }]}
        />
        <KpiCard
          label="Kazanılan / dönüşen"
          value={String(kpi.wonCount)}
          sub={`${money(kpi.wonValue)} kazanılan tutar`}
          chips={[
            { label: `${kpi.counts.WON} Kazanıldı`, tone: 'success' },
            { label: `${kpi.counts.CONVERTED} Siparişe döndü`, tone: 'success' },
          ]}
        />
        <KpiCard
          label="Süresi geçen"
          value={String(kpi.expiredCount)}
          sub={`${kpi.counts.LOST} kaybedilen teklif`}
          accent="danger"
        />
      </div>

      {/* Quick actions */}
      <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
        <div className="flex flex-col">
          <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
          <span className="text-[11.5px] text-text-muted">Yeni teklif oluştur veya siparişe geç</span>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Link
            href="/dashboard/sales/teklif"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] transition hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> Yeni teklif
          </Link>
          <Link
            href="/dashboard/sales"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Satış kokpiti
          </Link>
        </div>
      </div>

      {/* Quote list table */}
      <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
          <strong className="text-sm text-text-heading">Satış teklifleri</strong>
          <span className="font-mono text-[11px] text-text-muted">yerel teklif kayıtları</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Teklif no, cari, referans ara…"
                className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
              />
            </div>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50"
            >
              <Filter className="h-3.5 w-3.5" aria-hidden /> Süz
            </button>
            <button
              type="button"
              onClick={refresh}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Yenile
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
                <th className={TH}>Teklif No</th>
                <th className={TH}>Tarih</th>
                <th className={TH}>Cari</th>
                <th className={TH}>Geçerlilik</th>
                <th className={TH}>Akış</th>
                <th className={TH}>Kalem</th>
                <th className={cn(TH, 'text-right')}>Tutar</th>
                <th className={TH}>Durum</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {loading && allRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-text-muted">
                    {allRows.length === 0 ? 'Henüz teklif kaydı yok.' : 'Eşleşen teklif yok.'}
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const draft = r.status === 'DRAFT';
                  const href = `/dashboard/sales/teklif?id=${encodeURIComponent(r.rec.id)}${draft ? '' : '&mode=view'}`;
                  return (
                    <tr key={r.rec.id} className="row-hover border-t border-border-soft">
                      <td className={cn(TD, 'pl-[18px]')}>
                        <div className="flex flex-col gap-0.5">
                          <strong className="font-mono text-[12.5px] text-text-heading">{r.docNo}</strong>
                          <span className="truncate text-[11px] text-text-muted">{r.rec.name}</span>
                          {r.rec.snapshot.reference_no ? (
                            <span className="font-mono text-[10.5px] text-text-muted">↩ {r.rec.snapshot.reference_no}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="font-mono text-[12.5px] text-text-body">{fmtDate(r.rec.snapshot.order_date)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">günc. {fmtDate(r.rec.updated_at)}</div>
                      </td>
                      <td className={TD}>
                        <div className="text-[12.5px] font-medium text-text-heading">{r.partnerName}</div>
                        {r.partnerSub ? <div className="font-mono text-[10.5px] text-text-muted">{r.partnerSub}</div> : null}
                      </td>
                      <td className={TD}>
                        {r.validity.kind === 'expired' ? (
                          <span className="text-[11.5px] font-semibold text-rose-600">Süresi doldu</span>
                        ) : r.validity.kind === 'warn' ? (
                          <span className="text-[11.5px] font-semibold text-amber-600">{r.validity.days} gün kaldı</span>
                        ) : r.validity.kind === 'date' ? (
                          <span className="font-mono text-[11.5px] text-text-body">{r.validity.label}</span>
                        ) : (
                          <span className="text-[11px] text-text-muted">—</span>
                        )}
                      </td>
                      <td className={TD}>
                        <div className="flex items-center gap-2.5">
                          <FlowDots states={r.dots} />
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-text-muted">Taslak · Gönderildi · Takipte · Sonuç</div>
                      </td>
                      <td className={TD}>
                        <span className="font-mono text-[11.5px] text-text-body">{r.lineCount} kalem</span>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <div className="font-mono text-[13px] font-semibold text-text-heading">
                          {r.lineCount > 0 ? money(r.grandIncVat) : '—'}
                        </div>
                        <div className="font-mono text-[10.5px] text-text-muted">{r.rec.snapshot.currency}</div>
                      </td>
                      <td className={TD}>
                        <StatusPill label={r.statusLabel} tone={r.tone} />
                      </td>
                      <td className={cn(TD, 'pr-4 text-right')}>
                        <Link
                          href={href}
                          className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                          title={draft ? 'Teklifi düzenle' : 'Teklifi görüntüle'}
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
            {rows.length} kayıt gösteriliyor · toplam {allRows.length}
          </span>
          <Link
            href="/dashboard/sales/teklif"
            className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft"
          >
            <Plus className="h-3 w-3" aria-hidden /> Yeni teklif
          </Link>
        </div>
      </div>
    </div>
  );
}
