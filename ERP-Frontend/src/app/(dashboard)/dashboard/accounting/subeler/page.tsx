'use client';

/**
 * Şube Yönetimi — HTML mock (screens-sube.jsx) ile birebir tasarım.
 *
 * Backend uçları (AccountingBranch şemasıyla birebir alanlar):
 *   - GET   /api/v1/accounting/branches
 *   - POST  /api/v1/accounting/branches
 *   - PATCH /api/v1/accounting/branches/{id}
 *
 * `employees`, `vouchers30d`, `createdAt` mock alanları backend'de yok →
 * tabloda "—" gösteriyoruz; KPI "Toplam Personel" 0 olarak hesaplanıyor.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  Download,
  Flag,
  Home,
  Pencil,
  Plus,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import {
  createBranch,
  listBranches,
  updateBranch,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';

/* ------------------------- helpers ------------------------- */

type SortKey = 'sort_order' | 'code' | 'name';
type ChipId = 'hepsi' | 'aktif' | 'pasif' | 'merkez';

function fmtNumber(n: number): string {
  return n.toLocaleString('tr-TR');
}

/* =========================== PAGE =========================== */

export default function BranchManagementPage() {
  const [rows, setRows] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'sort_order',
    dir: 'asc',
  });
  /** "new" → yeni şube modali, "<id>" → mevcut şubeyi düzenleme, null → kapalı. */
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const list = await listBranches();
      setRows(list);
    } catch {
      setErr('Şubeler yüklenemedi.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const total = rows.length;
    const active = rows.filter((b) => b.is_active).length;
    const pasif = total - active;
    const def = rows.find((b) => b.is_default) ?? null;
    return { total, active, pasif, def, totalEmp: 0 };
  }, [rows]);

  const filtered = useMemo(() => {
    let list = rows;
    if (chip === 'aktif') list = list.filter((b) => b.is_active);
    if (chip === 'pasif') list = list.filter((b) => !b.is_active);
    if (chip === 'merkez') list = list.filter((b) => b.is_default);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (b) =>
          b.code.toLowerCase().includes(q) ||
          b.name.toLowerCase().includes(q) ||
          (b.description ?? '').toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      const A = a[sort.key];
      const B = b[sort.key];
      let cmp: number;
      if (typeof A === 'number' && typeof B === 'number') cmp = A - B;
      else cmp = String(A ?? '').localeCompare(String(B ?? ''), 'tr');
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [rows, query, chip, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));

  /* ------------ row actions ------------ */
  async function toggleActive(b: AccountingBranch) {
    setErr('');
    try {
      await updateBranch(b.id, { is_active: !b.is_active });
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Durum değiştirilemedi.');
    }
  }

  async function setAsDefault(b: AccountingBranch) {
    setErr('');
    try {
      await updateBranch(b.id, { is_default: true });
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Merkez atanamadı.');
    }
  }

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Yapılandırma · Organizasyon
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Building2 className="h-7 w-7 opacity-80" /> Şube yönetimi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Organizasyon şubelerinizi tanımlayın; cari, stok ve fiş kayıtları seçilen şube kapsamında çalışır.
              Varsayılan (merkez) şube yeni kayıtlarda otomatik atanır.
            </p>
            {/* Inline stats */}
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam şube" value={loading ? '…' : String(totals.total)} mono />
              <Stat label="Aktif" value={loading ? '…' : String(totals.active)} mono />
              <Stat
                label="Merkez"
                value={loading ? '…' : totals.def ? `${totals.def.code} — ${totals.def.name}` : '—'}
              />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Şube
            </button>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          tone="accent"
          label="Toplam Şube"
          value={loading ? '…' : fmtNumber(totals.total)}
          sub="Tüm kayıtlı şubeler"
        />
        <KpiCard
          tone="success"
          label="Aktif"
          value={loading ? '…' : fmtNumber(totals.active)}
          sub={`${fmtNumber(totals.pasif)} pasif`}
        />
        <KpiCard
          tone="info"
          label="Toplam Personel"
          value={loading ? '…' : fmtNumber(totals.totalEmp)}
          sub="Şubeye bağlı çalışan"
        />
        <KpiCard
          tone="warning"
          label="Merkez Şube"
          value={loading ? '…' : totals.def?.code ?? '—'}
          sub={totals.def?.name ?? 'Henüz atanmadı'}
        />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Toolbar ============ */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kod, ad veya açıklama ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip id="hepsi" active={chip === 'hepsi'} count={totals.total} onClick={() => setChip('hepsi')}>
            Hepsi
          </Chip>
          <Chip id="aktif" active={chip === 'aktif'} count={totals.active} onClick={() => setChip('aktif')}>
            Aktif
          </Chip>
          <Chip id="pasif" active={chip === 'pasif'} count={totals.pasif} onClick={() => setChip('pasif')}>
            Pasif
          </Chip>
          <Chip id="merkez" active={chip === 'merkez'} count={totals.def ? 1 : 0} onClick={() => setChip('merkez')}>
            Merkez
          </Chip>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[color:var(--border-soft)] bg-white px-2.5 text-[12px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
          >
            <Download className="h-3 w-3" /> Excel
          </button>
        </div>
      </div>

      {/* ============ Table ============ */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-[12.5px]">
            <thead className="border-b border-border-soft bg-white/60 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ink-3)]">
              <tr>
                <Th width={60} align="center" sortKey="sort_order" sort={sort} onSort={toggleSort}>
                  Sıra
                </Th>
                <Th width={140} sortKey="code" sort={sort} onSort={toggleSort}>
                  Kod
                </Th>
                <Th sortKey="name" sort={sort} onSort={toggleSort}>
                  Şube Adı
                </Th>
                <Th width={100} align="right">
                  Personel
                </Th>
                <Th width={100} align="right">
                  30g Fiş
                </Th>
                <Th width={120}>Oluşturma</Th>
                <Th width={100}>Durum</Th>
                <Th width={150} align="right">
                  &nbsp;
                </Th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Eşleşen şube yok.
                  </td>
                </tr>
              ) : (
                filtered.map((b) => (
                  <tr key={b.id} className="row-hover border-b border-border-soft transition-colors last:border-b-0">
                    {/* Sıra */}
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className="font-mono inline-grid h-6 w-6 place-items-center rounded-md bg-[color:var(--neutral-soft,#f1f5f9)] text-[11px] font-bold text-[color:var(--ink-2)]"
                        aria-hidden
                      >
                        {b.sort_order}
                      </span>
                    </td>
                    {/* Kod */}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12.5px] font-semibold text-[color:var(--ink)]">
                          {b.code}
                        </span>
                        {b.is_default ? <Tag tone="warning" dot>Merkez</Tag> : null}
                      </div>
                    </td>
                    {/* Şube Adı */}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
                          style={{
                            background: b.is_default
                              ? 'linear-gradient(135deg,#fef3c7,#fde68a)'
                              : b.is_active
                                ? 'linear-gradient(135deg,#dbeafe,#bfdbfe)'
                                : 'var(--neutral-soft,#f1f5f9)',
                            color: b.is_default
                              ? '#a16207'
                              : b.is_active
                                ? 'var(--primary-strong)'
                                : 'var(--ink-3)',
                          }}
                          aria-hidden
                        >
                          <Home className="h-[15px] w-[15px]" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[color:var(--ink)]">{b.name}</div>
                          <div className="mt-px truncate text-[11.5px] text-[color:var(--ink-3)]">
                            {b.description || '—'}
                          </div>
                        </div>
                      </div>
                    </td>
                    {/* Personel */}
                    <td className="px-3 py-2.5 text-right">
                      <span className="font-mono text-[13px] text-[color:var(--ink-4)]">—</span>
                    </td>
                    {/* 30g Fiş */}
                    <td className="px-3 py-2.5 text-right">
                      <span className="font-mono text-[13px] text-[color:var(--ink-4)]">—</span>
                    </td>
                    {/* Oluşturma */}
                    <td className="px-3 py-2.5">
                      <span className="font-mono text-[12.5px] text-[color:var(--ink-3)]">—</span>
                    </td>
                    {/* Durum */}
                    <td className="px-3 py-2.5">
                      <Tag tone={b.is_active ? 'success' : 'neutral'} dot>
                        {b.is_active ? 'Aktif' : 'Pasif'}
                      </Tag>
                    </td>
                    {/* Actions */}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <IconBtn title="Düzenle" onClick={() => setEditing(b.id)}>
                          <Pencil className="h-3.5 w-3.5 text-[color:var(--ink-2)]" />
                        </IconBtn>
                        {!b.is_default ? (
                          <IconBtn title="Merkez yap" onClick={() => void setAsDefault(b)}>
                            <Flag className="h-3.5 w-3.5 text-[color:var(--warning,#d97706)]" />
                          </IconBtn>
                        ) : null}
                        <IconBtn
                          title={b.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                          onClick={() => void toggleActive(b)}
                        >
                          {b.is_active ? (
                            <X className="h-3.5 w-3.5 text-[color:var(--ink-3)]" />
                          ) : (
                            <Check className="h-3.5 w-3.5 text-[color:var(--success,#16a34a)]" />
                          )}
                        </IconBtn>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>Toplam {fmtNumber(filtered.length)} şube</span>
        </div>
      </div>

      {/* ============ Info card ============ */}
      <div className="surface-panel mt-1 flex items-start gap-3.5 rounded-[14px] px-5 py-4">
        <div
          className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] text-[#1d4ed8]"
          style={{ background: 'var(--info-soft,#dbeafe)' }}
          aria-hidden
        >
          <AlertTriangle className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-[color:var(--ink)]">
            Şubeler tüm modülleri etkiler
          </div>
          <div className="mt-1 text-[12.5px] leading-[1.55] text-[color:var(--ink-3)]">
            Kasa defterleri, banka hesapları, depo lokasyonları ve fiş kayıtları seçilen şubeye bağlanır. Merkez
            (varsayılan) şube; cari ve fiş ekranlarında ön seçili gelir. Pasifleştirilen şubelerde mevcut kayıtlar
            görüntülenebilir ancak <strong>yeni hareket girilemez</strong>.
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <Tag tone="accent">GET /api/v1/accounting/branches</Tag>
            <Tag tone="success">POST /api/v1/accounting/branches</Tag>
            <Tag tone="info">PATCH /api/v1/accounting/branches/{'{id}'}</Tag>
          </div>
        </div>
      </div>

      {/* ============ Modal ============ */}
      {editing ? (
        <SubeFormModal
          id={editing === 'new' ? null : editing}
          rows={rows}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
          onError={(m) => setErr(m)}
        />
      ) : null}
    </div>
  );
}

/* ============================ Sub-components ============================ */

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div
        className={`mt-0.5 text-[15px] font-semibold text-white ${mono ? 'font-mono tabular-nums' : ''}`}
      >
        {value}
      </div>
    </div>
  );
}

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'accent' | 'success' | 'info' | 'warning';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
    warning: 'linear-gradient(180deg,#fbbf24,#d97706)',
  }[tone];
  return (
    <div className="surface-panel metric-card relative overflow-hidden rounded-[14px] p-4 pl-5">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripe }} />
      <p className="pl-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-3)]">
        {label}
      </p>
      <p className="pl-1 mt-1.5 font-mono text-[22px] font-semibold tabular-nums text-[color:var(--ink)]">
        {value}
      </p>
      <p className="pl-1 mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{sub}</p>
    </div>
  );
}

function Chip({
  id,
  active,
  count,
  onClick,
  children,
}: {
  id: ChipId;
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-chip={id}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium transition ${
        active
          ? 'bg-[color:var(--primary)] text-white shadow-[0_4px_12px_rgba(0,102,204,0.22)]'
          : 'border border-[color:var(--border-soft)] bg-white text-[color:var(--ink-2)] hover:bg-[color:var(--neutral-soft,#f1f5f9)]'
      }`}
    >
      {children}
      <span
        className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
          active ? 'bg-white/20 text-white' : 'bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-3)]'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function Th({
  children,
  width,
  align,
  sortKey,
  sort,
  onSort,
}: {
  children: React.ReactNode;
  width?: number;
  align?: 'left' | 'center' | 'right';
  sortKey?: SortKey;
  sort?: { key: SortKey; dir: 'asc' | 'desc' };
  onSort?: (k: SortKey) => void;
}) {
  const active = sortKey && sort?.key === sortKey;
  const alignCls = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  return (
    <th
      style={{ width }}
      className={`px-3 py-2.5 font-semibold ${alignCls} ${sortKey ? 'cursor-pointer select-none' : ''}`}
      onClick={sortKey && onSort ? () => onSort(sortKey) : undefined}
    >
      <span className={`inline-flex items-center gap-1 ${active ? 'text-[color:var(--primary)]' : ''}`}>
        {children}
        {sortKey ? (
          <ChevronDown
            className={`h-3 w-3 transition ${active ? (sort?.dir === 'asc' ? 'rotate-180' : '') : 'opacity-40'}`}
          />
        ) : null}
      </span>
    </th>
  );
}

function Tag({
  tone,
  dot,
  children,
}: {
  tone: 'success' | 'neutral' | 'warning' | 'info' | 'accent';
  dot?: boolean;
  children: React.ReactNode;
}) {
  const palette: Record<string, { bg: string; fg: string; ring: string; dot: string }> = {
    success: {
      bg: 'bg-emerald-50',
      fg: 'text-emerald-800',
      ring: 'ring-emerald-200/60',
      dot: 'bg-emerald-500',
    },
    neutral: { bg: 'bg-slate-100', fg: 'text-slate-600', ring: 'ring-slate-200', dot: 'bg-slate-400' },
    warning: {
      bg: 'bg-amber-50',
      fg: 'text-amber-800',
      ring: 'ring-amber-200/60',
      dot: 'bg-amber-500',
    },
    info: { bg: 'bg-sky-50', fg: 'text-sky-800', ring: 'ring-sky-200/60', dot: 'bg-sky-500' },
    accent: {
      bg: 'bg-blue-50',
      fg: 'text-blue-800',
      ring: 'ring-blue-200/60',
      dot: 'bg-blue-500',
    },
  };
  const p = palette[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ${p.bg} ${p.fg} ${p.ring}`}
    >
      {dot ? <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${p.dot}`} /> : null}
      {children}
    </span>
  );
}

function IconBtn({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="grid h-7 w-7 place-items-center rounded-[8px] border border-[color:var(--border-soft)] bg-white transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
    >
      {children}
    </button>
  );
}

/* ============================ Modal ============================ */

function SubeFormModal({
  id,
  rows,
  onClose,
  onSaved,
  onError,
}: {
  id: string | null;
  rows: AccountingBranch[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const existing = useMemo(() => (id ? rows.find((b) => b.id === id) ?? null : null), [id, rows]);
  const isNew = !existing;
  const nextSort = rows.length;
  const [form, setForm] = useState({
    code: existing?.code ?? '',
    name: existing?.name ?? '',
    description: existing?.description ?? '',
    is_active: existing?.is_active ?? true,
    is_default: existing?.is_default ?? false,
    sort_order: existing?.sort_order ?? nextSort,
    // e-Belge (GİB gönderen) vergi + adres bilgileri
    legal_name: existing?.legal_name ?? '',
    tax_office: existing?.tax_office ?? '',
    address_line: existing?.address_line ?? '',
    city: existing?.city ?? '',
    district: existing?.district ?? '',
    postal_code: existing?.postal_code ?? '',
    country: existing?.country ?? 'TR',
  });
  const [saving, setSaving] = useState(false);
  const valid = form.code.trim().length > 0 && form.name.trim().length > 0;

  const setF = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    if (!valid || saving) return;
    setSaving(true);
    const taxPayload = {
      legal_name: form.legal_name.trim() || null,
      tax_office: form.tax_office.trim() || null,
      address_line: form.address_line.trim() || null,
      city: form.city.trim() || null,
      district: form.district.trim() || null,
      postal_code: form.postal_code.trim() || null,
      country: form.country.trim().toUpperCase() || null,
    };
    try {
      if (isNew) {
        await createBranch({
          code: form.code.trim().toUpperCase(),
          name: form.name.trim(),
          description: form.description.trim() || null,
          is_active: form.is_active,
          is_default: form.is_default,
          sort_order: form.sort_order,
          ...taxPayload,
        });
      } else if (existing) {
        await updateBranch(existing.id, {
          name: form.name.trim(),
          description: form.description.trim() || null,
          is_active: form.is_active,
          is_default: form.is_default,
          sort_order: form.sort_order,
          ...taxPayload,
        });
      }
      await onSaved();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="surface-panel relative w-full max-w-[620px] overflow-hidden rounded-[16px] bg-white p-0 shadow-[0_28px_64px_rgba(15,23,42,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-border-soft px-5 py-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[color:var(--primary-soft,#e0f2fe)] text-[color:var(--primary-strong)]">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-[color:var(--ink)]">
              {isNew ? 'Yeni Şube' : `Şube Düzenle — ${existing?.code}`}
            </div>
            <div className="mt-0.5 text-[12px] text-[color:var(--ink-3)]">
              {isNew
                ? 'Kod benzersiz olmalıdır. Merkez şubeyi tek seferde tek bir şubeye atayabilirsiniz.'
                : 'Kod, oluşturulduktan sonra değiştirilemez.'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink-3)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid grid-cols-3 gap-3 px-5 py-4">
          <Field label="Kod" required hint="Ör. MAIN, BURSA, IZMIR">
            <input
              value={form.code}
              onChange={(e) => setF('code', e.target.value.toUpperCase())}
              disabled={!isNew}
              placeholder="MAIN"
              maxLength={32}
              className={`font-mono h-9 w-full rounded-[10px] border px-3 text-[12.5px] outline-none transition focus:ring-[3px] focus:ring-[color:var(--primary)]/15 ${
                !isNew
                  ? 'border-[color:var(--border-soft)] bg-slate-100 text-[color:var(--ink-3)]'
                  : 'border-[color:var(--border-soft)] bg-white focus:border-[color:var(--primary)]'
              }`}
            />
          </Field>
          <div className="col-span-2">
            <Field label="Şube Adı" required>
              <input
                value={form.name}
                onChange={(e) => setF('name', e.target.value)}
                placeholder="Ör. Bursa Fabrika"
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          <div className="col-span-3">
            <Field label="Açıklama">
              <textarea
                rows={2}
                value={form.description ?? ''}
                onChange={(e) => setF('description', e.target.value)}
                placeholder="Şubenin amacı, lokasyonu, operasyon tipi (opsiyonel)"
                className="w-full resize-y rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 py-2 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          <Field label="Sıra No" hint="Listede gösterim sırası">
            <input
              type="number"
              min={0}
              value={form.sort_order}
              onChange={(e) => setF('sort_order', Number.parseInt(e.target.value, 10) || 0)}
              className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            />
          </Field>
          <div className="col-span-2">
            <Field label="Durum">
              <select
                value={form.is_active ? '1' : '0'}
                onChange={(e) => setF('is_active', e.target.value === '1')}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              >
                <option value="1">Aktif — kayıt alabilir</option>
                <option value="0">Pasif — yalnız okuma</option>
              </select>
            </Field>
          </div>
        </div>

        {/* Default toggle */}
        <div className="mx-5 mb-4 rounded-[10px] border px-3.5 py-3"
          style={{
            background: form.is_default ? 'var(--warning-soft,#fef3c7)' : '#f8fafc',
            borderColor: form.is_default ? 'rgba(245,158,11,.3)' : 'var(--border-soft)',
          }}
        >
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={form.is_default}
              onChange={(e) => setF('is_default', e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <div>
              <div
                className="text-[13px] font-semibold"
                style={{ color: form.is_default ? '#a16207' : 'var(--ink)' }}
              >
                Merkez (varsayılan) şube olarak ata
              </div>
              <div className="mt-1 text-[11.5px] leading-[1.5] text-[color:var(--ink-3)]">
                Yeni cari, fiş ve kasa kayıtlarında bu şube ön seçili gelir. Aynı anda sadece bir şube merkez olabilir;
                başka şube merkez yapılırsa eski merkez otomatik olarak normal şubeye düşer.
              </div>
            </div>
          </label>
        </div>

        {/* e-Belge / Vergi bilgileri (GİB gönderen) */}
        <div className="mx-5 mb-4 rounded-[10px] border border-[color:var(--border-soft)] bg-[#f8fafc] px-3.5 py-3">
          <div className="mb-2.5 flex items-center gap-2">
            <Flag className="h-3.5 w-3.5 text-[color:var(--ink-3)]" />
            <span className="text-[12px] font-semibold uppercase tracking-wider text-[color:var(--ink-2)]">
              e-Belge / Vergi Bilgileri
            </span>
            <span className="text-[11px] text-[color:var(--ink-3)]">— e-Fatura/e-Arşiv gönderen bilgisi</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-3">
              <Field label="Resmi ünvan" hint="e-Faturada görünen firma ünvanı (boşsa NES kaydı kullanılır)">
                <input
                  value={form.legal_name}
                  onChange={(e) => setF('legal_name', e.target.value)}
                  placeholder="Ör. ACME Sanayi ve Ticaret A.Ş."
                  maxLength={512}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>
            </div>
            <Field label="Vergi dairesi">
              <input
                value={form.tax_office}
                onChange={(e) => setF('tax_office', e.target.value)}
                placeholder="Ör. Boğaziçi Kurumlar"
                maxLength={255}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
            <Field label="Posta kodu">
              <input
                value={form.postal_code}
                onChange={(e) => setF('postal_code', e.target.value)}
                placeholder="34000"
                maxLength={16}
                className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
            <Field label="Ülke" hint="ISO kod (TR)">
              <input
                value={form.country}
                onChange={(e) => setF('country', e.target.value.toUpperCase().slice(0, 2))}
                placeholder="TR"
                maxLength={2}
                className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] uppercase outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
            <div className="col-span-3">
              <Field label="Açık adres" hint="Cadde/sokak/no — e-Fatura gönderen adresi">
                <textarea
                  rows={2}
                  value={form.address_line}
                  onChange={(e) => setF('address_line', e.target.value)}
                  placeholder="Atatürk OSB 10. Cad. No:5"
                  className="w-full resize-y rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 py-2 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>
            </div>
            <div className="col-span-1">
              <Field label="İl">
                <input
                  value={form.city}
                  onChange={(e) => setF('city', e.target.value)}
                  placeholder="İzmir"
                  maxLength={128}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>
            </div>
            <div className="col-span-2">
              <Field label="İlçe">
                <input
                  value={form.district}
                  onChange={(e) => setF('district', e.target.value)}
                  placeholder="Çiğli"
                  maxLength={128}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </Field>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border-soft bg-white/40 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-[10px] px-3.5 text-[12.5px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
          >
            İptal
          </button>
          <button
            type="button"
            disabled={!valid || saving}
            onClick={() => void submit()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-4 text-[12.5px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.28)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
          >
            <Check className="h-3.5 w-3.5" />
            {saving ? 'Kaydediliyor…' : isNew ? 'Şube Oluştur' : 'Değişiklikleri Kaydet'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-[11.5px] font-semibold text-[color:var(--ink-2)]">{label}</span>
        {required ? <span className="text-[11px] text-red-500">*</span> : null}
      </div>
      {children}
      {hint ? <div className="mt-1 text-[10.5px] text-[color:var(--ink-3)]">{hint}</div> : null}
    </label>
  );
}
