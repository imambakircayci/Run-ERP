'use client';

/**
 * RUN ERP — Stok Bakiyeleri
 *
 * Malzeme Listesi (`/dashboard/materials/liste`) tasarım diliyle birebir:
 * page-banner hero + 4'lü KPI grid + hızlı eylemler paneli + tablo kartı
 * (toolbar · sekme · tablo · footer). Hızlı eylemler panelinde stok
 * süreç butonları yer alır: Stok hareketi, Stok sıfırlama, Malzeme
 * transferi, Depolar arası transfer, Mal kabul.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileSpreadsheet,
  Filter,
  Layers,
  Loader2,
  Package,
  PackagePlus,
  RefreshCw,
  Search,
  TrendingUp,
  Warehouse,
} from 'lucide-react';

import { MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getTenantStockSettings, listBalances } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type {
  MaterialResponse,
  StockBalanceResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 20;

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type ListTab = 'all' | 'in_stock' | 'reserved' | 'zero';
type SortCol = 'material' | 'on_hand' | 'reserved' | 'available' | 'warehouse';
type SortDir = 'asc' | 'desc';

function parseAmount(value: string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function fmtQty(v: string | number): string {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : String(v);
}

function csvEscape(s: string): string {
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/* ----------------------------- KPI kartı ----------------------------- */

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
  accent?: 'danger' | 'success' | 'warning';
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
              : accent === 'success'
                ? 'linear-gradient(180deg,#86efac,#16a34a)'
                : accent === 'warning'
                  ? 'linear-gradient(180deg,#fcd34d,#d97706)'
                  : 'linear-gradient(180deg,var(--primary-glow),var(--primary))',
        }}
      />
      <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em] text-text-muted">
        {label}
      </div>
      <div
        className={cn(
          'font-mono text-[22px] font-semibold tracking-[-0.01em]',
          accent === 'danger'
            ? 'text-error'
            : accent === 'success'
              ? 'text-emerald-700'
              : accent === 'warning'
                ? 'text-amber-700'
                : 'text-text-heading',
        )}
      >
        {value}
      </div>
      {sub ? <div className="mt-1 text-[11.5px] text-text-muted">{sub}</div> : null}
      {chips && chips.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {chips.map((c, i) => (
            <span
              key={i}
              className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', KPI_CHIP_TONE[c.tone])}
            >
              {c.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------- Tablo yardımı ---------------------------- */

const TH =
  'px-3.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.08em] text-text-muted border-b border-border-soft whitespace-nowrap';
const TD = 'px-3.5 py-3 align-middle';

function SortButton({
  label,
  col,
  sortCol,
  sortDir,
  onToggle,
  align = 'left',
}: {
  label: string;
  col: SortCol;
  sortCol: SortCol;
  sortDir: SortDir;
  onToggle: (col: SortCol) => void;
  align?: 'left' | 'right';
}) {
  const active = sortCol === col;
  return (
    <button
      type="button"
      onClick={() => onToggle(col)}
      className={cn(
        'flex items-center text-[10px] font-bold uppercase tracking-[0.08em] transition hover:text-text-heading',
        align === 'right' ? 'ml-auto justify-end' : 'justify-start',
        active ? 'text-primary' : 'text-text-muted',
      )}
    >
      {label}
      <span className="ml-1 inline-flex flex-col gap-px">
        {active ? (
          sortDir === 'asc' ? (
            <ChevronUp className="h-2 w-2 opacity-100" strokeWidth={3} />
          ) : (
            <ChevronDown className="h-2 w-2 opacity-100" strokeWidth={3} />
          )
        ) : (
          <ChevronDown className="h-2 w-2 opacity-40" strokeWidth={3} />
        )}
      </span>
    </button>
  );
}

/* -------------------------- Aksiyon buton tipi ------------------------- */

type QuickAction = {
  href: string;
  label: string;
  icon: typeof Package;
  primary?: boolean;
};

const QUICK_ACTIONS: QuickAction[] = [
  { href: '/dashboard/stock/hareket-yeni?type=IN', label: 'Stok hareketi', icon: PackagePlus, primary: true },
  { href: '/dashboard/stock/hareket-yeni?type=COUNT', label: 'Stok sıfırlama', icon: Eraser },
  { href: '/dashboard/stock/hareket-yeni?type=TRANSFER', label: 'Malzeme transferi', icon: ArrowRightLeft },
  { href: '/dashboard/stock/hareket-yeni?type=TRANSFER', label: 'Depolar arası transfer', icon: ArrowLeftRight },
  { href: '/dashboard/stock/mal-kabul', label: 'Mal kabul', icon: Warehouse },
];

/* ------------------------------- Ekran -------------------------------- */

type DerivedRow = {
  bal: StockBalanceResponse;
  material: MaterialResponse | undefined;
  warehouse: WarehouseResponse | undefined;
  unit: UnitOfMeasureResponse | undefined;
  onHand: number;
  reserved: number;
  available: number;
  isDynamic: boolean;
};

export default function StockBakiyelerPage() {
  const canView = true;
  const [balances, setBalances] = useState<StockBalanceResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [multiWh, setMultiWh] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [filterUnitId, setFilterUnitId] = useState('');
  const [tab, setTab] = useState<ListTab>('all');
  const [sortCol, setSortCol] = useState<SortCol>('material');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const whById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const defaultWh = useMemo(
    () => warehouses.find((w) => w.is_default) ?? warehouses[0] ?? null,
    [warehouses],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [settings, whs, m, u] = await Promise.all([
        getTenantStockSettings(),
        listWarehouses(false),
        listMaterials({ limit: 10000 }),
        listUnitsOfMeasure(),
      ]);
      setMultiWh(settings.stock_multi_warehouse_enabled);
      setWarehouses(whs);
      setMaterials(m);
      setUnits(u);
      const b = await listBalances({
        limit: 50000,
        ...(settings.stock_multi_warehouse_enabled && filterWarehouseId
          ? { warehouse_id: filterWarehouseId }
          : {}),
      });
      setBalances(b);
    } catch {
      setBalances([]);
      setError('Stok bakiyeleri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [filterWarehouseId]);

  useEffect(() => {
    if (canView) void load();
  }, [canView, load]);

  /** İham + birim filtresi uygulanmış zenginleştirilmiş satırlar. */
  const derivedAll: DerivedRow[] = useMemo(() => {
    return balances.map((bal) => {
      const material = matById.get(bal.material_id);
      const warehouse = whById.get(bal.warehouse_id);
      const unit = unitById.get(bal.unit_of_measure_id);
      const onHand = parseAmount(bal.on_hand_quantity);
      const reserved = parseAmount(bal.reserved_quantity);
      const available = parseAmount(bal.available_quantity);
      const isDynamic = material?.bundle_type === 'DYNAMIC';
      return { bal, material, warehouse, unit, onHand, reserved, available, isDynamic };
    });
  }, [balances, matById, whById, unitById]);

  /** Arama + birim filtresi (sekme sayımları bunun üzerinden). */
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return derivedAll.filter((r) => {
      if (filterUnitId && r.bal.unit_of_measure_id !== filterUnitId) return false;
      if (!q) return true;
      const m = r.material;
      const w = r.warehouse;
      return (
        (m?.material_number ?? '').toLowerCase().includes(q) ||
        (m?.name ?? '').toLowerCase().includes(q) ||
        (m?.description ?? '').toLowerCase().includes(q) ||
        (w?.code ?? '').toLowerCase().includes(q) ||
        (w?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [derivedAll, query, filterUnitId]);

  const tabCounts = useMemo(() => {
    let inStock = 0;
    let reserved = 0;
    let zero = 0;
    for (const r of base) {
      if (r.onHand > 0) inStock += 1;
      if (r.reserved > 0) reserved += 1;
      if (r.onHand === 0 && r.reserved === 0) zero += 1;
    }
    return { all: base.length, inStock, reserved, zero };
  }, [base]);

  const filtered = useMemo(() => {
    return base.filter((r) => {
      if (tab === 'in_stock') return r.onHand > 0;
      if (tab === 'reserved') return r.reserved > 0;
      if (tab === 'zero') return r.onHand === 0 && r.reserved === 0;
      return true;
    });
  }, [base, tab]);

  const stats = useMemo(() => {
    let onHand = 0;
    let reserved = 0;
    let available = 0;
    let zero = 0;
    for (const r of derivedAll) {
      onHand += r.onHand;
      reserved += r.reserved;
      available += r.available;
      if (r.onHand === 0 && r.reserved === 0) zero += 1;
    }
    return { count: derivedAll.length, onHand, reserved, available, zero };
  }, [derivedAll]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case 'material': {
          const va = a.material?.material_number ?? '';
          const vb = b.material?.material_number ?? '';
          cmp = va.localeCompare(vb, 'tr', { sensitivity: 'base' });
          break;
        }
        case 'warehouse': {
          const va = a.warehouse?.code ?? '';
          const vb = b.warehouse?.code ?? '';
          cmp = va.localeCompare(vb, 'tr', { sensitivity: 'base' });
          break;
        }
        case 'on_hand':
          cmp = a.onHand - b.onHand;
          break;
        case 'reserved':
          cmp = a.reserved - b.reserved;
          break;
        case 'available':
          cmp = a.available - b.available;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [filtered, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageSlice = useMemo(() => {
    const p = Math.min(page, totalPages);
    const start = (p - 1) * PAGE_SIZE;
    return sorted.slice(start, start + PAGE_SIZE);
  }, [sorted, page, totalPages]);

  useEffect(() => {
    setPage(1);
  }, [query, filterUnitId, filterWarehouseId, tab]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const sortedIds = useMemo(() => sorted.map((r) => r.bal.id), [sorted]);
  const allFilteredSelected = sortedIds.length > 0 && sortedIds.every((id) => selected.has(id));
  const someFilteredSelected = sortedIds.some((id) => selected.has(id));

  useEffect(() => {
    const el = selectAllRef.current;
    if (el) el.indeterminate = someFilteredSelected && !allFilteredSelected;
  }, [someFilteredSelected, allFilteredSelected]);

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir(col === 'material' || col === 'warehouse' ? 'asc' : 'desc');
    }
  }

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        sortedIds.forEach((id) => next.delete(id));
      } else {
        sortedIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function downloadCsv(rows: DerivedRow[]) {
    const header = ['malzeme_no', 'ad', 'depo', 'eldeki', 'rezerve', 'kullanilabilir', 'birim'].join(',');
    const lines = rows.map((r) => {
      return [
        csvEscape(r.material?.material_number ?? ''),
        csvEscape(r.material?.name ?? ''),
        csvEscape(r.warehouse ? `${r.warehouse.code} — ${r.warehouse.name}` : ''),
        csvEscape(r.bal.on_hand_quantity),
        csvEscape(r.bal.reserved_quantity),
        csvEscape(r.bal.available_quantity),
        csvEscape(r.unit?.code ?? ''),
      ].join(',');
    });
    const blob = new Blob(['﻿' + header + '\n' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stok-bakiyeleri-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa şu anda kullanılamıyor.
      </div>
    );
  }

  const from = sorted.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, sorted.length);

  const tabs: { key: ListTab; label: string; count: number }[] = [
    { key: 'all', label: 'Tümü', count: tabCounts.all },
    { key: 'in_stock', label: 'Stoklu', count: tabCounts.inStock },
    { key: 'reserved', label: 'Rezervli', count: tabCounts.reserved },
    { key: 'zero', label: 'Sıfır', count: tabCounts.zero },
  ];

  const warehouseFilterLabel = filterWarehouseId
    ? whById.get(filterWarehouseId)?.code ?? '—'
    : 'Tüm depolar';

  return (
    <MaterialsWorkspaceShell className="overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-16 sm:px-4 lg:px-6">
          {/* Hero */}
          <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
            <div className="relative z-10">
              <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
                MALZEME / STOK
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Stok bakiyeleri</h1>
              <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
                Her satırda <strong>depo</strong> bilgisi gösterilir. Çoklu depo kapalıyken bakiyeler merkez
                depoda toplanır; açıkken aşağıdan depo filtresini kullanın. Hızlı eylemler panelinden stok
                hareketi, sıfırlama ve transfer işlemlerini başlatın.
              </p>
              <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
                <span className="ml-auto text-white/70">
                  {stats.count} satır · {multiWh ? 'çoklu depo açık' : 'tek merkez depo'}
                  {!multiWh && defaultWh ? ` · ${defaultWh.code}` : ''}
                </span>
              </div>
            </div>
          </section>

          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          ) : null}

          {/* KPI grid */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Stok kalemi"
              value={String(stats.count)}
              sub={`${stats.zero} sıfır bakiyeli`}
            />
            <KpiCard
              label="Toplam eldeki"
              value={stats.onHand.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              sub="Tüm depolar toplamı"
              accent="success"
            />
            <KpiCard
              label="Toplam rezerve"
              value={stats.reserved.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              sub="Açık siparişlerle bağlı"
              accent="warning"
            />
            <KpiCard
              label="Kullanılabilir"
              value={stats.available.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              sub="Serbest miktar"
            />
          </div>

          {/* Hızlı eylemler */}
          <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
            <div className="flex flex-col">
              <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
              <span className="text-[11.5px] text-text-muted">
                Stok süreçlerini buradan başlatın · {multiWh ? 'çoklu depo açık' : 'tek merkez depo'}
              </span>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              {QUICK_ACTIONS.map((a) => {
                const Icon = a.icon;
                return a.primary ? (
                  <Link
                    key={a.href}
                    href={a.href}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] transition hover:brightness-105"
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden /> {a.label}
                  </Link>
                ) : (
                  <Link
                    key={a.href}
                    href={a.href}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden /> {a.label}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Tablo kartı */}
          <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
              <strong className="text-sm text-text-heading">Stok bakiyeleri</strong>
              <span className="font-mono text-[11px] text-text-muted">{sorted.length} kayıt</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="relative w-[240px]">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                    aria-hidden
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Malzeme no, ad veya depo ara…"
                    className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
                  />
                </div>
                {multiWh && warehouses.length > 0 ? (
                  <div className="relative" title={warehouseFilterLabel}>
                    <Warehouse
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                      aria-hidden
                    />
                    <select
                      value={filterWarehouseId}
                      onChange={(e) => setFilterWarehouseId(e.target.value)}
                      className="h-8 cursor-pointer appearance-none rounded-lg border border-border bg-slate-50 pl-8 pr-7 text-xs text-text-body outline-none focus:border-primary"
                      style={{
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
                        backgroundRepeat: 'no-repeat',
                        backgroundPosition: 'right 8px center',
                      }}
                    >
                      <option value="">Tüm depolar</option>
                      {[...warehouses]
                        .sort((a, b) => {
                          if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
                          return a.is_default ? -1 : 1;
                        })
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                            {w.is_default ? ' (merkez)' : ''}
                          </option>
                        ))}
                    </select>
                  </div>
                ) : null}
                {units.length > 0 ? (
                  <div className="relative">
                    <Filter
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                      aria-hidden
                    />
                    <select
                      value={filterUnitId}
                      onChange={(e) => setFilterUnitId(e.target.value)}
                      className="h-8 cursor-pointer appearance-none rounded-lg border border-border bg-slate-50 pl-8 pr-7 text-xs text-text-body outline-none focus:border-primary"
                      style={{
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
                        backgroundRepeat: 'no-repeat',
                        backgroundPosition: 'right 8px center',
                      }}
                    >
                      <option value="">Tüm birimler</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} — {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => void load()}
                  disabled={loading}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden /> Yenile
                </button>
              </div>
            </div>

            {/* Sekmeler */}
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

            {/* Tablo */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-slate-50/60">
                    <th className={cn(TH, 'w-10')}>
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                        disabled={sortedIds.length === 0}
                        className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-border accent-primary disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label="Tümünü seç"
                      />
                    </th>
                    <th className={cn(TH, 'w-12')}>Görsel</th>
                    <th className={cn(TH, 'min-w-[220px]')}>
                      <SortButton
                        label="Malzeme"
                        col="material"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                      />
                    </th>
                    <th className={cn(TH, 'hidden w-[160px] md:table-cell')}>
                      <SortButton
                        label="Depo"
                        col="warehouse"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                      />
                    </th>
                    <th className={cn(TH, 'hidden w-[120px] md:table-cell text-right')}>
                      <SortButton
                        label="Eldeki"
                        col="on_hand"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                        align="right"
                      />
                    </th>
                    <th className={cn(TH, 'hidden w-[120px] lg:table-cell text-right')}>
                      <SortButton
                        label="Rezerve"
                        col="reserved"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                        align="right"
                      />
                    </th>
                    <th className={cn(TH, 'w-[130px] text-right')}>
                      <SortButton
                        label="Kullanılabilir"
                        col="available"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                        align="right"
                      />
                    </th>
                    <th className={cn(TH, 'hidden w-20 lg:table-cell')}>Birim</th>
                    <th className={cn(TH, 'w-[80px] text-right')} />
                  </tr>
                </thead>
                <tbody>
                  {loading && balances.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-16 text-center text-text-muted">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                      </td>
                    </tr>
                  ) : pageSlice.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-0">
                        <div className="flex flex-col items-center px-6 py-14 text-center text-text-muted">
                          <Package className="mb-3 h-10 w-10 opacity-35" strokeWidth={1.5} />
                          <p className="text-sm font-semibold text-text-body">
                            {balances.length === 0 ? 'Bakiye kaydı yok' : 'Sonuç bulunamadı'}
                          </p>
                          <span className="mt-1 text-[13px]">
                            {balances.length === 0
                              ? 'Stok hareketi oluşturduğunuzda burada görünecektir.'
                              : 'Arama veya filtre kriterlerinizi değiştirin.'}
                          </span>
                          {balances.length === 0 ? (
                            <Link
                              href="/dashboard/stock/hareket-yeni"
                              className="mt-4 text-sm font-semibold text-primary underline"
                            >
                              Yeni stok hareketi
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pageSlice.map((r) => {
                      const isSel = selected.has(r.bal.id);
                      const initial = (r.material?.material_number ?? '?').charAt(0).toUpperCase();
                      return (
                        <tr
                          key={r.bal.id}
                          className={cn(
                            'row-hover border-t border-border-soft',
                            isSel && 'bg-primary-soft/60',
                            r.isDynamic && 'opacity-70',
                          )}
                        >
                          <td className={TD}>
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => toggleRow(r.bal.id)}
                              className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-border accent-primary"
                              aria-label={`Seç: ${r.material?.material_number ?? r.bal.id}`}
                            />
                          </td>
                          <td className={TD}>
                            <div
                              className={cn(
                                'flex h-10 w-10 items-center justify-center rounded-md border text-sm font-bold',
                                r.isDynamic
                                  ? 'border-slate-200 bg-slate-100 text-slate-500'
                                  : 'border-indigo-100 bg-primary-soft text-primary',
                              )}
                            >
                              {initial}
                            </div>
                          </td>
                          <td className={cn(TD, 'max-w-[260px]')}>
                            <Link
                              href={
                                r.material
                                  ? `/dashboard/materials/duzenle/${r.material.id}?view=true`
                                  : '#'
                              }
                              className="block"
                            >
                              <div className="font-mono text-xs font-bold text-primary">
                                {r.material?.material_number ?? r.bal.material_id.slice(0, 8)}
                              </div>
                              <div className="truncate text-[13px] font-semibold text-text-heading hover:underline">
                                {r.material?.name ?? '—'}
                              </div>
                              {r.isDynamic ? (
                                <div className="text-[11px] font-medium text-primary">
                                  Dinamik paket — stok tutulmaz
                                </div>
                              ) : null}
                            </Link>
                          </td>
                          <td className={cn(TD, 'hidden md:table-cell')}>
                            {r.warehouse ? (
                              <div className="flex items-center gap-1.5">
                                <Warehouse
                                  className="h-3.5 w-3.5 text-text-muted"
                                  strokeWidth={2}
                                  aria-hidden
                                />
                                <div className="min-w-0">
                                  <div className="truncate font-mono text-[11px] font-semibold text-text-body">
                                    {r.warehouse.code}
                                    {r.warehouse.is_default ? (
                                      <span className="ml-1 rounded bg-primary-soft px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-primary">
                                        Merkez
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="truncate text-[11px] text-text-muted">{r.warehouse.name}</div>
                                </div>
                              </div>
                            ) : (
                              <span className="font-mono text-[11px] text-text-muted">
                                {r.bal.warehouse_id?.slice(0, 8) ?? '—'}
                              </span>
                            )}
                          </td>
                          <td className={cn(TD, 'hidden md:table-cell text-right')}>
                            {r.isDynamic ? (
                              <span className="inline-block min-w-[5rem] rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[12px] font-medium tabular-nums text-slate-400 line-through">
                                {fmtQty(r.bal.on_hand_quantity)}
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  'inline-block min-w-[5rem] rounded-md px-2.5 py-1 font-mono text-[12px] font-semibold tabular-nums',
                                  r.onHand > 0
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-slate-50 text-slate-500',
                                )}
                              >
                                {fmtQty(r.bal.on_hand_quantity)}
                              </span>
                            )}
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell text-right')}>
                            {r.isDynamic ? (
                              <span className="inline-block min-w-[5rem] rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[12px] font-medium tabular-nums text-slate-400 line-through">
                                {fmtQty(r.bal.reserved_quantity)}
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  'inline-block min-w-[5rem] rounded-md px-2.5 py-1 font-mono text-[12px] font-semibold tabular-nums',
                                  r.reserved > 0 ? 'bg-amber-50 text-amber-700' : 'text-text-muted',
                                )}
                              >
                                {fmtQty(r.bal.reserved_quantity)}
                              </span>
                            )}
                          </td>
                          <td className={cn(TD, 'text-right')}>
                            {r.isDynamic ? (
                              <span className="inline-block min-w-[5rem] rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[13px] font-medium tabular-nums text-slate-400 line-through">
                                {fmtQty(r.bal.available_quantity)}
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  'inline-block min-w-[5rem] rounded-md px-2.5 py-1 font-mono text-[13px] font-bold tabular-nums',
                                  r.available > 0
                                    ? 'bg-primary-soft text-primary'
                                    : 'bg-slate-50 text-slate-500',
                                )}
                              >
                                {fmtQty(r.bal.available_quantity)}
                              </span>
                            )}
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell')}>
                            <span className="inline-flex items-center rounded-[5px] bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {r.unit?.code ?? '—'}
                            </span>
                          </td>
                          <td className={cn(TD, 'pr-4 text-right')}>
                            <div className="flex justify-end gap-1">
                              {r.material ? (
                                <Link
                                  href={`/dashboard/materials/duzenle/${r.material.id}?view=true`}
                                  title="Malzeme kartı"
                                  className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                                >
                                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                                </Link>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft px-[18px] py-3 text-[11.5px] text-text-muted">
              <span>
                {from}–{to} / {sorted.length} kayıt
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadCsv(sorted)}
                  disabled={sorted.length === 0}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-2.5 text-[11px] font-medium text-text-body transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3 w-3" aria-hidden /> Dışa aktar
                </button>
                {sorted.length > PAGE_SIZE ? (
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-soft bg-white text-sm font-semibold text-text-body transition hover:border-primary hover:text-primary disabled:opacity-40"
                    >
                      ‹
                    </button>
                    <span className="flex h-7 min-w-[28px] items-center justify-center rounded-lg border border-primary bg-primary text-xs font-semibold text-white">
                      {safePage}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safePage >= totalPages}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-soft bg-white text-sm font-semibold text-text-body transition hover:border-primary hover:text-primary disabled:opacity-40"
                    >
                      ›
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Depo parametresi bilgi notu (alt küçük not) */}
          {!multiWh ? (
            <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-white px-4 py-3 text-[12px] text-text-muted">
              <Layers className="h-4 w-4 text-primary" aria-hidden />
              <span>
                Çoklu depo kapalı — tüm bakiyeler{' '}
                <span className="font-mono text-text-body">{defaultWh?.code ?? 'merkez depo'}</span>{' '}
                üzerinde toplanır.
              </span>
              <Link
                href="/dashboard/materials/depolar"
                className="ml-auto text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
              >
                Depo yönetimi →
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-white px-4 py-3 text-[12px] text-text-muted">
              <TrendingUp className="h-4 w-4 text-emerald-600" aria-hidden />
              <span>
                Çoklu depo açık — depo filtresi ile her depo ayrı izlenebilir, depolar arası transfer
                kullanılabilir.
              </span>
              <Link
                href="/dashboard/materials/depolar"
                className="ml-auto text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
              >
                Depo yönetimi →
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Toplu aksiyon çubuğu */}
      <div
        className={cn(
          'fixed bottom-5 left-1/2 z-[100] -translate-x-1/2 items-center gap-3 rounded-[10px] bg-[#111827] px-4 py-2.5 text-white shadow-[0_8px_24px_rgba(0,0,0,0.25)]',
          selected.size > 0 ? 'flex' : 'hidden',
        )}
      >
        <span className="whitespace-nowrap text-[13px] font-semibold">{selected.size} seçili</span>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={clearSelection}
            className="rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
          >
            İptal
          </button>
          <Link
            href="/dashboard/stock/sifirlama"
            className="rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
          >
            Stok sıfırla
          </Link>
          <Link
            href="/dashboard/stock/transfer"
            className="rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
          >
            Transfer
          </Link>
        </div>
      </div>
    </MaterialsWorkspaceShell>
  );
}
