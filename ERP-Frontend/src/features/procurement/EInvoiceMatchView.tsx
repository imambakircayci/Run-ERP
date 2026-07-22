'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookCheck,
  Calendar,
  Filter,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { fetchIncoming } from '@/features/e-belge/services/ebelgeApi';
import {
  fetchIncomingMatches,
  type MatchRecord,
} from '@/features/e-belge/services/ebelgeApi';
import type { IncomingDoc } from '@/features/e-belge/types';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { cn } from '@/utils/cn';

// ────────────────────────── Yardımcılar ──────────────────────────

type StatusFilter = 'unmatched' | 'matched' | 'created' | 'direct_accepted' | 'all';

function matchStatusLabel(status?: string): { label: string; cls: string } {
  switch (status) {
    case 'matched':
      return { label: 'Eşleşti', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'created':
      return { label: 'Oluşturuldu', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'direct_accepted':
      return { label: 'Kabul Edildi', cls: 'bg-violet-50 text-violet-700 border-violet-200' };
    default:
      return { label: 'Eşleşmemiş', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
}

function pageNumbers(current: number, totalPages: number): (number | '…')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const out: (number | '…')[] = [1];
  const lo = Math.max(2, current - 1);
  const hi = Math.min(totalPages - 1, current + 1);
  if (lo > 2) out.push('…');
  for (let i = lo; i <= hi; i++) out.push(i);
  if (hi < totalPages - 1) out.push('…');
  out.push(totalPages);
  return out;
}

const money = (v: string | undefined, cur = 'TRY') => {
  const n = parseFloat((v || '0').replace(',', '.'));
  if (!Number.isFinite(n)) return v ?? '—';
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'TRY' ? '₺' : cur}`;
};

// ────────────────────────── Status filtre konfigürasyonu ──────────────────────────

const STATUS_FILTERS: {
  id: StatusFilter;
  label: string;
  dot: string;
  base: string;
  active: string;
}[] = [
  { id: 'unmatched', label: 'Eşleşmemiş', dot: 'bg-rose-500', base: 'border-rose-200 bg-rose-50/60 text-rose-700', active: 'border-rose-500 bg-rose-100 text-rose-800 ring-1 ring-rose-300' },
  { id: 'matched', label: 'Eşleşti', dot: 'bg-emerald-500', base: 'border-emerald-200 bg-emerald-50/60 text-emerald-700', active: 'border-emerald-500 bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300' },
  { id: 'created', label: 'Oluşturuldu', dot: 'bg-sky-500', base: 'border-sky-200 bg-sky-50/60 text-sky-700', active: 'border-sky-500 bg-sky-100 text-sky-800 ring-1 ring-sky-300' },
  { id: 'direct_accepted', label: 'Kabul Edildi', dot: 'bg-violet-500', base: 'border-violet-200 bg-violet-50/60 text-violet-700', active: 'border-violet-500 bg-violet-100 text-violet-800 ring-1 ring-violet-300' },
  { id: 'all', label: 'Tümü', dot: 'bg-slate-400', base: 'border-slate-200 bg-slate-50/60 text-slate-600', active: 'border-slate-500 bg-slate-100 text-slate-800 ring-1 ring-slate-300' },
];

// ────────────────────────── Ana bileşen ──────────────────────────

export default function EInvoiceMatchView() {
  const [incoming, setIncoming] = useState<IncomingDoc[]>([]);
  const [matches, setMatches] = useState<Map<string, MatchRecord>>(new Map());
  const [listLoading, setListLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 13;
  const [total, setTotal] = useState(0);

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('unmatched');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [supplierVknFilter, setSupplierVknFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const q = debouncedSearch || undefined;
      const isDocNo = q && /^[A-Z]{2,3}\d/.test(q);
      const [inc, mts] = await Promise.all([
        fetchIncoming({
          page,
          pageSize,
          search: isDocNo ? undefined : q,
          documentNumber: isDocNo ? q : undefined,
        }).catch(() => null),
        fetchIncomingMatches().catch(() => [] as MatchRecord[]),
      ]);
      setIncoming(inc?.items ?? []);
      setTotal(inc?.total ?? inc?.items?.length ?? 0);
      setMatches(new Map(mts.map((m) => [m.incoming_uuid, m])));
    } finally {
      setListLoading(false);
    }
  }, [page, pageSize, debouncedSearch]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void getSuppliers().catch(() => [] as PartnerResponse[]).then(setSuppliers);
  }, []);

  // Durum sayaçları
  const counts = useMemo(() => {
    let unmatched = 0, matched = 0, created = 0, direct_accepted = 0;
    for (const d of incoming) {
      const s = matches.get(d.id)?.status;
      if (s === 'matched') matched++;
      else if (s === 'created') created++;
      else if (s === 'direct_accepted') direct_accepted++;
      else unmatched++;
    }
    return { unmatched, matched, created, direct_accepted, all: incoming.length };
  }, [incoming, matches]);

  // Tedarikçi filtre seçenekleri
  const supplierFilterOptions = useMemo<ProcurementSelectOption[]>(() => {
    const vkns = new Set(incoming.map((d) => (d.vkn || '').trim()).filter(Boolean));
    return suppliers
      .filter((s) => s.tax_id && vkns.has(s.tax_id.trim()))
      .map((s) => ({
        value: s.tax_id || '',
        prefix: s.code,
        title: s.legal_name || s.search_name || s.code || '—',
      }));
  }, [suppliers, incoming]);

  // Filtreleme
  const filtered = useMemo(() => {
    return incoming.filter((d) => {
      const ms = matches.get(d.id)?.status;
      const dStatus = ms === 'matched' ? 'matched' : ms === 'created' ? 'created' : ms === 'direct_accepted' ? 'direct_accepted' : 'unmatched';
      if (statusFilter !== 'all' && dStatus !== statusFilter) return false;
      if (dateFrom && d.date && d.date < dateFrom) return false;
      if (dateTo && d.date && d.date > dateTo) return false;
      if (supplierVknFilter && (d.vkn || '').trim() !== supplierVknFilter) return false;
      return true;
    });
  }, [incoming, matches, statusFilter, dateFrom, dateTo, supplierVknFilter]);

  const anyAdvancedFilter = Boolean(dateFrom || dateTo || supplierVknFilter);
  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setSupplierVknFilter('');
    setSearch('');
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-3 pb-1">
      {/* ═══════════════════ HERO ═══════════════════ */}
      <section
        className="relative overflow-hidden rounded-2xl px-5 py-3.5 text-white"
        style={{
          background: 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 50%, #0c4a6e 100%)',
          boxShadow: '0 4px 24px rgba(15,23,42,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
        }}
      >
        <div className="absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'radial-gradient(circle at 20% 50%, white 1px, transparent 1px), radial-gradient(circle at 80% 20%, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        <div className="relative flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.1] backdrop-blur-sm">
              <BookCheck className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div>
              <h1 className="text-[16px] font-bold tracking-tight">Fatura Eşleştirme</h1>
              <p className="text-[11.5px] text-white/60">Gelen e-faturalarınızı satınalma kayıtlarıyla eşleştirin</p>
            </div>
          </div>
          <div className="flex items-center gap-5">
            {[
              { n: counts.unmatched, label: 'Bekleyen', color: 'text-rose-300' },
              { n: counts.matched + counts.created + counts.direct_accepted, label: 'İşlenmiş', color: 'text-emerald-300' },
            ].map((s) => (
              <div key={s.label} className="hidden text-center sm:block">
                <div className={cn('text-lg font-bold tabular-nums', s.color)}>{s.n}</div>
                <div className="text-[10px] text-white/50">{s.label}</div>
              </div>
            ))}
            <a
              href="/dashboard/e-belge/gelen"
              className="hidden items-center gap-1.5 rounded-lg bg-white/[0.1] px-3 py-1.5 text-[11.5px] font-medium text-white/80 backdrop-blur-sm transition hover:bg-white/[0.18] hover:text-white lg:inline-flex"
            >
              <Inbox className="h-3.5 w-3.5" /> Gelen Kutusu <ArrowRight className="h-3 w-3" />
            </a>
          </div>
        </div>
      </section>

      {/* ═══════════════════ ANA İÇERİK ═══════════════════ */}
      <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm">
        {/* Arama + filtre + yenile */}
        <div className="mb-2.5 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Belge no / tedarikçi / VKN…"
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-8 pr-7 text-[12.5px] outline-none transition focus:border-[var(--primary)] focus:bg-white focus:ring-1 focus:ring-[var(--primary)]/20"
            />
            {search ? (
              <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className={cn(
              'relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition',
              filtersOpen || anyAdvancedFilter
                ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50',
            )}
            title="Filtreler"
          >
            <Filter className="h-3.5 w-3.5" strokeWidth={2} />
            {anyAdvancedFilter ? <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--primary)]" /> : null}
          </button>
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={listLoading}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:opacity-50"
            title="Yenile"
          >
            {listLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />}
          </button>
        </div>

        {/* Status filtre pill'leri */}
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((t) => {
            const isActive = statusFilter === t.id;
            const c = counts[t.id] ?? 0;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusFilter(t.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                  isActive ? t.active : t.base,
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', t.dot)} />
                {t.label}
                <span className={cn('ml-0.5 rounded-full px-1.5 py-px text-[10px] tabular-nums', isActive ? 'bg-white/80' : 'bg-white/60')}>
                  {c}
                </span>
              </button>
            );
          })}
        </div>

        {/* Gelişmiş filtreler */}
        {filtersOpen ? (
          <div className="mb-2.5 space-y-2 rounded-xl border border-slate-100 bg-slate-50/40 p-2.5">
            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Tedarikçi</label>
              <ProcurementSearchableSelect
                value={supplierVknFilter}
                onChange={setSupplierVknFilter}
                options={supplierFilterOptions}
                placeholder="Tüm tedarikçiler"
                searchPlaceholder="Cari kodu / unvan…"
                presentation="modal"
                modalTitle="Tedarikçi filtresi"
                allowEmpty
                emptyLabel="Tüm tedarikçiler"
                className="w-full"
              />
            </div>
            <div className="flex gap-1.5">
              <div className="flex-1">
                <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <Calendar className="h-3 w-3" /> Başlangıç
                </label>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-[var(--primary)]" />
              </div>
              <div className="flex-1">
                <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <Calendar className="h-3 w-3" /> Bitiş
                </label>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-[var(--primary)]" />
              </div>
            </div>
            {anyAdvancedFilter ? (
              <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800">
                <X className="h-3 w-3" /> Filtreleri temizle
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Sayaç */}
        <div className="mb-1.5 flex items-center justify-between px-1 text-[10.5px]">
          <span className="text-slate-500">
            <strong className="text-slate-800 tabular-nums">{filtered.length}</strong> gösteriliyor
            {total > pageSize && (
              <span className="text-slate-400"> · sayfa <strong className="text-slate-600 tabular-nums">{page}</strong>/<strong className="text-slate-600 tabular-nums">{totalPages}</strong></span>
            )}
          </span>
        </div>

        {/* Tablo */}
        {filtered.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-slate-100">
            <div className="grid grid-cols-[1fr_minmax(0,1.2fr)_5rem_7rem_7rem_6rem] items-center gap-2 bg-slate-50/70 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <span>Belge No</span>
              <span>Tedarikçi</span>
              <span>Tarih</span>
              <span>Durum</span>
              <span className="text-right">Tutar</span>
              <span className="text-center">İşlem</span>
            </div>
            <div className="divide-y divide-slate-100">
              {filtered.map((d) => {
                const st = matchStatusLabel(matches.get(d.id)?.status);
                const isProcessed = matches.has(d.id) && matches.get(d.id)?.status !== 'ignored';
                return (
                  <div
                    key={d.id}
                    className="grid grid-cols-[1fr_minmax(0,1.2fr)_5rem_7rem_7rem_6rem] items-center gap-2 px-3 py-2.5 transition hover:bg-slate-50/60"
                  >
                    <span className="truncate font-mono text-[12px] font-semibold text-slate-800">{d.no}</span>
                    <span className="truncate text-[12px] text-slate-600">{d.sender}</span>
                    <span className="text-[11px] text-slate-500">{(d.date || '').slice(0, 10)}</span>
                    <span>
                      <span className={cn('inline-block rounded-md border px-2 py-0.5 text-[10px] font-semibold', st.cls)}>{st.label}</span>
                    </span>
                    <span className="text-right font-mono text-[12px] font-semibold text-slate-800">{d.amount}</span>
                    <span className="text-center">
                      <Link
                        href={`/dashboard/procurement/e-fatura-eslestirme/${d.id}`}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition',
                          isProcessed
                            ? 'border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                            : 'bg-[var(--primary)] text-white hover:opacity-90 shadow-sm',
                        )}
                      >
                        {isProcessed ? 'Detay' : 'Eşleştir'}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-100 py-12 text-center text-[12.5px] text-slate-400">
            {listLoading ? (
              <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…</span>
            ) : total === 0 ? 'Gelen e-fatura yok.' : 'Filtreye uyan belge bulunamadı.'}
          </div>
        )}

        {/* Sayfalama */}
        <div className="mt-auto flex shrink-0 items-center justify-center gap-2 border-t border-slate-100 pt-2.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1 || listLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              aria-label="Önceki sayfa"
            >‹</button>
            {pageNumbers(page, totalPages).map((n, i) =>
              n === '…' ? (
                <span key={`e${i}`} className="px-1 text-[11px] text-slate-400">…</span>
              ) : (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPage(n as number)}
                  className={cn(
                    'h-7 min-w-7 rounded-lg border px-2 text-[11.5px] font-semibold transition',
                    n === page ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >{n}</button>
              ),
            )}
            <button
              type="button"
              disabled={page >= totalPages || listLoading}
              onClick={() => setPage((p) => p + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              aria-label="Sonraki sayfa"
            >›</button>
          </div>
        </div>
      </div>
    </div>
  );
}
