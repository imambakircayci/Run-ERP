'use client';

/**
 * RUN ERP — Stok Hareket Listesi
 *
 * Malzeme Listesi (`/dashboard/materials/liste`) tasarım diliyle birebir:
 * page-banner hero + 4'lü KPI grid + hızlı eylemler paneli + tablo kartı
 * (toolbar · sekme · tablo · footer). Hızlı eylemler panelinde stok
 * süreç butonları yer alır: Stok hareketi, Stok sıfırlama, Malzeme
 * transferi, Depolar arası transfer, Mal kabul.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import Link from 'next/link';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowRightLeft,
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileSpreadsheet,
  Filter,
  Loader2,
  Package,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  Search,
  Warehouse,
} from 'lucide-react';

import { MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import {
  getTenantStockSettings,
  listMovementTypes,
  listMovements,
} from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type {
  MaterialResponse,
  MovementTypeInfo,
  StockMovementResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 20;

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type ListTab = 'all' | 'in' | 'out' | 'reversed';
type SortCol = 'date' | 'material' | 'warehouse' | 'qty' | 'type';
type SortDir = 'asc' | 'desc';

function parseAmount(value: string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function fmtSignedQty(v: string): string {
  const n = parseAmount(v);
  const abs = Math.abs(n).toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  return `${n >= 0 ? '+' : '−'}${abs}`;
}

function fmtDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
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

/* -------------------------- Hızlı aksiyon butonları -------------------------- */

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
  mov: StockMovementResponse;
  material: MaterialResponse | undefined;
  warehouse: WarehouseResponse | undefined;
  unit: UnitOfMeasureResponse | undefined;
  qty: number;
  isReversed: boolean;
  dateMs: number;
};

export default function StockHareketlerPage() {
  const canView = true;

  const [movements, setMovements] = useState<StockMovementResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [movTypes, setMovTypes] = useState<MovementTypeInfo[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [multiWh, setMultiWh] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Sunucu tarafı filtreler (API parametresi)
  const [filterMaterialId, setFilterMaterialId] = useState('');
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [filterMovType, setFilterMovType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // İstemci tarafı
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<ListTab>('all');
  const [sortCol, setSortCol] = useState<SortCol>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [page, setPage] = useState(1);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const whById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);

  const loadLists = useCallback(async () => {
    try {
      const [m, u, t] = await Promise.all([
        listMaterials({ limit: 10000 }),
        listUnitsOfMeasure(),
        listMovementTypes(),
      ]);
      setMaterials(m);
      setUnits(u);
      setMovTypes(t);
      try {
        const [settings, whs] = await Promise.all([getTenantStockSettings(), listWarehouses(false)]);
        setMultiWh(settings.stock_multi_warehouse_enabled);
        setWarehouses(whs);
      } catch {
        setMultiWh(false);
        setWarehouses([]);
      }
    } catch {
      /* yoksay */
    }
  }, []);

  const fetchMovements = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listMovements({
        material_id: filterMaterialId || undefined,
        warehouse_id: multiWh && filterWarehouseId ? filterWarehouseId : undefined,
        movement_type: filterMovType || undefined,
        date_from: dateFrom ? new Date(dateFrom).toISOString() : undefined,
        date_to: dateTo ? new Date(dateTo).toISOString() : undefined,
        limit: 500,
      });
      setMovements(rows);
    } catch {
      setMovements([]);
      setError('Hareketler yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [filterMaterialId, filterWarehouseId, filterMovType, dateFrom, dateTo, multiWh]);

  useEffect(() => {
    if (canView) void loadLists();
  }, [canView, loadLists]);

  useEffect(() => {
    if (canView) void fetchMovements();
  }, [canView, fetchMovements]);

  const sortedMovTypes = useMemo(
    () => [...movTypes].sort((a, b) => a.code.localeCompare(b.code)),
    [movTypes],
  );

  /** Tablo için zenginleştirilmiş satırlar */
  const derivedAll: DerivedRow[] = useMemo(() => {
    return movements.map((mov) => {
      const material = matById.get(mov.material_id);
      const warehouse = whById.get(mov.warehouse_id);
      const unit = unitById.get(mov.unit_of_measure_id);
      const qty = parseAmount(mov.quantity);
      const isReversed = Boolean(mov.reversed_movement_id);
      const dateMs = (() => {
        const t = new Date(mov.movement_date).getTime();
        return Number.isFinite(t) ? t : 0;
      })();
      return { mov, material, warehouse, unit, qty, isReversed, dateMs };
    });
  }, [movements, matById, whById, unitById]);

  /** Arama (sekme sayımları bunun üzerinden gider) */
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return derivedAll;
    return derivedAll.filter((r) => {
      const m = r.material;
      const w = r.warehouse;
      return (
        (m?.material_number ?? '').toLowerCase().includes(q) ||
        (m?.name ?? '').toLowerCase().includes(q) ||
        (w?.code ?? '').toLowerCase().includes(q) ||
        (w?.name ?? '').toLowerCase().includes(q) ||
        (r.mov.movement_type ?? '').toLowerCase().includes(q) ||
        (r.mov.movement_type_label_tr ?? '').toLowerCase().includes(q) ||
        (r.mov.note ?? '').toLowerCase().includes(q) ||
        (r.mov.reference_type ?? '').toLowerCase().includes(q) ||
        (r.mov.created_by_display ?? '').toLowerCase().includes(q)
      );
    });
  }, [derivedAll, query]);

  const tabCounts = useMemo(() => {
    let inn = 0;
    let out = 0;
    let reversed = 0;
    for (const r of base) {
      if (r.qty >= 0) inn += 1;
      else out += 1;
      if (r.isReversed) reversed += 1;
    }
    return { all: base.length, in: inn, out, reversed };
  }, [base]);

  const filtered = useMemo(() => {
    return base.filter((r) => {
      if (tab === 'in') return r.qty >= 0;
      if (tab === 'out') return r.qty < 0;
      if (tab === 'reversed') return r.isReversed;
      return true;
    });
  }, [base, tab]);

  const stats = useMemo(() => {
    let inn = 0;
    let out = 0;
    let totalIn = 0;
    let totalOut = 0;
    let reversed = 0;
    for (const r of derivedAll) {
      if (r.qty >= 0) {
        inn += 1;
        totalIn += r.qty;
      } else {
        out += 1;
        totalOut += -r.qty;
      }
      if (r.isReversed) reversed += 1;
    }
    return { count: derivedAll.length, inn, out, totalIn, totalOut, reversed };
  }, [derivedAll]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case 'date':
          cmp = a.dateMs - b.dateMs;
          break;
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
        case 'qty':
          cmp = a.qty - b.qty;
          break;
        case 'type':
          cmp = a.mov.movement_type.localeCompare(b.mov.movement_type, 'tr', { sensitivity: 'base' });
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
  }, [query, tab, filterMaterialId, filterWarehouseId, filterMovType, dateFrom, dateTo]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir(col === 'date' || col === 'qty' ? 'desc' : 'asc');
    }
  }

  function resetFilters() {
    setFilterMaterialId('');
    setFilterWarehouseId('');
    setFilterMovType('');
    setDateFrom('');
    setDateTo('');
    setQuery('');
    setTab('all');
  }

  function downloadCsv(rows: DerivedRow[]) {
    const header = [
      'tarih',
      'tur',
      'tur_aciklamasi',
      'malzeme_no',
      'malzeme',
      'depo',
      'miktar',
      'birim',
      'referans',
      'islem_yapan',
      'not',
    ].join(',');
    const lines = rows.map((r) => {
      return [
        csvEscape(r.mov.movement_date),
        csvEscape(r.mov.movement_type),
        csvEscape(r.mov.movement_type_label_tr ?? ''),
        csvEscape(r.material?.material_number ?? ''),
        csvEscape(r.material?.name ?? ''),
        csvEscape(r.warehouse ? `${r.warehouse.code} — ${r.warehouse.name}` : ''),
        csvEscape(r.mov.quantity),
        csvEscape(r.unit?.code ?? ''),
        csvEscape(
          [r.mov.reference_type, r.mov.reversed_movement_id ? `ters:${r.mov.reversed_movement_id.slice(0, 8)}` : '']
            .filter(Boolean)
            .join(' / '),
        ),
        csvEscape(r.mov.created_by_display ?? ''),
        csvEscape(r.mov.note ?? ''),
      ].join(',');
    });
    const blob = new Blob(['﻿' + header + '\n' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stok-hareketleri-${new Date().toISOString().slice(0, 10)}.csv`;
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
    { key: 'in', label: 'Giriş', count: tabCounts.in },
    { key: 'out', label: 'Çıkış', count: tabCounts.out },
    { key: 'reversed', label: 'Tersine alınan', count: tabCounts.reversed },
  ];

  const hasAnyFilter =
    !!query ||
    !!filterMaterialId ||
    !!filterWarehouseId ||
    !!filterMovType ||
    !!dateFrom ||
    !!dateTo ||
    tab !== 'all';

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
              <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Stok hareketleri</h1>
              <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
                Giriş, çıkış, sıfırlama, transfer ve mal kabul kayıtlarını tek listede izleyin; tarih,
                malzeme, depo ve hareket türüne göre süzün, dışa aktarın veya satırdan ilgili belgeye gidin.
              </p>
              <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
                <span className="ml-auto text-white/70">
                  {stats.count} kayıt · {stats.inn} giriş · {stats.out} çıkış
                  {stats.reversed > 0 ? ` · ${stats.reversed} ters alınan` : ''}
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
              label="Toplam hareket"
              value={String(stats.count)}
              sub={`${stats.inn} giriş · ${stats.out} çıkış`}
            />
            <KpiCard
              label="Toplam giriş"
              value={stats.totalIn.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              sub={`${stats.inn} satır`}
              accent="success"
            />
            <KpiCard
              label="Toplam çıkış"
              value={stats.totalOut.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              sub={`${stats.out} satır`}
              accent="warning"
            />
            <KpiCard
              label="Tersine alınan"
              value={String(stats.reversed)}
              sub="Geri çevrilen kayıtlar"
              accent={stats.reversed > 0 ? 'danger' : undefined}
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

          {/* Filtre paneli */}
          <div className="rounded-[14px] border border-border bg-white p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-text-muted" aria-hidden />
              <strong className="text-[12.5px] font-semibold text-text-heading">Filtreler</strong>
              <span className="text-[11px] text-text-muted">
                {!multiWh ? 'Çoklu depo kapalı — depo filtresi API’ye gönderilmez' : 'API parametreleri'}
              </span>
              {hasAnyFilter ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 text-[11px] font-medium text-text-body transition hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden /> Temizle
                </button>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <label className="block text-[10.5px] font-bold uppercase tracking-[0.07em] text-text-muted">
                  Depo
                </label>
                <select
                  value={filterWarehouseId}
                  onChange={(e) => setFilterWarehouseId(e.target.value)}
                  disabled={!multiWh || warehouses.length === 0}
                  className="h-9 w-full rounded-lg border border-border bg-slate-50 px-2.5 text-xs text-text-heading outline-none focus:border-primary disabled:opacity-50"
                >
                  <option value="">{multiWh ? 'Tüm depolar' : 'Tek depo modu'}</option>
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
              <div className="space-y-1">
                <label className="block text-[10.5px] font-bold uppercase tracking-[0.07em] text-text-muted">
                  Malzeme
                </label>
                <select
                  value={filterMaterialId}
                  onChange={(e) => setFilterMaterialId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-slate-50 px-2.5 text-xs text-text-heading outline-none focus:border-primary"
                >
                  <option value="">Tüm malzemeler</option>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.material_number} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] font-bold uppercase tracking-[0.07em] text-text-muted">
                  Hareket türü
                </label>
                <select
                  value={filterMovType}
                  onChange={(e) => setFilterMovType(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-slate-50 px-2.5 text-xs text-text-heading outline-none focus:border-primary"
                >
                  <option value="">Tümü</option>
                  {sortedMovTypes.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] font-bold uppercase tracking-[0.07em] text-text-muted">
                  Tarih başlangıç
                </label>
                <input
                  type="datetime-local"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-slate-50 px-2.5 text-xs text-text-heading outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] font-bold uppercase tracking-[0.07em] text-text-muted">
                  Tarih bitiş
                </label>
                <input
                  type="datetime-local"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-slate-50 px-2.5 text-xs text-text-heading outline-none focus:border-primary"
                />
              </div>
            </div>
          </div>

          {/* Tablo kartı */}
          <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
              <strong className="text-sm text-text-heading">Hareket listesi</strong>
              <span className="font-mono text-[11px] text-text-muted">{sorted.length} kayıt</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="relative w-[260px]">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                    aria-hidden
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Malzeme, depo, tür, not veya işlem yapan ara…"
                    className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void fetchMovements()}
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
                    <th className={cn(TH, 'w-[150px]')}>
                      <SortButton
                        label="Tarih"
                        col="date"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                      />
                    </th>
                    <th className={cn(TH, 'w-[120px]')}>
                      <SortButton
                        label="Tür"
                        col="type"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                      />
                    </th>
                    <th className={cn(TH, 'hidden min-w-[180px] lg:table-cell')}>Tür açıklaması</th>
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
                    <th className={cn(TH, 'w-[140px] text-right')}>
                      <SortButton
                        label="Miktar"
                        col="qty"
                        sortCol={sortCol}
                        sortDir={sortDir}
                        onToggle={toggleSort}
                        align="right"
                      />
                    </th>
                    <th className={cn(TH, 'hidden w-20 lg:table-cell')}>Birim</th>
                    <th className={cn(TH, 'hidden w-[140px] xl:table-cell')}>Referans</th>
                    <th className={cn(TH, 'hidden w-[160px] xl:table-cell')}>İşlemi yapan</th>
                    <th className={cn(TH, 'hidden min-w-[160px] xl:table-cell')}>Not</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && movements.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-16 text-center text-text-muted">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                      </td>
                    </tr>
                  ) : pageSlice.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-0">
                        <div className="flex flex-col items-center px-6 py-14 text-center text-text-muted">
                          <Package className="mb-3 h-10 w-10 opacity-35" strokeWidth={1.5} />
                          <p className="text-sm font-semibold text-text-body">
                            {movements.length === 0 ? 'Hareket kaydı yok' : 'Sonuç bulunamadı'}
                          </p>
                          <span className="mt-1 text-[13px]">
                            {movements.length === 0
                              ? 'Stok hareketi oluşturduğunuzda burada görünecektir.'
                              : 'Arama veya filtre kriterlerinizi değiştirin.'}
                          </span>
                          {movements.length === 0 ? (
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
                      const isIn = r.qty >= 0;
                      const QtyIcon = isIn ? ArrowUpCircle : ArrowDownCircle;
                      return (
                        <tr key={r.mov.id} className={cn('row-hover border-t border-border-soft')}>
                          <td className={cn(TD, 'whitespace-nowrap font-mono text-[11.5px] text-text-body')}>
                            {fmtDate(r.mov.movement_date)}
                          </td>
                          <td className={TD}>
                            <span
                              className={cn(
                                'inline-flex items-center rounded-[5px] px-2 py-0.5 font-mono text-[11px] font-semibold',
                                isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
                              )}
                            >
                              {r.mov.movement_type}
                            </span>
                            {r.isReversed ? (
                              <span className="ml-1 inline-flex items-center rounded-[5px] bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                ters
                              </span>
                            ) : null}
                          </td>
                          <td className={cn(TD, 'hidden text-[12px] text-text-body lg:table-cell')}>
                            <span className="line-clamp-2">{r.mov.movement_type_label_tr ?? '—'}</span>
                          </td>
                          <td className={cn(TD, 'max-w-[260px]')}>
                            {r.material ? (
                              <Link
                                href={`/dashboard/materials/duzenle/${r.material.id}?view=true`}
                                className="block hover:opacity-90"
                              >
                                <div className="font-mono text-xs font-bold text-primary">
                                  {r.material.material_number}
                                </div>
                                <div className="truncate text-[13px] font-semibold text-text-heading">
                                  {r.material.name}
                                </div>
                              </Link>
                            ) : (
                              <span className="font-mono text-[11px] text-text-muted">
                                {r.mov.material_id.slice(0, 8)}…
                              </span>
                            )}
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
                                {r.mov.warehouse_id?.slice(0, 8) ?? '—'}
                              </span>
                            )}
                          </td>
                          <td className={cn(TD, 'text-right')}>
                            <span
                              className={cn(
                                'inline-flex min-w-[6rem] items-center justify-end gap-1 rounded-md px-2.5 py-1 font-mono text-[12.5px] font-semibold tabular-nums',
                                isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
                              )}
                            >
                              <QtyIcon className="h-3.5 w-3.5" aria-hidden />
                              {fmtSignedQty(r.mov.quantity)}
                            </span>
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell')}>
                            <span className="inline-flex items-center rounded-[5px] bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {r.unit?.code ?? '—'}
                            </span>
                          </td>
                          <td className={cn(TD, 'hidden text-[11.5px] text-text-muted xl:table-cell')}>
                            {r.mov.reference_type ? (
                              <span className="font-mono">{r.mov.reference_type}</span>
                            ) : (
                              '—'
                            )}
                            {r.mov.reversed_movement_id ? (
                              <div className="font-mono text-[10.5px] text-amber-700">
                                ters: {r.mov.reversed_movement_id.slice(0, 8)}…
                              </div>
                            ) : null}
                          </td>
                          <td className={cn(TD, 'hidden text-[12px] text-text-body xl:table-cell')}>
                            <span className="block max-w-[160px] truncate">
                              {r.mov.created_by_display ?? '—'}
                            </span>
                          </td>
                          <td className={cn(TD, 'hidden xl:table-cell')}>
                            <span className="block max-w-[180px] truncate text-[12px] text-text-muted">
                              {r.mov.note ?? '—'}
                            </span>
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
        </div>
      </div>
    </MaterialsWorkspaceShell>
  );
}
