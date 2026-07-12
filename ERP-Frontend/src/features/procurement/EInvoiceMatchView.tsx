'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Calendar,
  CheckCircle2,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { fetchIncoming } from '@/features/e-belge/services/ebelgeApi';
import {
  createFromEInvoice,
  reconcileFromEInvoice,
  fetchIncomingMatchView,
  fetchIncomingMatches,
  type IncomingMatchView,
  type MakLineRow,
  type MatchRecord,
} from '@/features/e-belge/services/ebelgeApi';
import type { IncomingDoc } from '@/features/e-belge/types';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import type { MaterialResponse, PartnerResponse, WarehouseResponse } from '@/types';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import A2ReconcilePanel from '@/features/procurement/A2ReconcilePanel';
import MatchFromSafView from '@/features/procurement/MatchFromSafView';
import { cn } from '@/utils/cn';

type RowState = 'exact' | 'deviation' | 'new';

function lineState(s: IncomingMatchView['suggestion'][number]): RowState {
  if (!s.matched) return 'new';
  const f = s.flags as { price_match?: boolean; qty_match?: boolean };
  return f.price_match && f.qty_match ? 'exact' : 'deviation';
}

const STATE_META: Record<RowState, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  exact: { label: 'Birebir', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  deviation: { label: 'Sapma', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: AlertTriangle },
  new: { label: 'Yeni satır', cls: 'bg-sky-50 text-sky-700 border-sky-200', Icon: Plus },
};

function matchStatusLabel(status?: string): { label: string; cls: string } {
  switch (status) {
    case 'matched':
      return { label: 'Eşleşti', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'created':
      return { label: 'Oluşturuldu', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'ignored':
      return { label: 'Yoksayıldı', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
    default:
      return { label: 'Eşleşmemiş', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
}

const money = (v: string | undefined, cur = 'TRY') => {
  const n = parseFloat((v || '0').replace(',', '.'));
  if (!Number.isFinite(n)) return v ?? '—';
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'TRY' ? '₺' : cur}`;
};

export default function EInvoiceMatchView() {
  /** Eşleştirme yönü — gelenden (e-fatura → SAF) veya faturadan (SAF → e-fatura). */
  const [direction, setDirection] = useState<'from-incoming' | 'from-saf'>('from-incoming');
  const [incoming, setIncoming] = useState<IncomingDoc[]>([]);
  const [matches, setMatches] = useState<Map<string, MatchRecord>>(new Map());
  const [listLoading, setListLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<IncomingMatchView | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);

  /* ── Kuyruk filtreleri — milyonlarca gelen e-fatura için filtre-öncelikli ── */
  const [statusFilter, setStatusFilter] = useState<'unmatched' | 'matched' | 'created' | 'all'>('unmatched');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [supplierVknFilter, setSupplierVknFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'e-Fatura' | 'e-Arşiv'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const [inc, mts] = await Promise.all([
        fetchIncoming({ page: 1, pageSize: 100 }).then((r) => r.items).catch(() => [] as IncomingDoc[]),
        fetchIncomingMatches().catch(() => [] as MatchRecord[]),
      ]);
      setIncoming(inc);
      setMatches(new Map(mts.map((m) => [m.incoming_uuid, m])));
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
    void Promise.all([
      listMaterials({ limit: 10000 }).catch(() => [] as MaterialResponse[]),
      listWarehouses().catch(() => [] as WarehouseResponse[]),
      getSuppliers().catch(() => [] as PartnerResponse[]),
    ]).then(([m, w, s]) => {
      setMaterials(m);
      setWarehouses(w);
      setSuppliers(s);
    });
  }, [loadList]);

  useEffect(() => {
    if (!selected) {
      setView(null);
      return;
    }
    let active = true;
    setViewLoading(true);
    setError(null);
    setView(null);
    fetchIncomingMatchView(selected)
      .then((v) => active && setView(v))
      .catch(() => active && setError('Eşleştirme görünümü alınamadı.'))
      .finally(() => active && setViewLoading(false));
    return () => {
      active = false;
    };
  }, [selected]);

  const reloadAfterApply = useCallback(() => {
    void loadList();
    if (selected) {
      setViewLoading(true);
      fetchIncomingMatchView(selected)
        .then(setView)
        .catch(() => undefined)
        .finally(() => setViewLoading(false));
    }
  }, [loadList, selected]);

  /** Durum kırılımı — pill sayaçları için. */
  const counts = useMemo(() => {
    let unmatched = 0;
    let matched = 0;
    let created = 0;
    for (const d of incoming) {
      const s = matches.get(d.id)?.status;
      if (s === 'matched') matched++;
      else if (s === 'created') created++;
      else unmatched++;
    }
    return { unmatched, matched, created, all: incoming.length };
  }, [incoming, matches]);

  /** Tedarikçi filtresi için seçenekler — yalnızca kuyrukta gelen e-faturası olan tedarikçiler. */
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

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return incoming.filter((d) => {
      // Durum filtresi
      const ms = matches.get(d.id)?.status;
      const dStatus = ms === 'matched' ? 'matched' : ms === 'created' ? 'created' : 'unmatched';
      if (statusFilter !== 'all' && dStatus !== statusFilter) return false;
      // Tarih aralığı
      if (dateFrom && d.date && d.date < dateFrom) return false;
      if (dateTo && d.date && d.date > dateTo) return false;
      // Tedarikçi VKN filtresi
      if (supplierVknFilter && (d.vkn || '').trim() !== supplierVknFilter) return false;
      // Belge türü filtresi
      if (typeFilter !== 'all' && d.type !== typeFilter) return false;
      // Arama
      if (q) {
        const blob = `${d.no} ${d.sender || ''} ${d.vkn || ''}`.toLocaleLowerCase('tr');
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [incoming, matches, statusFilter, dateFrom, dateTo, supplierVknFilter, typeFilter, search]);

  const anyAdvancedFilter = Boolean(dateFrom || dateTo || supplierVknFilter || typeFilter !== 'all');
  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setSupplierVknFilter('');
    setTypeFilter('all');
    setSearch('');
  };

  const materialOptions = useMemo<ProcurementSelectOption[]>(
    () => materials.map((m) => ({ value: m.id, prefix: m.material_number, title: m.name })),
    [materials],
  );

  const extraMakLines: MakLineRow[] = useMemo(() => {
    if (!view) return [];
    const matchedIds = new Set(view.suggestion.filter((s) => s.matched).map((s) => s.receipt_line_id));
    return view.mak_lines.filter((m) => !matchedIds.has(m.receipt_line_id));
  }, [view]);

  return (
    <div className="space-y-3 pb-3">
      {/* Hero */}
      <section
        className="relative overflow-hidden rounded-[18px] px-4 py-4 text-white shadow-[var(--shadow-card)] sm:px-6 sm:py-5"
        style={{
          background:
            'radial-gradient(circle at top right, rgba(0,168,232,0.26), transparent 32%), linear-gradient(135deg, rgba(0,45,98,0.98), rgba(0,102,204,0.92))',
        }}
      >
        <div className="flex items-start gap-3">
          <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/[0.14] sm:flex">
            <ArrowLeftRight className="h-5 w-5" strokeWidth={2} aria-hidden />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-white/70">
              Satınalma · e-Belge mutabakat
            </div>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight">e-Fatura Eşleştirme</h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/85">
              Gelen e-faturaları mal kabul / tedarikçi faturalarınızla kalem kalem eşleştirin; eşleşmeyenler için
              ters işlem ya da yeni belge oluşturun.
            </p>
          </div>
        </div>
      </section>

      {/* Yön değiştirici — kullanıcı eşleştirmeyi hangi taraftan başlatacağını seçer */}
      <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-slate-200 bg-white p-1.5 shadow-sm">
        {(
          [
            { id: 'from-incoming', label: 'Gelen e-faturadan başla', sub: 'Gelen → SAF' },
            { id: 'from-saf', label: 'Satınalma faturasından başla', sub: 'SAF → Gelen' },
          ] as const
        ).map((t) => {
          const active = direction === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setDirection(t.id)}
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-[12.5px] transition sm:flex-none',
                active ? 'bg-[var(--primary)] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50',
              )}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span className="flex flex-col items-start leading-tight sm:flex-row sm:items-baseline sm:gap-1.5">
                <span className="font-semibold">{t.label}</span>
                <span className={cn('text-[10.5px]', active ? 'text-white/80' : 'text-slate-400')}>· {t.sub}</span>
              </span>
            </button>
          );
        })}
      </div>

      {direction === 'from-incoming' ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Queue */}
        <aside className="rounded-[16px] border border-slate-200/80 bg-white/92 p-2.5 shadow-sm">
          {/* Arama + filtre toggle + yenile */}
          <div className="mb-2 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Belge no / tedarikçi / VKN ara…"
                className="h-9 w-full rounded-[10px] border border-slate-200 bg-white pl-8 pr-7 text-[12.5px] outline-none focus:border-[var(--primary)]"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="Aramayı temizle"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              className={cn(
                'relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition',
                filtersOpen || anyAdvancedFilter
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
              title="Filtreler"
            >
              <Filter className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              {anyAdvancedFilter ? (
                <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-white bg-[var(--primary)]" />
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => void loadList()}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title="Yenile"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            </button>
          </div>

          {/* Durum pill sayaçları */}
          <div className="mb-2 flex gap-1 overflow-x-auto pb-1">
            {(
              [
                { id: 'unmatched', label: 'Eşleşmemiş', count: counts.unmatched, base: 'border-rose-200 bg-rose-50/60 text-rose-700', active: 'border-rose-500 bg-rose-100 text-rose-800' },
                { id: 'matched', label: 'Eşleşti', count: counts.matched, base: 'border-emerald-200 bg-emerald-50/60 text-emerald-700', active: 'border-emerald-500 bg-emerald-100 text-emerald-800' },
                { id: 'created', label: 'Oluşturuldu', count: counts.created, base: 'border-sky-200 bg-sky-50/60 text-sky-700', active: 'border-sky-500 bg-sky-100 text-sky-800' },
                { id: 'all', label: 'Tümü', count: counts.all, base: 'border-slate-200 bg-slate-50/60 text-slate-600', active: 'border-slate-500 bg-slate-100 text-slate-800' },
              ] as const
            ).map((t) => {
              const isActive = statusFilter === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStatusFilter(t.id)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition',
                    isActive ? t.active : t.base,
                  )}
                >
                  {t.label}
                  <span className={cn('rounded-full px-1.5 py-0.5 text-[9.5px] tabular-nums', isActive ? 'bg-white/85' : 'bg-white/70')}>
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Gelişmiş filtreler */}
          {filtersOpen ? (
            <div className="mb-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50/40 p-2.5">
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
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div className="flex-1">
                  <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <Calendar className="h-3 w-3" /> Bitiş
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-[var(--primary)]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Belge türü</label>
                <div className="inline-flex overflow-hidden rounded-lg border border-slate-200">
                  {(['all', 'e-Fatura', 'e-Arşiv'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTypeFilter(t)}
                      className={cn(
                        'px-2.5 py-1 text-[11px] font-semibold',
                        typeFilter === t ? 'bg-[var(--primary)] text-white' : 'bg-white text-slate-600',
                      )}
                    >
                      {t === 'all' ? 'Tümü' : t}
                    </button>
                  ))}
                </div>
              </div>
              {anyAdvancedFilter ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                >
                  <X className="h-3 w-3" /> Filtreleri temizle
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Sayaç + sıfırla */}
          <div className="mb-1.5 flex items-center justify-between px-1 text-[10.5px]">
            <span className="text-slate-500">
              <strong className="text-slate-800 tabular-nums">{filtered.length}</strong> gösteriliyor
              <span className="text-slate-400"> / {counts.all} toplam</span>
            </span>
            {anyAdvancedFilter || search || statusFilter !== 'unmatched' ? (
              <button
                type="button"
                onClick={() => {
                  resetFilters();
                  setStatusFilter('unmatched');
                }}
                className="text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
              >
                Varsayılana dön
              </button>
            ) : null}
          </div>

          {/* Liste */}
          <div className="max-h-[70vh] space-y-1 overflow-y-auto pr-0.5">
            {listLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-10 text-center text-[12.5px] text-slate-400">
                {counts.all === 0 ? 'Gelen e-fatura yok.' : 'Filtreyle eşleşen belge yok.'}
              </div>
            ) : (
              filtered.slice(0, 500).map((d) => {
                const st = matchStatusLabel(matches.get(d.id)?.status);
                const active = selected === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelected(d.id)}
                    className={cn(
                      'w-full rounded-xl border px-3 py-2 text-left transition',
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[12px] font-semibold text-slate-800">{d.no}</span>
                      <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold', st.cls)}>
                        {st.label}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] font-medium text-slate-600">{d.sender}</div>
                    <div className="mt-0.5 flex items-center justify-between text-[10.5px] text-slate-400">
                      <span className="font-mono">{d.vkn || '—'}</span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-1 text-[9.5px] font-semibold text-slate-500">
                        {d.type}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">{d.date}</span>
                      <span className="font-mono font-semibold text-slate-700">{d.amount}</span>
                    </div>
                  </button>
                );
              })
            )}
            {filtered.length > 500 ? (
              <div className="px-2 py-2 text-center text-[10.5px] text-slate-400">
                İlk 500 kayıt gösteriliyor — filtreyi daraltarak gerisini bulabilirsiniz.
              </div>
            ) : null}
          </div>
        </aside>

        {/* Detail */}
        <section className="min-h-[60vh] rounded-[16px] border border-slate-200/80 bg-white/92 p-3 shadow-sm sm:p-4">
          {!selected ? (
            <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-2 text-center text-slate-400">
              <ArrowLeftRight className="h-8 w-8" strokeWidth={1.5} />
              <p className="text-[13px]">Soldan bir gelen e-fatura seçin.</p>
            </div>
          ) : viewLoading ? (
            <div className="flex h-full min-h-[50vh] items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" /> Eşleştirme hazırlanıyor…
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</div>
          ) : view ? (
            <MatchDetail
              key={selected}
              uuid={selected}
              view={view}
              extraMakLines={extraMakLines}
              materialOptions={materialOptions}
              warehouses={warehouses}
              onApplied={reloadAfterApply}
            />
          ) : null}
        </section>
      </div>
      ) : (
        <MatchFromSafView
          materialOptions={materialOptions}
          warehouses={warehouses}
          onApplied={reloadAfterApply}
        />
      )}
    </div>
  );
}

function MatchDetail({
  uuid,
  view,
  extraMakLines,
  materialOptions,
  warehouses,
  onApplied,
}: {
  uuid: string;
  view: IncomingMatchView;
  extraMakLines: MakLineRow[];
  materialOptions: ProcurementSelectOption[];
  warehouses: WarehouseResponse[];
  onApplied: () => void;
}) {
  const cur = view.header?.currency || 'TRY';
  const reconcile = view.scenario === 'reconcile';
  const processed = Boolean(view.already_processed);

  const defaultWh = warehouses[0]?.id ?? '';
  const [mapping, setMapping] = useState<Record<number, { material_id: string; warehouse_id: string }>>(() => {
    const init: Record<number, { material_id: string; warehouse_id: string }> = {};
    view.lines.forEach((_, i) => {
      init[i] = { material_id: '', warehouse_id: defaultWh };
    });
    return init;
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  /** Onay diyaloğu — kullanıcı ne olacağını görüp onaylamadan stok/cari yazılmaz. */
  const [confirmKind, setConfirmKind] = useState<'create' | 'reconcile' | null>(null);

  const setLine = (i: number, patch: Partial<{ material_id: string; warehouse_id: string }>) =>
    setMapping((m) => ({ ...m, [i]: { ...m[i], ...patch } }));

  const createReady =
    !processed &&
    view.partner.found &&
    view.lines.length > 0 &&
    view.lines.every((_, i) => mapping[i]?.material_id && mapping[i]?.warehouse_id);

  async function handleCreate() {
    if (!createReady) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await createFromEInvoice(uuid, {
        partner_id: view.partner.id,
        lines: view.lines.map((_, i) => ({
          incoming_index: i,
          material_id: mapping[i].material_id,
          warehouse_id: mapping[i].warehouse_id,
        })),
      });
      setNotice({ kind: 'ok', text: `Oluşturuldu: ${r.document_no || r.receipt_id}` });
      onApplied();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
      setConfirmKind(null);
    }
  }

  // Mutabakat (Senaryo A) — v1: tek aday mal kabul, tüm satırları eşleşmiş olmalı
  const singleReceipt = view.candidates.length === 1 ? view.candidates[0] : null;
  const reconcileMatches = useMemo(() => {
    if (!singleReceipt) return [] as { incoming_index: number; receipt_line_id: string }[];
    const ids = new Set(singleReceipt.lines.map((l) => l.receipt_line_id));
    return view.suggestion
      .filter((s) => s.matched && s.receipt_line_id && ids.has(s.receipt_line_id))
      .map((s) => ({ incoming_index: s.incoming_index, receipt_line_id: s.receipt_line_id as string }));
  }, [singleReceipt, view.suggestion]);
  const reconcileReady =
    !processed &&
    !!singleReceipt &&
    singleReceipt.lines.every((l) => reconcileMatches.some((m) => m.receipt_line_id === l.receipt_line_id));

  async function handleReconcile() {
    if (!reconcileReady || !singleReceipt) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await reconcileFromEInvoice(uuid, { receipt_id: singleReceipt.receipt_id, matches: reconcileMatches });
      setNotice({ kind: 'ok', text: `Faturalandı: ${r.document_no || r.receipt_id}` });
      onApplied();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
      setConfirmKind(null);
    }
  }

  return (
    <div className="space-y-4">
      {notice ? (
        <div
          className={cn(
            'rounded-xl border px-4 py-2.5 text-[13px] font-medium',
            notice.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700',
          )}
        >
          {notice.text}
        </div>
      ) : null}

      {/* Başlık */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-lg font-bold tracking-tight text-slate-900">{view.header?.invoice_no || '—'}</h2>
            <span
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                reconcile ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-sky-200 bg-sky-50 text-sky-700',
              )}
            >
              {reconcile ? 'Mutabakat (MAK var)' : 'Oluştur (MAK yok)'}
            </span>
            {processed ? (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
                İşlenmiş: {view.already_processed}
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-slate-500">
            <Building2 className="h-3.5 w-3.5 text-slate-400" />
            {view.header?.supplier_name || '—'} · VKN {view.partner.vkn || '—'} · {view.header?.issue_date || '—'}
          </div>
          <div className="mt-0.5 text-[12px]">
            {view.partner.found ? (
              <span className="text-emerald-600">Cari bulundu: {view.partner.name}</span>
            ) : (
              <span className="text-amber-600">Bu VKN için cari kartı bulunamadı — önce tedarikçi carisi oluşturun.</span>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wide text-slate-400">Ödenecek</div>
          <div className="font-mono text-xl font-bold text-[var(--primary-strong)]">
            {money(view.header?.payable_amount, cur)}
          </div>
        </div>
      </div>

      {/* CREATE modu: malzeme + depo eşleme */}
      {!reconcile ? (
        <div className="overflow-visible rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-slate-50 text-[10.5px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 text-left">e-Fatura kalemi</th>
                <th className="px-3 py-2 text-right">Miktar × Fiyat</th>
                <th className="px-3 py-2 text-left">Malzeme (zorunlu)</th>
                <th className="px-3 py-2 text-left">Depo</th>
              </tr>
            </thead>
            <tbody>
              {view.lines.map((ln, i) => (
                <tr key={i} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-800">{ln.name}</div>
                    <div className="text-[11px] text-slate-400">KDV %{ln.vat_percent}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-700">
                    {ln.quantity} {ln.unit_code} × {money(ln.unit_price, cur)}
                    <div className="text-[11px] text-slate-400">= {money(ln.line_amount, cur)}</div>
                  </td>
                  <td className="px-3 py-2" style={{ minWidth: 220 }}>
                    <ProcurementSearchableSelect
                      value={mapping[i]?.material_id ?? ''}
                      onChange={(v) => setLine(i, { material_id: v })}
                      options={materialOptions}
                      placeholder="Malzeme seç…"
                      searchPlaceholder="Malzeme no / ad…"
                      presentation="modal"
                      modalTitle="Malzeme seç"
                      className="w-full"
                    />
                  </td>
                  <td className="px-3 py-2" style={{ minWidth: 150 }}>
                    <select
                      value={mapping[i]?.warehouse_id ?? ''}
                      onChange={(e) => setLine(i, { warehouse_id: e.target.value })}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-[var(--primary)]"
                    >
                      <option value="">Depo seç…</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* RECONCILE modu: kalem eşleştirme (salt görünüm — uygulama Senaryo A'da) */
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-slate-50 text-[10.5px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 text-left">Gelen e-fatura kalemi</th>
                <th className="px-3 py-2 text-right">Miktar × Fiyat</th>
                <th className="px-3 py-2 text-center">Durum</th>
                <th className="px-3 py-2 text-left">Eşlenen MAK kalemi</th>
              </tr>
            </thead>
            <tbody>
              {view.lines.map((ln, i) => {
                const sug = view.suggestion.find((s) => s.incoming_index === i);
                const state = sug ? lineState(sug) : 'new';
                const meta = STATE_META[state];
                const mak = sug?.matched && sug.mak_index != null ? view.mak_lines[sug.mak_index] : null;
                return (
                  <tr key={i} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{ln.name}</div>
                      <div className="text-[11px] text-slate-400">KDV %{ln.vat_percent}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-700">
                      {ln.quantity} {ln.unit_code} × {money(ln.unit_price, cur)}
                      <div className="text-[11px] text-slate-400">= {money(ln.line_amount, cur)}</div>
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', meta.cls)}>
                        <meta.Icon className="h-3 w-3" /> {meta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {mak ? (
                        <div>
                          <div className="font-medium text-slate-800">{mak.material_name || mak.material_code || '—'}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {mak.quantity} × {money(mak.unit_price, cur)} · KDV %{mak.vat_rate_percent}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11.5px] text-sky-600">Eşleşme yok → yeni MAK+SAF satırı</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Fazla MAK satırları */}
      {reconcile && extraMakLines.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-rose-200">
          <div className="flex items-center gap-2 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-700">
            <RotateCcw className="h-3.5 w-3.5" /> e-Faturada karşılığı olmayan MAK satırları — ters işlem adayı
          </div>
          <table className="w-full border-collapse text-[12px]">
            <tbody>
              {extraMakLines.map((m) => (
                <tr key={m.receipt_line_id} className="border-t border-rose-100">
                  <td className="px-3 py-2 font-medium text-slate-800">{m.material_name || m.material_code || '—'}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-700">
                    {m.quantity} × {money(m.unit_price, cur)} = {money(m.line_amount, cur)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Aksiyon */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
        <span className="mr-auto text-[11.5px] text-slate-400">
          {reconcile
            ? !singleReceipt
              ? 'Mutabakat için tek aday mal kabul gerekir (bu sürüm).'
              : reconcileReady
                ? 'Mutabakat: tüm MAK satırları eşleşti; e-fatura değerleriyle faturalanacak.'
                : 'Tüm mal kabul satırları eşleşmeli; fazlalık için iade akışını kullanın.'
            : 'Oluştur: e-fatura kalemlerinden mal kabul + tedarikçi faturası üretilir.'}
        </span>
        {reconcile ? (
          <button
            type="button"
            onClick={() => setConfirmKind('reconcile')}
            disabled={!reconcileReady || busy}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold text-white transition',
              reconcileReady && !busy ? 'bg-[var(--primary)] hover:opacity-90' : 'bg-[var(--primary)] opacity-50',
            )}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Mutabakatı uygula
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmKind('create')}
            disabled={!createReady || busy}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold text-white transition',
              createReady && !busy ? 'bg-[var(--primary)] hover:opacity-90' : 'bg-[var(--primary)] opacity-50',
            )}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            MAK + Fatura oluştur
          </button>
        )}
      </div>

      {/* Senaryo A2 — faturalanmış MAK+SAF ile kalem kalem mutabakat (fazla→ters, eksik→ekle) */}
      {view.partner.found && !processed ? (
        <A2ReconcilePanel
          uuid={uuid}
          partnerId={view.partner.id}
          materialOptions={materialOptions}
          warehouses={warehouses}
          currency={cur}
          onApplied={onApplied}
        />
      ) : null}

      {/* Onay mekanizması — stok/cari yazılmadan önce ne olacağını göster */}
      <ProcurementConfirmDialog
        open={confirmKind === 'create'}
        tone="positive"
        badge="e-Fatura · Oluştur"
        title="Mal kabul + tedarikçi faturası oluşturulacak"
        message={
          `Bu işlem aşağıdaki kayıtları oluşturur:\n\n` +
          `• ${view.lines.length} kalemden MAL KABUL (stok girişi · 101)\n` +
          `• Tedarikçi faturası (SAF) → CARİYE BORÇ yazılır\n` +
          `• Tedarikçi: ${view.partner.name || view.header?.supplier_name || '—'}\n` +
          `• Toplam (KDV dahil): ${money(view.header?.payable_amount, cur)}\n\n` +
          `Onaylıyor musunuz?`
        }
        cancelLabel="Vazgeç"
        confirmLabel="Oluştur ve kaydet"
        confirmLoading={busy}
        closeOnBackdrop={!busy}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => void handleCreate()}
      />
      <ProcurementConfirmDialog
        open={confirmKind === 'reconcile'}
        tone="warning"
        badge="e-Fatura · Mutabakat"
        title="Mal kabul, e-fatura ile faturalanacak"
        message={
          `Mal kabul, gelen e-fatura değerleriyle faturalanır:\n\n` +
          `• Eşleşen ${reconcileMatches.length} kalem tedarikçi faturasına (SAF) işlenir\n` +
          `• CARİYE BORÇ oluşur\n` +
          `• Tedarikçi: ${view.partner.name || view.header?.supplier_name || '—'}\n` +
          `• Toplam (KDV dahil): ${money(view.header?.payable_amount, cur)}\n\n` +
          `Onaylıyor musunuz?`
        }
        cancelLabel="Vazgeç"
        confirmLabel="Mutabakatı uygula"
        confirmLoading={busy}
        closeOnBackdrop={!busy}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => void handleReconcile()}
      />
    </div>
  );
}
