'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Database,
  Filter,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Search,
  Table2,
  X,
} from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  getAdminCatalog,
  getAdminDocumentDetail,
  listAdminDocuments,
  getTenants,
  searchAdminLookup,
  updateAdminTableRow,
  type AdminCatalog,
  type AdminDocumentDetail,
  type AdminDocumentList,
  type AdminLookups,
  type AdminLookupOption,
  type AdminTableBlock,
  type AdminTableColumn,
  type AdminTableRef,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { TenantAdminListItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { AdminAvatar, AdminHero, ADMIN_SURFACE, C } from '@/features/admin/adminUi';

const PAGE_SIZE = 50;
const DEBOUNCE_MS = 400;
const SYSTEM_COLUMNS = ['id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'confirmed_by'];

/* ── Yardımcılar ─────────────────────────────────────────────────────────── */

function shortId(value: unknown): string {
  const s = String(value ?? '');
  return s.length > 12 ? `${s.slice(0, 8)}…` : s;
}

function fmtDateValue(value: unknown, withTime: boolean): string {
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  const p = (n: number) => String(n).padStart(2, '0');
  let s = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
  if (withTime) s += ` ${p(d.getHours())}:${p(d.getMinutes())}`;
  return s;
}

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

function statusTone(value: string): Tone {
  const v = value.toLocaleLowerCase('tr');
  if (/(posted|confirmed|completed|tamamla|onayl|tahsil|closed|kapal|approved|active|aktif|delivered|teslim)/.test(v))
    return 'success';
  if (/(cancel|iptal|karşılıksız|karsiliksiz|protest|reject|red|blocked|blok|error|hata)/.test(v))
    return 'danger';
  if (/(partial|kısmi|kismi|submitted|gönder|released|serbest|ibraz|pending|bekle|hold)/.test(v))
    return 'warning';
  if (/(draft|taslak|open|açık|acik|planned|planlan|new|yeni|portföy|portfoy)/.test(v))
    return 'info';
  return 'neutral';
}

const TONE_STYLES: Record<Tone, { bg: string; fg: string }> = {
  success: { bg: C.successSoft, fg: '#15803d' },
  warning: { bg: C.warningSoft, fg: '#a16207' },
  danger: { bg: C.dangerSoft, fg: '#b91c1c' },
  info: { bg: C.primarySoft, fg: C.primaryStrong },
  neutral: { bg: C.neutralSoft, fg: C.ink3 },
};

function isSystemColumn(name: string): boolean {
  return SYSTEM_COLUMNS.includes(name);
}

/* ── Ana sayfa ───────────────────────────────────────────────────────────── */

const EMPTY_CATALOG: AdminCatalog = {
  processes: [],
  documents: [],
  orphan_tables: [],
  all_tables: [],
  modules: [],
};

export default function AdminTablesPage() {
  const systemKey = useAdminStore((s) => s.systemKey);

  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [catalog, setCatalog] = useState<AdminCatalog>(EMPTY_CATALOG);
  const [tenantId, setTenantId] = useState('');
  const [tableKey, setTableKey] = useState('');

  const [list, setList] = useState<AdminDocumentList | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Tablo listesi (sol panel) araması.
  const [tableQuery, setTableQuery] = useState('');

  // Grid: metin araması.
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');

  // Grid: sütun filtreleri.
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterInput, setFilterInput] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<Record<string, string>>({});

  const [kindValue, setKindValue] = useState('');
  const [page, setPage] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [openRowId, setOpenRowId] = useState<string | null>(null);

  useEffect(() => {
    if (!systemKey) return;
    void Promise.all([getTenants(systemKey), getAdminCatalog(systemKey)])
      .then(([tn, cat]) => {
        setTenants(tn);
        setCatalog(cat);
      })
      .catch((e) => setError(getAxiosErrorMessage(e, 'Başlangıç verileri yüklenemedi.')));
  }, [systemKey]);

  useEffect(() => {
    const t = window.setTimeout(() => setQ(searchInput.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = window.setTimeout(() => setFilters(filterInput), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [filterInput]);

  useEffect(() => {
    setPage(0);
  }, [q, filters, kindValue, tenantId, tableKey]);

  const loadList = useCallback(async () => {
    if (!systemKey || !tenantId || !tableKey) {
      setList(null);
      return;
    }
    setLoadingList(true);
    setError('');
    try {
      const res = await listAdminDocuments(systemKey, tenantId, tableKey, {
        q: q || undefined,
        kind: kindValue || undefined,
        filters,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setList(res);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Tablo verisi yüklenemedi.'));
      setList(null);
    } finally {
      setLoadingList(false);
    }
  }, [systemKey, tenantId, tableKey, q, kindValue, filters, page]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const totalPages = useMemo(
    () => (list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1),
    [list],
  );

  const tenantName = tenants.find((t) => t.id === tenantId)?.name ?? '';
  const selectedTable = useMemo(
    () => catalog.all_tables.find((t) => t.key === tableKey) ?? null,
    [catalog.all_tables, tableKey],
  );

  const tablesByModule = useMemo(() => {
    const map = new Map<string, AdminTableRef[]>();
    for (const t of catalog.all_tables) {
      const arr = map.get(t.module) ?? [];
      arr.push(t);
      map.set(t.module, arr);
    }
    return catalog.modules
      .map((m) => [m, map.get(m) ?? []] as const)
      .filter(([, v]) => v.length);
  }, [catalog]);

  const filteredTablesByModule = useMemo(() => {
    const term = tableQuery.trim().toLocaleLowerCase('tr');
    if (!term) return tablesByModule;
    return tablesByModule
      .map(
        ([m, ts]) =>
          [
            m,
            ts.filter(
              (t) =>
                t.label.toLocaleLowerCase('tr').includes(term) ||
                t.key.toLowerCase().includes(term),
            ),
          ] as const,
      )
      .filter(([, v]) => v.length);
  }, [tablesByModule, tableQuery]);

  const tableMatchCount = useMemo(
    () => filteredTablesByModule.reduce((sum, [, ts]) => sum + ts.length, 0),
    [filteredTablesByModule],
  );

  const activeFilterCount = useMemo(
    () => Object.values(filterInput).filter((v) => v.trim()).length,
    [filterInput],
  );

  function pickTable(key: string) {
    setTableKey(key);
    setSearchInput('');
    setQ('');
    setFilterInput({});
    setFilters({});
    setKindValue('');
    setPage(0);
    setOpenRowId(null);
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-3">
      <AdminHero
        eyebrow="Sistem Yönetimi · Veri Tabanı Aracı"
        title="SE16N · Tablo tarayıcı"
        description="Bir şirket ve tablo seçin — o tablonun kayıtları doğrudan ızgarada listelenir. Metinle arayın, sütun bazında filtreleyin, bir satıra tıklayıp inceleyin veya düzeltin."
      />

      <div
        className="flex items-stretch gap-0 overflow-hidden rounded-[12px] text-[12.5px]"
        style={{ background: C.warningSoft, color: '#92400e', border: '1px solid #fadfa3' }}
      >
        <span className="shrink-0" style={{ width: 3, background: C.warning }} aria-hidden />
        <span className="flex items-start gap-2.5 px-3.5 py-3">
          <span
            className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-lg"
            style={{ background: '#fae6b8', color: '#b45309' }}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="leading-relaxed">
            Bu ekrandaki düzenlemeler <b>canlı müşteri verisini</b> değiştirir ve bağlı bakiye/özet
            hesaplarını otomatik yeniden hesaplamaz. Yalnızca destek amacıyla, ne yaptığınızdan emin
            olarak kullanın.
          </span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3" style={ADMIN_SURFACE}>
        <span className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
          Şirket
        </span>
        <CompanySearchHelp tenants={tenants} value={tenantId} onChange={setTenantId} />
        {tenantId && !tableKey ? (
          <span className="text-[12px]" style={{ color: C.ink4 }}>
            Soldan bir tablo seçin.
          </span>
        ) : null}
        {list ? (
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loadingList}
            className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[10px] border bg-white px-3 text-[12.5px] font-semibold transition disabled:opacity-50"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} aria-hidden />
            Yenile
          </button>
        ) : null}
      </div>

      {error ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.dangerSoft, color: '#b91c1c', border: `1px solid ${C.borderSoft}` }}
        >
          {error}
        </div>
      ) : null}
      {success ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.successSoft, color: '#15803d', border: `1px solid ${C.borderSoft}` }}
        >
          {success}
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[320px_1fr]">
        {/* Sol panel — tablo dizini */}
        <TableDirectory
          groups={filteredTablesByModule}
          totalTables={catalog.all_tables.length}
          matchCount={tableMatchCount}
          query={tableQuery}
          onQueryChange={setTableQuery}
          activeKey={tableKey}
          onPick={pickTable}
        />

        {/* Sağ içerik — grid */}
        <div className="min-w-0 space-y-3">
          {!tenantId ? (
            <EmptyState icon={<Building2 />} text="Önce yukarıdan bir şirket seçin." />
          ) : !tableKey ? (
            <EmptyState
              icon={<Table2 />}
              text="Soldaki dizinden bir tablo seçin — kayıtları burada listelenecek."
            />
          ) : (
            <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
              <div
                className="flex flex-wrap items-center gap-3 px-3.5 py-3"
                style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.55)' }}
              >
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
                  style={{ background: C.primarySoft, color: C.primary }}
                >
                  <Table2 className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-semibold leading-tight" style={{ color: C.ink }}>
                    {list?.document.label ?? selectedTable?.label ?? tableKey}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: C.ink4 }}>
                    <span>{tenantName}</span>
                    <span aria-hidden>·</span>
                    <span
                      className="rounded-full px-1.5 py-px text-[10.5px] font-semibold"
                      style={{ background: C.neutralSoft, color: C.ink3 }}
                    >
                      {list ? `${list.total} kayıt` : '…'}
                    </span>
                    {list ? (
                      <span
                        className="rounded-full px-1.5 py-px text-[10.5px] font-semibold"
                        style={{ background: C.neutralSoft, color: C.ink3 }}
                      >
                        {list.columns.length} sütun
                      </span>
                    ) : null}
                    <span
                      className="rounded-[5px] px-1.5 py-px font-mono text-[10px]"
                      style={{ background: C.neutralSoft, color: C.ink3 }}
                    >
                      {tableKey}
                    </span>
                  </div>
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterOpen((v) => !v)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-[12px] font-semibold transition"
                    style={{
                      borderColor: filterOpen || activeFilterCount ? C.primary : 'rgba(15,45,98,0.14)',
                      color: filterOpen || activeFilterCount ? C.primary : C.ink3,
                      background: filterOpen || activeFilterCount ? C.primarySoft : '#fff',
                    }}
                  >
                    <Filter className="h-3.5 w-3.5" />
                    Filtre
                    {activeFilterCount ? (
                      <span
                        className="grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white"
                        style={{ background: C.primary }}
                      >
                        {activeFilterCount}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-[12px] font-semibold transition"
                    style={{
                      borderColor: showAll ? C.primary : 'rgba(15,45,98,0.14)',
                      color: showAll ? C.primary : C.ink3,
                      background: showAll ? C.primarySoft : '#fff',
                    }}
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    {showAll ? 'Tüm alanlar' : 'Önemli alanlar'}
                  </button>
                  <div className="relative w-[16rem]">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                      style={{ color: C.ink4 }}
                      aria-hidden
                    />
                    <input
                      type="search"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Metin alanlarında ara…"
                      className="h-9 w-full rounded-[10px] border bg-white pl-9 pr-3 text-[13px] outline-none transition focus:border-[#0066cc] focus:ring-2 focus:ring-[#0066cc]/15"
                      style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                    />
                  </div>
                </div>
              </div>

              {filterOpen ? (
                <FilterPanel
                  columns={list?.columns ?? []}
                  showAll={showAll}
                  values={filterInput}
                  onChange={setFilterInput}
                />
              ) : null}

              {list?.kind_filter ? (
                <div
                  className="flex flex-wrap items-center gap-1.5 px-3.5 py-2.5"
                  style={{ borderBottom: `1px solid ${C.borderSoft}` }}
                >
                  <span
                    className="mr-1 text-[10.5px] font-bold uppercase tracking-[0.06em]"
                    style={{ color: C.ink4 }}
                  >
                    Tür
                  </span>
                  <KindChip label="Tümü" active={!kindValue} onClick={() => setKindValue('')} />
                  {list.kind_filter.variants.map((v) => (
                    <KindChip
                      key={v.value}
                      label={v.label}
                      active={kindValue === v.value}
                      onClick={() => setKindValue(v.value)}
                    />
                  ))}
                </div>
              ) : null}

              <DataGrid
                columns={list?.columns ?? []}
                rows={list?.rows ?? []}
                primaryKey={list?.primary_key ?? 'id'}
                lookups={list?.lookups ?? {}}
                valueLabels={list?.value_labels ?? {}}
                loading={loadingList}
                showAll={showAll}
                onRowClick={(row) => setOpenRowId(String(row[list?.primary_key ?? 'id']))}
              />

              <div
                className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5 text-[12px]"
                style={{ borderTop: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.6)', color: C.ink3 }}
              >
                <span className="font-semibold" style={{ color: C.ink2 }}>
                  {list && list.total > 0
                    ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, list.total)} / ${list.total}`
                    : '0 kayıt'}
                </span>
                <span className="hidden sm:inline" style={{ color: C.ink4 }}>
                  Bir satıra tıklayarak kaydı açın.
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] border bg-white transition hover:bg-[#eef5ff] disabled:opacity-35 disabled:hover:bg-white"
                    style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                    disabled={page <= 0 || loadingList}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    aria-label="Önceki sayfa"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span
                    className="inline-flex h-8 items-center rounded-[8px] px-2.5 font-mono text-[11.5px] font-semibold"
                    style={{ background: '#fff', border: '1px solid rgba(15,45,98,0.14)', color: C.ink2 }}
                  >
                    {page + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] border bg-white transition hover:bg-[#eef5ff] disabled:opacity-35 disabled:hover:bg-white"
                    style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                    disabled={page >= totalPages - 1 || loadingList}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Sonraki sayfa"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {openRowId && systemKey && tenantId && tableKey ? (
        <RecordDrawer
          systemKey={systemKey}
          tenantId={tenantId}
          tenantName={tenantName}
          tableKey={tableKey}
          rowId={openRowId}
          onClose={() => setOpenRowId(null)}
          onChanged={() => {
            setSuccess('Kayıt güncellendi.');
            void loadList();
            window.setTimeout(() => setSuccess(''), 4000);
          }}
        />
      ) : null}
    </div>
  );
}

/* ── Sol panel: tablo dizini ─────────────────────────────────────────────── */

function TableDirectory({
  groups,
  totalTables,
  matchCount,
  query,
  onQueryChange,
  activeKey,
  onPick,
}: {
  groups: readonly (readonly [string, AdminTableRef[]])[];
  totalTables: number;
  matchCount: number;
  query: string;
  onQueryChange: (v: string) => void;
  activeKey: string;
  onPick: (key: string) => void;
}) {
  return (
    <div className="flex max-h-[calc(100vh-220px)] flex-col overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
      <div
        className="flex items-center gap-2 px-3.5 py-2.5"
        style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.6)' }}
      >
        <Database className="h-4 w-4 shrink-0" style={{ color: C.primary }} aria-hidden />
        <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: C.ink2 }}>
          Tablolar
        </span>
        <span
          className="ml-auto rounded-full px-2 py-px text-[10.5px] font-semibold"
          style={{ background: C.neutralSoft, color: C.ink3 }}
        >
          {query.trim() ? `${matchCount} / ${totalTables}` : totalTables}
        </span>
      </div>

      <div className="p-2.5" style={{ borderBottom: `1px solid ${C.borderSoft}` }}>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: C.ink4 }}
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Tablo adı veya anahtarı…"
            className="h-9 w-full rounded-[9px] border bg-white pl-8 pr-3 text-[12.5px] outline-none transition focus:border-[#0066cc] focus:ring-2 focus:ring-[#0066cc]/15"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {groups.length === 0 ? (
          <div className="px-2.5 py-10 text-center text-[12px]" style={{ color: C.ink4 }}>
            Eşleşen tablo yok.
          </div>
        ) : (
          groups.map(([module, tables]) => (
            <div key={module} className="mb-1.5">
              <div
                className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.07em]"
                style={{ color: C.ink4 }}
              >
                {module}
              </div>
              <div className="flex flex-col gap-px">
                {tables.map((t) => {
                  const active = t.key === activeKey;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => onPick(t.key)}
                      className={`group flex w-full items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-left transition-colors ${
                        active ? '' : 'hover:bg-[#f1f6fd]'
                      }`}
                      style={
                        active
                          ? { background: C.primarySoft, boxShadow: 'inset 0 0 0 1px rgba(0,102,204,0.18)' }
                          : undefined
                      }
                    >
                      <Table2
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: active ? C.primary : C.ink4 }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className="block truncate text-[12.5px] font-semibold leading-snug"
                          style={{ color: active ? C.primaryStrong : C.ink }}
                        >
                          {t.label}
                        </span>
                        <span
                          className="block truncate font-mono text-[10px] leading-snug"
                          style={{ color: C.ink4 }}
                        >
                          {t.key}
                        </span>
                      </span>
                      <ChevronRight
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active ? '' : 'opacity-0 transition-opacity group-hover:opacity-60'
                        }`}
                        style={{ color: active ? C.primary : C.ink4 }}
                        aria-hidden
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function EmptyState({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3.5 rounded-[16px] py-24 text-center" style={ADMIN_SURFACE}>
      <span
        className="grid h-14 w-14 place-items-center rounded-2xl"
        style={{ background: C.primarySoft, color: C.primary, boxShadow: '0 0 0 8px rgba(0,102,204,0.05)' }}
      >
        {icon}
      </span>
      <div className="max-w-sm text-[13px] leading-relaxed" style={{ color: C.ink3 }}>
        {text}
      </div>
    </div>
  );
}

function KindChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center rounded-full border px-3 text-[11.5px] font-semibold transition"
      style={{
        borderColor: active ? C.primary : 'rgba(15,45,98,0.14)',
        background: active ? C.primary : '#fff',
        color: active ? '#fff' : C.ink3,
      }}
    >
      {label}
    </button>
  );
}

/* ── Sütun filtre paneli ─────────────────────────────────────────────────── */

function FilterPanel({
  columns,
  showAll,
  values,
  onChange,
}: {
  columns: AdminTableColumn[];
  showAll: boolean;
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const cols = useMemo(() => {
    const base = showAll ? columns : columns.filter((c) => c.primary);
    return (base.length ? base : columns).filter((c) => !c.primary_key);
  }, [columns, showAll]);

  const activeCount = Object.values(values).filter((v) => v.trim()).length;

  return (
    <div
      className="px-3.5 py-3"
      style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,0.45)' }}
    >
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.06em]" style={{ color: C.ink4 }}>
          Sütun filtreleri
        </span>
        {activeCount ? (
          <button
            type="button"
            onClick={() => onChange({})}
            className="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] font-semibold transition"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink3, background: '#fff' }}
          >
            <X className="h-3 w-3" />
            Temizle ({activeCount})
          </button>
        ) : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cols.map((c) => {
          const v = values[c.name] ?? '';
          return (
            <label key={c.name} className="block">
              <span className="mb-0.5 block truncate text-[10.5px] font-semibold" style={{ color: C.ink3 }}>
                {c.label}
              </span>
              <input
                value={v}
                onChange={(e) => onChange({ ...values, [c.name]: e.target.value })}
                placeholder="filtre…"
                className="h-8 w-full rounded-[8px] border bg-white px-2 text-[12px] outline-none transition focus:border-[#0066cc]"
                style={{
                  borderColor: v.trim() ? C.primary : 'rgba(15,45,98,0.14)',
                  background: v.trim() ? C.primarySoft : '#fff',
                  color: C.ink2,
                }}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}

/* ── Hücre değeri ────────────────────────────────────────────────────────── */

function CellValue({
  column,
  value,
  lookups,
  valueLabels,
}: {
  column: AdminTableColumn;
  value: unknown;
  lookups: AdminLookups;
  valueLabels: AdminLookups;
}) {
  if (value === null || value === undefined || value === '') {
    return <span style={{ color: C.ink4 }}>—</span>;
  }
  if (column.ref) {
    const label = lookups[column.name]?.[String(value)];
    return (
      <span title={String(value)}>
        <span style={{ color: label ? C.ink : C.ink3 }}>{label ?? shortId(value)}</span>
      </span>
    );
  }
  const codeLabel = valueLabels[column.name]?.[String(value)];
  if (codeLabel) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="font-mono text-[11px]" style={{ color: C.ink3 }}>
          {String(value)}
        </span>
        <span style={{ color: C.ink }}>{codeLabel}</span>
      </span>
    );
  }
  if (column.name === 'status' || column.name.endsWith('_status')) {
    const tone = statusTone(String(value));
    const st = TONE_STYLES[tone];
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] text-[11px] font-semibold"
        style={{ background: st.bg, color: st.fg }}
      >
        <span style={{ width: 5, height: 5, borderRadius: 999, background: st.fg }} />
        {String(value)}
      </span>
    );
  }
  if (column.type === 'bool') {
    const v = value === true || value === 'true';
    return (
      <span
        className="rounded-full px-2 py-[2px] text-[11px] font-semibold"
        style={v ? { background: C.successSoft, color: '#15803d' } : { background: C.neutralSoft, color: C.ink3 }}
      >
        {v ? 'Evet' : 'Hayır'}
      </span>
    );
  }
  if (column.type === 'datetime' || column.type === 'date') {
    return <span style={{ color: C.ink2 }}>{fmtDateValue(value, column.type === 'datetime')}</span>;
  }
  if (column.primary_key) {
    return (
      <span className="font-mono text-[11.5px]" style={{ color: C.ink3 }} title={String(value)}>
        {shortId(value)}
      </span>
    );
  }
  if (column.type === 'Decimal' || column.type === 'int' || column.type === 'float') {
    return <span className="font-mono tabular-nums" style={{ color: C.ink }}>{String(value)}</span>;
  }
  return <span style={{ color: C.ink2 }}>{String(value)}</span>;
}

/* ── Veri ızgarası ───────────────────────────────────────────────────────── */

function isNumericColumn(c: AdminTableColumn): boolean {
  return (
    !c.ref &&
    !c.primary_key &&
    c.name !== 'status' &&
    !c.name.endsWith('_status') &&
    (c.type === 'Decimal' || c.type === 'int' || c.type === 'float')
  );
}

function DataGrid({
  columns,
  rows,
  primaryKey,
  lookups,
  valueLabels,
  loading,
  showAll,
  onRowClick,
  compact,
}: {
  columns: AdminTableColumn[];
  rows: Record<string, unknown>[];
  primaryKey: string;
  lookups: AdminLookups;
  valueLabels: AdminLookups;
  loading?: boolean;
  showAll: boolean;
  onRowClick: (row: Record<string, unknown>) => void;
  compact?: boolean;
}) {
  const visibleColumns = useMemo(() => {
    const cols = showAll ? columns : columns.filter((c) => c.primary);
    return cols.length ? cols : columns;
  }, [columns, showAll]);

  const colCount = visibleColumns.length || 1;

  return (
    <div style={{ overflow: 'auto', maxHeight: compact ? '38vh' : '62vh' }}>
      <table
        style={{
          borderCollapse: 'separate',
          borderSpacing: 0,
          fontSize: 12.5,
          width: '100%',
          minWidth: 'max-content',
        }}
      >
        <thead>
          <tr>
            {visibleColumns.map((c) => (
              <th
                key={c.name}
                style={{
                  position: 'sticky',
                  top: 0,
                  zIndex: 3,
                  padding: '9px 14px',
                  textAlign: isNumericColumn(c) ? 'right' : 'left',
                  background: '#f4f8ff',
                  borderBottom: `1px solid ${C.borderSoft}`,
                  boxShadow: '0 1px 0 rgba(15,45,98,0.05)',
                  whiteSpace: 'nowrap',
                }}
              >
                <span
                  className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.055em]"
                  style={{ color: C.ink3 }}
                >
                  {c.label}
                  {!c.editable ? <Lock className="h-2.5 w-2.5 opacity-55" aria-hidden /> : null}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 7 }).map((_, r) => (
              <tr key={r}>
                {visibleColumns.map((c, ci) => (
                  <td
                    key={c.name}
                    style={{ padding: '11px 14px', borderBottom: `1px solid ${C.borderSoft}` }}
                  >
                    <div
                      className="h-2.5 animate-pulse rounded-full"
                      style={{
                        background: C.neutralSoft,
                        width: `${42 + ((r * 7 + ci * 13) % 6) * 9}%`,
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={colCount}>
                <div className="flex flex-col items-center gap-2.5 py-16 text-center">
                  <span
                    className="grid h-12 w-12 place-items-center rounded-2xl"
                    style={{ background: C.neutralSoft, color: C.ink4 }}
                  >
                    <Database className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="text-[13px] font-semibold" style={{ color: C.ink2 }}>
                    Kayıt bulunamadı
                  </div>
                  <div className="max-w-xs text-[12px]" style={{ color: C.ink4 }}>
                    Arama terimini veya sütun filtrelerini değiştirmeyi deneyin.
                  </div>
                </div>
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr
                key={String(row[primaryKey] ?? i)}
                onClick={() => onRowClick(row)}
                className="group cursor-pointer transition-colors hover:bg-[#eef5ff]"
              >
                {visibleColumns.map((c, ci) => {
                  const numeric = isNumericColumn(c);
                  return (
                    <td
                      key={c.name}
                      style={{
                        padding: '10px 14px',
                        borderBottom: `1px solid ${C.borderSoft}`,
                        maxWidth: 340,
                        whiteSpace: 'nowrap',
                        textAlign: numeric ? 'right' : 'left',
                        ...(ci === 0
                          ? {
                              position: 'sticky',
                              left: 0,
                              zIndex: 1,
                              background: 'inherit',
                              boxShadow: '1px 0 0 rgba(15,45,98,0.05)',
                            }
                          : null),
                      }}
                    >
                      <div
                        className="truncate"
                        style={ci === 0 ? { fontWeight: 600, color: C.ink } : undefined}
                      >
                        <CellValue
                          column={c}
                          value={row[c.name]}
                          lookups={lookups}
                          valueLabels={valueLabels}
                        />
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ── FK arama yardımı ────────────────────────────────────────────────────── */

function LookupPicker({
  systemKey,
  tenantId,
  refTable,
  valueId,
  valueLabel,
  onChange,
}: {
  systemKey: string;
  tenantId: string;
  refTable: string;
  valueId: string;
  valueLabel: string | null;
  onChange: (id: string, label: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<AdminLookupOption[]>([]);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchAdminLookup(systemKey, tenantId, refTable, q)
        .then((r) => alive && setOpts(r))
        .catch(() => alive && setOpts([]))
        .finally(() => alive && setLoading(false));
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [open, q, systemKey, tenantId, refTable]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-full items-center gap-2 rounded-[9px] border bg-white px-2.5 text-left text-[12.5px] transition"
        style={{ borderColor: 'rgba(15,45,98,0.14)', color: valueLabel || valueId ? C.ink2 : C.ink4 }}
      >
        <Search className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink4 }} aria-hidden />
        <span className="flex-1 truncate">{valueLabel || valueId || '(boş)'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink4 }} aria-hidden />
      </button>
      {open ? (
        <div
          className="absolute left-0 right-0 z-[91] mt-1 overflow-hidden rounded-[10px] border bg-white shadow-[0_20px_50px_rgba(8,31,72,0.25)]"
          style={{ borderColor: C.borderSoft }}
        >
          <div className="p-2">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="İsim / kod ara…"
              className="h-8 w-full rounded-[8px] border bg-white px-2.5 text-[12.5px] outline-none"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            />
          </div>
          <div className="max-h-[40vh] overflow-y-auto px-1 pb-1">
            <button
              type="button"
              onClick={() => {
                onChange('', null);
                setOpen(false);
              }}
              className="block w-full rounded-[8px] px-2.5 py-1.5 text-left text-[12px]"
              style={{ color: C.ink4 }}
            >
              (boş bırak)
            </button>
            {loading ? (
              <div className="px-2.5 py-3 text-[12px]" style={{ color: C.ink4 }}>
                Aranıyor…
              </div>
            ) : opts.length === 0 ? (
              <div className="px-2.5 py-3 text-[12px]" style={{ color: C.ink4 }}>
                Sonuç yok.
              </div>
            ) : (
              opts.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    onChange(o.id, o.label);
                    setOpen(false);
                  }}
                  className="block w-full rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition hover:bg-[#eef5ff]"
                  style={{ color: C.ink2 }}
                >
                  {o.label}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ── Tek kayıt düzenleyici ───────────────────────────────────────────────── */

type EditorContext = {
  systemKey: string;
  tenantId: string;
  tenantName: string;
};

function RecordEditor({
  ctx,
  tableKey,
  recordLabel,
  columns,
  primaryKey,
  row,
  lookups,
  onSaved,
}: {
  ctx: EditorContext;
  tableKey: string;
  recordLabel: string;
  columns: AdminTableColumn[];
  primaryKey: string;
  row: Record<string, unknown>;
  lookups: AdminLookups;
  onSaved: () => void;
}) {
  const initial = useMemo(() => {
    const v: Record<string, string> = {};
    for (const c of columns) {
      const raw = row[c.name];
      v[c.name] = raw === null || raw === undefined ? '' : String(raw);
    }
    return v;
  }, [columns, row]);

  const initialLabels = useMemo(() => {
    const v: Record<string, string | null> = {};
    for (const c of columns) {
      if (c.ref) v[c.name] = lookups[c.name]?.[String(row[c.name])] ?? null;
    }
    return v;
  }, [columns, row, lookups]);

  const [values, setValues] = useState<Record<string, string>>(initial);
  const [labels, setLabels] = useState<Record<string, string | null>>(initialLabels);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setValues(initial);
    setLabels(initialLabels);
  }, [initial, initialLabels]);

  const changes = useMemo(() => {
    const diff: Record<string, string> = {};
    for (const c of columns) {
      if (!c.editable) continue;
      if (values[c.name] !== initial[c.name]) diff[c.name] = values[c.name];
    }
    return diff;
  }, [columns, values, initial]);
  const changedNames = Object.keys(changes);

  const groups = useMemo(() => {
    const primary = columns.filter((c) => c.primary && !isSystemColumn(c.name));
    const other = columns.filter((c) => !c.primary && !isSystemColumn(c.name));
    const system = columns.filter((c) => isSystemColumn(c.name));
    return [
      { title: 'Öne çıkan alanlar', cols: primary },
      { title: 'Referanslar & diğer alanlar', cols: other },
      { title: 'Sistem alanları', cols: system },
    ].filter((g) => g.cols.length);
  }, [columns]);

  function labelFor(name: string): string {
    return columns.find((c) => c.name === name)?.label ?? name;
  }

  async function doSave() {
    setSaving(true);
    setErr('');
    try {
      const payload: Record<string, unknown> = {};
      for (const name of changedNames) payload[name] = changes[name] === '' ? null : changes[name];
      await updateAdminTableRow(ctx.systemKey, ctx.tenantId, tableKey, String(row[primaryKey]), payload);
      setConfirmOpen(false);
      onSaved();
    } catch (e) {
      setErr(getAxiosErrorMessage(e, 'Kayıt güncellenemedi.'));
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-5">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mb-2.5 flex items-center gap-2.5">
              <span
                className="text-[10.5px] font-bold uppercase tracking-[0.06em]"
                style={{ color: C.ink3 }}
              >
                {g.title}
              </span>
              <span className="h-px flex-1" style={{ background: C.borderSoft }} aria-hidden />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {g.cols.map((c) => {
                const locked = !c.editable;
                const changed = c.editable && values[c.name] !== initial[c.name];
                return (
                  <label key={c.name} className="block">
                    <span className="mb-1 flex flex-wrap items-center gap-x-1.5">
                      <span className="text-[12px] font-semibold" style={{ color: C.ink }}>
                        {c.label}
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: C.ink4 }}>
                        {c.name}
                        {c.nullable ? ' · boş olabilir' : ''}
                      </span>
                      {locked ? <Lock className="h-3 w-3" style={{ color: C.ink4 }} aria-hidden /> : null}
                      {changed ? (
                        <span
                          className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold"
                          style={{ color: C.primary }}
                        >
                          <span style={{ width: 5, height: 5, borderRadius: 999, background: C.primary }} />
                          değişti
                        </span>
                      ) : null}
                    </span>
                    {c.ref && !locked ? (
                      <LookupPicker
                        systemKey={ctx.systemKey}
                        tenantId={ctx.tenantId}
                        refTable={c.ref}
                        valueId={values[c.name]}
                        valueLabel={labels[c.name] ?? null}
                        onChange={(id, label) => {
                          setValues((p) => ({ ...p, [c.name]: id }));
                          setLabels((p) => ({ ...p, [c.name]: label }));
                        }}
                      />
                    ) : c.type === 'bool' && !locked ? (
                      <select
                        value={values[c.name]}
                        onChange={(e) => setValues((p) => ({ ...p, [c.name]: e.target.value }))}
                        className="h-9 w-full rounded-[9px] border px-2.5 text-[13px] outline-none transition"
                        style={{
                          borderColor: changed ? C.primary : 'rgba(15,45,98,0.14)',
                          color: C.ink2,
                          background: changed ? C.primarySoft : '#fff',
                        }}
                      >
                        <option value="">(boş)</option>
                        <option value="true">Evet (true)</option>
                        <option value="false">Hayır (false)</option>
                      </select>
                    ) : (
                      <input
                        value={values[c.name]}
                        onChange={(e) => setValues((p) => ({ ...p, [c.name]: e.target.value }))}
                        disabled={locked}
                        placeholder={c.nullable ? '(boş)' : ''}
                        className="h-9 w-full rounded-[9px] border px-2.5 font-mono text-[12.5px] outline-none transition disabled:cursor-not-allowed"
                        style={{
                          borderColor: changed ? C.primary : 'rgba(15,45,98,0.14)',
                          color: locked ? C.ink4 : C.ink2,
                          background: locked ? C.neutralSoft : changed ? C.primarySoft : '#fff',
                        }}
                      />
                    )}
                    {c.ref && locked ? (
                      <span className="mt-1 block text-[11px]" style={{ color: C.ink4 }}>
                        {labels[c.name] ?? '—'}
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {err ? (
        <div className="mt-3 rounded-[9px] px-3 py-2 text-[12px]" style={{ background: C.dangerSoft, color: '#b91c1c' }}>
          {err}
        </div>
      ) : null}
      <div
        className="mt-4 flex items-center gap-2.5 rounded-[10px] px-3 py-2.5"
        style={{ background: 'rgba(248,251,255,0.7)', border: `1px solid ${C.borderSoft}` }}
      >
        {changedNames.length > 0 ? (
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
            style={{ background: C.primarySoft, color: C.primaryStrong }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 999, background: C.primary }} />
            {changedNames.length} alan değişti
          </span>
        ) : (
          <span className="text-[11.5px]" style={{ color: C.ink4 }}>
            Henüz değişiklik yok
          </span>
        )}
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          disabled={changedNames.length === 0}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-semibold text-white transition disabled:opacity-40"
          style={{
            background: C.primary,
            boxShadow: changedNames.length ? '0 6px 16px rgba(0,102,204,0.25)' : 'none',
          }}
        >
          <Save className="h-3.5 w-3.5" aria-hidden />
          Kaydet
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Değişiklik kaydedilsin mi?"
        description={`${ctx.tenantName} şirketinin "${recordLabel}" kaydında ${changedNames.length} alan güncellenecek. Bu işlem doğrudan canlı veritabanına yazılır ve geri alınamaz.`}
        confirmLabel="Evet, kaydet"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={saving}
        onConfirm={() => void doSave()}
        onClose={() => setConfirmOpen(false)}
      >
        <div className="rounded-[9px] px-3 py-2 text-[12px]" style={{ background: C.neutralSoft, color: C.ink2 }}>
          {changedNames.map((n) => (
            <div key={n} className="flex flex-wrap items-center gap-1">
              <span className="font-semibold">{labelFor(n)}:</span>
              <span style={{ color: C.error }}>{initial[n] || '(boş)'}</span>
              <ArrowRight className="h-3 w-3" style={{ color: C.ink4 }} />
              <span style={{ color: C.success }}>{changes[n] || '(boş)'}</span>
            </div>
          ))}
        </div>
      </ConfirmDialog>
    </div>
  );
}

/* ── Kayıt çekmecesi: seçilen satırın tüm alanları + varsa alt tablolar ──── */

function RecordDrawer({
  systemKey,
  tenantId,
  tenantName,
  tableKey,
  rowId,
  onClose,
  onChanged,
}: {
  systemKey: string;
  tenantId: string;
  tenantName: string;
  tableKey: string;
  rowId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<AdminDocumentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [editLine, setEditLine] = useState<{ block: AdminTableBlock; row: Record<string, unknown> } | null>(null);

  const ctx: EditorContext = { systemKey, tenantId, tenantName };

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      setDetail(await getAdminDocumentDetail(systemKey, tenantId, tableKey, rowId));
    } catch (e) {
      setErr(getAxiosErrorMessage(e, 'Kayıt yüklenemedi.'));
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [systemKey, tenantId, tableKey, rowId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-slate-950/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <aside
        className="fixed inset-y-0 right-0 z-[61] flex w-full max-w-[860px] flex-col bg-white shadow-[0_0_60px_rgba(8,31,72,0.3)]"
        aria-label="Kayıt detayı"
      >
        <div
          className="flex items-center gap-3 px-5 py-4"
          style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.6)' }}
        >
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-[11px]"
            style={{ background: C.primarySoft, color: C.primary }}
          >
            <Table2 className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
              {tenantName} · {detail?.document.label ?? tableKey}
            </div>
            <div className="mt-0.5 truncate font-mono text-[12px]" style={{ color: C.ink2 }}>
              {rowId}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] transition hover:brightness-95"
            style={{ color: C.ink3, background: C.neutralSoft }}
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-24" style={{ color: C.ink3 }}>
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
              Kayıt yükleniyor…
            </div>
          ) : err ? (
            <div className="rounded-[9px] px-3 py-2 text-[12px]" style={{ background: C.dangerSoft, color: '#b91c1c' }}>
              {err}
            </div>
          ) : detail ? (
            <div className="space-y-5">
              <section className="overflow-hidden rounded-[14px] border" style={{ borderColor: C.borderSoft }}>
                <div
                  className="flex items-center gap-2.5 px-4 py-3"
                  style={{ background: 'rgba(248,251,255,.7)', borderBottom: `1px solid ${C.borderSoft}` }}
                >
                  <span
                    className="grid h-7 w-7 place-items-center rounded-lg"
                    style={{ background: C.primarySoft, color: C.primary }}
                  >
                    <Table2 className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: C.ink2 }}>
                    Kayıt
                  </span>
                </div>
                <div className="px-4 py-4">
                  <RecordEditor
                    ctx={ctx}
                    tableKey={detail.header.table_key}
                    recordLabel={detail.document.label}
                    columns={detail.header.columns}
                    primaryKey={detail.header.primary_key}
                    row={detail.header.row}
                    lookups={detail.header.lookups}
                    onSaved={() => {
                      void load();
                      onChanged();
                    }}
                  />
                </div>
              </section>

              {detail.lines.map((block) => (
                <section
                  key={block.table_key}
                  className="overflow-hidden rounded-[14px] border"
                  style={{ borderColor: C.borderSoft }}
                >
                  <div
                    className="flex items-center gap-2.5 px-4 py-3"
                    style={{ background: 'rgba(248,251,255,.7)', borderBottom: `1px solid ${C.borderSoft}` }}
                  >
                    <span
                      className="grid h-7 w-7 place-items-center rounded-lg"
                      style={{ background: C.primarySoft, color: C.primary }}
                    >
                      <Layers className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: C.ink2 }}>
                      {block.label}
                    </span>
                    <span
                      className="rounded-full px-2 py-px text-[10.5px] font-semibold"
                      style={{ background: C.neutralSoft, color: C.ink3 }}
                    >
                      {block.rows.length} satır
                    </span>
                  </div>
                  <DataGrid
                    columns={block.columns}
                    rows={block.rows}
                    primaryKey={block.primary_key}
                    lookups={block.lookups}
                    valueLabels={block.value_labels}
                    showAll={false}
                    compact
                    onRowClick={(row) => setEditLine({ block, row })}
                  />
                </section>
              ))}
            </div>
          ) : null}
        </div>

        <div
          className="flex items-center gap-2 px-5 py-3 text-[11.5px]"
          style={{ borderTop: `1px solid ${C.borderSoft}`, color: C.ink4 }}
        >
          Alanları yukarıda düzenleyin; varsa bir alt satırı düzenlemek için satıra tıklayın.
          <button
            type="button"
            onClick={onClose}
            className="ml-auto inline-flex h-9 items-center rounded-[9px] border px-3.5 text-[12.5px] font-semibold"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
          >
            Kapat
          </button>
        </div>
      </aside>

      {editLine ? (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/45 p-4 pt-[6vh] backdrop-blur-sm"
          onClick={() => setEditLine(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[16px] bg-white shadow-[0_30px_80px_rgba(8,31,72,0.35)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="flex items-center justify-between gap-3 px-5 py-3"
              style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.6)' }}
            >
              <div className="min-w-0">
                <div className="text-[13px] font-semibold" style={{ color: C.ink }}>
                  {editLine.block.label} · satır düzenle
                </div>
                <div className="truncate font-mono text-[11px]" style={{ color: C.ink3 }}>
                  {String(editLine.row[editLine.block.primary_key])}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditLine(null)}
                className="grid h-7 w-7 place-items-center rounded-md"
                style={{ color: C.ink3, background: C.neutralSoft }}
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <RecordEditor
                ctx={ctx}
                tableKey={editLine.block.table_key}
                recordLabel={editLine.block.label}
                columns={editLine.block.columns}
                primaryKey={editLine.block.primary_key}
                row={editLine.row}
                lookups={editLine.block.lookups}
                onSaved={() => {
                  setEditLine(null);
                  void load();
                  onChanged();
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/* ── Şirket arama yardımı ────────────────────────────────────────────────── */

function CompanySearchHelp({
  tenants,
  value,
  onChange,
}: {
  tenants: TenantAdminListItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const selected = tenants.find((t) => t.id === value) ?? null;

  const filtered = useMemo(() => {
    const term = q.trim().toLocaleLowerCase('tr');
    if (!term) return tenants;
    return tenants.filter((t) =>
      [t.name, t.slug, t.registration_contact_email]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase('tr').includes(term)),
    );
  }, [tenants, q]);

  function pick(id: string) {
    onChange(id);
    setOpen(false);
    setQ('');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 min-w-[18rem] items-center gap-2 rounded-[10px] border bg-white px-3 text-left text-[13px] transition hover:border-[#0066cc]"
        style={{ borderColor: 'rgba(15,45,98,0.14)', color: selected ? C.ink : C.ink4 }}
      >
        <Building2 className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink4 }} aria-hidden />
        <span className="flex-1 truncate">{selected ? selected.name : 'Şirket seçin…'}</span>
        <Search className="h-3.5 w-3.5 shrink-0" style={{ color: C.ink3 }} aria-hidden />
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/45 p-4 pt-[10vh] backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-[16px] bg-white shadow-[0_30px_80px_rgba(8,31,72,0.35)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="flex items-center justify-between gap-3 px-4 py-3"
              style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.6)' }}
            >
              <div className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
                Şirket arama yardımı
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-7 w-7 place-items-center rounded-md"
                style={{ color: C.ink3, background: C.neutralSoft }}
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: C.ink4 }}
                  aria-hidden
                />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Şirket adı, slug veya e-posta ara…"
                  className="h-9 w-full rounded-[10px] border bg-white pl-9 pr-3 text-[13px] outline-none"
                  style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                />
              </div>
            </div>
            <div className="max-h-[46vh] overflow-y-auto px-2 pb-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-[13px]" style={{ color: C.ink4 }}>
                  Eşleşen şirket bulunamadı.
                </div>
              ) : (
                filtered.map((t) => {
                  const active = t.id === value;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => pick(t.id)}
                      className="flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition"
                      style={{ background: active ? C.primarySoft : 'transparent' }}
                    >
                      <AdminAvatar name={t.name} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold" style={{ color: C.ink }}>
                          {t.name}
                        </span>
                        <span className="block truncate font-mono text-[11px]" style={{ color: C.ink3 }}>
                          {t.slug}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px]" style={{ color: C.ink4 }}>
                        {t.total_user_count ?? 0} kullanıcı
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
