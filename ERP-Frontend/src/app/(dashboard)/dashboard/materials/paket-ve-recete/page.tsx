'use client';

/**
 * RUN ERP — Paket ve Reçete Listesi
 *
 * "Malzeme Listesi" (`MaterialsListePage`) tasarım diliyle birebir:
 * page-banner hero + 4'lü KPI grid + hızlı eylemler paneli + tablo kartı
 * (toolbar · sekme · tablo · footer).
 *
 * Tek birleşik listede iki kayıt türü gösterilir:
 *   - Paket / set malzemeler (`bundles_only` malzeme kartları, Dinamik/Statik)
 *   - Reçeteler (ürün ağacı / BOM) — paket bileşen ağaçları hariç tutulur,
 *     çünkü onlar zaten ilgili paket satırında temsil edilir.
 *
 * Fiyat / stok / barkod gibi alanlar paketlerde kartın kendisinden,
 * reçetelerde hedef mamulden okunur. "Alt bileşen adedi" paketlerde aktif
 * BOM satır sayısı, reçetelerde BOM satır sayısıdır.
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';

import Link from 'next/link';
import AuthorizedImage from '@/components/ui/AuthorizedImage';
import {
  ArrowRight,
  Barcode,
  Boxes,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Filter,
  Layers,
  Loader2,
  Package,
  PackagePlus,
  Pencil,
  RefreshCw,
  Search,
} from 'lucide-react';
import { MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { listMaterials, patchMaterial } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listBoms, deactivateBom } from '@/features/bom/services/bomApi';
import { listBalances } from '@/features/stock/services/stockApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type {
  BomHeaderResponse,
  MaterialResponse,
  StockBalanceResponse,
  UnitOfMeasureResponse,
} from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 20;

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type ListTab = 'all' | 'packages' | 'boms' | 'passive';
type RowKind = 'package' | 'bom';

const TYPE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tüm türler' },
  { value: 'DYNAMIC', label: 'Dinamik paket' },
  { value: 'STATIC', label: 'Statik paket' },
  { value: 'bom', label: 'Reçete (BOM)' },
];

/* ----------------------------- Yardımcılar ----------------------------- */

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

function parseAmount(value: string | null | undefined): number {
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

/* ------------------------------ Satır modeli ------------------------------ */

interface Row {
  kind: RowKind;
  /** Stable selection / React key — kind:id */
  rowKey: string;
  /** Paket → material.id, Reçete → bom.id */
  id: string;
  code: string;
  name: string;
  description: string | null;
  bundleType: string | null; // DYNAMIC | STATIC | null
  unitId: string;
  salesPrice: string;
  purchasePrice: string;
  currency: string;
  gtin: string | null;
  thumbnailUrl: string | null;
  /** Stok takip eden malzeme yoksa null. */
  onHand: number | null;
  maxStock: number;
  critStock: number;
  componentCount: number;
  isActive: boolean;
  version: number | null;
  /** Reçete satırında hedef mamul etiketi. */
  targetLabel: string | null;
  viewHref: string;
  editHref: string;
}

const BUNDLE_LABEL: Record<string, string> = {
  DYNAMIC: 'Dinamik paket',
  STATIC: 'Statik paket',
};

const TYPE_BADGE: Record<string, string> = {
  DYNAMIC: 'bg-[#eff6ff] text-[#1d4ed8]',
  STATIC: 'bg-[#f0fdf4] text-[#166534]',
  package: 'bg-[#eef2ff] text-[#4338ca]',
  bom: 'bg-[#faf5ff] text-[#7e22ce]',
};

function csvEscape(s: string): string {
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(rows: Row[], unitById: Map<string, UnitOfMeasureResponse>) {
  const header = [
    'tip',
    'kod',
    'ad',
    'alt_tur',
    'birim',
    'satis_fiyat',
    'para_birimi',
    'stok',
    'alt_bilesen',
    'barkod',
    'durum',
  ].join(',');
  const lines = rows.map((row) => {
    const u = unitById.get(row.unitId);
    return [
      csvEscape(row.kind === 'package' ? 'Paket' : 'Reçete'),
      csvEscape(row.code),
      csvEscape(row.name),
      csvEscape(row.kind === 'package' ? (row.bundleType ? BUNDLE_LABEL[row.bundleType] ?? row.bundleType : 'Paket') : 'Reçete'),
      csvEscape(u?.code ?? ''),
      csvEscape(row.salesPrice),
      csvEscape(row.currency),
      csvEscape(row.onHand == null ? '' : String(row.onHand)),
      csvEscape(String(row.componentCount)),
      csvEscape(row.gtin ?? ''),
      csvEscape(row.isActive ? 'Aktif' : 'Pasif'),
    ].join(',');
  });
  const blob = new Blob(['﻿' + header + '\n' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `paket-recete-listesi-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

type SortCol = 'code' | 'name';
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
  accent?: 'danger' | 'success' | 'info';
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
                : accent === 'info'
                  ? 'linear-gradient(180deg,#c4b5fd,#7c3aed)'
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

function StockCell({ row }: { row: Row }) {
  if (row.onHand == null) {
    return <span className="text-xs text-text-muted">—</span>;
  }
  const onHand = row.onHand;
  const maxLv = row.maxStock;
  const critLv = row.critStock;
  let pct = 0;
  if (maxLv > 0) pct = Math.min(100, Math.round((onHand / maxLv) * 100));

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

function PriceCell({ row }: { row: Row }) {
  const buy = parseAmount(row.purchasePrice);
  const sell = parseAmount(row.salesPrice);
  const cur = row.currency;

  if (buy > 0 && sell > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.salesPrice, cur)}</span>
        <span className="font-mono text-[11px] text-text-muted tabular-nums">{formatMoney(row.purchasePrice, cur)} alış</span>
      </div>
    );
  }
  if (sell > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.salesPrice, cur)}</span>
        <span className="text-[11px] text-text-muted">Satış</span>
      </div>
    );
  }
  if (buy > 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-text-heading">{formatMoney(row.purchasePrice, cur)}</span>
        <span className="text-[11px] text-text-muted">Alış</span>
      </div>
    );
  }
  return <span className="text-xs text-text-muted">—</span>;
}

function TypeCell({ row }: { row: Row }) {
  if (row.kind === 'package') {
    const cls = row.bundleType ? TYPE_BADGE[row.bundleType] ?? TYPE_BADGE.package : TYPE_BADGE.package;
    return (
      <span className={cn('inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-semibold', cls)}>
        <Package className="h-3 w-3" strokeWidth={2} aria-hidden />
        {row.bundleType ? BUNDLE_LABEL[row.bundleType] ?? row.bundleType : 'Paket'}
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-semibold', TYPE_BADGE.bom)}>
      <Layers className="h-3 w-3" strokeWidth={2} aria-hidden />
      Reçete{row.version != null ? ` · v${row.version}` : ''}
    </span>
  );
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

export default function PaketVeReceteListePage() {
  const [packages, setPackages] = useState<MaterialResponse[]>([]);
  const [boms, setBoms] = useState<BomHeaderResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [onHandById, setOnHandById] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [tab, setTab] = useState<ListTab>('all');
  const [sortCol, setSortCol] = useState<SortCol>('code');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError('');
    const [pkgRes, bomRes, matRes, uRes, bRes] = await Promise.allSettled([
      listMaterials({ bundles_only: true, limit: 2000 }),
      listBoms(0, 2000),
      listMaterials({ limit: 10000 }),
      listUnitsOfMeasure(),
      listBalances({ limit: 50000 }),
    ]);
    setPackages(pkgRes.status === 'fulfilled' ? pkgRes.value : []);
    setBoms(bomRes.status === 'fulfilled' ? bomRes.value : []);
    setMaterials(matRes.status === 'fulfilled' ? matRes.value : []);
    setUnits(uRes.status === 'fulfilled' ? uRes.value : []);
    setOnHandById(bRes.status === 'fulfilled' ? aggregateOnHand(bRes.value) : new Map());
    if (pkgRes.status === 'rejected' && bomRes.status === 'rejected') {
      setError('Paket ve reçete listesi yüklenemedi.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  /** material_id → o malzemenin BOM'ları (paket bileşen sayısı için). */
  const bomsByMaterial = useMemo(() => {
    const map = new Map<string, BomHeaderResponse[]>();
    for (const b of boms) {
      const arr = map.get(b.material_id) ?? [];
      arr.push(b);
      map.set(b.material_id, arr);
    }
    return map;
  }, [boms]);

  const bundleIds = useMemo(() => new Set(packages.map((p) => p.id)), [packages]);

  /** Birleşik satır listesi. */
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];

    // Paketler
    for (const p of packages) {
      const pkgBoms = bomsByMaterial.get(p.id) ?? [];
      const activeBom = pkgBoms.find((b) => b.is_active) ?? pkgBoms[0];
      const stockManaged = p.stock_management_enabled && p.material_type !== 'service';
      out.push({
        kind: 'package',
        rowKey: `package:${p.id}`,
        id: p.id,
        code: p.material_number,
        name: p.name,
        description: p.description,
        bundleType: p.bundle_type,
        unitId: p.base_unit_of_measure_id,
        salesPrice: p.sales_price,
        purchasePrice: p.purchase_price,
        currency: p.currency,
        gtin: p.gtin,
        thumbnailUrl: p.thumbnail_url ?? null,
        onHand: stockManaged ? onHandById.get(p.id) ?? 0 : null,
        maxStock: parseAmount(p.max_stock_level),
        critStock: parseAmount(p.critical_stock_level),
        componentCount: activeBom ? activeBom.lines.length : 0,
        isActive: p.is_active,
        version: null,
        targetLabel: null,
        viewHref: `/dashboard/materials/paketler/yeni?id=${p.id}&mode=view`,
        editHref: `/dashboard/materials/paketler/yeni?id=${p.id}&mode=edit`,
      });
    }

    // Reçeteler (paket bileşen ağaçları hariç — onlar paket satırında temsil edilir)
    for (const b of boms) {
      if (bundleIds.has(b.material_id)) continue;
      const target = matById.get(b.material_id);
      const stockManaged = !!target && target.stock_management_enabled && target.material_type !== 'service';
      out.push({
        kind: 'bom',
        rowKey: `bom:${b.id}`,
        id: b.id,
        code: b.bom_code,
        name: b.name,
        description: b.description,
        bundleType: null,
        unitId: b.base_unit_id,
        salesPrice: target?.sales_price ?? '0',
        purchasePrice: target?.purchase_price ?? '0',
        currency: target?.currency ?? 'TRY',
        gtin: target?.gtin ?? null,
        thumbnailUrl: target?.thumbnail_url ?? null,
        onHand: stockManaged ? onHandById.get(b.material_id) ?? 0 : null,
        maxStock: parseAmount(target?.max_stock_level),
        critStock: parseAmount(target?.critical_stock_level),
        componentCount: b.lines.length,
        isActive: b.is_active,
        version: b.version,
        targetLabel: target ? `${target.material_number} — ${target.name}` : null,
        viewHref: `/dashboard/bom/duzenle/${b.id}?view=true`,
        editHref: `/dashboard/bom/duzenle/${b.id}`,
      });
    }

    return out;
  }, [packages, boms, bundleIds, bomsByMaterial, matById, onHandById]);

  /** query + tür filtresi uygulanmış taban set (sekme sayımları bunun üzerinden). */
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const matchQ =
        !q ||
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q) ||
        (r.gtin ?? '').toLowerCase().includes(q) ||
        (r.targetLabel ?? '').toLowerCase().includes(q);
      let matchType = true;
      if (typeFilter === 'DYNAMIC') matchType = r.kind === 'package' && r.bundleType === 'DYNAMIC';
      else if (typeFilter === 'STATIC') matchType = r.kind === 'package' && r.bundleType === 'STATIC';
      else if (typeFilter === 'bom') matchType = r.kind === 'bom';
      return matchQ && matchType;
    });
  }, [rows, query, typeFilter]);

  const tabCounts = useMemo(() => {
    let packagesC = 0;
    let bomsC = 0;
    let passive = 0;
    for (const r of base) {
      if (r.kind === 'package') packagesC += 1;
      else bomsC += 1;
      if (!r.isActive) passive += 1;
    }
    return { all: base.length, packages: packagesC, boms: bomsC, passive };
  }, [base]);

  const filtered = useMemo(() => {
    return base.filter((r) => {
      if (tab === 'packages') return r.kind === 'package';
      if (tab === 'boms') return r.kind === 'bom';
      if (tab === 'passive') return !r.isActive;
      return true;
    });
  }, [base, tab]);

  const stats = useMemo(() => {
    let packagesC = 0;
    let dynamicC = 0;
    let staticC = 0;
    let bomsC = 0;
    let passive = 0;
    let components = 0;
    for (const r of rows) {
      if (r.kind === 'package') {
        packagesC += 1;
        if (r.bundleType === 'DYNAMIC') dynamicC += 1;
        else if (r.bundleType === 'STATIC') staticC += 1;
      } else {
        bomsC += 1;
      }
      if (!r.isActive) passive += 1;
      components += r.componentCount;
    }
    return { total: rows.length, packages: packagesC, dynamic: dynamicC, static: staticC, boms: bomsC, passive, components };
  }, [rows]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const va = sortCol === 'code' ? a.code : a.name;
      const vb = sortCol === 'code' ? b.code : b.name;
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

  const sortedKeys = useMemo(() => sorted.map((r) => r.rowKey), [sorted]);
  const allFilteredSelected = sortedKeys.length > 0 && sortedKeys.every((k) => selected.has(k));
  const someFilteredSelected = sortedKeys.some((k) => selected.has(k));

  useEffect(() => {
    const el = selectAllRef.current;
    if (el) el.indeterminate = someFilteredSelected && !allFilteredSelected;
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
      if (allFilteredSelected) sortedKeys.forEach((k) => next.delete(k));
      else sortedKeys.forEach((k) => next.add(k));
      return next;
    });
  }

  function toggleRow(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleBulkPassive() {
    if (bulkBusy) return;
    const rowByKey = new Map(rows.map((r) => [r.rowKey, r]));
    const targets = Array.from(selected)
      .map((k) => rowByKey.get(k))
      .filter((r): r is Row => !!r && r.isActive);
    if (targets.length === 0) return;
    setBulkBusy(true);
    setError('');
    try {
      await Promise.all(
        targets.map((r) =>
          r.kind === 'package' ? patchMaterial(r.id, { is_active: false }) : deactivateBom(r.id),
        ),
      );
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

  const from = sorted.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, sorted.length);

  const tabs: { key: ListTab; label: string; count: number }[] = [
    { key: 'all', label: 'Tümü', count: tabCounts.all },
    { key: 'packages', label: 'Paketler', count: tabCounts.packages },
    { key: 'boms', label: 'Reçeteler', count: tabCounts.boms },
    { key: 'passive', label: 'Pasif', count: tabCounts.passive },
  ];

  return (
    <MaterialsWorkspaceShell className="overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-16 sm:px-4 lg:px-6">
          {/* Hero */}
          <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
            <div className="relative z-10">
              <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
                MALZEME / ÜRÜN YAPISI
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Paket ve Reçete</h1>
              <p className="mt-1.5 max-w-[660px] text-[13.5px] text-white/85">
                Paket / set malzemeler ile ürün ağaçlarını (reçete / BOM) tek listede izleyin; alt bileşen sayısı, fiyat,
                stok ve barkodlarını süzün, satırdan kartı açın veya toplu aksiyon uygulayın.
              </p>
              <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
                <span className="ml-auto text-white/70">
                  {stats.total} kayıt · {stats.packages} paket · {stats.boms} reçete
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
              label="Toplam kayıt"
              value={String(stats.total)}
              sub={`${stats.packages} paket · ${stats.boms} reçete`}
            />
            <KpiCard
              label="Paketler"
              value={String(stats.packages)}
              chips={[
                { label: `Dinamik ${stats.dynamic}`, tone: 'info' },
                { label: `Statik ${stats.static}`, tone: 'success' },
              ]}
            />
            <KpiCard
              label="Reçeteler (BOM)"
              value={String(stats.boms)}
              sub={`${stats.components} toplam bileşen satırı`}
              accent="info"
            />
            <KpiCard label="Pasif" value={String(stats.passive)} sub="Listede gizli" />
          </div>

          {/* Hızlı eylemler */}
          <div className="surface-panel flex flex-wrap items-center gap-3.5 rounded-[14px] px-5 py-4">
            <div className="flex flex-col">
              <strong className="text-[13.5px] text-text-heading">Hızlı eylemler</strong>
              <span className="text-[11.5px] text-text-muted">Yeni paket / set malzeme veya ürün ağacı (reçete) oluştur</span>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              <Link
                href="/dashboard/materials/paketler/yeni"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,102,204,0.20)] transition hover:brightness-105"
              >
                <PackagePlus className="h-3.5 w-3.5" aria-hidden /> Yeni paket / set
              </Link>
              <Link
                href="/dashboard/bom/yeni"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-xs font-medium text-text-heading transition hover:bg-slate-50"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden /> Yeni reçete
              </Link>
            </div>
          </div>

          {/* Tablo kartı */}
          <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
              <strong className="text-sm text-text-heading">Paket ve reçete listesi</strong>
              <span className="font-mono text-[11px] text-text-muted">{sorted.length} kayıt</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="relative w-[240px]">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Kod, ad, barkod veya mamul ara…"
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
                        disabled={sortedKeys.length === 0}
                        className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-border accent-primary disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label="Tümünü seç"
                      />
                    </th>
                    <th className={cn(TH, 'w-12')}>Görsel</th>
                    <th className={cn(TH, 'w-[120px]')}>
                      <SortButton label="Kod" col="code" sortCol={sortCol} sortDir={sortDir} onToggle={toggleSort} />
                    </th>
                    <th className={cn(TH, 'min-w-[220px]')}>
                      <SortButton label="Ad" col="name" sortCol={sortCol} sortDir={sortDir} onToggle={toggleSort} />
                    </th>
                    <th className={cn(TH, 'w-[140px]')}>Tür</th>
                    <th className={cn(TH, 'w-[100px]')}>Bileşen</th>
                    <th className={cn(TH, 'hidden w-20 lg:table-cell')}>Birim</th>
                    <th className={cn(TH, 'hidden w-[150px] lg:table-cell')}>Satış / Alış</th>
                    <th className={cn(TH, 'hidden w-[110px] md:table-cell')}>Stok</th>
                    <th className={cn(TH, 'w-20')}>Durum</th>
                    <th className={cn(TH, 'w-[80px] text-right')} />
                  </tr>
                </thead>
                <tbody>
                  {loading && rows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-16 text-center text-text-muted">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                      </td>
                    </tr>
                  ) : pageSlice.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-0">
                        <div className="flex flex-col items-center px-6 py-14 text-center text-text-muted">
                          <Boxes className="mb-3 h-10 w-10 opacity-35" strokeWidth={1.5} />
                          <p className="text-sm font-semibold text-text-body">Sonuç bulunamadı</p>
                          <span className="mt-1 text-[13px]">Arama veya filtre kriterlerinizi değiştirin.</span>
                          {rows.length === 0 ? (
                            <div className="mt-4 flex gap-3">
                              <Link href="/dashboard/materials/paketler/yeni" className="text-sm font-semibold text-primary underline">
                                Yeni paket
                              </Link>
                              <Link href="/dashboard/bom/yeni" className="text-sm font-semibold text-primary underline">
                                Yeni reçete
                              </Link>
                            </div>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pageSlice.map((row) => {
                      const u = unitById.get(row.unitId);
                      const isSel = selected.has(row.rowKey);
                      return (
                        <tr
                          key={row.rowKey}
                          className={cn('row-hover border-t border-border-soft', isSel && 'bg-primary-soft/60')}
                        >
                          <td className={TD}>
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => toggleRow(row.rowKey)}
                              className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-border accent-primary"
                              aria-label={`Seç: ${row.code}`}
                            />
                          </td>
                          <td className={TD}>
                            <div className="h-10 w-10 overflow-hidden rounded-md border border-border-soft bg-slate-50">
                              {row.thumbnailUrl ? (
                                <AuthorizedImage
                                  src={row.thumbnailUrl}
                                  alt={`${row.name} küçük görsel`}
                                  width={40}
                                  height={40}
                                  className="h-10 w-10 object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-text-muted">
                                  {row.kind === 'package' ? (
                                    <Package className="h-4 w-4" strokeWidth={1.8} />
                                  ) : (
                                    <Layers className="h-4 w-4" strokeWidth={1.8} />
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className={TD}>
                            <span className="font-mono text-xs font-bold text-primary">{row.code}</span>
                          </td>
                          <td className={cn(TD, 'max-w-[280px]')}>
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-semibold text-text-heading">{row.name}</span>
                              {row.gtin ? (
                                <span
                                  className="inline-flex shrink-0 items-center gap-1 rounded border border-border-soft bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] leading-none text-text-muted"
                                  title={`Barkod: ${row.gtin}`}
                                >
                                  <Barcode className="h-3 w-3" strokeWidth={2} aria-hidden />
                                  {row.gtin}
                                </span>
                              ) : null}
                            </div>
                            {row.kind === 'bom' && row.targetLabel ? (
                              <div className="truncate text-[11px] text-text-muted">Mamul: {row.targetLabel}</div>
                            ) : row.description ? (
                              <div className="truncate text-[11px] text-text-muted">{row.description}</div>
                            ) : null}
                          </td>
                          <td className={TD}>
                            <TypeCell row={row} />
                          </td>
                          <td className={TD}>
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-text-body">
                              <Boxes className="h-3 w-3 text-text-muted" strokeWidth={2} aria-hidden />
                              {row.componentCount} kalem
                            </span>
                          </td>
                          <td className={cn(TD, 'hidden text-xs font-semibold text-text-body lg:table-cell')}>
                            {u?.code ?? '—'}
                          </td>
                          <td className={cn(TD, 'hidden lg:table-cell')}>
                            <PriceCell row={row} />
                          </td>
                          <td className={cn(TD, 'hidden md:table-cell')}>
                            <StockCell row={row} />
                          </td>
                          <td className={TD}>
                            <StatusPill
                              label={row.isActive ? 'Aktif' : 'Pasif'}
                              tone={row.isActive ? 'success' : 'danger'}
                            />
                          </td>
                          <td className={cn(TD, 'pr-4 text-right')}>
                            <div className="flex justify-end gap-1">
                              <Link
                                href={row.viewHref}
                                title="Görüntüle"
                                className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                              >
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                              </Link>
                              <Link
                                href={row.editHref}
                                title={row.kind === 'package' ? 'Bileşenler / düzenle' : 'Düzenle'}
                                className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden />
                              </Link>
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
                  onClick={() => downloadCsv(sorted, unitById)}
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
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => void handleBulkPassive()}
            className="rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-50"
          >
            {bulkBusy ? '…' : 'Pasife al'}
          </button>
        </div>
      </div>
    </MaterialsWorkspaceShell>
  );
}
