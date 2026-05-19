'use client';

import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  Search,
  ShoppingCart,
  Truck,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import {
  getRequirementsPlanning,
  type RequirementsPlanningResponse,
  type RequirementsPlanningRow,
} from '@/features/procurement/services/procurementApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { WarehouseResponse } from '@/types';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { procurementSiparisYeniHrefWithFreshQuery } from '@/features/procurement/procurementUi';

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 400;

/* HTML mockup paleti — Raporlar ekranıyla aynı görsel dil. */
const C = {
  primary: '#0066cc',
  primarySoft: '#e8f4ff',
  primaryStrong: '#002d62',
  primaryGlow: '#00a8e8',
  ink: '#0a1628',
  ink2: '#334155',
  ink3: '#64748b',
  ink4: '#94a3b8',
  success: '#16a34a',
  warning: '#d97706',
  error: '#dc2626',
  purple: '#7c3aed',
  successSoft: '#dcfce7',
  warningSoft: '#fef3c7',
  dangerSoft: '#fee2e2',
  neutralSoft: '#f1f5f9',
  borderSoft: 'rgba(15,45,98,0.08)',
};

const SURFACE: CSSProperties = {
  background: 'linear-gradient(180deg, rgba(255,255,255,0.98), rgba(245,247,250,0.96))',
  border: `1px solid ${C.borderSoft}`,
  boxShadow: '0 18px 45px rgba(8,31,72,0.08)',
};

type SeverityId = 'critical' | 'warning' | 'ok';

const SEVERITY: Record<SeverityId, { label: string; fg: string; bg: string; bar: string; track: string }> = {
  critical: { label: 'Kritik', fg: '#b91c1c', bg: C.dangerSoft, bar: C.error, track: '#fde8e8' },
  warning: { label: 'Min. altı', fg: '#a16207', bg: C.warningSoft, bar: C.warning, track: '#fdf0d8' },
  ok: { label: 'Yeterli', fg: '#15803d', bg: C.successSoft, bar: C.success, track: '#e3f4e8' },
};

function sev(row: { severity: string }): SeverityId {
  const s = String(row.severity);
  return s === 'critical' || s === 'warning' ? s : 'ok';
}

function num(s: string | number | null | undefined): number {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function fmtQty(s: string | number | null | undefined): string {
  const n = num(s);
  const frac = Number.isInteger(n) ? 0 : 2;
  return n.toLocaleString('tr-TR', { minimumFractionDigits: frac, maximumFractionDigits: frac });
}

function fmtMoney(s: string | number | null | undefined): string {
  return `₺${num(s).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`;
}

function fmtMoneyShort(s: string | number | null | undefined): string {
  const n = num(s);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `₺${(n / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}M`;
  if (abs >= 1_000) return `₺${(n / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}B`;
  return `₺${Math.round(n).toLocaleString('tr-TR')}`;
}

type ChipId = 'hepsi' | 'kritik' | 'uyari' | 'oneri';

export function RequirementsPlanningView() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<RequirementsPlanningResponse | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');
  const [page, setPage] = useState(0);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [warehouseId, setWarehouseId] = useState<string>('');
  const [onlyShortage, setOnlyShortage] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    void listWarehouses(true)
      .then(setWarehouses)
      .catch(() => setWarehouses([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const plan = await getRequirementsPlanning({
        q: debouncedQ || undefined,
        warehouse_id: warehouseId || undefined,
        only_shortage: onlyShortage || undefined,
        skip: page * PAGE_SIZE,
        limit: PAGE_SIZE,
      });
      setData(plan);
      setSelected(
        new Set(
          plan.items
            .filter((r) => num(r.suggested_purchase_quantity) > 0)
            .map((r) => r.material_id),
        ),
      );
      setExpanded(new Set());
    } catch {
      setError('İhtiyaç planlaması verileri yüklenemedi. Oturum ve ağ bağlantınızı kontrol edin.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, warehouseId, onlyShortage, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(0);
  }, [debouncedQ, warehouseId, onlyShortage]);

  const totalPages = useMemo(() => {
    if (!data) return 1;
    return Math.max(1, Math.ceil(data.total_count / PAGE_SIZE));
  }, [data]);

  const kpi = data?.kpi;
  const items = useMemo(() => data?.items ?? [], [data]);

  const chipCounts = useMemo(
    () => ({
      hepsi: items.length,
      kritik: items.filter((r) => sev(r) === 'critical').length,
      uyari: items.filter((r) => sev(r) === 'warning').length,
      oneri: items.filter((r) => num(r.suggested_purchase_quantity) > 0).length,
    }),
    [items],
  );

  const filteredItems = useMemo(() => {
    if (chip === 'kritik') return items.filter((r) => sev(r) === 'critical');
    if (chip === 'uyari') return items.filter((r) => sev(r) === 'warning');
    if (chip === 'oneri') return items.filter((r) => num(r.suggested_purchase_quantity) > 0);
    return items;
  }, [items, chip]);

  const suggestionRows = useMemo(
    () => items.filter((r) => num(r.suggested_purchase_quantity) > 0),
    [items],
  );

  const selectionSummary = useMemo(() => {
    let qty = 0;
    let value = 0;
    let count = 0;
    for (const r of items) {
      if (!selected.has(r.material_id)) continue;
      count += 1;
      qty += num(r.suggested_purchase_quantity);
      value += num(r.estimated_line_value_try);
    }
    return { count, qty, value };
  }, [items, selected]);

  const allSuggestionsSelected =
    suggestionRows.length > 0 && suggestionRows.every((r) => selected.has(r.material_id));

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelected((prev) => {
      if (suggestionRows.every((r) => prev.has(r.material_id))) return new Set();
      return new Set(suggestionRows.map((r) => r.material_id));
    });
  }, [suggestionRows]);

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const chips: { id: ChipId; label: string; count: number; tone: string }[] = [
    { id: 'hepsi', label: 'Tümü', count: chipCounts.hepsi, tone: C.primary },
    { id: 'kritik', label: 'Kritik', count: chipCounts.kritik, tone: C.error },
    { id: 'uyari', label: 'Min. altı', count: chipCounts.uyari, tone: C.warning },
    { id: 'oneri', label: 'Önerili', count: chipCounts.oneri, tone: C.success },
  ];

  return (
    <div className="pr-page pr-listeler-compact pr-listeler-modern max-w-full min-w-0 space-y-3 pb-24">
      {/* Hero */}
      <section
        className="relative overflow-hidden rounded-[18px] px-4 py-4 text-white shadow-[var(--shadow-card)] sm:px-6 sm:py-5"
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
              Satınalma · İhtiyaç Planlaması (MRP)
            </div>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-white">
              Ne, ne kadar sipariş edilmeli?
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/85">
              Eldeki stok, yoldaki siparişler ve onaylı talepler tek projeksiyonda birleşir; minimum ve
              kritik seviyelere göre satınalma önerileri otomatik hesaplanır.
            </p>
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
              Yeniden Hesapla
            </button>
            <button
              type="button"
              onClick={() => router.push(procurementSiparisYeniHrefWithFreshQuery())}
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white bg-white px-4 py-2.5 text-xs font-semibold shadow-sm transition hover:bg-white/90 sm:text-[13px]"
              style={{ color: C.primaryStrong }}
            >
              <ShoppingCart className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
              Sipariş Oluştur
            </button>
          </div>
        </div>
      </section>

      {/* KPI şeridi */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="MRP özet kartları">
        <KpiCard
          tone="info"
          icon={<Boxes className="h-[18px] w-[18px]" />}
          label="İzlenen malzeme"
          value={kpi ? String(kpi.materials_tracked) : '…'}
          sub="Stok takipli, satın alınabilir"
        />
        <KpiCard
          tone="danger"
          icon={<AlertTriangle className="h-[18px] w-[18px]" />}
          label="Kritik stok"
          value={kpi ? String(kpi.below_critical) : '…'}
          sub="Kritik seviyenin altında"
        />
        <KpiCard
          tone="warning"
          icon={<Package className="h-[18px] w-[18px]" />}
          label="Minimum altı"
          value={kpi ? String(kpi.below_minimum) : '…'}
          sub="Min. stok seviyesi altında"
        />
        <KpiCard
          tone="success"
          icon={<ClipboardList className="h-[18px] w-[18px]" />}
          label="Satınalma önerisi"
          value={kpi ? String(kpi.with_purchase_suggestion) : '…'}
          sub={kpi ? `≈ ${fmtMoney(kpi.estimated_value_try)} tahmini tutar` : 'Tahmini tutar'}
        />
      </section>

      {/* Toolbar */}
      <section className="flex flex-col gap-2.5 rounded-[14px] px-3 py-2.5 lg:flex-row lg:items-center" style={SURFACE}>
        <div className="relative w-full lg:max-w-[20rem]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: C.ink4 }}
            strokeWidth={2}
            aria-hidden
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Malzeme adı veya kodu ara…"
            autoComplete="off"
            aria-label="Malzeme araması"
            className="h-9 w-full rounded-[10px] border bg-white pl-9 pr-3 text-[13px] outline-none transition"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Durum filtresi">
          {chips.map((c) => {
            const active = chip === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setChip(c.id)}
                aria-pressed={active}
                className="inline-flex h-[30px] items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition"
                style={{
                  borderColor: active ? c.tone : 'rgba(15,45,98,0.14)',
                  background: active ? `${c.tone}14` : '#fff',
                  color: active ? c.tone : C.ink2,
                  fontWeight: active ? 600 : 500,
                }}
              >
                {c.label}
                <span
                  className="rounded-full px-1.5 font-mono text-[10.5px]"
                  style={{ background: active ? `${c.tone}22` : C.neutralSoft, color: active ? c.tone : C.ink3 }}
                >
                  {c.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <label
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white pl-2.5 pr-1 text-[12.5px]"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink3 }}
          >
            <WarehouseIcon className="h-3.5 w-3.5" aria-hidden />
            <select
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              aria-label="Depo filtresi"
              className="h-full max-w-[12rem] bg-transparent pr-1 text-[12.5px] outline-none"
              style={{ color: C.ink2 }}
            >
              <option value="">Tüm depolar</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setOnlyShortage((v) => !v)}
            aria-pressed={onlyShortage}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-[12.5px] transition"
            style={{
              borderColor: onlyShortage ? C.primary : 'rgba(15,45,98,0.14)',
              background: onlyShortage ? C.primarySoft : '#fff',
              color: onlyShortage ? C.primaryStrong : C.ink2,
              fontWeight: onlyShortage ? 600 : 500,
            }}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            Sadece eksikler
          </button>
        </div>
      </section>

      <ProcurementErrorDialog open={Boolean(error)} message={error ?? ''} onClose={() => setError(null)} />

      {/* Planlama tablosu */}
      <div className="overflow-hidden rounded-[16px]" style={SURFACE}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, width: 38, textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={allSuggestionsSelected}
                    onChange={toggleSelectAll}
                    disabled={suggestionRows.length === 0}
                    aria-label="Önerili kalemlerin tümünü seç"
                  />
                </th>
                <th style={{ ...thStyle, minWidth: 210 }}>Malzeme</th>
                <th style={{ ...thStyle, minWidth: 230 }}>Stok Sağlığı</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Açık İhtiyaç</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Sipariş Önerisi</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>≈ Tutar</th>
                <th style={{ ...thStyle, textAlign: 'center' }}>Durum</th>
                <th style={{ ...thStyle, width: 38 }} aria-hidden />
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={8}>
                    <div className="flex items-center justify-center gap-2 py-20 text-[13px]" style={{ color: C.ink3 }}>
                      <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
                      İhtiyaç planı hesaplanıyor…
                    </div>
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="flex flex-col items-center gap-2 py-20 text-center">
                      <CheckCircle2 className="h-8 w-8" style={{ color: C.ink4 }} />
                      <div className="text-[13px]" style={{ color: C.ink3 }}>
                        Seçili filtreye uyan malzeme bulunmuyor.
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredItems.map((row, i) => (
                  <PlanningRow
                    key={row.material_id}
                    row={row}
                    zebra={i % 2 === 1}
                    selected={selected.has(row.material_id)}
                    expanded={expanded.has(row.material_id)}
                    onToggleSelect={() => toggleSelect(row.material_id)}
                    onToggleExpand={() => toggleExpand(row.material_id)}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
        <div
          className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-[12px]"
          style={{ borderTop: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.6)', color: C.ink3 }}
        >
          <span>
            Toplam <strong style={{ color: C.ink2 }}>{data ? data.total_count : 0}</strong> malzeme
            {data && data.total_count > 0
              ? ` · ${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, data.total_count)} arası`
              : ''}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border bg-white disabled:opacity-40"
              style={{ borderColor: C.borderSoft }}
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
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border bg-white disabled:opacity-40"
              style={{ borderColor: C.borderSoft }}
              disabled={page >= totalPages - 1 || loading}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Sonraki sayfa"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <p className="px-1 text-[11.5px] leading-relaxed" style={{ color: C.ink3 }}>
        <strong style={{ color: C.ink2 }}>Projeksiyon</strong> = eldeki kullanılabilir stok + yoldaki açık
        siparişler + onaylı talep hattı. Projeksiyon{' '}
        <span style={{ color: C.error }}>kritik seviyenin</span> altındaysa malzeme kritik,{' '}
        <span style={{ color: C.warning }}>minimum seviyenin</span> altındaysa min. altı sayılır.{' '}
        <strong style={{ color: C.ink2 }}>Sipariş önerisi</strong>, projeksiyonu hedef (maksimum) stok
        seviyesine taşıyacak miktardır; sipariş partisi tanımlıysa o miktara yuvarlanır.
      </p>

      {/* Seçim aksiyon çubuğu */}
      {selectionSummary.count > 0 ? (
        <div
          className="sticky bottom-3 z-10 mx-auto flex max-w-3xl flex-wrap items-center gap-x-5 gap-y-2 rounded-[14px] px-4 py-3"
          style={{
            background: 'linear-gradient(135deg, rgba(0,45,98,0.98), rgba(0,102,204,0.95))',
            boxShadow: '0 22px 50px rgba(8,31,72,0.32)',
          }}
        >
          <div className="flex items-center gap-2 text-white">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/15">
              <ShoppingCart className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <div className="font-mono text-[15px] font-semibold leading-tight">
                {selectionSummary.count} kalem seçili
              </div>
              <div className="text-[11px] text-white/70">Toplu satınalma için hazır</div>
            </div>
          </div>
          <div className="flex items-center gap-5 text-white/90">
            <div>
              <div className="text-[10px] uppercase tracking-wide text-white/55">Önerilen miktar</div>
              <div className="font-mono text-[14px] font-semibold">{fmtQty(selectionSummary.qty)} birim</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wide text-white/55">Tahmini tutar</div>
              <div className="font-mono text-[14px] font-semibold">{fmtMoneyShort(selectionSummary.value)}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => router.push(procurementSiparisYeniHrefWithFreshQuery())}
            className="ml-auto inline-flex items-center gap-1.5 rounded-[10px] bg-white px-4 py-2.5 text-[13px] font-semibold shadow-sm transition hover:bg-white/90"
            style={{ color: C.primaryStrong }}
          >
            <ShoppingCart className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
            Toplu Sipariş Oluştur
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- Ortak parçalar ---------- */

const thStyle: CSSProperties = {
  padding: '10px 12px',
  fontSize: 10.5,
  fontWeight: 600,
  color: C.ink3,
  textAlign: 'left',
  textTransform: 'uppercase',
  letterSpacing: '.07em',
  borderBottom: `1px solid ${C.borderSoft}`,
  background: 'rgba(248,251,255,.6)',
  whiteSpace: 'nowrap',
};

const tdStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: `1px solid ${C.borderSoft}`,
  verticalAlign: 'middle',
};

function KpiCard({
  tone,
  icon,
  label,
  value,
  sub,
}: {
  tone: 'info' | 'danger' | 'warning' | 'success';
  icon: ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  const map = {
    info: { fg: C.primary, bg: C.primarySoft, val: C.primaryStrong },
    danger: { fg: C.error, bg: C.dangerSoft, val: '#b91c1c' },
    warning: { fg: C.warning, bg: C.warningSoft, val: '#a16207' },
    success: { fg: C.success, bg: C.successSoft, val: '#15803d' },
  }[tone];
  return (
    <div className="flex items-start gap-3 rounded-[14px] px-3.5 py-3" style={SURFACE}>
      <div
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
        style={{ background: map.bg, color: map.fg }}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
          {label}
        </div>
        <div className="mt-0.5 font-mono text-[20px] font-semibold leading-none" style={{ color: map.val }}>
          {value}
        </div>
        <div className="mt-1 truncate text-[11px]" style={{ color: C.ink4 }}>
          {sub}
        </div>
      </div>
    </div>
  );
}

/** Eldeki + yolda + talep projeksiyonunu kritik/min/hedef eşiklerine göre gösteren sağlık çubuğu. */
function StockHealthBar({ row }: { row: RequirementsPlanningRow }) {
  const s = SEVERITY[sev(row)];
  const projected = num(row.projected_quantity);
  const crit = num(row.critical_stock_level);
  const min = num(row.min_stock_level);
  const max = num(row.max_stock_level);
  const target = max > 0 ? max : min > 0 ? min : crit;
  const scale = Math.max(projected, target, min, crit, 1) * 1.12;
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / scale) * 100))}%`;

  return (
    <div className="min-w-[200px]">
      <div className="relative h-2.5 rounded-full" style={{ background: C.neutralSoft }}>
        <div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: pct(projected), background: `linear-gradient(90deg, ${s.bar}, ${s.bar}cc)` }}
        />
        {crit > 0 ? <Tick pos={pct(crit)} color={C.error} title={`Kritik: ${fmtQty(crit)}`} /> : null}
        {min > 0 ? <Tick pos={pct(min)} color={C.warning} title={`Minimum: ${fmtQty(min)}`} /> : null}
        {target > 0 ? <Tick pos={pct(target)} color={C.success} title={`Hedef: ${fmtQty(target)}`} /> : null}
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[10.5px]" style={{ color: C.ink3 }}>
        <span>
          Projeksiyon{' '}
          <span className="font-mono font-semibold" style={{ color: s.fg }}>
            {fmtQty(projected)}
          </span>{' '}
          {row.unit_code}
        </span>
        <span>
          Min {fmtQty(min)} · Hedef {fmtQty(target)}
        </span>
      </div>
    </div>
  );
}

function Tick({ pos, color, title }: { pos: string; color: string; title: string }) {
  return (
    <span
      title={title}
      className="absolute top-1/2 h-[14px] w-[2.5px] -translate-y-1/2 rounded-full"
      style={{ left: pos, background: color, boxShadow: '0 0 0 1.5px rgba(255,255,255,0.9)' }}
    />
  );
}

function PlanningRow({
  row,
  zebra,
  selected,
  expanded,
  onToggleSelect,
  onToggleExpand,
}: {
  row: RequirementsPlanningRow;
  zebra: boolean;
  selected: boolean;
  expanded: boolean;
  onToggleSelect: () => void;
  onToggleExpand: () => void;
}) {
  const s = SEVERITY[sev(row)];
  const suggestion = num(row.suggested_purchase_quantity);
  const shortage = num(row.shortage_to_target);
  const hasSuggestion = suggestion > 0;
  const rowBg = expanded ? C.primarySoft : zebra ? 'rgba(248,251,255,0.5)' : '#fff';

  return (
    <Fragment>
      <tr style={{ background: rowBg }}>
        <td style={{ ...tdStyle, textAlign: 'center', borderLeft: `3px solid ${s.bar}` }}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            disabled={!hasSuggestion}
            aria-label={`${row.material_number} seç`}
          />
        </td>
        <td style={tdStyle}>
          <div className="font-semibold leading-tight" style={{ color: C.ink }}>
            {row.material_name}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]" style={{ color: C.ink3 }}>
            <span className="font-mono">{row.material_number}</span>
            <span style={{ color: C.ink4 }}>·</span>
            <span>{row.unit_code}</span>
            {row.lead_time_days != null && row.lead_time_days > 0 ? (
              <span className="inline-flex items-center gap-1" style={{ color: C.ink4 }}>
                <Clock className="h-3 w-3" aria-hidden />
                {row.lead_time_days} gün tedarik
              </span>
            ) : null}
          </div>
        </td>
        <td style={tdStyle}>
          <StockHealthBar row={row} />
        </td>
        <td style={{ ...tdStyle, textAlign: 'right' }}>
          {shortage > 0 ? (
            <span className="font-mono font-semibold" style={{ color: C.warning }}>
              {fmtQty(shortage)}
            </span>
          ) : (
            <span style={{ color: C.ink4 }}>—</span>
          )}
        </td>
        <td style={{ ...tdStyle, textAlign: 'right' }}>
          {hasSuggestion ? (
            <span
              className="inline-block rounded-md px-2 py-1 font-mono text-[13px] font-bold"
              style={{ background: C.primarySoft, color: C.primaryStrong, whiteSpace: 'nowrap' }}
            >
              +{fmtQty(suggestion)} {row.unit_code}
            </span>
          ) : (
            <span style={{ color: C.ink4 }}>—</span>
          )}
        </td>
        <td style={{ ...tdStyle, textAlign: 'right' }}>
          {hasSuggestion ? (
            <span className="font-mono font-semibold" style={{ color: C.ink2 }}>
              {fmtMoney(row.estimated_line_value_try)}
            </span>
          ) : (
            <span style={{ color: C.ink4 }}>—</span>
          )}
        </td>
        <td style={{ ...tdStyle, textAlign: 'center' }}>
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-semibold"
            style={{ background: s.bg, color: s.fg, whiteSpace: 'nowrap' }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 999, background: s.fg }} />
            {s.label}
          </span>
        </td>
        <td style={{ ...tdStyle, textAlign: 'center' }}>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={expanded ? 'Detayı kapat' : 'Detayı aç'}
            aria-expanded={expanded}
            className="grid h-6 w-6 place-items-center rounded-md transition"
            style={{ color: C.ink3, background: expanded ? '#fff' : 'transparent' }}
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </td>
      </tr>
      {expanded ? (
        <tr>
          <td
            colSpan={8}
            style={{ padding: 0, background: 'rgba(248,251,255,0.7)', borderBottom: `1px solid ${C.borderSoft}` }}
          >
            <PlanningRowDetail row={row} />
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

/** Genişletilmiş satır: projeksiyon bileşimi + planlama parametreleri. */
function PlanningRowDetail({ row }: { row: RequirementsPlanningRow }) {
  const available = num(row.available_quantity);
  const onOrder = num(row.on_order_quantity);
  const pipeline = num(row.pipeline_requisition_quantity);
  const projected = num(row.projected_quantity);
  const total = Math.max(available + onOrder + pipeline, 1);

  const segments = [
    { label: 'Eldeki kullanılabilir', value: available, color: C.success },
    { label: 'Yoldaki sipariş', value: onOrder, color: C.primaryGlow },
    { label: 'Onaylı talep hattı', value: pipeline, color: C.purple },
  ];

  const facts: { label: string; value: string }[] = [
    { label: 'Kritik seviye', value: `${fmtQty(row.critical_stock_level)} ${row.unit_code}` },
    { label: 'Minimum seviye', value: `${fmtQty(row.min_stock_level)} ${row.unit_code}` },
    { label: 'Hedef (maks.) seviye', value: `${fmtQty(row.max_stock_level)} ${row.unit_code}` },
    {
      label: 'Sipariş partisi',
      value: row.reorder_quantity != null ? `${fmtQty(row.reorder_quantity)} ${row.unit_code}` : 'Tanımsız',
    },
    {
      label: 'Tedarik süresi',
      value: row.lead_time_days != null && row.lead_time_days > 0 ? `${row.lead_time_days} gün` : 'Tanımsız',
    },
    { label: 'Referans birim fiyat', value: fmtMoney(row.reference_unit_price) },
  ];

  return (
    <div className="px-[18px] py-4">
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
            Projeksiyon bileşimi
          </div>
          <div className="flex h-3 overflow-hidden rounded-full" style={{ background: C.neutralSoft }}>
            {segments.map((seg) =>
              seg.value > 0 ? (
                <div
                  key={seg.label}
                  style={{ width: `${(seg.value / total) * 100}%`, background: seg.color }}
                  title={`${seg.label}: ${fmtQty(seg.value)}`}
                />
              ) : null,
            )}
          </div>
          <div className="mt-2.5 flex flex-col gap-1.5">
            {segments.map((seg) => (
              <div key={seg.label} className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5" style={{ color: C.ink2 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 3, background: seg.color }} />
                  {seg.label}
                </span>
                <span className="font-mono font-semibold" style={{ color: C.ink }}>
                  {fmtQty(seg.value)} {row.unit_code}
                </span>
              </div>
            ))}
            <div
              className="mt-1 flex items-center justify-between border-t pt-1.5 text-[12.5px]"
              style={{ borderColor: C.borderSoft }}
            >
              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: C.ink }}>
                <Layers className="h-3.5 w-3.5" aria-hidden />
                Toplam projeksiyon
              </span>
              <span className="font-mono font-bold" style={{ color: C.ink }}>
                {fmtQty(projected)} {row.unit_code}
              </span>
            </div>
          </div>
        </div>

        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
            Planlama parametreleri
          </div>
          <div className="grid grid-cols-2 gap-2">
            {facts.map((f) => (
              <div
                key={f.label}
                className="rounded-[10px] px-3 py-2"
                style={{ background: '#fff', border: `1px solid ${C.borderSoft}` }}
              >
                <div className="text-[10.5px]" style={{ color: C.ink4 }}>
                  {f.label}
                </div>
                <div className="mt-0.5 font-mono text-[12.5px] font-semibold" style={{ color: C.ink2 }}>
                  {f.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {num(row.suggested_purchase_quantity) > 0 ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-2 rounded-[10px] px-3.5 py-2.5 text-[12px]"
          style={{ background: C.primarySoft, color: C.primaryStrong }}
        >
          <Truck className="h-4 w-4 shrink-0" aria-hidden />
          <span>
            Projeksiyon hedef seviyenin altında — bu malzemeyi hedefe taşımak için{' '}
            <strong>
              {fmtQty(row.suggested_purchase_quantity)} {row.unit_code}
            </strong>{' '}
            (≈ {fmtMoney(row.estimated_line_value_try)}) sipariş edilmesi önerilir.
          </span>
        </div>
      ) : (
        <div
          className="mt-4 flex flex-wrap items-center gap-2 rounded-[10px] px-3.5 py-2.5 text-[12px]"
          style={{ background: C.successSoft, color: '#15803d' }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          <span>Projeksiyon stok seviyesi yeterli — şu an satınalma önerisi yok.</span>
        </div>
      )}
    </div>
  );
}
