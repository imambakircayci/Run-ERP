'use client';

/**
 * RUN ERP — Malzeme Listesi
 *
 * Satış "Teklif Listesi" (`SalesQuoteListScreen`) tasarım diliyle birebir:
 * page-banner hero + 4'lü KPI grid + hızlı eylemler paneli + tablo kartı
 * (toolbar · sekme · tablo · footer). Veri gerçek API'den (`listMaterials`,
 * `listUnitsOfMeasure`, `listBalances`) beslenir.
 *
 * "Yeni malzeme" ve "Toplu malzeme" aksiyonları (eski sidebar butonları)
 * artık bu ekranın hızlı eylemler panelinde yer alır.
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';

import Link from 'next/link';
import AuthorizedImage from '@/components/ui/AuthorizedImage';
import {
  ArrowRight,
  Barcode,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Filter,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { materialActiveLabel, materialTypeLabel, procurementTypeLabel } from '@/features/materials/materialLabels';
import { MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { listMaterials, patchMaterial } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listBalances } from '@/features/stock/services/stockApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { MaterialResponse, StockBalanceResponse, UnitOfMeasureResponse } from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 20;

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type ListTab = 'all' | 'active' | 'passive' | 'critical';

const TYPE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tüm türler' },
  { value: 'raw_material', label: 'Hammadde' },
  { value: 'semi_finished', label: 'Yarı mamul' },
  { value: 'finished_good', label: 'Mamul' },
  { value: 'trading_good', label: 'Ticari mal' },
  { value: 'service', label: 'Hizmet' },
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

function isCritical(row: MaterialResponse, onHand: number): boolean {
  if (!row.is_active || row.material_type === 'service') return false;
  const crit = parseAmount(row.critical_stock_level);
  if (crit <= 0) return false;
  return onHand <= crit;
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
  const blob = new Blob(['﻿' + header + '\n' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `malzeme-listesi-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

type SortCol = 'material_number' | 'name';
type SortDir = 'asc' | 'desc';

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
  accent?: 'danger' | 'success';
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
                : 'linear-gradient(180deg,var(--primary-glow),var(--primary))',
        }}
      />
      <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em] text-text-muted">{label}</div>
      <div
        className={cn(
          'font-mono text-[22px] font-semibold tracking-[-0.01em]',
          accent === 'danger' ? 'text-error' : accent === 'success' ? 'text-emerald-700' : 'text-text-heading',
        )}
      >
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

/* ----------------------------- Hücreler ----------------------------- */

function StockCell({ row, onHand }: { row: MaterialResponse; onHand: number }) {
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
      <span className="font-mono text-xs font-semibold tabular-nums" style={{ color: textColor }}>
        {onHand.toLocaleString('tr-TR')}
      </span>
    );
  }

  return (
    <div className="flex min-w-[100px] items-center gap-1.5">
      <div className="h-1 min-w-[40px] flex-1 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: barColor }} />
      </div>
      <span className="shrink-0 font-mono text-xs font-semibold tabular-nums whitespace-nowrap" style={{ color: textColor }}>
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
          <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.sales_price, cur)}</span>
          <span className="text-[11px] text-text-muted">Satış</span>
        </div>
      );
    }
    return <span className="text-xs text-text-muted">—</span>;
  }

  if (buy > 0 && sell > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.purchase_price, cur)}</span>
        <span className="font-mono text-[11px] text-text-muted tabular-nums">{formatMoney(row.sales_price, cur)} satış</span>
      </div>
    );
  }
  if (buy > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.purchase_price, cur)}</span>
        <span className="text-[11px] text-text-muted">Alış</span>
      </div>
    );
  }
  if (sell > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.sales_price, cur)}</span>
        <span className="text-[11px] text-text-muted">Satış</span>
      </div>
    );
  }
  return <span className="text-xs text-text-muted">—</span>;
}

const TH = 'px-3.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.08em] text-text-muted border-b border-border-soft whitespace-nowrap';
const TD = 'px-3.5 py-3 align-middle';

function SortButton({
  label,
  col,
  sortCol,
  sortDir,
  onToggle,
}: {
  label: string;
  col: SortCol;
  sortCol: SortCol;
  sortDir: SortDir;
  onToggle: (col: SortCol) => void;
}) {
  const active = sortCol === col;
  return (
    <button
      type="button"
      onClick={() => onToggle(col)}
      className={cn(
        'flex items-center text-[10px] font-bold uppercase tracking-[0.08em] transition hover:text-text-heading',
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

/* ------------------------------ Ekran ------------------------------- */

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
  const [tab, setTab] = useState<ListTab>('all');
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

  /** query + tür filtresi uygulanmış taban set (sekme sayımları bunun üzerinden). */
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((r) => {
      const matchQ =
        !q ||
        r.material_number.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q);
      const matchType = !typeFilter || r.material_type === typeFilter;
      return matchQ && matchType;
    });
  }, [list, query, typeFilter]);

  const tabCounts = useMemo(() => {
    let active = 0;
    let passive = 0;
    let critical = 0;
    for (const r of base) {
      if (r.is_active) active += 1;
      else passive += 1;
      if (isCritical(r, onHandById.get(r.id) ?? 0)) critical += 1;
    }
    return { all: base.length, active, passive, critical };
  }, [base, onHandById]);

  const filtered = useMemo(() => {
    return base.filter((r) => {
      if (tab === 'active') return r.is_active;
      if (tab === 'passive') return !r.is_active;
      if (tab === 'critical') return isCritical(r, onHandById.get(r.id) ?? 0);
      return true;
    });
  }, [base, tab, onHandById]);

  const stats = useMemo(() => {
    const total = list.length;
    const active = list.filter((r) => r.is_active).length;
    const passive = total - active;
    let critical = 0;
    for (const r of list) {
      if (isCritical(r, onHandById.get(r.id) ?? 0)) critical += 1;
    }
    return { total, active, passive, critical };
  }, [list, onHandById]);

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
  }, [query, typeFilter, tab]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const sortedIds = useMemo(() => sorted.map((r) => r.id), [sorted]);
  const allFilteredSelected = sortedIds.length > 0 && sortedIds.every((id) => selected.has(id));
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
        Bu sayfa şu anda kullanılamıyor.
      </div>
    );
  }

  const from = sorted.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, sorted.length);

  const tabs: { key: ListTab; label: string; count: number }[] = [
    { key: 'all', label: 'Tümü', count: tabCounts.all },
    { key: 'active', label: 'Aktif', count: tabCounts.active },
    { key: 'passive', label: 'Pasif', count: tabCounts.passive },
    { key: 'critical', label: 'Kritik stok', count: tabCounts.critical },
  ];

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
              <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Malzemeler</h1>
              <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
                Tüm malzemeleri tek listede izleyin; fiyat, stok ve durumlarını süzün, satırdan malzeme kartını açın
                veya toplu aksiyon uygulayın.
              </p>
              <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
                <span className="ml-auto text-white/70">
                  {stats.total} malzeme · {stats.active} aktif · {stats.critical} kritik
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
              label="Toplam malzeme"
              value={String(stats.total)}
              sub={`${stats.active} aktif · ${stats.passive} pasif`}
            />
            <KpiCard label="Aktif" value={String(stats.active)} sub="Listede kullanılabilir" accent="success" />
            <KpiCard
              label="Kritik stok"
              value={String(stats.critical)}
              sub="Kritik seviyenin altında"
              accent="danger"
            />
            <KpiCard label="Pasif" value={String(stats.passive)} sub="Listede gizli" />
          </div>

          {/* Hızlı eylemler */}
          <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
            <div className="flex flex-col">
              <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
              <span className="text-[11.5px] text-text-muted">Yeni malzeme kartı oluştur veya toplu içe aktar</span>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              <Link
                href="/dashboard/materials/yeni"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] transition hover:brightness-105"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden /> Yeni malzeme
              </Link>
              <Link
                href="/dashboard/materials/toplu-aktarim"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Toplu malzeme
              </Link>
            </div>
          </div>

          {/* Tablo kartı */}
          <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
              <strong className="text-sm text-text-heading">Malzeme listesi</strong>
              <span className="font-mono text-[11px] text-text-muted">{sorted.length} kayıt</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="relative w-[240px]">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Malzeme no, ad veya açıklama ara…"
                    className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
                  />
                </div>
                <div className="relative">
                  <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="h-8 cursor-pointer appearance-none rounded-lg border border-border bg-slate-50 pl-8 pr-7 text-xs text-text-body outline-none focus:border-primary"
                    style={{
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
                </div>
                <button
                  type="button"
                  onClick={() => void fetchList()}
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
                    <th className={cn(TH, 'w-[110px]')}>
                      <SortButton label="Malzeme No" col="material_number" sortCol={sortCol} sortDir={sortDir} onToggle={toggleSort} />
                    </th>
                    <th className={cn(TH, 'min-w-[200px]')}>
                      <SortButton label="Ad" col="name" sortCol={sortCol} sortDir={sortDir} onToggle={toggleSort} />
                    </th>
                    <th className={cn(TH, 'hidden w-[140px] lg:table-cell')}>Barkod</th>
                    <th className={cn(TH, 'hidden w-[110px] lg:table-cell')}>Temin türü</th>
                    <th className={cn(TH, 'hidden w-[120px] md:table-cell')}>Tür</th>
                    <th className={cn(TH, 'hidden w-20 lg:table-cell')}>Birim</th>
                    <th className={cn(TH, 'hidden w-[150px] lg:table-cell')}>Alış / Satış</th>
                    <th className={cn(TH, 'hidden w-[110px] md:table-cell')}>Stok</th>
                    <th className={cn(TH, 'hidden w-[100px] md:table-cell')}>Eksi izin</th>
                    <th className={cn(TH, 'w-20')}>Durum</th>
                    <th className={cn(TH, 'w-[80px] text-right')} />
                  </tr>
                </thead>
                <tbody>
                  {loading && list.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="px-4 py-16 text-center text-text-muted">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                      </td>
                    </tr>
                  ) : pageSlice.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="p-0">
                        <div className="flex flex-col items-center px-6 py-14 text-center text-text-muted">
                          <Package className="mb-3 h-10 w-10 opacity-35" strokeWidth={1.5} />
                          <p className="text-sm font-semibold text-text-body">Sonuç bulunamadı</p>
                          <span className="mt-1 text-[13px]">Arama veya filtre kriterlerinizi değiştirin.</span>
                          {list.length === 0 ? (
                            <Link href="/dashboard/materials/yeni" className="mt-4 text-sm font-semibold text-primary underline">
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
                          className={cn('row-hover border-t border-border-soft', isSel && 'bg-primary-soft/60')}
                        >
                          <td className={TD}>
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => toggleRow(row.id)}
                              className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-border accent-primary"
                              aria-label={`Seç: ${row.material_number}`}
                            />
                          </td>
                          <td className={TD}>
                            <div className="h-10 w-10 overflow-hidden rounded-md border border-border-soft bg-slate-50">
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
                          <td className={TD}>
                            <span className="font-mono text-xs font-bold text-primary">{row.material_number}</span>
                          </td>
                          <td className={cn(TD, 'max-w-[240px]')}>
                            <div className="truncate text-[13px] font-semibold text-text-heading">{row.name}</div>
                            {row.description ? (
                              <div className="truncate text-[11px] text-text-muted">{row.description}</div>
                            ) : null}
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell')}>
                            {row.gtin ? (
                              <span
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-text-body"
                                title={`Barkod: ${row.gtin}`}
                              >
                                <Barcode className="h-3.5 w-3.5 text-text-muted" strokeWidth={2} aria-hidden />
                                {row.gtin}
                              </span>
                            ) : (
                              <span className="text-xs text-text-muted">—</span>
                            )}
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell')}>
                            <span className="inline-flex items-center rounded-[5px] bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {procurementTypeLabel(row.procurement_type)}
                            </span>
                          </td>
                          <td className={cn(TD, 'hidden md:table-cell')}>
                            <span className={cn('inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-semibold', badgeCls)}>
                              {materialTypeLabel(row.material_type)}
                            </span>
                          </td>
                          <td className={cn(TD, 'hidden text-xs font-semibold text-text-body lg:table-cell')}>
                            {u?.code ?? '—'}
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell')}>
                            <PriceCell row={row} />
                          </td>
                          <td className={cn(TD, 'hidden md:table-cell')}>
                            <StockCell row={row} onHand={onHand} />
                          </td>
                          <td className={cn(TD, 'hidden md:table-cell')}>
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
                          <td className={TD}>
                            <StatusPill
                              label={materialActiveLabel(row.is_active)}
                              tone={row.is_active ? 'success' : 'danger'}
                            />
                          </td>
                          <td className={cn(TD, 'pr-4 text-right')}>
                            <div className="flex justify-end gap-1">
                              <Link
                                href={`/dashboard/materials/duzenle/${row.id}?view=true`}
                                title="Görüntüle"
                                className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                              >
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                              </Link>
                              {canUpdate ? (
                                <Link
                                  href={`/dashboard/materials/duzenle/${row.id}`}
                                  title="Düzenle"
                                  className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden />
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
                  onClick={() => downloadCsv(sorted, unitById, onHandById)}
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
    </MaterialsWorkspaceShell>
  );
}
