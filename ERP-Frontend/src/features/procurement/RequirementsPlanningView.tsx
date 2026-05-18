'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import {
  getRequirementsPlanning,
  type RequirementsPlanningResponse,
  type RequirementsPlanningRow,
} from '@/features/procurement/services/procurementApi';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { procurementSiparisYeniHrefWithFreshQuery } from '@/features/procurement/procurementUi';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 400;

function fmtQty(s: string | number): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return String(s);
  const frac = Number.isInteger(n) ? 0 : 2;
  return n.toLocaleString('tr-TR', { minimumFractionDigits: frac, maximumFractionDigits: frac });
}

function fmtNum(s: string | number, frac = 2): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return String(s);
  return n.toLocaleString('tr-TR', { minimumFractionDigits: frac, maximumFractionDigits: frac });
}

type ChipId = 'hepsi' | 'kritik' | 'oneri';

export function RequirementsPlanningView() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<RequirementsPlanningResponse | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const plan = await getRequirementsPlanning({
        q: debouncedQ || undefined,
        skip: page * PAGE_SIZE,
        limit: PAGE_SIZE,
      });
      setData(plan);
    } catch {
      setError('İhtiyaç planlaması verileri yüklenemedi. Oturum ve ağ bağlantınızı kontrol edin.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(0);
  }, [debouncedQ]);

  const totalPages = useMemo(() => {
    if (!data) return 1;
    return Math.max(1, Math.ceil(data.total_count / PAGE_SIZE));
  }, [data]);

  const kpi = data?.kpi;
  const items = data?.items ?? [];

  const reserveCount = useMemo(
    () =>
      items.filter((r) => Number(r.available_quantity) > Number(r.min_stock_level) * 1.5).length,
    [items],
  );

  const chipCounts = useMemo(
    () => ({
      hepsi: items.length,
      kritik: items.filter((r) => r.severity === 'critical').length,
      oneri: items.filter((r) => Number(r.suggested_purchase_quantity) > 0).length,
    }),
    [items],
  );

  const filteredItems = useMemo(() => {
    if (chip === 'kritik') return items.filter((r) => r.severity === 'critical');
    if (chip === 'oneri') return items.filter((r) => Number(r.suggested_purchase_quantity) > 0);
    return items;
  }, [items, chip]);

  const chips: { id: ChipId; label: string; count: number }[] = [
    { id: 'hepsi', label: 'Hepsi', count: chipCounts.hepsi },
    { id: 'kritik', label: 'Kritik', count: chipCounts.kritik },
    { id: 'oneri', label: 'Önerili', count: chipCounts.oneri },
  ];

  return (
    <div className="pr-page pr-listeler-compact pr-listeler-modern max-w-full min-w-0 space-y-3 pb-6">
      {/* Hero — HTML mockup ProcBanner */}
      <section
        className="pr-listeler-hero relative overflow-hidden rounded-[18px] px-4 py-4 text-white shadow-[var(--shadow-card)] sm:px-6 sm:py-5"
        style={{
          background:
            'radial-gradient(circle at top right, rgba(0,168,232,0.26), transparent 32%), linear-gradient(135deg, rgba(0,45,98,0.98), rgba(0,102,204,0.92))',
        }}
      >
        <div
          className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-48 rounded-full"
          style={{ background: 'rgba(255,255,255,0.08)' }}
          aria-hidden
        />
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 max-w-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-white/70">
              Satınalma · MRP
            </div>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-white">
              İhtiyaç planlaması (MRP)
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/85">
              Min stok seviyeleri, üretim ihtiyacı ve satış rezervleri üzerinden satınalma önerileri otomatik üretilir.
              Önerileri seçip toplu sipariş başlatın.
            </p>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5">
              <div>
                <div className="text-[10.5px] font-medium uppercase tracking-wide text-white/55">Kritik stok</div>
                <div className="font-mono text-[15px] font-semibold text-white">
                  {kpi ? `${kpi.below_critical} malzeme` : '…'}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-medium uppercase tracking-wide text-white/55">Öneri sayısı</div>
                <div className="font-mono text-[15px] font-semibold text-white">
                  {kpi ? kpi.with_purchase_suggestion : '…'}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-medium uppercase tracking-wide text-white/55">Önerilen toplam</div>
                <div className="font-mono text-[15px] font-semibold text-white">
                  {kpi ? `${fmtQty(kpi.suggested_quantity_total)} birim` : '…'}
                </div>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/20 bg-white/[0.14] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/[0.22] disabled:opacity-60 sm:text-[13px]"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              )}
              Hesapla
            </button>
            <button
              type="button"
              onClick={() => router.push(procurementSiparisYeniHrefWithFreshQuery())}
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white bg-white px-4 py-2.5 text-xs font-semibold text-[var(--primary-strong)] shadow-sm transition hover:bg-white/90 sm:text-[13px]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
              Toplu Sipariş
            </button>
          </div>
        </div>
      </section>

      {/* KPI kartları — HTML mockup KpiCards */}
      <section className="pr-kpi-grid grid grid-cols-2 gap-2.5" data-count={4} aria-label="İhtiyaç planlaması özet kartları">
        <div className="pr-kpi-card pr-kpi-card--danger" aria-busy={loading || undefined}>
          <div className="pr-kpi-card-head">
            <span className="pr-kpi-dot" aria-hidden />
            <span className="pr-kpi-label">Kritik Stok</span>
          </div>
          <div className="pr-kpi-value">{kpi ? kpi.below_critical : '…'}</div>
          <div className="pr-kpi-sub">Min altında</div>
        </div>
        <div className="pr-kpi-card pr-kpi-card--warning" aria-busy={loading || undefined}>
          <div className="pr-kpi-card-head">
            <span className="pr-kpi-dot" aria-hidden />
            <span className="pr-kpi-label">Aktif Öneri</span>
          </div>
          <div className="pr-kpi-value">{kpi ? kpi.with_purchase_suggestion : '…'}</div>
          <div className="pr-kpi-sub">Sipariş bekliyor</div>
        </div>
        <div className="pr-kpi-card pr-kpi-card--info" aria-busy={loading || undefined}>
          <div className="pr-kpi-card-head">
            <span className="pr-kpi-dot" aria-hidden />
            <span className="pr-kpi-label">Toplam Talep</span>
          </div>
          <div className="pr-kpi-value">{kpi ? `${fmtQty(kpi.suggested_quantity_total)} birim` : '…'}</div>
          <div className="pr-kpi-sub">Önerilen miktar toplamı</div>
        </div>
        <div className="pr-kpi-card pr-kpi-card--success" aria-busy={loading || undefined}>
          <div className="pr-kpi-card-head">
            <span className="pr-kpi-dot" aria-hidden />
            <span className="pr-kpi-label">Yedek Stok</span>
          </div>
          <div className="pr-kpi-value">{loading && !data ? '…' : `${reserveCount} malzeme`}</div>
          <div className="pr-kpi-sub">%50 üzeri</div>
        </div>
      </section>

      {/* Toolbar — arama + çipler */}
      <section
        className="pr-listeler-toolbar rounded-[16px] border border-slate-200/80 bg-white/92 p-2.5 shadow-[0_14px_42px_-30px_rgba(15,23,42,0.38)] ring-1 ring-white/80 backdrop-blur sm:p-3"
        aria-label="Filtre ve arama"
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="pr-listeler-toolbar-search relative w-full lg:max-w-[22rem]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              strokeWidth={2}
              aria-hidden
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Malzeme ara…"
              autoComplete="off"
              aria-label="Malzeme araması"
              className="h-9 w-full rounded-[10px] border border-slate-200 bg-white pl-9 pr-3 text-[13px] text-slate-800 outline-none transition focus:border-[var(--primary)] focus:ring-4 focus:ring-[rgba(0,102,204,0.12)]"
            />
          </div>

          <div className="pr-listeler-chips flex flex-wrap items-center gap-1.5" role="group" aria-label="Durum filtresi">
            {chips.map((c) => {
              const active = chip === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChip(c.id)}
                  aria-pressed={active}
                  className={cn(
                    'pr-listeler-chip inline-flex h-[30px] items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition',
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] font-semibold text-[var(--primary-strong)]'
                      : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50',
                  )}
                >
                  {c.label}
                  <span className="font-mono text-[10.5px] opacity-70">{c.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <ProcurementErrorDialog open={Boolean(error)} message={error ?? ''} onClose={() => setError(null)} />

      {/* Planlama tablosu — HTML mockup DataTable */}
      <div className="pr-listeler-list-slot min-h-0 min-w-0 rounded-[18px] border border-slate-200/80 bg-white/80 p-1.5 shadow-[0_14px_42px_-32px_rgba(15,23,42,0.48)] ring-1 ring-white/80">
        <div className="pr-tbl-wrap">
          <div className="pr-tbl-scroll">
            <table className="pr-tbl pr-tbl-mrp">
              <thead>
                <tr>
                  <th style={{ width: 40 }} aria-label="Seç" />
                  <th className="pr-c-no">Malzeme</th>
                  <th className="pr-c-amt">Eldeki</th>
                  <th className="pr-c-amt">Rezerv</th>
                  <th className="pr-c-amt">Kullanılabilir</th>
                  <th className="pr-c-amt">Min Stok</th>
                  <th className="pr-c-amt">İhtiyaç</th>
                  <th className="pr-c-amt">Öneri</th>
                  <th className="pr-c-title">Tedarikçi</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr>
                    <td colSpan={9}>
                      <div className="flex items-center justify-center gap-2 py-16 text-[var(--pr-ink-3)]">
                        <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
                        Hesaplanıyor…
                      </div>
                    </td>
                  </tr>
                ) : filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={9}>
                      <div className="py-16 text-center text-sm text-[var(--pr-ink-3)]">
                        Seçili filtreye uyan malzeme bulunmuyor.
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((row) => <PlanningRow key={row.material_id} row={row} />)
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200/70 bg-[rgba(248,251,255,0.5)] px-3.5 py-2.5 text-[12px] text-slate-500">
            <span>Toplam {data ? data.total_count : 0} kayıt</span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white disabled:opacity-40"
                disabled={page <= 0 || loading}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="Önceki sayfa"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white disabled:opacity-40"
                disabled={page >= totalPages - 1 || loading}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Sonraki sayfa"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PlanningRow({ row }: { row: RequirementsPlanningRow }) {
  const critical = row.severity === 'critical';
  const warning = row.severity === 'warning';
  const suggestion = Number(row.suggested_purchase_quantity);
  const need = Number(row.shortage_to_target);
  /* Stok sağlığına göre renk: kritik=kırmızı, minimum altı=amber, sağlıklı=yeşil. */
  const sevColor = critical ? 'var(--pr-red)' : warning ? '#b45309' : 'var(--pr-green)';
  return (
    <tr>
      <td style={{ width: 40, textAlign: 'center' }}>
        <input type="checkbox" defaultChecked={suggestion > 0} aria-label={`${row.material_number} seç`} />
      </td>
      <td className="pr-c-no">
        <div className="pr-title-main">{row.material_name}</div>
        <div className="pr-title-sub">
          <span className="pr-mono">{row.material_number}</span> · birim: {row.unit_code}
        </div>
      </td>
      <td className="pr-c-amt" style={{ color: sevColor, fontWeight: 600 }}>
        {fmtQty(row.available_quantity)}
      </td>
      <td className="pr-c-amt" style={{ color: 'var(--pr-blue)' }}>
        {fmtQty(row.on_order_quantity)}
      </td>
      <td className="pr-c-amt" style={{ color: sevColor, fontWeight: 600 }}>
        {fmtQty(row.projected_quantity)}
      </td>
      <td className="pr-c-amt" style={{ color: 'var(--pr-ink-3)' }}>
        {fmtQty(row.min_stock_level)}
      </td>
      <td
        className="pr-c-amt"
        style={{ color: need > 0 ? '#b45309' : 'var(--pr-ink-4)', fontWeight: need > 0 ? 700 : 400 }}
      >
        {need > 0 ? fmtQty(need) : '—'}
      </td>
      <td className="pr-c-amt">
        {suggestion > 0 ? (
          <span
            style={{
              display: 'inline-block',
              padding: '3px 8px',
              borderRadius: 6,
              fontSize: 13.5,
              fontWeight: 700,
              background: 'var(--primary-soft)',
              color: 'var(--primary-strong)',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            +{fmtQty(suggestion)} {row.unit_code}
          </span>
        ) : (
          <span style={{ color: 'var(--pr-ink-4)', fontSize: 11.5 }}>—</span>
        )}
      </td>
      <td className="pr-c-title" style={{ color: 'var(--pr-ink-4)' }}>
        <span title={`Tahmini tutar: ₺${fmtNum(row.estimated_line_value_try, 2)}`}>—</span>
      </td>
    </tr>
  );
}
