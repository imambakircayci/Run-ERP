'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';

import Link from 'next/link';
import AuthorizedImage from '@/components/ui/AuthorizedImage';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Download,
  Eye,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { materialActiveLabel, materialTypeLabel } from '@/features/materials/materialLabels';
import { listMaterials, patchMaterial } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listBalances } from '@/features/stock/services/stockApi';
import type { MaterialResponse, StockBalanceResponse, UnitOfMeasureResponse } from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 20;

const TYPE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tüm türler' },
  { value: 'raw_material', label: 'Hammadde' },
  { value: 'semi_finished', label: 'Yarı mamul' },
  { value: 'finished_good', label: 'Mamul' },
  { value: 'trading_good', label: 'Ticari mal' },
  { value: 'service', label: 'Hizmet' },
];

const STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tüm durumlar' },
  { value: 'active', label: 'Aktif' },
  { value: 'passive', label: 'Pasif' },
];

const TYPE_BADGE: Record<string, string> = {
  raw_material: 'bg-[#fff7ed] text-[#c2410c]',
  semi_finished: 'bg-[#f0f9ff] text-[#0369a1]',
  finished_good: 'bg-[#f0fdf4] text-[#166534]',
  trading_good: 'bg-[#fdf4ff] text-[#7e22ce]',
  service: 'bg-[#fff1f2] text-[#be123c]',
};

function currencySymbol(code: string): string {
  switch (code) {
    case 'TRY':
      return '₺';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    default:
      return code;
  }
}

function parseAmount(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatMoney(value: string, currency: string): string {
  const n = parseAmount(value);
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencySymbol(currency)}`;
}

function aggregateOnHand(balances: StockBalanceResponse[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const b of balances) {
    const q = parseAmount(b.on_hand_quantity);
    map.set(b.material_id, (map.get(b.material_id) ?? 0) + q);
  }
  return map;
}

function csvEscape(s: string): string {
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(rows: MaterialResponse[], unitById: Map<string, UnitOfMeasureResponse>, onHandById: Map<string, number>) {
  const header = [
    'malzeme_no',
    'ad',
    'tur',
    'birim',
    'alis',
    'satis',
    'para_birimi',
    'stok',
    'negatif_izin',
    'durum',
  ].join(',');
  const lines = rows.map((row) => {
    const u = unitById.get(row.base_unit_of_measure_id);
    const onHand = onHandById.get(row.id) ?? 0;
    const negLabel =
      row.material_type === 'service' ? '—' : row.allow_negative_stock ? 'Evet' : 'Hayır';
    return [
      csvEscape(row.material_number),
      csvEscape(row.name),
      csvEscape(materialTypeLabel(row.material_type)),
      csvEscape(u?.code ?? ''),
      csvEscape(row.purchase_price),
      csvEscape(row.sales_price),
      csvEscape(row.currency),
      csvEscape(String(onHand)),
      csvEscape(negLabel),
      csvEscape(row.is_active ? 'Aktif' : 'Pasif'),
    ].join(',');
  });
  const blob = new Blob(['\ufeff' + header + '\n' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `malzeme-listesi-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

type SortCol = 'material_number' | 'name';
type SortDir = 'asc' | 'desc';

function StockCell({
  row,
  onHand,
}: {
  row: MaterialResponse;
  onHand: number;
}) {
  if (row.material_type === 'service') {
    return <span className="text-xs text-text-muted">—</span>;
  }

  const maxLv = parseAmount(row.max_stock_level);
  const critLv = parseAmount(row.critical_stock_level);
  let pct = 0;
  if (maxLv > 0) {
    pct = Math.min(100, Math.round((onHand / maxLv) * 100));
  }

  let barColor = '#22c55e';
  let textColor = '#15803d';
  if (critLv > 0 && onHand <= critLv) {
    barColor = '#ef4444';
    textColor = '#b91c1c';
  } else if (maxLv > 0 && pct < 30) {
    barColor = '#f59e0b';
    textColor = '#b45309';
  }

  if (maxLv <= 0) {
    return (
      <span className="text-xs font-semibold tabular-nums" style={{ color: textColor }}>
        {onHand.toLocaleString('tr-TR')}
      </span>
    );
  }

  return (
    <div className="flex min-w-[100px] items-center gap-1.5">
      <div className="h-1 min-w-[40px] flex-1 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: barColor }} />
      </div>
      <span className="shrink-0 text-xs font-semibold tabular-nums whitespace-nowrap" style={{ color: textColor }}>
        {onHand.toLocaleString('tr-TR')}
      </span>
    </div>
  );
}

function PriceCell({ row }: { row: MaterialResponse }) {
  const buy = parseAmount(row.purchase_price);
  const sell = parseAmount(row.sales_price);
  const cur = row.currency;

  if (row.material_type === 'service') {
    if (sell > 0) {
      return (
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.sales_price, cur)}</span>
          <span className="text-[11px] text-text-muted">Satış</span>
        </div>
      );
    }
    return <span className="text-xs text-text-muted">—</span>;
  }

  if (buy > 0 && sell > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.purchase_price, cur)}</span>
        <span className="text-[11px] text-text-muted tabular-nums">
          {formatMoney(row.sales_price, cur)} satış
        </span>
      </div>
    );
  }
  if (buy > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.purchase_price, cur)}</span>
        <span className="text-[11px] text-text-muted">Alış</span>
      </div>
    );
  }
  if (sell > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.sales_price, cur)}</span>
        <span className="text-[11px] text-text-muted">Satış</span>
      </div>
    );
  }
  return <span className="text-xs text-text-muted">—</span>;
}

export default function MaterialsListePage() {
  const canView = true;
  const canUpdate = true;
  const [list, setList] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [onHandById, setOnHandById] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortCol, setSortCol] = useState<SortCol>('material_number');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError('');
    const [mRes, uRes, bRes] = await Promise.allSettled([
      listMaterials({ limit: 10000 }),
      listUnitsOfMeasure(),
      listBalances({ limit: 50000 }),
    ]);
    setList(mRes.status === 'fulfilled' ? mRes.value : []);
    setUnits(uRes.status === 'fulfilled' ? uRes.value : []);
    if (bRes.status === 'fulfilled') {
      setOnHandById(aggregateOnHand(bRes.value));
    } else {
      setOnHandById(new Map());
    }
    if (mRes.status === 'rejected') {
      setError('Malzeme listesi yüklenemedi.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (canView) void fetchList();
  }, [canView, fetchList]);

  const stats = useMemo(() => {
    const total = list.length;
    const active = list.filter((r) => r.is_active).length;
    const passive = total - active;
    let critical = 0;
    for (const r of list) {
      if (!r.is_active || r.material_type === 'service') continue;
      const crit = parseAmount(r.critical_stock_level);
      if (crit <= 0) continue;
      const oh = onHandById.get(r.id) ?? 0;
      if (oh <= crit) critical += 1;
    }
    return { total, active, passive, critical };
  }, [list, onHandById]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((r) => {
      const matchQ =
        !q ||
        r.material_number.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q);
      const matchType = !typeFilter || r.material_type === typeFilter;
      const matchStatus =
        !statusFilter ||
        (statusFilter === 'active' ? r.is_active : !r.is_active);
      return matchQ && matchType && matchStatus;
    });
  }, [list, query, typeFilter, statusFilter]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const va = sortCol === 'material_number' ? a.material_number : a.name;
      const vb = sortCol === 'material_number' ? b.material_number : b.name;
      const cmp = va.localeCompare(vb, 'tr', { sensitivity: 'base' });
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
  }, [query, typeFilter, statusFilter]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const sortedIds = useMemo(() => sorted.map((r) => r.id), [sorted]);
  const allFilteredSelected =
    sortedIds.length > 0 && sortedIds.every((id) => selected.has(id));
  const someFilteredSelected = sortedIds.some((id) => selected.has(id));

  useEffect(() => {
    const el = selectAllRef.current;
    if (el) {
      el.indeterminate = someFilteredSelected && !allFilteredSelected;
    }
  }, [someFilteredSelected, allFilteredSelected]);

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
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

  async function handleBulkPassive() {
    if (!canUpdate || bulkBusy) return;
    const ids = Array.from(selected).filter((id) => list.find((m) => m.id === id)?.is_active);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setError('');
    try {
      await Promise.all(ids.map((id) => patchMaterial(id, { is_active: false })));
      setSelected(new Set());
      await fetchList();
    } catch {
      setError('Toplu pasife alma tamamlanamadı.');
    } finally {
      setBulkBusy(false);
    }
  }

  function clearSelection() {
    setSelected(new Set());
  }

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
      </div>
    );
  }

  const from = sorted.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, sorted.length);

  return (
    <div className="min-h-[calc(100vh-4rem)] pb-24">
      <header className="sticky top-0 z-30 border-b border-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[52px] max-w-[1600px] items-center gap-3 px-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">Malzeme yönetimi</p>
            <h1 className="truncate font-display text-[17px] font-bold text-text-heading">Malzeme listesi</h1>
          </div>
          <button
            type="button"
            onClick={() => void fetchList()}
            disabled={loading}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-white px-3.5 text-[13px] font-semibold text-text-body shadow-sm transition hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={cn('h-[13px] w-[13px]', loading && 'animate-spin')} />
            Yenile
          </button>
          <Link
            href="/dashboard/materials/toplu-aktarim"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-white px-3.5 text-[13px] font-semibold text-text-body shadow-sm transition hover:bg-slate-100"
          >
            <FileSpreadsheet className="h-[13px] w-[13px]" strokeWidth={2.3} />
            Toplu yükle
          </Link>
          <Link
            href="/dashboard/materials/yeni"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] bg-primary px-3.5 text-[13px] font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-md"
          >
            <Plus className="h-[13px] w-[13px]" strokeWidth={2.3} />
            Yeni malzeme
          </Link>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1600px] flex-col gap-3.5 px-4 py-5 sm:px-6">
        {error ? (
          <div className="rounded-lg border border-error/30 bg-error/10 px-4 py-2 text-sm text-error">{error}</div>
        ) : null}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-white px-[18px] py-3.5 shadow-sm">
            <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft">
              <Package className="h-[18px] w-[18px] text-primary" strokeWidth={2} />
            </div>
            <div>
              <div className="font-mono text-[22px] font-semibold leading-none text-text-heading">{stats.total}</div>
              <div className="mt-0.5 text-[11px] text-text-muted">Toplam malzeme</div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-white px-[18px] py-3.5 shadow-sm">
            <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--success-light)]">
              <CheckCircle2 className="h-[18px] w-[18px] text-[#22c55e]" strokeWidth={2} />
            </div>
            <div>
              <div className="font-mono text-[22px] font-semibold leading-none text-emerald-700">{stats.active}</div>
              <div className="mt-0.5 text-[11px] text-text-muted">Aktif</div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-white px-[18px] py-3.5 shadow-sm">
            <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--danger-light)]">
              <AlertTriangle className="h-[18px] w-[18px] text-[#ef4444]" strokeWidth={2} />
            </div>
            <div>
              <div className="font-mono text-[22px] font-semibold leading-none text-red-700">{stats.critical}</div>
              <div className="mt-0.5 text-[11px] text-text-muted">Kritik stok</div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-white px-[18px] py-3.5 shadow-sm">
            <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--warning-light)]">
              <CircleDashed className="h-[18px] w-[18px] text-[#f59e0b]" strokeWidth={2} />
            </div>
            <div>
              <div className="font-mono text-[22px] font-semibold leading-none text-amber-700">{stats.passive}</div>
              <div className="mt-0.5 text-[11px] text-text-muted">Pasif</div>
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-[var(--radius-lg)] border border-border bg-white px-4 py-3 shadow-sm">
          <div className="flex min-h-9 min-w-[200px] flex-1 items-center gap-2 rounded-[var(--radius-md)] border border-border bg-slate-100 px-2.5 shadow-inner transition focus-within:border-primary focus-within:bg-white focus-within:ring-4 focus-within:ring-primary/12">
            <Search className="h-3.5 w-3.5 shrink-0 text-text-muted" strokeWidth={2} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Malzeme no, ad veya açıklama ara…"
              className="min-w-0 flex-1 border-0 bg-transparent py-2 text-[13px] text-text-heading outline-none placeholder:text-text-muted"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-9 cursor-pointer rounded-[var(--radius-md)] border border-border bg-slate-100 pr-7 pl-2.5 text-[13px] text-text-body outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/12"
            style={{
              appearance: 'none',
              backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 8px center',
            }}
          >
            {TYPE_FILTER_OPTIONS.map((o) => (
              <option key={o.value || 'all'} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 cursor-pointer rounded-[var(--radius-md)] border border-border bg-slate-100 pr-7 pl-2.5 text-[13px] text-text-body outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/12"
            style={{
              appearance: 'none',
              backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 8px center',
            }}
          >
            {STATUS_FILTER_OPTIONS.map((o) => (
              <option key={o.value || 'all-s'} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-xs text-text-muted">{sorted.length} kayıt</span>
            <div className="flex overflow-hidden rounded-[var(--radius-md)] border border-border bg-slate-100">
              <button
                type="button"
                title="Tablo görünümü"
                className="flex h-8 w-8 items-center justify-center bg-primary text-white"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Kart görünümü (yakında)"
                disabled
                className="flex h-8 w-8 items-center justify-center text-text-muted opacity-50"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Table card */}
        <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50 px-[18px] py-3">
            <p className="text-xs text-text-muted">
              <strong className="text-text-heading">{sorted.length}</strong> malzeme listeleniyor
            </p>
            <button
              type="button"
              onClick={() => downloadCsv(sorted, unitById, onHandById)}
              disabled={sorted.length === 0}
              className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-transparent px-2 text-xs font-semibold text-text-muted transition hover:bg-slate-100 hover:text-text-body disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Dışa aktar
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50">
                  <th className="w-10 px-3.5 py-2.5">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      disabled={sortedIds.length === 0}
                      className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-[#dde3ed] accent-primary disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Tümünü seç"
                    />
                  </th>
                  <th className="w-12 px-2 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted">
                    Görsel
                  </th>
                  <th className="w-[110px] px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('material_number')}
                      className={cn(
                        'flex items-center text-[11px] font-bold uppercase tracking-wide transition hover:text-text-heading',
                        sortCol === 'material_number' ? 'text-primary' : 'text-text-muted',
                      )}
                    >
                      Malzeme no
                      <span className="ml-1 inline-flex flex-col gap-px">
                        {sortCol === 'material_number' ? (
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
                  </th>
                  <th className="min-w-[200px] px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className={cn(
                        'flex items-center text-[11px] font-bold uppercase tracking-wide transition hover:text-text-heading',
                        sortCol === 'name' ? 'text-primary' : 'text-text-muted',
                      )}
                    >
                      Ad
                      <span className="ml-1 inline-flex flex-col gap-px">
                        {sortCol === 'name' ? (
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
                  </th>
                  <th className="hidden w-[120px] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted md:table-cell">
                    Tür
                  </th>
                  <th className="hidden w-20 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted lg:table-cell">
                    Birim
                  </th>
                  <th className="hidden w-[150px] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted lg:table-cell">
                    Alış / Satış
                  </th>
                  <th className="hidden w-[110px] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted md:table-cell">
                    Stok
                  </th>
                  <th className="hidden w-[100px] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted md:table-cell">
                    Eksi izin
                  </th>
                  <th className="w-20 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted">
                    Durum
                  </th>
                  <th className="w-[90px] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-muted">
                    İşlem
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-14 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : pageSlice.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-0">
                      <div className="flex flex-col items-center px-6 py-14 text-center text-text-muted">
                        <Package className="mb-3 h-10 w-10 opacity-35" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-text-body">Sonuç bulunamadı</p>
                        <span className="mt-1 text-[13px]">Arama veya filtre kriterlerinizi değiştirin.</span>
                        {list.length === 0 ? (
                          <Link
                            href="/dashboard/materials/yeni"
                            className="mt-4 text-sm font-semibold text-primary underline"
                          >
                            Yeni malzeme oluşturun
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ) : (
                  pageSlice.map((row) => {
                    const u = unitById.get(row.base_unit_of_measure_id);
                    const onHand = onHandById.get(row.id) ?? 0;
                    const isSel = selected.has(row.id);
                    const badgeCls = TYPE_BADGE[row.material_type] ?? 'bg-slate-100 text-slate-700';
                    return (
                      <tr
                        key={row.id}
                        className={cn(
                          'border-t border-[#f0f2f6] transition hover:bg-[#f8f9fb]',
                          isSel && 'bg-primary-soft/60',
                        )}
                      >
                        <td className="px-3.5 py-2.5 align-middle">
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleRow(row.id)}
                            className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-[#dde3ed] accent-primary"
                            aria-label={`Seç: ${row.material_number}`}
                          />
                        </td>
                        <td className="px-2 py-2.5 align-middle">
                          <div className="h-10 w-10 overflow-hidden rounded-md border border-[#e5e7eb] bg-[#f8fafc]">
                            {row.thumbnail_url ? (
                              <AuthorizedImage
                                src={row.thumbnail_url}
                                alt={`${row.name} küçük görsel`}
                                width={40}
                                height={40}
                                className="h-10 w-10 object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-text-muted">
                                <Package className="h-4 w-4" strokeWidth={1.8} />
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 align-middle">
                          <span className="font-mono text-xs font-bold text-primary">{row.material_number}</span>
                        </td>
                        <td className="max-w-[240px] px-3.5 py-2.5 align-middle">
                          <div className="truncate text-[13px] font-semibold text-text-heading">{row.name}</div>
                          {row.description ? (
                            <div className="truncate text-[11px] text-text-muted">{row.description}</div>
                          ) : null}
                        </td>
                        <td className="hidden px-3.5 py-2.5 align-middle md:table-cell">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-semibold',
                              badgeCls,
                            )}
                          >
                            {materialTypeLabel(row.material_type)}
                          </span>
                        </td>
                        <td className="hidden px-3.5 py-2.5 align-middle text-xs font-semibold text-text-body lg:table-cell">
                          {u?.code ?? '—'}
                        </td>
                        <td className="hidden px-3.5 py-2.5 align-middle lg:table-cell">
                          <PriceCell row={row} />
                        </td>
                        <td className="hidden px-3.5 py-2.5 align-middle md:table-cell">
                          <StockCell row={row} onHand={onHand} />
                        </td>
                        <td className="hidden px-3.5 py-2.5 align-middle md:table-cell">
                          {row.material_type === 'service' ? (
                            <span className="text-xs text-text-muted">—</span>
                          ) : (
                            <span
                              className={cn(
                                'inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                row.allow_negative_stock ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-600',
                              )}
                            >
                              {row.allow_negative_stock ? 'Evet' : 'Hayır'}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 align-middle">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                              row.is_active ? 'bg-[#f0fdf4] text-[#15803d]' : 'bg-[#fef2f2] text-[#b91c1c]',
                            )}
                          >
                            <span
                              className={cn(
                                'h-[5px] w-[5px] shrink-0 rounded-full',
                                row.is_active ? 'bg-[#15803d]' : 'bg-[#b91c1c]',
                              )}
                            />
                            {materialActiveLabel(row.is_active)}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 align-middle">
                          <div className="flex gap-1">
                            <Link
                              href={`/dashboard/materials/duzenle/${row.id}?view=true`}
                              title="Görüntüle"
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#dde3ed] bg-white text-text-muted transition hover:border-primary hover:bg-primary-soft hover:text-primary"
                            >
                              <Eye className="h-[13px] w-[13px]" />
                            </Link>
                            {canUpdate ? (
                              <Link
                                href={`/dashboard/materials/duzenle/${row.id}`}
                                title="Düzenle"
                                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#dde3ed] bg-white text-text-muted transition hover:border-primary hover:bg-primary-soft hover:text-primary"
                              >
                                <Pencil className="h-[13px] w-[13px]" />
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

          {sorted.length > PAGE_SIZE ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#dde3ed] px-4 py-2.5 text-xs text-text-muted">
              <span>
                {from}–{to} / {sorted.length} kayıt
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-[#dde3ed] bg-white text-sm font-semibold text-text-body transition hover:border-primary hover:text-primary disabled:opacity-40"
                >
                  ‹
                </button>
                <span className="flex h-7 min-w-[28px] items-center justify-center rounded-md border border-primary bg-primary text-xs font-semibold text-white">
                  {safePage}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-[#dde3ed] bg-white text-sm font-semibold text-text-body transition hover:border-primary hover:text-primary disabled:opacity-40"
                >
                  ›
                </button>
              </div>
            </div>
          ) : sorted.length > 0 ? (
            <div className="border-t border-[#dde3ed] px-4 py-2.5 text-xs text-text-muted">
              {from}–{to} / {sorted.length} kayıt
            </div>
          ) : null}
        </div>
      </main>

      {/* Bulk bar */}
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
          {canUpdate ? (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkPassive()}
              className="rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-50"
            >
              {bulkBusy ? '…' : 'Pasife al'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
